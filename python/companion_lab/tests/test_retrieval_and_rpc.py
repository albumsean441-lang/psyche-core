"""Unit tests for Sidecar RPC dispatch, 3D ACL FTS5 retrieval, and external algo loading."""

import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.retrieval import EXPECTED_TOKENIZER_VERSION, retrieve_memories
from companion_lab.server import SidecarApp


class TestRetrievalAndRpc(unittest.TestCase):
    def test_3d_acl_group_isolation_and_ts_tokenized_fts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "mem.sqlite3"
            conn = sqlite3.connect(db_path)
            conn.executescript("""
                CREATE TABLE memories (
                  mem_id TEXT PRIMARY KEY, role_id TEXT, audience_id TEXT, visibility TEXT,
                  epistemic_kind TEXT, first_person_cue TEXT, valence REAL, arousal REAL,
                  importance REAL, half_life_days REAL, relevancy REAL, essential INTEGER, status TEXT
                );
                CREATE VIRTUAL TABLE memories_fts USING fts5(mem_id UNINDEXED, tokens);
                CREATE TABLE recall_objects (
                  handle TEXT PRIMARY KEY, object_type TEXT, role_id TEXT, audience_id TEXT,
                  visibility TEXT, preview_text TEXT, target_table TEXT, target_pk TEXT, created_at TEXT
                );
                CREATE TABLE recall_edges (
                  edge_id INTEGER PRIMARY KEY AUTOINCREMENT, src_handle TEXT, dst_handle TEXT,
                  edge_type TEXT, weight REAL, valid_at TEXT, invalid_at TEXT, instruction_hint TEXT
                );
                CREATE TABLE memories_vec_chunks (
                  mem_id TEXT, chunk_seq INTEGER, chunk_text TEXT, model_id TEXT, dims INTEGER, embedding BLOB, content_hash TEXT
                );
            """)
            # Private secret memory about '开题报告' in aud_priv
            conn.execute(
                "INSERT INTO memories VALUES ('m_priv','psyche','aud_priv','private_only','reality','你私下说过开题报告很焦虑',-0.4,0.8,0.9,28.0,1.0,0,'active')"
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_priv', '开题 题报 报告 焦虑')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_priv','memory','psyche','aud_priv','private_only','私聊开题','memories','m_priv','2026-12-01')"
            )
            # Public group memory in aud_grp
            conn.execute(
                "INSERT INTO memories VALUES ('m_grp','psyche','aud_grp','group_public','reality','大家在群里聊过开题时间',0.1,0.3,0.5,28.0,1.0,0,'active')"
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_grp', '开题 题报 报告 时间')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_grp','memory','psyche','aud_grp','group_public','群聊开题','memories','m_grp','2026-12-01')"
            )
            conn.commit()
            conn.close()

            # Group query MUST NEVER retrieve private_only memory
            grp_res = retrieve_memories({
                "scope": {
                    "roleId": "psyche",
                    "audienceId": "aud_grp",
                    "allowedVisibilities": ["group_public"],
                    "speakerPersonId": "p1",
                },
                "queryText": "开题报告",
                "queryTokens": ["开题", "报告"],
                "queryFtsMatch": '"开题" OR "报告"',
                "tokenizerVersion": EXPECTED_TOKENIZER_VERSION,
                "alreadyInSurfaceHandles": [],
                "affectState": {"valence": 0.0, "arousal": 0.3},
                "candidateLimits": {"maxInlineCards": 3, "maxChars": 400},
                "dbPath": str(db_path),
            })
            self.assertTrue(grp_res["shouldEmit"])
            handles = [c["handle"] for c in grp_res["cards"]]
            self.assertEqual(handles, ["mem/m_grp"])

            # When strictPrivacyIsolation=False (explicit research boundary experiment), cross-field recall works
            relaxed_res = retrieve_memories({
                "scope": {
                    "roleId": "psyche",
                    "audienceId": "aud_grp",
                    "allowedVisibilities": ["group_public", "private_only", "role_shared"],
                    "speakerPersonId": "p1",
                    "strictPrivacyIsolation": False,
                },
                "queryText": "开题报告",
                "queryTokens": ["开题", "报告"],
                "queryFtsMatch": '"开题" OR "报告"',
                "tokenizerVersion": EXPECTED_TOKENIZER_VERSION,
                "alreadyInSurfaceHandles": [],
                "affectState": {"valence": 0.0, "arousal": 0.3},
                "candidateLimits": {"maxInlineCards": 3, "maxChars": 400},
                "dbPath": str(db_path),
            })
            self.assertTrue(relaxed_res["shouldEmit"])
            relaxed_handles = {c["handle"] for c in relaxed_res["cards"]}
            self.assertIn("mem/m_priv", relaxed_handles)
            self.assertIn("mem/m_grp", relaxed_handles)

            # Tokenizer version mismatch MUST fail closed
            with self.assertRaises(ValueError):
                retrieve_memories({
                    "scope": {"roleId": "psyche", "audienceId": "aud_grp", "allowedVisibilities": ["group_public"]},
                    "tokenizerVersion": "wrong-version",
                    "queryTokens": ["开题"],
                    "queryFtsMatch": '"开题"',
                    "dbPath": str(db_path),
                })

    def test_sidecar_app_rpc_and_external_plugin_registration(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            ext_file = Path(tmp) / "custom_paper_algo.py"
            ext_file.write_text(
                "def register_algorithms(registry):\n"
                "    registry.register('scp', 'ext.paper_scp_v2', '2.0.0', lambda p, m: {'custom': True, 'seed': m.get('deterministicSeed')})\n",
                encoding="utf-8",
            )
            app = SidecarApp()
            loaded = app.registry.load_external_dir(tmp)
            self.assertEqual(loaded, ["custom_paper_algo.py"])

            cap_resp = app.dispatch({"jsonrpc": "2.0", "id": "1", "method": "health.capabilities", "params": {"meta": {}, "payload": {}}})
            scp_ids = [item["algorithmId"] for item in cap_resp["result"]["data"]["slots"]["scp"]]
            self.assertIn("ext.paper_scp_v2", scp_ids)

            ext_resp = app.dispatch({
                "jsonrpc": "2.0",
                "id": "2",
                "method": "scp.evaluate",
                "params": {
                    "meta": {"traceId": "t1", "deterministicSeed": "seed-42", "algorithmId": "ext.paper_scp_v2", "budgetMs": 200},
                    "payload": {},
                },
            })
            self.assertTrue(ext_resp["result"]["data"]["custom"])
            self.assertEqual(ext_resp["result"]["data"]["seed"], "seed-42")

    def test_hybrid_vector_only_union_and_3d_acl_vector_isolation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "vec.sqlite3"
            conn = sqlite3.connect(db_path)
            conn.executescript("""
                CREATE TABLE memories (
                  mem_id TEXT PRIMARY KEY, role_id TEXT, audience_id TEXT, visibility TEXT,
                  epistemic_kind TEXT, first_person_cue TEXT, valence REAL, arousal REAL,
                  importance REAL, half_life_days REAL, relevancy REAL, essential INTEGER, status TEXT
                );
                CREATE VIRTUAL TABLE memories_fts USING fts5(mem_id UNINDEXED, tokens);
                CREATE TABLE recall_objects (
                  handle TEXT PRIMARY KEY, object_type TEXT, role_id TEXT, audience_id TEXT,
                  visibility TEXT, preview_text TEXT, target_table TEXT, target_pk TEXT, created_at TEXT
                );
                CREATE TABLE recall_edges (
                  edge_id INTEGER PRIMARY KEY AUTOINCREMENT, src_handle TEXT, dst_handle TEXT,
                  edge_type TEXT, weight REAL, valid_at TEXT, invalid_at TEXT, instruction_hint TEXT
                );
                CREATE TABLE memories_vec_chunks (
                  mem_id TEXT, chunk_seq INTEGER, chunk_text TEXT, model_id TEXT, dims INTEGER, embedding BLOB, content_hash TEXT
                );
            """)
            # Private vector memory (exact match to query vector, but private_only!)
            v_match = np.asarray([1.0, 0.0, 0.0, 0.0], dtype=np.float32)
            v_pub = np.asarray([0.9, 0.43589, 0.0, 0.0], dtype=np.float32)
            conn.execute(
                "INSERT INTO memories VALUES ('m_priv_v','psyche','aud_grp','private_only','reality','私密向量记忆',0.0,0.5,0.8,28.0,1.0,0,'active')"
            )
            conn.execute("INSERT INTO memories_fts VALUES ('m_priv_v', 'unrelated_priv')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('mem/m_priv_v','memory','psyche','aud_grp','private_only','私密','memories','m_priv_v','2026-12-01')"
            )
            conn.execute(
                "INSERT INTO memories_vec_chunks VALUES ('m_priv_v',0,'priv','local-test-4',4,?,'h1')",
                (v_match.tobytes(),),
            )

            # Public episode digest memory with zero FTS lexical overlap, recalled purely via vector!
            conn.execute(
                "INSERT INTO memories VALUES ('ep_pub_1','psyche','aud_grp','group_public','reality','上次群里聊过晚饭聚餐安排',0.2,0.4,0.6,60.0,1.0,0,'active')"
            )
            conn.execute("INSERT INTO memories_fts VALUES ('ep_pub_1', '聚餐 安排')")
            conn.execute(
                "INSERT INTO recall_objects VALUES ('ep/pub_1','episode_digest','psyche','aud_grp','group_public','聚餐摘要','memories','ep_pub_1','2026-12-01')"
            )
            conn.execute(
                "INSERT INTO memories_vec_chunks VALUES ('ep_pub_1',0,'聚餐','local-test-4',4,?,'h2')",
                (v_pub.tobytes(),),
            )
            conn.commit()
            conn.close()

            res = retrieve_memories({
                "scope": {
                    "roleId": "psyche",
                    "audienceId": "aud_grp",
                    "allowedVisibilities": ["group_public"],
                    "speakerPersonId": "p1",
                },
                "queryText": "今晚去哪吃",
                "queryTokens": ["今晚", "去哪"],
                "queryFtsMatch": '"今晚" OR "去哪"',  # Zero FTS overlap!
                "queryVector": [1.0, 0.0, 0.0, 0.0],
                "embeddingModelId": "local-test-4",
                "tokenizerVersion": EXPECTED_TOKENIZER_VERSION,
                "alreadyInSurfaceHandles": [],
                "affectState": {"valence": 0.2, "arousal": 0.3},
                "candidateLimits": {"maxInlineCards": 3, "maxChars": 400},
                "dbPath": str(db_path),
            })
            self.assertTrue(res["shouldEmit"])
            self.assertEqual([c["handle"] for c in res["cards"]], ["ep/pub_1"])
            self.assertGreater(res["cards"][0]["channelScores"]["vec"], 0.85)
            self.assertEqual(res["cards"][0]["channelScores"]["fts"], 0.0)


if __name__ == "__main__":
    unittest.main()
