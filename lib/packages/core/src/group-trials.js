import { createHash } from 'node:crypto';
                                                                   
                                                      

                                                                               
                                    
                
                                                        
                                                                      
  
                                                             
                                                                                       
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
  if (Math.min(yes, no, refused) < 0 || yes + no + refused < 5) return 0;
  return refused >= 2 || no >= 0.8 * (yes + no + refused) ? 0.05 : 0;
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
    const rule = { ...current, threshold: Math.min(1, current.threshold + adjustment) };
    const source = session.active ? 'session' : group.active ? 'audience' : ctx.baseSource;
    return { rule, source, feedback, suggested, adjustment, group, session, used: ledger.usedToday };
  }

  manage(ctx         , request                         )                          {
    const layer = request.layer;
    if (layer !== 'audience' && layer !== 'session') throw new Error('请选择本群或当前会话');
    const state = this.resolve(ctx);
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
    const skips = { daily: 0, interval: 0, decision: 0, other: 0 };
    for (const row of recent) {
      let n;
      try { n = JSON.parse(String(row.notes_json)); } catch { continue; }
      if (n?.source !== 'companion_bridge_v1') continue;
      if (n.reason === 'group_daily_interject_budget_exhausted') skips.daily++;
      else if (n.reason === 'group_interject_min_interval') skips.interval++;
      else if (n.stage === 'decision_gate') {
        skips.decision++;
      } else skips.other++;
    }
    // Accepted scores are saved on generations. Sample the same latest 100 decisions
    // across both sources, and exclude explicit mentions and unscored fast-gate rules.
    const decisions = this.storage.connection.prepare(`
      SELECT score,accepted FROM (
        SELECT decision_score AS score,1 AS accepted,created_at AS at,session_id FROM turn_telemetry
        WHERE role_id=? AND audience_id=? AND output_tokens>0 AND decision_score IS NOT NULL
          AND json_valid(sidecar_trace_json) AND json_extract(sidecar_trace_json,'$.trajectory.scenario')='interjection'
        UNION ALL
        SELECT json_extract(notes_json,'$.score'),0,occurred_at,session_id FROM channel_observations
        WHERE role_id=? AND audience_id=? AND outcome_code='VOLUNTARY_SILENCE_GROUP_SKIP'
          AND json_valid(notes_json) AND json_extract(notes_json,'$.stage')='decision_gate'
          AND json_extract(notes_json,'$.source')='companion_bridge_v1'
      ) WHERE (? IS NULL OR session_id=?) AND score BETWEEN 0 AND 1
        ORDER BY julianday(at) DESC LIMIT 100`).all(ctx.roleId,ctx.audienceId,ctx.roleId,ctx.audienceId,
          layer === 'session' ? ctx.sessionId : null,ctx.sessionId);
    const view = {
      scoredAccepted:decisions.filter(x=>x.accepted).length,
      scoredSkipped:decisions.filter(x=>!x.accepted).length,
      revision, layer, until: active?.until ?? null, effective: state.rule, source: state.source,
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
        crossed: decisions.filter(x=> x.accepted
          ? Number(x.score) >= state.rule.threshold && Number(x.score) < rule.threshold
          : Number(x.score) < state.rule.threshold && Number(x.score) >= rule.threshold).length,
        scored: decisions.length, remaining: Math.max(0, rule.daily - state.used) };
    }
    if (request.token !== token) throw new Error('配置已变化，请重新预览');
    const trial        = { rule, until: ctx.now + hours * 3600000, adaptive, baseline: state.feedback };
    this.storage.domain.upsertConfigLayer({ ...target, config: { ...trial } });
    return this.manage(ctx, { action: 'inspect', layer });
  }
}


//# sourceURL=packages\core\src\group-trials.ts