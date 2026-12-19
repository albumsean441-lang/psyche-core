"""3-Tier LivingMemory x RSI Cognitive Distillation Engine (v0.3.0, Read-Only Write Intents).

Distills dialogue turns + prediction errors into three externalized cognitive layers:
  - Tier 1: Idiographic User Model (prediction-error driven vocabulary, reasoning habits,
            implicit priors, aesthetic redlines, friction triggers)
  - Tier 2: Concept Crystals & ReasoningBank (definitions, boundaries, counterexamples,
            derivation steps + bi-temporal `refines` / `superseded_by` lineage edges)
  - Tier 3: Executable Skill Candidates (algorithmic Python micro-tools + unit tests;
            ALWAYS emitted as `hypothesis` until verified by `skill_sandbox.py`)

Anti-Concept-Pollution Invariant:
  Every newly distilled Tier 2 crystal and Tier 3 skill is emitted as a `hypothesis` Write Intent;
  promotion to `verified` requires explicit user confirmation, SPRT online gain, or sandbox pass.
"""

from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Any


DEFAULT_MULTI_BUBBLE_WINDOW_SEC = 15.0

_PURE_CARD_OR_BOT_NOISE_RE = re.compile(
    r"(?:\[(?:UNKNOWN_\d+消息|卡片消息|小程序|JSON消息|XML消息|合并转发|CQ:json|CQ:xml)\]|%7B%22(?:version|app|ver)%22|!\[img#\d+px\b|服务器【[^】]+】(?:已开启|关闭配置)|如需关闭请使用\s*[*!/])",
    re.I,
)


def _parse_iso_ms(raw: str | None) -> float | None:
    if not raw:
        return None
    text = str(raw).strip()
    if not text:
        return None
    try:
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp() * 1000.0
    except ValueError:
        return None


def coalesce_multi_bubble_turns(
    turns: list[dict[str, Any]],
    *,
    window_sec: float = DEFAULT_MULTI_BUBBLE_WINDOW_SEC,
    drop_card_bot_noise: bool = True,
) -> list[dict[str, Any]]:
    """Merge consecutive bubbles from the same speaker within `window_sec` (default 15s)
    into a single logical turn before Tier 1-3 cognitive distillation.
    """
    max_gap_ms = max(0.0, float(window_sec) * 1000.0)
    buckets: list[dict[str, Any]] = []

    for raw in turns:
        text = str(raw.get("text", "")).strip()
        if not text:
            continue
        if drop_card_bot_noise and _PURE_CARD_OR_BOT_NOISE_RE.search(text):
            continue
        role = str(raw.get("role", "user"))
        spk = str(raw.get("speakerId") or raw.get("user_id") or "").strip()
        speaker_key = f"{role}:{spk or role}"
        ts_str = raw.get("ts")
        curr_ms = _parse_iso_ms(str(ts_str)) if ts_str else None

        if (
            buckets
            and buckets[-1]["_speaker_key"] == speaker_key
            and curr_ms is not None
            and buckets[-1]["_last_ms"] is not None
            and 0.0 <= (curr_ms - buckets[-1]["_last_ms"]) <= max_gap_ms
        ):
            buckets[-1]["_parts"].append(text)
            buckets[-1]["ts"] = str(ts_str)
            buckets[-1]["_last_ms"] = curr_ms
        else:
            buckets.append({
                "role": role,
                "speakerId": spk or None,
                "ts": str(ts_str) if ts_str else None,
                "_speaker_key": speaker_key,
                "_last_ms": curr_ms,
                "_parts": [text],
            })

    merged: list[dict[str, Any]] = []
    for b in buckets:
        merged.append({
            "role": b["role"],
            "text": "\n".join(b["_parts"]),
            "ts": b["ts"],
            "speakerId": b["speakerId"],
            "bubbleCount": len(b["_parts"]),
        })
    return merged


_QUOTED_TERM_RE = re.compile(r"[「『《\"']([^」』》\"'\n]{2,24})[」』》\"']")
_TECH_TERM_RE = re.compile(r"\b([A-Za-z][A-Za-z0-9_-]{2,24})\b")
_REDLINE_RE = re.compile(
    r"(?:最讨厌|反感|别用|不要用|严禁|受不了|绝不|hate|dislike|never use|avoid)\s*([^，。！？\n]{2,36})",
    re.I,
)
_PRIOR_RE = re.compile(
    r"(?:本质上|前提是|核心在于|第一性原理|我认为|在我看来|fundamentally|first principles|my prior is)\s*([^。！？\n]{4,60})",
    re.I,
)
_FRICTION_RE = re.compile(
    r"(?:^|[。！!，,；;\n]\s*)(?:(?:你(?:的)?(?:刚才|又|这次|这样|现在)?|这(?:个回答|语气|回复)|(?:你的?|这个)?(?:回答|回复|说话)(?:得)?|我(?:最)?(?:讨厌|反感|受不了)|请?(?:别|不要|不许)(?:再|用)?)(?:也|真的|太|很|有点|这么|总是|实在|像|在){0,3}|(?:your (?:answer|reply) (?:was|is|sounds)|you(?:'re| are| sound)|stop) (?:too |so )?)?(敷衍|客服腔|太啰嗦|跳步|胡编|答非所问|打官腔|机械|听不懂重点|robotic|evasive|hallucinat(?:ing|ed|ion))(?:我|了|啦|啊|吧|呢|呀|哦|一点|的回答|的回复|得很){0,3}(?=$|[，。！!,.；;\n])",
    re.I,
)
_CONCEPT_DEF_RE = re.compile(
    r"(?:定义|称为|叫做|所谓|概念|框架|定理|定律|原则|机制|范式|definition|concept|framework|invariant|principle)\s*[：:是为]?\s*([^。！？\n]{6,140})",
    re.I,
)
_BOUNDARY_RE = re.compile(
    r"(?:边界|适用条件|前提|仅在|局限|boundary|scope|only when|constraint)[：:是为]?\s*([^。！？\n]{4,100})",
    re.I,
)
_COUNTEREXAMPLE_RE = re.compile(
    r"(?:反例|例外|失效情况|打破|counterexample|exception|fails when)[：:是为]?\s*([^。！？\n]{4,100})",
    re.I,
)
_SUPERSEDE_CUE_RE = re.compile(
    r"(推翻|取代|重构|不再适用|修正之前|其实不对|supersede|replace previous|obsolete|refute)",
    re.I,
)
_DERIVATION_RE = re.compile(
    r"(?:第一步|第二步|第三步|首先|其次|最后|推导|步骤|step\s*1|step\s*2|therefore|hence)",
    re.I,
)
_PY_BLOCK_RE = re.compile(r"```python\s*([\s\S]*?)```", re.I)
_DEF_FN_RE = re.compile(r"^\s*def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)", re.M)

_REASONING_HABIT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("first_principles_decomposition", re.compile(r"(第一性原理|拆解|本质|公理|invariant|first principles)", re.I)),
    ("counterfactual_ablation", re.compile(r"(反事实|对照|消融|控制变量|counterfactual|ablation|baseline)", re.I)),
    ("falsification_and_counterexample", re.compile(r"(反例|证伪|边界条件|极端情况|counterexample|edge case|falsify)", re.I)),
    ("systems_and_dynamics_framing", re.compile(r"(状态机|闭环|反馈|动力学|半衰期|稳态|state machine|feedback loop|dynamics)", re.I)),
    ("mathematical_formalization", re.compile(r"(公式|定理|概率|熵|残差|帕累托|SPRT|Thompson|VAR\(1\)|entropy|Pareto)", re.I)),
]


def _quick_tokens(text: str) -> set[str]:
    low = (text or "").lower()
    out: set[str] = set(re.findall(r"[a-z0-9_]{2,}", low))
    for run in re.findall(r"[\u4e00-\u9fff\u3400-\u4dbf]+", low):
        if len(run) == 1:
            out.add(run)
        else:
            for i in range(len(run) - 1):
                out.add(run[i : i + 2])
    return out


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    return inter / float(len(a | b)) if inter else 0.0


def _merge_unique(existing: list[str], additions: list[str], cap: int = 24) -> list[str]:
    seen = {x.lower() for x in existing}
    out = list(existing)
    for item in additions:
        clean = item.strip()
        if not clean or clean.lower() in seen:
            continue
        seen.add(clean.lower())
        out.append(clean)
    return out[-cap:]


def distill_tier1_user_model(
    turns: list[dict[str, Any]],
    existing_model: dict[str, Any] | None,
    scp_prediction_error: float,
    source_handles: list[str],
) -> dict[str, Any] | None:
    """Keep forecast error in its EMA. Only explicit feedback describes friction."""
    user_texts = [str(t.get("text", "")).strip() for t in turns if str(t.get("role", "")) == "user" and str(t.get("text", "")).strip()]
    if not user_texts:
        return None

    prev_doc = (existing_model or {}).get("model") or {}
    vocab = list(prev_doc.get("conceptVocabulary") or [])
    habits = list(prev_doc.get("reasoningHabits") or [])
    priors = list(prev_doc.get("implicitPriors") or [])
    redlines = list(prev_doc.get("aestheticRedlines") or [])
    frictions = list(prev_doc.get("frictionTriggers") or [])

    new_vocab: list[str] = []
    new_habits: list[str] = []
    new_priors: list[str] = []
    new_redlines: list[str] = []
    new_frictions: list[str] = []

    for text in user_texts:
        for m in _QUOTED_TERM_RE.finditer(text):
            term = m.group(1).strip()
            if 2 <= len(term) <= 24:
                new_vocab.append(term)
        for m in _TECH_TERM_RE.finditer(text):
            tok = m.group(1)
            if len(tok) >= 3 and any(c.isupper() for c in tok):
                new_vocab.append(tok)
        for habit_name, pat in _REASONING_HABIT_PATTERNS:
            if pat.search(text):
                new_habits.append(habit_name)
        for m in _PRIOR_RE.finditer(text):
            new_priors.append(m.group(1).strip()[:80])
        for m in _REDLINE_RE.finditer(text):
            new_redlines.append(m.group(1).strip()[:60])
        fm = _FRICTION_RE.search(text)
        if fm:
            new_frictions.append(f"trigger:{fm.group(1)}")

    merged = {
        "conceptVocabulary": _merge_unique(vocab, new_vocab, 24),
        "reasoningHabits": _merge_unique(habits, new_habits, 12),
        "implicitPriors": _merge_unique(priors, new_priors, 12),
        "aestheticRedlines": _merge_unique(redlines, new_redlines, 12),
        "frictionTriggers": _merge_unique(
            [t for t in frictions if not t.startswith("high_pred_error_context:")], new_frictions, 12
        ),
    }

    prev_ema = float((existing_model or {}).get("predictionErrorEma", scp_prediction_error))
    next_ema = round(0.7 * prev_ema + 0.3 * max(0.0, float(scp_prediction_error)), 5)
    changed = (
        merged["conceptVocabulary"] != vocab
        or merged["reasoningHabits"] != habits
        or merged["implicitPriors"] != priors
        or merged["aestheticRedlines"] != redlines
        or merged["frictionTriggers"] != frictions
    )

    if not changed and existing_model is not None:
        return None

    return {
        "model": merged,
        "predictionErrorEma": next_ema,
        "evidenceHandles": source_handles[:8],
        "changed": changed,
    }


def distill_tier2_concept_crystals(
    turns: list[dict[str, Any]],
    existing_crystals: list[dict[str, Any]],
    source_handles: list[str],
) -> list[dict[str, Any]]:
    """Tier 2: Concept Crystals & ReasoningBank with bi-temporal `refines` / `superseded_by` lineage."""
    intents: list[dict[str, Any]] = []
    seen_names: set[str] = set()

    existing_indexed = [
        (
            str(c.get("crystalId", "")),
            str(c.get("name", "")),
            _quick_tokens(f"{c.get('name', '')} {c.get('definition', '')}"),
        )
        for c in existing_crystals
        if str(c.get("status", "")) in ("hypothesis", "verified")
    ]

    for turn in turns:
        text = str(turn.get("text", "")).strip()
        if len(text) < 18:
            continue

        def_m = _CONCEPT_DEF_RE.search(text)
        deriv_hit = bool(_DERIVATION_RE.search(text))
        if not def_m and not deriv_hit:
            continue

        quoted = _QUOTED_TERM_RE.search(text)
        kind = "reasoning_schema" if (deriv_hit and not def_m) else "concept_crystal"

        if quoted:
            name = quoted.group(1).strip()
        elif def_m:
            name = text[:28].replace("\n", " ").strip()
        else:
            name = f"推导范式：{text[:22].replace(chr(10), ' ').strip()}"

        name_key = name.lower()
        if not name or name_key in seen_names:
            continue
        seen_names.add(name_key)

        definition = def_m.group(1).strip() if def_m else text[:260]
        b_m = _BOUNDARY_RE.search(text)
        boundaries = b_m.group(1).strip() if b_m else "适用于当前论证前提成立的语境，跨域需重新验证边界。"
        counterexamples = [m.group(1).strip() for m in _COUNTEREXAMPLE_RE.finditer(text)][:4]

        derivation_steps: list[str] = []
        if deriv_hit:
            parts = [p.strip() for p in re.split(r"[。；;\n]+", text) if len(p.strip()) >= 4]
            derivation_steps = parts[:6]

        # Detect bi-temporal conceptual lineage against existing crystals
        cand_toks = _quick_tokens(f"{name} {definition}")
        relation_edge: dict[str, str] | None = None
        best_sim = 0.0
        best_target_id: str | None = None
        for cid, cname, ctoks in existing_indexed:
            sim = max(
                _jaccard(cand_toks, ctoks),
                1.0 if cname.lower() == name_key else 0.0,
            )
            if sim > best_sim:
                best_sim = sim
                best_target_id = cid

        if best_target_id and best_sim >= 0.28:
            edge_type = "superseded_by" if _SUPERSEDE_CUE_RE.search(text) else "refines"
            relation_edge = {
                "targetCrystalId": best_target_id,
                "edgeType": edge_type,
            }

        # Confidence stays moderate while in `hypothesis` until verified
        conf = 0.62 if (counterexamples or boundaries) else 0.52
        intents.append({
            "kind": kind,
            "name": name[:100],
            "definition": definition[:500],
            "boundaries": boundaries[:300],
            "counterexamples": counterexamples,
            "derivationSteps": derivation_steps,
            "confidence": round(conf, 3),
            "evidenceHandles": source_handles[:6],
            "relationEdge": relation_edge,
        })
        if len(intents) >= 4:
            break

    return intents


def distill_tier3_skill_candidates(
    turns: list[dict[str, Any]],
    existing_skills: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Tier 3: Extract algorithmic Python micro-tools / hot-patch formulas as `hypothesis` skills.
    Must pass `skill_sandbox.verify_skill_in_sandbox` before TS ever promotes them to `verified`.
    """
    existing_names = {str(s.get("toolName", "")).lower() for s in existing_skills}
    intents: list[dict[str, Any]] = []

    for turn in turns:
        text = str(turn.get("text", "")).strip()
        if "```python" not in text.lower():
            continue
        blocks = _PY_BLOCK_RE.findall(text)
        if not blocks:
            continue

        code_block = blocks[0].strip()
        test_block = blocks[1].strip() if len(blocks) >= 2 else ""

        fn_matches = _DEF_FN_RE.findall(code_block)
        if not fn_matches:
            continue

        # Separate non-test entry function and inline test functions if in single block
        entry_fn = None
        inline_tests = []
        for fname, _params in fn_matches:
            if fname.startswith("test_"):
                inline_tests.append(fname)
            elif entry_fn is None:
                entry_fn = fname

        if not entry_fn:
            continue

        tool_name = re.sub(r"[^a-z0-9_]", "_", entry_fn.lower())[:48]
        if not tool_name or tool_name in existing_names:
            continue

        if not test_block:
            if inline_tests:
                test_block = "\n".join(f"{t}()" for t in inline_tests)
            else:
                # Require explicit unit test or deterministic smoke call; leave minimal self-check
                test_block = f"def test_callable():\n    assert callable({entry_fn})\n"

        skill_kind = "sidecar_hotpatch" if ("hotpatch" in text.lower() or "score_" in tool_name) else "micro_tool"
        existing_names.add(tool_name)
        intents.append({
            "name": f"Distilled skill: {entry_fn}",
            "description": text.split("```")[0].strip()[:240] or f"Python micro-tool `{entry_fn}` distilled from dialogue",
            "toolName": tool_name,
            "skillKind": skill_kind,
            "inputSchema": {
                "type": "object",
                "additionalProperties": True,
                "description": f"Arguments forwarded to `{entry_fn}`",
            },
            "outputSchema": {
                "type": "object",
                "additionalProperties": True,
            },
            "pythonCode": code_block,
            "unitTestCode": test_block,
        })
        if len(intents) >= 2:
            break

    return intents


def distill_cognitive_tiers(payload: dict[str, Any], _meta: dict[str, Any] | None = None) -> dict[str, Any]:
    """Unified Sidecar RPC entry point for `distill.extract` (3-Tier LivingMemory x RSI Distillation)."""
    raw_turns = list(payload.get("turns") or [])
    turns = coalesce_multi_bubble_turns(raw_turns, window_sec=DEFAULT_MULTI_BUBBLE_WINDOW_SEC)
    scp_err = float(payload.get("scpPredictionError", 0.0) or 0.0)
    existing_um = payload.get("existingUserModel")
    existing_crystals = list(payload.get("existingCrystals") or [])
    existing_skills = list(payload.get("existingSkills") or [])
    source_handles = [str(h) for h in (payload.get("sourceHandles") or []) if h]

    um_intent = distill_tier1_user_model(turns, existing_um, scp_err, source_handles)
    crystal_intents = distill_tier2_concept_crystals(turns, existing_crystals, source_handles)
    skill_intents = distill_tier3_skill_candidates(turns, existing_skills)

    notes = [
        f"raw_turns:{len(raw_turns)}",
        f"coalesced_turns:{len(turns)}",
        f"tier1_changed:{bool(um_intent and um_intent.get('changed'))}",
        f"tier2_crystals:{len(crystal_intents)}",
        f"tier3_skills:{len(skill_intents)}",
    ]
    return {
        "userModelIntent": um_intent,
        "crystalIntents": crystal_intents,
        "skillIntents": skill_intents,
        "auditNotes": notes,
    }
