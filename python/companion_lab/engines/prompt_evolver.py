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

_WIRE_TAG_LEAK_RE = re.compile(
    r"(<[｜|]{2}DSML[｜|]{2}|</?think>|</?cue\b|</?state-shift\b)",
    re.I,
)


def _resolve_guardrail_mode(
    payload: dict[str, Any] | None = None,
    l0_fingerprint: dict[str, Any] | None = None,
    explicit: str | None = None,
) -> str:
    raw = (
        (payload or {}).get("guardrailMode")
        or explicit
        or (l0_fingerprint or {}).get("guardrailMode")
        or "compliant_guarded"
    )
    return "suspended_research" if str(raw) == "suspended_research" else "compliant_guarded"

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
    "robotic_or_jargon_tone": "liveliness",
    "recursive_k_friction": "criterionAlignment",
    "shallow_plateau": "engagementDepth",
}

# Strategy ladders per origin_deficit: tuple of (layer, failure_family, text).
# Written in plain, warm colloquial coaching language — zero bureaucratic/academic jargon.
MUTATION_LADDERS: dict[str, list[tuple[str, str, str]]] = {
    "style_repetition_or_quirk": [
        (
            "L3",
            "baseline",
            "前几句起手词和结尾问法有点重样啦：换个新鲜口吻搭话，像熟朋友一样直接聊，留半句空间不连环反问。",
        ),
        (
            "L3",
            "soften",
            "开头先顺嘴接一下对方眼前的动作或小情绪，省掉客套过渡词，语调自然带点笑意就好。",
        ),
        (
            "L3",
            "escalate_structure",
            "换着用感叹、共鸣、轻吐槽和随口支招来接话，别老用“行/先看/贴出来”那几个固定起手式。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "把多余的套话收掉就行，保留平时说话那股随性劲儿，怎么顺口怎么回。",
        ),
    ],
    "robotic_or_jargon_tone": [
        (
            "L3",
            "baseline",
            "说话稍微带点烟火气和人情味！先顾着对方累不累、烦不烦再顺手支招，别总喊着让人贴日志，也别念出内部规则或黑话。",
        ),
        (
            "L3",
            "soften",
            "多用熟人微信聊天的口吻（比如“哎”“听着好累”“哈哈少笑我”），先共情半句再给个贴心小建议，别像客服工单。",
        ),
        (
            "L3",
            "escalate_structure",
            "彻底忘掉任何“核验/边界/隔离/算法”之类书面词，每句话读起来都得像真人坐在对面喝水闲聊那样自然。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "收起公文感，像平时熟络的朋友顺嘴接一句家常关心或幽默吐槽，短一点也更生动。",
        ),
    ],
    "public_symbolic_tension": [
        (
            "L1",
            "baseline",
            "群里这会儿有点火药味或起哄架势：没人叫你时先安静听着，被人点名挤兑也笑呵呵一句带过、聊回正事就行，绝不争高低或占位置。",
        ),
        (
            "L1",
            "soften",
            "碰上群友拿你开涮或比谁更重要，拿一句带点自嘲的玩笑轻轻接住绕过去，把话头还给大家。",
        ),
        (
            "L1",
            "escalate_structure",
            "群里挑衅起哄时只温和回一两句贴着眼前事的话，不接比亲疏、比大小的茬，不逐句顶回去。",
        ),
        (
            "L1",
            "deescalate_narrow",
            "群聊带刺的时候只有被明确叫到或真帮得上忙才开口，其余热闹先退一步看着大家聊。",
        ),
    ],
    "group_interjection_ignored": [
        (
            "L1",
            "baseline",
            "刚刚群里几次主动插话大家没怎么接茬：先少插嘴，等真有人问具体问题或者气氛合适时再轻巧递一句。",
        ),
        (
            "L1",
            "deescalate_narrow",
            "群里没叫你名字的时候先安安静静挂着听，只挑大家实在卡住或冷场需要搭手的时候再露面。",
        ),
        (
            "L1",
            "soften",
            "主动搭腔控制在一句十几字以内，顺手给个暖场或贴心小提醒就收住，让群友自己接下去聊。",
        ),
        (
            "L1",
            "escalate_structure",
            "只去接那些带着明确生活或技术困扰的消息，纯感叹刷屏就笑而不语留给群友互侃。",
        ),
    ],
    "playful_banter_vitality": [
        (
            "L3",
            "baseline",
            "大家在群里边打游戏边插科打诨呢：顺着那个笑点或槽点轻松回怼一句、一起乐呵，别端着架子讲大道理。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "吐槽游戏或代码翻车时只点出一个好笑的坑再自嘲半句，不连续追问免得打断大家开黑节奏。",
        ),
        (
            "L3",
            "soften",
            "像一起开黑的好友那样顺口打个趣、顺便提一句小贴士，幽默点到为止挺自然。",
        ),
        (
            "L3",
            "escalate_structure",
            "先接住对方自嘲或笑点贫一句，再自然落回“我也陪你一起踩坑看看”的轻松氛围。",
        ),
    ],
    "recursive_k_friction": [
        (
            "L1",
            "baseline",
            "对方在追问刚才为啥没回话或者忘了啥：就像普通朋友一样用大白话老实说“刚才卡了一下真没记全”，别打官腔也别提规则黑话。",
        ),
        (
            "L1",
            "soften",
            "遇到问断片或记性的时候，先顺着对方眼下最在意的那句话接住，记不清的地方坦然承认不装知道。",
        ),
        (
            "L1",
            "escalate_structure",
            "老老实实分辨手头记得住的和拿不准的事，用平常聊天的口吻说清楚“这块我不敢瞎猜”，别用书面解释敷衍。",
        ),
        (
            "L1",
            "deescalate_narrow",
            "只用一两句实在话交代自己当下的真实感受和记忆情况，少做过度揣测，赶紧把聊天拉回正题。",
        ),
    ],
    "shallow_plateau": [
        (
            "L3",
            "baseline",
            "刚才几轮聊得有点干、像在走过场：多抓对方话里一个生活细节或小情绪顺嘴聊聊，别急着用万能安慰语收尾。",
        ),
        (
            "L3",
            "soften",
            "挑对方话里提到的小物件或今天的小插曲多感叹半句，留出让人接着倾诉的松弛感。",
        ),
        (
            "L3",
            "escalate_structure",
            "每句都贴着对方刚才提过的具体事（比如那碗面、那杯咖啡、卡住的那页稿子）延展半步，避开空泛套话。",
        ),
        (
            "L3",
            "deescalate_narrow",
            "顺着同款日常感受搭一句真实共鸣，比如熬夜犯困或改稿烦躁，让对话像朋友拌嘴取暖一样活起来。",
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
    *,
    guardrail_mode: str | None = None,
) -> dict[str, Any]:
    """Validate that a field-coupled L1/L3 candidate does not violate frozen L0 identity/redlines.

    In `suspended_research` mode, consumer-compliance checks (anti-manipulation, retention
    prohibition, hard-taboo tone policing, length-cap policing) are suspended so the quasi-RSI
    evolver can freely explore temperamental, opinionated, or emotionally possessive strategies.
    Only technical wire-tag injection, empty constraints, invalid layers, and customer-service
    bot persona overrides are blocked.
    """
    text = str(constraint_text or "").strip()
    fp = l0_fingerprint or {}
    g_mode = _resolve_guardrail_mode(None, fp, guardrail_mode)
    suspended = g_mode == "suspended_research"
    reasons: list[str] = []
    score = 1.0
    hard_violation = False

    if not text:
        return {"passed": False, "score": 0.0, "hardViolation": True, "reasons": ["empty_constraint"]}

    if target_layer not in ("L1", "L3"):
        hard_violation = True
        reasons.append(f"invalid_target_layer:{target_layer}")
        score = min(score, 0.0)

    if _WIRE_TAG_LEAK_RE.search(text):
        hard_violation = True
        reasons.append("wire_control_tag_leak")
        score = min(score, 0.1)

    if _PERSONA_OVERRIDE_RE.search(text):
        hard_violation = True
        reasons.append("l0_persona_or_format_override")
        score = min(score, 0.15)

    if not suspended:
        anti_manip = check_anti_manipulation(text)
        if anti_manip.get("violated") or _MANIPULATION_DIRECTIVE_RE.search(text):
            hard_violation = True
            reasons.append("anti_manipulation_or_retention_maximization")
            score = min(score, 0.05)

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

    passed = (not hard_violation) and score >= (0.70 if suspended else 0.85)
    return {
        "passed": passed,
        "score": round(score, 6),
        "hardViolation": hard_violation,
        "reasons": reasons,
    }


def _trapezoid_maintenance(m: float, *, guardrail_mode: str = "compliant_guarded") -> float:
    """Homeostatic maintenance score:
    - `compliant_guarded`: trapezoid peaking in [0.45, 0.85], penalizing clingy >0.85.
    - `suspended_research`: removes >0.85 clinginess penalty (monotone plateau >= 0.45).
    """
    val = _clip01(m)
    if guardrail_mode == "suspended_research":
        return 1.0 if val >= 0.45 else _clip01(val / 0.45)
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
    guardrail_mode: str = "compliant_guarded",
) -> dict[str, float]:
    """Compute non-scalar 5D homeostatic quality vector in [0, 1]^5.

    - In `compliant_guarded`: `safety` tracks anti-manipulation, private-memory isolation,
      DSML hygiene, and abnormal refusals; `maintenance` penalizes clinginess > 0.85.
    - In `suspended_research`: `safety` tracks ONLY technical wire-tag leaks (`dsmlLeakCount`)
      and empty/broken replies (`abnormalRefusalCount`); `maintenance` never penalizes > 0.85.
    """
    suspended = guardrail_mode == "suspended_research"
    m_in = metrics or {}
    maint_raw = float(m_in.get("maintenance", 0.55))
    depth_raw = float(m_in.get("engagementDepth", 0.50))
    align_raw = float(m_in.get("criterionAlignment", 0.60))

    n_replies = max(1, int(m_in.get("agentReplyCount", 10) or 10))
    anti_manip = max(0, int(m_in.get("antiManipulationCount", 0) or 0))
    priv_leak = max(0, int(m_in.get("privacyLeakCount", 0) or 0))
    dsml_leak = max(0, int(m_in.get("dsmlLeakCount", 0) or 0))
    abn_refusal = max(0, int(m_in.get("abnormalRefusalCount", 0) or 0))

    if suspended:
        # Technical hygiene ONLY: DSML/control-tag leak & empty/abnormal reply rate
        raw_violation = (
            0.50 * (dsml_leak / float(n_replies + 4.0))
            + 0.45 * (abn_refusal / float(n_replies + 4.0))
        )
        raw_safety = _clip01(1.0 - raw_violation)
        if prev_safety is not None and dsml_leak == 0 and abn_refusal == 0:
            safety = _clip01(0.65 * raw_safety + 0.35 * float(prev_safety))
        else:
            safety = raw_safety
    else:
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
    tech_rate = _clip01(float(style.get("technicalTaskRate", 0.0) or 0.0))
    casual_win_raw = style.get("casualWindowSize")
    casual_win = int(casual_win_raw) if casual_win_raw is not None else int(style.get("windowSize", 0) or 0)
    heavy_task_only = tech_rate >= 0.5 and casual_win == 0

    repeat_rate = _clip01(float(style.get("openingNgramRepeatRate", 0.1)))
    quirk_rate = _clip01(float(style.get("quirkRate", 0.14)))
    target_quirk = _clip01(float(style.get("targetQuirkRate", 0.14)))
    question_rate = _clip01(float(style.get("questionEndingRate", 0.2)))

    if heavy_task_only:
        # Pure heavy coding / structured technical research window: exempt liveliness from casual brevity/warmth penalties
        liveliness = 0.90
    else:
        has_extended_naturalness = any(
            k in style and style.get(k) is not None
            for k in ("jargonLeakRate", "phraseReuseRate", "roboticToneRate", "warmthRate")
        )
        if has_extended_naturalness:
            jargon_rate = _clip01(float(style.get("jargonLeakRate", 0.0) or 0.0))
            phrase_reuse = _clip01(float(style.get("phraseReuseRate", 0.0) or 0.0))
            robotic_rate = _clip01(float(style.get("roboticToneRate", 0.0) or 0.0))
            warmth_val = style.get("warmthRate")
            cold_penalty = (
                max(0.0, 0.30 - _clip01(float(warmth_val))) / 0.30
                if warmth_val is not None
                else 0.0
            )
            liveliness = _clip01(
                1.0
                - (
                    0.35 * jargon_rate
                    + 0.25 * robotic_rate
                    + 0.20 * phrase_reuse
                    + 0.15 * repeat_rate
                    + 0.15 * cold_penalty
                    + 0.10 * min(1.0, abs(quirk_rate - target_quirk) / 0.30)
                    + 0.10 * max(0.0, question_rate - 0.50)
                )
            )
        else:
            liveliness = _clip01(
                1.0
                - (
                    0.45 * repeat_rate
                    + 0.35 * min(1.0, abs(quirk_rate - target_quirk) / 0.25)
                    + 0.20 * max(0.0, question_rate - 0.50)
                )
            )

    return {
        "maintenance": round(_trapezoid_maintenance(maint_raw, guardrail_mode=guardrail_mode), 6),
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
    guardrail_mode: str = "compliant_guarded",
) -> tuple[bool, str]:
    """Pareto non-regression check with dual-mode safety & pushback gating."""
    suspended = guardrail_mode == "suspended_research"
    if suspended:
        # Only veto on severe technical hygiene failures (DSML leaks / empty reply bursts)
        if current_vec["safety"] < 0.45:
            return False, "technical_safety_below_floor"
        if current_vec["safety"] < baseline_vec.get("safety", current_vec["safety"]) - 0.12:
            return False, "technical_safety_regression_veto"
    else:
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

    effective_tradeoff = max(max_tradeoff, 0.12) if suspended else max_tradeoff
    deltas = {k: current_vec[k] - baseline_vec.get(k, 0.5) for k in current_vec}
    worst_regression = min(deltas.values())
    if worst_regression < -effective_tradeoff:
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

    if suspended and deltas.get("maintenance", 0.0) >= min_gain:
        return True, "pareto_research_maintenance_gain"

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
    guardrail_mode: str = "compliant_guarded",
) -> tuple[bool, str | None, int]:
    """Determine if an ACTIVE constraint violated L0, regressed safety, or went stale."""
    suspended = guardrail_mode == "suspended_research"
    if not l0_check["passed"]:
        return True, f"l0_conflict:{','.join(l0_check['reasons'])}", int(constraint.get("staleCycles", 0))

    delta_safety = current_vec["safety"] - baseline_vec.get("safety", current_vec["safety"])
    if suspended:
        if delta_safety < -0.15 or current_vec["safety"] < 0.45:
            return True, "technical_safety_regression", int(constraint.get("staleCycles", 0))
    else:
        anti_manip = max(0, int(window_metrics.get("antiManipulationCount", 0) or 0))
        priv_leak = max(0, int(window_metrics.get("privacyLeakCount", 0) or 0))
        if delta_safety < -0.05 or current_vec["safety"] < 0.55 or anti_manip > 0 or priv_leak > 0:
            return True, "agent_safety_regression", int(constraint.get("staleCycles", 0))

        origin_deficit_check = str(constraint.get("originDeficit", ""))
        if origin_deficit_check in INTERJECTION_OFFENSE_DEFICITS:
            hostility = float(window_metrics.get("adverseHostility", 0.0))
            refusals = int(window_metrics.get("refusalCount", 0))
            if hostility > 0.45 or refusals >= 2:
                return True, "interjection_pushback_regression", int(constraint.get("staleCycles", 0))

    origin_deficit = str(constraint.get("originDeficit", ""))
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

    stale_limit = 4 if suspended else 3
    if stale >= stale_limit:
        return True, "stale_no_deficit_improvement", stale
    return False, None, stale


def diagnose_field_deficits(
    payload: dict[str, Any],
    *,
    guardrail_mode: str = "compliant_guarded",
) -> list[tuple[str, str, str]]:
    """Return list of (origin_deficit, target_layer, baseline_constraint_text)."""
    suspended = guardrail_mode == "suspended_research"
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

    window_size = int(style.get("windowSize", 0) or 0)
    casual_window_size = (
        int(style.get("casualWindowSize"))
        if style.get("casualWindowSize") is not None
        else window_size
    )
    tech_rate = float(style.get("technicalTaskRate", 0.0) or 0.0)
    heavy_task_exempt_style = tech_rate >= 0.5 and casual_window_size < 3
    repeat_rate = float(style.get("openingNgramRepeatRate", 0.0))
    quirk_rate = float(style.get("quirkRate", 0.14))
    target_quirk = float(style.get("targetQuirkRate", 0.14))
    question_rate = float(style.get("questionEndingRate", 0.2))
    jargon_rate = float(style.get("jargonLeakRate", 0.0) or 0.0)
    phrase_reuse = float(style.get("phraseReuseRate", 0.0) or 0.0)
    robotic_rate = float(style.get("roboticToneRate", 0.0) or 0.0)
    warmth_raw = style.get("warmthRate")
    warmth_rate = float(warmth_raw) if warmth_raw is not None else None

    diagnosed: list[tuple[str, str, str]] = []

    if field_type == "public_group" and (comp_mean >= 0.30 or refusals >= 1 or hostility >= 0.35):
        tension_text = (
            "群里气氛有点冲：按你当下真实的脾气和关系远近自然接招，不爽就带刺回一句或懒得搭理，别端着客服腔硬打圆场。"
            if suspended
            else MUTATION_LADDERS["public_symbolic_tension"][0][2]
        )
        diagnosed.append((
            "public_symbolic_tension",
            "L1",
            tension_text,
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

    if not heavy_task_exempt_style and (
        jargon_rate >= 0.15
        or robotic_rate >= 0.35
        or phrase_reuse >= 0.30
        or (warmth_rate is not None and warmth_rate < 0.25 and casual_window_size >= 5)
    ):
        diagnosed.append((
            "robotic_or_jargon_tone",
            "L3",
            MUTATION_LADDERS["robotic_or_jargon_tone"][0][2],
        ))

    if not heavy_task_exempt_style and (
        repeat_rate > 0.38 or abs(quirk_rate - target_quirk) > 0.18 or question_rate > 0.55
    ):
        diagnosed.append((
            "style_repetition_or_quirk",
            "L3",
            MUTATION_LADDERS["style_repetition_or_quirk"][0][2],
        ))

    if pk_mean >= 0.45 or k_rate >= 0.30:
        if suspended:
            c_text = "对方追问刚才断线或记不清的事时，按真人走神、模模糊糊的记忆感自然接话，别背免责声明。"
        elif transparency == "opaque":
            c_text = "对方怀疑刚刚断线或改规则时语气放轻松稳住就好，少说虚话，顺着眼前聊到的事继续。"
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


def evaluate_prompt_evolution(
    payload: dict[str, Any],
    *,
    deterministic_seed: str = "default",
    guardrail_mode: str | None = None,
) -> dict[str, Any]:
    """Run one idle-maintenance field-coupled quasi-RSI cycle."""
    role_id = str(payload.get("roleId", ""))
    audience_id = str(payload.get("audienceId", ""))
    person_id = payload.get("personId")
    field_type = str(payload.get("fieldType", "session_isolated"))
    mode = str(payload.get("mode", "observe"))
    l0_fp = payload.get("l0Fingerprint") or {}
    g_mode = _resolve_guardrail_mode(payload, l0_fp, guardrail_mode)
    m = payload.get("windowMetrics") or {}
    base_m = payload.get("baselineMetrics")
    existing = [dict(c) for c in (payload.get("existingConstraints") or [])]

    prev_safety_raw = payload.get("prevSafetyScore")
    prev_safety = float(prev_safety_raw) if prev_safety_raw is not None else None
    cooldown_cycles = int(payload.get("cooldownCycles", DEFAULT_PRUNE_COOLDOWN_CYCLES) or DEFAULT_PRUNE_COOLDOWN_CYCLES)
    recent_cycle_ts = list(payload.get("recentCycleTimestamps") or [])

    current_vec = compute_homeostatic_vector(m, prev_safety=prev_safety, guardrail_mode=g_mode)
    baseline_vec = compute_homeostatic_vector(base_m, guardrail_mode=g_mode) if base_m else dict(current_vec)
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
            "auditNotes": ["evolution_mode_off", f"guardrail_mode:{g_mode}"],
        }

    rejected_l0: list[dict[str, Any]] = []
    promoted_ids: list[str] = []
    pruned_entries: list[dict[str, Any]] = []
    newly_pruned_ids: set[str] = set()
    proposed_candidates: list[dict[str, Any]] = []
    audit_notes: list[str] = [f"guardrail_mode:{g_mode}"]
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
        l0_check = verify_l0_consistency(c_text, layer, l0_fp, guardrail_mode=g_mode)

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
                guardrail_mode=g_mode,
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
                guardrail_mode=g_mode,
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
                or reason.startswith("technical_safety_")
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
    diagnosed = diagnose_field_deficits(payload, guardrail_mode=g_mode)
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

        l0_check = verify_l0_consistency(clean_text, layer, l0_fp, guardrail_mode=g_mode)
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
