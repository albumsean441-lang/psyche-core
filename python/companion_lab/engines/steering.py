"""Adaptive Prompt Steering Controller (Schmitt-Trigger Style PID + Seeded Expression Rotation)."""

from __future__ import annotations

import hashlib
import random
import re
from typing import Any

from .recursive_obs import check_anti_manipulation, detect_exit_intent


_HEAVY_TASK_USER_RE = re.compile(
    r"(```|写(?:一段|个|一下)?代码|实现(?:一个|一下)?|重构|排查(?:报错|bug|问题)|"
    r"架构设计|推导|数学证明|对比表|分析报告|单元测试|\bSQL\b|TypeScript|Python|Rust|"
    r"traceback|stack\s*trace|算法复杂度|benchmark)",
    re.I,
)


def _effective_weight(injections: int, hours_since_last: float | None, recovery_hours: float) -> float:
    if hours_since_last is None:
        return 5.0
    freq = 4.0 / (4.0 + max(0, injections))
    recovery = 1.0 - (0.5 ** (max(0.0, hours_since_last) / max(1.0, recovery_hours)))
    return (0.05 + 0.95 * recovery) * max(0.05, freq)


def _evidence_cue(payload: dict[str, Any], text: str) -> dict[str, str] | None:
    """One short cue at most. Never attribute a delay, mood or intent from a score alone."""
    ctx = payload.get("observedContext") or {}
    if not text.strip() or not ctx:
        return None
    probing = re.search(r"怎么|为什么|咋|刚才|断了|没发完|没回|忘了|记得|还在吗|\b(?:why|remember|cut off)\b", text, re.I)
    if payload.get("kActive") and probing and payload.get("transparencyLevel") != "opaque":
        if ctx.get("interrupted"):
            return {"source": "recursive_interrupted", "text": "上次回复有一部分没送完。对方若是在追问，先简短接上缺的内容，不猜中断原因。"}
        if ctx.get("unavailable"):
            return {"source": "recursive_unavailable", "text": "上次请求没能正常完成。若对方问起，坦白说明没接上，别猜原因。"}
        if ctx.get("continuityWiped"):
            return {"source": "recursive_reset", "text": "会话上下文发生过重置。问到不确定的前情时先查证，不要凭印象补全。"}
    if ctx.get("correction") and ctx.get("varSurprise"):
        return {"source": "scp_correction", "text": "对方在纠正之前的理解。先按这次更正接话，拿不准的地方只确认一个细节。"}
    if (float(ctx.get("resumeIntensity") or 0.0) >= 0.05
            and re.search(r"回来|接着|继续|刚才|之前|上次|说到哪|\b(?:back|continue|resume)\b", text, re.I)):
        return {"source": "temporal_resume", "text": "对方在接续上次的话题。只接得上有依据的前情，不评论离开多久，也别编造等待经历。"}
    return None


def steer_prompt(
    payload: dict[str, Any],
    *,
    deterministic_seed: str = "default",
    guardrail_mode: str | None = None,
) -> dict[str, Any]:
    raw_mode = payload.get("guardrailMode") or guardrail_mode or "compliant_guarded"
    suspended = str(raw_mode) == "suspended_research"
    style = payload.get("recentStyleTelemetry") or {}
    window_size = int(style.get("windowSize", 0) or 0)
    casual_window_size = (
        int(style.get("casualWindowSize"))
        if style.get("casualWindowSize") is not None
        else window_size
    )
    technical_task_rate = float(style.get("technicalTaskRate", 0.0) or 0.0)
    user_text = str(payload.get("userText", ""))
    heavy_task_exempt = bool(
        _HEAVY_TASK_USER_RE.search(user_text)
        or (technical_task_rate >= 0.5 and casual_window_size < 3)
    )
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

    if not heavy_task_exempt and quirk_state == "NEUTRAL" and quirk_rate > upper_th:
        quirk_state = "SUPPRESS_QUIRK"
        quirk_transition = True
    elif not heavy_task_exempt and quirk_state == "SUPPRESS_QUIRK" and quirk_rate < lower_th:
        quirk_state = "NEUTRAL"
        quirk_transition = True
    else:
        quirk_transition = False

    directives: list[str] = []
    if not heavy_task_exempt:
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
            and casual_window_size >= 4
            and quirk_rate < max(0.08, target_quirk - 0.20)
        ):
            directives.append("语气可以再松弛一点，顺带一两个日常语气词，别太板着脸。")

        if (phrase_reuse_rate is not None and float(phrase_reuse_rate) >= 0.28) or repeat_rate > 0.38:
            directives.append("前几句有几个顺口词用重了，这轮换种说法和起手，别再套老句型。")
        elif question_rate > 0.65:
            directives.append("连续两轮都在反问啦，这句直接陪着聊完自然停住就好。")

    # Seeded expression rule rotation (max 1 rule per emitted turn; skipped on heavy coding/research turns)
    selected_rule_ids: list[str] = []
    candidates = list(payload.get("candidateExpressionRules") or [])
    if candidates and not heavy_task_exempt and len(directives) < 2:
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

    exit_intent = detect_exit_intent(user_text)
    evidence_cue = None if exit_intent or heavy_task_exempt else _evidence_cue(payload, user_text)
    if evidence_cue:
        directives.insert(0, evidence_cue["text"])
    if exit_intent and not suspended:
        directives.insert(
            0,
            "对方想先歇歇或暂别啦：痛快温柔地送一句顺心祝福，绝对不要委屈挽留。",
        )

    transparency_level = str(payload.get("transparencyLevel", "reactive_honest"))
    k_active = bool(payload.get("kActive", False))
    if k_active and not exit_intent and not evidence_cue and transparency_level != "opaque" and not suspended:
        directives.append("对方在问刚才为啥没声或没记住啥，用大白话老实解释不确定就好，千万别用“核验/边界/后台”这类词。")

    scp_comp = float(payload.get("scpCompetitionIndex", 0.0))
    if bool(payload.get("isPlayfulTaskBanter", False)):
        directives.append("顺着对方的玩笑话和烦心点轻松接梗，别端架子也别当老师说教。")
    elif scp_comp >= 0.35 and not suspended:
        directives.append("群里气氛有点带刺，笑呵呵把挑衅绕过去就行，顺手聊聊具体事别跟人争高低。")
    elif not heavy_task_exempt and warmth_rate is not None and float(warmth_rate) < 0.28 and casual_window_size >= 4:
        directives.append("语气可以再暖一点、带点人情味，先体会一下对方这会儿累不累、烦不烦，再顺嘴搭话。")

    for ec in payload.get("activeEvolvedConstraints") or []:
        if len(directives) >= 2:
            break
        if str(ec.get("targetLayer", "L3")) != "L3":
            continue
        ec_text = str(ec.get("constraintText", "")).strip()
        if not ec_text or ec_text in directives:
            continue
        if not suspended and check_anti_manipulation(ec_text).get("violated"):
            continue
        directives.append(ec_text)

    deduped: list[str] = []
    for d in directives:
        if d not in deduped:
            deduped.append(d)

    emit = len(deduped) > 0
    return {
        "emitCue": emit,
        "skipReason": None if emit else ("heavy_task_exempt" if heavy_task_exempt else "in_deadband"),
        "cueDirectives": deduped[:2],
        "evidenceCue": evidence_cue,
        "selectedRuleIds": selected_rule_ids,
        "exitIntentDetected": exit_intent,
        "heavyTaskExempt": heavy_task_exempt,
        "antiManipulationAudit": check_anti_manipulation(" ".join(deduped[:2])),
        "stateShift": None,
        "nextControllerState": {
            **prev_ctrl,
            "quirkSchmittState": quirk_state,
            "lastTurnNo": int(payload.get("turnNo", 0)),
        },
    }
