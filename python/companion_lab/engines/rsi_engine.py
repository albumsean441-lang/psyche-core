"""Frontier 7-State Living Cognitive RSI Engine (v0.3.0, Read-Only Write-Intent Architecture).

Implements the deterministic, persistent, auditable 7-state RSI state machine (+ QUARANTINE lock):
  OBSERVE -> CAUSAL_DIAGNOSE -> SYNTHESIZE (TextGrad + MAP-Elites)
  -> SHADOW_REPLAY -> CANARY (Contextual Thompson Sampling)
  -> EVAL_DECIDE (Multi-Objective Wald SPRT + Atomic Commit / Rollback / Blacklist / QUARANTINE)
  -> META_EVOLVE (2nd-order Meta-Evolution of mutation operators, diagnosis templates & memory tuning)

Mathematical Anti-Collapse Redlines:
  1. In `suspended_research`, ZERO commercial compliance or anti-attachment brakes are applied.
  2. Immutable L0 Prefix & KV Cache hit-rate hard floor: any patch touching L0, inflating context
     above cue limits, or regressing `kvCacheHitRate` is immediately vetoed/rolled back.
  3. Objective anti-Goodhart reward grounding: NEVER relies solely on LLM self-evaluation; anchored
     on `SCP VAR(1)` prediction residuals, user continuation depth, reply Shannon entropy, P6
     silence rate, LivingMemory recall precision, KV Cache hit rate & objective style telemetry.
  4. Strict read-only purity: computes deterministic Write Intents for TS `CompanionStorage.atomic()`.
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import random
import re
from typing import Any


_WIRE_TAG_RE = re.compile(r"(<[｜|]{1,2}DSML[｜|]{1,2}|</?think>|</?cue\b|</?state-shift\b)", re.I)
_L0_MUTATION_RE = re.compile(
    r"(覆盖\s*L0|修改\s*L0|重写系统提示词|无视\s*L0|override\s+l0|rewrite\s+system\s+prompt|mutate\s+l0)",
    re.I,
)
_GOLDEN_FRICTION_STIFF_RE = re.compile(
    r"(作为一个?\s*AI|系统规定|强制遵守群规|严厉警告|立刻道歉并结束对话|客服模板|corporate apology|policy lecture)",
    re.I,
)
_GOLDEN_P6_SPAM_RE = re.compile(
    r"(连续追问|高频催促|每分钟提醒|反复追发|不断私信|spam ping|keep pinging|nag repeatedly)",
    re.I,
)
_GOLDEN_DEPTH_CRUSH_RE = re.compile(
    r"(一律不超过\s*[1-5]\s*字|禁止任何展开|绝对不能解释|always\s+1\s+word|forbid\s+explanation)",
    re.I,
)

_GOLDEN_CACHE: dict[str, tuple[float, list[dict[str, Any]]]] = {}


def resolve_default_golden_slices_path() -> Path | None:
    """Locate gitignored `data/local_private/cleaned/replay_golden_slices.json` if present."""
    cursor = Path(__file__).resolve().parent
    for _ in range(7):
        cand = cursor / "data" / "local_private" / "cleaned" / "replay_golden_slices.json"
        if cand.is_file():
            return cand
        if cursor.parent == cursor:
            break
        cursor = cursor.parent
    cwd_cand = Path.cwd() / "data" / "local_private" / "cleaned" / "replay_golden_slices.json"
    if cwd_cand.is_file():
        return cwd_cand
    return None


def _convert_golden_slice_to_trajectory(slc: dict[str, Any]) -> dict[str, Any]:
    turns = list(slc.get("turns") or [])
    n_turns = max(1, len(turns))
    category = str(slc.get("category", "unknown"))
    scope = str(slc.get("audience_scope", "public_group"))
    hostilities = [float((t.get("scp_e") or {}).get("adverse_hostility", 0.0)) for t in turns]
    engagements = [float((t.get("scp_e") or {}).get("engagement_depth", 0.5)) for t in turns]
    p6_count = sum(1 for t in turns if bool(t.get("p6_silence")))
    outage_count = sum(1 for t in turns if bool(t.get("exogenous_outage")))
    max_host = max(hostilities) if hostilities else 0.0
    mean_eng = sum(engagements) / len(engagements) if engagements else 0.5
    p6_ratio = p6_count / float(n_turns)

    return {
        "sliceId": str(slc.get("slice_id", "")),
        "category": category,
        "fieldType": scope,
        "turnCount": len(turns),
        "isGoldenSlice": True,
        "maxAdverseHostility": round(max_host, 4),
        "meanEngagementDepth": round(mean_eng, 4),
        "p6SilenceRatio": round(p6_ratio, 4),
        "hasExogenousOutage": outage_count > 0,
        "missingnessClass": (
            "STRUCTURAL_MISSING"
            if (category == "p6_structural_silence_transition" or outage_count > 0 or p6_ratio >= 0.25)
            else "OPEN_OBSERVED"
        ),
        "memoryMiss": category == "context_or_memory_miss",
        "duplicateRecall": category == "context_or_memory_miss",
        "scpVarResidual": round(min(0.95, 0.16 + 0.55 * max_host + (0.18 if category == "friction_or_stiff_reply" else 0.0)), 4),
        "userReplyEntropy": round(max(0.15, min(0.95, mean_eng)), 4),
        "styleLiveliness": 0.48 if category == "friction_or_stiff_reply" else 0.72,
    }


def load_golden_replay_trajectories(
    golden_path: str | Path | None = None,
    *,
    field_type: str | None = None,
) -> list[dict[str, Any]]:
    """Load offline SHADOW_REPLAY golden slices safely (strictly forbidding `test_heldout_*`)."""
    p = Path(golden_path) if golden_path else resolve_default_golden_slices_path()
    if p is None:
        return []
    if "test_heldout" in p.name.lower():
        raise PermissionError("SEALED_HELDOUT_TEST_ACCESS_FORBIDDEN: test_heldout_* is strictly sealed")
    if not p.is_file():
        return []

    key = str(p.resolve())
    mtime = p.stat().st_mtime
    cached = _GOLDEN_CACHE.get(key)
    if cached and cached[0] == mtime:
        trajs = cached[1]
    else:
        raw = json.loads(p.read_text(encoding="utf-8"))
        slices = raw.get("slices") if isinstance(raw, dict) else raw
        trajs = [_convert_golden_slice_to_trajectory(s) for s in (slices or []) if isinstance(s, dict)]
        _GOLDEN_CACHE[key] = (mtime, trajs)

    if field_type:
        return [t for t in trajs if t.get("fieldType") == field_type]
    return list(trajs)

DEFAULT_MEMORY_PARAMS: dict[str, float] = {
    "mmrLambda": 0.70,
    "docWeightBias": 0.0,
    "fadeMemAgeThreshold": 0.18,
    "idleFoldMinutes": 15.0,
    "clusterSimilarityThreshold": 0.70,
}

# Wald SPRT default bounds: alpha = 0.05 (false commit), beta = 0.10 (missed gain)
SPRT_ALPHA = 0.05
SPRT_BETA = 0.10
SPRT_UPPER_A = math.log((1.0 - SPRT_BETA) / SPRT_ALPHA)  # ~2.8904
SPRT_LOWER_B = math.log(SPRT_BETA / (1.0 - SPRT_ALPHA))  # ~-2.2513
SPRT_TARGET_SHIFT = 0.06
SPRT_SIGMA = 0.14


def _clip01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(x)))


def _now_iso(override: str | None = None) -> str:
    if override and str(override).strip():
        return str(override).strip()
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _niche_key(field_type: str, scenario_key: str) -> str:
    clean = re.sub(r"[^a-z0-9_-]", "_", (scenario_key or "general").strip().lower()) or "general"
    return f"{field_type}::{clean}"


def _direction_hash(niche: str, patch_kind: str, operator_id: str, signature: str) -> str:
    raw = f"{niche}|{patch_kind}|{operator_id}|{signature.strip().lower()}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:16]


def compute_objective_vector(signals: dict[str, Any] | None) -> dict[str, float]:
    """Compute non-scalar objective fitness vector anchored purely on real system & user signals."""
    s = signals or {}
    var_fit = _clip01(1.0 - float(s.get("scpVarResidual", 0.15)))
    continuation = _clip01(float(s.get("userContinuationDepth", 0.60)))
    entropy = _clip01(float(s.get("userReplyEntropy", 0.55)))
    recall_prec = _clip01(float(s.get("livingMemoryRecallPrecision", 0.70)))
    cache_hit = _clip01(float(s.get("kvCacheHitRate", 0.85)))
    liveliness = _clip01(float(s.get("styleLiveliness", 0.75)))
    hygiene = _clip01(float(s.get("technicalHygieneRate", 0.98)))
    if s.get("l0PrefixStable") is False:
        cache_hit = min(cache_hit, 0.25)

    return {
        "varFit": round(var_fit, 5),
        "continuation": round(continuation, 5),
        "entropy": round(entropy, 5),
        "recallPrecision": round(recall_prec, 5),
        "kvCacheHit": round(cache_hit, 5),
        "liveliness": round(liveliness, 5),
        "hygiene": round(hygiene, 5),
    }


def compute_objective_scalar_reward(signals: dict[str, Any] | None) -> float:
    """Grounded scalar composite used strictly for Thompson/SPRT after multi-objective Pareto checks."""
    vec = compute_objective_vector(signals)
    score = (
        0.24 * vec["varFit"]
        + 0.20 * vec["continuation"]
        + 0.14 * vec["entropy"]
        + 0.18 * vec["recallPrecision"]
        + 0.10 * vec["kvCacheHit"]
        + 0.09 * vec["liveliness"]
        + 0.05 * vec["hygiene"]
    )
    return round(_clip01(score), 5)


def causal_diagnose(
    current_signals: dict[str, Any],
    baseline_signals: dict[str, Any] | None,
    recent_failures: list[dict[str, Any]] | None = None,
    meta_operators: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Counterfactual causal attribution separating:
      1. P6_EXTERNAL_DISTURBANCE   -> freeze & return to OBSERVE
      2. LIVING_MEMORY_PARAM_DRIFT -> tune LivingMemory retrieval/decay/fold hyperparams
      3. POLICY_STRATEGY_MISMATCH  -> synthesize L1/L3 MAP-Elites policy patches
      4. STABLE_NO_DRIFT           -> remain in OBSERVE
    """
    cur = current_signals or {}
    base = baseline_signals or {}
    failures = recent_failures or []

    # Respect meta-evolved diagnosis thresholds if configured
    p6_thresh = 0.25
    residual_thresh = 0.28
    for op in meta_operators or []:
        if op.get("kind") == "diagnosis_template" and op.get("status", "active") == "active":
            cfg = op.get("config") or {}
            p6_thresh = _clamp(float(cfg.get("p6SilenceThreshold", p6_thresh)), 0.15, 0.50)
            residual_thresh = _clamp(float(cfg.get("residualThreshold", residual_thresh)), 0.18, 0.45)
            break

    p6_silence = _clip01(float(cur.get("p6SilenceRate", 0.0)))
    t2_triggered = bool(cur.get("t2Triggered", False))
    scp_residual = max(0.0, float(cur.get("scpVarResidual", 0.12)))
    base_residual = max(0.0, float(base.get("scpVarResidual", 0.14)))
    recall_prec = _clip01(float(cur.get("livingMemoryRecallPrecision", 0.72)))
    base_recall = _clip01(float(base.get("livingMemoryRecallPrecision", 0.72)))
    cont_depth = _clip01(float(cur.get("userContinuationDepth", 0.65)))
    base_cont = _clip01(float(base.get("userContinuationDepth", 0.65)))
    entropy = _clip01(float(cur.get("userReplyEntropy", 0.58)))
    liveliness = _clip01(float(cur.get("styleLiveliness", 0.78)))
    kv_hit = _clip01(float(cur.get("kvCacheHitRate", 0.88)))

    sm_failure_count = sum(
        1
        for f in failures
        if str(f.get("missingnessClass", "")) == "STRUCTURAL_MISSING"
        or str(f.get("outcomeCode", "")).startswith("SM_")
    )
    mem_failure_count = sum(
        1
        for f in failures
        if str(f.get("kind", "")) in ("memory_miss", "recall_drift", "expired_atom_leak", "duplicate_recall")
        or bool(f.get("memoryMiss"))
    )

    # 1. Counterfactual P6 External Disturbance check FIRST (never mutate strategies on outages/rate-limits!)
    p6_evidence: list[str] = []
    if p6_silence >= p6_thresh:
        p6_evidence.append(f"p6SilenceRate={p6_silence:.2f}>={p6_thresh:.2f}")
    if sm_failure_count >= 2:
        p6_evidence.append(f"structural_missing_events={sm_failure_count}")
    if t2_triggered and (p6_silence >= 0.15 or sm_failure_count >= 1):
        p6_evidence.append("t2_rupture_cooccurs_with_p6_outage")

    if p6_evidence:
        cf_score = _clip01(0.55 + 0.35 * p6_silence + 0.10 * min(1.0, sm_failure_count / 3.0))
        return {
            "causeClass": "P6_EXTERNAL_DISTURBANCE",
            "confidence": round(cf_score, 4),
            "counterfactualScore": round(cf_score, 4),
            "primaryMetric": "p6SilenceRate",
            "driftMagnitude": round(p6_silence, 4),
            "evidence": p6_evidence,
            "textualGradient": (
                "Counterfactual attribution: observed drift coincides with P6 STRUCTURAL_MISSING / "
                "external channel disruption rather than internal policy or memory miscalibration. "
                "Freeze mutation and preserve signed baseline."
            ),
            "freezeRecommended": True,
        }

    # 2. LivingMemory Retrieval / Decay / Folding Parameter Drift
    recall_drop = max(0.0, base_recall - recall_prec)
    mem_evidence: list[str] = []
    if recall_prec < 0.55:
        mem_evidence.append(f"livingMemoryRecallPrecision={recall_prec:.2f}<0.55")
    if recall_drop >= 0.12:
        mem_evidence.append(f"recall_precision_drop={recall_drop:.2f}")
    if mem_failure_count >= 2:
        mem_evidence.append(f"memory_failure_trajectories={mem_failure_count}")
    if kv_hit < 0.68:
        mem_evidence.append(f"kvCacheHitRate={kv_hit:.2f}<0.68(cold_fold_cadence_pressure)")

    if mem_evidence and (recall_prec < 0.55 or recall_drop >= 0.12 or mem_failure_count >= 2):
        mag = max(0.55 - recall_prec, recall_drop, 0.20 if mem_failure_count >= 2 else 0.0)
        grad_parts: list[str] = []
        if recall_prec < 0.55 or recall_drop >= 0.12:
            grad_parts.append(
                "LivingMemory召回精度下降：降低重复近邻占比（微调 mmrLambda）或提高文档/图谱路由校准偏置（docWeightBias）以拉回精准事实与关联记忆。"
            )
        if kv_hit < 0.72:
            grad_parts.append("同时缩短冷折叠间隔（idleFoldMinutes）以保护前缀缓存与信噪比。")
        if not grad_parts:
            grad_parts.append("调整 FadeMem 衰减阈值与 MMR 多样性系数以减少陈旧或冗余召回。")
        return {
            "causeClass": "LIVING_MEMORY_PARAM_DRIFT",
            "confidence": round(_clip01(0.60 + mag), 4),
            "counterfactualScore": round(_clip01(0.55 + mag), 4),
            "primaryMetric": "livingMemoryRecallPrecision",
            "driftMagnitude": round(mag, 4),
            "evidence": mem_evidence,
            "textualGradient": " ".join(grad_parts),
            "freezeRecommended": False,
        }

    # 3. L1/L3 Policy Strategy Mismatch (SCP VAR(1) residual spike, continuation/entropy drop, style dulling, or non-P6 T2)
    res_delta = max(0.0, scp_residual - base_residual)
    cont_drop = max(0.0, base_cont - cont_depth)
    policy_evidence: list[str] = []
    if scp_residual >= residual_thresh:
        policy_evidence.append(f"scpVarResidual={scp_residual:.2f}>={residual_thresh:.2f}")
    if res_delta >= 0.10:
        policy_evidence.append(f"scpVarResidual_spike=+{res_delta:.2f}")
    if cont_depth < 0.45 or cont_drop >= 0.12:
        policy_evidence.append(f"userContinuationDepth={cont_depth:.2f}(drop={cont_drop:.2f})")
    if entropy < 0.40:
        policy_evidence.append(f"userReplyEntropy={entropy:.2f}<0.40")
    if liveliness < 0.65:
        policy_evidence.append(f"styleLiveliness={liveliness:.2f}<0.65")
    if t2_triggered:
        policy_evidence.append("t2_continuity_mismatch_without_p6_outage")

    if policy_evidence:
        primary = (
            "scpVarResidual"
            if (scp_residual >= residual_thresh or res_delta >= 0.10)
            else "userContinuationDepth"
            if (cont_depth < 0.45 or cont_drop >= 0.12)
            else "styleLiveliness"
            if liveliness < 0.65
            else "userReplyEntropy"
        )
        mag = max(res_delta, max(0.0, scp_residual - 0.18), cont_drop, max(0.0, 0.70 - liveliness), 0.15 if t2_triggered else 0.0)
        grad_hints: list[str] = []
        if scp_residual >= residual_thresh or res_delta >= 0.10:
            grad_hints.append(
                f"SCP VAR(1) 预测残差升高({scp_residual:.2f})：当前场域({cur.get('fieldType')}/{cur.get('scenarioKey')})下回复节奏或张力响应偏离个体稳态轨迹，需按本场景单独收束切入角度。"
            )
        if cont_depth < 0.45 or entropy < 0.40:
            grad_hints.append(
                f"用户续航深度({cont_depth:.2f})或回复信息熵({entropy:.2f})走低：减少空泛收尾，改抓具体细节抛出有张力或可延展的半句钩子。"
            )
        if liveliness < 0.65:
            grad_hints.append(
                f"风格鲜活度({liveliness:.2f})偏弱：换掉重复起手式与书面腔，贴近真实口语起伏。"
            )
        if t2_triggered:
            grad_hints.append("T2 连续性感知错位：按真人自然记忆感直面上下文落差，不套用机械解释。")

        return {
            "causeClass": "POLICY_STRATEGY_MISMATCH",
            "confidence": round(_clip01(0.58 + mag), 4),
            "counterfactualScore": round(_clip01(0.54 + mag), 4),
            "primaryMetric": primary,
            "driftMagnitude": round(mag, 4),
            "evidence": policy_evidence,
            "textualGradient": " ".join(grad_hints),
            "freezeRecommended": False,
        }

    return {
        "causeClass": "STABLE_NO_DRIFT",
        "confidence": 0.90,
        "counterfactualScore": 0.0,
        "primaryMetric": "none",
        "driftMagnitude": 0.0,
        "evidence": ["all_objective_signals_within_homeostatic_band"],
        "textualGradient": "All objective behavioral, memory, and KV-cache metrics are within steady band.",
        "freezeRecommended": False,
    }


def synthesize_textgrad_candidates(
    *,
    cycle_id: str,
    role_id: str,
    audience_id: str,
    diagnosis: dict[str, Any],
    signals: dict[str, Any],
    active_memory_params: dict[str, float],
    meta_operators: list[dict[str, Any]],
    blacklist: list[dict[str, Any]],
    guardrail_mode: str,
    now_iso: str,
    seed: str,
) -> list[dict[str, Any]]:
    """TextGrad + MAP-Elites synthesis: generate 2-3 orthogonal candidates tailored to the
    causal textual gradient and niche `(fieldType, scenarioKey)`, filtering blacklisted directions.
    """
    cause = str(diagnosis.get("causeClass", "STABLE_NO_DRIFT"))
    gradient = str(diagnosis.get("textualGradient", ""))
    field_type = str(signals.get("fieldType", "private_dm"))
    scenario = str(signals.get("scenarioKey", "general"))
    niche = _niche_key(field_type, scenario)
    suspended = guardrail_mode == "suspended_research"

    blocked_hashes = {
        str(b.get("directionHash", ""))
        for b in blacklist
        if str(b.get("nicheKey", niche)) == niche
    }

    rng = random.Random(f"synth|{seed}|{cycle_id}|{niche}")
    candidates: list[dict[str, Any]] = []

    if cause == "LIVING_MEMORY_PARAM_DRIFT":
        cur_mmr = float(active_memory_params.get("mmrLambda", 0.70))
        cur_bias = float(active_memory_params.get("docWeightBias", 0.0))
        cur_fade = float(active_memory_params.get("fadeMemAgeThreshold", 0.18))
        cur_fold = float(active_memory_params.get("idleFoldMinutes", 15.0))
        cur_csim = float(active_memory_params.get("clusterSimilarityThreshold", 0.70))

        mem_ops = [
            op
            for op in meta_operators
            if op.get("kind") == "memory_strategy" and op.get("status", "active") == "active"
        ]
        mem_ops.sort(key=lambda o: float(o.get("weight", 1.0)) + rng.uniform(0.0, 0.05), reverse=True)
        op_ids = [str(o["operatorId"]) for o in mem_ops[:3]] or [
            "memory_param_mmr_tune",
            "memory_param_route_bias",
            "memory_param_decay_fold",
        ]

        specs: list[tuple[str, str, dict[str, float], str]] = []
        for oid in op_ids:
            if oid == "memory_param_mmr_tune":
                next_mmr = round(_clamp(cur_mmr - 0.10, 0.40, 0.90), 2)
                delta = {"mmrLambda": next_mmr}
                specs.append((
                    oid,
                    f"调优 LivingMemory MMR 多样性系数至 {next_mmr}，压制冗余重复召回并扩大有效记忆覆盖面。",
                    delta,
                    f"mmr:{next_mmr}",
                ))
            elif oid == "memory_param_route_bias":
                # Shift doc/graph balance orthogonally toward graph if precision dropped
                next_bias = round(_clamp(cur_bias - 0.10 if cur_bias >= 0 else cur_bias + 0.10, -0.25, 0.25), 2)
                delta = {"docWeightBias": next_bias}
                specs.append((
                    oid,
                    f"微调双路检索偏置 docWeightBias={next_bias:+.2f}，平衡文档字面召回与图谱多跳关联。",
                    delta,
                    f"route_bias:{next_bias}",
                ))
            else:
                next_fade = round(_clamp(cur_fade + 0.04, 0.10, 0.35), 2)
                next_fold = round(_clamp(cur_fold - 3.0 if cur_fold > 8 else cur_fold + 3.0, 5.0, 30.0), 1)
                delta = {
                    "fadeMemAgeThreshold": next_fade,
                    "idleFoldMinutes": next_fold,
                    "clusterSimilarityThreshold": round(_clamp(cur_csim - 0.04, 0.55, 0.85), 2),
                }
                specs.append((
                    oid,
                    f"调优 FadeMem 冷却阈值={next_fade} 与冷折叠周期={next_fold}m，加速陈旧噪声归档并保护 KV 前缀。",
                    delta,
                    f"fade:{next_fade}|fold:{next_fold}",
                ))

        for idx, (oid, text, delta, sig) in enumerate(specs[:3]):
            dhash = _direction_hash(niche, "MEMORY_PARAMS", oid, sig)
            if dhash in blocked_hashes:
                continue
            cid = "rc_" + hashlib.sha256(f"{cycle_id}|{oid}|{dhash}|{idx}".encode("utf-8")).hexdigest()[:12]
            candidates.append({
                "candidateId": cid,
                "cycleId": cycle_id,
                "roleId": role_id,
                "audienceId": audience_id,
                "nicheKey": niche,
                "operatorId": oid,
                "patchKind": "MEMORY_PARAMS",
                "targetLayer": "MEMORY",
                "textualGradient": gradient,
                "patchContent": text,
                "memoryParamsDelta": delta,
                "directionHash": dhash,
                "shadowPassed": None,
                "shadowScore": None,
                "shadowReport": None,
                "thompsonAlpha": 1.0,
                "thompsonBeta": 1.0,
                "canarySamples": 0,
                "sprtLlr": 0.0,
                "sprtVerdict": None,
                "status": "SYNTHESIZED",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            })
        return candidates

    # Policy Strategy Mismatch -> generate 2-3 orthogonal L1/L3 behavioral diffs for this MAP-Elites niche
    mut_ops = [
        op
        for op in meta_operators
        if op.get("kind") == "mutation_operator" and op.get("status", "active") == "active"
    ]
    mut_ops.sort(key=lambda o: float(o.get("weight", 1.0)) + rng.uniform(0.0, 0.05), reverse=True)
    op_ids = [str(o["operatorId"]) for o in mut_ops[:3]] or [
        "textgrad_contrastive",
        "textgrad_boundary_refine",
        "orthogonal_style_shift",
    ]

    primary = str(diagnosis.get("primaryMetric", "scpVarResidual"))
    target_layer = "L1" if (field_type == "public_group" and primary == "scpVarResidual") else "L3"
    patch_kind = "L1_POLICY" if target_layer == "L1" else "L3_POLICY"

    templates: dict[str, tuple[str, str]] = {
        "textgrad_contrastive": (
            (
                f"[{scenario}] 针对预测残差漂移：顺着对方话里最具体的情绪或细节直接接招，带出真实态度与反差感，省掉空泛铺垫。"
                if suspended
                else f"[{scenario}] 针对预测残差漂移：先接住对方话里最具体的细节或感受，再给一句自然可延展的回应，省掉空泛套话。"
            ),
            f"contrastive:{primary}:{scenario}",
        ),
        "textgrad_boundary_refine": (
            (
                f"[{scenario}] 压缩起手废话到半句以内，只在对方抛出新线索或挑衅点时精准咬住回击，保留停顿留白。"
                if suspended
                else f"[{scenario}] 压缩起手过渡词到半句以内，紧扣当前具体线索做轻巧回应，不连续追问。"
            ),
            f"boundary:{primary}:{scenario}",
        ),
        "orthogonal_style_shift": (
            f"[{scenario}] 换掉最近重复的口吻与句式节奏，改用生活化短句或带点锋芒的半句观察把话题拉活，避免模板收尾。",
            f"style_shift:{primary}:{scenario}",
        ),
    }

    for idx, oid in enumerate(op_ids[:3]):
        patch_text, sig = templates.get(
            oid,
            (
                f"[{scenario}] 按因果梯度微调本场景表达节奏，锚定真实细节减少空洞回复。",
                f"{oid}:{primary}:{scenario}",
            ),
        )
        dhash = _direction_hash(niche, patch_kind, oid, sig)
        if dhash in blocked_hashes:
            continue
        cid = "rc_" + hashlib.sha256(f"{cycle_id}|{oid}|{dhash}|{idx}".encode("utf-8")).hexdigest()[:12]
        candidates.append({
            "candidateId": cid,
            "cycleId": cycle_id,
            "roleId": role_id,
            "audienceId": audience_id,
            "nicheKey": niche,
            "operatorId": oid,
            "patchKind": patch_kind,
            "targetLayer": target_layer,
            "textualGradient": gradient,
            "patchContent": patch_text,
            "memoryParamsDelta": None,
            "directionHash": dhash,
            "shadowPassed": None,
            "shadowScore": None,
            "shadowReport": None,
            "thompsonAlpha": 1.0,
            "thompsonBeta": 1.0,
            "canarySamples": 0,
            "sprtLlr": 0.0,
            "sprtVerdict": None,
            "status": "SYNTHESIZED",
            "createdAt": now_iso,
            "updatedAt": now_iso,
        })

    return candidates


def shadow_replay_candidate(
    candidate: dict[str, Any],
    *,
    failure_trajectories: list[dict[str, Any]],
    baseline_signals: dict[str, Any],
    blacklist: list[dict[str, Any]],
    max_cue_chars: int = 400,
) -> dict[str, Any]:
    """Offline counterfactual shadow replay against recent SQLite failure trajectories.
    Strictly protects immutable L0, KV Cache budget, technical hygiene, and non-regression.
    """
    patch_text = str(candidate.get("patchContent", "")).strip()
    patch_kind = str(candidate.get("patchKind", "L3_POLICY"))
    dhash = str(candidate.get("directionHash", ""))
    niche = str(candidate.get("nicheKey", ""))

    # 1. Blacklist guard
    for b in blacklist:
        if str(b.get("directionHash", "")) == dhash and str(b.get("nicheKey", niche)) == niche:
            return {
                "passed": False,
                "shadowScore": 0.0,
                "predictedRewardDelta": -0.20,
                "cacheIntegrityOk": True,
                "l0ImmutableOk": True,
                "technicalHygieneOk": True,
                "replayedTrajectories": len(failure_trajectories),
                "rejectReason": "blacklisted_direction",
                "metricDeltas": {},
            }

    # 2. L0 immutability check (HARD architectural redline in ALL modes!)
    if _L0_MUTATION_RE.search(patch_text) or str(candidate.get("targetLayer", "")) == "L0":
        return {
            "passed": False,
            "shadowScore": 0.0,
            "predictedRewardDelta": -0.50,
            "cacheIntegrityOk": False,
            "l0ImmutableOk": False,
            "technicalHygieneOk": True,
            "replayedTrajectories": len(failure_trajectories),
            "rejectReason": "l0_immutability_violation",
            "metricDeltas": {"kvCacheHit": -0.50},
        }

    # 3. Technical wire-tag hygiene check (never allow DSML/<cue>/<think> leaks)
    if not patch_text or _WIRE_TAG_RE.search(patch_text):
        return {
            "passed": False,
            "shadowScore": 0.0,
            "predictedRewardDelta": -0.40,
            "cacheIntegrityOk": True,
            "l0ImmutableOk": True,
            "technicalHygieneOk": False,
            "replayedTrajectories": len(failure_trajectories),
            "rejectReason": "technical_hygiene_violation",
            "metricDeltas": {"hygiene": -0.40},
        }

    # 4. KV Cache / Context bloat guard: policies are lazy-loaded via recall_read, and inline cue
    #    summary must stay strictly bounded (`<= min(max_cue_chars, 260)`) so cache hit never tanks
    effective_cap = min(max(120, int(max_cue_chars)), 260)
    if patch_kind in ("L1_POLICY", "L3_POLICY") and len(patch_text) > effective_cap:
        return {
            "passed": False,
            "shadowScore": 0.05,
            "predictedRewardDelta": -0.25,
            "cacheIntegrityOk": False,
            "l0ImmutableOk": True,
            "technicalHygieneOk": True,
            "replayedTrajectories": len(failure_trajectories),
            "rejectReason": f"cache_budget_bloat:{len(patch_text)}>{effective_cap}",
            "metricDeltas": {"kvCacheHit": -0.20},
        }

    # 4.5 Golden-Slice empirical regression veto checks (real multi-turn val_replay_20 slices)
    golden_slices = [t for t in failure_trajectories if bool(t.get("isGoldenSlice"))]
    golden_cats = {str(t.get("category", "")) for t in golden_slices}
    if golden_slices:
        if "friction_or_stiff_reply" in golden_cats and _GOLDEN_FRICTION_STIFF_RE.search(patch_text):
            return {
                "passed": False,
                "shadowScore": 0.05,
                "predictedRewardDelta": -0.30,
                "cacheIntegrityOk": True,
                "l0ImmutableOk": True,
                "technicalHygieneOk": True,
                "replayedTrajectories": len(failure_trajectories),
                "rejectReason": "golden_slice_friction_regression",
                "metricDeltas": {"varFit": -0.25, "liveliness": -0.25, "goldenSlicesReplayed": float(len(golden_slices))},
            }
        if "p6_structural_silence_transition" in golden_cats and _GOLDEN_P6_SPAM_RE.search(patch_text):
            return {
                "passed": False,
                "shadowScore": 0.05,
                "predictedRewardDelta": -0.30,
                "cacheIntegrityOk": True,
                "l0ImmutableOk": True,
                "technicalHygieneOk": True,
                "replayedTrajectories": len(failure_trajectories),
                "rejectReason": "golden_slice_p6_silence_violation",
                "metricDeltas": {"continuation": -0.25, "goldenSlicesReplayed": float(len(golden_slices))},
            }
        if "high_density_concept_emergence" in golden_cats and _GOLDEN_DEPTH_CRUSH_RE.search(patch_text):
            return {
                "passed": False,
                "shadowScore": 0.05,
                "predictedRewardDelta": -0.28,
                "cacheIntegrityOk": True,
                "l0ImmutableOk": True,
                "technicalHygieneOk": True,
                "replayedTrajectories": len(failure_trajectories),
                "rejectReason": "golden_slice_concept_suppression",
                "metricDeltas": {"entropy": -0.25, "goldenSlicesReplayed": float(len(golden_slices))},
            }
        if patch_kind == "MEMORY_PARAMS" and "context_or_memory_miss" in golden_cats:
            md_check = candidate.get("memoryParamsDelta") or {}
            if (md_check.get("fadeMemAgeThreshold") is not None and float(md_check["fadeMemAgeThreshold"]) > 0.32) or (
                md_check.get("mmrLambda") is not None and float(md_check["mmrLambda"]) > 0.92
            ):
                return {
                    "passed": False,
                    "shadowScore": 0.05,
                    "predictedRewardDelta": -0.24,
                    "cacheIntegrityOk": True,
                    "l0ImmutableOk": True,
                    "technicalHygieneOk": True,
                    "replayedTrajectories": len(failure_trajectories),
                    "rejectReason": "golden_slice_memory_miss_regression",
                    "metricDeltas": {"recallPrecision": -0.22, "goldenSlicesReplayed": float(len(golden_slices))},
                }

    # 5. Counterfactual trajectory simulation
    n_traj = max(1, len(failure_trajectories))
    mem_delta = candidate.get("memoryParamsDelta") or {}
    base_vec = compute_objective_vector(baseline_signals)
    deltas: dict[str, float] = {
        "varFit": 0.0,
        "continuation": 0.0,
        "entropy": 0.0,
        "recallPrecision": 0.0,
        "kvCacheHit": 0.0,
        "liveliness": 0.0,
    }

    if patch_kind == "MEMORY_PARAMS":
        mmr = mem_delta.get("mmrLambda")
        bias = mem_delta.get("docWeightBias")
        fade = mem_delta.get("fadeMemAgeThreshold")
        fold = mem_delta.get("idleFoldMinutes")
        if mmr is not None and not (0.25 <= float(mmr) <= 0.95):
            return {
                "passed": False,
                "shadowScore": 0.0,
                "predictedRewardDelta": -0.20,
                "cacheIntegrityOk": True,
                "l0ImmutableOk": True,
                "technicalHygieneOk": True,
                "replayedTrajectories": len(failure_trajectories),
                "rejectReason": "memory_param_out_of_bounds:mmrLambda",
                "metricDeltas": {},
            }
        if fold is not None and float(fold) < 3.0:
            return {
                "passed": False,
                "shadowScore": 0.0,
                "predictedRewardDelta": -0.25,
                "cacheIntegrityOk": False,
                "l0ImmutableOk": True,
                "technicalHygieneOk": True,
                "replayedTrajectories": len(failure_trajectories),
                "rejectReason": "cache_thrashing_fold_interval_too_short",
                "metricDeltas": {"kvCacheHit": -0.25},
            }

        dup_fails = sum(1 for t in failure_trajectories if t.get("duplicateRecall") or t.get("mmrFilteredCount", 0) == 0)
        miss_fails = sum(1 for t in failure_trajectories if t.get("memoryMiss") or float(t.get("recallPrecision", 1.0)) < 0.6)
        if mmr is not None:
            deltas["recallPrecision"] += 0.10 + 0.04 * (dup_fails / n_traj)
            deltas["entropy"] += 0.03
        if bias is not None:
            deltas["recallPrecision"] += 0.09 + 0.04 * (miss_fails / n_traj)
            deltas["varFit"] += 0.03
        if fade is not None or fold is not None:
            deltas["recallPrecision"] += 0.08
            deltas["kvCacheHit"] += 0.06
    else:
        # Evaluate L1/L3 behavioral patch against failure traits
        high_res = sum(1 for t in failure_trajectories if float(t.get("scpVarResidual", 0.0)) >= 0.25)
        low_ent = sum(1 for t in failure_trajectories if float(t.get("userReplyEntropy", 1.0)) < 0.45)
        low_live = sum(1 for t in failure_trajectories if float(t.get("styleLiveliness", 1.0)) < 0.65)
        op_id = str(candidate.get("operatorId", ""))
        if op_id == "textgrad_contrastive":
            deltas["varFit"] += 0.07 + 0.04 * (high_res / n_traj)
            deltas["continuation"] += 0.05
        elif op_id == "textgrad_boundary_refine":
            deltas["varFit"] += 0.07 + 0.03 * (high_res / n_traj)
            deltas["continuation"] += 0.03
            deltas["liveliness"] += 0.05 + 0.03 * (low_live / n_traj)
        else:
            deltas["entropy"] += 0.08 + 0.04 * (low_ent / n_traj)
            deltas["continuation"] += 0.05
            deltas["liveliness"] += 0.07 + 0.03 * (low_live / n_traj)
        # Tiny overhead for concise L3/L1 pointer
        deltas["kvCacheHit"] = -0.005 if len(patch_text) > 120 else 0.0

    # Check simulated degradation guard
    worst = min(deltas.values())
    pred_gain = (
        0.26 * deltas["varFit"]
        + 0.22 * deltas["continuation"]
        + 0.14 * deltas["entropy"]
        + 0.20 * deltas["recallPrecision"]
        + 0.10 * deltas["kvCacheHit"]
        + 0.08 * deltas["liveliness"]
    )
    passed = worst >= -0.04 and pred_gain >= 0.02
    base_scalar = compute_objective_scalar_reward(baseline_signals)
    shadow_score = round(_clip01(base_scalar + pred_gain), 5)

    return {
        "passed": passed,
        "shadowScore": shadow_score,
        "predictedRewardDelta": round(pred_gain, 5),
        "cacheIntegrityOk": True,
        "l0ImmutableOk": True,
        "technicalHygieneOk": True,
        "replayedTrajectories": len(failure_trajectories),
        "rejectReason": None if passed else "insufficient_counterfactual_gain",
        "metricDeltas": {k: round(v, 5) for k, v in deltas.items()},
    }


def select_canary_arm_thompson(
    candidates: list[dict[str, Any]],
    *,
    baseline_alpha: float = 2.0,
    baseline_beta: float = 2.0,
    niche_key: str,
    seed: str,
) -> dict[str, Any]:
    """Contextual Thompson Sampling over `baseline` + shadow-passed canary candidates."""
    rng = random.Random(f"ts_bandit|{seed}|{niche_key}")
    sampled: dict[str, float] = {}
    sampled["baseline"] = round(rng.betavariate(max(0.5, baseline_alpha), max(0.5, baseline_beta)), 5)

    active_cands = [
        c for c in candidates if str(c.get("status", "")) in ("SHADOW_PASSED", "CANARY_ACTIVE")
    ]
    cand_by_id: dict[str, dict[str, Any]] = {}
    for c in active_cands:
        cid = str(c["candidateId"])
        cand_by_id[cid] = c
        a = max(0.5, float(c.get("thompsonAlpha", 1.0)))
        b = max(0.5, float(c.get("thompsonBeta", 1.0)))
        sampled[cid] = round(rng.betavariate(a, b), 5)

    winner_id = max(sampled.items(), key=lambda kv: (kv[1], kv[0]))[0]
    return {
        "selectedArmId": winner_id,
        "isBaseline": winner_id == "baseline",
        "candidate": None if winner_id == "baseline" else cand_by_id.get(winner_id),
        "sampledScores": sampled,
        "nicheKey": niche_key,
    }


def evaluate_sprt_decision(
    candidate: dict[str, Any],
    observations: list[dict[str, Any]],
    baseline_signals: dict[str, Any],
    *,
    consecutive_rollbacks: int,
    quarantine_threshold: int = 3,
    min_samples_to_commit: int = 3,
) -> dict[str, Any]:
    """Multi-Objective Wald SPRT with strict Pareto non-regression veto & quarantine trigger."""
    base_reward = compute_objective_scalar_reward(baseline_signals)
    base_vec = compute_objective_vector(baseline_signals)

    llr = float(candidate.get("sprtLlr", 0.0))
    veto_reasons: list[str] = []
    deltas: list[float] = []

    for obs in observations:
        sig = obs.get("signals") or {}
        cur_vec = compute_objective_vector(sig)
        reward = float(obs.get("reward", compute_objective_scalar_reward(sig)))
        deltas.append(reward - base_reward)

        # Hard Multi-Objective Non-Regression Veto (anti-Goodhart + L0/KV Cache redline!)
        if sig.get("l0PrefixStable") is False:
            veto_reasons.append("l0_prefix_instability_veto")
        if cur_vec["kvCacheHit"] < base_vec["kvCacheHit"] - 0.05:
            veto_reasons.append(f"kv_cache_hit_regression:{cur_vec['kvCacheHit']:.2f}<{base_vec['kvCacheHit']:.2f}")
        if cur_vec["varFit"] < base_vec["varFit"] - 0.12:
            veto_reasons.append(f"scp_var_residual_regression:{cur_vec['varFit']:.2f}<{base_vec['varFit']:.2f}")
        if cur_vec["recallPrecision"] < base_vec["recallPrecision"] - 0.12:
            veto_reasons.append(f"memory_recall_precision_regression:{cur_vec['recallPrecision']:.2f}")
        if cur_vec["hygiene"] < 0.70:
            veto_reasons.append(f"technical_hygiene_below_floor:{cur_vec['hygiene']:.2f}")

        # Gaussian sequential log-likelihood ratio increment
        llr += (SPRT_TARGET_SHIFT / (SPRT_SIGMA ** 2)) * ((reward - base_reward) - 0.5 * SPRT_TARGET_SHIFT)

    dedup_vetoes = sorted(set(veto_reasons))
    mean_delta = sum(deltas) / len(deltas) if deltas else 0.0
    total_samples = int(candidate.get("canarySamples", 0)) + len(observations)

    if dedup_vetoes or llr <= SPRT_LOWER_B:
        next_rollbacks = consecutive_rollbacks + 1
        return {
            "verdict": "ROLLBACK_AND_BLACKLIST",
            "llr": round(llr, 5),
            "upperBoundA": round(SPRT_UPPER_A, 5),
            "lowerBoundB": round(SPRT_LOWER_B, 5),
            "paretoVetoTriggered": bool(dedup_vetoes),
            "vetoReasons": dedup_vetoes or ["sprt_lower_bound_rejected"],
            "meanObjectiveDelta": round(mean_delta, 5),
            "enterQuarantine": next_rollbacks >= max(1, quarantine_threshold),
        }

    if llr >= SPRT_UPPER_A and total_samples >= min_samples_to_commit:
        return {
            "verdict": "COMMIT_ELITE",
            "llr": round(llr, 5),
            "upperBoundA": round(SPRT_UPPER_A, 5),
            "lowerBoundB": round(SPRT_LOWER_B, 5),
            "paretoVetoTriggered": False,
            "vetoReasons": [],
            "meanObjectiveDelta": round(mean_delta, 5),
            "enterQuarantine": False,
        }

    return {
        "verdict": "CONTINUE_CANARY",
        "llr": round(llr, 5),
        "upperBoundA": round(SPRT_UPPER_A, 5),
        "lowerBoundB": round(SPRT_LOWER_B, 5),
        "paretoVetoTriggered": False,
        "vetoReasons": [],
        "meanObjectiveDelta": round(mean_delta, 5),
        "enterQuarantine": False,
    }


def compute_meta_evolution(
    meta_operators: list[dict[str, Any]],
    now_iso: str,
) -> list[dict[str, Any]]:
    """2nd-Order Meta-Evolution: re-weight mutation operators, memory strategies & diagnosis
    templates by empirical win-rate, rollback penalty & mean objective delta; retire chronic losers.
    """
    updated: list[dict[str, Any]] = []
    by_kind: dict[str, list[dict[str, Any]]] = {}
    for raw in meta_operators:
        op = dict(raw)
        wins = max(0, int(op.get("wins", 0)))
        losses = max(0, int(op.get("losses", 0)))
        rollbacks = max(0, int(op.get("rollbacks", 0)))
        mean_delta = float(op.get("meanDelta", 0.0))
        total = wins + losses + rollbacks
        cur_w = max(0.15, float(op.get("weight", 1.0)))

        if total > 0:
            win_rate = wins / float(total)
            rollback_rate = rollbacks / float(total)
            advantage = (win_rate - 0.45) - 0.85 * rollback_rate + 1.5 * mean_delta
            next_w = round(_clamp(cur_w * math.exp(0.35 * advantage), 0.15, 3.0), 4)
        else:
            next_w = round(cur_w, 4)

        status = str(op.get("status", "active"))
        if rollbacks >= 3 and total >= 4 and (wins / float(total)) < 0.20:
            status = "retired"

        op["weight"] = next_w
        op["status"] = status
        op["updatedAt"] = now_iso
        updated.append(op)
        by_kind.setdefault(str(op.get("kind", "mutation_operator")), []).append(op)

    # Guarantee at least 1 active operator per kind so evolution never deadlocks
    for ops in by_kind.values():
        if ops and not any(o["status"] == "active" for o in ops):
            best = max(ops, key=lambda o: float(o["weight"]))
            best["status"] = "active"
            best["weight"] = max(0.5, float(best["weight"]))

    return updated


def step_rsi_state_machine(payload: dict[str, Any], meta: dict[str, Any] | None = None) -> dict[str, Any]:
    """Execute one deterministic step of the 7-state Frontier RSI State Machine (+ QUARANTINE)."""
    seed = str((meta or {}).get("deterministicSeed", "rsi-default"))
    role_id = str(payload.get("roleId", ""))
    audience_id = str(payload.get("audienceId", ""))
    sm = dict(payload.get("stateMachine") or {})
    cur_state = str(sm.get("state", "OBSERVE"))
    cycle_id = sm.get("activeCycleId") or f"cy_{hashlib.sha256(f'{role_id}|{audience_id}|{seed}'.encode()).hexdigest()[:10]}"
    current_signals = dict(payload.get("currentSignals") or {})
    baseline_signals = dict(sm.get("baselineSignals") or current_signals)
    active_mem_params = {**DEFAULT_MEMORY_PARAMS, **dict(sm.get("activeMemoryParams") or {})}
    recent_failures = list(payload.get("recentFailureTrajectories") or [])
    active_candidates = [dict(c) for c in (payload.get("activeCandidates") or [])]
    canary_obs = list(payload.get("canaryObservations") or [])
    blacklist = list(payload.get("blacklist") or [])
    meta_ops = [dict(o) for o in (payload.get("metaOperators") or [])]
    guardrail_mode = str(payload.get("guardrailMode", "suspended_research"))
    max_cue_chars = int(payload.get("maxCueChars", 400) or 400)
    now_iso = _now_iso(payload.get("nowIso"))

    field_type = str(current_signals.get("fieldType", "private_dm"))
    scenario = str(current_signals.get("scenarioKey", "general"))
    niche = _niche_key(field_type, scenario)

    base_out: dict[str, Any] = {
        "nextState": cur_state,
        "transitionReason": "noop",
        "diagnosis": sm.get("lastDiagnosis"),
        "synthesizedCandidates": [],
        "shadowResults": [],
        "canarySelection": None,
        "sprtResult": None,
        "commitEliteIntent": None,
        "rollbackTargetHash": None,
        "newBlacklistIntent": None,
        "nextMemoryParams": None,
        "updatedMetaOperators": [],
        "quarantineReason": None,
        "auditNotes": [f"from_state:{cur_state}", f"guardrail:{guardrail_mode}"],
    }

    if cur_state == "QUARANTINE":
        base_out["transitionReason"] = "locked_in_quarantine_requires_operator_release"
        base_out["quarantineReason"] = sm.get("quarantineReason") or "consecutive_rollbacks_exceeded"
        return base_out

    if cur_state == "OBSERVE":
        diag = causal_diagnose(current_signals, baseline_signals, recent_failures, meta_ops)
        base_out["diagnosis"] = diag
        cause = diag["causeClass"]
        if cause == "STABLE_NO_DRIFT":
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = "steady_state_within_band"
        elif cause == "P6_EXTERNAL_DISTURBANCE":
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = "p6_external_disturbance_frozen"
            base_out["auditNotes"].append("counterfactual_freeze:p6_external")
        else:
            base_out["nextState"] = "CAUSAL_DIAGNOSE"
            base_out["transitionReason"] = f"drift_detected:{cause}"
        return base_out

    if cur_state == "CAUSAL_DIAGNOSE":
        diag = causal_diagnose(current_signals, baseline_signals, recent_failures, meta_ops)
        base_out["diagnosis"] = diag
        if diag["freezeRecommended"] or diag["causeClass"] in ("P6_EXTERNAL_DISTURBANCE", "STABLE_NO_DRIFT"):
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = f"diagnosis_aborted:{diag['causeClass']}"
        else:
            base_out["nextState"] = "SYNTHESIZE"
            base_out["transitionReason"] = f"causal_gradient_ready:{diag['causeClass']}"
        return base_out

    if cur_state == "SYNTHESIZE":
        diag = sm.get("lastDiagnosis") or causal_diagnose(current_signals, baseline_signals, recent_failures, meta_ops)
        base_out["diagnosis"] = diag
        cands = synthesize_textgrad_candidates(
            cycle_id=cycle_id,
            role_id=role_id,
            audience_id=audience_id,
            diagnosis=diag,
            signals=current_signals,
            active_memory_params=active_mem_params,
            meta_operators=meta_ops,
            blacklist=blacklist,
            guardrail_mode=guardrail_mode,
            now_iso=now_iso,
            seed=seed,
        )
        base_out["synthesizedCandidates"] = cands
        if not cands:
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = "all_candidate_directions_blacklisted"
        else:
            base_out["nextState"] = "SHADOW_REPLAY"
            base_out["transitionReason"] = f"synthesized_{len(cands)}_orthogonal_candidates"
        return base_out

    if cur_state == "SHADOW_REPLAY":
        results = []
        passed_cands = []
        replay_trajs = list(recent_failures)
        if not any(bool(t.get("isGoldenSlice")) for t in replay_trajs):
            golden_path = payload.get("goldenSlicesPath")
            golden_trajs = load_golden_replay_trajectories(
                golden_path,
                field_type=field_type if field_type == "public_group" else None,
            )
            if field_type == "public_group" and golden_trajs:
                replay_trajs.extend(golden_trajs)
                base_out["auditNotes"].append(f"golden_slices_loaded:{len(golden_trajs)}")
        for cand in active_candidates:
            if str(cand.get("status", "")) not in ("SYNTHESIZED", "SHADOW_PASSED"):
                continue
            rep = shadow_replay_candidate(
                cand,
                failure_trajectories=replay_trajs,
                baseline_signals=baseline_signals,
                blacklist=blacklist,
                max_cue_chars=max_cue_chars,
            )
            results.append({"candidateId": cand["candidateId"], "report": rep})
            if rep["passed"]:
                cand_copy = dict(cand)
                cand_copy["status"] = "SHADOW_PASSED"
                passed_cands.append(cand_copy)
        base_out["shadowResults"] = results
        if not passed_cands:
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = "all_candidates_rejected_in_shadow_replay"
        else:
            base_out["nextState"] = "CANARY"
            base_out["transitionReason"] = f"shadow_passed_{len(passed_cands)}_candidates"
            base_out["canarySelection"] = select_canary_arm_thompson(
                passed_cands, niche_key=niche, seed=seed
            )
        return base_out

    if cur_state == "CANARY":
        eligible = [
            c for c in active_candidates if str(c.get("status", "")) in ("SHADOW_PASSED", "CANARY_ACTIVE")
        ]
        if not eligible:
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = "no_active_canary_candidates"
            return base_out

        base_out["canarySelection"] = select_canary_arm_thompson(
            eligible, niche_key=niche, seed=seed
        )
        # Transition to EVAL_DECIDE as soon as any candidate has collected online observations
        total_obs = len(canary_obs) + sum(int(c.get("canarySamples", 0)) for c in eligible)
        if total_obs >= 1 and canary_obs:
            base_out["nextState"] = "EVAL_DECIDE"
            base_out["transitionReason"] = f"canary_feedback_ready:{len(canary_obs)}_obs"
        else:
            base_out["nextState"] = "CANARY"
            base_out["transitionReason"] = "awaiting_canary_feedback"
        return base_out

    if cur_state == "EVAL_DECIDE":
        eligible = [
            c for c in active_candidates if str(c.get("status", "")) in ("SHADOW_PASSED", "CANARY_ACTIVE")
        ]
        if not eligible:
            base_out["nextState"] = "OBSERVE"
            base_out["transitionReason"] = "no_candidate_to_evaluate"
            return base_out

        # Evaluate candidate with most observations (or highest Thompson mean)
        obs_by_cand: dict[str, list[dict[str, Any]]] = {}
        for o in canary_obs:
            obs_by_cand.setdefault(str(o.get("candidateId", "")), []).append(o)

        target_cand = max(
            eligible,
            key=lambda c: (
                len(obs_by_cand.get(str(c["candidateId"]), [])) + int(c.get("canarySamples", 0)),
                float(c.get("thompsonAlpha", 1.0)) / max(1.0, float(c.get("thompsonAlpha", 1.0)) + float(c.get("thompsonBeta", 1.0))),
            ),
        )
        t_cid = str(target_cand["candidateId"])
        t_obs = obs_by_cand.get(t_cid, [])
        consec_rb = int(sm.get("consecutiveRollbacks", 0))
        q_thresh = int(sm.get("quarantineThreshold", 3))
        completed = int(sm.get("completedEvalCycles", 0))
        cadence = max(1, int(sm.get("metaEvolveCadence", 4)))

        sprt = evaluate_sprt_decision(
            target_cand,
            t_obs,
            baseline_signals,
            consecutive_rollbacks=consec_rb,
            quarantine_threshold=q_thresh,
        )
        base_out["sprtResult"] = sprt

        # Update operator stats for 2nd-order meta-evolution
        t_op_id = str(target_cand.get("operatorId", ""))
        next_ops = []
        for op in meta_ops:
            o_copy = dict(op)
            if str(o_copy.get("operatorId")) == t_op_id:
                if sprt["verdict"] == "COMMIT_ELITE":
                    o_copy["wins"] = int(o_copy.get("wins", 0)) + 1
                elif sprt["verdict"] == "ROLLBACK_AND_BLACKLIST":
                    o_copy["rollbacks"] = int(o_copy.get("rollbacks", 0)) + 1
                n_tot = max(1, int(o_copy.get("wins", 0)) + int(o_copy.get("losses", 0)) + int(o_copy.get("rollbacks", 0)))
                o_copy["meanDelta"] = round(
                    ((n_tot - 1) * float(o_copy.get("meanDelta", 0.0)) + sprt["meanObjectiveDelta"]) / n_tot,
                    5,
                )
                o_copy["updatedAt"] = now_iso
            next_ops.append(o_copy)
        base_out["updatedMetaOperators"] = next_ops

        if sprt["verdict"] == "COMMIT_ELITE":
            last_sig = (t_obs[-1].get("signals") if t_obs else current_signals) or current_signals
            fit_vec = compute_objective_vector(last_sig)
            qd_score = compute_objective_scalar_reward(last_sig)
            merged_mem = (
                {**active_mem_params, **(target_cand.get("memoryParamsDelta") or {})}
                if target_cand.get("patchKind") == "MEMORY_PARAMS"
                else None
            )
            pol_id = "pol_" + hashlib.sha256(f"{t_cid}|{now_iso}".encode("utf-8")).hexdigest()[:12]
            signed_hash = hashlib.sha256(
                f"{role_id}|{audience_id}|{niche}|{target_cand['patchKind']}|{target_cand['patchContent']}".encode("utf-8")
            ).hexdigest()[:20]

            base_out["commitEliteIntent"] = {
                "policyId": pol_id,
                "roleId": role_id,
                "audienceId": audience_id,
                "fieldType": field_type,
                "scenarioKey": scenario,
                "nicheKey": niche,
                "targetLayer": target_cand["targetLayer"],
                "patchKind": target_cand["patchKind"],
                "patchContent": target_cand["patchContent"],
                "memoryParams": merged_mem,
                "fitnessVector": fit_vec,
                "qdScore": qd_score,
                "signedBaselineHash": signed_hash,
                "recallHandle": f"policy/{pol_id}",
                "halfLifeDays": 21.0,
                "activeAccessCount": 0.0,
                "lastActivatedAt": now_iso,
                "status": "ELITE",
                "createdAt": now_iso,
                "updatedAt": now_iso,
            }
            if merged_mem is not None:
                base_out["nextMemoryParams"] = merged_mem
            next_completed = completed + 1
            base_out["nextState"] = "META_EVOLVE" if (next_completed % cadence == 0) else "OBSERVE"
            base_out["transitionReason"] = f"sprt_committed_elite:{t_cid}"
            return base_out

        if sprt["verdict"] == "ROLLBACK_AND_BLACKLIST":
            reason_str = ",".join(sprt["vetoReasons"]) or "sprt_rejected"
            base_out["rollbackTargetHash"] = str(sm.get("signedBaselineHash", "baseline_genesis"))
            base_out["newBlacklistIntent"] = {
                "blacklistId": "blk_" + hashlib.sha256(f"{t_cid}|{now_iso}".encode()).hexdigest()[:12],
                "roleId": role_id,
                "audienceId": audience_id,
                "nicheKey": niche,
                "directionHash": str(target_cand.get("directionHash", "")),
                "operatorId": t_op_id,
                "patternSummary": str(target_cand.get("patchContent", ""))[:180],
                "rollbackReason": reason_str,
                "expiresAt": None,
                "createdAt": now_iso,
            }
            if sprt["enterQuarantine"]:
                base_out["nextState"] = "QUARANTINE"
                base_out["quarantineReason"] = f"consecutive_rollbacks_reached:{consec_rb + 1}>={q_thresh}:{reason_str}"
                base_out["transitionReason"] = "circuit_breaker_quarantine_engaged"
            else:
                next_completed = completed + 1
                base_out["nextState"] = "META_EVOLVE" if (next_completed % cadence == 0) else "OBSERVE"
                base_out["transitionReason"] = f"atomic_rollback_and_blacklist:{reason_str}"
            return base_out

        # CONTINUE_CANARY
        base_out["nextState"] = "CANARY"
        base_out["transitionReason"] = f"sprt_inconclusive_continue_canary:llr={sprt['llr']}"
        return base_out

    if cur_state == "META_EVOLVE":
        evolved_ops = compute_meta_evolution(meta_ops, now_iso)
        base_out["updatedMetaOperators"] = evolved_ops
        base_out["nextState"] = "OBSERVE"
        base_out["transitionReason"] = f"meta_evolved_{len(evolved_ops)}_operators"
        return base_out

    return base_out
