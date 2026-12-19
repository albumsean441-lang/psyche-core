import { createHash } from 'node:crypto';
                                                
import { isDeepStrictEqual } from 'node:util';
                                                                                                                      
import { CompanionStorage } from '../../storage/src/index.js';
import { LivingCognitiveEngine } from './living-cognitive-engine.js';

// Tenure is bounded by confirmed deliveries, never by timer ticks. The newest
// third of a window is withheld from diagnosis for offline candidate replay.
const WINDOW = 12;
const MIN_TURNS = 6;
const MIN_METRIC = 3;

                                           
                                                                               
                                                                
                                                                                                
                                                                           
/** Local-only evaluation of one newly synthesized patch. The evaluator must
 * independently measure missing fields and both arms on the same held-out
 * cases. No prompts, raw identifiers, training examples or DB handles leave
 * the observer. The only text supplied is the new policy draft. */
                                    
                           
                            
                            
                               
                                            
                              
                            
                                                        
      
  
                                                                                                  
                                                             
  
                
                                                                                                                        
                                                                               
                       
                 
                     
                   
                               
                      
                 
  

function unit(v         ) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : undefined;
}

// DSH reports disjoint input buckets. Raw provider prompt_tokens, in contrast,
// is the total. No hit rate is inferred from missing counters.
export function cacheUsage(usage                                     ) {
  const count = (v         ) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined;
  const raw = count(usage?.prompt_tokens);
  const read = raw != null
    ? count(usage?.prompt_cache_hit_tokens) ?? count((usage?.prompt_tokens_details       )?.cached_tokens)
    : count(usage?.cacheReadTokens);
  const input = count(usage?.inputTokens);
  const write = count(usage?.cacheWriteTokens);
  const total = raw ?? (input != null ? input + (read ?? 0) + (write ?? 0) : undefined);
  if (!total || !Number.isSafeInteger(total) || read == null || read > total) return {};
  return { promptTokens: total, cacheReadTokens: read };
}

function windowData(db              , options         ) {
  // Scope by role, audience, session AND generation id. Reject partial, dry-run,
  // unmatched, interrupted and duplicate receipts. No text is selected.
  const rows = db.prepare(`
    WITH receipts AS (
      SELECT session_id, role_id, audience_id, occurred_at, outcome_code,
        CASE WHEN outcome_code='DELIVERED_OK' AND json_valid(notes_json) THEN
          CASE WHEN json_extract(notes_json,'$.source')='companion_bridge_v1'
            AND json_type(notes_json,'$.interrupted')='false'
            AND json_type(notes_json,'$.totalCount')='integer'
            AND json_type(notes_json,'$.deliveredCount')='integer'
            AND json_type(notes_json,'$.generationTraceId')='text'
            AND json_extract(notes_json,'$.deliveredCount')>0
            AND json_extract(notes_json,'$.deliveredCount')=json_extract(notes_json,'$.totalCount')
            THEN json_extract(notes_json,'$.generationTraceId') END END AS generation
      FROM channel_observations
      WHERE role_id=? AND audience_id=? AND julianday(occurred_at)<=julianday(?)
        AND (outcome_code='DELIVERED_OK' OR missingness_class='STRUCTURAL_MISSING')
      ORDER BY julianday(occurred_at) DESC, rowid DESC LIMIT 96
    )
    SELECT r.outcome_code, r.occurred_at, t.trace_id, t.l0_hash, t.prompt_tokens, t.cache_read_tokens,
      CASE WHEN json_valid(t.sidecar_trace_json) THEN json_extract(t.sidecar_trace_json,'$.trajectory.scenario') END AS scenario,
    CASE WHEN json_valid(t.sidecar_trace_json) THEN json_extract(t.sidecar_trace_json,'$.scp.predictionError') END AS residual,
      CASE WHEN json_valid(t.sidecar_trace_json) THEN json_extract(t.sidecar_trace_json,'$.signals.effectiveness.engagementDepth') END AS depth,
      CASE WHEN json_valid(t.sidecar_trace_json) THEN json_extract(t.sidecar_trace_json,'$.signals.userReplyEntropy') END AS entropy,
      CASE WHEN json_valid(t.sidecar_trace_json) THEN json_extract(t.sidecar_trace_json,'$.recursiveObs.continuitySuspended') END AS t2,
      CASE WHEN json_valid(t.style_metrics_json) THEN json_extract(t.style_metrics_json,'$.replyEntropy') END AS diversity,
      CASE WHEN json_valid(t.style_metrics_json) THEN json_extract(t.style_metrics_json,'$.cleanOutput') END AS hygiene
    FROM receipts r LEFT JOIN turn_telemetry t ON t.trace_id=r.generation AND t.session_id=r.session_id
      AND t.role_id=r.role_id AND t.audience_id=r.audience_id AND t.output_tokens>0 AND julianday(t.created_at)<=julianday(r.occurred_at)
      AND CASE WHEN json_valid(t.sidecar_trace_json) THEN
        COALESCE(json_extract(t.sidecar_trace_json, '$.trajectory.groupOnly'),0)=0 ELSE 1 END
    ORDER BY julianday(r.occurred_at) DESC, t.trace_id DESC
  `).all(options.roleId, options.audienceId, options.nowIso);
  const seen = new Set        ();
  const points          = [];
  // Prevent old, operator-bonus based passes from being reused or deduplicating new drafts.
  const hash = createHash('sha256').update(JSON.stringify([2, options.guardrailMode, options.maxCueChars, options.fieldType, options.scenarioKey]));
  let outages = 0;
  for (const row of rows) {
    if (String(row.outcome_code).startsWith('SM_')) {
      if (points.length < WINDOW) {
        outages++;
        hash.update('missing:' + row.occurred_at);
      }
      continue;
    }
    if (!row.trace_id || seen.has(String(row.trace_id))) continue;
    seen.add(String(row.trace_id));
    hash.update(String(row.trace_id) + '\n');
    points.push({
      scenario: ['direct_reply','interjection','private_dm'].includes(String(row.scenario)) ? String(row.scenario) : undefined,
      scpVarResidual: typeof row.residual === 'number' && row.residual >= 0 ? Math.min(1, row.residual) : undefined,
      userContinuationDepth: unit(row.depth),
      userReplyEntropy: unit(row.entropy),
      styleLiveliness: unit(row.diversity),
      technicalHygieneRate: unit(row.hygiene),
      kvCacheHitRate: typeof row.prompt_tokens === 'number' && row.prompt_tokens > 0 &&
        typeof row.cache_read_tokens === 'number' ? unit(row.cache_read_tokens / row.prompt_tokens) : undefined,
      l0: row.l0_hash && row.l0_hash !== 'default_l0' ? String(row.l0_hash) : undefined,
      t2: row.t2 == null ? undefined : row.t2 === 1,
    });
    if (points.length === 2 * WINDOW) break;
  }
  return { points, outages, windowId: hash.digest('hex').slice(0, 20) };
}

const metrics = ['scpVarResidual', 'userContinuationDepth', 'userReplyEntropy',
    'styleLiveliness', 'technicalHygieneRate', 'kvCacheHitRate']         ;
function summarize(points         ) {
  const coverage                         = { livingMemoryRecallPrecision: 0 };
  const values                                = { livingMemoryRecallPrecision: null };
  for (const key of metrics) {
    const numbers = points.flatMap(p => p[key] == null ? [] : [p[key]]);
    coverage[key] = numbers.length;
    values[key] = numbers.length < MIN_METRIC ? null
      : Number((numbers.reduce((a, b) => a + b, 0) / numbers.length).toFixed(5));
  }
  const hashes = points.flatMap(p => p.l0 ? [p.l0] : []);
  coverage.l0PrefixStable = hashes.length;
  coverage.t2Triggered = points.filter(p => p.t2 != null).length;
  return { coverage, values, stable: hashes.length < 2 ? null : new Set(hashes).size === 1,
    t2: coverage.t2Triggered ? points.some(p => p.t2 === true) : null };
}

// The production objective contract requires dense inputs. Use non-triggering
// priors ONLY inside the simulator. Unknown data remains null in the audit.
// Do not infer recall precision from a retrieval hit or a successful delivery.
function inputs(summary                              , options         , size        , outages        )                          {
  return {
    fieldType: options.fieldType, scenarioKey: options.scenarioKey ?? 'general', windowTurnCount: size,
    scpVarResidual: summary.values.scpVarResidual ?? 0.15,
    userContinuationDepth: summary.values.userContinuationDepth ?? 0.6,
    userReplyEntropy: summary.values.userReplyEntropy ?? 0.55,
    p6SilenceRate: outages / Math.max(1, size + outages),
    livingMemoryRecallPrecision: 0.7,
    kvCacheHitRate: summary.values.kvCacheHitRate ?? 0.85,
    l0PrefixStable: summary.stable ?? true,
    styleLiveliness: summary.values.styleLiveliness ?? 0.75,
    technicalHygieneRate: summary.values.technicalHygieneRate ?? 0.98,
    t2Triggered: summary.t2 ?? false,
  };
}

async function offlinePairs(
  evaluate                                         , request                      ,
)                              {
  try {
    // No shared references in either direction, even for nested memory deltas.
    const result = structuredClone(await evaluate(structuredClone(request)));
    if (!result || result.scopeId !== request.scopeId || result.windowId !== request.windowId ||
        !isDeepStrictEqual(result.patch, request.patch) || !Array.isArray(result.pairs) ||
        result.pairs.length !== request.holdout.length) return [];
    const pending = new Map(request.holdout.map(p => [p.caseId, p.observed]));
    const pairs                     = [];
    for (const pair of result.pairs) {
      const { caseId, baseline, counterfactual } = pair;
      const observed = pending.get(caseId);
      if (!observed || !baseline || !counterfactual ||
          !Object.entries(observed).every(([key, value]) => baseline[key                                 ] === value)) return [];
      pending.delete(caseId);
      // Bind the original draft. The shared evaluator also checks completeness,
      // scenario, sample count, safety constraints and the minimum pair count.
      pairs.push({ caseId, patch: request.patch, baseline, counterfactual });
    }
    return pairs;
  } catch {
    // An evaluator error is missing evidence, never a reason to lose a draft.
    return [];
  }
}

export function lastRsiObservation(db              , role        , audience        ) {
  const latest = db.prepare('SELECT input_summary_json FROM evolution_cycles WHERE role_id=? AND audience_id=? ' +
    'ORDER BY created_at DESC, rowid DESC LIMIT 1').get(role, audience);
  try { return JSON.parse(String(latest?.input_summary_json))?.rsiObservation ?? null; } catch { return null; }
}

export async function observeRsi(db              , opts         ) {
  const { points, outages, windowId } = windowData(db, opts);
  const current = points.slice(0, WINDOW);
  const reserve = current.length >= MIN_TURNS ? Math.floor(current.length / 3) : 0;
  const fit = current.slice(reserve);
  // Select the most frequent scenario from the training split only, never the held-out tail.
  const counts = new Map               ();
  for (const point of fit) if (point.scenario) counts.set(point.scenario,(counts.get(point.scenario) ?? 0)+1);
  const top = [...counts.entries()].sort((a,b)=>b[1]-a[1])[0];
  const scenarioKey = opts.scenarioKey ?? (top && top[1] > fit.length/2 ? top[0] : 'general');
  opts = {...opts,scenarioKey};
  // Count only measurable held-out turns. They support offline inspection,
  // never a claim about how the same turn would have gone under a new patch.
  const replay = current.slice(0, reserve).reverse().filter(p =>
    p.scpVarResidual != null || p.userContinuationDepth != null || p.userReplyEntropy != null || p.styleLiveliness != null);
  const audit = summarize(fit);
  const previous = lastRsiObservation(db, opts.roleId, opts.audienceId);
  if (!opts.evaluateOffline && !previous?.evaluatedOffline && previous?.windowId === windowId &&
      previous.status !== 'failed' && previous.version === 2) {
    return { ...previous, reused: true };
  }
  const stages             = [];
  const report = {
    version: 2, windowId, observedAt: opts.nowIso, status: 'insufficient'        ,
    fieldType: opts.fieldType, scenarioKey, offlineOnly: true, reused: false, delivered: current.length, outages,
    diagnosisTurns: fit.length, heldOut: reserve, replayedTurns: 0, baselineTurns: 0,
    ...audit, holdout: summarize(current.slice(0, reserve)), stages, cause: null                 , candidates: 0, passed: 0,
    unverified: 0, blocked: 0, predictedDelta: null                 ,
    evaluatedOffline: !!opts.evaluateOffline, pairedCandidates: 0,
  };
  if (current.length < MIN_TURNS || !['scpVarResidual', 'userContinuationDepth', 'userReplyEntropy', 'styleLiveliness']
    .some(metric => audit.values[metric] != null)) return report;

  // Use the same RSI state machine in a disposable database. Its built-in
  // TypeScript backend is fully local. No live DB handles, model, worker, tool,
  // sidecar, file-backed replay set or parameter callbacks enter this engine.
  const scratch = new CompanionStorage(':memory:');
  try {
    const engine = new LivingCognitiveEngine({
      storage: scratch, getSidecar: async () => null, getGuardrailMode: () => opts.guardrailMode,
      getMaxCueChars: () => opts.maxCueChars,
    });
    const scope = { roleId: 'offline', audienceId: 'window' };
    const currentSignals = inputs(audit, opts, fit.length, outages);
    const baseline = points.slice(WINDOW);
    if (baseline.length >= MIN_TURNS) {
      const prior = summarize(baseline);
      const initial = scratch.cognitive.getOrCreateStateMachine(scope.roleId, scope.audienceId, opts.nowIso);
      const baselineSignals = inputs(prior, opts, baseline.length, 0);
      // Only compare like-for-like measured values across non-overlapping windows.
      scratch.cognitive.saveStateMachine({ ...initial, baselineSignals: {
        ...baselineSignals,
        scpVarResidual: audit.values.scpVarResidual == null || prior.values.scpVarResidual == null
          ? currentSignals.scpVarResidual : baselineSignals.scpVarResidual,
        userContinuationDepth: audit.values.userContinuationDepth == null || prior.values.userContinuationDepth == null
          ? currentSignals.userContinuationDepth : baselineSignals.userContinuationDepth,
      } });
      report.baselineTurns = baseline.length;
    }
    const failures = Array.from({ length: Math.min(outages, 2) }, () => ({ missingnessClass: 'STRUCTURAL_MISSING' }));
    const pairedReplays                     = [];
    for (const stage of ['OBSERVE', 'CAUSAL_DIAGNOSE', 'SYNTHESIZE', 'SHADOW_REPLAY']         ) {
      if (stage === 'SYNTHESIZE' && replay.length < 2) {
        report.status = 'insufficient';
        break;
      }
      const result = await engine.stepRsiStateMachine({
        ...scope, currentSignals, nowIso: opts.nowIso, useGoldenSlicesInShadowReplay: false,
        pairedReplays: stage === 'SHADOW_REPLAY' ? pairedReplays : undefined,
        recentFailureTrajectories: stage === 'SHADOW_REPLAY'
          ? replay.map(p => ({ scpVarResidual: p.scpVarResidual, userContinuationDepth: p.userContinuationDepth, userReplyEntropy: p.userReplyEntropy,
              styleLiveliness: p.styleLiveliness }))
          : failures,
      });
      stages.push(result.previousState);
      const step = result.stepOutput;
      report.cause = step.diagnosis?.causeClass ?? report.cause;
      report.status = step.diagnosis?.freezeRecommended ? 'frozen' : 'observed';
      report.candidates += step.synthesizedCandidates.length;
      if (stage === 'SYNTHESIZE' && opts.evaluateOffline && step.nextState === 'SHADOW_REPLAY') {
        const scopeId = createHash('sha256').update(JSON.stringify([opts.roleId, opts.audienceId, opts.fieldType]))
          .digest('hex').slice(0, 24);
        const holdout = replay.map((point, i) => {
          const measured = Object.fromEntries(metrics.flatMap(k => point[k] == null ? [] : [[k, point[k]]]));
          const observed = { ...measured, fieldType: opts.fieldType, scenarioKey, windowTurnCount: 1,
            ...(point.t2 != null ? { t2Triggered: point.t2 } : {}) };
          const caseId = createHash('sha256').update(JSON.stringify([scopeId, windowId, i, observed]))
            .digest('hex').slice(0, 24);
          return { caseId, observed };
        });
        for (const c of step.synthesizedCandidates) {
          const { candidateId, cycleId, roleId, audienceId, patchKind, targetLayer, patchContent, memoryParamsDelta } = c;
          const patch = { candidateId, cycleId, roleId, audienceId, patchKind, targetLayer, patchContent, memoryParamsDelta };
          pairedReplays.push(...await offlinePairs(opts.evaluateOffline, {
            scopeId, windowId, fieldType: opts.fieldType, scenarioKey, patch, holdout,
          }));
        }
      }
      if (stage === 'SHADOW_REPLAY') {
        report.status = 'replayed';
        report.replayedTurns = replay.length;
        report.passed = step.shadowResults.filter(r => r.report.passed).length;
        report.unverified = step.shadowResults.filter(r => r.report.evidence === 'unverified').length;
        report.blocked = step.shadowResults.filter(r => r.report.evidence === 'blocked').length;
        const paired = step.shadowResults.filter(r => r.report.evidence === 'paired');
        report.pairedCandidates = paired.length;
        if (paired.length) report.predictedDelta = Math.max(...paired.map(r => r.report.predictedRewardDelta));
        if (opts.onCandidates) {
          const drafts = scratch.cognitive.listCandidates(scope).map(c=>({
            layer:c.targetLayer,kind:c.patchKind,text:c.patchContent,params:c.memoryParamsDelta,
            passed:c.shadowPassed,report:c.shadowReport,
          }));
          // Historical receipts describe one arm only. Never turn them into
          // canary observations or manufacture counterfactual outcomes.
          if (drafts.length) opts.onCandidates(windowId,drafts,null);
        }
        break;
      }
      if (step.nextState === 'OBSERVE' || step.nextState === 'QUARANTINE') break;
    }
    return report;
  } finally { scratch.close(); }
}


//# sourceURL=packages\core\src\rsi-observer.ts