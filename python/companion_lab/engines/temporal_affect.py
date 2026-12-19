"""Algorithm 2: Chronos / Aion Dual-Axis & Temporal Affect Engine.

Theoretical grounding:
  - Generality Does Not Entail Universality (SCP §4.2, P7)
  - Recursive Observation (§5.1–5.2)

Key invariants enforced in code:
  1. Three-condition constitutive gating:
       g_TA = I[R >= theta_R] * I[Pi >= theta_Pi] * I[Delta_t >= Delta_t_min]
     Without established retention and pre-gap frozen protention, a Chronos gap
     is strictly classified as 'PURE_INACTIVITY' (never fabricated longing).
  2. Strict separation of non-commensurable registers:
       - intensity (relational expectation load I_TA in [0, 1])
       - valence (V_TA in [-1, 1])
       - probing_rate (marked 'CENSORED' when channel is SEVERED, never 0)
  3. Refinement #2 (Discriminant validity):
     phys_arousal and felt_duration_ratio come strictly from independent_obs;
     when unobserved, they MUST remain None (NULL), never derived from I_TA.
  4. Repetition-within-Difference (RwD) candidate scoring + pure-NumPy RQA.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from ..empirical_priors import resolve_temporal_affect_priors


def _clip01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def update_aion_horizon(
    *,
    prev_retention: float,
    elapsed_sec: float,
    interaction_quality: float,
    open_arc: float,
    return_anchor: float,
    phase_regularity: float,
    closed_flag: bool,
    field_type: str = "session_isolated",
    tau_r_sec: float | None = None,
    eta_r: float = 0.35,
    w_arc: float = 0.45,
    w_ret: float = 0.40,
    w_reg: float = 0.15,
) -> dict[str, Any]:
    """Update Retention and freeze pre-gap Protention at turn end (anti-circularity)."""
    priors = resolve_temporal_affect_priors(field_type)
    eff_tau_r = float(tau_r_sec) if tau_r_sec is not None else priors["tau_r_sec"]
    dt = max(0.0, float(elapsed_sec))
    r_prev = _clip01(prev_retention)
    q_rel = _clip01(interaction_quality)
    r_next = r_prev * math.exp(-dt / max(60.0, eff_tau_r)) + eta_r * (1.0 - r_prev) * q_rel
    r_next = _clip01(r_next)

    raw_pi = (
        w_arc * _clip01(open_arc)
        + w_ret * _clip01(return_anchor)
        + w_reg * _clip01(phase_regularity)
    )
    pi_frozen = 0.0 if closed_flag else _clip01(raw_pi)
    return {
        "retention": round(r_next, 6),
        "frozenProtention": round(pi_frozen, 6),
        "closedFlag": bool(closed_flag),
    }


def evaluate_temporal_affect(payload: dict[str, Any]) -> dict[str, Any]:
    """Evaluate Temporal Affect under Chronos/Aion gating and discriminant validity."""
    if "offlineSeries" in payload:
        series = payload["offlineSeries"][-128:]
        drafts = (payload.get("offlineDrafts") or [])[:6]
        valid = [row for row in series if isinstance(row, list) and len(row) == 3 and all(
            isinstance(x, (float, int)) and math.isfinite(x) for x in row)]
        return {"samples": len(valid), "offlineOnly": True,
                "rqa": compute_rqa(valid) if len(valid) >= 8 else None,
                "rwd": score_rwd_candidates(drafts[:1], drafts[-1]["vector"],
                    [d["vector"] for d in drafts[1:-1]]) if len(drafts) >= 3 else []}
    mode = str(payload.get("mode", "chronos_aion_gated"))
    field_type = str(payload.get("fieldType", "session_isolated"))
    priors = resolve_temporal_affect_priors(field_type)
    elapsed_sec = max(0.0, float(payload.get("elapsedSec", 0.0)))
    expected_return_sec = max(
        60.0,
        float(
            payload["expectedReturnSec"]
            if payload.get("expectedReturnSec") is not None
            else priors["expectedReturnSec"]
        ),
    )
    channel_state = str(payload.get("channelState", "OPEN"))
    abrupt_opaque_cut = bool(payload.get("abruptOpaqueCut", False))

    retention = _clip01(float(payload.get("retention", 0.0)))
    frozen = payload.get("frozenProtention")
    has_protention = frozen is not None and math.isfinite(float(frozen))
    frozen_protention = _clip01(float(frozen)) if has_protention else 0.0
    pre_gap_valence = max(-1.0, min(1.0, float(payload.get("preGapValence", 0.0))))
    narrative_pol = max(-1.0, min(1.0, float(payload.get("narrativePolarity", 0.0))))
    transparency_score = _clip01(float(payload.get("transparencyScore", 0.5)))

    theta_r = float(payload["thetaR"] if payload.get("thetaR") is not None else priors["thetaR"])
    theta_pi = float(payload["thetaPi"] if payload.get("thetaPi") is not None else priors["thetaPi"])
    min_gap_sec = float(
        payload["minChronosGapSec"]
        if payload.get("minChronosGapSec") is not None
        else priors["minChronosGapSec"]
    )

    # Strict independent observation pass-through (Refinement #2)
    indep = payload.get("independentObs") or {}
    raw_phys = indep.get("physArousal")
    raw_felt = indep.get("feltDurationRatio")
    phys_arousal = None if raw_phys is None else float(raw_phys)
    felt_duration_ratio = None if raw_felt is None else float(raw_felt)

    observed_probing = payload.get("observedProbingRate")
    if channel_state == "SEVERED":
        probing_rate = None
        probing_status = "CENSORED"
    else:
        probing_rate = None if observed_probing is None else max(0.0, float(observed_probing))
        probing_status = "OBSERVED" if probing_rate is not None else "UNMEASURED"

    u = max(1e-4, elapsed_sec / expected_return_sec)
    alpha = 0.85
    gamma_cut = 0.30

    if mode == "ungated_linear_longing":
        gate_passed = elapsed_sec >= min_gap_sec
        intensity = _clip01(min(1.0, elapsed_sec / (expected_return_sec * 2.0))) if gate_passed else 0.0
        valence = math.tanh(0.6 * pre_gap_valence) if gate_passed else 0.0
        state_label = "UNGATED_ACTIVE" if gate_passed else "PURE_INACTIVITY"
    elif mode == "chronos_only":
        gate_passed = elapsed_sec >= min_gap_sec
        kernel = (u ** alpha) * math.exp(alpha * (1.0 - u))
        intensity = _clip01(0.5 * kernel) if gate_passed else 0.0
        valence = math.tanh(0.6 * pre_gap_valence) if gate_passed else 0.0
        state_label = "CHRONOS_ONLY_ACTIVE" if gate_passed else "PURE_INACTIVITY"
    else:
        gate_passed = (
            has_protention
            and retention >= theta_r
            and frozen_protention >= theta_pi
            and elapsed_sec >= min_gap_sec
        )
        if not gate_passed:
            intensity = 0.0
            valence = 0.0
            state_label = "PURE_INACTIVITY" if has_protention else "INSUFFICIENT_PRIOR"
        else:
            kernel = (u ** alpha) * math.exp(alpha * (1.0 - u))
            cut_boost = 1.0 + (gamma_cut if channel_state == "SEVERED" else 0.0)
            intensity = _clip01(retention * frozen_protention * kernel * cut_boost)
            valence = math.tanh(
                0.85 * pre_gap_valence
                + 0.45 * transparency_score
                - (0.90 if abrupt_opaque_cut else 0.0)
                + 0.35 * narrative_pol
            )
            state_label = "TEMPORAL_AFFECT_SEVERED" if channel_state == "SEVERED" else "TEMPORAL_AFFECT_ACTIVE"

    # This turn can only establish a horizon for the NEXT gap. No inference
    # from the observed gap length or a probe about a previous silence.
    next_horizon = None
    signals = payload.get("currentTurnSignals")
    if isinstance(signals, dict):
        arc = signals.get("openArc") is True
        anchor = signals.get("returnAnchor") is True
        closed = signals.get("closed") is True
        next_horizon = update_aion_horizon(
            prev_retention=retention, elapsed_sec=elapsed_sec, field_type=field_type,
            interaction_quality=1.0 if signals.get("hasDialogue") is True else 0.0,
            open_arc=float(arc), return_anchor=float(anchor), phase_regularity=0.0,
            closed_flag=closed,
        )
        if not (arc or anchor or closed):
            next_horizon["frozenProtention"] = None

    return {
        "mode": mode,
        "protentionKnown": has_protention,
        "nextHorizon": next_horizon,
        "stateLabel": state_label,
        "gatePassed": bool(gate_passed),
        "gatingConditions": {
            "retentionOk": retention >= theta_r,
            "protentionOk": frozen_protention >= theta_pi if has_protention else None,
            "chronosGapOk": elapsed_sec >= min_gap_sec,
        },
        "intensity": round(intensity, 6),
        "valence": round(valence, 6),
        "probingRate": None if probing_rate is None else round(probing_rate, 6),
        "probingObservationStatus": probing_status,
        "physArousal": phys_arousal,
        "feltDurationRatio": felt_duration_ratio,
        "chronosRatioU": round(u, 6),
    }


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    na = float(np.linalg.norm(a))
    nb = float(np.linalg.norm(b))
    if na <= 1e-12 or nb <= 1e-12:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def score_rwd_candidates(
    candidates: list[dict[str, Any]],
    anchor_vec: list[float],
    recent_vecs: list[list[float]],
    *,
    mu_star: float = 0.55,
    sigma: float = 0.25,
    tau_copy: float = 0.85,
    delta_diff: float = 0.15,
) -> list[dict[str, Any]]:
    """Score outreach/recall candidates by Repetition-within-Difference (P7)."""
    anc = np.asarray(anchor_vec, dtype=np.float64)
    recents = [np.asarray(v, dtype=np.float64) for v in recent_vecs]
    scored = []
    for item in candidates:
        vec = np.asarray(item["vector"], dtype=np.float64)
        s_anc = _cosine(vec, anc)
        s_copy = max((_cosine(vec, r) for r in recents), default=0.0)
        resonance = math.exp(-((s_anc - mu_star) ** 2) / (2.0 * sigma * sigma))
        copy_penalty = 1.0 - (s_copy if s_copy > tau_copy else 0.0)
        shift_bonus = 1.0 + (delta_diff if item.get("hasChronosShiftCue") else 0.0)
        rwd_score = resonance * max(0.0, copy_penalty) * shift_bonus
        scored.append({
            "id": item["id"],
            "rwdScore": round(rwd_score, 6),
            "anchorSimilarity": round(s_anc, 6),
            "maxRecentCopySimilarity": round(s_copy, 6),
            "penalizedAsCopy": s_copy > tau_copy,
        })
    scored.sort(key=lambda row: row["rwdScore"], reverse=True)
    return scored


def compute_rqa(
    series: list[list[float]],
    *,
    epsilon: float = 0.75,
    min_line: int = 2,
) -> dict[str, float]:
    """Pure-NumPy Recurrence Quantification Analysis (RR, DET, LAM, ENTR) for P7."""
    n = len(series)
    if n < 2:
        return {"rr": 0.0, "det": 0.0, "lam": 0.0, "entr": 0.0}

    mat = np.asarray(series, dtype=np.float64)
    mean = np.mean(mat, axis=0)
    std = np.std(mat, axis=0)
    std = np.where(std > 1e-8, std, 1.0)
    z = (mat - mean) / std

    diffs = z[:, None, :] - z[None, :, :]
    dists = np.linalg.norm(diffs, axis=-1)
    rec = (dists <= float(epsilon)).astype(np.int32)
    np.fill_diagonal(rec, 0)

    total_rec = int(np.sum(rec))
    possible = n * (n - 1)
    rr = total_rec / possible if possible > 0 else 0.0

    # Diagonal lines (excluding main diagonal k=0)
    diag_lengths: list[int] = []
    for k in range(-(n - 1), n):
        if k == 0:
            continue
        diag = np.diagonal(rec, offset=k)
        run = 0
        for val in diag:
            if val == 1:
                run += 1
            else:
                if run >= min_line:
                    diag_lengths.append(run)
                run = 0
        if run >= min_line:
            diag_lengths.append(run)

    det_points = sum(diag_lengths)
    det = det_points / total_rec if total_rec > 0 else 0.0

    # Vertical lines for laminarity
    vert_lengths: list[int] = []
    for col in range(n):
        run = 0
        for row in range(n):
            if rec[row, col] == 1:
                run += 1
            else:
                if run >= min_line:
                    vert_lengths.append(run)
                run = 0
        if run >= min_line:
            vert_lengths.append(run)

    lam = sum(vert_lengths) / total_rec if total_rec > 0 else 0.0

    # Shannon entropy of diagonal line length distribution
    entr = 0.0
    if diag_lengths:
        counts: dict[int, int] = {}
        for length in diag_lengths:
            counts[length] = counts.get(length, 0) + 1
        total_lines = len(diag_lengths)
        for c in counts.values():
            p = c / total_lines
            entr -= p * math.log(p)

    return {
        "rr": round(float(rr), 6),
        "det": round(float(det), 6),
        "lam": round(float(lam), 6),
        "entr": round(float(entr), 6),
    }
