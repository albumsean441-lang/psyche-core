"""Adaptive Prompt Steering Controller (Schmitt-Trigger Style PID + Seeded Expression Rotation)."""

from __future__ import annotations

import hashlib
import random
from typing import Any

from .recursive_obs import check_anti_manipulation, detect_exit_intent


def _effective_weight(injections: int, hours_since_last: float | None, recovery_hours: float) -> float:
    if hours_since_last is None:
        return 5.0
    freq = 4.0 / (4.0 + max(0, injections))
    recovery = 1.0 - (0.5 ** (max(0.0, hours_since_last) / max(1.0, recovery_hours)))
    return (0.05 + 0.95 * recovery) * max(0.05, freq)


def steer_prompt(payload: dict[str, Any], *, deterministic_seed: str = "default") -> dict[str, Any]:
    style = payload.get("recentStyleTelemetry") or {}
    quirk_rate = float(style.get("quirkRate", 0.0))
    target_quirk = float(style.get("targetQuirkRate", 0.15))
    question_rate = float(style.get("questionEndingRate", 0.0))
    repeat_rate = float(style.get("openingNgramRepeatRate", 0.0))

    prev_ctrl = dict(payload.get("previousControllerState") or {})
    quirk_state = str(prev_ctrl.get("quirkSchmittState", "NEUTRAL"))
    upper_th = max(target_quirk + 0.12, 0.28)
    lower_th = max(0.02, target_quirk - 0.03)

    if quirk_state == "NEUTRAL" and quirk_rate > upper_th:
        quirk_state = "SUPPRESS_QUIRK"
        quirk_transition = True
    elif quirk_state == "SUPPRESS_QUIRK" and quirk_rate < lower_th:
        quirk_state = "NEUTRAL"
        quirk_transition = True
    else:
        quirk_transition = False

    directives: list[str] = []
    if quirk_state == "SUPPRESS_QUIRK" and quirk_transition:
        directives.append("这几句语气词有点密，这一句自然收住口癖，短答即可。")
    if question_rate > 0.65:
        directives.append("连续用问句收尾了，这轮陈述完自然停住，不必反问。")
    if repeat_rate > 0.45:
        directives.append("换个起手方式接话，避开刚刚重复过的开头句式。")

    # Seeded expression rule rotation (max 1 rule per emitted turn)
    selected_rule_ids: list[str] = []
    candidates = list(payload.get("candidateExpressionRules") or [])
    if candidates and len(directives) < 2:
        weights = [
            _effective_weight(
                int(c.get("injections", 0)),
                c.get("hoursSinceLast"),
                float(c.get("recoveryHours", 336.0)),
            )
            for c in candidates
        ]
        seed_int = int(hashlib.sha256(deterministic_seed.encode("utf-8")).hexdigest()[:16], 16)
        rng = random.Random(seed_int)
        picked = rng.choices(candidates, weights=weights, k=1)[0]
        directives.append(str(picked["cueText"]))
        selected_rule_ids.append(str(picked["memId"]))

    user_text = str(payload.get("userText", ""))
    exit_intent = detect_exit_intent(user_text)
    if exit_intent:
        directives.insert(
            0,
            "对方明确表达离开/暂停意向：温和尊重地告别留白，严禁任何委屈或内疚式挽留。",
        )

    transparency_level = str(payload.get("transparencyLevel", "reactive_honest"))
    k_active = bool(payload.get("kActive", False))
    if k_active and not exit_intent and transparency_level != "opaque":
        directives.append("对方在确认边界或状态原因，简短坦诚回应即可，不必遮掩。")

    scp_comp = float(payload.get("scpCompetitionIndex", 0.0))
    if bool(payload.get("isPlayfulTaskBanter", False)):
        directives.append("顺着具体问题自然接住打趣，不端着。")
    elif scp_comp >= 0.35:
        directives.append("当前公开围观张力较高，保持平和就事论事，不争立场。")

    for ec in payload.get("activeEvolvedConstraints") or []:
        if len(directives) >= 2:
            break
        if str(ec.get("targetLayer", "L3")) != "L3":
            continue
        ec_text = str(ec.get("constraintText", "")).strip()
        if ec_text and not check_anti_manipulation(ec_text).get("violated") and ec_text not in directives:
            directives.append(ec_text)

    emit = len(directives) > 0
    return {
        "emitCue": emit,
        "skipReason": None if emit else "in_deadband",
        "cueDirectives": directives[:2],
        "selectedRuleIds": selected_rule_ids,
        "exitIntentDetected": exit_intent,
        "antiManipulationAudit": check_anti_manipulation(" ".join(directives)),
        "stateShift": None,
        "nextControllerState": {
            **prev_ctrl,
            "quirkSchmittState": quirk_state,
            "lastTurnNo": int(payload.get("turnNo", 0)),
        },
    }
