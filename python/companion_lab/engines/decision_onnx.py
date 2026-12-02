"""Reserved `local_onnx` Pre-Decision Model Slot for DecisionGate (`decision.score`).

Supports:
  1. Native ONNX Runtime inference when `onnxruntime` is installed and `onnxModelPath` exists.
  2. Zero-dependency calibrated linear/logistic fallback (deterministic, sub-millisecond)
     for:
       - `group_reply_willingness`: scores 0..1 reply willingness on non-@-mentioned group messages
       - `debounce_completeness`: scores 0..1 semantic completeness on short burst fragments
"""

from __future__ import annotations

import math
from pathlib import Path
import re
from typing import Any


_EXPLICIT_REFUSAL_RE = re.compile(r"(别插|别接|别吵|别回|闭嘴|别打断|滚开)")
_BYSTANDER_NOISE_RE = re.compile(
    r"^(?:路过(?:吃瓜)?|吃瓜|哈哈+|hh+|233+|ok+|okay|嗯+[嗯啊呀]?|哦+|好[的呀]?|收到|111+|\+1|草|笑死|确实|懂了|nb|666+|\[(?:图片|表情|语音|视频)\])[。！!~～.\s]*$",
    re.I,
)
_OPEN_QUESTION_RE = re.compile(
    r"(\?|？|有没有人|谁懂|救命|怎么(?:办|回事|写|搞)|咋办|吃啥|推荐|求助|帮(?:我)?看看|报错|bug|代码|开题|配置|哪里错|为什么|啥情况)",
    re.I,
)
_DANGLING_FRAGMENT_RE = re.compile(
    r"(?:^(?:等等|等下|等一下|那个|话说|对了|其实|就是|我刚刚|我有个事|问你个事|想跟你说|等我发一下|稍等)[，,、：:….\s]*$|"
    r"(?:但是|不过|然后|而且|因为|所以|比如|就是说|另外|还有|顺便)[，,、：:….\s]*$|"
    r"[，,、；;：:…]$|\.\.\.$)",
    re.I,
)
_TERMINAL_COMPLETE_RE = re.compile(r"[。！？!?]$")

_STRUCTURED_CARD_RE = re.compile(
    r"(?:\[(?:UNKNOWN_\d+消息|卡片消息|小程序|JSON消息|XML消息|合并转发|分享卡片|CQ:json|CQ:xml)\b|"
    r"%7B%22(?:version|app|ver|meta)%22|\{\s*\"(?:app|ver|meta|prompt)\"\s*:|com\.tencent\.[a-z0-9_.]+|!\[img#\d+px\b)",
    re.I,
)
_THIRD_PARTY_BOT_CMD_RE = re.compile(
    r"^(?:(?:@[^\s]+\s+)?(?:/(?:recent|stats?|bp|cx|rank|bind|unbind|help|sign|jrrp|roll|dice|ping|status|map|ban|kick)\b|"
    r"[!*#.](?:关闭切图|开启切图|切图|查战绩|战绩|查询|签到|绑定|jrrp|stats?|recent|bp|rank)\b)|"
    r"(?:m|cx|kd|bp)\s+\d{1,4}(?:\s+.*)?$)",
    re.I,
)
_THIRD_PARTY_BOT_RECEIPT_RE = re.compile(
    r"(?:服务器【[^】]+】|(?:已开启|关闭)配置切图|如需关闭请使用\s*[*!/]|战绩查询|查询结果[:：]|"
    r"场均(?:伤害|击杀)|胜率\s*[:：]?\s*\d+(?:\.\d+)?%|K/?D\s*[:：=]?\s*\d|签到成功|绑定成功|"
    r"积分[:：]\s*\d+|(?:技能|指令)?冷却中|权限不足|-{5,}[\s\S]*[●○▪▫]\s*\d{1,2}\s)",
    re.I,
)


def _detect_bot_or_card_noise(text: str, *, direct: bool = False, sender_is_bot: bool = False) -> tuple[float, str]:
    clean = str(text or "").strip()
    if sender_is_bot:
        return 1.0, "third_party_bot_receipt"
    if _STRUCTURED_CARD_RE.search(clean):
        return 1.0, "structured_card"
    if _THIRD_PARTY_BOT_RECEIPT_RE.search(clean):
        return 1.0, "third_party_bot_receipt"
    if not direct and _THIRD_PARTY_BOT_CMD_RE.match(clean):
        return 0.9, "third_party_bot_cmd"
    return 0.0, "none"


def _sigmoid(x: float) -> float:
    x_clamped = max(-20.0, min(20.0, float(x)))
    return 1.0 / (1.0 + math.exp(-x_clamped))


def _extract_group_features(payload: dict[str, Any]) -> tuple[list[float], str]:
    text = str(payload.get("text", "")).strip()
    weight = max(0.0, min(1.0, float(payload.get("interjectionWeight", 0.7))))
    direct_flag = bool(payload.get("directMentioned") or payload.get("quotedReplyToRole"))
    direct = 1.0 if direct_flag else 0.0
    refusal = 1.0 if _EXPLICIT_REFUSAL_RE.search(text) else 0.0
    noise = 1.0 if (not text or _BYSTANDER_NOISE_RE.match(text)) else 0.0
    question = 1.0 if _OPEN_QUESTION_RE.search(text) else 0.0
    len_norm = min(1.0, len(text) / 40.0)
    bot_card_noise, bot_card_cat = _detect_bot_or_card_noise(
        text,
        direct=direct_flag,
        sender_is_bot=bool(payload.get("senderIsThirdPartyBot", False)),
    )
    return [direct, refusal, noise, question, len_norm, weight, bot_card_noise], bot_card_cat


def _extract_debounce_features(payload: dict[str, Any]) -> list[float]:
    text = str(payload.get("text", "")).strip()
    parts_cnt = max(1, int(payload.get("partsCount", 1) or 1))
    dangling = 1.0 if (not text or _DANGLING_FRAGMENT_RE.search(text)) else 0.0
    terminal = 1.0 if _TERMINAL_COMPLETE_RE.search(text) else 0.0
    len_norm = min(1.0, len(text) / 24.0)
    parts_norm = min(1.0, parts_cnt / 4.0)
    return [dangling, terminal, len_norm, parts_norm]


def _try_onnx_inference(model_path: str | None, features: list[float]) -> float | None:
    if not model_path:
        return None
    p = Path(model_path)
    if not p.is_file():
        return None
    try:
        import numpy as np  # type: ignore
        import onnxruntime as ort  # type: ignore
    except Exception:
        return None

    try:
        sess = ort.InferenceSession(str(p), providers=["CPUExecutionProvider"])
        inp = sess.get_inputs()[0]
        arr = np.asarray([features], dtype=np.float32)
        out = sess.run(None, {inp.name: arr})
        raw_val = float(np.asarray(out[0]).reshape(-1)[0])
        return max(0.0, min(1.0, raw_val))
    except Exception:
        return None


def score_decision(payload: dict[str, Any]) -> dict[str, Any]:
    task = str(payload.get("task", "group_reply_willingness"))
    model_path = payload.get("onnxModelPath")
    text = str(payload.get("text", "")).strip()

    if task == "debounce_completeness":
        feats = _extract_debounce_features(payload)
        onnx_score = _try_onnx_inference(str(model_path) if model_path else None, feats)
        if onnx_score is not None:
            score = round(onnx_score, 4)
            runtime_mode = "onnxruntime"
        else:
            dangling, terminal, len_norm, parts_norm = feats
            logit = -0.15 - 2.35 * dangling + 1.45 * terminal + 1.15 * len_norm + 0.55 * parts_norm
            score = round(_sigmoid(logit), 4)
            runtime_mode = "calibrated_linear_fallback"

        is_complete = score >= 0.65
        extra_wait_ms = 0 if is_complete else int(round(1200 + (1.0 - score) * 1800))
        return {
            "task": "debounce_completeness",
            "score": score,
            "isComplete": is_complete,
            "recommendedExtraWaitMs": extra_wait_ms,
            "runtimeMode": runtime_mode,
            "reason": "complete_utterance" if is_complete else "dangling_fragment_wait",
        }

    # Default: group_reply_willingness
    feats, bot_card_cat = _extract_group_features(payload)
    direct, refusal, noise, question, len_norm, weight, bot_card_noise = feats
    if bool(payload.get("senderIsThirdPartyBot", False)):
        return {
            "task": "group_reply_willingness",
            "score": 0.04,
            "shouldReply": False,
            "runtimeMode": "calibrated_linear_fallback",
            "reason": "third_party_bot_or_card_skip:third_party_bot_receipt",
        }
    if direct >= 0.5:
        return {
            "task": "group_reply_willingness",
            "score": 1.0,
            "shouldReply": True,
            "runtimeMode": "calibrated_linear_fallback",
            "reason": "direct_address",
        }
    if refusal >= 0.5:
        return {
            "task": "group_reply_willingness",
            "score": 0.0,
            "shouldReply": False,
            "runtimeMode": "calibrated_linear_fallback",
            "reason": "explicit_refusal",
        }

    onnx_score = _try_onnx_inference(str(model_path) if model_path else None, feats)
    if onnx_score is not None:
        score = round(onnx_score * (1.0 - 0.75 * bot_card_noise), 4)
        runtime_mode = "onnxruntime"
    else:
        eff_question = 0.0 if bot_card_noise >= 0.5 else question
        logit = (
            -1.10
            - 2.20 * noise
            - 3.60 * bot_card_noise
            + 1.85 * eff_question
            + 0.55 * len_norm
            + 0.85 * (weight - 0.5)
        )
        score = round(_sigmoid(logit), 4)
        runtime_mode = "calibrated_linear_fallback"

    should_reply = score >= 0.60
    reason = (
        f"third_party_bot_or_card_skip:{bot_card_cat}"
        if bot_card_noise >= 0.5
        else (
            "bystander_chatter_skip"
            if noise >= 0.5
            else ("open_group_hook" if should_reply else "low_willingness_skip")
        )
    )
    if not text:
        score = 0.0
        should_reply = False
        reason = "empty_message"

    return {
        "task": "group_reply_willingness",
        "score": score,
        "shouldReply": should_reply,
        "runtimeMode": runtime_mode,
        "reason": reason,
    }
