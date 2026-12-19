"""Read-only SQLite Dual-Route Hybrid Retrieval Engine (LivingMemory v2).

Unites:
  1. Single-source TS tokenization (`tokenizerVersion` verified) + strict 3D Scope ACL.
  2. Dual-Route 4-Mode Fusion (`astrbot_plugin_livingmemory` aligned):
     - Document Route: FTS5 BM25 + Dense Vector (`memories_vec_chunks`), Min-Max score
       fusion with cross-signal agreement bonus (or RRF).
     - Graph Route: `recall_edges` Personalized PageRank + graph preview keyword coverage.
     - Query Intent Dynamic Route Weighting (`relationship` / `temporal` / `factual`),
       cross-route bonus (+0.08), and Graph Presence Floor when `k >= 5`.
  3. Typed `memory_atoms` Expiry Filter: drops memories whose attached atoms are all
     expired/forgotten so expired `planned` tasks never resurface.
  4. MMR Diversity Reranking (`mmrLambda`, default 0.7) to suppress near-duplicate recall.
  5. Optional Channel Public + Personal Joint Recall with guaranteed min-slot floors
     (`minUserSlots` / `minChannelSlots`), strictly blocking `private_only` on channel scopes.
  6. Explainable `recallTrace` telemetry returned on every call.
"""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import math
import re
import sqlite3
import time
from typing import Any

import numpy as np


EXPECTED_TOKENIZER_VERSION = "ts-cjk-bigram-stem-v1"
MIN_VECTOR_ONLY_SIMILARITY = 0.16

_RELATION_TERMS = (
    "谁", "和谁", "关系", "认识", "朋友", "同事", "家人", "父母", "妈妈", "爸爸",
    "老师", "同学", "对象", "闺蜜", "室友", "partner", "friend", "relationship", "with whom",
)
_TEMPORAL_TERMS = (
    "上次", "昨天", "前天", "刚才", "之前", "什么时候", "哪天", "最近", "上周", "明天",
    "last time", "yesterday", "recently", "when", "tomorrow",
)
_FACTUAL_TERMS = (
    "是什么", "什么是", "解释", "定义", "怎么", "如何", "why", "what is", "explain", "define", "how to",
)


def _route_weights_for_query(
    query: str,
    *,
    base_document: float = 0.65,
    base_graph: float = 0.35,
    dynamic: bool = True,
) -> tuple[float, float, str]:
    if not dynamic:
        return base_document, base_graph, "fixed"

    normalized = (query or "").casefold()
    relation_hit = any(term in normalized for term in _RELATION_TERMS)
    temporal_hit = any(term in normalized for term in _TEMPORAL_TERMS)
    factual_hit = any(term in normalized for term in _FACTUAL_TERMS)

    doc_w = base_document
    graph_w = base_graph
    intent = "default"

    if relation_hit:
        graph_w += 0.20
        doc_w -= 0.20
        intent = "relationship"
    if temporal_hit:
        graph_w += 0.10
        doc_w -= 0.10
        intent = "temporal" if intent == "default" else f"{intent}+temporal"
    if factual_hit and not relation_hit:
        doc_w += 0.15
        graph_w -= 0.15
        intent = "factual" if intent == "default" else f"{intent}+factual"

    doc_w = max(0.15, min(0.90, doc_w))
    graph_w = max(0.10, min(0.85, graph_w))
    total = doc_w + graph_w
    return doc_w / total, graph_w / total, intent


def _quick_tokens(text: str) -> set[str]:
    lowered = (text or "").lower()
    out: set[str] = set(re.findall(r"[a-z0-9_]{2,}", lowered))
    for run in re.findall(r"[\u4e00-\u9fff\u3400-\u4dbf]+", lowered):
        if len(run) == 1:
            out.add(run)
        else:
            for i in range(len(run) - 1):
                out.add(run[i : i + 2])
    return out


def _jaccard_tokens(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    if inter == 0:
        return 0.0
    return inter / float(len(a | b))


def _min_max_norm(scores: dict[str, float]) -> dict[str, float]:
    if not scores:
        return {}
    lo = min(scores.values())
    hi = max(scores.values())
    if hi - lo < 1e-9:
        return {k: 1.0 for k in scores}
    return {k: (v - lo) / (hi - lo) for k, v in scores.items()}


def _has_table(conn: sqlite3.Connection, table_name: str) -> bool:
    row = conn.execute(
        "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ?",
        (table_name,),
    ).fetchone()
    return row is not None


def _ppr_over_handles(
    conn: sqlite3.Connection,
    seed_handles: list[str],
    *,
    role_id: str,
    allowed_audiences: list[str],
    visibilities: list[str],
    strict_privacy: bool = True,
    damping: float = 0.85,
    iterations: int = 12,
) -> dict[str, float]:
    if not seed_handles or not visibilities:
        return {}
    vph = ",".join("?" for _ in visibilities)
    if strict_privacy and allowed_audiences:
        aph = ",".join("?" for _ in allowed_audiences)
        edges = conn.execute(
            f"""
            SELECT e.src_handle, e.dst_handle, e.weight
            FROM recall_edges e
            JOIN recall_objects o1 ON o1.handle = e.src_handle
            JOIN recall_objects o2 ON o2.handle = e.dst_handle
            WHERE e.invalid_at IS NULL
              AND o1.role_id = ? AND o1.audience_id IN ({aph}) AND o1.visibility IN ({vph})
              AND o2.role_id = ? AND o2.audience_id IN ({aph}) AND o2.visibility IN ({vph})
            """,
            [role_id, *allowed_audiences, *visibilities, role_id, *allowed_audiences, *visibilities],
        ).fetchall()
    else:
        edges = conn.execute(
            f"""
            SELECT e.src_handle, e.dst_handle, e.weight
            FROM recall_edges e
            JOIN recall_objects o1 ON o1.handle = e.src_handle
            JOIN recall_objects o2 ON o2.handle = e.dst_handle
            WHERE e.invalid_at IS NULL
              AND o1.role_id = ? AND o1.visibility IN ({vph})
              AND o2.role_id = ? AND o2.visibility IN ({vph})
            """,
            [role_id, *visibilities, role_id, *visibilities],
        ).fetchall()
    if not edges:
        return {h: 1.0 / len(seed_handles) for h in seed_handles}

    adj: dict[str, dict[str, float]] = {}
    nodes_set: set[str] = set(seed_handles)
    for row in edges:
        u, v, w = str(row["src_handle"]), str(row["dst_handle"]), max(0.01, float(row["weight"]))
        nodes_set.add(u)
        nodes_set.add(v)
        adj.setdefault(u, {})[v] = adj.get(u, {}).get(v, 0.0) + w
        adj.setdefault(v, {})[u] = adj.get(v, {}).get(u, 0.0) + w

    nodes = sorted(nodes_set)
    seed_set = set(seed_handles)
    n_seed = len(seed_set)
    scores = {node: (1.0 / n_seed if node in seed_set else 0.0) for node in nodes}
    out_w = {node: sum(adj.get(node, {}).values()) for node in nodes}

    for _ in range(iterations):
        nxt = {node: ((1.0 - damping) / n_seed if node in seed_set else 0.0) for node in nodes}
        dangling = sum(scores[node] for node in nodes if out_w[node] <= 0.0)
        for node in nodes:
            ow = out_w[node]
            if ow <= 0.0:
                continue
            share = damping * scores[node] / ow
            for nb, w in adj[node].items():
                nxt[nb] += share * w
        if dangling > 0.0:
            for s in seed_set:
                nxt[s] += damping * dangling / n_seed
        scores = nxt
    return scores


def _apply_mmr(
    ranked: list[dict[str, Any]],
    *,
    mmr_lambda: float,
    limit: int,
    token_cache: dict[str, set[str]],
    vec_cache: dict[str, np.ndarray],
) -> tuple[list[dict[str, Any]], int]:
    if len(ranked) <= 1 or mmr_lambda >= 0.999:
        return ranked, 0

    lam = max(0.2, min(1.0, float(mmr_lambda)))
    pool = list(ranked)
    selected: list[dict[str, Any]] = []
    filtered_count = 0

    # Keep picking next best MMR candidate until we have enough or exhaust pool
    target_n = min(len(pool), max(limit * 2, 6))
    while pool and len(selected) < target_n:
        if not selected:
            selected.append(pool.pop(0))
            continue

        best_idx = 0
        best_mmr = -1e9
        best_max_sim = 0.0
        for idx, cand in enumerate(pool):
            mid = cand["_mem_id"]
            rel = float(cand["finalScore"])
            max_sim = 0.0
            cand_vec = vec_cache.get(mid)
            cand_tok = token_cache.get(mid, set())
            for chosen in selected:
                cmid = chosen["_mem_id"]
                sim = 0.0
                cvec = vec_cache.get(cmid)
                if cand_vec is not None and cvec is not None and cand_vec.shape == cvec.shape:
                    n1 = float(np.linalg.norm(cand_vec))
                    n2 = float(np.linalg.norm(cvec))
                    if n1 > 1e-8 and n2 > 1e-8:
                        sim = max(0.0, float(np.dot(cand_vec, cvec) / (n1 * n2)))
                tok_sim = _jaccard_tokens(cand_tok, token_cache.get(cmid, set()))
                sim = max(sim, tok_sim)
                if sim > max_sim:
                    max_sim = sim
            mmr_score = lam * rel - (1.0 - lam) * max_sim
            if mmr_score > best_mmr:
                best_mmr = mmr_score
                best_idx = idx
                best_max_sim = max_sim

        picked = pool.pop(best_idx)
        # Near-identical redundant memory suppression (>0.92 overlap with an already selected item)
        if best_max_sim >= 0.92 and len(selected) >= 1:
            filtered_count += 1
            continue
        selected.append(picked)

    # Append remaining unvisited tail for spill tracking
    selected.extend(pool)
    return selected, filtered_count


def _apply_channel_slot_floors(
    items: list[dict[str, Any]],
    *,
    max_cards: int,
    min_user_slots: int,
    min_channel_slots: int,
) -> tuple[list[dict[str, Any]], int, int]:
    """Reserve guaranteed floor slots for personal vs channel-public scopes when both exist."""
    if not items or max_cards <= 0:
        return [], 0, 0

    user_items = [x for x in items if x.get("sourceScope") != "channel"]
    chan_items = [x for x in items if x.get("sourceScope") == "channel"]
    if not chan_items or not user_items:
        trimmed = items[:max_cards]
        u_used = sum(1 for x in trimmed if x.get("sourceScope") != "channel")
        c_used = sum(1 for x in trimmed if x.get("sourceScope") == "channel")
        return trimmed, u_used, c_used

    u_floor = min(len(user_items), max(0, min_user_slots), max_cards)
    c_floor = min(len(chan_items), max(0, min_channel_slots), max(0, max_cards - u_floor))

    chosen: list[dict[str, Any]] = []
    chosen_ids: set[str] = set()

    for it in user_items[:u_floor]:
        chosen.append(it)
        chosen_ids.add(it["handle"])
    for it in chan_items[:c_floor]:
        if it["handle"] not in chosen_ids:
            chosen.append(it)
            chosen_ids.add(it["handle"])

    for it in items:
        if len(chosen) >= max_cards:
            break
        if it["handle"] not in chosen_ids:
            chosen.append(it)
            chosen_ids.add(it["handle"])

    chosen.sort(key=lambda x: x["finalScore"], reverse=True)
    u_used = sum(1 for x in chosen if x.get("sourceScope") != "channel")
    c_used = sum(1 for x in chosen if x.get("sourceScope") == "channel")
    return chosen, u_used, c_used


def topic_drift(text: str, recent: list[str]) -> float:
    current = _quick_tokens(text)
    history = [_quick_tokens(t[:500]) for t in recent[-6:] if isinstance(t, str) and t.strip()]
    if not current or not history:
        return 0.0
    similarity = max(len(current & prev) / max(1, len(current | prev)) for prev in history)
    return round(1.0 - similarity, 6)


def retrieve_memories(payload: dict[str, Any]) -> dict[str, Any]:
    t_start = time.perf_counter()
    tok_ver = str(payload.get("tokenizerVersion", ""))
    if tok_ver != EXPECTED_TOKENIZER_VERSION:
        raise ValueError(f"Tokenizer version mismatch: expected {EXPECTED_TOKENIZER_VERSION}, got {tok_ver}")

    scope = payload.get("scope") or {}
    role_id = str(scope.get("roleId", ""))
    audience_id = str(scope.get("audienceId", ""))
    strict_privacy = scope.get("strictPrivacyIsolation", True) is not False
    visibilities = [str(v) for v in (scope.get("allowedVisibilities") or [])]
    channel_audience_id = str(scope.get("channelAudienceId") or "").strip() or None
    min_user_slots = max(0, int(scope.get("minUserSlots", 1)))
    min_channel_slots = max(0, int(scope.get("minChannelSlots", 1)))

    if not visibilities:
        return {
            "shouldEmit": False,
            "skipReason": "empty_visibility_acl",
            "topicDriftScore": 0.0,
            "cards": [],
            "spilledHandles": [],
        }

    opts = payload.get("retrievalOptions") or {}
    mmr_lambda = float(opts.get("mmrLambda", 0.70))
    dynamic_weighting = opts.get("dynamicRouteWeighting", True) is not False
    fusion_mode = str(opts.get("fusionMode", "score")).lower()
    bm25_weight = max(0.0, min(1.0, float(opts.get("bm25Weight", 0.50))))
    agreement_bonus = max(0.0, min(0.5, float(opts.get("agreementBonus", 0.25))))
    now_iso = str(opts.get("nowIso") or datetime.now(timezone.utc).isoformat())
    exclude_ids = set(str(x) for x in (opts.get("excludeMemIds") or []))
    start_time_iso = str(opts.get("startTimeIso") or "").strip() or None
    end_time_iso = str(opts.get("endTimeIso") or "").strip() or None
    target_speaker = str(opts.get("targetSpeakerPersonId") or "").strip() or None

    query_text = str(payload.get("queryText", ""))
    drift = topic_drift(query_text, payload.get("recentTurnTexts") or [])
    query_fts_match = str(payload.get("queryFtsMatch", "")).strip()
    query_tokens = [str(t) for t in (payload.get("queryTokens") or [])]
    query_vec_raw = payload.get("queryVector")
    embedding_model_id = payload.get("embeddingModelId")
    already_surface = set(str(h) for h in (payload.get("alreadyInSurfaceHandles") or []))
    limits = payload.get("candidateLimits") or {}
    max_cards = max(1, int(limits.get("maxInlineCards", 3)))
    max_chars = max(80, int(limits.get("maxChars", 420)))

    affect = payload.get("affectState") or {}
    cur_valence = float(affect.get("valence", 0.0))
    cur_arousal = float(affect.get("arousal", 0.2))

    has_query_vec = isinstance(query_vec_raw, list) and len(query_vec_raw) > 0
    if (not query_fts_match or not query_tokens) and not has_query_vec:
        return {
            "shouldEmit": False,
            "skipReason": "short_ack",
            "topicDriftScore": 0.0,
            "cards": [],
            "spilledHandles": [],
        }

    # Build strict scope pairs: primary scope + optional channel public scope (NEVER private_only!)
    channel_vis = [v for v in visibilities if v in ("group_public", "role_shared")]
    allowed_audiences = [audience_id]
    if channel_audience_id and channel_audience_id != audience_id and channel_vis:
        allowed_audiences.append(channel_audience_id)

    db_path = str(payload.get("dbPath", ""))
    uri = Path(db_path).resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    try:
        vph = ",".join("?" for _ in visibilities)
        scope_cond_sql = ""
        scope_params: list[Any] = [role_id]
        if strict_privacy:
            if channel_audience_id and channel_audience_id != audience_id and channel_vis:
                cvph = ",".join("?" for _ in channel_vis)
                scope_cond_sql = (
                    f"AND ((m.audience_id = ? AND m.visibility IN ({vph})) "
                    f"OR (m.audience_id = ? AND m.visibility IN ({cvph})))"
                )
                scope_params.extend([audience_id, *visibilities, channel_audience_id, *channel_vis])
            else:
                scope_cond_sql = f"AND m.audience_id = ? AND m.visibility IN ({vph})"
                scope_params.extend([audience_id, *visibilities])
        else:
            scope_cond_sql = f"AND m.visibility IN ({vph})"
            scope_params.extend(visibilities)

        extra_sql = ""
        extra_params: list[Any] = []
        if target_speaker:
            extra_sql += " AND m.owner_person_id = ?"
            extra_params.append(target_speaker)
        if start_time_iso:
            extra_sql += " AND COALESCE(m.event_at, m.ingested_at) >= ?"
            extra_params.append(start_time_iso)
        if end_time_iso:
            extra_sql += " AND COALESCE(m.event_at, m.ingested_at) <= ?"
            extra_params.append(end_time_iso)

        candidates: dict[str, dict[str, Any]] = {}
        fts_rank: dict[str, int] = {}
        fts_raw_map: dict[str, float] = {}
        vec_scores: dict[str, float] = {}
        local_matches: set[str] = set()
        vec_rank: dict[str, int] = {}
        vec_cache: dict[str, np.ndarray] = {}

        # Route 1A: Document FTS5 BM25
        t_doc = time.perf_counter()
        if query_fts_match and query_tokens:
            sql = f"""
                SELECT m.mem_id, m.audience_id, m.epistemic_kind,
                       m.first_person_cue, m.valence, m.arousal, m.importance,
                       m.half_life_days, m.relevancy, m.essential,
                       COALESCE(ro.handle, 'mem/' || m.mem_id) AS recall_handle,
                       bm25(memories_fts) AS raw_bm25
                FROM memories_fts f
                JOIN memories m ON m.mem_id = f.mem_id
                LEFT JOIN recall_objects ro
                  ON ro.target_table = 'memories'
                 AND ro.target_pk = m.mem_id
                 AND ro.role_id = m.role_id
                 AND ro.audience_id = m.audience_id
                 AND ro.visibility = m.visibility
                WHERE memories_fts MATCH ?
                  AND m.role_id = ?
                  {scope_cond_sql}
                  {extra_sql}
                  AND m.status IN ('active', 'adopted')
                ORDER BY raw_bm25 ASC
                LIMIT 40
            """
            fts_rows = conn.execute(sql, [query_fts_match, *scope_params, *extra_params]).fetchall()
            for idx, row in enumerate(fts_rows):
                mid = str(row["mem_id"])
                if mid in exclude_ids:
                    continue
                rr = max(0.0, -float(row["raw_bm25"]))
                fts_rank[mid] = idx
                fts_raw_map[mid] = rr / (1.0 + rr)
                candidates[mid] = {
                    "mem_id": mid,
                    "audience_id": str(row["audience_id"]),
                    "handle": str(row["recall_handle"]),
                    "epistemic_kind": str(row["epistemic_kind"]),
                    "first_person_cue": str(row["first_person_cue"]),
                    "valence": float(row["valence"]),
                    "arousal": float(row["arousal"]),
                    "importance": float(row["importance"]),
                    "relevancy": float(row["relevancy"]),
                }

        # Route 1B: Document Dense Vector cosine union
        if has_query_vec:
            qv = np.asarray(query_vec_raw, dtype=np.float32)
            q_norm = float(np.linalg.norm(qv))
            if q_norm > 1e-8:
                vec_params: list[Any] = [*scope_params, *extra_params]
                model_clause = ""
                local_query = payload.get("localQuery128")
                local_qv = None
                local_norm = 0.0
                if embedding_model_id:
                    model_clause = "AND vc.model_id = ?"
                    vec_params.append(str(embedding_model_id))
                    # A local-only row can still participate while the primary index
                    # is incomplete. A primary match always wins, even if negative.
                    if (not str(embedding_model_id).startswith("local-ngram-hash-")
                            and isinstance(local_query, list) and len(local_query) == 128):
                        local_qv = np.asarray(local_query, dtype=np.float32)
                        local_norm = float(np.linalg.norm(local_qv))
                        if local_qv.shape == (128,) and math.isfinite(local_norm) and local_norm > 1e-8:
                            model_clause = """AND (vc.model_id = ? OR
                              (vc.model_id = 'local-ngram-hash-128' AND NOT EXISTS (
                                SELECT 1 FROM memories_vec_chunks primary_vec
                                WHERE primary_vec.mem_id = vc.mem_id AND primary_vec.model_id = ?)))"""
                            vec_params.append(str(embedding_model_id))

                vrows = conn.execute(
                    f"""
                    SELECT vc.mem_id, vc.model_id, vc.embedding, m.audience_id,
                           m.epistemic_kind, m.first_person_cue,
                           m.valence, m.arousal, m.importance, m.relevancy,
                           COALESCE(ro.handle, 'mem/' || m.mem_id) AS recall_handle
                    FROM memories_vec_chunks vc
                    JOIN memories m ON m.mem_id = vc.mem_id
                    LEFT JOIN recall_objects ro
                      ON ro.target_table = 'memories'
                     AND ro.target_pk = m.mem_id
                     AND ro.role_id = m.role_id
                     AND ro.audience_id = m.audience_id
                     AND ro.visibility = m.visibility
                    WHERE m.role_id = ?
                      {scope_cond_sql}
                      {extra_sql}
                      AND m.status IN ('active', 'adopted')
                      {model_clause}
                    """,
                    vec_params,
                ).fetchall()

                vec_meta: dict[str, dict[str, Any]] = {}
                for vr in vrows:
                    mid = str(vr["mem_id"])
                    if mid in exclude_ids:
                        continue
                    local = bool(embedding_model_id and vr["model_id"] != embedding_model_id)
                    query, norm = (local_qv, local_norm) if local else (qv, q_norm)
                    if query is None or not vr["embedding"] or len(vr["embedding"]) != query.nbytes:
                        continue
                    dv = np.frombuffer(vr["embedding"], dtype=np.float32)
                    if dv.shape != query.shape:
                        continue
                    d_norm = float(np.linalg.norm(dv))
                    if d_norm <= 1e-8:
                        continue
                    cos = float(np.dot(query, dv) / (norm * d_norm))
                    if not math.isfinite(cos) or cos <= 0.0:
                        continue
                    if cos > vec_scores.get(mid, 0.0):
                        vec_scores[mid] = cos
                        if local:
                            # MMR falls back to token overlap for these rows, including
                            # when the remote model also happens to have 128 dimensions.
                            local_matches.add(mid)
                        else:
                            vec_cache[mid] = dv
                        vec_meta[mid] = {
                            "mem_id": mid,
                            "audience_id": str(vr["audience_id"]),
                            "handle": str(vr["recall_handle"]),
                            "epistemic_kind": str(vr["epistemic_kind"]),
                            "first_person_cue": str(vr["first_person_cue"]),
                            "valence": float(vr["valence"]),
                            "arousal": float(vr["arousal"]),
                            "importance": float(vr["importance"]),
                            "relevancy": float(vr["relevancy"]),
                        }

                sorted_vec = sorted(vec_scores.items(), key=lambda kv: kv[1], reverse=True)[:30]
                for v_idx, (mid, cos) in enumerate(sorted_vec):
                    vec_rank[mid] = v_idx
                    if mid not in candidates and cos >= MIN_VECTOR_ONLY_SIMILARITY:
                        candidates[mid] = vec_meta[mid]

        doc_ms = (time.perf_counter() - t_doc) * 1000.0

        # Route 1C: Atom FTS boost (when memory_atoms_fts exists in Schema v5)
        atom_hits_by_mem: dict[str, float] = {}
        t_atom = time.perf_counter()
        has_atoms_table = _has_table(conn, "memory_atoms")
        if has_atoms_table and query_fts_match and query_tokens and _has_table(conn, "memory_atoms_fts"):
            try:
                arows = conn.execute(
                    f"""
                    SELECT a.parent_mem_id, a.decay_type, a.ttl_days,
                           julianday(?) - julianday(a.last_accessed_at) AS age,
                           bm25(memory_atoms_fts) AS raw_bm25,
                           m.audience_id, m.epistemic_kind, m.first_person_cue,
                           m.valence, m.arousal, m.importance, m.relevancy,
                           COALESCE(ro.handle, 'mem/' || m.mem_id) AS recall_handle
                    FROM memory_atoms_fts af
                    JOIN memory_atoms a ON a.atom_id = af.atom_id
                    JOIN memories m ON m.mem_id = a.parent_mem_id
                    LEFT JOIN recall_objects ro ON ro.target_table='memories' AND ro.target_pk=m.mem_id
                      AND ro.role_id=m.role_id AND ro.audience_id=m.audience_id AND ro.visibility=m.visibility
                    WHERE memory_atoms_fts MATCH ?
                      AND a.status = 'active'
                      AND julianday(a.expires_at) > julianday(?)
                      AND a.role_id=m.role_id AND a.audience_id=m.audience_id AND a.visibility=m.visibility
                      {extra_sql}
                      AND m.role_id = ?
                      {scope_cond_sql}
                      AND m.status IN ('active', 'adopted')
                    ORDER BY raw_bm25 ASC
                    LIMIT 25
                    """,
                    [now_iso, query_fts_match, now_iso, *extra_params, *scope_params],
                ).fetchall()
                for ar in arows:
                    pmid = str(ar["parent_mem_id"])
                    if pmid in exclude_ids:
                        continue
                    rr = max(0.0, -float(ar["raw_bm25"]))
                    ttl = max(1.0, float(ar["ttl_days"] or 1))
                    age = max(0.0, float(ar["age"] or 0))
                    decay = (max(0.0, 1 - age/ttl) if ar["decay_type"] == "linear" else
                             (1.0 if age <= ttl else 0.05) if ar["decay_type"] == "step" else 2**(-2*age/ttl))
                    if decay <= 0 or rr <= 0:
                        continue
                    atom_hits_by_mem[pmid] = max(atom_hits_by_mem.get(pmid, 0.0), decay * rr / (1.0 + rr))
                    # A fact can be present only in the atom FTS and absent from the parent summary.
                    if pmid not in candidates:
                        candidates[pmid] = {
                            "mem_id": pmid, "handle": str(ar["recall_handle"]),
                            **{name: ar[name] for name in ("audience_id", "epistemic_kind", "first_person_cue",
                                                         "valence", "arousal", "importance", "relevancy")},
                        }
            except sqlite3.OperationalError:
                pass
        atom_ms = (time.perf_counter() - t_atom) * 1000.0

        if not candidates:
            return {
                "shouldEmit": False,
                "skipReason": "no_hybrid_hits" if has_query_vec else "no_fts_hits",
                "topicDriftScore": drift,
                "cards": [],
                "spilledHandles": [],
                "recallTrace": {
                    "intent": "default",
                    "docWeight": 0.65,
                    "graphWeight": 0.35,
                    "routes": {
                        "document": {"candidates": 0, "ok": True, "ms": round(doc_ms, 2)},
                        "atoms": {"candidates": len(atom_hits_by_mem), "ok": True, "ms": round(atom_ms, 2)},
                        "graph": {"candidates": 0, "ok": True, "ms": 0.0},
                    },
                    "candidates": [],
                    "mmrFilteredCount": 0,
                    "expiredAtomFilteredCount": 0,
                },
            }

        # Route 2: Graph Route (PPR over ACL-filtered recall_edges)
        t_graph = time.perf_counter()
        seed_handles: list[str] = []
        seen_seeds: set[str] = set()
        for mid in list(fts_rank.keys())[:8] + list(vec_rank.keys())[:6]:
            cand = candidates.get(mid)
            if cand and cand["handle"] not in seen_seeds:
                seed_handles.append(cand["handle"])
                seen_seeds.add(cand["handle"])

        ppr_scores = _ppr_over_handles(
            conn,
            seed_handles,
            role_id=role_id,
            allowed_audiences=allowed_audiences,
            visibilities=visibilities,
            strict_privacy=strict_privacy,
        )

        # Pull graph-discovered neighbor memories (not yet in doc candidates) for true dual-route!
        graph_only_mids: set[str] = set()
        top_ppr_handles = [
            (h, sc) for h, sc in sorted(ppr_scores.items(), key=lambda kv: kv[1], reverse=True)
            if h.startswith("mem/") and sc > 0.01
        ][:16]
        for h, _ in top_ppr_handles:
            gmid = h[4:]
            if gmid in candidates or gmid in exclude_ids:
                continue
            grow = conn.execute(
                f"""
                SELECT m.mem_id, m.audience_id, m.epistemic_kind,
                       m.first_person_cue, m.valence, m.arousal, m.importance, m.relevancy
                FROM memories m
                WHERE m.mem_id = ?
                  AND m.role_id = ?
                  {scope_cond_sql}
                  {extra_sql}
                  AND m.status IN ('active', 'adopted')
                """,
                [gmid, *scope_params, *extra_params],
            ).fetchone()
            if grow:
                candidates[gmid] = {
                    "mem_id": gmid,
                    "audience_id": str(grow["audience_id"]),
                    "handle": h,
                    "epistemic_kind": str(grow["epistemic_kind"]),
                    "first_person_cue": str(grow["first_person_cue"]),
                    "valence": float(grow["valence"]),
                    "arousal": float(grow["arousal"]),
                    "importance": float(grow["importance"]),
                    "relevancy": float(grow["relevancy"]),
                }
                graph_only_mids.add(gmid)

        graph_ms = (time.perf_counter() - t_graph) * 1000.0

        # Atom Expiry Filtering: if a memory owns atoms and ALL are expired/forgotten, drop it
        live_atoms_by_mem: dict[str, list[str]] = {}
        expired_atom_filtered = 0
        if has_atoms_table and candidates:
            mids = list(candidates.keys())
            mph = ",".join("?" for _ in mids)
            atom_rows = conn.execute(
                f"""
                SELECT a.parent_mem_id, a.content, a.status, a.expires_at,
                       julianday(a.expires_at) > julianday(?) AS unexpired,
                       (a.role_id=m.role_id AND a.audience_id=m.audience_id AND a.visibility=m.visibility) AS in_scope
                FROM memory_atoms a JOIN memories m ON m.mem_id=a.parent_mem_id
                WHERE a.parent_mem_id IN ({mph})
                """,
                [now_iso, *mids],
            ).fetchall()
            has_any_atoms: set[str] = set()
            for ar in atom_rows:
                pmid = str(ar["parent_mem_id"])
                has_any_atoms.add(pmid)
                if str(ar["status"]) == "active" and ar["unexpired"] and ar["in_scope"]:
                    live_atoms_by_mem.setdefault(pmid, []).append(str(ar["content"]))
            for pmid in has_any_atoms:
                if pmid not in live_atoms_by_mem and pmid in candidates:
                    del candidates[pmid]
                    expired_atom_filtered += 1

        if not candidates:
            return {
                "shouldEmit": False,
                "skipReason": "all_atoms_expired",
                "topicDriftScore": drift,
                "cards": [],
                "spilledHandles": [],
                "recallTrace": {
                    "intent": "default",
                    "docWeight": 0.65,
                    "graphWeight": 0.35,
                    "routes": {
                        "document": {"candidates": len(fts_rank) + len(vec_rank), "ok": True, "ms": round(doc_ms, 2)},
                        "atoms": {"candidates": len(atom_hits_by_mem), "ok": True, "ms": round(atom_ms, 2)},
                        "graph": {"candidates": len(top_ppr_handles), "ok": True, "ms": round(graph_ms, 2)},
                    },
                    "candidates": [],
                    "mmrFilteredCount": 0,
                    "expiredAtomFilteredCount": expired_atom_filtered,
                },
            }

        # Dynamic intent-based route weights (Document vs Graph)
        doc_w, graph_w, intent = _route_weights_for_query(
            query_text,
            base_document=0.65,
            base_graph=0.35,
            dynamic=dynamic_weighting,
        )

        # Score-level normalization inside Document Route & Graph Route
        if opts.get("docWeightBias") is not None:
            doc_w = min(0.95, max(0.05, doc_w + float(opts["docWeightBias"])))
            graph_w = 1 - doc_w
        fts_norm_all = _min_max_norm({m: fts_raw_map[m] for m in fts_raw_map if m in candidates})
        vec_norm_all = _min_max_norm({m: vec_scores[m] for m in vec_scores if m in candidates})
        doc_span = max(len(fts_rank), len(vec_rank), 1)
        max_ppr = max((float(ppr_scores.get(c["handle"], 0.0)) for c in candidates.values()), default=0.0)

        ranked: list[dict[str, Any]] = []
        token_cache: dict[str, set[str]] = {}
        for mid, cand in candidates.items():
            handle = cand["handle"]
            in_fts = mid in fts_rank
            in_vec = mid in vec_rank
            fts_s = fts_raw_map.get(mid, 0.0)
            vec_s = vec_scores.get(mid, 0.0)
            ppr_raw = float(ppr_scores.get(handle, 0.0))
            ppr_norm = (ppr_raw / max_ppr) if max_ppr > 1e-9 else 0.0
            atom_s = atom_hits_by_mem.get(mid, 0.0)

            # Document route fusion (score-level with agreement bonus, or RRF)
            if fusion_mode == "rrf":
                r_fts = 1.0 / (60.0 + fts_rank[mid] + 1.0) if in_fts else 0.0
                r_vec = 1.0 / (60.0 + vec_rank[mid] + 1.0) if in_vec else 0.0
                doc_sig = min(1.0, (r_fts + r_vec) * 35.0)
            else:
                w_total = (bm25_weight if in_fts else 0.0) + ((1.0 - bm25_weight) if in_vec else 0.0)
                if w_total > 0.0:
                    w_sum = (bm25_weight * fts_norm_all.get(mid, 0.0) if in_fts else 0.0) + (
                        (1.0 - bm25_weight) * vec_norm_all.get(mid, 0.0) if in_vec else 0.0
                    )
                    doc_sig = w_sum / w_total
                    if in_fts and in_vec and agreement_bonus > 0.0:
                        rank_gap = abs(fts_rank[mid] - vec_rank[mid])
                        doc_sig = min(1.25, doc_sig + agreement_bonus * (1.0 - rank_gap / doc_span))
                else:
                    doc_sig = 0.0
                # Blend absolute signal strength so a lone low-quality hit doesn't tie a crisp hit
                abs_anchor = max(fts_s, vec_s, atom_s)
                if doc_sig > 0.0:
                    doc_sig = 0.65 * doc_sig + 0.35 * abs_anchor
                elif atom_s > 0.0:
                    doc_sig = 0.70 * atom_s

            in_doc = in_fts or in_vec or atom_s > 0.0
            in_graph = ppr_raw > 0.0
            cross_route_bonus = 0.08 if (in_doc and in_graph and mid not in graph_only_mids) else 0.0

            dual_score = doc_w * doc_sig + graph_w * ppr_norm + cross_route_bonus

            arousal_boost = 1.0 + 0.30 * cand["arousal"]
            valence_align = 1.0 - 0.15 * abs(cur_valence - cand["valence"])
            affect_s = arousal_boost * max(0.5, valence_align) * (1.0 + 0.10 * cur_arousal)
            imp_factor = 0.80 + 0.30 * cand["importance"]
            final_score = dual_score * affect_s * imp_factor * cand["relevancy"]

            token_cache[mid] = _quick_tokens(cand["first_person_cue"])
            source_scope = (
                "channel"
                if (channel_audience_id and cand["audience_id"] == channel_audience_id and cand["audience_id"] != audience_id)
                else "user"
            )

            item: dict[str, Any] = {
                "_mem_id": mid,
                "_graph_only": mid in graph_only_mids,
                "handle": handle,
                "firstPersonCue": cand["first_person_cue"],
                "epistemicKind": cand["epistemic_kind"],
                "finalScore": round(final_score, 6),
                "sourceScope": source_scope,
                "channelScores": {
                    "fts": round(fts_s, 6),
                    "vec": round(vec_s, 6),
                    "localFallback": mid in local_matches,
                    "atom": round(atom_s, 6),
                    "ppr": round(ppr_raw, 6),
                    "docRoute": round(doc_sig, 6),
                    "graphRoute": round(ppr_norm, 6),
                    "affect": round(affect_s, 6),
                },
            }
            if mid in live_atoms_by_mem:
                item["liveAtoms"] = live_atoms_by_mem[mid][:4]
            ranked.append(item)

        ranked.sort(key=lambda item: item["finalScore"], reverse=True)

        # Graph Presence Floor when k >= 5 (prevents high document max from drowning graph-only discoveries)
        if max_cards >= 5 and graph_only_mids:
            g_budget = max(1, max_cards // 5)
            head = ranked[: max(0, max_cards - g_budget)]
            head_ids = {x["_mem_id"] for x in head}
            already_g = sum(1 for x in head if x["_graph_only"])
            need_g = g_budget - already_g
            if need_g > 0:
                extras = [x for x in ranked if x["_graph_only"] and x["_mem_id"] not in head_ids][:need_g]
                if extras:
                    extra_ids = {x["_mem_id"] for x in extras}
                    tail = [x for x in ranked if x["_mem_id"] not in head_ids and x["_mem_id"] not in extra_ids]
                    ranked = head + extras + tail

        # MMR Diversity Reranking
        ranked, mmr_filtered = _apply_mmr(
            ranked,
            mmr_lambda=mmr_lambda,
            limit=max_cards,
            token_cache=token_cache,
            vec_cache=vec_cache,
        )

        # Surface dedup + optional Channel/User slot floor + char budget
        eligible = [item for item in ranked if item["handle"] not in already_surface]
        if channel_audience_id and channel_audience_id != audience_id:
            slotted, user_slots_used, channel_slots_used = _apply_channel_slot_floors(
                eligible,
                max_cards=max_cards,
                min_user_slots=min_user_slots,
                min_channel_slots=min_channel_slots,
            )
            slotted_handles = {x["handle"] for x in slotted}
            ordered_for_budget = slotted + [x for x in eligible if x["handle"] not in slotted_handles]
        else:
            ordered_for_budget = eligible
            user_slots_used = min(len(eligible), max_cards)
            channel_slots_used = 0

        cards: list[dict[str, Any]] = []
        spilled: list[str] = []
        used_chars = 0
        for item in ordered_for_budget:
            clean_item = {k: v for k, v in item.items() if not k.startswith("_")}
            cue_len = len(clean_item["firstPersonCue"]) + len(clean_item["handle"]) + 4
            if len(cards) < max_cards and used_chars + cue_len <= max_chars:
                cards.append(clean_item)
                used_chars += cue_len
            else:
                spilled.append(clean_item["handle"])

        trace_candidates = [
            {
                "memId": item["_mem_id"],
                "handle": item["handle"],
                "finalScore": item["finalScore"],
                "breakdown": item["channelScores"],
            }
            for item in ranked[:15]
        ]

        return {
            "shouldEmit": len(cards) > 0,
            "skipReason": None if cards else "already_in_surface",
            "topicDriftScore": drift,
            "cards": cards,
            "spilledHandles": spilled[:12],
            "recallTrace": {
                "intent": intent,
                "docWeight": round(doc_w, 4),
                "graphWeight": round(graph_w, 4),
                "routes": {
                    "document": {
                        "candidates": len(set(fts_rank.keys()) | set(vec_rank.keys())),
                        "ok": True,
                        "ms": round(doc_ms, 2),
                    },
                    "atoms": {
                        "candidates": len(atom_hits_by_mem),
                        "ok": True,
                        "ms": round(atom_ms, 2),
                    },
                    "graph": {
                        "candidates": len(top_ppr_handles),
                        "ok": True,
                        "ms": round(graph_ms, 2),
                    },
                },
                "candidates": trace_candidates,
                "mmrFilteredCount": mmr_filtered,
                "expiredAtomFilteredCount": expired_atom_filtered,
                "userSlotsUsed": user_slots_used,
                "channelSlotsUsed": channel_slots_used,
                "totalMs": round((time.perf_counter() - t_start) * 1000.0, 2),
            },
        }
    finally:
        conn.close()
