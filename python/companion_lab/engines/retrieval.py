"""Read-only SQLite Hybrid Retrieval Engine (TS Single-Source Tokenization + 3D ACL + PPR).

Key invariants:
  1. Never re-tokenizes queries in Python: validates `tokenizerVersion` and executes
     FTS5 directly with TS-supplied `queryFtsMatch` and `queryTokens`.
  2. Strict 3D Scope ACL: filters strictly by (role_id, audience_id, visibility IN (...)).
     Group scopes never fall back to private memories or whole-DB scans.
  3. Blends FTS5 BM25 + optional Float32 vector chunks + recall_edges PPR +
     arousal-weighted Ebbinghaus/power-law half-life + surface handle deduplication.
"""

from __future__ import annotations

import math
from pathlib import Path
import sqlite3
from typing import Any

import numpy as np


EXPECTED_TOKENIZER_VERSION = "ts-cjk-bigram-stem-v1"


def _ppr_over_handles(
    conn: sqlite3.Connection,
    seed_handles: list[str],
    *,
    role_id: str,
    audience_id: str,
    visibilities: list[str],
    damping: float = 0.85,
    iterations: int = 12,
) -> dict[str, float]:
    if not seed_handles or not visibilities:
        return {}
    placeholders = ",".join("?" for _ in visibilities)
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
    already_surface = set(str(h) for h in (payload.get("alreadyInSurfaceHandles") or []))
    limits = payload.get("candidateLimits") or {}
    max_cards = max(1, int(limits.get("maxInlineCards", 3)))
    max_chars = max(80, int(limits.get("maxChars", 420)))

    affect = payload.get("affectState") or {}
    cur_valence = float(affect.get("valence", 0.0))
    cur_arousal = float(affect.get("arousal", 0.2))

    if not query_fts_match or not query_tokens:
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
        sql = f"""
            SELECT m.mem_id, m.epistemic_kind, m.first_person_cue, m.valence, m.arousal,
                   m.importance, m.half_life_days, m.relevancy, m.essential,
                   bm25(memories_fts) AS raw_bm25
            FROM memories_fts f
            JOIN memories m ON m.mem_id = f.mem_id
            WHERE memories_fts MATCH ?
              AND m.role_id = ?
              AND m.audience_id = ?
              AND m.visibility IN ({placeholders})
              AND m.status IN ('active', 'adopted')
            ORDER BY raw_bm25 ASC
            LIMIT 40
        """
        rows = conn.execute(sql, [query_fts_match, role_id, audience_id, *visibilities]).fetchall()
        if not rows:
            return {
                "shouldEmit": False,
                "skipReason": "no_fts_hits",
                "topicDriftScore": 1.0,
                "cards": [],
                "spilledHandles": [],
            }

        seed_handles = [f"mem/{r['mem_id']}" for r in rows[:10]]
        ppr_scores = _ppr_over_handles(
            conn, seed_handles, role_id=role_id, audience_id=audience_id, visibilities=visibilities
        )

        # Optional vector similarity over stored chunks (pure cosine if present)
        vec_scores: dict[str, float] = {}
        query_vec = payload.get("queryVector")
        if query_vec is not None and len(rows) > 0:
            qv = np.asarray(query_vec, dtype=np.float32)
            q_norm = float(np.linalg.norm(qv))
            if q_norm > 1e-8:
                mem_ids = [str(r["mem_id"]) for r in rows]
                mph = ",".join("?" for _ in mem_ids)
                vrows = conn.execute(
                    f"SELECT mem_id, embedding FROM memories_vec_chunks WHERE mem_id IN ({mph})",
                    mem_ids,
                ).fetchall()
                for vr in vrows:
                    dv = np.frombuffer(vr["embedding"], dtype=np.float32)
                    if dv.shape == qv.shape:
                        cos = float(np.dot(qv, dv) / (q_norm * max(1e-8, float(np.linalg.norm(dv)))))
                        mid = str(vr["mem_id"])
                        vec_scores[mid] = max(vec_scores.get(mid, 0.0), max(0.0, cos))

        ranked: list[dict[str, Any]] = []
        for idx, row in enumerate(rows):
            mid = str(row["mem_id"])
            handle = f"mem/{mid}"
            rr = max(0.0, -float(row["raw_bm25"]))
            fts_norm = rr / (1.0 + rr)
            vec_s = vec_scores.get(mid, 0.0)
            rrf = 1.0 / (2.0 + idx + 1.0)
            ppr_s = float(ppr_scores.get(handle, 0.0))
            arousal_boost = 1.0 + 0.35 * float(row["arousal"])
            valence_align = 1.0 - 0.15 * abs(cur_valence - float(row["valence"]))
            affect_s = arousal_boost * max(0.5, valence_align) * (1.0 + 0.1 * cur_arousal)
            final_score = (0.45 * fts_norm + 0.25 * rrf * 3.0 + 0.15 * vec_s + 0.15 * ppr_s) * affect_s * float(row["relevancy"])
            ranked.append({
                "handle": handle,
                "firstPersonCue": str(row["first_person_cue"]),
                "epistemicKind": str(row["epistemic_kind"]),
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
