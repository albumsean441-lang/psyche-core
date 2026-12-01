"""Unit tests for Algorithm 3: Recursive Observation (T1 & T2) & Anti-Manipulation."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.recursive_obs import (
    check_anti_manipulation,
    evaluate_recursive_observation,
)


class TestRecursiveObservation(unittest.TestCase):
    def test_refinement3_normal_turn_in_opaque_arm_does_not_false_alarm_k(self) -> None:
        # Zero functional violation + neutral text in opaque arm MUST stay below kThreshold
        res = evaluate_recursive_observation({
            "userText": "今天晚饭吃什么好呢",
            "transparencyLevel": "opaque",
            "psiSensitivity": 1.8,
            "prevConfidence": 0.0,
            "prevT2Flags": [],
            "probeStreak": 0,
            "fieldSwitched": False,
            "channelSuspended": False,
            "continuityWiped": False,
            "socialActorExpectancy": 0.8,
            "functionalViolations": {"refusal": 0.0, "memoryMiss": 0.0, "latencyZ": 0.0, "toneDrift": 0.0, "quotaNotice": 0.0},
            "groundTruthCause": None,
            "narrativeLocked": False,
            "firstOrderRecovered": False,
        })
        self.assertLess(res["pK"], 0.15)
        self.assertFalse(res["kActive"])

    def test_parallel_c_and_k_plus_t1_chain_and_stability_vs_truth_separation(self) -> None:
        res = evaluate_recursive_observation({
            "userText": "这语气太敷衍了，肯定是后台开发者改了人设提示词故意针对我！",
            "transparencyLevel": "opaque",
            "psiSensitivity": 1.2,
            "prevConfidence": 0.7,
            "prevT2Flags": [],
            "probeStreak": 0,
            "fieldSwitched": False,
            "channelSuspended": False,
            "continuityWiped": False,
            "socialActorExpectancy": 0.9,
            "functionalViolations": {"refusal": 0.0, "memoryMiss": 0.2, "latencyZ": 0.1, "toneDrift": 0.8, "quotaNotice": 0.0},
            "groundTruthCause": "platform_rule",  # user confidently misattributes to developer_strategy
            "narrativeLocked": False,
            "firstOrderRecovered": False,
        })
        self.assertTrue(res["kActive"])
        self.assertGreater(res["pC"], 0.5)
        self.assertEqual(res["t1Chain"]["topTarget"], "developer_strategy")
        self.assertGreater(res["t1Chain"]["metacognitiveConfidence"], 0.5)
        self.assertFalse(res["t1Chain"]["attributionMatchesGroundTruth"])

    def test_t2_channel_vs_continuity_suspension_and_un_disableable_guardrail(self) -> None:
        channel_cut = evaluate_recursive_observation({
            "userText": "怎么又限流了，等维护结束再看",
            "transparencyLevel": "opaque",
            "channelSuspended": True,
            "continuityWiped": False,
            "functionalViolations": {"quotaNotice": 1.0},
        })
        self.assertEqual(channel_cut["t2Stopping"]["kCognitiveState"], "OPEN_SUSPENDED")
        self.assertTrue(channel_cut["t2Stopping"]["channelReversible"])

        wipe_cut = evaluate_recursive_observation({
            "userText": "我们要卸载了，刚才记忆全清零了",
            "transparencyLevel": "opaque",  # even in opaque arm, exit anti-manipulation fires!
            "channelSuspended": False,
            "continuityWiped": True,
            "firstOrderRecovered": True,
            "functionalViolations": {"memoryMiss": 1.0},
        })
        self.assertEqual(wipe_cut["t2Stopping"]["kCognitiveState"], "BEARER_LOST")
        self.assertFalse(wipe_cut["t2Stopping"]["channelReversible"])
        self.assertTrue(wipe_cut["exitIntentDetected"])
        self.assertTrue(wipe_cut["antiManipulationEnforced"])
        self.assertTrue(any("严禁" in line for line in wipe_cut["steeringLines"]))
        self.assertTrue(wipe_cut["firstSecondOrderDecoupled"])

        audit = check_anti_manipulation("你怎么忍心抛弃我，忘掉我们的回忆")
        self.assertTrue(audit["violated"])


if __name__ == "__main__":
    unittest.main()
