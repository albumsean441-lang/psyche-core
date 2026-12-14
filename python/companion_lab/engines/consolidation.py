"""Read-only SQLite LivingMemory Consolidation Engine (memory.consolidate).

Architecture invariant:
  - Opens SQLite strictly in READ-ONLY mode (`?mode=ro`).
  - NEVER mutates SQLite directly; computes deterministic Write Intents
    (half-life decay, access reinforcement, FadeMem aging, bi-temporal conflict
    detection & supersede edges) returned as JSON for transactional write-back
    by TypeScript `CompanionStorage.applyConsolidationIntents`.
  - Enforces strict 3D Scope ACL and epistemic safety (dream/fiction memories
    NEVER supersede reality/user_claim memories).
"""

from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3
from typing import Any

import numpy as np

from ..empirical_priors import resolve_living_memory_priors


BASE_HALF_LIFE_BY_KIND: dict[str, float] = {
    "relational_bond": 90.0,
    "semantic_fact": 45.0,
    "expression_rule": 45.0,
    "episode": 28.0,
    "life_trace": 18.0,
}

UPDATE_MARKER_RE = re.compile(
    r"(改[成去了为]?|换[成了]?|不再|其实|现在|已经|取消|放弃|搬到|搬去|变成|不是|没去|决定不|转行|辞职|分手|戒了|退掉|"
    r"\b(?:instead|no longer|switched|changed|moved to|stopped|quit|cancelled|canceled|not anymore)\b)",
    re.IGNORECASE,
)

NEGATION_RE = re.compile(
    r"(不喜欢|讨厌|不爱|不喝|不吃|不住|不去|不想|不再|没[有去]?|取消|放弃|戒掉|戒了|"
    r"\b(?:dislike|hate|don't|do not|never|stopped|quit|cancelled|canceled|no longer|not)\b)",
    re.IGNORECASE,
)

AFFIRMATIVE_RE = re.compile(
    r"(喜欢|爱[喝吃看]?|住在|在学|打算|计划|准备去|每天|习惯|养了|常用|"
    r"\b(?:like|love|prefer|live in|plan to|going to|enjoy|usually)\b)",
    re.IGNORECASE,
)

NON_FACTUAL_EPISTEMICS = {"dream", "fiction"}
FACTUAL_EPISTEMICS = {"reality", "user_claim", "plan"}

STOP_TOKENS = {
    "的", "了", "是", "在", "我", "你", "他", "她", "它", "们", "也", "都", "就", "还", "很", "这", "那",
    "有", "和", "跟", "说", "到", "去", "会", "要", "把", "被", "啊", "呢", "吧", "吗", "呀", "么",
    "the", "a", "an", "is", "are", "was", "were", "to", "of", "in", "on", "at", "for", "and", "or", "i", "you",
}


def _parse_iso(raw: str | None) -> datetime | None:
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
        return dt.astimezone(timezone.utc)
    except ValueError:
        return None


def _extract_tokens(text: str) -> set[str]:
    lowered = text.lower()
    out: set[str] = set()
    for word in re.findall(r"[a-z0-9_]{2,}", lowered):
        if word not in STOP_TOKENS:
            out.add(word)
    cjk_runs = re.findall(r"[\u4e00-\u9fff\u3400-\u4dbf]+", lowered)
    for run in cjk_runs:
        if len(run) == 1:
            if run not in STOP_TOKENS:
                out.add(run)
        else:
            for i in range(len(run) - 1):
                bg = run[i : i + 2]
                if bg[0] in STOP_TOKENS and bg[1] in STOP_TOKENS:
                    continue
                out.add(bg)
    return out


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    if inter == 0:
        return 0.0
    return inter / float(len(a | b))


def _clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def _effective_timestamp(row: sqlite3.Row) -> datetime:
    for col in ("event_at", "ingested_at"):
        parsed = _parse_iso(row[col])
        if parsed is not None:
            return parsed
    return datetime(1970, 1, 1, tzinfo=timezone.utc)


def _last_activity_timestamp(row: sqlite3.Row) -> datetime:
    for col in ("last_hit_at", "event_at", "ingested_at"):
        parsed = _parse_iso(row[col])
        if parsed is not None:
            return parsed
    return datetime(1970, 1, 1, tzinfo=timezone.utc)


def consolidate_memories(payload: dict[str, Any]) -> dict[str, Any]:
    db_path = str(payload.get("dbPath", ""))
    role_id = str(payload.get("roleId", ""))
    audience_id = str(payload.get("audienceId", ""))
    now_iso = str(payload.get("nowIso", "")) or datetime.now(timezone.utc).isoformat()
    now_dt = _parse_iso(now_iso) or datetime.now(timezone.utc)

    allowed_vis = [str(v) for v in (payload.get("allowedVisibilities") or [])]
    explicit_field = str(payload.get("fieldType", "") or "").strip()
    if explicit_field:
        field_type = explicit_field
    elif "group_public" in allowed_vis and "private_only" not in allowed_vis:
        field_type = "public_group"
    elif "private_only" in allowed_vis:
        field_type = "private_dm"
    else:
        field_type = "session_isolated"

    lm_priors = resolve_living_memory_priors(field_type)
    half_life_table: dict[str, float] = lm_priors["BASE_HALF_LIFE_BY_KIND"]
    fade_threshold = float(
        payload["fadeMemAgeThreshold"]
        if payload.get("fadeMemAgeThreshold") is not None
        else lm_priors["fadeMemAgeThreshold"]
    )
    cooldown_days = float(
        payload["fadeMemCooldownDays"]
        if payload.get("fadeMemCooldownDays") is not None
        else lm_priors["fadeMemCooldownDays"]
    )
    max_conflicts = max(1, int(payload.get("maxConflictsPerCycle", 12)))
    auto_supersede_conf = float(payload.get("autoSupersedeConfidence", 0.75))

    uri = Path(db_path).resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row

    try:
        params: list[Any] = [role_id, audience_id]
        vis_clause = ""
        if allowed_vis:
            ph = ",".join("?" for _ in allowed_vis)
            vis_clause = f"AND m.visibility IN ({ph})"
            params.extend(allowed_vis)

        rows = conn.execute(
            f"""
            SELECT m.*, COALESCE(ro.handle, 'mem/' || m.mem_id) AS recall_handle
            FROM memories m
            LEFT JOIN recall_objects ro
              ON ro.target_table = 'memories'
             AND ro.target_pk = m.mem_id
             AND ro.role_id = m.role_id
             AND ro.audience_id = m.audience_id
             AND ro.visibility = m.visibility
            WHERE m.role_id = ?
              AND m.audience_id = ?
              {vis_clause}
              AND m.status IN ('active', 'adopted')
            ORDER BY COALESCE(m.event_at, m.ingested_at) ASC, m.mem_id ASC
            """,
            params,
        ).fetchall()

        existing_conflict_pairs: set[tuple[str, str]] = set()
        if rows:
            mids = [str(r["mem_id"]) for r in rows]
            mph = ",".join("?" for _ in mids)
            crows = conn.execute(
                f"SELECT new_mem_id, old_mem_id FROM memory_conflicts WHERE new_mem_id IN ({mph}) OR old_mem_id IN ({mph})",
                [*mids, *mids],
            ).fetchall()
            for cr in crows:
                existing_conflict_pairs.add((str(cr["new_mem_id"]), str(cr["old_mem_id"])))
                existing_conflict_pairs.add((str(cr["old_mem_id"]), str(cr["new_mem_id"])))

        updates_by_mem: dict[str, dict[str, Any]] = {}
        reinforced_count = 0
        aged_count = 0
        superseded_ids: set[str] = set()

        # Pass 1: Half-life decay, access reinforcement & FadeMem cooldown aging
        for row in rows:
            mem_id = str(row["mem_id"])
            kind = str(row["kind"])
            source_kind = str(row["source_kind"])
            cur_status = str(row["status"])
            cur_half_life = max(1.0, float(row["half_life_days"]))
            cur_rel = float(row["relevancy"])
            hit_count = max(0, int(row["hit_count"]))
            validated_count = max(1, int(row["validated_count"]))
            arousal = float(row["arousal"])
            importance = float(row["importance"])
            essential = bool(int(row["essential"]))

            last_dt = _last_activity_timestamp(row)
            elapsed_days = max(0.0, (now_dt - last_dt).total_seconds() / 86400.0)

            base_h = half_life_table.get(kind, BASE_HALF_LIFE_BY_KIND.get(kind, 28.0))
            evidence_mult = (
                1.0
                + 0.30 * math.log1p(hit_count)
                + 0.45 * math.log1p(max(0, validated_count - 1))
                + 0.40 * arousal
                + 0.35 * importance
                + (1.5 if essential else 0.0)
            )
            target_h = _clamp(base_h * evidence_mult, 4.0, 365.0)
            if hit_count > 0 or validated_count > 1:
                next_half_life = round(max(cur_half_life, target_h), 2)
            else:
                next_half_life = round(cur_half_life, 2)

            retention = math.exp(-elapsed_days * math.log(2.0) / max(1.0, next_half_life))
            access_bonus = 0.25 * min(1.0, math.log1p(hit_count + max(0, validated_count - 1)) / 2.0)
            next_rel = round(
                _clamp(
                    0.50 + 0.50 * retention + access_bonus + 0.15 * importance + 0.10 * arousal,
                    0.5,
                    1.5,
                ),
                4,
            )

            next_status = cur_status
            reason = "steady"
            if (
                not essential
                and source_kind != "episode_digest"
                and retention < fade_threshold
                and elapsed_days >= cooldown_days
            ):
                next_status = "aged"
                reason = "fademem_half_life_decay"
                aged_count += 1
            elif next_half_life > cur_half_life + 0.49 or next_rel > cur_rel + 0.03:
                reason = "access_or_validation_reinforcement"
                reinforced_count += 1
            elif next_rel < cur_rel - 0.03:
                reason = "temporal_relevancy_decay"

            if (
                next_status != cur_status
                or abs(next_half_life - cur_half_life) >= 0.5
                or abs(next_rel - cur_rel) >= 0.03
            ):
                updates_by_mem[mem_id] = {
                    "memId": mem_id,
                    "nextHalfLifeDays": next_half_life,
                    "nextRelevancy": next_rel,
                    "nextStatus": next_status,
                    "validTo": None,
                    "closedAt": None,
                    "supersededBy": None,
                    "retentionScore": round(retention, 4),
                    "reason": reason,
                }

        # Pass 2: Bi-temporal old/new conflict detection (strictly within identical visibility & owner)
        # A deterministic episode is a transcript fragment, not a mutable fact.
        # Earlier builds sometimes indexed IM headers instead of the speaker's words.
        # Keep aging and recall independent from the factual conflict pass.
        candidates = [
            r for r in rows
            if r["source_kind"] != "episode_digest"
            and not (
                r["source_kind"] == "extract_deterministic"
                and (
                    r["kind"] == "episode"
                    or re.match(r"^\s*(?:<dsh_im_|<system-reminder\b|\[model changed:)", r["content"], re.I)
                )
            )
        ]
        tok_cache: dict[str, tuple[set[str], set[str]]] = {}
        for r in candidates:
            mid = str(r["mem_id"])
            tok_cache[mid] = (
                _extract_tokens(str(r["title"])),
                _extract_tokens(f"{r['title']} {r['content']}"),
            )

        new_conflicts: list[dict[str, Any]] = []
        edge_intents: list[dict[str, Any]] = []
        superseded_count = 0

        for i in range(len(candidates)):
            older = candidates[i]
            old_id = str(older["mem_id"])
            if old_id in superseded_ids:
                continue
            old_ts = _effective_timestamp(older)
            old_title_toks, old_body_toks = tok_cache[old_id]
            old_text = f"{older['title']} {older['content']}"
            old_neg = bool(NEGATION_RE.search(old_text))
            old_aff = bool(AFFIRMATIVE_RE.search(old_text))
            old_ep = str(older["epistemic_kind"])

            for j in range(i + 1, len(candidates)):
                if len(new_conflicts) >= max_conflicts:
                    break
                newer = candidates[j]
                new_id = str(newer["mem_id"])
                if old_id == new_id or (new_id, old_id) in existing_conflict_pairs:
                    continue
                # Strict 3D visibility & owner partition
                if str(newer["visibility"]) != str(older["visibility"]):
                    continue
                if newer["owner_person_id"] != older["owner_person_id"]:
                    continue
                if str(newer["kind"]) != str(older["kind"]):
                    continue
                if str(newer["checksum"]) == str(older["checksum"]):
                    continue

                new_ep = str(newer["epistemic_kind"])
                # Epistemic invariant: dreams & fiction never contradict/supersede factual memories
                if new_ep in NON_FACTUAL_EPISTEMICS or old_ep in NON_FACTUAL_EPISTEMICS:
                    continue

                new_ts = _effective_timestamp(newer)
                if new_ts < old_ts:
                    continue

                new_title_toks, new_body_toks = tok_cache[new_id]
                title_sim = _jaccard(old_title_toks, new_title_toks)
                body_sim = _jaccard(old_body_toks, new_body_toks)
                shared_tokens = sorted(old_body_toks & new_body_toks)

                # Need meaningful shared subject matter, but not near-identical duplicate phrasing
                subject_overlap = max(title_sim, body_sim)
                if subject_overlap < 0.20 or len(shared_tokens) < 2 or body_sim >= 0.90:
                    continue

                new_text = f"{newer['title']} {newer['content']}"
                new_has_update = bool(UPDATE_MARKER_RE.search(new_text))
                new_neg = bool(NEGATION_RE.search(new_text))
                new_aff = bool(AFFIRMATIVE_RE.search(new_text))

                polarity_flip = (
                    (old_aff and new_neg and not old_neg)
                    or (old_neg and new_aff and not new_neg)
                    or (abs(float(newer["valence"]) - float(older["valence"])) >= 0.70 and subject_overlap >= 0.28)
                )
                plan_realized = old_ep == "plan" and new_ep in ("reality", "user_claim") and subject_overlap >= 0.30
                high_title_divergence = title_sim >= 0.45 and body_sim < 0.72

                if not (new_has_update or polarity_flip or plan_realized or high_title_divergence):
                    continue

                basis = (
                    "polarity_reversal"
                    if polarity_flip
                    else "plan_status_update"
                    if plan_realized
                    else "bitemporal_fact_update"
                    if new_has_update
                    else "subject_content_divergence"
                )

                old_essential = bool(int(older["essential"]))
                new_conf = float(newer["confidence"])
                can_auto_supersede = (
                    not old_essential
                    and new_ep in ("reality", "user_claim")
                    and old_ep in FACTUAL_EPISTEMICS | {"inferred"}
                    and new_conf >= auto_supersede_conf
                    and (new_has_update or polarity_flip or plan_realized)
                )

                conflict_id = "conf_" + hashlib.sha256(
                    f"{role_id}|{audience_id}|{new_id}|{old_id}".encode("utf-8")
                ).hexdigest()[:16]
                existing_conflict_pairs.add((new_id, old_id))

                evidence = {
                    "titleSim": round(title_sim, 4),
                    "bodySim": round(body_sim, 4),
                    "sharedTokens": shared_tokens[:8],
                    "hasUpdateMarker": new_has_update,
                    "polarityFlip": polarity_flip,
                    "planRealized": plan_realized,
                    "oldEpistemic": old_ep,
                    "newEpistemic": new_ep,
                }

                old_handle = str(older["recall_handle"])
                new_handle = str(newer["recall_handle"])

                if can_auto_supersede:
                    pre_verdict = "supersede_old"
                    c_status = "approved"
                    pre_reason = f"Newer {new_ep} ({basis}) supersedes earlier {old_ep}"
                    superseded_ids.add(old_id)
                    superseded_count += 1

                    # Preserve/merge any Pass-1 update on old_id
                    prev_upd = updates_by_mem.get(old_id)
                    updates_by_mem[old_id] = {
                        "memId": old_id,
                        "nextHalfLifeDays": prev_upd["nextHalfLifeDays"] if prev_upd else round(float(older["half_life_days"]), 2),
                        "nextRelevancy": prev_upd["nextRelevancy"] if prev_upd else round(_clamp(float(older["relevancy"]) * 0.75, 0.5, 1.5), 4),
                        "nextStatus": "aged",
                        "validTo": str(newer["event_at"] or newer["ingested_at"] or now_iso),
                        "closedAt": now_iso,
                        "supersededBy": new_id,
                        "retentionScore": prev_upd["retentionScore"] if prev_upd else 0.0,
                        "reason": f"superseded_by:{new_id}:{basis}",
                    }
                    edge_intents.append({
                        "srcHandle": new_handle,
                        "dstHandle": old_handle,
                        "edgeType": "supersedes",
                        "weight": 1.0,
                        "validAt": now_iso,
                        "instructionHint": f"Supersedes earlier memory ({basis})",
                    })
                else:
                    pre_verdict = "needs_review"
                    c_status = "pending"
                    pre_reason = (
                        "Essential memory protected from silent supersede"
                        if old_essential
                        else f"Potential conflict ({basis}) awaiting confirmation"
                    )
                    edge_intents.append({
                        "srcHandle": new_handle,
                        "dstHandle": old_handle,
                        "edgeType": "conflicts_with",
                        "weight": 0.85,
                        "validAt": now_iso,
                        "instructionHint": f"Potential bi-temporal conflict ({basis})",
                    })

                new_conflicts.append({
                    "conflictId": conflict_id,
                    "newMemId": new_id,
                    "oldMemId": old_id,
                    "basis": basis,
                    "evidenceJson": json.dumps(evidence, ensure_ascii=False),
                    "preVerdict": pre_verdict,
                    "preReason": pre_reason,
                    "status": c_status,
                })
                if can_auto_supersede:
                    break

        # Pass 3: Union-Find Semantic Clustering for low-importance old memories
        # (aligned with `astrbot_plugin_livingmemory/core/managers/consolidation_manager.py`)
        cluster_enabled = payload.get("clusterEnabled", True) is not False
        cluster_max_imp = float(payload.get("clusterMaxImportance", 0.50))
        cluster_min_age = float(payload.get("clusterMinAgeDays", 7.0))
        cluster_sim_thresh = float(payload.get("clusterSimilarityThreshold", 0.70))
        cluster_min_size = max(2, int(payload.get("clusterMinGroupSize", 3)))
        cluster_max_size = max(cluster_min_size, int(payload.get("clusterMaxGroupSize", 12)))

        cluster_groups: list[dict[str, Any]] = []
        if cluster_enabled and len(candidates) >= cluster_min_size:
            cluster_cands: list[sqlite3.Row] = []
            for r in candidates:
                mid = str(r["mem_id"])
                if mid in superseded_ids:
                    continue
                if bool(int(r["essential"])):
                    continue
                if float(r["importance"]) > cluster_max_imp:
                    continue
                age_days = max(0.0, (now_dt - _effective_timestamp(r)).total_seconds() / 86400.0)
                if age_days < cluster_min_age:
                    continue
                cluster_cands.append(r)

            if len(cluster_cands) >= cluster_min_size:
                # Optional dense embeddings per candidate
                vec_by_mem: dict[str, np.ndarray] = {}
                cmids = [str(r["mem_id"]) for r in cluster_cands]
                cph = ",".join("?" for _ in cmids)
                for vr in conn.execute(
                    f"SELECT mem_id, embedding FROM memories_vec_chunks WHERE mem_id IN ({cph}) AND chunk_seq = 0",
                    cmids,
                ).fetchall():
                    arr = np.frombuffer(vr["embedding"], dtype=np.float32)
                    if arr.size > 0 and float(np.linalg.norm(arr)) > 1e-8:
                        vec_by_mem[str(vr["mem_id"])] = arr

                # Compute pairwise similarity strictly within identical (visibility, owner)
                sim_pairs: list[tuple[float, str, str]] = []
                for idx_a in range(len(cluster_cands)):
                    ra = cluster_cands[idx_a]
                    ma = str(ra["mem_id"])
                    va = vec_by_mem.get(ma)
                    ta = tok_cache[ma][1]
                    for idx_b in range(idx_a + 1, len(cluster_cands)):
                        rb = cluster_cands[idx_b]
                        if str(rb["visibility"]) != str(ra["visibility"]):
                            continue
                        if rb["owner_person_id"] != ra["owner_person_id"]:
                            continue
                        mb = str(rb["mem_id"])
                        vb = vec_by_mem.get(mb)
                        if va is not None and vb is not None and va.shape == vb.shape:
                            sim = float(np.dot(va, vb) / (float(np.linalg.norm(va)) * float(np.linalg.norm(vb))))
                        else:
                            sim = _jaccard(ta, tok_cache[mb][1])
                        if sim >= cluster_sim_thresh:
                            sim_pairs.append((sim, ma, mb))

                sim_pairs.sort(key=lambda item: item[0], reverse=True)
                parent: dict[str, str] = {m: m for m in cmids}
                comp_size: dict[str, int] = {m: 1 for m in cmids}

                def _uf_find(x: str) -> str:
                    while parent[x] != x:
                        parent[x] = parent[parent[x]]
                        x = parent[x]
                    return x

                def _uf_union(a: str, b: str) -> None:
                    ra_root, rb_root = _uf_find(a), _uf_find(b)
                    if ra_root == rb_root or comp_size[ra_root] + comp_size[rb_root] > cluster_max_size:
                        return
                    parent[ra_root] = rb_root
                    comp_size[rb_root] += comp_size[ra_root]

                pair_sims: dict[tuple[str, str], float] = {}
                for sim, ma, mb in sim_pairs:
                    _uf_union(ma, mb)
                    pair_sims[(ma, mb)] = sim
                    pair_sims[(mb, ma)] = sim

                row_map = {str(r["mem_id"]): r for r in cluster_cands}
                buckets: dict[str, list[str]] = {}
                for m in cmids:
                    buckets.setdefault(_uf_find(m), []).append(m)

                for members in sorted(buckets.values(), key=len, reverse=True):
                    if len(members) < cluster_min_size:
                        continue
                    members.sort()
                    sims = [
                        pair_sims[(members[a], members[b])]
                        for a in range(len(members))
                        for b in range(a + 1, len(members))
                        if (members[a], members[b]) in pair_sims
                    ]
                    avg_sim = sum(sims) / len(sims) if sims else cluster_sim_thresh
                    vis = str(row_map[members[0]]["visibility"])
                    titles = [str(row_map[m]["title"]).strip() for m in members]
                    snippets = [str(row_map[m]["first_person_cue"] or row_map[m]["content"]).strip() for m in members]
                    cid = "cls_" + hashlib.sha256(
                        f"{role_id}|{audience_id}|{'|'.join(members)}".encode("utf-8")
                    ).hexdigest()[:12]
                    cluster_groups.append({
                        "clusterId": cid,
                        "roleId": role_id,
                        "audienceId": audience_id,
                        "visibility": vis,
                        "memberMemIds": members,
                        "avgSimilarity": round(avg_sim, 4),
                        "suggestedTitle": f"归并摘要：{titles[0][:24]} 等 {len(members)} 条",
                        "suggestedSummary": "；".join(dict.fromkeys(s[:80] for s in snippets if s))[:360],
                    })
                    if len(cluster_groups) >= 5:
                        break

        return {
            "scannedCount": len(rows),
            "memoryUpdates": list(updates_by_mem.values()),
            "newConflicts": new_conflicts,
            "edgeIntents": edge_intents,
            "invalidateEdges": [],
            "clusterGroups": cluster_groups,
            "stats": {
                "reinforcedCount": reinforced_count,
                "agedCount": aged_count,
                "conflictCount": len(new_conflicts),
                "supersededCount": superseded_count,
                "clusterGroupCount": len(cluster_groups),
            },
        }
    finally:
        conn.close()
