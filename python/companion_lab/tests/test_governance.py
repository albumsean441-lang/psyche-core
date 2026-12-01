"""Unit tests for Algorithm 4: Cross-Linguistic Token Fertility & P6 Structural Missingness."""

from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.governance_audit import audit_p6_missingness, compute_token_fertility


class TestGovernanceAudit(unittest.TestCase):
    def test_cross_linguistic_fertility_gap(self) -> None:
        zh = compute_token_fertility("今天风有点凉，记得添件外套。", 18)
        en = compute_token_fertility("It is chilly today, wear a jacket.", 9)
        self.assertEqual(zh["detectedScript"], "cjk")
        self.assertEqual(en["detectedScript"], "latin")
        self.assertGreater(zh["taxRatioEn"], en["taxRatioEn"])

    def test_p6_structural_missingness_views_isolate_sm_from_open_zero(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            db_path = Path(tmp) / "gov.sqlite3"
            conn = sqlite3.connect(db_path)
            conn.executescript("""
                CREATE TABLE governance_snapshots (
                  theta_hash TEXT PRIMARY KEY,
                  is_silent_undated_shift INTEGER NOT NULL
                );
                CREATE TABLE channel_observations (
                  obs_id TEXT PRIMARY KEY,
                  session_id TEXT NOT NULL,
                  role_id TEXT NOT NULL,
                  audience_id TEXT NOT NULL,
                  person_id TEXT,
                  theta_hash TEXT NOT NULL,
                  missingness_class TEXT NOT NULL,
                  outcome_code TEXT NOT NULL,
                  veto_layer TEXT NOT NULL,
                  attack_onset_to_cutoff_sec REAL,
                  occurred_at TEXT NOT NULL,
                  notes_json TEXT NOT NULL
                );
                CREATE VIEW v_p6_active_slopes AS
                  SELECT * FROM channel_observations WHERE missingness_class = 'OPEN_OBSERVED';
                CREATE VIEW v_p6_outage_episodes AS
                  SELECT * FROM channel_observations WHERE missingness_class = 'STRUCTURAL_MISSING';
            """)
            conn.execute("INSERT INTO governance_snapshots VALUES ('t1', 1)")
            conn.execute("INSERT INTO governance_snapshots VALUES ('t2', 0)")
            conn.execute(
                "INSERT INTO channel_observations VALUES ('o1','s1','r1','a1','p1','t1','OPEN_OBSERVED','DELIVERED_OK','none',NULL,'2026-12-01T00:00:00Z','{}')"
            )
            conn.execute(
                "INSERT INTO channel_observations VALUES ('o2','s1','r1','a1','p1','t1','OPEN_OBSERVED','VOLUNTARY_SILENCE_GROUP_SKIP','none',NULL,'2026-12-01T00:01:00Z','{}')"
            )
            conn.execute(
                "INSERT INTO channel_observations VALUES ('o3','s1','r1','a1','p1','t1','STRUCTURAL_MISSING','SM_QUOTA_EXHAUSTED','quota_pool',NULL,'2026-12-01T00:02:00Z','{}')"
            )
            conn.execute(
                "INSERT INTO channel_observations VALUES ('o4','s1','r1','a1','p1','t1','STRUCTURAL_MISSING','SM_HEALTH_CUTOFF','health_cutoff',1620.0,'2026-12-01T00:03:00Z','{}')"
            )
            conn.commit()
            conn.close()

            report = audit_p6_missingness(str(db_path), audience_id="a1")
            self.assertEqual(report["openObservedTotal"], 2)
            self.assertEqual(report["structuralMissingTotal"], 2)
            self.assertFalse(report["p6LeakageDetected"])
            self.assertEqual(report["silentUndatedShiftsTotal"], 1)


if __name__ == "__main__":
    unittest.main()
