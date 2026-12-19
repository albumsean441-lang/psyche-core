import { createHash } from 'node:crypto';
import { CompanionStorage } from '../../storage/src/index.ts';
import { computeLocalHashEmbedding } from '../../memory/src/index.ts';
import type { SidecarClient } from '../../sidecar-client/src/index.ts';
import { RoleLifeEngine, isInsideQuietHours } from './role-life.ts';
import { localDay, type ProactiveEngine } from './proactive.ts';
import type { MultiRoleConfigManager, EffectiveCompanionSettings } from './multi-role-config.ts';
import type { MinimalFastGate } from './fast-gate.ts';

type Scope = { roleId: string; audienceId: string };
const key = (s: Scope) => [s.roleId, s.audienceId] as const;
export const fingerprint = (o: unknown) => createHash('sha256').update(JSON.stringify(o)).digest('hex');

export class ResearchObserver {
  private readonly storage: CompanionStorage;
  private running = false;
  constructor(storage: CompanionStorage) { this.storage = storage; }

  read<T>(s: Scope, slot: string): T | undefined {
    const row = this.storage.connection.prepare(
      'SELECT value_json FROM observation_state WHERE role_id=? AND audience_id=? AND slot=?').get(...key(s), slot);
    if (row) return JSON.parse(String(row.value_json));
  }
  write(s: Scope, slot: string, data: unknown, at: string) {
    this.storage.connection.prepare('INSERT INTO observation_state VALUES(?,?,?,?,?) ' +
      'ON CONFLICT(role_id,audience_id,slot) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at ' +
      'WHERE excluded.updated_at>=updated_at').run(...key(s), slot, JSON.stringify(data), at);
  }
  candidate(s: Scope, kind: string, data: object, at: string, person: string | null = null, dedup?: string) {
    const body = JSON.stringify(data);
    if (Buffer.byteLength(body) > 65536) return false;
    const id = fingerprint([...key(s), person, kind, dedup ?? body]);
    return this.storage.connection.prepare('INSERT OR IGNORE INTO research_candidates VALUES(?,?,?,?,?,?,?,NULL)')
      .run(id,...key(s),person,kind,body,at).changes === 1;
  }
  latest(s: Scope, kind: string, person: string) {
    const row = this.storage.connection.prepare('SELECT body FROM research_candidates WHERE role_id=? ' +
      'AND audience_id=? AND kind=? AND person_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(...key(s),kind,person);
    return row ? JSON.parse(String(row.body)) : null;
  }

  // Use a separate database for sleep transitions and reflection. The reflection
  // engine can write role-shared memories, which must never leave this sandbox.
  private async life(s: Scope, cfg: EffectiveCompanionSettings, at: string) {
    const d = new Date(at);
    const day = localDay(at);
    const quiet = isInsideQuietHours(d.getHours(),cfg.life.quietHoursStart,cfg.life.quietHoursEnd);
    type State = ReturnType<RoleLifeEngine['beginSleep']>;
    const prev = this.read<{day:string; state:State}>(s,'sleep');
    if (prev?.day === day && (prev.state.sleepState === 'sleeping') === quiet) return;
    const scratch = new CompanionStorage(':memory:');
    try {
      scratch.domain.ensureRoleRow(s.roleId,at);
      const seed = prev?.state ?? this.storage.domain.getRoleLifeState(s.roleId);
      if (seed) scratch.domain.upsertRoleLifeState(seed);
      const engine = new RoleLifeEngine(scratch);
      const current = engine.getOrCreateState(s.roleId,at,cfg.life);
      const waking = !quiet && current.sleepState === 'sleeping';
      const state = quiet && current.sleepState !== 'sleeping' ? engine.beginSleep(s.roleId,at,'observation')
        : waking ? engine.completeWake(s.roleId,at,'observation') : current;
      const recent = this.storage.connection.prepare("SELECT first_person_cue AS text,ingested_at AS occurredAt FROM memories " +
        "WHERE role_id=? AND audience_id=? AND status IN ('active','adopted') AND superseded_by IS NULL " +
        "AND julianday(ingested_at) BETWEEN julianday(?)-1 AND julianday(?) ORDER BY ingested_at DESC LIMIT 4")
        .all(...key(s),at,at).reverse().map(v => ({text:String(v.text),occurredAt:String(v.occurredAt)}));
      if (quiet || waking) {
        const kind = waking ? 'dream' : 'diary';
        const { journal, extractedAnniversaries } = await engine.runInnerLifeReflection({
          ...s, kind, personId:null, recentExcerpts:recent, nowIso:at,
        });
        this.candidate(s,kind,{day,synthetic:true,text:journal.body,energy:state.energy},at,null,day);
        if (!waking) for (const a of extractedAnniversaries) {
          this.candidate(s,'anniversary',{title:a.title, evidence:a.sourceQuote, observed:a.eventDate},at);
        }
      }
      this.write(s,'sleep',{day,state},at);
    } finally { scratch.close(); }
  }

  async clock(at: string, config: MultiRoleConfigManager, engine: ProactiveEngine, gate: MinimalFastGate) {
    if (this.running) return;
    this.running = true;
    try {
      const db = this.storage.connection;
      const ms = Date.parse(at);
      const day = localDay(at);
      db.prepare('DELETE FROM research_candidates WHERE julianday(created_at)<julianday(?)-30').run(at);
      const rows = db.prepare("SELECT role_id,audience_id,session_id FROM session_bindings WHERE lane='persona' " +
        "AND audience_id LIKE 'im:%' ORDER BY last_active_at DESC,rowid DESC").all();
      const seen = new Set<string>();
      for (const row of rows) {
        const s = {roleId:String(row.role_id),audienceId:String(row.audience_id)};
        const sessionId = String(row.session_id);
        const id = JSON.stringify(key(s));
        if (seen.has(id)) continue;
        seen.add(id);
        const fieldType = s.audienceId.includes(':group:') ? 'public_group' : 'private_dm';
        const settings = config.resolve({...s,sessionId,fieldType}).settings;
        if (settings.life.enabled) await this.life(s, settings, at);
        if (settings.proactive.mode === 'off') continue;
        const old = this.read<{at:string; last?:string; day:string; count:number; refs:string[]}>(s,'contact');
        if (old && ms - Date.parse(old.at) < 300_000) continue;
        const next = {at,day,last:old?.last,count: old?.day === day ? old.count : 0,refs: old?.day === day ? old.refs : []};
        const policy = settings.proactive;
        const eligible = engine.collectCandidates({...s,nowIso:at}).find(c => !next.refs.includes(c.sourceRef ?? c.producerKind));
        let reason = 'no_new_trigger';
        if (eligible && next.count >= policy.maxDailyContacts) reason = 'preview_daily_cap';
        else if (eligible && next.last && ms - Date.parse(next.last) < policy.minGapMinutes*60000) reason = 'preview_cooldown';
        else if (eligible) {
          const tick = await engine.runProactiveTick({...s,nowIso:at,targetSessionId:sessionId,overrideCandidate:eligible,
            settings:{...settings,proactive:{...policy,mode:'observe'}},
            lastUserReplyAt:this.read<string>(s,'human'),closingHoldUntil:gate.closingUntil(sessionId)});
          reason = tick.reason;
          if (tick.status === 'observed' && tick.judge) {
            const ref = eligible.sourceRef ?? eligible.producerKind;
            this.candidate(s,'contact',{trigger:eligible.producerKind,draft:tick.judge.finalText,
              score:tick.judge.score,reason:tick.judge.reason},at,null,day+'|'+ref);
            next.count++; next.last=at; next.refs.push(ref);
          }
        }
        this.write(s,'contact',{...next,reason},at);
      }
    } finally { this.running = false; }
  }

  async audit(s: Scope, at: string, sidecar: SidecarClient | null, temporal: boolean) {
    const last = this.read<{at:string}>(s,'audit');
    if (last && Date.parse(at) - Date.parse(last.at) < 3600000) return;
    const db = this.storage.connection;
    const summary: Record<string,unknown> = {at,source:'confirmed_receipts',offlineOnly:true};
    const rows = db.prepare("SELECT o.person_id, o.occurred_at,t.sidecar_trace_json FROM channel_observations o " +
      "JOIN turn_telemetry t ON t.trace_id=CASE WHEN json_valid(o.notes_json) THEN json_extract(o.notes_json,'$.generationTraceId') END " +
      "AND t.role_id=o.role_id AND t.audience_id=o.audience_id AND t.session_id=o.session_id WHERE o.role_id=? AND o.audience_id=? " +
      "AND o.outcome_code='DELIVERED_OK' AND json_valid(o.notes_json) AND json_valid(t.sidecar_trace_json) " +
      "AND json_extract(o.notes_json,'$.source')='companion_bridge_v1' AND julianday(t.created_at)<=julianday(o.occurred_at) " +
      "AND json_extract(o.notes_json,'$.interrupted')=0 AND json_extract(o.notes_json,'$.deliveredCount')>0 " +
      "AND json_extract(o.notes_json,'$.totalCount')=json_extract(o.notes_json,'$.deliveredCount') " +
      "AND julianday(o.occurred_at) BETWEEN julianday(?)-30 AND julianday(?) ORDER BY julianday(o.occurred_at) DESC LIMIT 128")
      .all(...key(s),at,at).reverse();
    summary.samples = rows.length;
    summary.p6 = db.prepare("SELECT count(*) AS total, count(*) FILTER (WHERE outcome_code LIKE 'SM_%') AS leaked " +
      "FROM v_p6_active_slopes WHERE role_id=? AND audience_id=?").get(...key(s));
    if (sidecar) {
      const call = async (method:string, algorithmId:string, payload:object) => {
        const seed = fingerprint([...key(s),at,method]);
        const response = await sidecar.callWithFallback(method as Parameters<SidecarClient['callWithFallback']>[0],
          {traceId:'audit_'+seed.slice(0,16),algorithmId,deterministicSeed:seed,volatileParams:{},budgetMs:3000},
          payload, () => ({unavailable:true}));
        return response.data;
      };
      if (s.audienceId.includes(':group:')) {
        const interactions = rows.filter(r=>r.person_id).map(r=>({source:fingerprint([...key(s),r.person_id]),
          target:'agent',kind:'reply',ts:Date.parse(String(r.occurred_at))/1000}));
        if (interactions.length) summary.sna = await call('sna.analyze','baseline.hybrid_pagerank_v1',
          {interactions,masked:true,aiNodeId:'agent',nowTs:Date.parse(at)/1000});
      }
      if (temporal) {
        const series: number[][] = [];
        for (const r of rows) {
          const trace = JSON.parse(String(r.sidecar_trace_json));
          const vector = [trace?.signals?.effectiveness?.engagementDepth,trace?.signals?.userReplyEntropy,
            trace?.scp?.symbolicCompetitionIndex];
          if (vector.every(Number.isFinite)) series.push(vector);
        }
        const drafts = db.prepare("SELECT id,body FROM research_candidates WHERE role_id=? AND audience_id=? AND kind='contact' " +
          "ORDER BY created_at DESC LIMIT 6").all(...key(s)).map(r=>({id:r.id,vector:Array.from(computeLocalHashEmbedding(JSON.parse(String(r.body)).draft))}));
        if (series.length >= 8 || drafts.length >= 3) summary.temporal = await call('temporal.evaluate','baseline.chronos_aion_v1',
          {offlineSeries:series,offlineDrafts:drafts});
      }
      const dbPath = this.storage.getDbPath();
      if (dbPath && dbPath !== ':memory:') summary.governance = await call('governance.audit','baseline.p6_audit_v1',
        {...s,dbPath});
    }
    this.write(s,'audit',summary,at);
  }
}
