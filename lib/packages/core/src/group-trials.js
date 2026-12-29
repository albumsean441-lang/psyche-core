import { createHash } from 'node:crypto';
                                                                   
import { interjectionWindow,                                           } from './fast-gate.js';
import { groupAdmissionView } from './group-audit.js';

                                                                                                         
const reserveBlock = 'im_evening_reserve_v1';
function parseReserve(value         )                             {
  const v = value                                 ;
  if (v?.mode === 'off') return undefined;
  if (!v || (v.mode !== 'observe' && v.mode !== 'enforce') ||
      !Number.isSafeInteger(v.count) || v.count < 1 || v.count > 199) {
    throw new Error('请选择仅观察或启用，并填写 1 到 199 的整数');
  }
  return { count: v.count, mode: v.mode };
}
                                    
                
                                                        
                                                                      
  
                                                             
                                                                                       
const blockName = 'im_trial_v1';

function validateRule(value         )            {
  const v = value             ;
  if (!v || !Number.isFinite(v.threshold) || v.threshold < 0 || v.threshold > 1 ||
      !Number.isSafeInteger(v.daily) || v.daily < 1 || v.daily > 200 ||
      !Number.isSafeInteger(v.interval) || v.interval < 1 || v.interval > 3600) {
    throw new Error('阈值应在 0 到 1 之间，每日上限 1 到 200 次，间隔 1 到 3600 秒');
  }
  return { threshold: v.threshold, daily: v.daily, interval: v.interval };
}

// Only a conservative tightening is eligible. Neither quota nor cooldown is
// ever relaxed by feedback. Each trial uses its own baseline, never compounds.
export function feedbackAdjustment(before          , after          )         {
  const yes = after.yes - before.yes;
  const no = after.no - before.no;
  const refused = after.refused - before.refused;
  // The legacy "no" counter measures an unobserved response, not a vote.
  if (Math.min(yes, no, refused) < 0 || yes + refused < 5) return 0;
  return refused >= 2 ? 0.05 : 0;
}

export class GroupTrials {
          storage                  ;
          gate                 ;
  constructor(storage                  , gate                 ) {
    this.storage = storage;
    this.gate = gate;
  }

          read(ctx         , layer       ) {
    const key = JSON.stringify([ctx.roleId, ctx.audienceId, layer === 'session' ? ctx.sessionId : null]);
    const row = this.storage.domain.getConfigLayer(layer, key, blockName);
    const revision = row?.revision ?? 0;
    let active               = null;
    if (row) {
      try {
        const trial = JSON.parse(row.configJson)         ;
        if (Number.isSafeInteger(trial.until) && trial.until > ctx.now &&
            trial.baseline && [trial.baseline.yes, trial.baseline.no, trial.baseline.refused].every(Number.isSafeInteger)) {
          active = { ...trial, rule: validateRule(trial.rule) };
        }
      } catch { /* A corrupt trial must not block the inherited policy. */ }
    }
    return { key, revision, active };
  }

  resolve(ctx         ) {
    const group = this.read(ctx, 'audience');
    const session = this.read(ctx, 'session');
    const winner = session.active ?? group.active;
    const ledger = this.gate.getGroupLedger(ctx.roleId, ctx.audienceId, ctx.now);
    const feedback = { yes: ledger.acknowledgedCount, no: ledger.ignoredCount, refused: ledger.refusalCount };
    const suggested = winner ? feedbackAdjustment(winner.baseline, feedback) : 0;
    const adjustment = winner?.adaptive === true && ctx.evolution === 'auto' ? suggested : 0;
    const current = winner?.rule ?? ctx.base;
    const row = this.storage.domain.getConfigLayer('audience', group.key, reserveBlock);
    let reserve                            ;
    if (row) {
      try { reserve = parseReserve(JSON.parse(row.configJson)); } catch { /* Ignore invalid overrides. */ }
    }
    const rule            = { ...current, threshold: Math.min(1, current.threshold + adjustment),
      ...(reserve && { reserve }) };
    const source = session.active ? 'session' : group.active ? 'audience' : ctx.baseSource;
    return { rule, source, feedback, suggested, adjustment, group, session, used: ledger.usedToday,
      reserveRevision: row?.revision ?? 0 };
  }

  manage(ctx         , request                         )                          {
    const layer = request.layer;
    if (layer !== 'audience' && layer !== 'session') throw new Error('请选择本群或当前会话');
    const state = this.resolve(ctx);
    if (request.action === 'schedule') {
      if (layer !== 'audience' || request.revision !== state.reserveRevision) throw new Error('群设置已变化，请刷新');
      const reserve = parseReserve(request.reserve);
      if (reserve && reserve.count >= ctx.base.daily) throw new Error('预留次数必须小于本群每日上限');
      this.storage.domain.upsertConfigLayer({ layerKind: 'audience', scopeKey: state.group.key,
        blockName: reserveBlock, expectedRevision: state.reserveRevision,
        config: reserve ? { ...reserve } : { mode: 'off' }, nowIso: new Date(ctx.now).toISOString() });
      return this.manage(ctx, { action: 'inspect', layer });
    }
    const selected = layer === 'session' ? state.session : state.group;
    const { active, key, revision } = selected;
    const target = { layerKind: layer, scopeKey: key, blockName, expectedRevision: revision,
      nowIso: new Date(ctx.now).toISOString() }         ;
    if (request.action === 'rollback') {
      if (!active || request.revision !== revision) throw new Error('试验已到期或已变更，请刷新');
      this.storage.domain.upsertConfigLayer({ ...target, config: {} });
      return this.manage(ctx, { action: 'inspect', layer });
    }
    const recent = this.storage.connection.prepare(
      `SELECT notes_json FROM channel_observations
       WHERE role_id=? AND audience_id=? AND outcome_code='VOLUNTARY_SILENCE_GROUP_SKIP'
       AND (? IS NULL OR session_id=?) ORDER BY julianday(occurred_at) DESC LIMIT 100`,
    ).all(ctx.roleId, ctx.audienceId, layer === 'session' ? ctx.sessionId : null, ctx.sessionId);
    const skips = { daily: 0, interval: 0, decision: 0, other: 0, reserved: 0 };
    let sampled = 0, above = 0;
    for (const row of recent) {
      let n;
      try { n = JSON.parse(String(row.notes_json)); } catch { continue; }
      if (n?.source !== 'companion_bridge_v1') continue;
      if (typeof n.reserveProbe === 'boolean') { sampled++; if (n.reserveProbe) above++; }
      if (n.reason === 'group_evening_reserved') skips.reserved++;
      else if (n.reason === 'group_daily_interject_budget_exhausted') skips.daily++;
      else if (n.reason === 'group_interject_min_interval') skips.interval++;
      else if (n.stage === 'decision_gate') {
        skips.decision++;
      } else skips.other++;
    }
    // Count an admission at the gate, including those without a generation.
    // Old releases only recorded accepted scores on generated turns.
    const decisions = this.storage.connection.prepare(`
      SELECT score,accepted,failure,locked,legacy FROM (
        SELECT score,1 AS accepted,admitted_at AS at,session_id,
          json_extract(decision_json,'$.failure') AS failure,0 AS locked,0 AS legacy
        FROM group_admission_audit WHERE role_id=? AND audience_id=? AND json_valid(decision_json)
        UNION ALL
        SELECT decision_score AS score,1 AS accepted,created_at AS at,session_id,
          json_extract(sidecar_trace_json,'$.trajectory.classifierFailure'),0,1 FROM turn_telemetry
        WHERE role_id=? AND audience_id=? AND output_tokens>0 AND decision_score IS NOT NULL
          AND json_valid(sidecar_trace_json) AND json_extract(sidecar_trace_json,'$.trajectory.scenario')='interjection'
          AND json_extract(sidecar_trace_json,'$.trajectory.admissionId') IS NULL
        UNION ALL
        SELECT json_extract(notes_json,'$.score'),0,occurred_at,session_id,
          json_extract(notes_json,'$.classifierFailure'),coalesce(json_extract(notes_json,'$.hardHold'),0),0 FROM channel_observations
        WHERE role_id=? AND audience_id=? AND outcome_code='VOLUNTARY_SILENCE_GROUP_SKIP'
          AND json_valid(notes_json) AND json_extract(notes_json,'$.stage')='decision_gate'
          AND json_extract(notes_json,'$.source')='companion_bridge_v1'
      ) WHERE (? IS NULL OR session_id=?) AND score BETWEEN 0 AND 1
        ORDER BY julianday(at) DESC LIMIT 100`).all(ctx.roleId,ctx.audienceId,ctx.roleId,ctx.audienceId,ctx.roleId,ctx.audienceId,
          layer === 'session' ? ctx.sessionId : null,ctx.sessionId);
    const failures = { configuration:0, timeout:0, http:0, invalid_json:0, missing_score:0, network:0 };
    for (const d of decisions) {
      if (typeof d.failure === 'string' && Object.hasOwn(failures, d.failure)) {
        failures[d.failure                         ]++;
      }
    }
    const delivered = this.storage.connection.prepare(`
      SELECT json_extract(notes_json,'$.alignmentEvidence.label') AS label FROM channel_observations
      WHERE role_id=? AND audience_id=? AND outcome_code='DELIVERED_OK' AND json_valid(notes_json)
        AND json_extract(notes_json,'$.source')='companion_bridge_v1' AND (? IS NULL OR session_id=?)
      ORDER BY julianday(occurred_at) DESC LIMIT 100`).all(ctx.roleId,ctx.audienceId,
        layer === 'session' ? ctx.sessionId : null,ctx.sessionId);
    // The latest 100 skips may cover only minutes in a busy room. Keep a
    // separate denominator for eligible 20:00–24:00 quota blocks.
    const since = new Date(ctx.now - 7 * 86_400_000).toISOString();
    const evening = this.storage.connection.prepare(`
      SELECT COUNT(*) AS sampled, COALESCE(SUM(json_extract(notes_json,'$.reserveProbe')),0) AS above
        FROM channel_observations WHERE role_id=? AND audience_id=?
          AND outcome_code='VOLUNTARY_SILENCE_GROUP_SKIP' AND (? IS NULL OR session_id=?)
          AND julianday(occurred_at) BETWEEN julianday(?) AND julianday(?)
          AND json_valid(notes_json) AND json_extract(notes_json,'$.source')='companion_bridge_v1'
          AND json_extract(notes_json,'$.reason')='group_daily_interject_budget_exhausted'
          AND json_type(notes_json,'$.reserveProbe') IN ('true','false')`).get(
        ctx.roleId, ctx.audienceId, layer === 'session' ? ctx.sessionId : null, ctx.sessionId,
        since, new Date(ctx.now).toISOString());
    const view = {
      failures, evening,
      admissions:groupAdmissionView(this.storage,ctx,layer==='session'),
      legacyAccepted:decisions.filter(x=>x.legacy).length,
      locked:decisions.filter(x=>x.locked).length,
      quotes: { delivered: delivered.length, confirmed: delivered.filter(d=>d.label==='confirmed').length,
        corrected: delivered.filter(d=>d.label==='corrected').length },
      scoredAccepted:decisions.filter(x=>x.accepted).length,
      scoredSkipped:decisions.filter(x=>!x.accepted).length,
      revision, layer, until: active?.until ?? null, effective: state.rule, source: state.source,
      reserveRevision: state.reserveRevision, sampled, above,
      window: interjectionWindow(ctx.now, state.rule.daily, state.used, state.rule.reserve),
      used: state.used, skips, suggested: state.suggested, adjustment: state.adjustment,
      autoAvailable: ctx.evolution === 'auto', adaptive: active?.adaptive === true,
      shadowed: layer === 'audience' && !!state.session.active,
    };
    if (request.action === 'inspect') return view;
    if (active) throw new Error('请先撤销当前层的试验');
    if (view.shadowed) throw new Error('当前会话有优先级更高的试验，请先撤销');
    if (request.action !== 'preview' && request.action !== 'apply') throw new Error('未知操作');
    const rule = validateRule(request.rule);
    const hours = request.hours;
    if (hours !== 1 && hours !== 6 && hours !== 24) throw new Error('仅支持 1、6 或 24 小时');
    const adaptive = request.adaptive === true;
    if (adaptive && !view.autoAvailable) throw new Error('当前演化模式仅允许手动设置');
    const token = createHash('sha256').update(JSON.stringify([
      key, ctx.sessionId, state.group.revision, state.session.revision, state.source, state.rule,
      rule, hours, adaptive, ctx.evolution,
    ])).digest('hex');
    if (request.action === 'preview') {
      return { ...view, token, proposed: rule, hours,
        crossed: decisions.filter(x=> !x.locked && (x.accepted
          ? Number(x.score) >= state.rule.threshold && Number(x.score) < rule.threshold
          : Number(x.score) < state.rule.threshold && Number(x.score) >= rule.threshold)).length,
        scored: decisions.length,
        remaining: interjectionWindow(ctx.now, rule.daily, state.used, state.rule.reserve).available };
    }
    if (request.token !== token) throw new Error('配置已变化，请重新预览');
    const trial        = { rule, until: ctx.now + hours * 3600000, adaptive, baseline: state.feedback };
    this.storage.domain.upsertConfigLayer({ ...target, config: { ...trial } });
    return this.manage(ctx, { action: 'inspect', layer });
  }
}


//# sourceURL=packages\core\src\group-trials.ts