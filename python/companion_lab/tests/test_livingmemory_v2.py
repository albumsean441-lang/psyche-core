"""Comprehensive unit tests for LivingMemory v2 Python Sidecar engines:
- Dual-route query intent dynamic weighting + Graph Presence Floor + MMR diversity
- Typed `memory_atoms` expiry filtering
- Dual-scope Channel Public + Personal joint recall with min-slot floors & private_only isolation
- Union-Find semantic clustering consolidation (`clusterGroups`)
- Pure-Python weighted Louvain community detection
"""

from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.consolidation import consolidate_memories
from companion_lab.engines.retrieval import (
    EXPECTED_TOKENIZER_VERSION,
    _route_weights_for_query,
    retrieve_memories,
)
from companion_lab.engines.sna import Interaction, build_privacy_payload, louvain_communities


def _create_v5_test_db(db_path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.executescript(
        """
        CREATE TABLE memories (
          mem_id TEXT PRIMARY KEY,
          role_id TEXT,
          audience_id TEXT,
          visibility TEXT,
          owner_person_id TEXT,
          kind TEXT DEFAULT 'episode',
          epistemic_kind TEXT DEFAULT 'reality',
          title TEXT DEFAULT '',
          content TEXT DEFAULT '',
          first_person_cue TEXT,
          checksum TEXT DEFAULT '',
          valence REAL DEFAULT 0.0,
          arousal REAL DEFAULT 0.3,
          importance REAL DEFAULT 0.5,
          confidence REAL DEFAULT 0.9,
          half_life_days REAL DEFAULT 28.0,
          validated_count INTEGER DEFAULT 1,
          hit_count INTEGER DEFAULT 0,
          active_access_count REAL DEFAULT 0.0,
          relevancy REAL DEFAULT 1.0,
          essential INTEGER DEFAULT 0,
          event_at TEXT,
          ingested_at TEXT DEFAULT '2026-11-01T00:00:00Z',
          valid_to TEXT,
          closed_at TEXT,
          superseded_by TEXT,
          last_hit_at TEXT,
          archived_at TEXT,
          archive_reason TEXT,
          source_kind TEXT DEFAULT 'test',
          status TEXT DEFAULT 'active'
        );
        CREATE VIRTUAL TABLE memories_fts USING fts5(mem_id UNINDEXED, tokens);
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
        CREATE TABLE recall_edges (
          edge_id INTEGER PRIMARY KEY AUTOINCREMENT,
          src_handle TEXT,
          dst_handle TEXT,
          edge_type TEXT,
          weight REAL,
          valid_at TEXT,
          invalid_at TEXT,
          instruction_hint TEXT
        );
        CREATE TABLE memories_vec_chunks (
          mem_id TEXT,
          chunk_seq INTEGER,
          chunk_text TEXT,
          model_id TEXT,
          dims INTEGER,
          embedding BLOB,
          content_hash TEXT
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
        CREATE TABLE memory_atoms (
          atom_id TEXT PRIMARY KEY,
          parent_mem_id TEXT,
          role_id TEXT,
          audience_id TEXT,
          visibility TEXT,
          owner_person_id TEXT,
          atom_type TEXT,
          content TEXT,
          entities_json TEXT DEFAULT '[]',
          importance REAL DEFAULT 0.5,
          confidence REAL DEFAULT 0.8,
          decay_type TEXT DEFAULT 'exponential',
          ttl_days REAL DEFAULT 30.0,
          event_at TEXT,
          expires_at TEXT,
          status TEXT DEFAULT 'active',
          reinforcement_count INTEGER DEFAULT 0,
          last_accessed_at TEXT,
          last_reinforced_at TEXT,
          created_at TEXT,
          updated_at TEXT
        );
        CREATE VIRTUAL TABLE memory_atoms_fts USING fts5(atom_id UNINDEXED, tokens);
        """
    )
    return conn


class TestLivingMemoryV2Python(unittest.TestCase):
    def test_query_intent_dynamic_route_weighting(self) -> None:
        rel_doc, rel_graph, rel_intent = _route_weights_for_query("他和晚晴之间是什么关系？")
        self.assertEqual(rel_intent, "relationship")
        self.assertGreater(rel_graph, 0.5)
        self.assertAlmostEqual(rel_doc + rel_graph, 1.0, places=3)

        fact_doc, fact_graph, fact_intent = _route_weights_for_query("我的电脑型号是什么？")
        self.assertEqual(fact_intent, "factual")
        self.assertGreater(fact_doc, 0.7)
        self.assertAlmostEqual(fact_doc + fact_graph, 1.0, places=3)

        _, temp_graph, temp_intent = _route_weights_for_query("昨天发生了什么事？")
        self.assertEqual(temp_intent, "temporal")
        self.assertGreater(temp_graph, 0.4)

    def test_local_only_vector_uses_its_own_space_and_never_overrides_primary_or_acl(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "mixed.sqlite3"
            conn = _create_v5_test_db(path)
            local = np.eye(1, 128, 0, dtype=np.float32)[0]
            remote = np.eye(1, 128, 1, dtype=np.float32)[0]
            for mid, audience in [("local", "a"), ("remote", "a"), ("both", "a"), ("foreign", "b")]:
                conn.execute("""INSERT INTO memories(mem_id,role_id,audience_id,visibility,first_person_cue,status)
                               VALUES (?,'r',?,'group_public',?,'active')""", (mid, audience, mid))
                conn.execute("INSERT INTO recall_objects VALUES (?,'memory','r',?,'group_public',?,'memories',?,'2026-12-01')",
                             ("mem/" + mid, audience, mid, mid))
                if mid != "remote":
                    conn.execute("INSERT INTO memories_vec_chunks VALUES (?,0,'','local-ngram-hash-128',128,?,'')",
                                 (mid, local.tobytes()))
                if mid in ("remote", "both"):
                    vec = remote if mid == "remote" else -remote
                    conn.execute("INSERT INTO memories_vec_chunks VALUES (?,0,'','remote-128',128,?,'')", (mid, vec.tobytes()))
            conn.commit()
            conn.close()
            payload = {
                "scope": {"roleId": "r", "audienceId": "a", "allowedVisibilities": ["group_public"]},
                "embeddingModelId": "remote-128", "queryVector": remote.tolist(),
                "tokenizerVersion": EXPECTED_TOKENIZER_VERSION, "dbPath": str(path),
                "queryText": "vector lookup", "localQuery128": local.tolist(),
            }
            cards = retrieve_memories(payload)["cards"]
            self.assertEqual({c["handle"]: c["channelScores"]["localFallback"] for c in cards},
                             {"mem/local": True, "mem/remote": False})
            for bad in [None, [1], [0.0] * 128]:
                got = retrieve_memories({**payload, "localQuery128": bad})
                self.assertEqual([c["handle"] for c in got["cards"]], ["mem/remote"])

    def test_atom_only_recall_respects_person_expiry_decay_and_room(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "facts.sqlite3"
            db = _create_v5_test_db(path)
            for person, room, last in (("a", "one", "2026-12-19"), ("b", "one", "2026-12-13"),
                                       ("other", "two", "2026-12-19"), ("old", "one", "2026-12-19")):
                expires = "2026-12-20T02:00:00+08:00" if person == "old" else "2027-01-01"
                db.execute("""INSERT INTO memories(mem_id,role_id,audience_id,visibility,owner_person_id,
                              epistemic_kind,first_person_cue,status)
                              VALUES (?,'role',?,'group_public',?,'reality','a different cue','active')""",
                           (person,room,person))
                db.execute("""INSERT INTO memory_atoms(atom_id,parent_mem_id,role_id,audience_id,visibility,
                              content,decay_type,ttl_days,last_accessed_at,expires_at)
                              VALUES (?,?,'role',?,'group_public','pineapple','linear',10,?,?)""",
                           (person,person,room,last,expires))
                db.execute("INSERT INTO memory_atoms_fts VALUES (?, 'pineapple')", (person,))
            for i in range(8):
                db.execute("INSERT INTO memory_atoms_fts VALUES (?, 'other')", (str(i),))
            db.commit()
            db.close()

            def query(**opts):
                return retrieve_memories({"scope":{"roleId":"role","audienceId":"one",
                    "allowedVisibilities":["group_public"]}, "queryText":"pineapple",
                    "queryTokens":["pineapple"],"queryFtsMatch":"pineapple","dbPath":str(path),
                    "tokenizerVersion":EXPECTED_TOKENIZER_VERSION,
                    "retrievalOptions":{"nowIso":"2026-12-19T20:00:00Z",**opts}})["cards"]
            # Identical parent cues must deduplicate. Disable MMR separately to compare raw decay.
            self.assertEqual([c["handle"] for c in query()], ["mem/a"])
            cards = query(mmrLambda=1.0)
            self.assertEqual([v["handle"] for v in cards], ["mem/a","mem/b"])
            self.assertGreater(cards[0]["finalScore"], cards[1]["finalScore"])
            self.assertEqual(query(targetSpeakerPersonId="b")[0]["handle"], "mem/b")
            self.assertEqual(query(targetSpeakerPersonId="other"), [])
            self.assertEqual(query(excludeMemIds=["a","b"]), [])

    def test_expired_atom_filtering_and_mmr_diversity(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "v2.sqlite3"
            conn = _create_v5_test_db(db_path)

            # 1. Expired planned memory (should be dropped by atom expiry filter!)
            conn.execute(
                """INSERT INTO memories(mem_id, role_id, audience_id, visibility, epistemic_kind,
                   first_person_cue, importance, status) VALUES
                   ('m_expired_plan','psyche','aud_dm','private_only','plan','明天去买冰美式咖啡',0.8,'active')"""
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_expired_plan', '冰美式 咖啡 明天')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_expired_plan','memory','psyche','aud_dm','private_only','计划','memories','m_expired_plan','2026-11-01')"
            )
            conn.execute(
                """INSERT INTO memory_atoms(atom_id, parent_mem_id, role_id, audience_id, visibility,
                   atom_type, content, decay_type, ttl_days, expires_at, status, last_accessed_at, created_at, updated_at)
                   VALUES ('atm_exp','m_expired_plan','psyche','aud_dm','private_only','planned',
                           '明天买冰美式','step',2.0,'2026-11-10T00:00:00Z','active','2026-11-01','2026-11-01','2026-11-01')"""
            )

            # 2. Two near-duplicate coffee memories + one diverse coffee memory with vectors
            vec_a = np.array([1.0, 0.0, 0.0, 0.0], dtype=np.float32)
            vec_a_dup = np.array([0.998, 0.06, 0.0, 0.0], dtype=np.float32)
            vec_a_dup /= np.linalg.norm(vec_a_dup)
            vec_diverse = np.array([0.55, 0.835, 0.0, 0.0], dtype=np.float32)
            vec_diverse /= np.linalg.norm(vec_diverse)
            query_vec = np.array([0.85, 0.52, 0.0, 0.0], dtype=np.float32)
            query_vec /= np.linalg.norm(query_vec)

            for mid, cue, vec in [
                ("m_coffee_1", "喜欢喝冰美式咖啡提神", vec_a),
                ("m_coffee_2", "喜欢喝冰美式咖啡提神打卡", vec_a_dup),
                ("m_coffee_3", "咖啡机研磨度和手冲水温偏好", vec_diverse),
            ]:
                conn.execute(
                    """INSERT INTO memories(mem_id, role_id, audience_id, visibility, epistemic_kind,
                       first_person_cue, importance, status) VALUES
                       (?,'psyche','aud_dm','private_only','reality',?,0.75,'active')""",
                    (mid, cue),
                )
                conn.execute("INSERT INTO memories_fts VALUES (?, '冰美式 咖啡 喜欢')", (mid,))
                conn.execute(
                    "INSERT INTO recall_objects VALUES (?,'memory','psyche','aud_dm','private_only',?,'memories',?,'2026-12-01')",
                    (f"mem/{mid}", cue, mid),
                )
                conn.execute(
                    "INSERT INTO memories_vec_chunks VALUES (?, 0, ?, 'test-4d', 4, ?, ?)",
                    (mid, cue, vec.tobytes(), f"h_{mid}"),
                )
                conn.execute(
                    """INSERT INTO memory_atoms(atom_id, parent_mem_id, role_id, audience_id, visibility,
                       atom_type, content, decay_type, ttl_days, expires_at, status, last_accessed_at, created_at, updated_at)
                       VALUES (?,?, 'psyche','aud_dm','private_only','preference',
                               ?,'exponential',60.0,'2027-02-01T00:00:00Z','active','2026-12-01','2026-12-01','2026-12-01')""",
                    (f"atm_{mid}", mid, cue),
                )
            conn.commit()
            conn.close()

            res = retrieve_memories(
                {
                    "scope": {
                        "roleId": "psyche",
                        "audienceId": "aud_dm",
                        "allowedVisibilities": ["private_only"],
                        "speakerPersonId": "u1",
                    },
                    "queryText": "冰美式咖啡",
                    "queryTokens": ["冰美式", "咖啡"],
                    "queryFtsMatch": '"冰美式" OR "咖啡"',
                    "tokenizerVersion": EXPECTED_TOKENIZER_VERSION,
                    "queryVector": query_vec.tolist(),
                    "embeddingModelId": "test-4d",
                    "alreadyInSurfaceHandles": [],
                    "affectState": {"valence": 0.0, "arousal": 0.3},
                    "candidateLimits": {"maxInlineCards": 2, "maxChars": 800},
                    "retrievalOptions": {
                        "mmrLambda": 0.55,
                        "nowIso": "2026-12-02T00:00:00Z",
                    },
                    "dbPath": str(db_path),
                }
            )
            self.assertTrue(res["shouldEmit"])
            handles = [c["handle"] for c in res["cards"]]
            self.assertNotIn("mem/m_expired_plan", handles)
            self.assertGreaterEqual(res["recallTrace"]["expiredAtomFilteredCount"], 1)
            # With MMR diversity, m_coffee_3 (orthogonal angle) should beat near-duplicate m_coffee_2
            self.assertIn("mem/m_coffee_3", handles)

    def test_channel_and_personal_min_slots_with_strict_privacy_isolation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "dual_scope.sqlite3"
            conn = _create_v5_test_db(db_path)

            # Personal memory
            conn.execute(
                """INSERT INTO memories(mem_id, role_id, audience_id, visibility, epistemic_kind,
                   first_person_cue, importance, status) VALUES
                   ('m_user_1','psyche','aud_user_alice','private_only','reality','我的项目截止日期在周五',0.9,'active')"""
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_user_1', '项目 截止 日期')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_user_1','memory','psyche','aud_user_alice','private_only','用户项目','memories','m_user_1','2026-12-01')"
            )

            # Channel public memory (allowed in joint recall!)
            conn.execute(
                """INSERT INTO memories(mem_id, role_id, audience_id, visibility, epistemic_kind,
                   first_person_cue, importance, status) VALUES
                   ('m_chan_pub','psyche','channel:psyche','group_public','reality','群公告：项目评审统一改在周六下午',0.6,'active')"""
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_chan_pub', '项目 评审 公告')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_chan_pub','memory','psyche','channel:psyche','group_public','群公告','memories','m_chan_pub','2026-12-01')"
            )

            # Channel private_only memory (MUST NEVER leak via channel scope!)
            conn.execute(
                """INSERT INTO memories(mem_id, role_id, audience_id, visibility, epistemic_kind,
                   first_person_cue, importance, status) VALUES
                   ('m_chan_secret','psyche','channel:psyche','private_only','reality','绝密项目密码不可泄露',0.99,'active')"""
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_chan_secret', '项目 密码 绝密')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_chan_secret','memory','psyche','channel:psyche','private_only','绝密','memories','m_chan_secret','2026-12-01')"
            )
            conn.commit()
            conn.close()

            res = retrieve_memories(
                {
                    "scope": {
                        "roleId": "psyche",
                        "audienceId": "aud_user_alice",
                        "allowedVisibilities": ["private_only", "group_public"],
                        "speakerPersonId": "alice",
                        "channelAudienceId": "channel:psyche",
                        "minUserSlots": 1,
                        "minChannelSlots": 1,
                    },
                    "queryText": "项目",
                    "queryTokens": ["项目"],
                    "queryFtsMatch": '"项目"',
                    "tokenizerVersion": EXPECTED_TOKENIZER_VERSION,
                    "alreadyInSurfaceHandles": [],
                    "affectState": {"valence": 0.0, "arousal": 0.2},
                    "candidateLimits": {"maxInlineCards": 3, "maxChars": 800},
                    "dbPath": str(db_path),
                }
            )
            handles = [c["handle"] for c in res["cards"]]
            self.assertIn("mem/m_user_1", handles)
            self.assertIn("mem/m_chan_pub", handles)
            self.assertNotIn("mem/m_chan_secret", handles)
            self.assertGreaterEqual(res["recallTrace"]["userSlotsUsed"], 1)
            self.assertGreaterEqual(res["recallTrace"]["channelSlotsUsed"], 1)

    def test_semantic_cluster_consolidation_respects_visibility_and_owner(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "cluster.sqlite3"
            conn = _create_v5_test_db(db_path)

            # 3 old low-importance memories in SAME visibility + owner -> MUST cluster together
            for idx in range(3):
                mid = f"m_old_{idx}"
                conn.execute(
                    """INSERT INTO memories(mem_id, role_id, audience_id, visibility, owner_person_id,
                       kind, epistemic_kind, title, content, first_person_cue, checksum, importance, ingested_at, status)
                       VALUES (?,'psyche','aud_grp','group_public','p1','episode','reality',
                               '早起喝拿铁打卡','今天早起喝了热拿铁继续写代码','早起喝热拿铁',?,0.35,'2026-10-01T00:00:00Z','active')""",
                    (mid, f"chk_{mid}"),
                )
            # 1 memory with identical text but DIFFERENT visibility ('private_only') -> MUST NOT merge with group_public!
            conn.execute(
                """INSERT INTO memories(mem_id, role_id, audience_id, visibility, owner_person_id,
                   kind, epistemic_kind, title, content, first_person_cue, importance, ingested_at, status)
                   VALUES ('m_priv_same','psyche','aud_grp','private_only','p1','episode','reality',
                           '早起喝拿铁打卡','今天早起喝了热拿铁继续写代码','早起喝热拿铁',0.35,'2026-10-01T00:00:00Z','active')"""
            )
            conn.commit()
            conn.close()

            res = consolidate_memories(
                {
                    "dbPath": str(db_path),
                    "roleId": "psyche",
                    "audienceId": "aud_grp",
                    "nowIso": "2026-12-02T00:00:00Z",
                    "allowedVisibilities": ["group_public", "private_only"],
                    "clusterEnabled": True,
                    "clusterMaxImportance": 0.5,
                    "clusterMinAgeDays": 14,
                    "clusterSimilarityThreshold": 0.75,
                    "clusterMinGroupSize": 3,
                }
            )
            groups = res["clusterGroups"]
            self.assertEqual(len(groups), 1)
            self.assertEqual(groups[0]["visibility"], "group_public")
            self.assertEqual(sorted(groups[0]["memberMemIds"]), ["m_old_0", "m_old_1", "m_old_2"])
            self.assertNotIn("m_priv_same", groups[0]["memberMemIds"])

    def test_weighted_louvain_community_detection_separates_cliques_and_isolates(self) -> None:
        adj = {
            # Dense clique A
            "a1": {"a2": 5.0, "a3": 5.0},
            "a2": {"a1": 5.0, "a3": 5.0},
            "a3": {"a1": 5.0, "a2": 5.0, "b1": 0.1},
            # Dense clique B
            "b1": {"b2": 5.0, "b3": 5.0, "a3": 0.1},
            "b2": {"b1": 5.0, "b3": 5.0},
            "b3": {"b1": 5.0, "b2": 5.0},
            # Isolate with self-loop only
            "iso1": {"iso1": 2.0},
        }
        comms = louvain_communities(adj)
        self.assertEqual(comms["a1"], comms["a2"])
        self.assertEqual(comms["a2"], comms["a3"])
        self.assertEqual(comms["b1"], comms["b2"])
        self.assertEqual(comms["b2"], comms["b3"])
        self.assertNotEqual(comms["a1"], comms["b1"])
        # Isolate placed in its own trailing island community
        self.assertNotEqual(comms["iso1"], comms["a1"])
        self.assertNotEqual(comms["iso1"], comms["b1"])

        payload = build_privacy_payload(
            [
                Interaction("a1", "a2", weight=5.0),
                Interaction("a2", "a3", weight=5.0),
                Interaction("a1", "a3", weight=5.0),
                Interaction("b1", "b2", weight=5.0),
                Interaction("b2", "b3", weight=5.0),
                Interaction("b1", "b3", weight=5.0),
            ],
        )
        self.assertGreaterEqual(payload["meta"]["communityCount"], 2)
        for node in payload["nodes"]:
            self.assertIn("community", node)
            self.assertIn("communityLabel", node)


if __name__ == "__main__":
    unittest.main()
