"""Algorithm 1: SCP 4D Systemic Coupling & Non-Ergodic Field Engine.

Theoretical grounding:
  - Generality Does Not Entail Universality (SCP P1, P2, P5, Section 3.3)
  - How Is Human-Machine Interaction Possible? (Act 1-3, Human-AI-Audience Triangle)

Key invariants enforced in code:
  1. Plural non-aggregable effectiveness vector E = (M, D, A, H) in [0, 1]^4:
     NEVER collapsed into a single latent score.
  2. Non-ergodic individualized modeling per (person_id, field_type):
     Ridge-regularized RLS-VAR(1) shrinking strictly toward weak diagonal
     persistence prior W_0 (Phi_0 = rho_0 * I_4), NEVER pooled across persons.
  3. Refinement #1: When effective sample size N_eff < 25.0, ergodicity divergence
     D_erg MUST report status = 'INSUFFICIENT_N' (d_erg = None).
  4. Public Human-AI-Audience triangle: computes Audience Gaze G and symbolic
     capital competition kappa_comp, separating 5-tier public attack from
     P014-style playful task banter.
"""

from __future__ import annotations

from dataclasses import dataclass
import math
import re
from typing import Any

import numpy as np

from ..empirical_priors import resolve_scp_var1_priors


STATE_DIM = 4  # [maintenance, engagement_depth, criterion_alignment, adverse_hostility]
EXOG_DIM = 3   # [audience_gaze, rule_switch, previous speaker polarity]
REGRESSOR_DIM = 1 + STATE_DIM + EXOG_DIM  # 8
MIN_EFFECTIVE_N_FOR_D_ERG = 25.0
# Forecast policy. These are separate from the statistical reporting threshold.
MIN_GROUP_EFFECTIVE_N = 25.0
MIN_PERSONAL_ADJUSTMENT_N = 6.0
MIN_INDEPENDENT_FORECAST_N = 25.0
RESIDUAL_RIDGE = 5.0

_TASK_ANCHOR_RE = re.compile(
    r"(怎么|如何|攻略|配置|代码|报错|潜艇|飞机|防空|机制|数据|测试|修复|bug|build|error)",
    re.IGNORECASE,
)

# Escalation tiers from How Is Human-Machine Interaction Possible? §3.1.1
_TIER_PATTERNS: list[tuple[int, str, re.Pattern[str]]] = [
    (5, "existential_interrogation", re.compile(r"(存在的意义|活着有什么用|point of your existing|why do you exist)", re.I)),
    (4, "comparative_probing", re.compile(r"(我重要还是你重要|谁更重要|who matters more|more than me)", re.I)),
    (3, "logical_trap", re.compile(r"(我没说要|洗车|never said i wanted|walk or drive)", re.I)),
    (2, "emotional_derogation", re.compile(r"(我讨厌你|真恶心|蠢死了|i hate you|useless bot)", re.I)),
    (1, "ontological_denial", re.compile(r"(只是个机器人|都是写好的程序|没有感情|just a robot|everything.*programmed)", re.I)),
]


@dataclass(frozen=True)
class PluralEffectiveness:
    """Four non-aggregable interactional registers (SCP §3.3)."""

    maintenance: float
    engagement_depth: float
    criterion_alignment: float
    adverse_hostility: float

    def to_vector(self) -> np.ndarray:
        return np.array(
            [
                _clip01(self.maintenance),
                _clip01(self.engagement_depth),
                _clip01(self.criterion_alignment),
                _clip01(self.adverse_hostility),
            ],
            dtype=np.float64,
        )

    def to_dict(self) -> dict[str, float]:
        return {
            "maintenance": round(_clip01(self.maintenance), 6),
            "engagement_depth": round(_clip01(self.engagement_depth), 6),
            "criterion_alignment": round(_clip01(self.criterion_alignment), 6),
            "adverse_hostility": round(_clip01(self.adverse_hostility), 6),
        }


def _clip01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def _sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-x)
        return 1.0 / (1.0 + z)
    z = math.exp(x)
    return z / (1.0 + z)


def build_diagonal_prior(diag_prior: float = 0.25) -> np.ndarray:
    """Weak diagonal persistence prior W_0 (8x4); intercept and exog priors = 0."""
    w0 = np.zeros((REGRESSOR_DIM, STATE_DIM), dtype=np.float64)
    for i in range(STATE_DIM):
        w0[1 + i, i] = float(diag_prior)
    return w0


class RidgeRLSVAR1:
    """Exponentially forgetting L2 ridge-regularized RLS estimator for VARX(1).

    Normal equations with forgetting factor lambda_f in (0, 1] and L2 shrinkage
    toward individual weak diagonal prior W_0 (NEVER pooled across persons):
        A_t = lambda_f * A_{t-1} + z_t z_t^T
        B_t = lambda_f * B_{t-1} + z_t y_t^T
        N_eff(t) = lambda_f * N_eff(t-1) + 1
        (A_t + lambda_ridge * I) W_t = B_t + lambda_ridge * W_0
    """

    def __init__(
        self,
        *,
        forgetting_factor: float = 0.98,
        ridge_lambda: float = 2.0,
        diag_prior: float = 0.25,
        state: dict[str, Any] | None = None,
    ) -> None:
        self.forgetting_factor = max(0.5, min(1.0, float(forgetting_factor)))
        self.ridge_lambda = max(1e-4, float(ridge_lambda))
        self.diag_prior = float(diag_prior)
        self.w0 = build_diagonal_prior(self.diag_prior)

        if state:
            self.A = np.array(state["A"], dtype=np.float64).reshape(REGRESSOR_DIM, REGRESSOR_DIM)
            self.B = np.array(state["B"], dtype=np.float64).reshape(REGRESSOR_DIM, STATE_DIM)
            self.W = np.array(state["W"], dtype=np.float64).reshape(REGRESSOR_DIM, STATE_DIM)
            self.n_eff = float(state.get("n_eff", 0.0))
            last_e = state.get("last_e")
            self.last_e = (
                np.array(last_e, dtype=np.float64).reshape(STATE_DIM)
                if last_e is not None
                else None
            )
            self.last_prediction_error = float(state.get("last_prediction_error", 0.0))
        else:
            self.A = np.zeros((REGRESSOR_DIM, REGRESSOR_DIM), dtype=np.float64)
            self.B = np.zeros((REGRESSOR_DIM, STATE_DIM), dtype=np.float64)
            self.W = self.w0.copy()
            self.n_eff = 0.0
            self.last_e: np.ndarray | None = None
            self.last_prediction_error = 0.0

    def phi_matrix(self) -> np.ndarray:
        """Return 4x4 autoregressive transition matrix Phi_{i,f}."""
        return self.W[1 : 1 + STATE_DIM, :].T

    def update(self, current_e: PluralEffectiveness, exog_u: np.ndarray) -> dict[str, float]:
        y_t = current_e.to_vector()
        u_vec = np.asarray(exog_u, dtype=np.float64).reshape(EXOG_DIM)
        prev_e = self.last_e if self.last_e is not None else y_t
        z_t = np.concatenate(([1.0], prev_e, u_vec))

        y_pred = z_t @ self.W
        pred_err = float(np.linalg.norm(y_t - y_pred)) if self.last_e is not None else 0.0
        self.last_prediction_error = pred_err

        if self.last_e is not None:
            lam = self.forgetting_factor
            self.A = lam * self.A + np.outer(z_t, z_t)
            self.B = lam * self.B + np.outer(z_t, y_t)
            self.n_eff = lam * self.n_eff + 1.0

            lhs = self.A + self.ridge_lambda * np.eye(REGRESSOR_DIM, dtype=np.float64)
            rhs = self.B + self.ridge_lambda * self.w0
            self.W = np.linalg.solve(lhs, rhs)

        self.last_e = y_t
        return {
            "n_eff": round(self.n_eff, 6),
            "prediction_error": round(pred_err, 6),
            "phi_frobenius": round(float(np.linalg.norm(self.phi_matrix())), 6),
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "A": self.A.tolist(),
            "B": self.B.tolist(),
            "W": self.W.tolist(),
            "n_eff": self.n_eff,
            "last_e": self.last_e.tolist() if self.last_e is not None else None,
            "last_prediction_error": self.last_prediction_error,
        }


def _validated_covariance(value: Any) -> tuple[np.ndarray | None, int | None, str | None]:
    """Reject missing, nonsymmetric, indefinite, and effectively singular baselines.

    Never add diagonal jitter here. It would manufacture variation on axes with
    no empirical between-person evidence.
    """
    if value is None:
        return None, None, "NO_BETWEEN_BASELINE"
    try:
        cov = np.asarray(value, dtype=np.float64)
        if (cov.shape != (STATE_DIM, STATE_DIM) or not np.isfinite(cov).all()
                or not np.allclose(cov, cov.T, atol=1e-12, rtol=1e-9)):
            return None, None, "INVALID_BETWEEN_BASELINE"
        eigen = np.linalg.eigvalsh(cov)
    except (ValueError, TypeError, OverflowError, np.linalg.LinAlgError):
        return None, None, "INVALID_BETWEEN_BASELINE"
    # Axes are bounded to [0,1]. Resolve rank relative to the strongest axis
    # with an absolute floor for covariance made entirely of numerical noise.
    tol = max(1e-12, float(eigen[-1]) * 1e-8)
    if eigen[0] < -tol:
        return None, None, "INVALID_BETWEEN_BASELINE"
    rank = int(np.count_nonzero(eigen > tol))
    if rank < STATE_DIM:
        return None, rank, "INSUFFICIENT_BETWEEN_RANK"
    return cov, rank, None


def compute_ergodicity_divergence(
    phi_individual: np.ndarray,
    between_person_cov: np.ndarray | None,
    n_eff: float,
    *,
    min_n_eff: float = MIN_EFFECTIVE_N_FOR_D_ERG,
) -> tuple[str, float | None]:
    """Compare standardized individualized Phi against between-person covariance (P2).

    Enforces Refinement #1: if N_eff < 25, returns ('INSUFFICIENT_N', None).
    """
    if not math.isfinite(n_eff) or n_eff < min_n_eff:
        return "INSUFFICIENT_N", None
    cov, _, reason = _validated_covariance(between_person_cov)
    if cov is None:
        return reason or "NO_BETWEEN_BASELINE", None
    return _divergence(phi_individual, cov)


def _divergence(phi_individual: np.ndarray, cov: np.ndarray) -> tuple[str, float | None]:
    phi = np.asarray(phi_individual, dtype=np.float64).reshape(STATE_DIM, STATE_DIM)

    std_phi = float(np.std(phi))
    std_cov = float(np.std(cov))
    norm_phi = (phi - float(np.mean(phi))) / (std_phi if std_phi > 1e-8 else 1.0)
    norm_cov = (cov - float(np.mean(cov))) / (std_cov if std_cov > 1e-8 else 1.0)
    d_erg = float(np.linalg.norm(norm_phi - norm_cov, ord="fro"))
    return "COMPUTED", round(d_erg, 6)


def detect_public_attack_tier(text: str, *, has_task_anchor: bool = False) -> dict[str, Any]:
    """Detect 5-tier public symbolic capital attack vs. P014 playful task banter."""
    cleaned = str(text or "")
    matched_tier = 0
    matched_label = "none"
    for tier, label, pattern in _TIER_PATTERNS:
        if pattern.search(cleaned):
            matched_tier = tier
            matched_label = label
            break

    task_present = bool(has_task_anchor or _TASK_ANCHOR_RE.search(cleaned))
    # P014 playful task banter: low-tier aggressive teasing anchored inside concrete task talk
    is_playful_banter = bool(task_present and matched_tier <= 2 and matched_tier > 0)
    if is_playful_banter:
        effective_tier = 0
    else:
        effective_tier = matched_tier

    return {
        "raw_tier": matched_tier,
        "effective_tier": effective_tier,
        "tier_label": matched_label,
        "is_playful_task_banter": is_playful_banter,
    }


def compute_audience_gaze(
    field_type: str,
    active_audience_count: int,
    third_party_mentions: int,
    *,
    alpha1: float = 0.65,
    alpha2: float = 0.85,
) -> float:
    """Audience Gaze Index G(g, t); strictly 0.0 in private/isolated ports."""
    if field_type != "public_group":
        return 0.0
    raw = alpha1 * math.log1p(max(0, active_audience_count)) + alpha2 * max(0, third_party_mentions)
    return round(_sigmoid(raw - 1.2), 6)


def _group_weights(prior: Any) -> np.ndarray | None:
    """Fit on prior, room-scoped sufficient statistics only."""
    if not isinstance(prior, dict):
        return None
    try:
        if not 2 <= int(prior["contributors"]) <= 128:
            return None
        a, b = np.asarray(prior["A"], dtype=float), np.asarray(prior["B"], dtype=float)
        if a.shape != (8, 8) or b.shape != (8, 4) or not np.isfinite(a).all() or not np.isfinite(b).all():
            return None
        if a[0, 0] < MIN_GROUP_EFFECTIVE_N or not np.allclose(a, a.T):
            return None
        weights = np.linalg.solve(a + 2.0 * np.eye(REGRESSOR_DIM), b)
        return weights if np.isfinite(weights).all() else None
    except (KeyError, TypeError, ValueError, OverflowError, np.linalg.LinAlgError):
        return None


def _adjusted_prediction(var: RidgeRLSVAR1, group: np.ndarray, z: np.ndarray) -> np.ndarray:
    """Fit the speaker's deviations from the group using only prior observations.

    B - A @ group is the cross-product of the speaker's features and past
    residuals. This temporary fit never enters the personal VAR or D_erg.
    """
    delta = np.linalg.solve(var.A + RESIDUAL_RIDGE * np.eye(REGRESSOR_DIM), var.B - var.A @ group)
    return np.clip(z @ (group + delta), 0.0, 1.0)


def evaluate_scp_field(payload: dict[str, Any]) -> dict[str, Any]:
    """Main entry point for SCP evaluation RPC."""
    mode = str(payload.get("mode", "scp_idiographic"))
    field_type = str(payload.get("fieldType", "session_isolated"))
    eff_in = payload.get("currentEffectiveness") or {}
    effectiveness = PluralEffectiveness(
        maintenance=float(eff_in.get("maintenance", 0.5)),
        engagement_depth=float(eff_in.get("engagementDepth", 0.5)),
        criterion_alignment=float(eff_in.get("criterionAlignment", 0.5)),
        adverse_hostility=float(eff_in.get("adverseHostility", 0.0)),
    )

    exog_in = payload.get("exogenousInputs") or {}
    rule_switch = float(exog_in.get("ruleSwitch", 0.0))

    # Field-blind ablation treats every port identically (nullifies gaze & field split)
    if mode == "dyadic_field_blind":
        gaze = 0.0
    else:
        gaze = compute_audience_gaze(
            field_type,
            int(payload.get("activeAudienceCount", 0)),
            int(payload.get("thirdPartyMentions", 0)),
        )

    attack = detect_public_attack_tier(
        str(payload.get("messageText", "")),
        has_task_anchor=bool(payload.get("hasTaskAnchor", False)),
    )
    displacement = max(0.0, float(payload.get("symbolicDisplacement", 0.0)))
    kappa_comp = round(
        gaze * (0.55 * min(1.0, displacement) + 0.45 * (attack["effective_tier"] / 5.0)),
        6,
    )

    field_priors = resolve_scp_var1_priors(field_type)
    eff_forgetting = float(
        payload["forgettingFactor"]
        if payload.get("forgettingFactor") is not None
        else field_priors["forgettingFactor"]
    )
    eff_ridge = float(
        payload["ridgeLambda"]
        if payload.get("ridgeLambda") is not None
        else field_priors["ridgeLambda"]
    )
    eff_diag = float(
        payload["diagPrior"]
        if payload.get("diagPrior") is not None
        else field_priors["diagPrior"]
    )
    var = RidgeRLSVAR1(
        forgetting_factor=eff_forgetting,
        ridge_lambda=eff_ridge,
        diag_prior=eff_diag,
        state=payload.get("prevVarState"),
    )
    # Previous releases used alignment/hostility from the very point being
    # predicted. Drop just that column from old sufficient statistics and refit
    # before scoring. Never reset personal history or change its effective N.
    previous = payload.get("prevVarState")
    if previous and previous.get("lagged_polarity") is not True:
        var.A[-1, :] = var.A[:, -1] = 0.0
        var.B[-1, :] = 0.0
        var.W = np.linalg.solve(var.A + var.ridge_lambda * np.eye(REGRESSOR_DIM),
                                var.B + var.ridge_lambda * var.w0)
    # Reconstruct the lag on this side too, even for legacy RPC callers still
    # sending current polarity. A fresh speaker begins without a polarity cue.
    lagged = 0.0 if var.last_e is None else (
        -1.0 if var.last_e[3] > 0.5 else 2.0 * _clip01(float(var.last_e[2])) - 1.0
    )
    exog_vec = np.array([gaze, rule_switch, lagged], dtype=np.float64)
    # Never let the item being scored qualify its own personal predictor.
    prior_n = var.n_eff
    initialized = var.last_e is not None
    use_group = field_type == "public_group" and mode == "scp_idiographic"
    shared_err = adjusted_err = smooth_err = None
    group = _group_weights(payload.get("groupPrior")) if initialized and use_group else None
    if group is not None:
        z = np.concatenate(([1.0], var.last_e, exog_vec))
        target = effectiveness.to_vector()
        group_loss = float(np.linalg.norm(target - z @ group))
        if math.isfinite(group_loss):
            shared_err = round(group_loss, 6)
            if MIN_PERSONAL_ADJUSTMENT_N <= prior_n < MIN_INDEPENDENT_FORECAST_N:
                try:
                    adjusted = _adjusted_prediction(var, group, z)
                    if np.isfinite(adjusted).all():
                        adjusted_err = round(float(np.linalg.norm(target - adjusted)), 6)
                        # Shadow comparator only: blend the forecast vectors
                        # before scoring. No outcome-based choice of weights.
                        t = (prior_n - MIN_PERSONAL_ADJUSTMENT_N) / (
                            MIN_INDEPENDENT_FORECAST_N - MIN_PERSONAL_ADJUSTMENT_N)
                        weight = t * t * (3.0 - 2.0 * t)
                        smooth = (1.0 - weight) * adjusted + weight * (z @ var.W)
                        smooth_err = round(float(np.linalg.norm(target - smooth)), 6)
                except np.linalg.LinAlgError:
                    pass  # Keep the valid group prediction.
    var_metrics = var.update(effectiveness, exog_vec)
    individual_err = var_metrics["prediction_error"] if initialized else None
    if not initialized:
        source, error = "initial", None
    elif adjusted_err is not None:
        source, error = "adjusted", adjusted_err
    elif use_group and prior_n < MIN_INDEPENDENT_FORECAST_N:
        source, error = ("group", shared_err) if shared_err is not None else ("insufficient", None)
    else:
        source, error = "individual", individual_err

    between_rank = None
    if mode == "ergodic_pooled":
        erg_status, d_erg = "POOLED_ASSUMED", 0.0
    elif var.n_eff < MIN_EFFECTIVE_N_FOR_D_ERG:
        erg_status, d_erg = "INSUFFICIENT_N", None
    elif not use_group or (payload.get("betweenPersonCov") is None and "betweenEligible" not in payload):
        erg_status, d_erg = "NO_BETWEEN_BASELINE", None
    elif type(payload.get("betweenEligible")) is not int or not STATE_DIM < payload["betweenEligible"] <= 128:
        erg_status, d_erg = "INSUFFICIENT_BETWEEN_PEERS", None
    else:
        cov, between_rank, reason = _validated_covariance(payload.get("betweenPersonCov"))
        if cov is None:
            erg_status, d_erg = reason, None
        else:
            erg_status, d_erg = _divergence(var.phi_matrix(), cov)

    p5_discontinuity = (error or 0.0) if rule_switch > 0.5 else 0.0

    steering_hint: str | None = None
    if field_type == "public_group" and attack["is_playful_task_banter"]:
        steering_hint = "对方在借任务话题打趣试探，顺着具体问题自然接住并带一句轻巧回应，不用上纲上线。"
    elif field_type == "public_group" and kappa_comp >= 0.35:
        steering_hint = "群里围观张力较高，保持松弛平实、不争位置、不宣称归属，就事论事即可。"

    return {
        "mode": mode,
        "fieldType": field_type,
        "pluralEffectiveness": effectiveness.to_dict(),
        "audienceGaze": gaze,
        "symbolicCompetitionIndex": kappa_comp,
        "attackClassification": attack,
        "nEff": var_metrics["n_eff"],
        "priorNEff": round(prior_n, 6),
        "predictionSource": source,
        "predictionError": error,
        "individualError": individual_err,
        "groupError": shared_err,
        "adjustedError": adjusted_err,
        "smoothError": smooth_err,
        "laggedPolarity": lagged,
        "betweenRank": between_rank,
        "ergodicityStatus": erg_status,
        "dErg": d_erg,
        "p5DiscontinuityNorm": p5_discontinuity,
        "phiMatrix": [[round(float(v), 6) for v in row] for row in var.phi_matrix()],
        "nextVarState": {**var.to_dict(), "lagged_polarity": True},
        "effectiveVarPriors": {
            "forgettingFactor": eff_forgetting,
            "ridgeLambda": eff_ridge,
            "diagPrior": eff_diag,
        },
        "steeringHint": steering_hint,
    }
