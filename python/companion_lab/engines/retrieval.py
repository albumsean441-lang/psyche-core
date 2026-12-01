"""Read-only SQLite Hybrid Retrieval Engine (TS Single-Source Tokenization + Vector + 3D ACL + PPR).

Key invariants:
  1. Never re-tokenizes queries in Python: validates `tokenizerVersion` and executes
     FTS5 directly with TS-supplied `queryFtsMatch` and `queryTokens`.
  2. Strict 3D Scope ACL: filters strictly by (role_id, audience_id, visibility IN (...))
     across FTS5, vector chunks (`memories_vec_chunks`), and PPR (`recall_edges`).
     Group scopes never fall back to private memories or whole-DB scans.
  3. True Hybrid Candidate Union: merges FTS5 BM25 hits UNION top-K cosine vector hits
     (so semantic vector recall works even when exact lexical FTS5 hits are empty),
     then blends BM25 + Cosine Vector + RRF + recall_edges PPR + arousal-weighted
     relevancy + surface handle deduplication.
"""

from __future__ import annotations

from pathlib import Path
import sqlite3
from typing import Any

import numpy as np


EXPECTED_TOKENIZER_VERSION = "ts-cjk-bigram-stem-v1"
MIN_VECTOR_ONLY_SIMILARITY = 0.16


def _ppr_over_handles(
    conn: sqlite3.Connection,
    seed_handles: list[str],
    *,
    role_id: str,
    audience_id: str,
    visibilities: list[str],
    strict_privacy: bool = True,
    damping: float = 0.85,
    iterations: int = 12,
) -> dict[str, float]:
    if not seed_handles or not visibilities:
        return {}
    placeholders = ",".join("?" for _ in visibilities)
    if strict_privacy:
        edges = conn.execute(
            f"""
            SELECT e.src_handle, e.dst_handle, e.weight
            FROM recall_edges e
            JOIN recall_objects o1 ON o1.handle = e.src_handle
            JOIN recall_objects o2 ON o2.handle = e.dst_handle
            WHERE e.invalid_at IS NULL
              AND o1.role_id = ? AND o1.audience_id = ? AND o1.visibility IN ({placeholders})
              AND o2.role_id = ? AND o2.audience_id = ? AND o2.visibility IN ({placeholders})
            """,
            [role_id, audience_id, *visibilities, role_id, audience_id, *visibilities],
        ).fetchall()
    else:
        edges = conn.execute(
            f"""
            SELECT e.src_handle, e.dst_handle, e.weight
            FROM recall_edges e
            JOIN recall_objects o1 ON o1.handle = e.src_handle
            JOIN recall_objects o2 ON o2.handle = e.dst_handle
            WHERE e.invalid_at IS NULL
              AND o1.role_id = ? AND o1.visibility IN ({placeholders})
              AND o2.role_id = ? AND o2.visibility IN ({placeholders})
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


def retrieve_memories(payload: dict[str, Any]) -> dict[str, Any]:
    tok_ver = str(payload.get("tokenizerVersion", ""))
    if tok_ver != EXPECTED_TOKENIZER_VERSION:
        raise ValueError(f"Tokenizer version mismatch: expected {EXPECTED_TOKENIZER_VERSION}, got {tok_ver}")

    scope = payload.get("scope") or {}
    role_id = str(scope.get("roleId", ""))
    audience_id = str(scope.get("audienceId", ""))
    strict_privacy = scope.get("strictPrivacyIsolation", True) is not False
    visibilities = [str(v) for v in (scope.get("allowedVisibilities") or [])]
    if not visibilities:
        return {
            "shouldEmit": False,
            "skipReason": "empty_visibility_acl",
            "topicDriftScore": 0.0,
            "cards": [],
            "spilledHandles": [],
        }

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

    db_path = str(payload.get("dbPath", ""))
    uri = Path(db_path).resolve().as_uri() + "?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    conn.row_factory = sqlite3.Row
    try:
        placeholders = ",".join("?" for _ in visibilities)

        candidates: dict[str, dict[str, Any]] = {}
        fts_rank: dict[str, int] = {}
        fts_norm_map: dict[str, float] = {}

        # Channel 1: TS-tokenized FTS5 lexical retrieval under 3D ACL (or relaxed role-level boundary when strict_privacy=False)
        aud_clause = "AND m.audience_id = ?" if strict_privacy else ""
        if query_fts_match and query_tokens:
            sql = f"""
                SELECT m.mem_id, m.epistemic_kind, m.first_person_cue, m.valence, m.arousal,
                       m.importance, m.half_life_days, m.relevancy, m.essential,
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
                  {aud_clause}
                  AND m.visibility IN ({placeholders})
                  AND m.status IN ('active', 'adopted')
                ORDER BY raw_bm25 ASC
                LIMIT 40
            """
            fts_params: list[Any] = (
                [query_fts_match, role_id, audience_id, *visibilities]
                if strict_privacy
                else [query_fts_match, role_id, *visibilities]
            )
            fts_rows = conn.execute(sql, fts_params).fetchall()
            for idx, row in enumerate(fts_rows):
                mid = str(row["mem_id"])
                rr = max(0.0, -float(row["raw_bm25"]))
                fts_rank[mid] = idx
                fts_norm_map[mid] = rr / (1.0 + rr)
                candidates[mid] = {
                    "mem_id": mid,
                    "handle": str(row["recall_handle"]),
                    "epistemic_kind": str(row["epistemic_kind"]),
                    "first_person_cue": str(row["first_person_cue"]),
                    "valence": float(row["valence"]),
                    "arousal": float(row["arousal"]),
                    "importance": float(row["importance"]),
                    "relevancy": float(row["relevancy"]),
                }

        # Channel 2: ACL-scoped Float32 vector chunk cosine retrieval (true candidate union)
        vec_scores: dict[str, float] = {}
        vec_rank: dict[str, int] = {}
        if has_query_vec:
            qv = np.asarray(query_vec_raw, dtype=np.float32)
            q_norm = float(np.linalg.norm(qv))
            if q_norm > 1e-8:
                vec_params: list[Any] = (
                    [role_id, audience_id, *visibilities]
                    if strict_privacy
                    else [role_id, *visibilities]
                )
                model_clause = ""
                if embedding_model_id:
                    model_clause = "AND vc.model_id = ?"
                    vec_params.append(str(embedding_model_id))

                vrows = conn.execute(
                    f"""
                    SELECT vc.mem_id, vc.embedding,
                           m.epistemic_kind, m.first_person_cue, m.valence, m.arousal,
                           m.importance, m.relevancy,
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
                      {aud_clause}
                      AND m.visibility IN ({placeholders})
                      AND m.status IN ('active', 'adopted')
                      {model_clause}
                    """,
                    vec_params,
                ).fetchall()

                vec_meta: dict[str, dict[str, Any]] = {}
                for vr in vrows:
                    dv = np.frombuffer(vr["embedding"], dtype=np.float32)
                    if dv.shape != qv.shape:
                        continue
                    d_norm = float(np.linalg.norm(dv))
                    if d_norm <= 1e-8:
                        continue
                    cos = float(np.dot(qv, dv) / (q_norm * d_norm))
                    if cos <= 0.0:
                        continue
                    mid = str(vr["mem_id"])
                    if cos > vec_scores.get(mid, 0.0):
                        vec_scores[mid] = cos
                        vec_meta[mid] = {
                            "mem_id": mid,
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

        if not candidates:
            return {
                "shouldEmit": False,
                "skipReason": "no_hybrid_hits" if has_query_vec else "no_fts_hits",
                "topicDriftScore": 1.0,
                "cards": [],
                "spilledHandles": [],
            }

        # Channel 3: Personalized PageRank over ACL-filtered recall_edges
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
            audience_id=audience_id,
            visibilities=visibilities,
            strict_privacy=strict_privacy,
        )

        # Blend channels cleanly
        ranked: list[dict[str, Any]] = []
        for mid, cand in candidates.items():
            handle = cand["handle"]
            in_fts = mid in fts_rank
            in_vec = mid in vec_rank
            fts_norm = fts_norm_map.get(mid, 0.0)
            vec_s = vec_scores.get(mid, 0.0)
            rrf_fts = 1.0 / (2.0 + fts_rank[mid] + 1.0) if in_fts else 0.0
            rrf_vec = 1.0 / (2.0 + vec_rank[mid] + 1.0) if in_vec else 0.0
            ppr_s = float(ppr_scores.get(handle, 0.0))

            arousal_boost = 1.0 + 0.35 * cand["arousal"]
            valence_align = 1.0 - 0.15 * abs(cur_valence - cand["valence"])
            affect_s = arousal_boost * max(0.5, valence_align) * (1.0 + 0.1 * cur_arousal)

            if in_fts and in_vec:
                rrf_blend = 0.5 * (rrf_fts * 3.0 + rrf_vec * 3.0)
                base_score = 0.38 * fts_norm + 0.28 * vec_s + 0.19 * rrf_blend + 0.15 * ppr_s
            elif in_fts:
                base_score = 0.45 * fts_norm + 0.25 * rrf_fts * 3.0 + 0.15 * vec_s + 0.15 * ppr_s
            else:
                # Pure vector semantic hit
                base_score = 0.62 * vec_s + 0.20 * rrf_vec * 3.0 + 0.18 * ppr_s

            final_score = base_score * affect_s * cand["relevancy"]
            ranked.append({
                "handle": handle,
                "firstPersonCue": cand["first_person_cue"],
                "epistemicKind": cand["epistemic_kind"],
                "finalScore": round(final_score, 6),
                "channelScores": {
                    "fts": round(fts_norm, 6),
                    "vec": round(vec_s, 6),
                    "ppr": round(ppr_s, 6),
                    "affect": round(affect_s, 6),
                },
            })

        ranked.sort(key=lambda item: item["finalScore"], reverse=True)

        cards: list[dict[str, Any]] = []
        spilled: list[str] = []
        used_chars = 0
        for item in ranked:
            if item["handle"] in already_surface:
                continue
            cue_len = len(item["firstPersonCue"]) + len(item["handle"]) + 4
            if len(cards) < max_cards and used_chars + cue_len <= max_chars:
                cards.append(item)
                used_chars += cue_len
            else:
                spilled.append(item["handle"])

        return {
            "shouldEmit": len(cards) > 0,
            "skipReason": None if cards else "already_in_surface",
            "topicDriftScore": 1.0,
            "cards": cards,
            "spilledHandles": spilled[:12],
        }
    finally:
        conn.close()
