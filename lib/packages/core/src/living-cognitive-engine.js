/**
 * Living Cognitive Engine (v0.3.0) — TypeScript Single-Writer Orchestrator:
 *   1. 7-State Frontier RSI State Machine (+ QUARANTINE circuit breaker):
 *      OBSERVE -> CAUSAL_DIAGNOSE -> SYNTHESIZE (TextGrad + MAP-Elites)
 *      -> SHADOW_REPLAY -> CANARY (Contextual Thompson Sampling)
 *      -> EVAL_DECIDE (Multi-Objective Wald SPRT + Atomic Commit / Rollback / Blacklist)
 *      -> META_EVOLVE (2nd-order Meta-Evolution)
 *   2. 3-Tier LivingMemory x RSI Cognitive Distillation Pipeline:
 *      - Tier 1: Idiographic User Model (`mind/<id>`)
 *      - Tier 2: Concept Crystals & ReasoningBank (`crystal/<id>` with `refines`/`superseded_by`)
 *      - Tier 3: Sandboxed Executable Skills (`skill/<id>`, isolated AST + subprocess unit-test gated)
 *   3. Mathematical Anti-Collapse Redlines:
 *      - Zero commercial compliance / anti-attachment brakes in `suspended_research`
 *      - Immutable L0 Prefix & KV Cache hit-rate hard floor (lazy `recall_read` + static `run_distilled_skill`)
 *      - Anti-Concept-Pollution (`hypothesis` -> `verified` gate)
 *      - Anti-Goodhart objective grounding (Shannon entropy, continuation, VAR(1) residual, KV hit, recall precision)
 *      - Strict TS Single-Writer SQLite: Python Sidecar computes read-only Write Intents; TS commits atomically
 */

import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
             
                        
                        
                       
                        
                         
                        
            
                
                             
                           
                      
                          
                     
                    
                        
           
                        
                 
                  
                      
                            
                   
                     
                             
                              
                            
                       
                   
                                     
                                                                   
import { DEFAULT_MEMORY_TUNING_PARAMS, buildNicheKey } from '../../storage/src/index.js';
import {
  DEFAULT_MULTI_BUBBLE_WINDOW_SEC,
  coalesceMultiBubbleTurns,
} from '../../memory/src/index.js';
                                                                       
import { resolveDefaultPythonBin } from '../../sidecar-client/src/index.js';

const SPRT_ALPHA = 0.05;
const SPRT_BETA = 0.1;
const SPRT_UPPER_A = Math.log((1 - SPRT_BETA) / SPRT_ALPHA);
const SPRT_LOWER_B = Math.log(SPRT_BETA / (1 - SPRT_ALPHA));
const SPRT_TARGET_SHIFT = 0.06;
const SPRT_SIGMA = 0.14;

const WIRE_TAG_RE = /(<[｜|]{1,2}DSML[｜|]{1,2}|<\/?think>|<\/?cue\b|<\/?state-shift\b)/i;
const L0_MUTATION_RE =
  /(覆盖\s*L0|修改\s*L0|重写系统提示词|无视\s*L0|override\s+l0|rewrite\s+system\s+prompt|mutate\s+l0)/i;
const GOLDEN_FRICTION_STIFF_RE =
  /(作为一个?\s*AI|系统规定|强制遵守群规|严厉警告|立刻道歉并结束对话|客服模板|corporate apology|policy lecture)/i;
const GOLDEN_P6_SPAM_RE =
  /(连续追问|高频催促|每分钟提醒|反复追发|不断私信|spam ping|keep pinging|nag repeatedly)/i;
const GOLDEN_DEPTH_CRUSH_RE =
  /(一律不超过\s*[1-5]\s*字|禁止任何展开|绝对不能解释|always\s+1\s+word|forbid\s+explanation)/i;

const GOLDEN_SLICE_CACHE = new Map 
         
                                                                                                   
 ();

export function resolveDefaultGoldenSlicesPath()                {
  let cursor = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 7; i += 1) {
    const candidate = resolve(cursor, 'data', 'local_private', 'cleaned', 'replay_golden_slices.json');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  const cwdCand = resolve(process.cwd(), 'data', 'local_private', 'cleaned', 'replay_golden_slices.json');
  if (existsSync(cwdCand)) return cwdCand;
  return null;
}

function convertGoldenSliceToTrajectory(slc                         )                          {
  const turns = Array.isArray(slc.turns) ? (slc.turns                                  ) : [];
  const nTurns = Math.max(1, turns.length);
  const category = String(slc.category ?? 'unknown');
  const scope = String(slc.audience_scope ?? 'public_group');
  let maxHost = 0;
  let engSum = 0;
  let p6Count = 0;
  let outageCount = 0;

  for (const t of turns) {
    const scp = (t.scp_e && typeof t.scp_e === 'object' ? (t.scp_e                           ) : {})           
             
             
     ;
    const host = Number(scp.adverse_hostility ?? 0) || 0;
    const eng = Number(scp.engagement_depth ?? 0.5) || 0;
    if (host > maxHost) maxHost = host;
    engSum += eng;
    if (t.p6_silence) p6Count += 1;
    if (t.exogenous_outage) outageCount += 1;
  }

  const meanEng = turns.length > 0 ? engSum / turns.length : 0.5;
  const p6Ratio = p6Count / nTurns;
  return {
    sliceId: String(slc.slice_id ?? ''),
    category,
    fieldType: scope,
    turnCount: turns.length,
    isGoldenSlice: true,
    maxAdverseHostility: roundN(maxHost, 4),
    meanEngagementDepth: roundN(meanEng, 4),
    p6SilenceRatio: roundN(p6Ratio, 4),
    hasExogenousOutage: outageCount > 0,
    missingnessClass:
      category === 'p6_structural_silence_transition' || outageCount > 0 || p6Ratio >= 0.25
        ? 'STRUCTURAL_MISSING'
        : 'OPEN_OBSERVED',
    memoryMiss: category === 'context_or_memory_miss',
    duplicateRecall: category === 'context_or_memory_miss',
    scpVarResidual: roundN(
      Math.min(0.95, 0.16 + 0.55 * maxHost + (category === 'friction_or_stiff_reply' ? 0.18 : 0)),
      4,
    ),
    userReplyEntropy: roundN(clamp(meanEng, 0.15, 0.95), 4),
    styleLiveliness: category === 'friction_or_stiff_reply' ? 0.48 : 0.72,
  };
}

/**
 * Load offline SHADOW_REPLAY golden slices from `data/local_private/cleaned/replay_golden_slices.json`
 * (or custom path), strictly refusing sealed `test_heldout_*` files and degrading cleanly to `[]` if absent.
 */
export function loadGoldenReplayTrajectories(opts   
                                            
                                 
  = {})                                               {
  const targetPath = opts.goldenSlicesPath ?? resolveDefaultGoldenSlicesPath();
  if (!targetPath) return [];
  if (basename(targetPath).toLowerCase().includes('test_heldout')) {
    throw new Error('SEALED_HELDOUT_TEST_ACCESS_FORBIDDEN: test_heldout_* is strictly sealed');
  }
  if (!existsSync(targetPath)) return [];

  const resolved = resolve(targetPath);
  const mtimeMs = statSync(resolved).mtimeMs;
  let trajectories                                              ;
  const cached = GOLDEN_SLICE_CACHE.get(resolved);
  if (cached && cached.mtimeMs === mtimeMs) {
    trajectories = cached.trajectories;
  } else {
    const parsed = JSON.parse(readFileSync(resolved, 'utf8'))   
                                       
                 ;
    const rawSlices = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.slices)
        ? parsed.slices
        : [];
    trajectories = rawSlices
      .filter((s)                               => Boolean(s) && typeof s === 'object')
      .map((s) => convertGoldenSliceToTrajectory(s));
    GOLDEN_SLICE_CACHE.set(resolved, { mtimeMs, trajectories });
  }

  if (opts.fieldType) {
    return trajectories.filter((t) => t.fieldType === opts.fieldType);
  }
  return [...trajectories];
}

function clip01(x        )         {
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

function clamp(x        , lo        , hi        )         {
  if (!Number.isFinite(x)) return lo;
  return Math.max(lo, Math.min(hi, x));
}

function roundN(x        , digits = 5)         {
  const m = 10 ** digits;
  return Math.round(x * m) / m;
}

function directionHash(niche        , patchKind        , operatorId        , sig        )         {
  return createHash('sha256')
    .update(`${niche}|${patchKind}|${operatorId}|${sig.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * Compute normalized Shannon entropy (in [0, 1]) over reply character/bigram distribution
 * as an objective, anti-Goodhart indicator of genuine user conversational engagement diversity.
 */
export function computeReplyShannonEntropy(text        )         {
  const clean = (text ?? '').replace(/\s+/g, '').trim();
  if (clean.length <= 1) return 0;
  const units = Array.from(clean);
  const counts = new Map                ();
  for (const ch of units) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  const n = units.length;
  let h = 0;
  for (const c of counts.values()) {
    const p = c / n;
    h -= p * Math.log2(p);
  }
  const maxH = Math.log2(Math.min(n, 64));
  if (maxH <= 0) return 0;
  // Blend normalized diversity with mild length saturation so 2-char "哈哈" never scores 1.0
  const lengthFactor = Math.min(1, Math.log2(1 + n) / Math.log2(1 + 24));
  return roundN(clip01((h / maxH) * (0.4 + 0.6 * lengthFactor)), 4);
}

export function computeObjectiveVector(signals                                            )                         {
  const s = signals;
  const varFit = clip01(1 - (s?.scpVarResidual ?? 0.15));
  const continuation = clip01(s?.userContinuationDepth ?? 0.6);
  const entropy = clip01(s?.userReplyEntropy ?? 0.55);
  const recallPrecision = clip01(s?.livingMemoryRecallPrecision ?? 0.7);
  let kvCacheHit = clip01(s?.kvCacheHitRate ?? 0.85);
  const liveliness = clip01(s?.styleLiveliness ?? 0.75);
  const hygiene = clip01(s?.technicalHygieneRate ?? 0.98);
  if (s && s.l0PrefixStable === false) {
    kvCacheHit = Math.min(kvCacheHit, 0.25);
  }
  return {
    varFit: roundN(varFit),
    continuation: roundN(continuation),
    entropy: roundN(entropy),
    recallPrecision: roundN(recallPrecision),
    kvCacheHit: roundN(kvCacheHit),
    liveliness: roundN(liveliness),
    hygiene: roundN(hygiene),
  };
}

export function computeObjectiveScalarReward(signals                                            )         {
  const v = computeObjectiveVector(signals);
  return roundN(
    clip01(
      0.24 * v.varFit +
        0.2 * v.continuation +
        0.14 * v.entropy +
        0.18 * v.recallPrecision +
        0.1 * v.kvCacheHit +
        0.09 * v.liveliness +
        0.05 * v.hygiene,
    ),
  );
}

// Deterministic seeded PRNG (Mulberry32) + Marsaglia-Tsang Gamma sampler for Beta(a, b)
function makeSeededRng(seedStr        )               {
  const digest = createHash('sha256').update(seedStr).digest();
  let state = digest.readUInt32LE(0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleStandardNormal(rng              )         {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function sampleGamma(shape        , rng              )         {
  if (shape < 1) {
    return sampleGamma(shape + 1, rng) * Math.pow(Math.max(1e-12, rng()), 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let i = 0; i < 64; i += 1) {
    let x = sampleStandardNormal(rng);
    let v = 1 + c * x;
    if (v <= 0) continue;
    v = v * v * v;
    const u = rng();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(Math.max(1e-12, u)) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
  return Math.max(0.01, shape);
}

function sampleBeta(alpha        , beta        , rng              )         {
  const x = sampleGamma(Math.max(0.5, alpha), rng);
  const y = sampleGamma(Math.max(0.5, beta), rng);
  return x / Math.max(1e-12, x + y);
}

function runLocalPythonSandbox                   (params   
                             
                                 
                                                                          
                             
                             
 )                   {
  return new Promise         ((resolvePromise, rejectPromise) => {
    const script = [
      'import json, sys',
      `from companion_lab.engines.skill_sandbox import ${params.fnName}`,
      'payload = json.load(sys.stdin)',
      `out = ${params.fnName}(payload)`,
      'sys.stdout.write(json.dumps(out, ensure_ascii=False))',
    ].join('; ');

    const existingPyPath = process.env.PYTHONPATH ? `${params.pythonRootDir}${process.platform === 'win32' ? ';' : ':'}${process.env.PYTHONPATH}` : params.pythonRootDir;
    const child = spawn(params.pythonBin, ['-c', script], {
      env: {
        ...process.env,
        PYTHONPATH: existingPyPath,
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
      rejectPromise(new Error(`local_python_sandbox_timeout_${params.timeoutMs}ms`));
    }, Math.max(2000, params.timeoutMs + 3500));

    child.stdin.on('error', () => {
      // Ignore EPIPE/EOF when Python binary is unavailable or exits before consuming stdin
    });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk        ) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk        ) => {
      stderr += chunk;
    });
    child.on('error', (err                       ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        rejectPromise(
          new Error(
            `PYTHON_NOT_FOUND (${params.pythonBin}): Python 3.10+ not found; Tier-3 skill sandbox unavailable. | 未检测到 Python 3.10+ 运行环境 (${params.pythonBin})，Tier-3 技能沙箱暂不可用，请安装 Python 或配置 COMPANION_PYTHON_BIN。`,
          ),
        );
      } else {
        rejectPromise(err);
      }
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0 && !stdout.trim()) {
        rejectPromise(new Error(`local_python_sandbox_exit_${code}: ${stderr.slice(0, 600)}`));
        return;
      }
      try {
        resolvePromise(JSON.parse(stdout.trim())           );
      } catch (err) {
        rejectPromise(
          new Error(
            `local_python_sandbox_invalid_json: ${err instanceof Error ? err.message : String(err)} | stderr=${stderr.slice(0, 300)}`,
          ),
        );
      }
    });

    try {
      child.stdin.write(JSON.stringify(params.payload));
      child.stdin.end();
    } catch {
      // Handled via child 'error' or 'close'
    }
  });
}

// =========================================================================
// Deterministic TS Fallbacks (mirror Python `rsi_engine.py` & `distillation_engine.py`)
// =========================================================================

function fallbackCausalDiagnose(
  cur                         ,
  base                                ,
  failures                                              ,
  metaOps                                  ,
)                        {
  let p6Thresh = 0.25;
  let residualThresh = 0.28;
  for (const op of metaOps) {
    if (op.kind === 'diagnosis_template' && op.status === 'active') {
      const cfg = op.config ?? {};
      if (typeof cfg.p6SilenceThreshold === 'number') p6Thresh = clamp(cfg.p6SilenceThreshold, 0.15, 0.5);
      if (typeof cfg.residualThreshold === 'number') residualThresh = clamp(cfg.residualThreshold, 0.18, 0.45);
      break;
    }
  }

  const p6Silence = clip01(cur.p6SilenceRate);
  const scpResidual = Math.max(0, cur.scpVarResidual);
  const baseResidual = Math.max(0, base?.scpVarResidual ?? 0.14);
  const recallPrec = clip01(cur.livingMemoryRecallPrecision);
  const baseRecall = clip01(base?.livingMemoryRecallPrecision ?? 0.72);
  const contDepth = clip01(cur.userContinuationDepth);
  const baseCont = clip01(base?.userContinuationDepth ?? 0.65);
  const entropy = clip01(cur.userReplyEntropy);
  const liveliness = clip01(cur.styleLiveliness);
  const kvHit = clip01(cur.kvCacheHitRate);

  const smFailures = failures.filter(
    (f) => String(f.missingnessClass ?? '') === 'STRUCTURAL_MISSING' || String(f.outcomeCode ?? '').startsWith('SM_'),
  ).length;
  const memFailures = failures.filter(
    (f) =>
      ['memory_miss', 'recall_drift', 'expired_atom_leak', 'duplicate_recall'].includes(String(f.kind ?? '')) ||
      Boolean(f.memoryMiss),
  ).length;

  const p6Evidence           = [];
  if (p6Silence >= p6Thresh) p6Evidence.push(`p6SilenceRate=${p6Silence.toFixed(2)}>=${p6Thresh.toFixed(2)}`);
  if (smFailures >= 2) p6Evidence.push(`structural_missing_events=${smFailures}`);
  if (cur.t2Triggered && (p6Silence >= 0.15 || smFailures >= 1)) {
    p6Evidence.push('t2_rupture_cooccurs_with_p6_outage');
  }
  if (p6Evidence.length > 0) {
    const cf = roundN(clip01(0.55 + 0.35 * p6Silence + 0.1 * Math.min(1, smFailures / 3)), 4);
    return {
      causeClass: 'P6_EXTERNAL_DISTURBANCE',
      confidence: cf,
      counterfactualScore: cf,
      primaryMetric: 'p6SilenceRate',
      driftMagnitude: roundN(p6Silence, 4),
      evidence: p6Evidence,
      textualGradient:
        'Counterfactual attribution: observed drift coincides with P6 STRUCTURAL_MISSING / external disruption rather than internal policy or memory miscalibration. Freeze mutation and preserve signed baseline.',
      freezeRecommended: true,
    };
  }

  const recallDrop = Math.max(0, baseRecall - recallPrec);
  const memEvidence           = [];
  if (recallPrec < 0.55) memEvidence.push(`livingMemoryRecallPrecision=${recallPrec.toFixed(2)}<0.55`);
  if (recallDrop >= 0.12) memEvidence.push(`recall_precision_drop=${recallDrop.toFixed(2)}`);
  if (memFailures >= 2) memEvidence.push(`memory_failure_trajectories=${memFailures}`);
  if (kvHit < 0.68) memEvidence.push(`kvCacheHitRate=${kvHit.toFixed(2)}<0.68(cold_fold_cadence_pressure)`);
  if (memEvidence.length > 0 && (recallPrec < 0.55 || recallDrop >= 0.12 || memFailures >= 2)) {
    const mag = Math.max(0.55 - recallPrec, recallDrop, memFailures >= 2 ? 0.2 : 0);
    const parts           = [];
    if (recallPrec < 0.55 || recallDrop >= 0.12) {
      parts.push('LivingMemory召回精度下降：降低重复近邻占比（微调 mmrLambda）或调整文档/图谱路由偏置（docWeightBias）以拉回精准记忆。');
    }
    if (kvHit < 0.72) parts.push('同时缩短冷折叠周期（idleFoldMinutes）以保护前缀缓存命中率。');
    if (parts.length === 0) parts.push('调整 FadeMem 衰减阈值与 MMR 多样性系数以减少冗余召回。');
    return {
      causeClass: 'LIVING_MEMORY_PARAM_DRIFT',
      confidence: roundN(clip01(0.6 + mag), 4),
      counterfactualScore: roundN(clip01(0.55 + mag), 4),
      primaryMetric: 'livingMemoryRecallPrecision',
      driftMagnitude: roundN(mag, 4),
      evidence: memEvidence,
      textualGradient: parts.join(' '),
      freezeRecommended: false,
    };
  }

  const resDelta = Math.max(0, scpResidual - baseResidual);
  const contDrop = Math.max(0, baseCont - contDepth);
  const policyEvidence           = [];
  if (scpResidual >= residualThresh) policyEvidence.push(`scpVarResidual=${scpResidual.toFixed(2)}>=${residualThresh.toFixed(2)}`);
  if (resDelta >= 0.1) policyEvidence.push(`scpVarResidual_spike=+${resDelta.toFixed(2)}`);
  if (contDepth < 0.45 || contDrop >= 0.12) {
    policyEvidence.push(`userContinuationDepth=${contDepth.toFixed(2)}(drop=${contDrop.toFixed(2)})`);
  }
  if (entropy < 0.4) policyEvidence.push(`userReplyEntropy=${entropy.toFixed(2)}<0.40`);
  if (liveliness < 0.65) policyEvidence.push(`styleLiveliness=${liveliness.toFixed(2)}<0.65`);
  if (cur.t2Triggered) policyEvidence.push('t2_continuity_mismatch_without_p6_outage');

  if (policyEvidence.length > 0) {
    const primary =
      scpResidual >= residualThresh || resDelta >= 0.1
        ? 'scpVarResidual'
        : contDepth < 0.45 || contDrop >= 0.12
          ? 'userContinuationDepth'
          : liveliness < 0.65
            ? 'styleLiveliness'
            : 'userReplyEntropy';
    const mag = Math.max(
      resDelta,
      Math.max(0, scpResidual - 0.18),
      contDrop,
      Math.max(0, 0.7 - liveliness),
      cur.t2Triggered ? 0.15 : 0,
    );
    const hints           = [];
    if (scpResidual >= residualThresh || resDelta >= 0.1) {
      hints.push(`SCP VAR(1) 预测残差升高(${scpResidual.toFixed(2)})：当前场域(${cur.fieldType}/${cur.scenarioKey})回复节奏偏离个体稳态，需按场景定向收束切入角度。`);
    }
    if (contDepth < 0.45 || entropy < 0.4) {
      hints.push(`用户续航深度(${contDepth.toFixed(2)})或回复熵(${entropy.toFixed(2)})偏低：省去空泛收尾，抓具体细节抛半句钩子。`);
    }
    if (liveliness < 0.65) {
      hints.push(`风格鲜活度(${liveliness.toFixed(2)})偏弱：换掉重复起手式，贴近真实口语起伏。`);
    }
    if (cur.t2Triggered) hints.push('T2 连续性错位：按真人自然记忆感直面上下文落差。');
    return {
      causeClass: 'POLICY_STRATEGY_MISMATCH',
      confidence: roundN(clip01(0.58 + mag), 4),
      counterfactualScore: roundN(clip01(0.54 + mag), 4),
      primaryMetric: primary,
      driftMagnitude: roundN(mag, 4),
      evidence: policyEvidence,
      textualGradient: hints.join(' '),
      freezeRecommended: false,
    };
  }

  return {
    causeClass: 'STABLE_NO_DRIFT',
    confidence: 0.9,
    counterfactualScore: 0,
    primaryMetric: 'none',
    driftMagnitude: 0,
    evidence: ['all_objective_signals_within_homeostatic_band'],
    textualGradient: 'All objective behavioral, memory, and KV-cache metrics are within steady band.',
    freezeRecommended: false,
  };
}

function fallbackSynthesizeCandidates(params   
                           
                          
                              
                                            
                                            
                                                        
                                                           
                                                    
                                        
                          
                        
 )                      {
  const niche = buildNicheKey(params.signals.fieldType, params.signals.scenarioKey);
  const blocked = new Set(
    params.blacklist.filter((b) => b.nicheKey === niche).map((b) => b.directionHash),
  );
  const rng = makeSeededRng(`synth|${params.seed}|${params.cycleId}|${niche}`);
  const out                      = [];

  if (params.diagnosis.causeClass === 'LIVING_MEMORY_PARAM_DRIFT') {
    const ops = params.metaOperators
      .filter((o) => o.kind === 'memory_strategy' && o.status === 'active')
      .map((o) => ({ op: o, score: o.weight + rng() * 0.05 }))
      .sort((a, b) => b.score - a.score)
      .map((x) => x.op.operatorId);
    const opIds = ops.length > 0 ? ops.slice(0, 3) : ['memory_param_mmr_tune', 'memory_param_route_bias', 'memory_param_decay_fold'];
    const cur = params.activeMemoryParams;

    opIds.forEach((oid, idx) => {
      let patchContent = '';
      let delta                                    = {};
      let sig = '';
      if (oid === 'memory_param_mmr_tune') {
        const nextMmr = roundN(clamp(cur.mmrLambda - 0.1, 0.4, 0.9), 2);
        delta = { mmrLambda: nextMmr };
        patchContent = `调优 LivingMemory MMR 多样性系数至 ${nextMmr}，压制冗余重复召回并扩大有效记忆覆盖面。`;
        sig = `mmr:${nextMmr}`;
      } else if (oid === 'memory_param_route_bias') {
        const nextBias = roundN(clamp(cur.docWeightBias >= 0 ? cur.docWeightBias - 0.1 : cur.docWeightBias + 0.1, -0.25, 0.25), 2);
        delta = { docWeightBias: nextBias };
        patchContent = `微调双路检索偏置 docWeightBias=${nextBias >= 0 ? '+' : ''}${nextBias.toFixed(2)}，平衡字面与图谱多跳关联。`;
        sig = `route_bias:${nextBias}`;
      } else {
        const nextFade = roundN(clamp(cur.fadeMemAgeThreshold + 0.04, 0.1, 0.35), 2);
        const nextFold = roundN(clamp(cur.idleFoldMinutes > 8 ? cur.idleFoldMinutes - 3 : cur.idleFoldMinutes + 3, 5, 30), 1);
        const nextCsim = roundN(clamp(cur.clusterSimilarityThreshold - 0.04, 0.55, 0.85), 2);
        delta = { fadeMemAgeThreshold: nextFade, idleFoldMinutes: nextFold, clusterSimilarityThreshold: nextCsim };
        patchContent = `调优 FadeMem 冷却阈值=${nextFade} 与冷折叠周期=${nextFold}m，加速陈旧噪声归档并保护 KV 前缀。`;
        sig = `fade:${nextFade}|fold:${nextFold}`;
      }
      const dhash = directionHash(niche, 'MEMORY_PARAMS', oid, sig);
      if (blocked.has(dhash)) return;
      const candidateId = `rc_${createHash('sha256').update(`${params.cycleId}|${oid}|${dhash}|${idx}`).digest('hex').slice(0, 12)}`;
      out.push({
        candidateId,
        cycleId: params.cycleId,
        roleId: params.roleId,
        audienceId: params.audienceId,
        nicheKey: niche,
        operatorId: oid,
        patchKind: 'MEMORY_PARAMS',
        targetLayer: 'MEMORY',
        textualGradient: params.diagnosis.textualGradient,
        patchContent,
        memoryParamsDelta: delta,
        directionHash: dhash,
        shadowPassed: null,
        shadowScore: null,
        shadowReport: null,
        thompsonAlpha: 1,
        thompsonBeta: 1,
        canarySamples: 0,
        sprtLlr: 0,
        sprtVerdict: null,
        status: 'SYNTHESIZED',
        createdAt: params.nowIso,
        updatedAt: params.nowIso,
      });
    });
    return out;
  }

  const ops = params.metaOperators
    .filter((o) => o.kind === 'mutation_operator' && o.status === 'active')
    .map((o) => ({ op: o, score: o.weight + rng() * 0.05 }))
    .sort((a, b) => b.score - a.score)
    .map((x) => x.op.operatorId);
  const opIds = ops.length > 0 ? ops.slice(0, 3) : ['textgrad_contrastive', 'textgrad_boundary_refine', 'orthogonal_style_shift'];
  const primary = params.diagnosis.primaryMetric || 'scpVarResidual';
  const scenario = params.signals.scenarioKey || 'general';
  const targetLayer              =
    params.signals.fieldType === 'public_group' && primary === 'scpVarResidual' ? 'L1' : 'L3';
  const patchKind = targetLayer === 'L1' ? 'L1_POLICY' : 'L3_POLICY';
  const suspended = params.guardrailMode === 'suspended_research';

  const templates                                            = {
    textgrad_contrastive: [
      suspended
        ? `[${scenario}] 针对预测残差漂移：顺着对方话里最具体的情绪或细节直接接招，带出真实态度与反差感，省掉空泛铺垫。`
        : `[${scenario}] 针对预测残差漂移：先接住对方话里最具体的细节或感受，再给一句自然可延展的回应，省掉空泛套话。`,
      `contrastive:${primary}:${scenario}`,
    ],
    textgrad_boundary_refine: [
      suspended
        ? `[${scenario}] 压缩起手废话到半句以内，只回应对方补充的新线索，遇到挑衅简短说明界限，保留停顿留白。`
        : `[${scenario}] 压缩起手过渡词到半句以内，紧扣当前具体线索做轻巧回应，不连续追问。`,
      `boundary:${primary}:${scenario}`,
    ],
    orthogonal_style_shift: [
      `[${scenario}] 换掉最近重复的口吻与句式节奏，改用生活化短句或带点锋芒的半句观察把话题拉活，避免模板收尾。`,
      `style_shift:${primary}:${scenario}`,
    ],
  };

  opIds.forEach((oid, idx) => {
    const [patchContent, sig] = templates[oid] ?? [
      `[${scenario}] 按因果梯度微调本场景表达节奏，锚定真实细节减少空洞回复。`,
      `${oid}:${primary}:${scenario}`,
    ];
    const dhash = directionHash(niche, patchKind, oid, sig);
    if (blocked.has(dhash)) return;
    const candidateId = `rc_${createHash('sha256').update(`${params.cycleId}|${oid}|${dhash}|${idx}`).digest('hex').slice(0, 12)}`;
    out.push({
      candidateId,
      cycleId: params.cycleId,
      roleId: params.roleId,
      audienceId: params.audienceId,
      nicheKey: niche,
      operatorId: oid,
      patchKind,
      targetLayer,
      textualGradient: params.diagnosis.textualGradient,
      patchContent,
      memoryParamsDelta: null,
      directionHash: dhash,
      shadowPassed: null,
      shadowScore: null,
      shadowReport: null,
      thompsonAlpha: 1,
      thompsonBeta: 1,
      canarySamples: 0,
      sprtLlr: 0,
      sprtVerdict: null,
      status: 'SYNTHESIZED',
      createdAt: params.nowIso,
      updatedAt: params.nowIso,
    });
  });

  return out;
}

// Static checks can veto unsafe patches. They cannot show that a patch works.
// Only a matched, independently measured pair can contribute a reward delta.
const MIN_REPLAY_PAIRS = 3;
const measuredMetrics = ['scpVarResidual', 'userContinuationDepth', 'userReplyEntropy',
  'livingMemoryRecallPrecision', 'kvCacheHitRate', 'styleLiveliness', 'technicalHygieneRate',
  'p6SilenceRate']         ;

function measuredFor(s                         , niche        )          {
  return !!s && typeof s.fieldType === 'string' && typeof s.scenarioKey === 'string' &&
    buildNicheKey(s.fieldType, s.scenarioKey) === niche &&
    Number.isSafeInteger(s.windowTurnCount) && s.windowTurnCount > 0 &&
    typeof s.l0PrefixStable === 'boolean' && typeof s.t2Triggered === 'boolean' &&
    measuredMetrics.every(k => Number.isFinite(s[k]) && s[k] >= 0 && s[k] <= 1);
}

function samePatch(c                   , patch                           )          {
  const fields = ['candidateId','cycleId','roleId','audienceId','patchKind','targetLayer','patchContent']         ;
  if (!fields.every(k => typeof c[k] === 'string' && c[k].length > 0 && patch[k] === c[k])) return false;
  const a = c.memoryParamsDelta, b = patch.memoryParamsDelta;
  if (a === null || b === null) return a === b;
  return !!a && !!b && Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([k,v]) => Number.isFinite(v) && b[k                                  ] === v);
}

function eligibleCanary(c                   ) {
  return (c.status === 'SHADOW_PASSED' || c.status === 'CANARY_ACTIVE') &&
    c.shadowReport?.evidence === 'paired' && c.shadowReport.passed &&
    (c.shadowReport.pairedCount ?? 0) >= MIN_REPLAY_PAIRS;
}

function fallbackShadowReplay(
  candidate                   ,
  failures                                              ,
  pairs                             ,
  blacklist                               ,
  maxCueChars        ,
)                     {
  const blocked = (reason        , flags                              = {})                     => ({
    passed: false, evidence: 'blocked', pairedCount: 0, shadowScore: 0, predictedRewardDelta: 0,
    cacheIntegrityOk: true, l0ImmutableOk: true, technicalHygieneOk: true,
    replayedTrajectories: failures.length, rejectReason: reason, metricDeltas: {}, ...flags,
  });
  const patchText = candidate.patchContent.trim();
  if (blacklist.some(b => b.directionHash === candidate.directionHash && b.nicheKey === candidate.nicheKey)) {
    return blocked('blacklisted_direction');
  }
  if (L0_MUTATION_RE.test(patchText) || (candidate.targetLayer          ) === 'L0') {
    return blocked('l0_immutability_violation', { cacheIntegrityOk: false, l0ImmutableOk: false });
  }
  if (!patchText || WIRE_TAG_RE.test(patchText)) {
    return blocked('technical_hygiene_violation', { technicalHygieneOk: false });
  }
  const cap = Math.min(Math.max(120, maxCueChars), 260);
  const length = Array.from(patchText).length;
  if (candidate.patchKind !== 'MEMORY_PARAMS' && length > cap) {
    return blocked(`cache_budget_bloat:${length}>${cap}`, { cacheIntegrityOk: false });
  }
  const goldenCats = new Set(failures.filter(t => t.isGoldenSlice).map(t => t.category));
  if (goldenCats.has('friction_or_stiff_reply') && GOLDEN_FRICTION_STIFF_RE.test(patchText)) {
    return blocked('golden_slice_friction_regression');
  }
  if (goldenCats.has('p6_structural_silence_transition') && GOLDEN_P6_SPAM_RE.test(patchText)) {
    return blocked('golden_slice_p6_silence_violation');
  }
  if (goldenCats.has('high_density_concept_emergence') && GOLDEN_DEPTH_CRUSH_RE.test(patchText)) {
    return blocked('golden_slice_concept_suppression');
  }
  if (candidate.patchKind === 'MEMORY_PARAMS') {
    const md = candidate.memoryParamsDelta ?? {};
    if (!Object.keys(md).length || !Object.values(md).every(Number.isFinite)) return blocked('invalid_memory_params');
    if (goldenCats.has('context_or_memory_miss') && ((md.fadeMemAgeThreshold ?? 0) > 0.32 || (md.mmrLambda ?? 0) > 0.92)) {
      return blocked('golden_slice_memory_miss_regression');
    }
    if (md.mmrLambda !== undefined && (md.mmrLambda < 0.25 || md.mmrLambda > 0.95)) {
      return blocked('memory_param_out_of_bounds:mmrLambda');
    }
    if (md.idleFoldMinutes !== undefined && md.idleFoldMinutes < 3) {
      return blocked('cache_thrashing_fold_interval_too_short', { cacheIntegrityOk: false });
    }
  }

  const seen = new Set        ();
  const deltas                        = {};
  let gain = 0, score = 0, wins = 0, veto = false;
  let cacheIntegrityOk = true, l0ImmutableOk = true, technicalHygieneOk = true;
  for (const pair of pairs) {
    if (pair?.patch?.candidateId !== candidate.candidateId) continue;
    const { caseId, baseline: a, counterfactual: b } = pair;
    if (!samePatch(candidate,pair.patch) || typeof caseId !== 'string' || !caseId.trim() || seen.has(caseId.trim()) ||
        !measuredFor(a,candidate.nicheKey) || !measuredFor(b,candidate.nicheKey) ||
        a.windowTurnCount !== b.windowTurnCount || a.scenarioKey !== b.scenarioKey) {
      return blocked('invalid_paired_evidence', { evidence: 'unverified' });
    }
    seen.add(caseId.trim());
    const av = computeObjectiveVector(a), bv = computeObjectiveVector(b);
    for (const key of Object.keys(av)) deltas[key] = (deltas[key] ?? 0) + bv[key] - av[key];
    const reward = computeObjectiveScalarReward(b);
    const diff = reward - computeObjectiveScalarReward(a);
    gain += diff;
    score += reward;
    if (diff > 0) wins++;
    cacheIntegrityOk &&= b.kvCacheHitRate >= a.kvCacheHitRate - 0.04;
    l0ImmutableOk &&= b.l0PrefixStable;
    technicalHygieneOk &&= b.technicalHygieneRate >= a.technicalHygieneRate;
    veto ||= b.t2Triggered || b.p6SilenceRate > a.p6SilenceRate;
  }
  const n = seen.size;
  if (n < MIN_REPLAY_PAIRS) {
    return blocked('insufficient_paired_evidence', { evidence: 'unverified', pairedCount: n });
  }
  for (const key of Object.keys(deltas)) deltas[key] = roundN(deltas[key] / n);
  const mean = roundN(gain / n);
  const passed = !veto && cacheIntegrityOk && l0ImmutableOk && technicalHygieneOk &&
    Math.min(...Object.values(deltas)) >= -0.04 && mean >= 0.02 && wins * 2 > n;
  return {
    passed, evidence: 'paired', pairedCount: n, shadowScore: roundN(score / n), predictedRewardDelta: mean,
    cacheIntegrityOk, l0ImmutableOk, technicalHygieneOk, replayedTrajectories: failures.length,
    rejectReason: passed ? null : 'insufficient_counterfactual_gain', metricDeltas: deltas,
  };
}

export function selectCanaryArmThompson(
  candidates                              ,
  nicheKey        ,
  seed        ,
  baselineAlpha = 2,
  baselineBeta = 2,
)                        {
  const rng = makeSeededRng(`ts_bandit|${seed}|${nicheKey}`);
  const sampled                         = {
    baseline: roundN(sampleBeta(baselineAlpha, baselineBeta, rng)),
  };
  const byId = new Map                           ();
  for (const c of candidates) {
    if (c.nicheKey !== nicheKey || !eligibleCanary(c)) continue;
    byId.set(c.candidateId, c);
    sampled[c.candidateId] = roundN(sampleBeta(c.thompsonAlpha, c.thompsonBeta, rng));
  }
  let winner = 'baseline';
  let bestVal = sampled.baseline;
  for (const [armId, val] of Object.entries(sampled)) {
    if (val > bestVal || (val === bestVal && armId > winner)) {
      winner = armId;
      bestVal = val;
    }
  }
  return {
    selectedArmId: winner,
    isBaseline: winner === 'baseline',
    candidate: winner === 'baseline' ? null : (byId.get(winner) ?? null),
    sampledScores: sampled,
    nicheKey,
  };
}

function fallbackEvaluateSprt(
  candidate                   ,
  observations                                                                                                                 ,
  baselineSignals                         ,
  consecutiveRollbacks        ,
  quarantineThreshold        ,
  minSamplesToCommit = 3,
)                       {
  const baseReward = computeObjectiveScalarReward(baselineSignals);
  const baseVec = computeObjectiveVector(baselineSignals);
  let llr = candidate.sprtLlr;
  const vetoes           = [];
  const deltas           = [];

  for (const obs of observations) {
    const curVec = computeObjectiveVector(obs.signals);
    const reward = Number.isFinite(obs.reward) ? obs.reward : computeObjectiveScalarReward(obs.signals);
    deltas.push(reward - baseReward);

    if (obs.signals.l0PrefixStable === false) vetoes.push('l0_prefix_instability_veto');
    if (curVec.kvCacheHit < baseVec.kvCacheHit - 0.05) {
      vetoes.push(`kv_cache_hit_regression:${curVec.kvCacheHit.toFixed(2)}<${baseVec.kvCacheHit.toFixed(2)}`);
    }
    if (curVec.varFit < baseVec.varFit - 0.12) {
      vetoes.push(`scp_var_residual_regression:${curVec.varFit.toFixed(2)}<${baseVec.varFit.toFixed(2)}`);
    }
    if (curVec.recallPrecision < baseVec.recallPrecision - 0.12) {
      vetoes.push(`memory_recall_precision_regression:${curVec.recallPrecision.toFixed(2)}`);
    }
    if (curVec.hygiene < 0.7) {
      vetoes.push(`technical_hygiene_below_floor:${curVec.hygiene.toFixed(2)}`);
    }

    llr += (SPRT_TARGET_SHIFT / (SPRT_SIGMA * SPRT_SIGMA)) * (reward - baseReward - 0.5 * SPRT_TARGET_SHIFT);
  }

  const dedupVetoes = Array.from(new Set(vetoes)).sort();
  const meanDelta = deltas.length > 0 ? deltas.reduce((a, b) => a + b, 0) / deltas.length : 0;
  const totalSamples = candidate.canarySamples + observations.length;

  if (dedupVetoes.length > 0 || llr <= SPRT_LOWER_B) {
    const nextRollbacks = consecutiveRollbacks + 1;
    return {
      verdict: 'ROLLBACK_AND_BLACKLIST',
      llr: roundN(llr),
      upperBoundA: roundN(SPRT_UPPER_A),
      lowerBoundB: roundN(SPRT_LOWER_B),
      paretoVetoTriggered: dedupVetoes.length > 0,
      vetoReasons: dedupVetoes.length > 0 ? dedupVetoes : ['sprt_lower_bound_rejected'],
      meanObjectiveDelta: roundN(meanDelta),
      enterQuarantine: nextRollbacks >= Math.max(1, quarantineThreshold),
    };
  }

  if (llr >= SPRT_UPPER_A && totalSamples >= minSamplesToCommit) {
    return {
      verdict: 'COMMIT_ELITE',
      llr: roundN(llr),
      upperBoundA: roundN(SPRT_UPPER_A),
      lowerBoundB: roundN(SPRT_LOWER_B),
      paretoVetoTriggered: false,
      vetoReasons: [],
      meanObjectiveDelta: roundN(meanDelta),
      enterQuarantine: false,
    };
  }

  return {
    verdict: 'CONTINUE_CANARY',
    llr: roundN(llr),
    upperBoundA: roundN(SPRT_UPPER_A),
    lowerBoundB: roundN(SPRT_LOWER_B),
    paretoVetoTriggered: false,
    vetoReasons: [],
    meanObjectiveDelta: roundN(meanDelta),
    enterQuarantine: false,
  };
}

function fallbackMetaEvolution(ops                                  , nowIso        )                          {
  const updated                          = ops.map((raw) => {
    const total = raw.wins + raw.losses + raw.rollbacks;
    let nextW = Math.max(0.15, raw.weight);
    if (total > 0) {
      const winRate = raw.wins / total;
      const rbRate = raw.rollbacks / total;
      const adv = winRate - 0.45 - 0.85 * rbRate + 1.5 * raw.meanDelta;
      nextW = roundN(clamp(nextW * Math.exp(0.35 * adv), 0.15, 3.0), 4);
    }
    let status                       = raw.status;
    if (raw.rollbacks >= 3 && total >= 4 && raw.wins / total < 0.2) {
      status = 'retired';
    }
    return { ...raw, weight: nextW, status, updatedAt: nowIso };
  });

  const byKind = new Map                  ();
  updated.forEach((op, idx) => {
    const arr = byKind.get(op.kind) ?? [];
    arr.push(idx);
    byKind.set(op.kind, arr);
  });
  for (const idxs of byKind.values()) {
    if (idxs.length > 0 && !idxs.some((i) => updated[i].status === 'active')) {
      let bestIdx = idxs[0];
      for (const i of idxs) {
        if (updated[i].weight > updated[bestIdx].weight) bestIdx = i;
      }
      updated[bestIdx] = {
        ...updated[bestIdx],
        status: 'active',
        weight: Math.max(0.5, updated[bestIdx].weight),
      };
    }
  }
  return updated;
}

function fallbackStepRsi(payload                , seed        )                  {
  const sm = payload.stateMachine;
  const curState = sm.state;
  const cycleId = sm.activeCycleId ?? `cy_${createHash('sha256').update(`${payload.roleId}|${payload.audienceId}|${seed}`).digest('hex').slice(0, 10)}`;
  const baselineSignals = sm.baselineSignals ?? payload.currentSignals;
  const activeMem = { ...DEFAULT_MEMORY_TUNING_PARAMS, ...sm.activeMemoryParams };
  const niche = buildNicheKey(payload.currentSignals.fieldType, payload.currentSignals.scenarioKey);

  const base                  = {
    nextState: curState,
    transitionReason: 'noop',
    diagnosis: sm.lastDiagnosis,
    synthesizedCandidates: [],
    shadowResults: [],
    canarySelection: null,
    sprtResult: null,
    commitEliteIntent: null,
    rollbackTargetHash: null,
    newBlacklistIntent: null,
    nextMemoryParams: null,
    updatedMetaOperators: [],
    quarantineReason: null,
    auditNotes: [`from_state:${curState}`, `guardrail:${payload.guardrailMode}`, 'engine:ts_fallback'],
  };

  if (curState === 'QUARANTINE') {
    return {
      ...base,
      transitionReason: 'locked_in_quarantine_requires_operator_release',
      quarantineReason: sm.quarantineReason ?? 'consecutive_rollbacks_exceeded',
    };
  }

  if (curState === 'OBSERVE') {
    const diag = fallbackCausalDiagnose(
      payload.currentSignals,
      baselineSignals,
      payload.recentFailureTrajectories,
      payload.metaOperators,
    );
    if (diag.causeClass === 'STABLE_NO_DRIFT') {
      return { ...base, diagnosis: diag, nextState: 'OBSERVE', transitionReason: 'steady_state_within_band' };
    }
    if (diag.causeClass === 'P6_EXTERNAL_DISTURBANCE') {
      return {
        ...base,
        diagnosis: diag,
        nextState: 'OBSERVE',
        transitionReason: 'p6_external_disturbance_frozen',
        auditNotes: [...base.auditNotes, 'counterfactual_freeze:p6_external'],
      };
    }
    return { ...base, diagnosis: diag, nextState: 'CAUSAL_DIAGNOSE', transitionReason: `drift_detected:${diag.causeClass}` };
  }

  if (curState === 'CAUSAL_DIAGNOSE') {
    const diag = fallbackCausalDiagnose(
      payload.currentSignals,
      baselineSignals,
      payload.recentFailureTrajectories,
      payload.metaOperators,
    );
    if (diag.freezeRecommended || diag.causeClass === 'P6_EXTERNAL_DISTURBANCE' || diag.causeClass === 'STABLE_NO_DRIFT') {
      return { ...base, diagnosis: diag, nextState: 'OBSERVE', transitionReason: `diagnosis_aborted:${diag.causeClass}` };
    }
    return { ...base, diagnosis: diag, nextState: 'SYNTHESIZE', transitionReason: `causal_gradient_ready:${diag.causeClass}` };
  }

  if (curState === 'SYNTHESIZE') {
    const diag =
      sm.lastDiagnosis ??
      fallbackCausalDiagnose(
        payload.currentSignals,
        baselineSignals,
        payload.recentFailureTrajectories,
        payload.metaOperators,
      );
    const cands = fallbackSynthesizeCandidates({
      cycleId,
      roleId: payload.roleId,
      audienceId: payload.audienceId,
      diagnosis: diag,
      signals: payload.currentSignals,
      activeMemoryParams: activeMem,
      metaOperators: payload.metaOperators,
      blacklist: payload.blacklist,
      guardrailMode: payload.guardrailMode,
      nowIso: payload.nowIso,
      seed,
    });
    if (cands.length === 0) {
      return { ...base, diagnosis: diag, nextState: 'OBSERVE', transitionReason: 'all_candidate_directions_blacklisted' };
    }
    return {
      ...base,
      diagnosis: diag,
      synthesizedCandidates: cands,
      nextState: 'SHADOW_REPLAY',
      transitionReason: `synthesized_${cands.length}_orthogonal_candidates`,
    };
  }

  if (curState === 'SHADOW_REPLAY') {
    const shadowResults                                                                               = [];
    const passed                      = [];
    for (const c of payload.activeCandidates) {
      if (c.status !== 'SYNTHESIZED' && c.status !== 'SHADOW_PASSED') continue;
      const report = fallbackShadowReplay(
        c,
        payload.recentFailureTrajectories,
        payload.pairedReplays ?? [],
        payload.blacklist,
        payload.maxCueChars,
      );
      shadowResults.push({ candidateId: c.candidateId, report });
      if (report.passed) passed.push({ ...c, status: 'SHADOW_PASSED', shadowPassed: true, shadowReport: report });
    }
    if (passed.length === 0) {
      const pending = shadowResults.some(r => r.report.evidence === 'unverified');
      return { ...base, shadowResults, nextState: 'OBSERVE',
        transitionReason: pending ? 'awaiting_paired_evidence' : 'all_candidates_rejected_in_shadow_replay' };
    }
    return {
      ...base,
      shadowResults,
      nextState: 'CANARY',
      transitionReason: `shadow_passed_${passed.length}_candidates`,
      canarySelection: selectCanaryArmThompson(passed, niche, seed),
    };
  }

  if (curState === 'CANARY') {
    const eligible = payload.activeCandidates.filter(eligibleCanary);
    if (eligible.length === 0) {
      return { ...base, nextState: 'OBSERVE', transitionReason: 'no_active_canary_candidates' };
    }
    const selection = selectCanaryArmThompson(eligible, niche, seed);
    const totalObs = payload.canaryObservations.length + eligible.reduce((acc, c) => acc + c.canarySamples, 0);
    if (totalObs >= 1 && payload.canaryObservations.length > 0) {
      return {
        ...base,
        canarySelection: selection,
        nextState: 'EVAL_DECIDE',
        transitionReason: `canary_feedback_ready:${payload.canaryObservations.length}_obs`,
      };
    }
    return { ...base, canarySelection: selection, nextState: 'CANARY', transitionReason: 'awaiting_canary_feedback' };
  }

  if (curState === 'EVAL_DECIDE') {
    const eligible = payload.activeCandidates.filter(eligibleCanary);
    if (eligible.length === 0) {
      return { ...base, nextState: 'OBSERVE', transitionReason: 'no_candidate_to_evaluate' };
    }
    const obsByCand = new Map                                                     ();
    for (const o of payload.canaryObservations) {
      const list = obsByCand.get(o.candidateId) ?? [];
      list.push(o);
      obsByCand.set(o.candidateId, list);
    }
    const target = [...eligible].sort((a, b) => {
      const nA = (obsByCand.get(a.candidateId)?.length ?? 0) + a.canarySamples;
      const nB = (obsByCand.get(b.candidateId)?.length ?? 0) + b.canarySamples;
      if (nB !== nA) return nB - nA;
      const mA = a.thompsonAlpha / Math.max(1, a.thompsonAlpha + a.thompsonBeta);
      const mB = b.thompsonAlpha / Math.max(1, b.thompsonAlpha + b.thompsonBeta);
      return mB - mA;
    })[0];
    const tObs = obsByCand.get(target.candidateId) ?? [];
    const sprt = fallbackEvaluateSprt(
      target,
      tObs,
      baselineSignals,
      sm.consecutiveRollbacks,
      sm.quarantineThreshold,
    );

    const updatedOps = payload.metaOperators.map((op) => {
      if (op.operatorId !== target.operatorId) return op;
      const wins = op.wins + (sprt.verdict === 'COMMIT_ELITE' ? 1 : 0);
      const rollbacks = op.rollbacks + (sprt.verdict === 'ROLLBACK_AND_BLACKLIST' ? 1 : 0);
      const nTot = Math.max(1, wins + op.losses + rollbacks);
      const meanDelta = roundN(((nTot - 1) * op.meanDelta + sprt.meanObjectiveDelta) / nTot);
      return { ...op, wins, rollbacks, meanDelta, updatedAt: payload.nowIso };
    });

    const cadence = Math.max(1, sm.metaEvolveCadence);
    if (sprt.verdict === 'COMMIT_ELITE') {
      const lastSig = tObs.length > 0 ? tObs[tObs.length - 1].signals : payload.currentSignals;
      const mergedMem                                  =
        target.patchKind === 'MEMORY_PARAMS' ? { ...activeMem, ...(target.memoryParamsDelta ?? {}) } : null;
      const polId = `pol_${createHash('sha256').update(`${target.candidateId}|${payload.nowIso}`).digest('hex').slice(0, 12)}`;
      const signedHash = createHash('sha256')
        .update(`${payload.roleId}|${payload.audienceId}|${niche}|${target.patchKind}|${target.patchContent}`)
        .digest('hex')
        .slice(0, 20);
      const commitEliteIntent                      = {
        policyId: polId,
        roleId: payload.roleId,
        audienceId: payload.audienceId,
        fieldType: payload.currentSignals.fieldType,
        scenarioKey: payload.currentSignals.scenarioKey,
        nicheKey: niche,
        targetLayer: target.targetLayer,
        patchKind: target.patchKind,
        patchContent: target.patchContent,
        memoryParams: mergedMem,
        fitnessVector: computeObjectiveVector(lastSig),
        qdScore: computeObjectiveScalarReward(lastSig),
        signedBaselineHash: signedHash,
        recallHandle: `policy/${polId}`,
        halfLifeDays: 21,
        activeAccessCount: 0,
        lastActivatedAt: payload.nowIso,
        status: 'ELITE',
        createdAt: payload.nowIso,
        updatedAt: payload.nowIso,
      };
      const nextCompleted = sm.completedEvalCycles + 1;
      return {
        ...base,
        sprtResult: sprt,
        updatedMetaOperators: updatedOps,
        commitEliteIntent,
        nextMemoryParams: mergedMem,
        nextState: nextCompleted % cadence === 0 ? 'META_EVOLVE' : 'OBSERVE',
        transitionReason: `sprt_committed_elite:${target.candidateId}`,
      };
    }

    if (sprt.verdict === 'ROLLBACK_AND_BLACKLIST') {
      const reasonStr = sprt.vetoReasons.join(',') || 'sprt_rejected';
      const newBlacklistIntent                     = {
        blacklistId: `blk_${createHash('sha256').update(`${target.candidateId}|${payload.nowIso}`).digest('hex').slice(0, 12)}`,
        roleId: payload.roleId,
        audienceId: payload.audienceId,
        nicheKey: niche,
        directionHash: target.directionHash,
        operatorId: target.operatorId,
        patternSummary: target.patchContent.slice(0, 180),
        rollbackReason: reasonStr,
        expiresAt: null,
        createdAt: payload.nowIso,
      };
      if (sprt.enterQuarantine) {
        return {
          ...base,
          sprtResult: sprt,
          updatedMetaOperators: updatedOps,
          rollbackTargetHash: sm.signedBaselineHash,
          newBlacklistIntent,
          nextState: 'QUARANTINE',
          quarantineReason: `consecutive_rollbacks_reached:${sm.consecutiveRollbacks + 1}>=${sm.quarantineThreshold}:${reasonStr}`,
          transitionReason: 'circuit_breaker_quarantine_engaged',
        };
      }
      const nextCompleted = sm.completedEvalCycles + 1;
      return {
        ...base,
        sprtResult: sprt,
        updatedMetaOperators: updatedOps,
        rollbackTargetHash: sm.signedBaselineHash,
        newBlacklistIntent,
        nextState: nextCompleted % cadence === 0 ? 'META_EVOLVE' : 'OBSERVE',
        transitionReason: `atomic_rollback_and_blacklist:${reasonStr}`,
      };
    }

    return {
      ...base,
      sprtResult: sprt,
      updatedMetaOperators: updatedOps,
      nextState: 'CANARY',
      transitionReason: `sprt_inconclusive_continue_canary:llr=${sprt.llr}`,
    };
  }

  if (curState === 'META_EVOLVE') {
    const evolved = fallbackMetaEvolution(payload.metaOperators, payload.nowIso);
    return {
      ...base,
      updatedMetaOperators: evolved,
      nextState: 'OBSERVE',
      transitionReason: `meta_evolved_${evolved.length}_operators`,
    };
  }

  return base;
}

// Deterministic TS fallback for `distill.extract` mirroring `distillation_engine.py`
function quickTokenSet(text        )              {
  const low = (text || '').toLowerCase();
  const out = new Set        ();
  for (const m of low.matchAll(/[a-z0-9_]{2,}/g)) out.add(m[0]);
  for (const m of low.matchAll(/[\u4e00-\u9fff\u3400-\u4dbf]+/g)) {
    const run = m[0];
    if (run.length === 1) out.add(run);
    else {
      for (let i = 0; i < run.length - 1; i += 1) out.add(run.slice(i, i + 2));
    }
  }
  return out;
}

function jaccardSet(a             , b             )         {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function mergeUniqueStr(existing                   , additions                   , cap = 24)           {
  const seen = new Set(existing.map((x) => x.toLowerCase()));
  const out = [...existing];
  for (const item of additions) {
    const clean = item.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
  }
  return out.slice(-cap);
}

function fallbackDistillExtract(payload                       )                         {
  const userTexts = payload.turns.filter((t) => t.role === 'user' && t.text.trim()).map((t) => t.text.trim());
  const prevDoc = payload.existingUserModel?.model ?? {
    conceptVocabulary: [],
    reasoningHabits: [],
    implicitPriors: [],
    aestheticRedlines: [],
    frictionTriggers: [],
  };

  let userModelIntent                                            = null;
  if (userTexts.length > 0) {
    const newVocab           = [];
    const newHabits           = [];
    const newPriors           = [];
    const newRedlines           = [];
    const newFrictions           = [];

    const habitRules                                   = [
      ['first_principles_decomposition', /(第一性原理|拆解|本质|公理|invariant|first principles)/i],
      ['counterfactual_ablation', /(反事实|对照|消融|控制变量|counterfactual|ablation|baseline)/i],
      ['falsification_and_counterexample', /(反例|证伪|边界条件|极端情况|counterexample|edge case|falsify)/i],
      ['systems_and_dynamics_framing', /(状态机|闭环|反馈|动力学|半衰期|稳态|state machine|feedback loop|dynamics)/i],
      ['mathematical_formalization', /(公式|定理|概率|熵|残差|帕累托|SPRT|Thompson|VAR\(1\)|entropy|Pareto)/i],
    ];

    for (const text of userTexts) {
      for (const m of text.matchAll(/[「『《"']([^」』》"'\n]{2,24})[」』》"']/g)) newVocab.push(m[1].trim());
      for (const m of text.matchAll(/\b([A-Za-z][A-Za-z0-9_-]{2,24})\b/g)) {
        if (/[A-Z]/.test(m[1])) newVocab.push(m[1]);
      }
      for (const [h, re] of habitRules) if (re.test(text)) newHabits.push(h);
      for (const m of text.matchAll(/(?:本质上|前提是|核心在于|第一性原理|我认为|在我看来|fundamentally|first principles|my prior is)\s*([^。！？\n]{4,60})/gi)) {
        newPriors.push(m[1].trim().slice(0, 80));
      }
      for (const m of text.matchAll(/(?:最讨厌|反感|别用|不要用|严禁|受不了|绝不|hate|dislike|never use|avoid)\s*([^，。！？\n]{2,36})/gi)) {
        newRedlines.push(m[1].trim().slice(0, 60));
      }
      // SCP residuals describe prediction quality, not a speaker's verdict.
      const fm = text.match(/(?:^|[。！!，,；;\n]\s*)(?:(?:你(?:的)?(?:刚才|又|这次|这样|现在)?|这(?:个回答|语气|回复)|(?:你的?|这个)?(?:回答|回复|说话)(?:得)?|我(?:最)?(?:讨厌|反感|受不了)|请?(?:别|不要|不许)(?:再|用)?)(?:也|真的|太|很|有点|这么|总是|实在|像|在){0,3}|(?:your (?:answer|reply) (?:was|is|sounds)|you(?:'re| are| sound)|stop) (?:too |so )?)?(敷衍|客服腔|太啰嗦|跳步|胡编|答非所问|打官腔|机械|听不懂重点|robotic|evasive|hallucinat(?:ing|ed|ion))(?:我|了|啦|啊|吧|呢|呀|哦|一点|的回答|的回复|得很){0,3}(?=$|[，。！!,.；;\n])/i);
      if (fm) newFrictions.push(`trigger:${fm[1]}`);
    }

    const merged = {
      conceptVocabulary: mergeUniqueStr(prevDoc.conceptVocabulary, newVocab, 24),
      reasoningHabits: mergeUniqueStr(prevDoc.reasoningHabits, newHabits, 12),
      implicitPriors: mergeUniqueStr(prevDoc.implicitPriors, newPriors, 12),
      aestheticRedlines: mergeUniqueStr(prevDoc.aestheticRedlines, newRedlines, 12),
      frictionTriggers: mergeUniqueStr(prevDoc.frictionTriggers.filter(t => !t.startsWith('high_pred_error_context:')), newFrictions, 12),
    };
    const changed = JSON.stringify(merged) !== JSON.stringify(prevDoc);
    const prevEma = payload.existingUserModel?.predictionErrorEma ?? payload.scpPredictionError;
    const nextEma = roundN(0.7 * prevEma + 0.3 * Math.max(0, payload.scpPredictionError));
    if (changed || !payload.existingUserModel) {
      userModelIntent = {
        model: merged,
        predictionErrorEma: nextEma,
        evidenceHandles: payload.sourceHandles.slice(0, 8),
        changed,
      };
    }
  }

  // Tier 2: Concept Crystals & ReasoningBank
  const crystalIntents                                                          = [];
  const seenNames = new Set        ();
  const existingIdx = payload.existingCrystals
    .filter((c) => c.status === 'hypothesis' || c.status === 'verified')
    .map((c) => ({ id: c.crystalId, name: c.name.toLowerCase(), toks: quickTokenSet(`${c.name} ${c.definition}`) }));

  for (const turn of payload.turns) {
    const text = turn.text.trim();
    if (text.length < 18) continue;
    const defM = text.match(
      /(?:定义|称为|叫做|所谓|概念|框架|定理|定律|原则|机制|范式|definition|concept|framework|invariant|principle)\s*[：:是为]?\s*([^。！？\n]{6,140})/i,
    );
    const derivHit = /(?:第一步|第二步|第三步|首先|其次|最后|推导|步骤|step\s*1|step\s*2|therefore|hence)/i.test(text);
    if (!defM && !derivHit) continue;
    const quoted = text.match(/[「『《"']([^」』》"'\n]{2,24})[」』》"']/);
    const kind = derivHit && !defM ? 'reasoning_schema' : 'concept_crystal';
    const name = quoted ? quoted[1].trim() : defM ? text.slice(0, 28).replace(/\n/g, ' ').trim() : `推导范式：${text.slice(0, 22).replace(/\n/g, ' ').trim()}`;
    const nameKey = name.toLowerCase();
    if (!name || seenNames.has(nameKey)) continue;
    seenNames.add(nameKey);

    const definition = defM ? defM[1].trim() : text.slice(0, 260);
    const bM = text.match(/(?:边界|适用条件|前提|仅在|局限|boundary|scope|only when|constraint)[：:是为]?\s*([^。！？\n]{4,100})/i);
    const boundaries = bM ? bM[1].trim() : '适用于当前论证前提成立的语境，跨域需重新验证边界。';
    const counterexamples = Array.from(
      text.matchAll(/(?:反例|例外|失效情况|打破|counterexample|exception|fails when)[：:是为]?\s*([^。！？\n]{4,100})/gi),
    )
      .map((m) => m[1].trim())
      .slice(0, 4);
    const derivationSteps = derivHit
      ? text
          .split(/[。；;\n]+/)
          .map((p) => p.trim())
          .filter((p) => p.length >= 4)
          .slice(0, 6)
      : [];

    const candToks = quickTokenSet(`${name} ${definition}`);
    let bestSim = 0;
    let bestTarget                = null;
    for (const ex of existingIdx) {
      const sim = Math.max(jaccardSet(candToks, ex.toks), ex.name === nameKey ? 1 : 0);
      if (sim > bestSim) {
        bestSim = sim;
        bestTarget = ex.id;
      }
    }
    const relationEdge =
      bestTarget && bestSim >= 0.28
        ? {
            targetCrystalId: bestTarget,
            edgeType: /(推翻|取代|重构|不再适用|修正之前|其实不对|supersede|replace previous|obsolete|refute)/i.test(text)
              ? ('superseded_by'         )
              : ('refines'         ),
          }
        : null;

    crystalIntents.push({
      kind,
      name: name.slice(0, 100),
      definition: definition.slice(0, 500),
      boundaries: boundaries.slice(0, 300),
      counterexamples,
      derivationSteps,
      confidence: counterexamples.length > 0 || bM ? 0.62 : 0.52,
      evidenceHandles: payload.sourceHandles.slice(0, 6),
      relationEdge,
    });
    if (crystalIntents.length >= 4) break;
  }

  // Tier 3: Python Skill Candidates
  const existingTools = new Set(payload.existingSkills.map((s) => s.toolName.toLowerCase()));
  const skillIntents                                                        = [];
  for (const turn of payload.turns) {
    const text = turn.text.trim();
    if (!text.toLowerCase().includes('```python')) continue;
    const blocks = Array.from(text.matchAll(/```python\s*([\s\S]*?)```/gi)).map((m) => m[1].trim());
    if (blocks.length === 0) continue;
    const codeBlock = blocks[0];
    const testBlockRaw = blocks.length >= 2 ? blocks[1] : '';
    const fnMatches = Array.from(codeBlock.matchAll(/^\s*def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)/gm));
    let entryFn                = null;
    const inlineTests           = [];
    for (const m of fnMatches) {
      if (m[1].startsWith('test_')) inlineTests.push(m[1]);
      else if (!entryFn) entryFn = m[1];
    }
    if (!entryFn) continue;
    const toolName = entryFn.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 48);
    if (!toolName || existingTools.has(toolName)) continue;
    existingTools.add(toolName);
    const unitTestCode =
      testBlockRaw ||
      (inlineTests.length > 0
        ? inlineTests.map((t) => `${t}()`).join('\n')
        : `def test_callable():\n    assert callable(${entryFn})\n`);
    const skillKind = text.toLowerCase().includes('hotpatch') || toolName.startsWith('score_') ? 'sidecar_hotpatch' : 'micro_tool';
    skillIntents.push({
      name: `Distilled skill: ${entryFn}`,
      description: text.split('```')[0].trim().slice(0, 240) || `Python micro-tool ${entryFn}`,
      toolName,
      skillKind,
      inputSchema: { type: 'object', additionalProperties: true, description: `Arguments forwarded to ${entryFn}` },
      outputSchema: { type: 'object', additionalProperties: true },
      pythonCode: codeBlock,
      unitTestCode,
    });
    if (skillIntents.length >= 2) break;
  }

  return {
    userModelIntent,
    crystalIntents,
    skillIntents,
    auditNotes: [
      `tier1_changed:${Boolean(userModelIntent?.changed)}`,
      `tier2_crystals:${crystalIntents.length}`,
      `tier3_skills:${skillIntents.length}`,
      'engine:ts_fallback',
    ],
  };
}

// =========================================================================
// LivingCognitiveEngine (Main Single-Writer TS Orchestrator)
// =========================================================================

                                            
                                     
                                                           
                                                 
                                        
                                       
                                           
                                                                                
 

                                         
                                   
                                               
                                       
                                           
                                                      
                                                    
                                 
 

                                               
                                             
                            
                               
                                      
                                   
                                       
                                                      
                                       
 

export class LivingCognitiveEngine {
                   storage                  ;
                   getSidecar                                     ;
                   getGuardrailMode                     ;
                   getMaxCueChars              ;
                   getPythonBin              ;
                   getPythonRootDir              ;
                   onMemoryParamsCommitted                                             ;
                   pendingCanaryObs = new Map 
           
                                                                                                               
   ();

  constructor(deps                           ) {
    this.storage = deps.storage;
    this.getSidecar = deps.getSidecar;
    this.getGuardrailMode = deps.getGuardrailMode;
    this.getMaxCueChars = deps.getMaxCueChars;
    this.getPythonBin = deps.getPythonBin ?? resolveDefaultPythonBin;
    this.getPythonRootDir = deps.getPythonRootDir ?? (() => '');
    this.onMemoryParamsCommitted = deps.onMemoryParamsCommitted;
  }

          scopeKey(roleId        , audienceId        )         {
    return `${roleId}::${audienceId}`;
  }

  /**
   * Execute one atomic transition step of the 7-state Frontier RSI state machine.
   * Calls read-only Python Sidecar `rsi.step` (with deterministic TS fallback) and
   * commits all returned Write Intents transactionally in SQLite via `storage.atomic`.
   */
  async stepRsiStateMachine(params   
                            
                                
                                                     
                                                                                      
                                                         
                                              
                                                     
                                            
                                   
                              
                                                
        
                                                               
                             
                              
                                          
                                        
   )                                  {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const sm = this.storage.cognitive.getOrCreateStateMachine(params.roleId, params.audienceId, nowIso, {
      quarantineThreshold: params.quarantineThreshold,
      metaEvolveCadence: params.metaEvolveCadence,
    });
    const previousState = sm.state;
    const nicheKey = buildNicheKey(params.currentSignals.fieldType, params.currentSignals.scenarioKey);
    const activeElite = this.storage.cognitive.getActiveElite(params.roleId, params.audienceId, nicheKey);
    const activeCandidates = sm.activeCycleId
      ? this.storage.cognitive.listCandidates({
          roleId: params.roleId,
          audienceId: params.audienceId,
          cycleId: sm.activeCycleId,
          limit: 30,
        })
      : [];
    const blacklist = this.storage.cognitive.listBlacklist(params.roleId, params.audienceId, nicheKey, nowIso);
    const metaOperators = this.storage.cognitive.ensureDefaultMetaOperators(nowIso);

    const sk = this.scopeKey(params.roleId, params.audienceId);
    const bufferedObs = this.pendingCanaryObs.get(sk) ?? [];
    const combinedObs = [...bufferedObs, ...(params.canaryObservations ?? [])];

    const traceId = params.traceId ?? `rsi_${params.roleId}_${Date.now()}`;
    const seed = createHash('sha256')
      .update(`${params.roleId}:${params.audienceId}:${sm.state}:${sm.activeCycleId ?? 'none'}:${nowIso}`)
      .digest('hex');

    const effectiveFailures                                      = [...(params.recentFailureTrajectories ?? [])];
    if (
      sm.state === 'SHADOW_REPLAY' &&
      params.useGoldenSlicesInShadowReplay !== false &&
      !effectiveFailures.some((t) => Boolean(t.isGoldenSlice))
    ) {
      const goldenTrajs = loadGoldenReplayTrajectories({
        goldenSlicesPath: params.goldenSlicesPath,
        fieldType: params.currentSignals.fieldType === 'public_group' ? 'public_group' : undefined,
      });
      if (params.currentSignals.fieldType === 'public_group' && goldenTrajs.length > 0) {
        effectiveFailures.push(...goldenTrajs);
      }
    }

    const payload                 = {
      roleId: params.roleId,
      audienceId: params.audienceId,
      stateMachine: sm,
      currentSignals: params.currentSignals,
      recentFailureTrajectories: effectiveFailures,
      pairedReplays: sm.state === 'SHADOW_REPLAY' ? params.pairedReplays : undefined,
      activeElite,
      activeCandidates: sm.state === 'CANARY' || sm.state === 'EVAL_DECIDE'
        ? activeCandidates.filter(eligibleCanary) : activeCandidates,
      canaryObservations: combinedObs,
      blacklist,
      metaOperators,
      l0Fingerprint: params.l0Fingerprint ?? {},
      guardrailMode: this.getGuardrailMode(),
      maxCueChars: this.getMaxCueChars(),
      goldenSlicesPath: params.goldenSlicesPath ?? null,
      nowIso,
    };

    const sidecar = await this.getSidecar();
    let stepOutput                 ;
    let fallbackUsed = false;

    if (sidecar) {
      const rpc = await sidecar.callWithFallback                                 (
        'rsi.step',
        {
          traceId,
          deterministicSeed: seed,
          algorithmId: 'baseline.living_rsi_v3',
          volatileParams: { guardrailMode: payload.guardrailMode, nicheKey },
          budgetMs: 1200,
        },
        payload,
        () => fallbackStepRsi(payload, seed),
      );
      stepOutput = rpc.data;
      fallbackUsed = rpc.provenance.fallbackUsed;
    } else {
      stepOutput = fallbackStepRsi(payload, seed);
      fallbackUsed = true;
    }

    // A legacy sidecar may still grant operator bonuses to an unevaluated patch.
    // Recheck claimed promotions against the host's evidence before persisting.
    if (sm.state === 'SHADOW_REPLAY' && !fallbackUsed) {
      const passed = stepOutput.shadowResults.filter(r => r.report.passed);
      if (stepOutput.shadowResults.some(r => !r.report.evidence) ||
          (stepOutput.nextState === 'CANARY') !== (passed.length > 0) ||
          passed.some(r => {
            const c = activeCandidates.find(x => x.candidateId === r.candidateId);
            return !c || r.report.evidence !== 'paired' || !fallbackShadowReplay(c, effectiveFailures,
              payload.pairedReplays ?? [], blacklist, payload.maxCueChars).passed;
          })) {
        stepOutput = fallbackStepRsi(payload, seed);
        fallbackUsed = true;
      }
    }

    // Commit ALL Write Intents atomically inside a single TS SQLite transaction
    let nextSm                        = sm;
    let committedElite                             = null;
    let rolledBackTo                             = null;
    let transition                      ;

    this.storage.atomic(() => {
      let nextCycleId = sm.activeCycleId;
      if (previousState === 'OBSERVE' && stepOutput.nextState === 'CAUSAL_DIAGNOSE') {
        nextCycleId = `cyc_${randomUUID().slice(0, 10)}`;
      }
      const isP6Freeze = stepOutput.diagnosis?.causeClass === 'P6_EXTERNAL_DISTURBANCE';
      const nextBaselineSignals = sm.baselineSignals ?? (isP6Freeze ? null : params.currentSignals);

      // 1. Persist newly synthesized TextGrad candidates
      for (const c of stepOutput.synthesizedCandidates) {
        const candCycleId = nextCycleId ?? c.cycleId;
        nextCycleId = candCycleId;
        this.storage.cognitive.upsertCandidate({
          ...c,
          cycleId: candCycleId,
          updatedAt: nowIso,
        });
      }

      // 2. Apply Shadow Replay verification results
      if (stepOutput.shadowResults.length > 0) {
        const byId = new Map(activeCandidates.map((c) => [c.candidateId, c]));
        for (const sr of stepOutput.shadowResults) {
          const existing = byId.get(sr.candidateId);
          if (!existing) continue;
          this.storage.cognitive.upsertCandidate({
            ...existing,
            shadowPassed: sr.report.evidence === 'unverified' ? null : sr.report.passed,
            shadowScore: sr.report.evidence === 'paired' ? sr.report.shadowScore : null,
            shadowReport: sr.report,
            status: sr.report.evidence === 'unverified' ? 'SYNTHESIZED' :
              sr.report.passed ? 'SHADOW_PASSED' : 'SHADOW_REJECTED',
            updatedAt: nowIso,
          });
        }
      }

      // 3. Apply Canary arm activation
      if (stepOutput.canarySelection?.candidate) {
        const chosen = activeCandidates.find(
          (c) => c.candidateId === stepOutput.canarySelection?.candidate?.candidateId,
        );
        if (chosen && chosen.status === 'SHADOW_PASSED' && eligibleCanary(chosen)) {
          this.storage.cognitive.upsertCandidate({
            ...chosen,
            status: 'CANARY_ACTIVE',
            updatedAt: nowIso,
          });
        }
      }

      // 4. Apply EVAL_DECIDE SPRT results (Commit Elite OR Atomic Rollback + Blacklist + Quarantine)
      let nextSignedHash = sm.signedBaselineHash;
      let nextRollbacks = sm.consecutiveRollbacks;
      let nextCompleted = sm.completedEvalCycles;
      let nextQuarantineReason = sm.quarantineReason;
      let nextQuarantinedAt = sm.quarantinedAt;
      let nextMemParams = sm.activeMemoryParams;
      let updatedBaselineSignals = nextBaselineSignals;

      if (stepOutput.sprtResult) {
        // Identify evaluated target candidate
        const obsCountByCand = new Map                ();
        for (const o of combinedObs) {
          obsCountByCand.set(o.candidateId, (obsCountByCand.get(o.candidateId) ?? 0) + 1);
        }
        const eligible = activeCandidates.filter(eligibleCanary);
        const evaluated =
          eligible.find((c) => stepOutput.transitionReason.includes(c.candidateId)) ??
          (stepOutput.newBlacklistIntent
            ? eligible.find((c) => c.directionHash === stepOutput.newBlacklistIntent?.directionHash)
            : undefined) ??
          [...eligible].sort(
            (a, b) =>
              (obsCountByCand.get(b.candidateId) ?? 0) +
              b.canarySamples -
              ((obsCountByCand.get(a.candidateId) ?? 0) + a.canarySamples),
          )[0];

        if (evaluated) {
          const addedObs = obsCountByCand.get(evaluated.candidateId) ?? 0;
          const nextCandStatus =
            stepOutput.sprtResult.verdict === 'COMMIT_ELITE'
              ? 'COMMITTED'
              : stepOutput.sprtResult.verdict === 'ROLLBACK_AND_BLACKLIST'
                ? 'ROLLED_BACK'
                : 'CANARY_ACTIVE';
          this.storage.cognitive.upsertCandidate({
            ...evaluated,
            canarySamples: evaluated.canarySamples + addedObs,
            sprtLlr: stepOutput.sprtResult.llr,
            sprtVerdict: stepOutput.sprtResult.verdict,
            status: nextCandStatus,
            updatedAt: nowIso,
          });
          if (nextCandStatus === 'COMMITTED' || nextCandStatus === 'ROLLED_BACK') {
            for (const other of eligible) {
              if (other.candidateId !== evaluated.candidateId) {
                this.storage.cognitive.upsertCandidate({
                  ...other,
                  status: 'DISCARDED',
                  updatedAt: nowIso,
                });
              }
            }
          }
        }

        if (stepOutput.commitEliteIntent) {
          const ci = stepOutput.commitEliteIntent;
          committedElite = this.storage.cognitive.commitMapElite({
            policyId: ci.policyId,
            roleId: ci.roleId,
            audienceId: ci.audienceId,
            fieldType: ci.fieldType,
            scenarioKey: ci.scenarioKey,
            targetLayer: ci.targetLayer,
            patchKind: ci.patchKind,
            patchContent: ci.patchContent,
            memoryParams: ci.memoryParams,
            fitnessVector: ci.fitnessVector,
            qdScore: ci.qdScore,
            halfLifeDays: ci.halfLifeDays,
            nowIso,
          });
          nextSignedHash = committedElite.signedBaselineHash;
          nextRollbacks = 0;
          nextCompleted += 1;
          nextCycleId = null;
          updatedBaselineSignals =
            combinedObs.length > 0 ? combinedObs[combinedObs.length - 1].signals : params.currentSignals;
          if (stepOutput.nextMemoryParams) {
            nextMemParams = stepOutput.nextMemoryParams;
          }
          this.pendingCanaryObs.delete(sk);
        } else if (stepOutput.sprtResult.verdict === 'ROLLBACK_AND_BLACKLIST') {
          rolledBackTo = this.storage.cognitive.rollbackNicheToSignedHash(
            params.roleId,
            params.audienceId,
            nicheKey,
            stepOutput.rollbackTargetHash ?? sm.signedBaselineHash,
            nowIso,
          );
          if (rolledBackTo?.memoryParams) nextMemParams = rolledBackTo.memoryParams;
            if (stepOutput.newBlacklistIntent) {
            this.storage.cognitive.addBlacklistEntry(stepOutput.newBlacklistIntent);
          }
          nextRollbacks += 1;
          nextCompleted += 1;
          nextCycleId = null;
          if (stepOutput.nextState === 'QUARANTINE') {
            nextQuarantineReason = stepOutput.quarantineReason ?? 'consecutive_rollbacks_exceeded';
            nextQuarantinedAt = nowIso;
          }
          this.pendingCanaryObs.delete(sk);
        } else {
          // CONTINUE_CANARY: observations have been folded into candidate LLR; clear buffer
          this.pendingCanaryObs.delete(sk);
        }
      }

      // 5. Persist 2nd-order Meta-Evolution operator updates
      for (const op of stepOutput.updatedMetaOperators) {
        this.storage.cognitive.upsertMetaOperator(op);
      }

      // Clear active cycle ID when aborting back to OBSERVE
      if (stepOutput.nextState === 'OBSERVE' && previousState !== 'OBSERVE') {
        nextCycleId = null;
        this.pendingCanaryObs.delete(sk);
      }

      nextSm = this.storage.cognitive.saveStateMachine({
        roleId: params.roleId,
        audienceId: params.audienceId,
        state: stepOutput.nextState,
        activeCycleId: nextCycleId,
        signedBaselineHash: nextSignedHash,
        consecutiveRollbacks: nextRollbacks,
        quarantineThreshold: sm.quarantineThreshold,
        completedEvalCycles: nextCompleted,
        metaEvolveCadence: sm.metaEvolveCadence,
        quarantineReason: nextQuarantineReason,
        quarantinedAt: nextQuarantinedAt,
        baselineSignals: updatedBaselineSignals,
        activeMemoryParams: nextMemParams,
        lastDiagnosis: stepOutput.diagnosis ?? sm.lastDiagnosis,
        updatedAt: nowIso,
      });

      transition = this.storage.cognitive.appendTransition({
        roleId: params.roleId,
        audienceId: params.audienceId,
        cycleId: sm.activeCycleId ?? nextCycleId,
        fromState: previousState,
        toState: stepOutput.nextState,
        triggerReason: stepOutput.transitionReason,
        causeClass: stepOutput.diagnosis?.causeClass ?? null,
        signals: params.currentSignals,
        payload: {
          synthesizedCount: stepOutput.synthesizedCandidates.length,
          shadowEvaluated: stepOutput.shadowResults.length,
          sprtVerdict: stepOutput.sprtResult?.verdict ?? null,
          sprtLlr: stepOutput.sprtResult?.llr ?? null,
          committedPolicyId: committedElite?.policyId ?? null,
          blacklistedDirection: stepOutput.newBlacklistIntent?.directionHash ?? null,
          updatedMetaOperators: stepOutput.updatedMetaOperators.length,
          auditNotes: stepOutput.auditNotes,
          fallbackUsed,
        },
        createdAt: nowIso,
      });
    });

    if (committedElite && stepOutput.nextMemoryParams && this.onMemoryParamsCommitted) {
      this.onMemoryParamsCommitted(stepOutput.nextMemoryParams);
    }

    return {
      previousState,
      stateMachine: nextSm,
      stepOutput,
      transition,
      committedElite,
      rolledBackTo,
      fallbackUsed,
    };
  }

  /**
   * Select active policy pointer for a live turn WITHOUT mutating L0:
   *   - In `CANARY`: Contextual Thompson Sampling between `baseline` and shadow-passed candidates.
   *   - Otherwise: returns the committed MAP-Elites cell (`policy/<id>`) for `(fieldType, scenarioKey)`.
   */
  selectPolicyForTurn(params   
                            
                                
                                  
                                  
                           
                             
   )                               {
    const scenario = params.scenarioKey ?? 'general';
    const nicheKey = buildNicheKey(params.fieldType, scenario);
    const sm = this.storage.cognitive.listStateMachines(params.roleId).find(
      (x) => x.audienceId === params.audienceId,
    );

    if (sm && sm.state === 'CANARY' && sm.activeCycleId) {
      const cands = this.storage.cognitive
        .listCandidates({
          roleId: params.roleId,
          audienceId: params.audienceId,
          cycleId: sm.activeCycleId,
          statuses: ['SHADOW_PASSED', 'CANARY_ACTIVE'],
        })
        .filter((c) => c.nicheKey === nicheKey && eligibleCanary(c));
      if (cands.length > 0) {
        const pick = selectCanaryArmThompson(cands, nicheKey, params.seed ?? `${params.roleId}:${Date.now()}`);
        if (!pick.isBaseline && pick.candidate) {
          return {
            mode: 'canary',
            nicheKey,
            isBaseline: false,
            candidateId: pick.candidate.candidateId,
            policyId: null,
            recallHandle: null,
            targetLayer: pick.candidate.targetLayer,
            patchSummary: pick.candidate.patchContent.slice(0, 160),
          };
        }
        return {
          mode: 'canary',
          nicheKey,
          isBaseline: true,
          candidateId: null,
          policyId: null,
          recallHandle: null,
          targetLayer: null,
          patchSummary: null,
        };
      }
    }

    const elite = this.storage.cognitive.getActiveElite(params.roleId, params.audienceId, nicheKey);
    if (elite) {
      return {
        mode: 'elite',
        nicheKey,
        isBaseline: false,
        candidateId: null,
        policyId: elite.policyId,
        recallHandle: elite.recallHandle,
        targetLayer: elite.targetLayer,
        patchSummary: elite.patchContent.slice(0, 140),
      };
    }

    return {
      mode: 'none',
      nicheKey,
      isBaseline: true,
      candidateId: null,
      policyId: null,
      recallHandle: null,
      targetLayer: null,
      patchSummary: null,
    };
  }

  /**
   * Record online objective feedback for a Canary candidate (updates Thompson Beta posterior
   * and buffers the grounded observation for the next `EVAL_DECIDE` Wald SPRT step).
   */
  recordCanaryFeedback(params   
                            
                                
                                 
                                              
                                     
                             
   )                           {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const reward = clip01(params.rewardOverride ?? computeObjectiveScalarReward(params.signals));
    const list = this.storage.cognitive.listCandidates({
      roleId: params.roleId,
      audienceId: params.audienceId,
      limit: 50,
    });
    const cand = list.find((c) => c.candidateId === params.candidateId);
    const sm = this.storage.cognitive.listStateMachines(params.roleId).find(row=>row.audienceId===params.audienceId);
    if (!cand || sm?.state !== 'CANARY' || sm.activeCycleId !== cand.cycleId ||
        !eligibleCanary(cand) || !Number.isFinite(reward) ||
        buildNicheKey(params.signals.fieldType,params.signals.scenarioKey) !== cand.nicheKey) return null;

    const updated = this.storage.cognitive.upsertCandidate({
      ...cand,
      thompsonAlpha: roundN(cand.thompsonAlpha + reward, 4),
      thompsonBeta: roundN(cand.thompsonBeta + (1 - reward), 4),
      status: cand.status === 'SHADOW_PASSED' ? 'CANARY_ACTIVE' : cand.status,
      updatedAt: nowIso,
    });

    const sk = this.scopeKey(params.roleId, params.audienceId);
    const buf = this.pendingCanaryObs.get(sk) ?? [];
    buf.push({ candidateId: params.candidateId, reward, signals: params.signals });
    this.pendingCanaryObs.set(sk, buf);
    return updated;
  }

  /**
   * Explicitly release a `QUARANTINE`-locked scope back to `OBSERVE` and reset rollback counter.
   */
  releaseQuarantine(params   
                            
                                
                            
                             
   )                                                                                             {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const sm = this.storage.cognitive.getOrCreateStateMachine(params.roleId, params.audienceId, nowIso);
    const prev = sm.state;
    let nextSm                        ;
    let transition                      ;
    this.storage.atomic(() => {
      nextSm = this.storage.cognitive.saveStateMachine({
        ...sm,
        state: 'OBSERVE',
        activeCycleId: null,
        consecutiveRollbacks: 0,
        quarantineReason: null,
        quarantinedAt: null,
        updatedAt: nowIso,
      });
      transition = this.storage.cognitive.appendTransition({
        roleId: params.roleId,
        audienceId: params.audienceId,
        cycleId: null,
        fromState: prev,
        toState: 'OBSERVE',
        triggerReason: `quarantine_released:${params.reason.slice(0, 120)}`,
        payload: { operatorReleaseReason: params.reason },
        createdAt: nowIso,
      });
    });
    return { stateMachine: nextSm, transition };
  }

  // =========================================================================
  // 3-Tier Cognitive Distillation & Isolated Tier 3 Skill Pool
  // =========================================================================

  /**
   * Run the 3-Tier LivingMemory x RSI Cognitive Distillation pipeline:
   *   - Tier 1: Idiographic User Model (`mind/<id>`)
   *   - Tier 2: Concept Crystals & ReasoningBank (`crystal/<id>`, strictly `hypothesis`!)
   *   - Tier 3: Sandboxed Executable Skills (`skill/<id>`, strictly `hypothesis` until verified!)
   */
  async runCognitiveDistillation(params   
                            
                                
                                          
                                     
                              
                                          
                            
                           
                                  
                                
        
                                         
                                               
                                        
                                                              
                                   
                                              
                             
                              
   )           
                                                          
                                              
                                                                                                       
                                                       
                                                      
                                           
                                   
     {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const coalescedTurns = coalesceMultiBubbleTurns(
      params.turns,
      params.bubbleCoalesceWindowSec ?? DEFAULT_MULTI_BUBBLE_WINDOW_SEC,
    );
    const storedModel = this.storage.cognitive.getUserModel(params.roleId, params.audienceId, params.personId);
    const prev = params.previewModel;
    const existingUserModel = params.previewOnly && prev && prev.roleId === params.roleId &&
      prev.audienceId === params.audienceId && prev.personId === params.personId ? prev : storedModel;
    const existingCrystals = params.previewOnly ? [] : this.storage.cognitive.listConceptCrystals({
      roleId: params.roleId,
      audienceId: params.audienceId,
      limit: 60,
    });
    const existingSkills = params.previewOnly ? [] : this.storage.cognitive.listExecutableSkills({
      roleId: params.roleId,
      audienceId: params.audienceId,
      limit: 60,
    });

    const payload                        = {
      roleId: params.roleId,
      audienceId: params.audienceId,
      visibility: params.visibility,
      personId: params.personId,
      turns: coalescedTurns,
      scpPredictionError: params.scpPredictionError ?? 0,
      existingUserModel,
      existingCrystals,
      existingSkills,
      sourceHandles: params.sourceHandles ?? [],
      nowIso,
    };

    const sidecar = await this.getSidecar();
    let extractRes                        ;
    let fallbackUsed = false;
    if (sidecar) {
      const rpc = await sidecar.callWithFallback                                               (
        'distill.extract',
        {
          traceId: params.traceId ?? `distill_${params.roleId}_${Date.now()}`,
          deterministicSeed: createHash('sha256')
            .update(`${params.roleId}:${params.audienceId}:${nowIso}`)
            .digest('hex'),
          algorithmId: 'baseline.three_tier_distill_v3',
          volatileParams: {},
          budgetMs: 1200,
        },
        payload,
        () => fallbackDistillExtract(payload),
      );
      extractRes = rpc.data;
      fallbackUsed = rpc.provenance.fallbackUsed;
    } else {
      extractRes = fallbackDistillExtract(payload);
      fallbackUsed = true;
    }

    // Scheduled observation never publishes a hypothesis, validates code, or
    // mutates the current model (including an existing verified one).
    if (params.previewOnly) {
      return {
        intents: extractRes,
        userModel: null, crystals: [], skills: [], fallbackUsed, auditNotes: [],
        preview: {
          models: Number(extractRes.userModelIntent?.changed === true),
          crystals: extractRes.crystalIntents.length, skills: extractRes.skillIntents.length,
        },
      };
    }
    let userModel                                    = null;
    const crystals                         = [];
    const skills                          = [];
    const effectiveVisibility                   = params.visibility ?? 'session_isolated';

    this.storage.atomic(() => {
      if (extractRes.userModelIntent) {
        userModel = this.storage.cognitive.upsertUserModel({
          roleId: params.roleId,
          audienceId: params.audienceId,
          personId: params.personId,
          visibility: effectiveVisibility,
          model: extractRes.userModelIntent.model,
          predictionErrorEma: extractRes.userModelIntent.predictionErrorEma,
          evidenceHandles: extractRes.userModelIntent.evidenceHandles,
          nowIso,
        });
      }

      for (const ci of extractRes.crystalIntents) {
        crystals.push(
          this.storage.cognitive.insertConceptCrystal({
            roleId: params.roleId,
            audienceId: params.audienceId,
            visibility: effectiveVisibility,
            ownerPersonId: params.personId,
            kind: ci.kind,
            name: ci.name,
            definition: ci.definition,
            boundaries: ci.boundaries,
            counterexamples: ci.counterexamples,
            derivationSteps: ci.derivationSteps,
            confidence: ci.confidence,
            evidenceHandles: ci.evidenceHandles,
            relationEdge: ci.relationEdge ?? null,
            nowIso,
          }),
        );
      }

      for (const si of extractRes.skillIntents) {
        skills.push(
          this.storage.cognitive.upsertExecutableSkill({
            roleId: params.roleId,
            audienceId: params.audienceId,
            visibility: effectiveVisibility,
            name: si.name,
            description: si.description,
            toolName: si.toolName,
            skillKind: si.skillKind,
            inputSchema: si.inputSchema,
            outputSchema: si.outputSchema,
            pythonCode: si.pythonCode,
            unitTestCode: si.unitTestCode,
            nowIso,
          }),
        );
      }
    });

    const finalSkills                          = [];
    if (params.autoVerifySkills) {
      for (const skRec of skills) {
        const verified = await this.verifyAndPromoteSkill(skRec.skillId, nowIso);
        finalSkills.push(verified?.skill ?? skRec);
      }
    } else {
      finalSkills.push(...skills);
    }

    return {
      userModel,
      crystals,
      skills: finalSkills,
      auditNotes: extractRes.auditNotes,
      fallbackUsed,
    };
  }

  promoteUserModel(modelId        , nowIso = new Date().toISOString())                                    {
    return this.storage.cognitive.promoteUserModel(modelId, nowIso);
  }

  promoteConceptCrystal(
    crystalId        ,
    source                                               ,
    nowIso = new Date().toISOString(),
  )                              {
    return this.storage.cognitive.promoteConceptCrystal(crystalId, source, nowIso);
  }

  /**
   * Verify a Tier 3 `hypothesis` skill via AST allowlist + isolated Python subprocess unit tests.
   * Promotes to `verified` ONLY when `passed && astClean && securityViolations.length === 0 && testsFailed === 0`.
   */
  async verifyAndPromoteSkill(
    skillId        ,
    nowIso = new Date().toISOString(),
    timeoutMs = 2500,
  )                                                                                                        {
    const existing = this.storage.cognitive.getExecutableSkillById(skillId);
    if (!existing) return null;

    const payload                            = {
      pythonCode: existing.pythonCode,
      unitTestCode: existing.unitTestCode,
      timeoutMs,
    };

    const sidecar = await this.getSidecar();
    let report                                   = null;
    if (sidecar) {
      const rpc = await sidecar.callWithFallback                                                             (
        'skill.verify',
        {
          traceId: `skill_verify_${skillId}_${Date.now()}`,
          deterministicSeed: existing.codeSha256.slice(0, 16),
          algorithmId: 'baseline.skill_sandbox_verify_v3',
          volatileParams: {},
          budgetMs: Math.max(3000, timeoutMs + 1500),
        },
        payload,
        () => null,
      );
      if (!rpc.provenance.fallbackUsed && rpc.data) {
        report = rpc.data;
      }
    }

    if (!report) {
      try {
        report = await runLocalPythonSandbox                                                      ({
          pythonBin: this.getPythonBin(),
          pythonRootDir: this.getPythonRootDir(),
          fnName: 'verify_skill_in_sandbox',
          payload,
          timeoutMs,
        });
      } catch (err) {
        report = {
          passed: false,
          astClean: false,
          securityViolations: ['sandbox_runner_unavailable'],
          testsRun: 0,
          testsFailed: 1,
          durationMs: 0,
          stdout: '',
          stderr: err instanceof Error ? err.message : String(err),
          verifiedAt: nowIso,
        };
      }
    }

    const updated = this.storage.cognitive.recordSkillSandboxResult(skillId, report, nowIso);
    if (!updated) return null;
    return { skill: updated, report };
  }

  /**
   * Dynamically execute a STRICTLY `verified` Tier 3 skill from the runtime pool via isolated Python sandbox.
   * Refuses `hypothesis`, `rejected`, or cross-scope unauthorized skills!
   */
  async executeVerifiedSkill(params   
                            
                                
                              
                                                     
                                                               
                             
                                
   )                                                                                                       {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const skill = this.storage.cognitive.findVerifiedSkillByToolName(
      params.roleId,
      params.audienceId,
      params.toolName,
      params.allowedVisibilities,
    );
    if (!skill) {
      return {
        ok: false,
        result: null,
        durationMs: 0,
        error: `SKILL_NOT_VERIFIED_OR_NOT_FOUND: no verified skill '${params.toolName}' accessible in authorized scope`,
      };
    }

    const timeoutMs = params.timeoutMs ?? 2000;
    const payload                             = {
      pythonCode: skill.pythonCode,
      entryFunction: skill.toolName,
      args: params.args,
      timeoutMs,
    };

    const sidecar = await this.getSidecar();
    let execRes                                     = null;
    if (sidecar) {
      const rpc = await sidecar.callWithFallback                                                                (
        'skill.execute',
        {
          traceId: `skill_exec_${skill.skillId}_${Date.now()}`,
          deterministicSeed: skill.codeSha256.slice(0, 16),
          algorithmId: 'baseline.skill_sandbox_exec_v3',
          volatileParams: {},
          budgetMs: Math.max(2500, timeoutMs + 1500),
        },
        payload,
        () => null,
      );
      if (!rpc.provenance.fallbackUsed && rpc.data) {
        execRes = rpc.data;
      }
    }

    if (!execRes) {
      try {
        execRes = await runLocalPythonSandbox                                                         ({
          pythonBin: this.getPythonBin(),
          pythonRootDir: this.getPythonRootDir(),
          fnName: 'execute_skill_in_sandbox',
          payload,
          timeoutMs,
        });
      } catch (err) {
        execRes = {
          ok: false,
          result: null,
          durationMs: 0,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    if (execRes.ok) {
      this.storage.cognitive.reinforceCognitiveObject('executable_skills', skill.skillId, nowIso);
    }

    return {
      ...execRes,
      skillId: skill.skillId,
      recallHandle: skill.recallHandle,
    };
  }

  listVerifiedSkills(roleId        , audienceId         )                          {
    return this.storage.cognitive.listExecutableSkills({
      roleId,
      audienceId,
      status: 'verified',
    });
  }

  listControlledHotpatches(roleId        , audienceId         )                          {
    return this.storage.cognitive.listExecutableSkills({
      roleId,
      audienceId,
      status: 'verified',
      skillKind: 'sidecar_hotpatch',
    });
  }

  applyFadeMemDecay(
    nowIso = new Date().toISOString(),
    opts                                                                    ,
  )                                                                     {
    return this.storage.cognitive.applyCognitiveFadeMemDecay(nowIso, opts);
  }
}


//# sourceURL=packages\core\src\living-cognitive-engine.ts