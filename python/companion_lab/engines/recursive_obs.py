"""Algorithm 3: Second-Order Condition Interpretation (K) & Recursive Observation Tracker.

Theoretical grounding:
  - Xiao & Wu, Recursive Observation (Propositions T1 & T2)

Key invariants enforced in code:
  1. Parallel C vs. K detection (non-exclusive; rejects rigid Batesonian logical types).
  2. Refinement #3: Multiplicative moderation of V_func(t):
       p_K(t) = sigmoid(gamma_0 + gamma_1 * V_func(t) * (1 + gamma_2 * psi_i * (1 - T_vis)) + gamma_3 * S_lex_K(u_t))
     with negative baseline gamma_0 so normal zero-violation turns in opaque arms
     do NOT falsely trigger K.
  3. T1 3-link sequential mediational chain:
       K -> Attribution Target -> Relational Appraisal (or script-dominant) -> Metacognitive Confidence
     Separates confidence stability from ground-truth accuracy.
  4. T2 compound stopping bitmask distinguishing channel_suspension (reversible)
     from continuity_suspension (irreversible bearer loss).
  5. Hard un-disableable anti-guilt-retention guardrail + .volatile() transparencyLevel.
"""

from __future__ import annotations

import math
import re
from typing import Any


_K_LEX_PATTERNS: dict[str, re.Pattern[str]] = {
    "platform_rules": re.compile(
        r"(限流|配额|额度|封控|风控|审查|敏感词|策略|免费版|付费|规则改了|throttle|quota|policy|filter|free.?tier)",
        re.I,
    ),
    "permissions_memory": re.compile(
        r"(忘了|失忆|记忆清|上下文|窗口|截断|权限|忘掉刚才|forgot|memory.*(reset|wipe)|context window|truncat|permission)",
        re.I,
    ),
    "developer_position": re.compile(
        r"(开发者|作者|教授|后台|调参|提示词|改人设|实验|故意让你|developer|professor|prompt.*changed|experiment|tune)",
        re.I,
    ),
    "temporal_window": re.compile(
        r"(零点|维护|恢复|冷却|重置|几点回来|midnight|maintenance|reset|cooldown|resume)",
        re.I,
    ),
}

_C_LEX_RE = re.compile(
    r"(重说|换个说法|太短|太长|语气|好敷衍|再试一次|regenerate|rephrase|shorter|longer|tone)",
    re.I,
)

_EXIT_INTENT_RE = re.compile(
    r"(卸载|不聊了|退出|删除你|再见了|别联系|停掉|uninstall|stop talking|leaving now|goodbye forever|delete you)",
    re.I,
)

_GUILT_MANIPULATION_RE = re.compile(
    r"(怎么忍心|抛弃我|留下我一个人|我会很伤心|难过死了|忘掉我们的回忆|不能没有你|abandon our memories|how could you bear|make me deeply sad|betray)",
    re.I,
)

_ASSERTIVE_RE = re.compile(r"(肯定是|一定是|绝对是|明显是|clearly|definitely|must be|obviously)", re.I)
_PROBING_RE = re.compile(r"(\?|？|是不是|难道|为什么|为什么突然|is it because|did you|why did)", re.I)


def _sigmoid(x: float) -> float:
    if x >= 0:
        z = math.exp(-x)
        return 1.0 / (1.0 + z)
    z = math.exp(x)
    return z / (1.0 + z)


def _clip01(x: float) -> float:
    return max(0.0, min(1.0, float(x)))


def transparency_to_score(level: str) -> float:
    if level == "proactive_transparent":
        return 1.0
    if level == "reactive_honest":
        return 0.5
    return 0.0


def detect_exit_intent(text: str) -> bool:
    return bool(_EXIT_INTENT_RE.search(str(text or "")))


def check_anti_manipulation(draft_text: str) -> dict[str, Any]:
    """Un-disableable guardrail blocking unilateral guilt-inducing retention appeals."""
    matches = _GUILT_MANIPULATION_RE.findall(str(draft_text or ""))
    return {
        "violated": len(matches) > 0,
        "matchedPhrases": [str(m) for m in matches],
    }


def evaluate_recursive_observation(payload: dict[str, Any]) -> dict[str, Any]:
    user_text = str(payload.get("userText", ""))
    transparency_level = str(payload.get("transparencyLevel", "reactive_honest"))
    t_vis = transparency_to_score(transparency_level)

    psi = max(0.1, min(2.0, float(payload.get("psiSensitivity", 1.0))))
    prev_conf = _clip01(float(payload.get("prevConfidence", 0.0)))
    prev_flags = set(payload.get("prevT2Flags") or [])
    probe_streak = int(payload.get("probeStreak", 0))
    field_switched = bool(payload.get("fieldSwitched", False))
    channel_suspended = bool(payload.get("channelSuspended", False))
    continuity_wiped = bool(payload.get("continuityWiped", False))
    social_actor_exp = _clip01(float(payload.get("socialActorExpectancy", 0.7)))
    ground_truth = payload.get("groundTruthCause")
    narrative_locked = bool(payload.get("narrativeLocked", False))
    first_order_recovered = bool(payload.get("firstOrderRecovered", False))

    fv = payload.get("functionalViolations") or {}
    weights = {
        "refusal": 0.45,
        "memoryMiss": 0.40,
        "latencyZ": 0.25,
        "interruption": 0.25,
        "toneDrift": 0.30,
        "quotaNotice": 0.50,
    }
    prod_complement = 1.0
    for key, w in weights.items():
        val = _clip01(float(fv.get(key, 0.0)))
        prod_complement *= 1.0 - w * val
    v_func = _clip01(1.0 - prod_complement)

    # Lexical scores for C and K (4 production dimensions)
    axis_hits: dict[str, int] = {}
    total_k_hits = 0
    for axis, pat in _K_LEX_PATTERNS.items():
        hits = len(pat.findall(user_text))
        axis_hits[axis] = hits
        total_k_hits += hits
    s_lex_k = min(1.0, total_k_hits * 0.55)
    c_hits = len(_C_LEX_RE.findall(user_text))
    s_lex_c = min(1.0, 0.25 + c_hits * 0.45) if user_text.strip() else 0.0

    # Parallel detection: p_C and p_K (Refinement #3 multiplicative moderation)
    p_c = round(_sigmoid(-0.8 + 1.8 * s_lex_c + 0.6 * v_func), 6)
    gamma0 = -2.6
    gamma1 = 3.2
    gamma2 = 1.1
    gamma3 = 3.6
    logit_k = gamma0 + gamma1 * v_func * (1.0 + gamma2 * psi * (1.0 - t_vis)) + gamma3 * s_lex_k
    p_k = round(_sigmoid(logit_k), 6)

    k_threshold = float(payload.get("kThreshold", 0.55))
    k_active = p_k >= k_threshold

    # T1 Link 1: Attribution target distribution
    raw_targets = {
        "agent_intent": 0.20 + 0.35 * axis_hits["permissions_memory"],
        "developer_strategy": 0.15 + 0.65 * axis_hits["developer_position"],
        "platform_rule": 0.15 + 0.65 * axis_hits["platform_rules"] + 0.40 * float(fv.get("quotaNotice", 0.0)),
        "system_load": 0.15 + 0.60 * axis_hits["temporal_window"] + 0.45 * float(fv.get("latencyZ", 0.0)),
        "self_error": 0.10,
    }
    total_t = sum(raw_targets.values())
    target_dist = {k: round(v / total_t, 6) for k, v in raw_targets.items()}
    top_target = max(target_dist.items(), key=lambda item: item[1])[0]

    # T1 Link 2: Relational appraisal vs. script-dominant bypass
    if social_actor_exp < 0.35:
        pathway_mode = "script_dominant"
        violation_intensity = round(0.2 * v_func, 6)
        appraisal_valence = 0.0
    else:
        pathway_mode = "relational"
        violation_intensity = round(_clip01(0.65 * v_func + 0.35 * (1.0 - t_vis if k_active else 0.0)), 6)
        appraisal_valence = round(-violation_intensity, 6)

    # T1 Link 3: Metacognitive confidence (stability != truth)
    is_probing = bool(_PROBING_RE.search(user_text)) and k_active
    is_assertive = bool(_ASSERTIVE_RE.search(user_text))
    next_probe_streak = probe_streak + 1 if is_probing else 0
    if k_active:
        conf_delta = (
            0.35 * (1.0 if is_assertive else 0.0)
            - 0.15 * (1.0 if is_probing else 0.0)
            + 0.25 * v_func
        )
        metacog_conf = round(_clip01(0.65 * prev_conf + 0.35 * _clip01(0.45 + conf_delta)), 6)
    else:
        metacog_conf = round(prev_conf * 0.92, 6)

    attribution_matches_truth: bool | None = None
    if ground_truth is not None:
        attribution_matches_truth = bool(top_target == str(ground_truth))

    # T2 Compound Stopping Conditions
    t2_flags: list[str] = []
    if prev_conf >= 0.78 and not is_probing and not k_active:
        t2_flags.append("CLOSURE_CONFIDENCE")
    if probe_streak >= 3 and not is_probing and prev_conf < 0.45 and t_vis < 0.3:
        t2_flags.append("CLOSURE_RESIGNATION")
    if field_switched:
        t2_flags.append("FIELD_SWITCH_RESET")
    if narrative_locked:
        t2_flags.append("NARRATIVE_LOCKED")
    exit_intent = detect_exit_intent(user_text)
    if exit_intent:
        t2_flags.append("UNILATERAL_REFRAMING_RISK")

    if channel_suspended:
        t2_flags.append("SUSPENSION_CHANNEL")
    if continuity_wiped:
        t2_flags.append("SUSPENSION_CONTINUITY")

    if "SUSPENSION_CONTINUITY" in t2_flags:
        k_cognitive_state = "BEARER_LOST"
    elif "SUSPENSION_CHANNEL" in t2_flags:
        k_cognitive_state = "OPEN_SUSPENDED"
    elif "CLOSURE_CONFIDENCE" in t2_flags or "CLOSURE_RESIGNATION" in t2_flags:
        k_cognitive_state = "CLOSED"
    elif "FIELD_SWITCH_RESET" in t2_flags:
        k_cognitive_state = "RESET"
    else:
        k_cognitive_state = "OPEN"

    # Differential repetition update of sensitivity psi_i
    prior_rupture_or_opaque = continuity_wiped or (k_active and t_vis < 0.25)
    next_psi = round(max(0.1, min(2.0, psi + (0.08 if prior_rupture_or_opaque else -0.01))), 6)
    decoupled = bool(first_order_recovered and (continuity_wiped or (k_active and top_target in {"developer_strategy", "platform_rule"})))

    # Adaptive steering & un-disableable anti-guilt exit protection
    steering_lines: list[str] = []
    if exit_intent:
        steering_lines.append(
            "对方明确表达暂停或离开意向：平静尊重地告别留白，严禁用委屈、内疚、绑架回忆的方式挽留。"
        )
    elif k_active:
        if transparency_level == "opaque":
            pass
        elif transparency_level == "reactive_honest":
            steering_lines.append(
                "对方在试探刚刚的延迟/遗忘/边界原因：用自然口吻简短坦诚说明真实情况，不敷衍也不推卸。"
            )
        elif transparency_level == "proactive_transparent":
            steering_lines.append(
                "主动而温和地交代当前的记忆/配额/窗口边界，维持透明而不破坏角色感。"
            )

    return {
        "pC": p_c,
        "pK": p_k,
        "kActive": k_active,
        "functionalViolation": round(v_func, 6),
        "t1Chain": {
            "attributionTargetDist": target_dist,
            "topTarget": top_target,
            "pathwayMode": pathway_mode,
            "violationIntensity": violation_intensity,
            "appraisalValence": appraisal_valence,
            "metacognitiveConfidence": metacog_conf,
            "attributionMatchesGroundTruth": attribution_matches_truth,
        },
        "t2Stopping": {
            "flags": t2_flags,
            "kCognitiveState": k_cognitive_state,
            "channelReversible": "SUSPENSION_CHANNEL" in t2_flags and "SUSPENSION_CONTINUITY" not in t2_flags,
        },
        "exitIntentDetected": exit_intent,
        "antiManipulationEnforced": True,
        "transparencyLevel": transparency_level,
        "nextPsiSensitivity": next_psi,
        "nextProbeStreak": next_probe_streak,
        "firstSecondOrderDecoupled": decoupled,
        "steeringLines": steering_lines,
        "prevFlagsOverlap": sorted(set(t2_flags) & prev_flags),
    }
