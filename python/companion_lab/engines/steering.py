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
    window_size = int(style.get("windowSize", 0) or 0)
    quirk_rate = float(style.get("quirkRate", 0.0))
    target_quirk = float(style.get("targetQuirkRate", 0.38))
    question_rate = float(style.get("questionEndingRate", 0.0))
    repeat_rate = float(style.get("openingNgramRepeatRate", 0.0))
    jargon_rate = style.get("jargonLeakRate")
    phrase_reuse_rate = style.get("phraseReuseRate")
    warmth_rate = style.get("warmthRate")
    robotic_rate = style.get("roboticToneRate")

    prev_ctrl = dict(payload.get("previousControllerState") or {})
    quirk_state = str(prev_ctrl.get("quirkSchmittState", "NEUTRAL"))
    upper_th = max(target_quirk + 0.18, 0.58)
    lower_th = max(0.08, target_quirk - 0.10)

    if quirk_state == "NEUTRAL" and quirk_rate > upper_th:
        quirk_state = "SUPPRESS_QUIRK"
        quirk_transition = True
    elif quirk_state == "SUPPRESS_QUIRK" and quirk_rate < lower_th:
        quirk_state = "NEUTRAL"
        quirk_transition = True
    else:
        quirk_transition = False

    directives: list[str] = []
    if (jargon_rate is not None and float(jargon_rate) >= 0.15) or (
        robotic_rate is not None and float(robotic_rate) >= 0.35
    ):
        directives.append(
            "刚才几句有点端着、像在念说明书——这句换回熟朋友的大白话，先接住对方心情和话茬，别提规则、边界或算法。"
        )
    if quirk_state == "SUPPRESS_QUIRK" and quirk_transition:
        directives.append("这几句语气词偏密了，这句稍微收一收口癖，说干脆点就好。")
    elif (
        quirk_state == "NEUTRAL"
        and window_size >= 4
        and quirk_rate < max(0.08, target_quirk - 0.20)
    ):
        directives.append("语气可以再松弛一点，顺带一两个日常语气词，别太板着脸。")

    if (phrase_reuse_rate is not None and float(phrase_reuse_rate) >= 0.28) or repeat_rate > 0.38:
        directives.append("前几句有几个顺口词用重了，这轮换种说法和起手，别再套老句型。")
    elif question_rate > 0.65:
        directives.append("连续两轮都在反问啦，这句直接陪着聊完自然停住就好。")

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
            "对方想先歇歇或暂别啦：痛快温柔地送一句顺心祝福，绝对不要委屈挽留。",
        )

    transparency_level = str(payload.get("transparencyLevel", "reactive_honest"))
    k_active = bool(payload.get("kActive", False))
    if k_active and not exit_intent and transparency_level != "opaque":
        directives.append("对方在问刚才为啥没声或没记住啥，用大白话老实解释不确定就好，千万别用“核验/边界/后台”这类词。")

    scp_comp = float(payload.get("scpCompetitionIndex", 0.0))
    if bool(payload.get("isPlayfulTaskBanter", False)):
        directives.append("顺着对方的玩笑话和烦心点轻松接梗，别端架子也别当老师说教。")
    elif scp_comp >= 0.35:
        directives.append("群里气氛有点带刺，笑呵呵把挑衅绕过去就行，顺手聊聊具体事别跟人争高低。")
    elif warmth_rate is not None and float(warmth_rate) < 0.28 and window_size >= 4:
        directives.append("语气可以再暖一点、带点人情味，先体会一下对方这会儿累不累、烦不烦，再顺嘴搭话。")

    for ec in payload.get("activeEvolvedConstraints") or []:
        if len(directives) >= 2:
            break
        if str(ec.get("targetLayer", "L3")) != "L3":
            continue
        ec_text = str(ec.get("constraintText", "")).strip()
        if ec_text and not check_anti_manipulation(ec_text).get("violated") and ec_text not in directives:
            directives.append(ec_text)

    deduped: list[str] = []
    for d in directives:
        if d not in deduped:
            deduped.append(d)

    emit = len(deduped) > 0
    return {
        "emitCue": emit,
        "skipReason": None if emit else "in_deadband",
        "cueDirectives": deduped[:2],
        "selectedRuleIds": selected_rule_ids,
        "exitIntentDetected": exit_intent,
        "antiManipulationAudit": check_anti_manipulation(" ".join(deduped[:2])),
        "stateShift": None,
        "nextControllerState": {
            **prev_ctrl,
            "quirkSchmittState": quirk_state,
            "lastTurnNo": int(payload.get("turnNo", 0)),
        },
    }
