                                                                   
                                                                          
import { readTurnIntent } from './turn-intent.js';

/** Bounded linguistic proxies, not a measurement of the speaker's mental state.
 * Missing continuity and alignment have neutral priors; omit them from empirical means.
 */
export function turnSignals(text        , elapsed               , expected        , friction         , intent = readTurnIntent(text)) {
  const { horizon, corrected, confirmed } = intent;
  const hostile = friction || intent.hostile;
  const feedback = corrected ? -1 : confirmed ? 1 : 0;
  const units = Array.from(text.replace(/\s+/gu, '')).length;
  return {
    horizon, corrected, hostile,
    polarity: hostile ? -1 : feedback,
    alignmentObserved: feedback !== 0,
    gapObserved: elapsed !== null,
    effectiveness: {
      maintenance: elapsed === null ? 0.5 : Math.exp(-elapsed / Math.max(60, expected)),
      engagementDepth: Math.min(1, Math.log1p(units) / Math.log1p(120)),
      criterionAlignment: (feedback + 1) / 2,
      adverseHostility: Number(hostile),
    },
  };
}

               
                                       
                                                                                                         
                                                      
                                                                           
                                                                      
  

/** Reuse completed-turn telemetry across restarts. Gate skips, request errors and
 * absent RPC results are never counted as zero-valued measurements. */
export function observedWindow(storage                  , role        , audience        ) {
  const samples           = [];
  for (const row of storage.connection.prepare(
    'SELECT sidecar_trace_json FROM turn_telemetry WHERE role_id=? AND audience_id=? ' +
    "AND output_tokens>0 AND (CASE WHEN json_valid(sidecar_trace_json) THEN json_extract(sidecar_trace_json,'$.requiresReceipt') END IS NOT 1 " +
    "OR EXISTS (SELECT 1 FROM channel_observations o WHERE o.session_id=turn_telemetry.session_id AND o.role_id=turn_telemetry.role_id " +
    "AND o.audience_id=turn_telemetry.audience_id AND o.outcome_code='DELIVERED_OK' AND json_valid(o.notes_json) " +
    "AND json_extract(o.notes_json,'$.source')='companion_bridge_v1' AND julianday(o.occurred_at)>=julianday(turn_telemetry.created_at) " +
      "AND json_extract(o.notes_json,'$.generationTraceId')=turn_telemetry.trace_id AND json_extract(o.notes_json,'$.interrupted')=0 " +
    "AND json_extract(o.notes_json,'$.deliveredCount')>0 AND json_extract(o.notes_json,'$.deliveredCount')=json_extract(o.notes_json,'$.totalCount'))) " +
    "ORDER BY julianday(created_at) DESC, rowid DESC LIMIT 20"
  ).all(role, audience)) {
    try {
      const v = JSON.parse(String(row.sidecar_trace_json));
    if (v && !v.error && !v.funnelStage && v.trajectory?.groupOnly !== true) samples.push(v);
    } catch { /* Ignore legacy malformed telemetry. */ }
  }
  const scp = samples.flatMap(v => v.scp && Number.isFinite(v.scp.symbolicCompetitionIndex) ? [v.scp] : []);
  const rec = samples.flatMap(v => v.recursiveObs && Number.isFinite(v.recursiveObs.pK) ? [v.recursiveObs] : []);
  const signals = samples.flatMap(v => v.signals?.effectiveness ? [v.signals] : []);
  const mean = (values          , prior = 0) => {
    const xs = values.filter(Number.isFinite);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : prior;
  };
  const targets = new Map                ();
  for (const r of rec) if (r.kActive && r.topTarget) targets.set(r.topTarget, (targets.get(r.topTarget) ?? 0) + 1);
  const ledger = storage.getGroupInterjectionLedger(role, audience);
  return {
    observedSamples: { turns: samples.length, scp: scp.length, recursive: rec.length },
    maintenance: mean(signals.filter(s => s.gapObserved).map(s => s.effectiveness.maintenance), 0.5),
    engagementDepth: mean(signals.map(s => s.effectiveness.engagementDepth), 0.5),
    criterionAlignment: mean(signals.filter(s => s.alignmentObserved).map(s => s.effectiveness.criterionAlignment), 0.5),
    adverseHostility: mean(signals.map(s => s.effectiveness.adverseHostility)),
    pKMean: mean(rec.map(r => r.pK)),
    pKMax: Math.max(0, ...rec.map(r => r.pK)),
    kActiveRate: mean(rec.map(r => Number(r.kActive))),
    topAttributionTarget: [...targets].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    exitIntentCount: signals.filter(s => s.closed).length,
    interjectionWeight: ledger?.weight ?? 0.7,
    acknowledgedCount: ledger?.acknowledgedCount ?? 0,
    ignoredCount: ledger?.ignoredCount ?? 0,
    refusalCount: ledger?.refusalCount ?? 0,
    floodTriggerCount: ledger?.floodTriggerCount ?? 0,
    symbolicCompetitionMean: mean(scp.map(s => s.symbolicCompetitionIndex)),
    playfulBanterCount: scp.filter(s => s.isPlayfulTaskBanter).length,
  }                                          ;
}


//# sourceURL=packages\core\src\observed-feedback.ts