"""Unit tests for LivingMemory Consolidation Engine (memory.consolidate)."""

from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.consolidation import consolidate_memories
from companion_lab.server import SidecarApp


SCHEMA = """
CREATE TABLE memories (
  mem_id TEXT PRIMARY KEY,
  role_id TEXT,
  audience_id TEXT,
  visibility TEXT,
  owner_person_id TEXT,
  kind TEXT,
  epistemic_kind TEXT,
  title TEXT,
  content TEXT,
  first_person_cue TEXT,
  spoken_prefix TEXT,
  checksum TEXT,
  event_at TEXT,
  ingested_at TEXT,
  valid_to TEXT,
  closed_at TEXT,
  status TEXT,
  superseded_by TEXT,
  valence REAL,
  arousal REAL,
  importance REAL,
  confidence REAL,
  half_life_days REAL,
  validated_count INTEGER,
  hit_count INTEGER,
  relevancy REAL,
  essential INTEGER,
  last_hit_at TEXT,
  source_session_id TEXT,
  source_kind TEXT
);
CREATE TABLE memory_conflicts (
  conflict_id TEXT PRIMARY KEY,
  new_mem_id TEXT,
  old_mem_id TEXT,
  basis TEXT,
  evidence_json TEXT,
  pre_verdict TEXT,
  pre_reason TEXT,
  status TEXT,
  decided_by TEXT,
  created_at TEXT,
  decided_at TEXT
);
CREATE TABLE recall_objects (
  handle TEXT PRIMARY KEY,
  object_type TEXT,
  role_id TEXT,
  audience_id TEXT,
  visibility TEXT,
  preview_text TEXT,
  target_table TEXT,
  target_pk TEXT,
  created_at TEXT
);
"""


def _insert_mem(conn: sqlite3.Connection, row: dict) -> None:
    cols = [
        "mem_id", "role_id", "audience_id", "visibility", "owner_person_id",
        "kind", "epistemic_kind", "title", "content", "first_person_cue",
        "spoken_prefix", "checksum", "event_at", "ingested_at", "valid_to",
        "closed_at", "status", "superseded_by", "valence", "arousal",
        "importance", "confidence", "half_life_days", "validated_count",
        "hit_count", "relevancy", "essential", "last_hit_at",
        "source_session_id", "source_kind",
    ]
    defaults = {
        "role_id": "psyche",
        "audience_id": "aud_priv",
        "visibility": "private_only",
        "owner_person_id": "per_a",
        "kind": "semantic_fact",
        "epistemic_kind": "user_claim",
        "spoken_prefix": "",
        "valid_to": None,
        "closed_at": None,
        "status": "active",
        "superseded_by": None,
        "valence": 0.1,
        "arousal": 0.3,
        "importance": 0.5,
        "confidence": 0.9,
        "half_life_days": 28.0,
        "validated_count": 1,
        "hit_count": 0,
        "relevancy": 1.0,
        "essential": 0,
        "last_hit_at": None,
        "source_session_id": "s1",
        "source_kind": "extract_llm",
    }
    merged = {**defaults, **row}
    conn.execute(
        f"INSERT INTO memories({','.join(cols)}) VALUES ({','.join('?' for _ in cols)})",
        [merged[c] for c in cols],
    )
    conn.execute(
        "INSERT INTO recall_objects VALUES (?, 'memory', ?, ?, ?, ?, 'memories', ?, ?)",
        [
            f"mem/{merged['mem_id']}",
            merged["role_id"],
            merged["audience_id"],
            merged["visibility"],
            merged["first_person_cue"],
            merged["mem_id"],
            merged["ingested_at"],
        ],
    )


class TestConsolidationEngine(unittest.TestCase):
    def test_transport_episodes_are_not_competing_facts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "episodes.sqlite3"
            conn = sqlite3.connect(path)
            conn.executescript(SCHEMA)
            for kind, title in [
                ("episode", "<dsh_im_source>{"),
                ("episode", "图书馆旁的周末读书会"),
                ("semantic_fact", "<system-reminder>"),
                ("semantic_fact", "早餐咖啡偏好"),
            ]:
                for day, content in [(1, "喜欢喝冰拿铁"), (2, "现在已经改成只喝热美式")]:
                    key = f"{title}_{day}"
                    timestamp = f"2026-11-0{day}T10:00:00Z"
                    _insert_mem(conn, {
                        "mem_id": key, "kind": kind, "title": title, "checksum": key,
                        "source_kind": "extract_deterministic",
                        "content": f"{title} {content}", "first_person_cue": content,
                        "event_at": timestamp, "ingested_at": timestamp,
                    })
            conn.commit()
            conn.close()
            result = consolidate_memories({
                "dbPath": str(path), "roleId": "psyche", "audienceId": "aud_priv",
                "nowIso": "2026-11-03T00:00:00Z",
            })
            self.assertEqual([c["oldMemId"] for c in result["newConflicts"]], ["早餐咖啡偏好_1"])
            self.assertEqual(result["newConflicts"][0]["status"], "approved")

    def test_fademem_aging_access_reinforcement_and_essential_protection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "cons.sqlite3"
            conn = sqlite3.connect(db_path)
            conn.executescript(SCHEMA)

            # 1. Stale non-essential memory (90 days old, half_life=10d) -> aged
            _insert_mem(conn, {
                "mem_id": "m_stale",
                "title": "旧日程",
                "content": "三个月前顺手记的一个小事",
                "first_person_cue": "三个月前的小事",
                "checksum": "c_stale",
                "event_at": "2026-08-01T00:00:00Z",
                "ingested_at": "2026-08-01T00:00:00Z",
                "half_life_days": 10.0,
                "essential": 0,
            })

            # 2. Stale ESSENTIAL memory (90 days old) -> MUST NOT be aged
            _insert_mem(conn, {
                "mem_id": "m_essential",
                "title": "花生过敏",
                "content": "对方对花生严重过敏，绝不能推荐花生制品",
                "first_person_cue": "对花生严重过敏",
                "checksum": "c_ess",
                "event_at": "2026-08-01T00:00:00Z",
                "ingested_at": "2026-08-01T00:00:00Z",
                "half_life_days": 10.0,
                "essential": 1,
            })

            # 3. Recently hit & revalidated memory -> reinforced half-life & relevancy
            _insert_mem(conn, {
                "mem_id": "m_hot",
                "title": "开题报告",
                "content": "正在写开题报告第三章",
                "first_person_cue": "正在写开题报告",
                "checksum": "c_hot",
                "event_at": "2026-11-28T00:00:00Z",
                "ingested_at": "2026-11-28T00:00:00Z",
                "last_hit_at": "2026-11-30T12:00:00Z",
                "half_life_days": 20.0,
                "hit_count": 6,
                "validated_count": 3,
                "relevancy": 0.9,
            })
            conn.commit()
            conn.close()

            res = consolidate_memories({
                "dbPath": str(db_path),
                "roleId": "psyche",
                "audienceId": "aud_priv",
                "nowIso": "2026-12-01T00:00:00Z",
                "allowedVisibilities": ["private_only"],
            })

            by_id = {u["memId"]: u for u in res["memoryUpdates"]}
            self.assertEqual(by_id["m_stale"]["nextStatus"], "aged")
            self.assertEqual(by_id["m_stale"]["reason"], "fademem_half_life_decay")
            self.assertNotEqual(by_id.get("m_essential", {}).get("nextStatus"), "aged")
            self.assertGreater(by_id["m_hot"]["nextHalfLifeDays"], 20.0)
            self.assertGreater(by_id["m_hot"]["nextRelevancy"], 1.0)
            self.assertEqual(res["stats"]["agedCount"], 1)
            self.assertGreaterEqual(res["stats"]["reinforcedCount"], 1)

            # Verify strictly read-only: DB status was NOT mutated by Python
            check = sqlite3.connect(db_path)
            stale_status = check.execute("SELECT status FROM memories WHERE mem_id = 'm_stale'").fetchone()[0]
            check.close()
            self.assertEqual(stale_status, "active")

    def test_bitemporal_conflict_supersede_epistemic_guard_and_rpc(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "conflict.sqlite3"
            conn = sqlite3.connect(db_path)
            conn.executescript(SCHEMA)

            # Older preference: likes latte
            _insert_mem(conn, {
                "mem_id": "m_coffee_old",
                "title": "咖啡口味偏好",
                "content": "平时很喜欢喝冰拿铁咖啡",
                "first_person_cue": "平时喜欢喝冰拿铁",
                "checksum": "c_cof1",
                "event_at": "2026-11-01T08:00:00Z",
                "ingested_at": "2026-11-01T08:00:00Z",
                "epistemic_kind": "user_claim",
                "valence": 0.5,
            })

            # Newer update: switched to black americano & stopped drinking latte
            _insert_mem(conn, {
                "mem_id": "m_coffee_new",
                "title": "咖啡口味偏好",
                "content": "现在不再喝冰拿铁咖啡了，已经改成只喝热美式",
                "first_person_cue": "现在改喝热美式，不喝冰拿铁了",
                "checksum": "c_cof2",
                "event_at": "2026-11-29T08:00:00Z",
                "ingested_at": "2026-11-29T08:00:00Z",
                "epistemic_kind": "user_claim",
                "valence": 0.2,
            })

            # Dream mentioning coffee MUST NEVER conflict with or supersede reality/user_claim
            _insert_mem(conn, {
                "mem_id": "m_coffee_dream",
                "title": "咖啡口味偏好",
                "content": "梦到现在不再喝热美式咖啡了，改喝太空汽水",
                "first_person_cue": "梦到改喝太空汽水",
                "checksum": "c_cof3",
                "event_at": "2026-11-30T08:00:00Z",
                "ingested_at": "2026-11-30T08:00:00Z",
                "epistemic_kind": "dream",
            })

            # Group-public memory in same audienceId with different visibility MUST NOT collide
            _insert_mem(conn, {
                "mem_id": "m_coffee_grp",
                "visibility": "group_public",
                "title": "咖啡口味偏好",
                "content": "群里说现在已经不喝拿铁改成喝绿茶",
                "first_person_cue": "群里说改喝绿茶",
                "checksum": "c_cof4",
                "event_at": "2026-11-30T09:00:00Z",
                "ingested_at": "2026-11-30T09:00:00Z",
                "epistemic_kind": "user_claim",
            })
            conn.commit()
            conn.close()

            app = SidecarApp()
            rpc_resp = app.dispatch({
                "jsonrpc": "2.0",
                "id": "cons-1",
                "method": "memory.consolidate",
                "params": {
                    "meta": {
                        "traceId": "t-cons",
                        "deterministicSeed": "seed-1",
                        "algorithmId": "baseline.living_consolidate_v1",
                        "budgetMs": 1000,
                    },
                    "payload": {
                        "dbPath": str(db_path),
                        "roleId": "psyche",
                        "audienceId": "aud_priv",
                        "nowIso": "2026-12-01T00:00:00Z",
                    },
                },
            })

            self.assertNotIn("error", rpc_resp)
            data = rpc_resp["result"]["data"]
            self.assertEqual(data["stats"]["supersededCount"], 1)
            self.assertEqual(len(data["newConflicts"]), 1)
            conflict = data["newConflicts"][0]
            self.assertEqual(conflict["newMemId"], "m_coffee_new")
            self.assertEqual(conflict["oldMemId"], "m_coffee_old")
            self.assertEqual(conflict["preVerdict"], "supersede_old")
            self.assertEqual(conflict["status"], "approved")

            # Verify supersedes edge intent
            self.assertEqual(len(data["edgeIntents"]), 1)
            edge = data["edgeIntents"][0]
            self.assertEqual(edge["srcHandle"], "mem/m_coffee_new")
            self.assertEqual(edge["dstHandle"], "mem/m_coffee_old")
            self.assertEqual(edge["edgeType"], "supersedes")

            # Verify old memory write intent closes bi-temporal validity
            upd_old = next(u for u in data["memoryUpdates"] if u["memId"] == "m_coffee_old")
            self.assertEqual(upd_old["supersededBy"], "m_coffee_new")
            self.assertIsNotNone(upd_old["validTo"])
            self.assertIsNotNone(upd_old["closedAt"])


if __name__ == "__main__":
    unittest.main()
