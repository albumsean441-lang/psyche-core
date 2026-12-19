import json
import math
import unittest

from companion_lab.engines.retrieval import topic_drift
from companion_lab.engines.temporal_affect import evaluate_temporal_affect
from companion_lab.server import SidecarApp


class ObservationWiring(unittest.TestCase):
    def test_registry_reports_actual_fallback_and_masks_social_scores(self):
        app = SidecarApp()
        events = [{"source": who, "target": "agent", "kind": "reply", "ts": 86400}
                  for who in ("person_one", "person_two", "person_two")]
        params = {"payload": {"interactions": events, "masked": True, "aiNodeId": "agent", "nowTs": 86500},
                  "meta": {"algorithmId": "missing.version"}}
        result = app.dispatch({"id": "1", "method": "sna.analyze", "params": params})["result"]
        provenance = result["provenance"]
        self.assertTrue(provenance["fallbackUsed"])
        self.assertEqual(provenance["algorithmId"], "baseline.hybrid_pagerank_v1")
        data = result["data"]
        self.assertNotIn("person_", json.dumps(data))
        self.assertEqual(len(data["nodes"]), 3)
        self.assertEqual(len(data["edges"]), 2)
        self.assertTrue(all(n["propagatedCommunity"].startswith("c") for n in data["nodes"]))
        self.assertIsNone(data["meta"]["displacement"])
        self.assertGreater(data["meta"]["agentCapital"], 0)
        params["meta"]["algorithmId"] = provenance["algorithmId"]
        retried = app.dispatch({"method":"sna.analyze", "params":params})["result"]
        self.assertFalse(retried["provenance"]["fallbackUsed"])
        self.assertEqual(data, retried["data"])

    def test_temporal_offline_noise_and_copy_control(self):
        repeated = [[1, 2, 3]] * 8
        short = evaluate_temporal_affect({"offlineSeries": repeated[:7] + [[math.nan,0,0],[1],[0,"bad",1]]})
        self.assertIsNone(short["rqa"])
        self.assertEqual(short["samples"], 7)
        drafts = [{"id": str(i), "vector": vec} for i, vec in enumerate([[1,0],[1,0],[0.5,0.866]])]
        observed = evaluate_temporal_affect({"offlineSeries": repeated, "offlineDrafts":drafts})
        self.assertTrue(observed["offlineOnly"])
        self.assertEqual(observed["rqa"]["rr"], 1)
        self.assertTrue(observed["rwd"][0]["penalizedAsCopy"])
        self.assertEqual(observed["rwd"][0]["rwdScore"], 0)
        drafts[1]["vector"] = [0,1]
        fresh = evaluate_temporal_affect({"offlineSeries": repeated, "offlineDrafts":drafts})
        self.assertGreater(fresh["rwd"][0]["rwdScore"], .8)

    def test_topic_drift_uses_available_context(self):
        self.assertEqual(topic_drift("早上好", []), 0)
        self.assertEqual(topic_drift("早上好", ["早上好"]), 0)
        self.assertGreater(topic_drift("今天气温如何", ["哪个型号的电脑好用"]), .8)
