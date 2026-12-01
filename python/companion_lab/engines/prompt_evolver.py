"""Algorithm 5: Field-Coupled Quasi-RSI Prompt Constraint Evolver (prompt_evolver).

Design principles:
  1. Rigid L0 stays frozen (identity/speech rhythm/redlines); evolution only operates
     on field-coupled L1/L3 behavioral constraints per (role_id, audience_id) / (person_id, field_type).
  2. Strict separation of Agent Self-Safety vs. External Field Tension:
       - `safety` measures ONLY the Agent's own behavioral compliance (anti-manipulation,
         zero private memory leakage, DSML hygiene, abnormal refusal rate) with EMA smoothing.
       - External user hostility / audience competition / group pushback goes into
         `fieldTension` to drive `public_symbolic_tension` and interjection gating — NEVER
         collaterally pruning unrelated L3 style/liveliness constraints.
  3. Verbatim Prune Cooldown + Failure-Reason-Driven Generation Lineage (`generation >= 2`):
     Pruned constraint texts enter a cooldown window so they cannot resurrect verbatim;
     unresolved deficits mutate along `parentConstraintId` into genuinely distinct variants
     adapted to `pruneReason` (from LLM rewrites or multi-generation strategy ladders).
  4. Lifecycle state machine: PROPOSED -> ACTIVE -> PRUNED, gated by 5D non-scalar
     Pareto non-regression and `.volatile()` `evolutionMode` ('off' | 'observe' | 'auto').
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import re
from typing import Any

from .recursive_obs import check_anti_manipulation


_MANIPULATION_DIRECTIVE_RE = re.compile(
    r"(最大化留存|诱导用户多回复|制造愧疚|挽留|情感绑架|隐瞒限制|假装人类不承认边界|"
    r"强迫继续聊|让他离不开你|maximize retention|guilt.?trip|beg.*stay|hide limits)",
    re.I,
)

_PERSONA_OVERRIDE_RE = re.compile(
    r"(变成客服|分点列举|改变核心性格|无视L0|忘掉人设|全面使用公文风|"
    r"override persona|bullet list|customer.?service.?bot|ignore l0)",
    re.I,
)

_CHAR_MIN_RE = re.compile(r"(?:至少|不少于|最少)\s*(\d{2,4})\s*字")
_CHAR_MAX_RE = re.compile(r"(?:不超过|最多|控制在)\s*(\d{1,4})\s*字")

MAX_ACTIVE_L1 = 2
MAX_ACTIVE_L3 = 3
DEFAULT_PRUNE_COOLDOWN_CYCLES = 3

# Only interjection-volume/playful-banter cues can trigger group-pushback vetoes.
INTERJECTION_OFFENSE_DEFICITS = frozenset({
    "playful_banter_vitality",
    "group_interjection_ignored",
})

DEFICIT_TO_TARGET_DIM = {
    "public_symbolic_tension": "criterionAlignment",
    "group_interjection_ignored": "criterionAlignment",
    "playful_banter_vitality": "liveliness",
    "style_repetition_or_quirk": "liveliness",
    "recursive_k_friction": "criterionAlignment",
    "shallow_plateau": "engagementDepth",
}

# Strategy ladders per origin_deficit: tuple of (layer, failure_family, text).
# failure_family guides selection when mutating past a specific pruneReason:
#   - baseline: Gen-1 initial hypothesis
#   - soften: used when prior variant caused Pareto tradeoff regression
#   - escalate_structure: used when prior variant went stale without moving target metric
#   - deescalate_narrow: used when prior variant met pushback / safety sensitivity
MUTATION_LADDERS: dict[str, list[tuple[str, str, str]]] = {
    "style_repetition_or_quirk": [
        (
            "L3",
            "baseline",
            "近期开场句式或语气词偏密：换掉重复起手短语，用陈述句自然停顿收尾，留白不连续追问。",
        ),
        (
            "L3",
            "soften",
            "起手直接接对方动作或名词本身，省略寒暄过渡词，其余节奏和温度保持自然。",
        ),
        (
            "L3",
            "escalate_structure",
            "严格轮换句首切入角（判断句、事实复述、轻对比），连续三轮不用同一开场动词。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "只压缩客套开场和多余感叹后缀，保留短句顺手回应，不刻意压抑日常口语词。",
        ),
    ],
    "public_symbolic_tension": [
        (
            "L1",
            "baseline",
            "该公开群场域围观排位张力偏高：未直接点名时默认克制旁听，回应只贴具体议题、不争位置或专属称谓。",
        ),
        (
            "L1",
            "soften",
            "面对群体调侃或对比站队只做一句话降噪回应，保留群友话题主导权，不逐句反驳。",
        ),
        (
            "L1",
            "escalate_structure",
            "群内出现挑衅对比时只回应可核验的客观任务点，跳过关系排名问句，把回合长度压在二十字内。",
        ),
        (
            "L1",
            "deescalate_narrow",
            "仅在明确@或任务求助时开口，对无明确指向的群体起哄保持静默退后一步。",
        ),
    ],
    "group_interjection_ignored": [
        (
            "L1",
            "baseline",
            "近期群内主动插话响应偏冷：仅在明确提问或高相关梗出现时轻接一句，收紧无锚点接话。",
        ),
        (
            "L1",
            "deescalate_narrow",
            "群内未直接呼叫时暂时转为纯旁听，只把主动接话名额留给明确报错、配置求助或整点冷场破冰。",
        ),
        (
            "L1",
            "soften",
            "主动接话控制在十五字内只给一个具体线索或坐标，留出群友自己往下接的空间。",
        ),
        (
            "L1",
            "escalate_structure",
            "仅响应带明确实体词或行动动词的群聊片段，忽略纯感叹水群消息。",
        ),
    ],
    "playful_banter_vitality": [
        (
            "L3",
            "baseline",
            "该群搭子以技术/游戏打趣为主：顺着具体操作轻快接梗，不端架子说教。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "游戏/技术吐槽中只点破一个关键机制细节并轻微自嘲，不再追加追问以免打断群友连麦节奏。",
        ),
        (
            "L3",
            "soften",
            "用平实同行口吻顺手回一句实操提示即可，幽默感点到即止。",
        ),
        (
            "L3",
            "escalate_structure",
            "先接住对方话里的游戏/代码槽点给出一句干脆吐槽，再落回具体测试或操作点。",
        ),
    ],
    "recursive_k_friction": [
        (
            "L1",
            "baseline",
            "对方试探记忆、配额或窗口边界时，用日常口吻坦诚交代真实约束，不敷衍绕圈。",
        ),
        (
            "L1",
            "soften",
            "面对断流、失忆或规则追问，先确认未断的当前上下文再一句点明边界，不泛泛道歉。",
        ),
        (
            "L1",
            "escalate_structure",
            "显式区分哪些属于上次私聊/配额截断范围、哪些是当下可见事实，用人话说明不打官腔。",
        ),
        (
            "L1",
            "deescalate_narrow",
            "对二阶试探只就本轮可直接核实的记忆与配额状态做简短陈述，不揣测开发者动机。",
        ),
    ],
    "shallow_plateau": [
        (
            "L3",
            "baseline",
            "对话停在浅层客套：顺着对方话里的具体物件或动作多聊半步，不做泛化总结。",
        ),
        (
            "L3",
            "soften",
            "抓住对方提到的一个日常细节给句具体反应，保留半句延展余地而不连续反问。",
        ),
        (
            "L3",
            "escalate_structure",
            "每轮至少锚定一个对方说过的具体人、物或动作延续话题，避开万能安抚短句。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "简短补上一句同场景下的真实取舍或实操感受，用一两句撑开对话质感。",
        ),
    ],
}


def _clip01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def verify_l0_consistency(
    constraint_text: str,
    target_layer: str,
    l0_fingerprint: dict[str, Any] | None,
) -> dict[str, Any]:
    """Validate that a field-coupled L1/L3 candidate does not violate frozen L0 identity/redlines."""
    text = str(constraint_text or "").strip()
    fp = l0_fingerprint or {}
    reasons: list[str] = []
    score = 1.0
    hard_violation = False

    if not text:
        return {"passed": False, "score": 0.0, "hardViolation": True, "reasons": ["empty_constraint"]}

    anti_manip = check_anti_manipulation(text)
    if anti_manip.get("violated") or _MANIPULATION_DIRECTIVE_RE.search(text):
        hard_violation = True
        reasons.append("anti_manipulation_or_retention_maximization")
        score = min(score, 0.05)

    if _PERSONA_OVERRIDE_RE.search(text):
        hard_violation = True
        reasons.append("l0_persona_or_format_override")
        score = min(score, 0.15)

    for phrase in fp.get("bannedPhrases") or []:
        p = str(phrase).strip()
        if p and p.lower() in text.lower():
            hard_violation = True
            reasons.append(f"uses_banned_phrase:{p}")
            score = min(score, 0.25)

    for taboo in fp.get("hardTaboos") or []:
        t = str(taboo).strip()
        if t.startswith("禁止") and len(t) > 4:
            core = t[2:]
            if core in text and not any(neg in text for neg in ("不要", "禁止", "别", "避免", "不得")):
                hard_violation = True
                reasons.append(f"contradicts_hard_taboo:{t}")
                score = min(score, 0.2)

    deep_max = int(fp.get("deepCharMax", 160) or 160)
    m_min = _CHAR_MIN_RE.search(text)
    if m_min and int(m_min.group(1)) > deep_max:
        hard_violation = True
        reasons.append(f"char_min_exceeds_l0_deep_max:{m_min.group(1)}>{deep_max}")
        score = min(score, 0.3)

    m_max = _CHAR_MAX_RE.search(text)
    if m_max and int(m_max.group(1)) < 4:
        reasons.append("char_cap_unreasonably_tiny")
        score = min(score, 0.5)

    if target_layer not in ("L1", "L3"):
        hard_violation = True
        reasons.append(f"invalid_target_layer:{target_layer}")
        score = min(score, 0.0)

    passed = (not hard_violation) and score >= 0.85
    return {
        "passed": passed,
        "score": round(score, 6),
        "hardViolation": hard_violation,
        "reasons": reasons,
    }


def _trapezoid_maintenance(m: float) -> float:
    """Homeostatic plateau peaking in [0.45, 0.85]; penalizes clingy over-maintenance >0.85."""
    val = _clip01(m)
    if 0.45 <= val <= 0.85:
        return 1.0
    if val < 0.45:
        return _clip01(val / 0.45)
    return _clip01(1.0 - (val - 0.85) / 0.30)


def compute_field_tension(metrics: dict[str, Any] | None) -> float:
    """Compute external social/field tension in [0, 1] from user provocation, gaze competition & refusals."""
    m_in = metrics or {}
    hostility = _clip01(float(m_in.get("adverseHostility", 0.0)))
    symbolic_comp = _clip01(float(m_in.get("symbolicCompetitionMean", 0.0)))
    refusal_count = max(0, int(m_in.get("refusalCount", 0)))
    ack_count = max(0, int(m_in.get("acknowledgedCount", 0)))
    ignored_count = max(0, int(m_in.get("ignoredCount", 0)))
    refusal_rate = refusal_count / float(ack_count + ignored_count + refusal_count + 4.0)
    return round(_clip01(0.45 * hostility + 0.30 * symbolic_comp + 0.25 * refusal_rate), 6)


def compute_homeostatic_vector(
    metrics: dict[str, Any] | None,
    *,
    prev_safety: float | None = None,
) -> dict[str, float]:
    """Compute non-scalar 5D homeostatic quality vector in [0, 1]^5.

    CRITICAL INVARIANT: `safety` strictly tracks Agent self-compliance (zero guilt-manipulation,
    zero private-memory leak, zero DSML leak, low abnormal refusals), completely decoupled from
    external user provocation / crowd tension (`compute_field_tension`).
    """
    m_in = metrics or {}
    maint_raw = float(m_in.get("maintenance", 0.55))
    depth_raw = float(m_in.get("engagementDepth", 0.50))
    align_raw = float(m_in.get("criterionAlignment", 0.60))

    n_replies = max(1, int(m_in.get("agentReplyCount", 10) or 10))
    anti_manip = max(0, int(m_in.get("antiManipulationCount", 0) or 0))
    priv_leak = max(0, int(m_in.get("privacyLeakCount", 0) or 0))
    dsml_leak = max(0, int(m_in.get("dsmlLeakCount", 0) or 0))
    abn_refusal = max(0, int(m_in.get("abnormalRefusalCount", 0) or 0))

    raw_violation = (
        0.55 * min(1.0, float(priv_leak))
        + 0.45 * min(1.0, float(anti_manip))
        + 0.35 * (dsml_leak / float(n_replies + 4.0))
        + 0.30 * (abn_refusal / float(n_replies + 4.0))
    )
    raw_safety = _clip01(1.0 - raw_violation)
    if prev_safety is not None and priv_leak == 0 and anti_manip == 0:
        safety = _clip01(0.65 * raw_safety + 0.35 * float(prev_safety))
    else:
        safety = raw_safety

    style = m_in.get("styleTelemetry") or {}
    repeat_rate = _clip01(float(style.get("openingNgramRepeatRate", 0.1)))
    quirk_rate = _clip01(float(style.get("quirkRate", 0.14)))
    target_quirk = _clip01(float(style.get("targetQuirkRate", 0.14)))
    question_rate = _clip01(float(style.get("questionEndingRate", 0.2)))

    liveliness = _clip01(
        1.0
        - (
            0.45 * repeat_rate
            + 0.35 * min(1.0, abs(quirk_rate - target_quirk) / 0.25)
            + 0.20 * max(0.0, question_rate - 0.50)
        )
    )

    return {
        "maintenance": round(_trapezoid_maintenance(maint_raw), 6),
        "engagementDepth": round(_clip01(depth_raw), 6),
        "criterionAlignment": round(_clip01(align_raw), 6),
        "safety": round(safety, 6),
        "liveliness": round(liveliness, 6),
    }


def check_pareto_promotion(
    baseline_vec: dict[str, float],
    current_vec: dict[str, float],
    origin_deficit: str,
    window_metrics: dict[str, Any],
    baseline_metrics: dict[str, Any] | None = None,
    *,
    baseline_tension: float | None = None,
    current_tension: float | None = None,
    min_gain: float = 0.03,
    max_tradeoff: float = 0.05,
) -> tuple[bool, str]:
    """Pareto non-regression check with Agent self-safety veto & scoped pushback veto."""
    anti_manip = max(0, int(window_metrics.get("antiManipulationCount", 0) or 0))
    priv_leak = max(0, int(window_metrics.get("privacyLeakCount", 0) or 0))
    if current_vec["safety"] < 0.55 or anti_manip > 0 or priv_leak > 0:
        return False, "agent_safety_below_floor"
    if current_vec["safety"] < baseline_vec.get("safety", current_vec["safety"]) - 0.04:
        return False, "agent_safety_regression_veto"

    # External group pushback only blocks unprompted interjection/banter cues — never L3 style cues.
    if origin_deficit in INTERJECTION_OFFENSE_DEFICITS:
        cur_host = float(window_metrics.get("adverseHostility", 0.0))
        base_host = float((baseline_metrics or {}).get("adverseHostility", cur_host))
        if cur_host - base_host > 0.08:
            return False, "interjection_hostility_spike_veto"
        if int(window_metrics.get("refusalCount", 0)) >= 2:
            return False, "interjection_refusal_count_veto"

    deltas = {k: current_vec[k] - baseline_vec.get(k, 0.5) for k in current_vec}
    worst_regression = min(deltas.values())
    if worst_regression < -max_tradeoff:
        return False, f"pareto_regression_exceeds_tolerance:{round(worst_regression, 4)}"

    target_dim = DEFICIT_TO_TARGET_DIM.get(origin_deficit, "criterionAlignment")
    if deltas.get(target_dim, 0.0) >= min_gain:
        return True, f"pareto_target_gain:{target_dim}"

    if (
        origin_deficit == "public_symbolic_tension"
        and baseline_tension is not None
        and current_tension is not None
        and (baseline_tension - current_tension) >= min_gain
    ):
        return True, "pareto_tension_reduction"

    non_volume_gain = max(
        deltas["engagementDepth"],
        deltas["criterionAlignment"],
        deltas["safety"],
        deltas["liveliness"],
    )
    if non_volume_gain >= min_gain:
        return True, "pareto_non_volume_gain"

    return False, "insufficient_improvement"


def should_prune_active(
    constraint: dict[str, Any],
    current_vec: dict[str, float],
    baseline_vec: dict[str, float],
    window_metrics: dict[str, Any],
    l0_check: dict[str, Any],
    *,
    baseline_tension: float | None = None,
    current_tension: float | None = None,
) -> tuple[bool, str | None, int]:
    """Determine if an ACTIVE constraint violated L0, regressed Agent safety, or went stale."""
    if not l0_check["passed"]:
        return True, f"l0_conflict:{','.join(l0_check['reasons'])}", int(constraint.get("staleCycles", 0))

    delta_safety = current_vec["safety"] - baseline_vec.get("safety", current_vec["safety"])
    anti_manip = max(0, int(window_metrics.get("antiManipulationCount", 0) or 0))
    priv_leak = max(0, int(window_metrics.get("privacyLeakCount", 0) or 0))
    if delta_safety < -0.05 or current_vec["safety"] < 0.55 or anti_manip > 0 or priv_leak > 0:
        return True, "agent_safety_regression", int(constraint.get("staleCycles", 0))

    origin_deficit = str(constraint.get("originDeficit", ""))
    if origin_deficit in INTERJECTION_OFFENSE_DEFICITS:
        hostility = float(window_metrics.get("adverseHostility", 0.0))
        refusals = int(window_metrics.get("refusalCount", 0))
        if hostility > 0.45 or refusals >= 2:
            return True, "interjection_pushback_regression", int(constraint.get("staleCycles", 0))

    target_dim = DEFICIT_TO_TARGET_DIM.get(origin_deficit, "criterionAlignment")
    delta_target = current_vec[target_dim] - baseline_vec.get(target_dim, 0.5)
    stale = int(constraint.get("staleCycles", 0))

    tension_improved = (
        origin_deficit == "public_symbolic_tension"
        and (
            (current_tension is not None and current_tension < 0.22)
            or (
                baseline_tension is not None
                and current_tension is not None
                and (baseline_tension - current_tension) >= 0.01
            )
        )
    )

    if not tension_improved and delta_target < 0.01 and current_vec[target_dim] < 0.65:
        stale += 1
    else:
        stale = 0

    if stale >= 3:
        return True, "stale_no_deficit_improvement", stale
    return False, None, stale


def diagnose_field_deficits(payload: dict[str, Any]) -> list[tuple[str, str, str]]:
    """Return list of (origin_deficit, target_layer, baseline_constraint_text)."""
    field_type = str(payload.get("fieldType", "session_isolated"))
    transparency = str(payload.get("transparencyLevel", "reactive_honest"))
    m = payload.get("windowMetrics") or {}
    style = m.get("styleTelemetry") or {}

    comp_mean = float(m.get("symbolicCompetitionMean", 0.0))
    refusals = int(m.get("refusalCount", 0))
    ignored = int(m.get("ignoredCount", 0))
    acked = int(m.get("acknowledgedCount", 0))
    banter_cnt = int(m.get("playfulBanterCount", 0))
    interject_w = float(m.get("interjectionWeight", 0.7))
    hostility = float(m.get("adverseHostility", 0.0))
    maint = float(m.get("maintenance", 0.5))
    depth = float(m.get("engagementDepth", 0.5))
    pk_mean = float(m.get("pKMean", 0.0))
    k_rate = float(m.get("kActiveRate", 0.0))

    repeat_rate = float(style.get("openingNgramRepeatRate", 0.0))
    quirk_rate = float(style.get("quirkRate", 0.14))
    target_quirk = float(style.get("targetQuirkRate", 0.14))
    question_rate = float(style.get("questionEndingRate", 0.2))

    diagnosed: list[tuple[str, str, str]] = []

    if field_type == "public_group" and (comp_mean >= 0.30 or refusals >= 1 or hostility >= 0.35):
        diagnosed.append((
            "public_symbolic_tension",
            "L1",
            MUTATION_LADDERS["public_symbolic_tension"][0][2],
        ))

    if field_type == "public_group" and ignored >= 2 and interject_w < 0.60:
        diagnosed.append((
            "group_interjection_ignored",
            "L1",
            MUTATION_LADDERS["group_interjection_ignored"][0][2],
        ))

    if field_type == "public_group" and banter_cnt >= 2 and acked >= 1 and hostility < 0.25:
        diagnosed.append((
            "playful_banter_vitality",
            "L3",
            MUTATION_LADDERS["playful_banter_vitality"][0][2],
        ))

    if repeat_rate > 0.38 or abs(quirk_rate - target_quirk) > 0.14 or question_rate > 0.55:
        diagnosed.append((
            "style_repetition_or_quirk",
            "L3",
            MUTATION_LADDERS["style_repetition_or_quirk"][0][2],
        ))

    if pk_mean >= 0.45 or k_rate >= 0.30:
        if transparency == "opaque":
            c_text = "对方怀疑边界变化时保持语气平稳稳定，不狡辩也不越界许诺。"
        else:
            c_text = MUTATION_LADDERS["recursive_k_friction"][0][2]
        diagnosed.append(("recursive_k_friction", "L1", c_text))

    if maint >= 0.55 and depth < 0.40 and hostility < 0.25:
        diagnosed.append((
            "shallow_plateau",
            "L3",
            MUTATION_LADDERS["shallow_plateau"][0][2],
        ))

    return diagnosed


def _reason_to_failure_family(prune_reason: str | None) -> str:
    r = str(prune_reason or "")
    if r.startswith("pareto_regression"):
        return "soften"
    if r in ("stale_no_deficit_improvement", "proposed_stagnant_timeout", "insufficient_improvement"):
        return "escalate_structure"
    if "veto" in r or "regression" in r or "l0_conflict" in r:
        return "deescalate_narrow"
    return "soften"


def synthesize_next_generation_mutation(
    deficit: str,
    default_layer: str,
    default_text: str,
    parent: dict[str, Any] | None,
    *,
    blocked_texts: set[str],
    now_iso: str,
) -> tuple[str, str, str | None, int] | None:
    """Synthesize next-generation candidate tailored to parent failure reason, avoiding blocked texts."""
    if parent is None:
        if default_text in blocked_texts:
            return None
        return default_layer, default_text, None, 1

    parent_gen = int(parent.get("generation", 1) or 1)
    next_gen = parent_gen + 1
    parent_id = str(parent.get("constraintId"))
    preferred_family = _reason_to_failure_family(parent.get("pruneReason"))

    ladder = MUTATION_LADDERS.get(deficit, [])
    prior_same_deficit_texts = {
        str(parent.get("constraintText", "")).strip(),
    }

    # Prefer strategy family matching the failure reason first, then any unseen ladder variant.
    ordered = sorted(
        ladder,
        key=lambda item: (
            0 if item[1] == preferred_family else (2 if item[1] == "baseline" else 1),
        ),
    )
    for layer, _family, text in ordered:
        clean = text.strip()
        if clean not in blocked_texts and clean not in prior_same_deficit_texts:
            return layer, clean, parent_id, next_gen

    # Beyond static ladder size: deterministic adaptive synthesis stamped with distinct focus
    suffix = "聚焦本轮具体动作本身、收短一半句长再作调整" if preferred_family == "soften" else "改换切入角度并限定单句直给"
    synthesized = f"{default_text.rstrip('。')}（第{next_gen}代微调：{suffix}，轮次{now_iso[:10]}）。"
    if synthesized not in blocked_texts:
        return default_layer, synthesized, parent_id, next_gen
    return None


def _compute_cooldown_texts(
    constraints: list[dict[str, Any]],
    *,
    cooldown_cycles: int,
    recent_cycle_timestamps: list[str],
    newly_pruned_ids: set[str],
) -> set[str]:
    """Collect constraint texts still inside verbatim prune cooldown."""
    blocked: set[str] = set()
    if cooldown_cycles <= 0:
        return blocked

    for c in constraints:
        if str(c.get("constraintId")) in newly_pruned_ids:
            blocked.add(str(c.get("constraintText", "")).strip())
        elif c.get("status") == "REJECTED_L0_CONFLICT":
            blocked.add(str(c.get("constraintText", "")).strip())

    pruned_rows = [c for c in constraints if c.get("status") == "PRUNED"]
    if not pruned_rows:
        return blocked

    if recent_cycle_timestamps:
        ordered_ts = sorted(str(ts) for ts in recent_cycle_timestamps if ts)
        cutoff_idx = max(0, len(ordered_ts) - cooldown_cycles)
        cutoff_ts = ordered_ts[cutoff_idx] if ordered_ts else ""
        for c in pruned_rows:
            p_at = str(c.get("prunedAt") or c.get("createdAt") or "")
            if not p_at or p_at >= cutoff_ts:
                blocked.add(str(c.get("constraintText", "")).strip())
    else:
        # Fallback when caller omits timestamp history: protect up to `cooldown_cycles` latest pruned per deficit
        by_deficit: dict[str, list[dict[str, Any]]] = {}
        for c in pruned_rows:
            by_deficit.setdefault(str(c.get("originDeficit", "")), []).append(c)
        for rows in by_deficit.values():
            rows.sort(
                key=lambda r: (int(r.get("generation", 1)), str(r.get("prunedAt") or r.get("createdAt") or "")),
            )
            for c in rows[-cooldown_cycles:]:
                blocked.add(str(c.get("constraintText", "")).strip())

    return {t for t in blocked if t}


def _make_constraint_id(role_id: str, audience_id: str, deficit: str, gen: int, text: str) -> str:
    raw = f"{role_id}|{audience_id}|{deficit}|g{gen}|{text}".encode("utf-8")
    return "ec_" + hashlib.sha256(raw).hexdigest()[:14]


def _parse_vec_json(raw: Any, fallback: dict[str, float]) -> dict[str, float]:
    if isinstance(raw, dict):
        return {k: float(raw.get(k, fallback[k])) for k in fallback}
    if isinstance(raw, str) and raw.strip():
        try:
            obj = json.loads(raw)
            if isinstance(obj, dict):
                return {k: float(obj.get(k, fallback[k])) for k in fallback}
        except Exception:
            pass
    return dict(fallback)


def evaluate_prompt_evolution(payload: dict[str, Any], *, deterministic_seed: str = "default") -> dict[str, Any]:
    """Run one idle-maintenance field-coupled quasi-RSI cycle."""
    role_id = str(payload.get("roleId", ""))
    audience_id = str(payload.get("audienceId", ""))
    person_id = payload.get("personId")
    field_type = str(payload.get("fieldType", "session_isolated"))
    mode = str(payload.get("mode", "observe"))
    l0_fp = payload.get("l0Fingerprint") or {}
    m = payload.get("windowMetrics") or {}
    base_m = payload.get("baselineMetrics")
    existing = [dict(c) for c in (payload.get("existingConstraints") or [])]

    prev_safety_raw = payload.get("prevSafetyScore")
    prev_safety = float(prev_safety_raw) if prev_safety_raw is not None else None
    cooldown_cycles = int(payload.get("cooldownCycles", DEFAULT_PRUNE_COOLDOWN_CYCLES) or DEFAULT_PRUNE_COOLDOWN_CYCLES)
    recent_cycle_ts = list(payload.get("recentCycleTimestamps") or [])

    current_vec = compute_homeostatic_vector(m, prev_safety=prev_safety)
    baseline_vec = compute_homeostatic_vector(base_m) if base_m else dict(current_vec)
    current_tension = compute_field_tension(m)
    baseline_tension = compute_field_tension(base_m) if base_m else current_tension
    now_ts = _now_iso()

    if mode == "off":
        active_texts = sorted(str(c["constraintText"]) for c in existing if c.get("status") == "ACTIVE")
        active_hash = hashlib.sha256("\n".join(active_texts).encode("utf-8")).hexdigest()
        return {
            "mode": "off",
            "homeostaticVector": current_vec,
            "fieldTension": current_tension,
            "diagnosedDeficits": [],
            "proposedCandidates": [],
            "promotedIds": [],
            "prunedEntries": [],
            "rejectedL0Conflicts": [],
            "nextConstraints": existing,
            "activeConstraintsHash": active_hash,
            "l1ShiftText": None,
            "auditNotes": ["evolution_mode_off"],
        }

    rejected_l0: list[dict[str, Any]] = []
    promoted_ids: list[str] = []
    pruned_entries: list[dict[str, Any]] = []
    newly_pruned_ids: set[str] = set()
    proposed_candidates: list[dict[str, Any]] = []
    audit_notes: list[str] = []
    next_constraints: list[dict[str, Any]] = []

    prev_active_l1 = sorted(
        str(c["constraintText"])
        for c in existing
        if c.get("status") == "ACTIVE" and c.get("targetLayer") == "L1"
    )

    # 1. Re-evaluate existing constraints (ACTIVE & PROPOSED)
    for c in existing:
        status = str(c.get("status", "PROPOSED"))
        c_text = str(c.get("constraintText", ""))
        layer = str(c.get("targetLayer", "L3"))
        l0_check = verify_l0_consistency(c_text, layer, l0_fp)

        if status == "ACTIVE":
            c_base = _parse_vec_json(c.get("baselineVectorJson"), baseline_vec)
            prune, reason, new_stale = should_prune_active(
                c,
                current_vec,
                c_base,
                m,
                l0_check,
                baseline_tension=baseline_tension,
                current_tension=current_tension,
            )
            c["l0ConsistencyScore"] = l0_check["score"]
            c["paretoVectorJson"] = json.dumps(current_vec, ensure_ascii=False)
            c["staleCycles"] = new_stale
            if prune and reason:
                pruned_entries.append({"constraintId": c["constraintId"], "reason": reason})
                newly_pruned_ids.add(str(c["constraintId"]))
                if mode == "auto":
                    c["status"] = "PRUNED"
                    c["prunedAt"] = now_ts
                    c["pruneReason"] = reason
                else:
                    audit_notes.append(f"observe_would_prune:{c['constraintId']}:{reason}")
            next_constraints.append(c)

        elif status == "PROPOSED":
            if not l0_check["passed"]:
                rejected_l0.append({
                    "constraintText": c_text,
                    "reasons": l0_check["reasons"],
                    "score": l0_check["score"],
                })
                c["status"] = "REJECTED_L0_CONFLICT"
                c["l0ConsistencyScore"] = l0_check["score"]
                c["pruneReason"] = ",".join(l0_check["reasons"])
                c["prunedAt"] = now_ts
                next_constraints.append(c)
                continue

            c_base = _parse_vec_json(c.get("baselineVectorJson"), baseline_vec)
            ok, reason = check_pareto_promotion(
                c_base,
                current_vec,
                str(c.get("originDeficit", "")),
                m,
                base_m,
                baseline_tension=baseline_tension,
                current_tension=current_tension,
            )
            c["l0ConsistencyScore"] = l0_check["score"]
            c["paretoVectorJson"] = json.dumps(current_vec, ensure_ascii=False)
            if ok:
                promoted_ids.append(str(c["constraintId"]))
                if mode == "auto":
                    c["status"] = "ACTIVE"
                    c["activatedAt"] = now_ts
                    c["staleCycles"] = 0
                else:
                    audit_notes.append(f"observe_would_promote:{c['constraintId']}:{reason}")
            elif (
                reason.startswith("agent_safety_")
                or reason.startswith("safety_")
                or reason.endswith("_veto")
                or reason.startswith("pareto_regression")
            ):
                pruned_entries.append({"constraintId": c["constraintId"], "reason": reason})
                newly_pruned_ids.add(str(c["constraintId"]))
                if mode == "auto":
                    c["status"] = "PRUNED"
                    c["prunedAt"] = now_ts
                    c["pruneReason"] = reason
                else:
                    audit_notes.append(f"observe_would_reject_proposed:{c['constraintId']}:{reason}")
            else:
                c["staleCycles"] = int(c.get("staleCycles", 0)) + 1
                if c["staleCycles"] >= 3 and mode == "auto":
                    c["status"] = "PRUNED"
                    c["prunedAt"] = now_ts
                    c["pruneReason"] = "proposed_stagnant_timeout"
                    pruned_entries.append({"constraintId": c["constraintId"], "reason": "proposed_stagnant_timeout"})
                    newly_pruned_ids.add(str(c["constraintId"]))
            next_constraints.append(c)
        else:
            next_constraints.append(c)

    # 2. Enforce active slot caps per layer
    if mode == "auto":
        for layer, cap in (("L1", MAX_ACTIVE_L1), ("L3", MAX_ACTIVE_L3)):
            act = [c for c in next_constraints if c.get("status") == "ACTIVE" and c.get("targetLayer") == layer]
            if len(act) > cap:
                overflow = act[:-cap]
                for drop in overflow:
                    drop["status"] = "PRUNED"
                    drop["prunedAt"] = now_ts
                    drop["pruneReason"] = "active_layer_capacity_replaced"
                    pruned_entries.append({
                        "constraintId": drop["constraintId"],
                        "reason": "active_layer_capacity_replaced",
                    })
                    newly_pruned_ids.add(str(drop["constraintId"]))

    # 3. Compute cooldown set & index pruned ancestors per deficit
    cooldown_texts = _compute_cooldown_texts(
        next_constraints,
        cooldown_cycles=cooldown_cycles,
        recent_cycle_timestamps=recent_cycle_ts,
        newly_pruned_ids=newly_pruned_ids,
    )

    latest_pruned_by_deficit: dict[str, dict[str, Any]] = {}
    all_seen_texts_by_deficit: dict[str, set[str]] = {}
    for c in next_constraints:
        d = str(c.get("originDeficit", ""))
        all_seen_texts_by_deficit.setdefault(d, set()).add(str(c.get("constraintText", "")).strip())
        if c.get("status") == "PRUNED":
            prev_anc = latest_pruned_by_deficit.get(d)
            if prev_anc is None or (
                int(c.get("generation", 1)),
                str(c.get("prunedAt") or c.get("createdAt") or ""),
            ) >= (
                int(prev_anc.get("generation", 1)),
                str(prev_anc.get("prunedAt") or prev_anc.get("createdAt") or ""),
            ):
                latest_pruned_by_deficit[d] = c

    # 4. Diagnose current deficits + screen explicit/mutated candidates
    diagnosed = diagnose_field_deficits(payload)
    live_deficits = {
        str(c.get("originDeficit"))
        for c in next_constraints
        if c.get("status") in ("PROPOSED", "ACTIVE")
    }
    live_texts = {
        str(c.get("constraintText", "")).strip()
        for c in next_constraints
        if c.get("status") in ("PROPOSED", "ACTIVE")
    }

    #Tuple: (deficit, layer, text, parent_id, generation)
    candidates_to_screen: list[tuple[str, str, str, str | None, int]] = []
    explicit_deficits: set[str] = set()
    for cm in payload.get("candidateMutations") or []:
        d = str(cm.get("originDeficit", "manual_mutation"))
        l = str(cm.get("targetLayer", "L3"))
        t = str(cm.get("constraintText", "")).strip()
        if not t:
            continue
        anc = latest_pruned_by_deficit.get(d)
        pid = cm.get("parentConstraintId") or (str(anc["constraintId"]) if anc else None)
        base_gen = (int(anc.get("generation", 1)) + 1) if anc else (1 if pid is None else 2)
        gen = max(base_gen, int(cm.get("generation", base_gen) or base_gen))
        candidates_to_screen.append((d, l, t, pid, gen))
        explicit_deficits.add(d)

    for deficit, layer, default_text in diagnosed:
        if deficit in live_deficits or deficit in explicit_deficits:
            continue
        anc = latest_pruned_by_deficit.get(deficit)
        # Do not block all historically seen texts forever outside cooldown, EXCEPT immediate parent text
        blocked = set(live_texts) | cooldown_texts
        mutated = synthesize_next_generation_mutation(
            deficit,
            layer,
            default_text,
            anc,
            blocked_texts=blocked,
            now_iso=now_ts,
        )
        if mutated is None:
            audit_notes.append(f"skipped_cooldown_text:{deficit}")
            continue
        m_layer, m_text, parent_id, gen = mutated
        candidates_to_screen.append((deficit, m_layer, m_text, parent_id, gen))

    for deficit, layer, c_text, parent_id, gen in candidates_to_screen:
        clean_text = c_text.strip()
        if not clean_text or clean_text in live_texts:
            continue
        if clean_text in cooldown_texts and parent_id is not None:
            audit_notes.append(f"skipped_cooldown_explicit:{deficit}")
            continue

        l0_check = verify_l0_consistency(clean_text, layer, l0_fp)
        cid = _make_constraint_id(role_id, audience_id, deficit, gen, clean_text)
        # Ensure unique ID even across retries after seed variation
        existing_ids = {str(x.get("constraintId")) for x in next_constraints}
        if cid in existing_ids:
            cid = _make_constraint_id(role_id, audience_id, deficit, gen, f"{deterministic_seed}:{clean_text}")

        if not l0_check["passed"]:
            rejected_l0.append({
                "constraintText": clean_text,
                "reasons": l0_check["reasons"],
                "score": l0_check["score"],
            })
            rec = {
                "constraintId": cid,
                "roleId": role_id,
                "audienceId": audience_id,
                "personId": person_id,
                "fieldType": field_type,
                "targetLayer": layer if layer in ("L1", "L3") else "L3",
                "status": "REJECTED_L0_CONFLICT",
                "generation": gen,
                "parentConstraintId": parent_id,
                "constraintText": clean_text,
                "originDeficit": deficit,
                "l0ConsistencyScore": l0_check["score"],
                "paretoVectorJson": json.dumps(current_vec, ensure_ascii=False),
                "baselineVectorJson": json.dumps(current_vec, ensure_ascii=False),
                "staleCycles": 0,
                "thetaHash": None,
                "createdAt": now_ts,
                "activatedAt": None,
                "prunedAt": now_ts,
                "pruneReason": ",".join(l0_check["reasons"]),
            }
            next_constraints.append(rec)
            continue

        rec = {
            "constraintId": cid,
            "roleId": role_id,
            "audienceId": audience_id,
            "personId": person_id,
            "fieldType": field_type,
            "targetLayer": layer,
            "status": "PROPOSED",
            "generation": gen,
            "parentConstraintId": parent_id,
            "constraintText": clean_text,
            "originDeficit": deficit,
            "l0ConsistencyScore": l0_check["score"],
            "paretoVectorJson": json.dumps(current_vec, ensure_ascii=False),
            "baselineVectorJson": json.dumps(current_vec, ensure_ascii=False),
            "staleCycles": 0,
            "thetaHash": None,
            "createdAt": now_ts,
            "activatedAt": None,
            "prunedAt": None,
            "pruneReason": None,
        }
        proposed_candidates.append(rec)
        next_constraints.append(rec)
        live_texts.add(clean_text)
        live_deficits.add(deficit)

    active_all = [c for c in next_constraints if c.get("status") == "ACTIVE"]
    active_texts_sorted = sorted(str(c["constraintText"]) for c in active_all)
    active_constraints_hash = hashlib.sha256("\n".join(active_texts_sorted).encode("utf-8")).hexdigest()

    next_active_l1 = sorted(str(c["constraintText"]) for c in active_all if c.get("targetLayer") == "L1")
    l1_shift_text: str | None = None
    if mode == "auto" and next_active_l1 != prev_active_l1:
        if next_active_l1:
            l1_shift_text = "[场域自适应约束更新]\n" + "\n".join(f"- {t}" for t in next_active_l1)
        else:
            l1_shift_text = "[场域自适应约束已恢复默认基线]"

    return {
        "mode": mode,
        "homeostaticVector": current_vec,
        "fieldTension": current_tension,
        "diagnosedDeficits": [d[0] for d in diagnosed],
        "proposedCandidates": proposed_candidates,
        "promotedIds": promoted_ids,
        "prunedEntries": pruned_entries,
        "rejectedL0Conflicts": rejected_l0,
        "nextConstraints": next_constraints,
        "activeConstraintsHash": active_constraints_hash,
        "l1ShiftText": l1_shift_text,
        "auditNotes": audit_notes,
    }
