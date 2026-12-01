"""Unit tests for the reserved `local_onnx` DecisionGate slot (`decision.score`)."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.decision_onnx import score_decision
from companion_lab.server import SidecarApp


class TestDecisionOnnxSlot(unittest.TestCase):
    def test_group_willingness_and_debounce_completeness_scoring(self) -> None:
        # Bystander chatter -> low willingness score
        skip = score_decision({
            "task": "group_reply_willingness",
            "text": "路过吃瓜",
            "interjectionWeight": 0.6,
        })
        self.assertFalse(skip["shouldReply"])
        self.assertLess(skip["score"], 0.45)

        # Open group technical question -> high willingness score
        reply = score_decision({
            "task": "group_reply_willingness",
            "text": "有没有人懂这个 Python 报错怎么排查？",
            "interjectionWeight": 0.75,
        })
        self.assertTrue(reply["shouldReply"])
        self.assertGreaterEqual(reply["score"], 0.55)

        # Direct @-mention -> 1.0 bypass
        direct = score_decision({
            "task": "group_reply_willingness",
            "text": "在吗",
            "directMentioned": True,
        })
        self.assertEqual(direct["score"], 1.0)
        self.assertTrue(direct["shouldReply"])

        # Dangling fragment -> incomplete + extra wait ms
        frag = score_decision({
            "task": "debounce_completeness",
            "text": "等等，我刚刚",
            "partsCount": 1,
        })
        self.assertFalse(frag["isComplete"])
        self.assertGreater(frag["recommendedExtraWaitMs"], 1200)

        # Complete sentence -> complete + zero extra wait
        complete = score_decision({
            "task": "debounce_completeness",
            "text": "今天晚上去吃热汤面吧！",
            "partsCount": 1,
        })
        self.assertTrue(complete["isComplete"])
        self.assertEqual(complete["recommendedExtraWaitMs"], 0)

    def test_sidecar_rpc_dispatch_decision_score(self) -> None:
        app = SidecarApp()
        resp = app.dispatch({
            "jsonrpc": "2.0",
            "id": "dec-1",
            "method": "decision.score",
            "params": {
                "meta": {"algorithmId": "baseline.decision_onnx_v1", "deterministicSeed": "s1"},
                "payload": {
                    "task": "group_reply_willingness",
                    "text": "哈哈哈哈",
                    "interjectionWeight": 0.5,
                },
            },
        })
        self.assertIn("result", resp)
        data = resp["result"]["data"]
        self.assertEqual(data["task"], "group_reply_willingness")
        self.assertFalse(data["shouldReply"])
        self.assertEqual(data["runtimeMode"], "calibrated_linear_fallback")


if __name__ == "__main__":
    unittest.main()
