/**
 * Single-Writer SQLite LivingMemory v2 Store (`memory_atoms`, `memory_sources`,
 * `recall_traces`, Restorable Archive, Active-Only Reinforcement & Missed-Day Decay).
 *
 * Closely aligned with `lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory` (v2.10.0, AGPL-3.0):
 *   - 6 typed atom lifecycles with Linear / Exponential / Step decay curves
 *   - Strict active-only access reinforcement (passive cue injection NEVER bumps counts)
 *   - Access count half-decay (`x 0.5`) on every decay cycle to prevent stale echo chambers
 *   - Missed-day catchup decay scheduler state + Embedding Provider fingerprint tracking
 *   - Isolated raw `memory_sources` provenance (never indexed in FTS or vectors)
 */

import { createHash, randomUUID } from 'node:crypto';
                                                
             
                
                
                 
               
            
                 
             
                     
                       
                    
                       
                   
                                     
import {
  PUBLIC_GROUP_LIVING_MEMORY_PRIORS,
  STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS,
} from '../../protocol/src/empirical-priors.js';
import { tokenize, tokensToFtsDoc } from './tokenizer.js';

const MS_PER_DAY = 86_400_000;

export const ATOM_TTL_DEFAULTS           
                                                                                           
  = STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS.atomTtlDefaults;

export const PUBLIC_GROUP_ATOM_TTL_DEFAULTS           
                                                                                           
  = PUBLIC_GROUP_LIVING_MEMORY_PRIORS.atomTtlDefaults;

/**
 * Exact decay multiplier curve matching `astrbot_plugin_livingmemory/core/models/memory_atom.py`.
 */
export function computeAtomDecayScore(
  decayType               ,
  ttlDays        ,
  daysSinceAccess        ,
)         {
  const effectiveTtl = Math.max(1.0, Number(ttlDays) || 1.0);
  const days = Math.max(0.0, Number(daysSinceAccess) || 0.0);
  if (decayType === 'linear') {
    return Math.max(0.0, 1.0 - days / effectiveTtl);
  }
  if (decayType === 'step') {
    return days <= effectiveTtl ? 1.0 : 0.05;
  }
  const halfLife = effectiveTtl / 2.0;
  return Math.exp((-Math.log(2) * days) / Math.max(0.5, halfLife));
}

/**
 * Compute typed TTL (days) & decay type; planned events keep `baseTtl` days past `eventAt`.
 */
export function computeAtomTtl(params   
                                  
                               
                                       
                                   
                           
                                 
                                         
 )                                                                                              {
  const isPublicGroup = params.fieldType === 'public_group' || params.visibility === 'group_public';
  const table = isPublicGroup ? PUBLIC_GROUP_ATOM_TTL_DEFAULTS : ATOM_TTL_DEFAULTS;
  const cfg = table[params.atomType] ?? table.unknown;
  const nowMs = params.nowIso ? Date.parse(params.nowIso) || Date.now() : Date.now();
  let baseTtl = cfg.baseTtlDays;

  if (params.atomType === 'planned' && params.eventAt) {
    const evtMs = Date.parse(params.eventAt);
    if (Number.isFinite(evtMs)) {
      const daysUntilEvent = Math.max(0.0, (evtMs - nowMs) / MS_PER_DAY);
      baseTtl = daysUntilEvent + baseTtl;
    }
  }

  const imp = Math.max(0.0, Math.min(1.0, params.importance ?? 0.5));
  const rc = Math.max(0, Math.floor(params.reinforcementCount ?? 0));
  const importanceFactor = 0.5 + imp;
  const reinforcementFactor = 1.0 + Math.min(0.5, rc * 0.1);
  const ttlDays = Math.max(1.0, Number((baseTtl * importanceFactor * reinforcementFactor).toFixed(2)));
  const expiresAt = new Date(nowMs + ttlDays * MS_PER_DAY).toISOString();
  return { ttlDays, decayType: cfg.decayType, expiresAt };
}

/**
 * Deterministic lightweight classifier from memory kind/epistemic/text to typed FactAtomType.
 */
export function classifyFactAtomType(params   
                        
                                   
                                         
 )               {
  if (params.epistemicKind === 'plan') return 'planned';
  const t = params.text;
  if (/(打算|计划|明天|后天|下周|周末|约好|准备去|todo|plan to|schedule|tomorrow|next week)/i.test(t)) {
    return 'planned';
  }
  if (/(喜欢|爱喝|爱吃|讨厌|习惯|偏好|不爱|常用|最爱|prefer|favorite|hate|always drink)/i.test(t)) {
    return 'preference';
  }
  if (
    params.memoryKind === 'relational_bond' ||
    /(朋友|同事|闺蜜|室友|家人|爸爸|妈妈|对象|称呼|叫我|关系|partner|friend|colleague)/i.test(t)
  ) {
    return 'relational';
  }
  if (params.memoryKind === 'episode' || /(刚才|昨天|昨晚|那天|发生|经历|刚才聊|yesterday|last night)/i.test(t)) {
    return 'episodic';
  }
  if (params.memoryKind === 'semantic_fact') return 'factual';
  return 'unknown';
}

                                      
                           
                               
                          
                              
                                        
                                         
                                  
                           
                                        
                               
                               
                                   
                            
                                     
                              
                          
 

                                      
                           
                             
                          
 

                                        
                              
                                   
                                
                                 
 

export class LivingMemoryStore {
                   getDb                    ;
                   runAtomic                                       ;

  constructor(getDb                    , runAtomic                                       ) {
    this.getDb = getDb;
    this.runAtomic = runAtomic;
  }

          get db()               {
    return this.getDb();
  }

  // ---- Typed Memory Atoms ----

  insertFactAtom(input                     )                 {
    const atomId = input.atomId ?? `atm_${randomUUID().slice(0, 12)}`;
    const importance = Math.max(0, Math.min(1, input.importance ?? 0.5));
    const confidence = Math.max(0, Math.min(1, input.confidence ?? 0.7));
    const computed = computeAtomTtl({
      atomType: input.atomType,
      importance,
      reinforcementCount: 0,
      eventAt: input.eventAt ?? null,
      nowIso: input.nowIso,
      visibility: input.visibility,
    });
    const ttlDays = input.ttlDays ?? computed.ttlDays;
    const decayType = input.decayType ?? computed.decayType;
    const expiresAt = input.expiresAt ?? computed.expiresAt;
    const entities = Array.from(new Set((input.entities ?? []).map((e) => e.trim()).filter(Boolean)));
    const content = input.content.trim().slice(0, 600);

    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO memory_atoms(
          atom_id, parent_mem_id, role_id, audience_id, visibility, owner_person_id,
          atom_type, content, entities_json, importance, confidence, decay_type,
          ttl_days, event_at, expires_at, status, reinforcement_count,
          last_accessed_at, last_reinforced_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, NULL, ?, ?)
        ON CONFLICT(atom_id) DO UPDATE SET
          content = excluded.content,
          entities_json = excluded.entities_json,
          importance = excluded.importance,
          confidence = excluded.confidence,
          ttl_days = excluded.ttl_days,
          expires_at = excluded.expires_at,
          updated_at = excluded.updated_at`,
      ).run(
        atomId,
        input.parentMemId,
        input.roleId,
        input.audienceId,
        input.visibility,
        input.ownerPersonId ?? null,
        input.atomType,
        content,
        JSON.stringify(entities),
        importance,
        confidence,
        decayType,
        ttlDays,
        input.eventAt ?? null,
        expiresAt,
        input.nowIso,
        input.nowIso,
        input.nowIso,
      );

      db.prepare('DELETE FROM memory_atoms_fts WHERE atom_id = ?').run(atomId);
      const ftsDoc = tokensToFtsDoc(tokenize(`${content} ${entities.join(' ')}`));
      if (ftsDoc) {
        db.prepare('INSERT INTO memory_atoms_fts(atom_id, tokens) VALUES (?, ?)').run(atomId, ftsDoc);
      }

      return {
        atomId,
        parentMemId: input.parentMemId,
        roleId: input.roleId,
        audienceId: input.audienceId,
        visibility: input.visibility,
        ownerPersonId: input.ownerPersonId ?? null,
        atomType: input.atomType,
        content,
        entities,
        importance,
        confidence,
        decayType,
        ttlDays,
        eventAt: input.eventAt ?? null,
        expiresAt,
        status: 'active',
        reinforcementCount: 0,
        lastAccessedAt: input.nowIso,
        lastReinforcedAt: null,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
    });
  }

  listFactAtoms(params   
                             
                                 
                                  
                                                  
                                                 
                            
    = {})                   {
    let sql = 'SELECT * FROM memory_atoms WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    if (params.parentMemId) {
      sql += ' AND parent_mem_id = ?';
      args.push(params.parentMemId);
    }
    if (params.statuses && params.statuses.length > 0) {
      sql += ` AND status IN (${params.statuses.map(() => '?').join(',')})`;
      args.push(...params.statuses);
    }
    if (params.atomTypes && params.atomTypes.length > 0) {
      sql += ` AND atom_type IN (${params.atomTypes.map(() => '?').join(',')})`;
      args.push(...params.atomTypes);
    }
    sql += ' ORDER BY updated_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(500, params.limit ?? 200)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapAtomRow(r));
  }

  /**
   * Explicit-only reinforcement for an atom (called ONLY from active agent tools, never passive injection).
   * Bumps `reinforcement_count` and recomputes extended `ttl_days` & `expires_at`.
   */
  reinforceFactAtom(atomId        , nowIso        )                        {
    return this.runAtomic((db) => {
      const row = db
        .prepare('SELECT * FROM memory_atoms WHERE atom_id = ?')
        .get(atomId)                                       ;
      if (!row || String(row.status) !== 'active') return null;
      const nextCount = Number(row.reinforcement_count ?? 0) + 1;
      const computed = computeAtomTtl({
        atomType: String(row.atom_type)                ,
        importance: Number(row.importance ?? 0.5),
        reinforcementCount: nextCount,
        eventAt: row.event_at == null ? null : String(row.event_at),
        nowIso,
      });
      db.prepare(
        `UPDATE memory_atoms
         SET reinforcement_count = ?, ttl_days = ?, expires_at = ?,
             last_accessed_at = ?, last_reinforced_at = ?, updated_at = ?
         WHERE atom_id = ?`,
      ).run(nextCount, computed.ttlDays, computed.expiresAt, nowIso, nowIso, nowIso, atomId);
      const updated = db
        .prepare('SELECT * FROM memory_atoms WHERE atom_id = ?')
        .get(atomId)                           ;
      return this.mapAtomRow(updated);
    });
  }

  /**
   * Three-stage Atom Lifecycle Maintenance (aligned with `AtomLifecycleManager.run_maintenance`):
   *   1. `active` with `expires_at <= nowIso` -> `expired`
   *   2. `expired` older than `forgetDelayDays` -> `forgotten` (and remove from `memory_atoms_fts`)
   *   3. `forgotten` older than `purgeDelayDays` -> physical delete
   */
  runAtomLifecycle(
    nowIso        ,
    opts                                                                          = {},
  )                      {
    const nowMs = Date.parse(nowIso) || Date.now();
    const forgetDelayDays = Math.max(1, opts.forgetDelayDays ?? 7);
    const purgeDelayDays = Math.max(forgetDelayDays * 4, opts.purgeDelayDays ?? 30);
    const forgetCutoff = new Date(nowMs - forgetDelayDays * MS_PER_DAY).toISOString();
    const purgeCutoff = new Date(nowMs - purgeDelayDays * MS_PER_DAY).toISOString();

    return this.runAtomic((db) => {
      const expRes = db
        .prepare(
          `UPDATE memory_atoms
           SET status = 'expired', updated_at = ?
           WHERE status = 'active' AND expires_at <= ?`,
        )
        .run(nowIso, nowIso);
      const expired = Number(expRes.changes);

      const toForget = db
        .prepare(
          `SELECT atom_id FROM memory_atoms
           WHERE status = 'expired' AND updated_at <= ?`,
        )
        .all(forgetCutoff)                              ;

      let forgotten = 0;
      if (toForget.length > 0) {
        const upd = db.prepare(
          `UPDATE memory_atoms SET status = 'forgotten', updated_at = ? WHERE atom_id = ?`,
        );
        const delFts = db.prepare('DELETE FROM memory_atoms_fts WHERE atom_id = ?');
        for (const r of toForget) {
          upd.run(nowIso, r.atom_id);
          delFts.run(r.atom_id);
          forgotten += 1;
        }
      }

      const toPurge = db
        .prepare(
          `SELECT atom_id FROM memory_atoms
           WHERE status = 'forgotten' AND updated_at <= ?`,
        )
        .all(purgeCutoff)                              ;

      let purged = 0;
      if (toPurge.length > 0) {
        const delFts = db.prepare('DELETE FROM memory_atoms_fts WHERE atom_id = ?');
        const delRow = db.prepare('DELETE FROM memory_atoms WHERE atom_id = ?');
        for (const r of toPurge) {
          delFts.run(r.atom_id);
          delRow.run(r.atom_id);
          purged += 1;
        }
      }

      return { expired, forgotten, purged };
    });
  }

          mapAtomRow(r                         )                 {
    let entities           = [];
    try {
      const parsed = JSON.parse(String(r.entities_json ?? '[]'));
      if (Array.isArray(parsed)) entities = parsed.map((x) => String(x));
    } catch {
      entities = [];
    }
    return {
      atomId: String(r.atom_id),
      parentMemId: String(r.parent_mem_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      visibility: String(r.visibility)                    ,
      ownerPersonId: r.owner_person_id == null ? null : String(r.owner_person_id),
      atomType: String(r.atom_type)                ,
      content: String(r.content),
      entities,
      importance: Number(r.importance ?? 0.5),
      confidence: Number(r.confidence ?? 0.7),
      decayType: String(r.decay_type ?? 'exponential')                 ,
      ttlDays: Number(r.ttl_days ?? 30),
      eventAt: r.event_at == null ? null : String(r.event_at),
      expiresAt: String(r.expires_at),
      status: String(r.status)                  ,
      reinforcementCount: Number(r.reinforcement_count ?? 0),
      lastAccessedAt: String(r.last_accessed_at),
      lastReinforcedAt: r.last_reinforced_at == null ? null : String(r.last_reinforced_at),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ---- Raw Memory Sources Provenance (Isolated from FTS & Vectors) ----

  saveMemorySource(params   
                           
                            
                                
                                          
                                       
                                 
                            
                                
                            
                           
        
                            
   )                     {
    const sourceId = `src_${randomUUID().slice(0, 12)}`;
    const rawText = params.messages
      .map((m) => `${m.speaker ?? m.role}: ${m.text}`)
      .join('\n')
      .slice(0, 12_000);
    const messagesJson = JSON.stringify(params.messages);
    this.db
      .prepare(
        `INSERT INTO memory_sources(
          source_id, mem_id, role_id, audience_id, visibility, session_id,
          messages_json, raw_text, char_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sourceId,
        params.memId,
        params.roleId,
        params.audienceId,
        params.visibility,
        params.sessionId ?? null,
        messagesJson,
        rawText,
        rawText.length,
        params.nowIso,
      );
    return {
      sourceId,
      memId: params.memId,
      roleId: params.roleId,
      audienceId: params.audienceId,
      visibility: params.visibility,
      sessionId: params.sessionId ?? null,
      messages: params.messages,
      rawText,
      charCount: rawText.length,
      createdAt: params.nowIso,
    };
  }

  getMemorySources(memId        )                       {
    const rows = this.db
      .prepare('SELECT * FROM memory_sources WHERE mem_id = ? ORDER BY created_at DESC LIMIT 8')
      .all(memId)                             ;
    return rows.map((r) => {
      let messages                                 = [];
      try {
        const parsed = JSON.parse(String(r.messages_json ?? '[]'));
        if (Array.isArray(parsed)) messages = parsed;
      } catch {
        messages = [];
      }
      return {
        sourceId: String(r.source_id),
        memId: String(r.mem_id),
        roleId: String(r.role_id),
        audienceId: String(r.audience_id),
        visibility: String(r.visibility)                    ,
        sessionId: r.session_id == null ? null : String(r.session_id),
        messages,
        rawText: String(r.raw_text ?? ''),
        charCount: Number(r.char_count ?? 0),
        createdAt: String(r.created_at),
      };
    });
  }

  // ---- Active-Only Reinforcement, Archive / Restore, Forget & Missed-Day Decay ----

  /**
   * STRICT ACTIVE-ONLY ACCESS REINFORCEMENT:
   * Only called when the model explicitly invokes memory tools (`recall_long_term_memory`,
   * `read_memory_evidence` page 0, or `recall_read` page 0).
   * Passive automatic cue injection NEVER calls this method!
   */
  reinforceMemoryExplicit(memId        , nowIso        )          {
    return this.runAtomic((db) => {
      const res = db
        .prepare(
          `UPDATE memories
           SET active_access_count = active_access_count + 1.0,
               hit_count = hit_count + 1,
               last_hit_at = ?
           WHERE mem_id = ? AND status IN ('active', 'adopted')`,
        )
        .run(nowIso, memId);
      if (Number(res.changes) === 0) return false;
      const activeAtoms = db
        .prepare(`SELECT atom_id FROM memory_atoms WHERE parent_mem_id = ? AND status = 'active'`)
        .all(memId)                              ;
      for (const a of activeAtoms) {
        this.reinforceFactAtom(a.atom_id, nowIso);
      }
      return true;
    });
  }

  archiveMemory(memId        , reason        , nowIso        )          {
    return this.runAtomic((db) => {
      const res = db
        .prepare(
          `UPDATE memories
           SET status = 'aged', archived_at = ?, archive_reason = ?, closed_at = COALESCE(closed_at, ?)
           WHERE mem_id = ?`,
        )
        .run(nowIso, reason.slice(0, 200), nowIso, memId);
      if (Number(res.changes) === 0) return false;
      db.prepare('DELETE FROM memories_fts WHERE mem_id = ?').run(memId);
      db.prepare(
        `UPDATE memory_atoms SET status = 'dormant', updated_at = ?
         WHERE parent_mem_id = ? AND status = 'active'`,
      ).run(nowIso, memId);
      return true;
    });
  }

  restoreArchivedMemory(memId        , nowIso        )          {
    return this.runAtomic((db) => {
      const row = db
        .prepare('SELECT title, content, spoken_prefix FROM memories WHERE mem_id = ?')
        .get(memId)                                                                            ;
      if (!row) return false;
      db.prepare(
        `UPDATE memories
         SET status = 'active', archived_at = NULL, archive_reason = NULL, closed_at = NULL, last_hit_at = ?
         WHERE mem_id = ?`,
      ).run(nowIso, memId);
      db.prepare('DELETE FROM memories_fts WHERE mem_id = ?').run(memId);
      const ftsDoc = tokensToFtsDoc(
        tokenize(`${String(row.title ?? '')} ${String(row.content ?? '')} ${String(row.spoken_prefix ?? '')}`),
      );
      db.prepare('INSERT INTO memories_fts(mem_id, tokens) VALUES (?, ?)').run(memId, ftsDoc);

      const dormantAtoms = db
        .prepare(`SELECT * FROM memory_atoms WHERE parent_mem_id = ? AND status = 'dormant'`)
        .all(memId)                             ;
      for (const a of dormantAtoms) {
        const computed = computeAtomTtl({
          atomType: String(a.atom_type)                ,
          importance: Number(a.importance ?? 0.5),
          reinforcementCount: Number(a.reinforcement_count ?? 0),
          nowIso,
        });
        db.prepare(
          `UPDATE memory_atoms SET status = 'active', expires_at = ?, updated_at = ? WHERE atom_id = ?`,
        ).run(computed.expiresAt, nowIso, String(a.atom_id));
      }
      return true;
    });
  }

  forgetMemory(memId        , reason        , nowIso        )          {
    return this.runAtomic((db) => {
      const res = db
        .prepare(
          `UPDATE memories
           SET status = 'retracted', archive_reason = ?, closed_at = COALESCE(closed_at, ?)
           WHERE mem_id = ?`,
        )
        .run(reason.slice(0, 200), nowIso, memId);
      if (Number(res.changes) === 0) return false;
      db.prepare('DELETE FROM memories_fts WHERE mem_id = ?').run(memId);
      const atoms = db
        .prepare('SELECT atom_id FROM memory_atoms WHERE parent_mem_id = ?')
        .all(memId)                              ;
      for (const a of atoms) {
        db.prepare('DELETE FROM memory_atoms_fts WHERE atom_id = ?').run(a.atom_id);
        db.prepare(`UPDATE memory_atoms SET status = 'forgotten', updated_at = ? WHERE atom_id = ?`).run(
          nowIso,
          a.atom_id,
        );
      }
      return true;
    });
  }

  /**
   * Missed-Days Compensated Daily Importance Decay (aligned with `DecayScheduler` + `MemoryEngine.apply_daily_decay`):
   *   - Computes calendar days elapsed since `last_decay_date` (no duplicate decay on same day!)
   *   - Active explicit accesses reduce effective daily decay rate: `effRate = dailyRate / (1 + 0.35 * active_access_count)`
   *   - Multiplies `active_access_count` by `0.5^days` after applying decay so stale hotspots fade out
   *   - Protects memories with `essential = 1` or `importance >= protectImportanceThreshold`
   *   - Optionally auto-archives very old low-importance memories (restorable!)
   */
  applyMissedDaysDecay(
    nowIso        ,
    opts   
                                       
                                                   
                                            
                                        
                                              
                                     
                                  
      = {},
  )                        {
    const todayStr = nowIso.slice(0, 10);
    const dailyRate = Math.max(0, Math.min(0.25, opts.dailyDecayRate ?? 0.005));
    const protectThreshold = Math.max(0.5, Math.min(1.0, opts.protectImportanceThreshold ?? 0.85));
    const autoArchiveEnabled = opts.autoArchiveEnabled !== false;
    const explicitAutoArchiveDays = opts.autoArchiveDays !== undefined ? Math.max(1, opts.autoArchiveDays) : null;
    const autoArchiveImportance = Math.max(0.05, Math.min(0.8, opts.autoArchiveImportance ?? 0.25));

    return this.runAtomic((db) => {
      const prevState = this.getSchedulerState('decay_scheduler');
      const lastDate = typeof prevState?.lastDecayDate === 'string' ? prevState.lastDecayDate : null;
      let daysToApply = opts.forceDays ?? 0;

      if (daysToApply <= 0) {
        if (!lastDate) {
          daysToApply = 1;
        } else if (lastDate >= todayStr) {
          return {
            missedDays: 0,
            decayedMemories: 0,
            autoArchived: 0,
            lastDecayDate: lastDate,
          };
        } else {
          const prevMs = Date.parse(`${lastDate}T00:00:00.000Z`);
          const todayMs = Date.parse(`${todayStr}T00:00:00.000Z`);
          daysToApply = Math.max(1, Math.min(90, Math.round((todayMs - prevMs) / MS_PER_DAY)));
        }
      }

      const rows = db
        .prepare(
          `SELECT mem_id, visibility, importance, active_access_count, essential, ingested_at, last_hit_at
           FROM memories WHERE status IN ('active', 'adopted')`,
        )
        .all()           
                       
                           
                           
                                    
                          
                            
                                   
        ;

      const updStmt = db.prepare(
        `UPDATE memories SET importance = ?, active_access_count = ? WHERE mem_id = ?`,
      );
      const nowMs = Date.parse(nowIso) || Date.now();
      let decayedMemories = 0;
      let autoArchived = 0;

      for (const r of rows) {
        const curImp = Number(r.importance ?? 0.5);
        const curAcc = Math.max(0, Number(r.active_access_count ?? 0));
        const nextAcc = Number((curAcc * Math.pow(0.5, daysToApply)).toFixed(4));

        if (Number(r.essential) === 1 || curImp >= protectThreshold) {
          if (nextAcc !== curAcc) {
            updStmt.run(curImp, nextAcc, r.mem_id);
          }
          continue;
        }

        const effRate = dailyRate / (1.0 + 0.35 * curAcc);
        const nextImp = Math.max(0.05, Number((curImp * Math.pow(1.0 - effRate, daysToApply)).toFixed(4)));
        updStmt.run(nextImp, nextAcc, r.mem_id);
        decayedMemories += 1;

        if (autoArchiveEnabled && nextImp < autoArchiveImportance) {
          const refIso = r.last_hit_at ?? r.ingested_at;
          const ageDays = (nowMs - (Date.parse(refIso) || nowMs)) / MS_PER_DAY;
          const rowArchiveDays =
            explicitAutoArchiveDays ??
            (r.visibility === 'group_public' || opts.fieldType === 'public_group'
              ? PUBLIC_GROUP_LIVING_MEMORY_PRIORS.autoArchiveDays
              : STRUCTURAL_DEFAULT_LIVING_MEMORY_PRIORS.autoArchiveDays);
          if (ageDays >= rowArchiveDays) {
            this.archiveMemory(
              r.mem_id,
              `auto_archive(age=${Math.round(ageDays)}d,imp=${nextImp.toFixed(2)})`,
              nowIso,
            );
            autoArchived += 1;
          }
        }
      }

      this.setSchedulerState(
        'decay_scheduler',
        { lastDecayDate: todayStr, lastRunAt: nowIso, lastDaysApplied: daysToApply },
        nowIso,
      );

      return {
        missedDays: daysToApply,
        decayedMemories,
        autoArchived,
        lastDecayDate: todayStr,
      };
    });
  }

  // ---- Scheduler State & Embedding Provider Fingerprint ----

  getSchedulerState(key        )                                 {
    const row = this.db
      .prepare('SELECT value_json FROM decay_scheduler_state WHERE state_key = ?')
      .get(key)                                       ;
    if (!row?.value_json) return null;
    try {
      return JSON.parse(row.value_json)                           ;
    } catch {
      return null;
    }
  }

  setSchedulerState(key        , value                         , nowIso        )       {
    this.db
      .prepare(
        `INSERT INTO decay_scheduler_state(state_key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(state_key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), nowIso);
  }

  checkAndUpdateEmbeddingFingerprint(fingerprint        , nowIso        )   
                              
                                     
    {
    const prev = this.getSchedulerState('embedding_provider_fingerprint');
    const prevFp = typeof prev?.fingerprint === 'string' ? prev.fingerprint : null;
    const changed = prevFp !== null && prevFp !== fingerprint;
    this.setSchedulerState(
      'embedding_provider_fingerprint',
      { fingerprint, previous: prevFp, needsVectorRebuild: changed },
      nowIso,
    );
    return { changed, previous: prevFp };
  }

  listMemoriesMissingEmbeddingModel(
    modelId        ,
    limit = 24,
  )                                                                                      {
    const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
    const rows = this.db
      .prepare(
        `SELECT m.mem_id, m.title, m.content
         FROM memories m
         WHERE m.status IN ('active', 'pending_confirm')
           AND NOT EXISTS (
             SELECT 1 FROM memories_vec_chunks vc
             WHERE vc.mem_id = m.mem_id AND vc.model_id = ?
           )
         ORDER BY COALESCE(m.last_hit_at, m.ingested_at) DESC
         LIMIT ?`,
      )
      .all(modelId, safeLimit)                                                             ;
    return rows.map((r) => ({
      memId: String(r.mem_id),
      title: String(r.title ?? ''),
      content: String(r.content ?? ''),
    }));
  }

  // ---- Explainable Recall Traces ----

  recordRecallTrace(input   
                              
                                       
                            
                                
                               
                                           
                               
                             
                                
                                  
                                                                     
                                                          
                                             
                                       
                              
                                 
                               
   )                    {
    const traceId = input.traceId ?? `rtr_${randomUUID().slice(0, 12)}`;
    const queryHash = createHash('sha256').update(input.queryText || '').digest('hex').slice(0, 16);
    const queryPreview = input.includeQueryPreview !== false ? input.queryText.slice(0, 140) : null;
    const intent = input.intent ?? 'default';
    const docWeight = Number((input.docWeight ?? 0.65).toFixed(3));
    const graphWeight = Number((input.graphWeight ?? 0.35).toFixed(3));
    const routes = input.routes ?? {};
    const candidates = (input.candidates ?? []).slice(0, 20);
    const injectedIds = (input.injectedIds ?? []).slice(0, 50);
    const notes = (input.notes ?? []).slice(0, 20);
    const totalMs = Number((input.totalMs ?? 0).toFixed(2));
    const maxRecords = Math.max(20, input.maxRecords ?? 120);

    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO recall_traces(
          trace_id, session_id, role_id, audience_id, query_hash, query_preview,
          agentic, intent, doc_weight, graph_weight, routes_json, candidates_json,
          injected_ids_json, notes_json, total_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(trace_id) DO UPDATE SET
          injected_ids_json = excluded.injected_ids_json,
          notes_json = excluded.notes_json,
          total_ms = excluded.total_ms`,
      ).run(
        traceId,
        input.sessionId ?? null,
        input.roleId,
        input.audienceId,
        queryHash,
        queryPreview,
        input.agentic ? 1 : 0,
        intent,
        docWeight,
        graphWeight,
        JSON.stringify(routes),
        JSON.stringify(candidates),
        JSON.stringify(injectedIds),
        JSON.stringify(notes),
        totalMs,
        input.createdAt,
      );

      // Ring-buffer cap so recall_traces never grows unbounded
      db.prepare(
        `DELETE FROM recall_traces
         WHERE trace_id NOT IN (
           SELECT trace_id FROM recall_traces ORDER BY created_at DESC LIMIT ?
         )`,
      ).run(maxRecords);

      return {
        traceId,
        sessionId: input.sessionId ?? null,
        roleId: input.roleId,
        audienceId: input.audienceId,
        queryHash,
        queryPreview,
        agentic: Boolean(input.agentic),
        intent,
        docWeight,
        graphWeight,
        routes,
        candidates,
        injectedIds,
        notes,
        totalMs,
        createdAt: input.createdAt,
      };
    });
  }

  listRecallTraces(params   
                             
                                 
                            
    = {})                      {
    let sql = 'SELECT * FROM recall_traces WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 50)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      traceId: String(r.trace_id),
      sessionId: r.session_id == null ? null : String(r.session_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      queryHash: String(r.query_hash),
      queryPreview: r.query_preview == null ? null : String(r.query_preview),
      agentic: Number(r.agentic ?? 0) === 1,
      intent: String(r.intent ?? 'default'),
      docWeight: Number(r.doc_weight ?? 0.65),
      graphWeight: Number(r.graph_weight ?? 0.35),
      routes: JSON.parse(String(r.routes_json ?? '{}'))                                        ,
      candidates: JSON.parse(String(r.candidates_json ?? '[]'))                          ,
      injectedIds: JSON.parse(String(r.injected_ids_json ?? '[]'))            ,
      notes: JSON.parse(String(r.notes_json ?? '[]'))            ,
      totalMs: Number(r.total_ms ?? 0),
      createdAt: String(r.created_at),
    }));
  }
}


//# sourceURL=packages\storage\src\living-memory-store.ts