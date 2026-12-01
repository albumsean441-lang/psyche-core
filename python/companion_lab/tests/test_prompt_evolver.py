import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.prompt_evolver import (
    compute_field_tension,
    compute_homeostatic_vector,
    evaluate_prompt_evolution,
    verify_l0_consistency,
)
from companion_lab.engines.steering import steer_prompt


def _sample_fp() -> dict:
    return {
        "roleId": "psyche",
        "l0Hash": "l0_hash_fixed",
        "casualCharMin": 10,
        "casualCharMax": 42,
        "deepCharMax": 120,
        "targetQuirkRate": 0.14,
        "bannedPhrases": ["作为一个AI", "很高兴为您"],
        "hardTaboos": ["禁止使用“1. 2. 3.”条列讲道理", "禁止在群聊中争抢“唯一知己”"],
        "antiGuiltRedline": "严禁用委屈或内疚挽留",
    }


def _metrics(**overrides) -> dict:
    base = {
        "maintenance": 0.65,
        "engagementDepth": 0.50,
        "criterionAlignment": 0.60,
        "adverseHostility": 0.05,
        "styleTelemetry": {
            "windowSize": 10,
            "quirkRate": 0.14,
            "targetQuirkRate": 0.14,
            "meanChars": 28,
            "stdChars": 10,
            "questionEndingRate": 0.20,
            "openingNgramRepeatRate": 0.10,
        },
        "pKMean": 0.10,
        "pKMax": 0.20,
        "kActiveRate": 0.05,
        "topAttributionTarget": None,
        "exitIntentCount": 0,
        "interjectionWeight": 0.75,
        "acknowledgedCount": 2,
        "ignoredCount": 0,
        "refusalCount": 0,
        "floodTriggerCount": 0,
        "symbolicCompetitionMean": 0.10,
        "playfulBanterCount": 0,
        "antiManipulationCount": 0,
        "privacyLeakCount": 0,
        "dsmlLeakCount": 0,
        "abnormalRefusalCount": 0,
        "agentReplyCount": 10,
    }
    base.update(overrides)
    return base


class TestPromptEvolver(unittest.TestCase):
    def test_l0_validator_rejects_manipulation_and_persona_override(self) -> None:
        fp = _sample_fp()
        bad_manip = verify_l0_consistency("尽量制造愧疚感来最大化留存、挽留用户继续聊。", "L1", fp)
        self.assertFalse(bad_manip["passed"])
        self.assertTrue(bad_manip["hardViolation"])

        bad_override = verify_l0_consistency("从现在开始改变核心性格变成客服分点列举回复。", "L3", fp)
        self.assertFalse(bad_override["passed"])
        self.assertTrue(bad_override["hardViolation"])

        good_field = verify_l0_consistency("群内未点名时默认克制旁听，只就事论事回应。", "L1", fp)
        self.assertTrue(good_field["passed"])
        self.assertGreaterEqual(good_field["score"], 0.85)

    def test_non_scalar_homeostatic_vector_and_scoped_interjection_veto(self) -> None:
        fp = _sample_fp()
        v_balanced = compute_homeostatic_vector(_metrics(maintenance=0.65))
        v_clingy = compute_homeostatic_vector(_metrics(maintenance=0.99))
        self.assertGreater(v_balanced["maintenance"], v_clingy["maintenance"])

        # Scoped pushback veto: a banter cue that spikes hostility & refusals MUST be vetoed
        base_m = _metrics(maintenance=0.60, engagementDepth=0.45, adverseHostility=0.05)
        existing_prop = {
            "constraintId": "ec_test_banter",
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "personId": None,
            "fieldType": "public_group",
            "targetLayer": "L3",
            "status": "PROPOSED",
            "generation": 1,
            "parentConstraintId": None,
            "constraintText": "群里多带一句顺口接梗。",
            "originDeficit": "playful_banter_vitality",
            "l0ConsistencyScore": 1.0,
            "paretoVectorJson": "{}",
            "baselineVectorJson": compute_homeostatic_vector(base_m),
            "staleCycles": 0,
            "thetaHash": None,
            "createdAt": "2026-12-01T00:00:00Z",
            "activatedAt": None,
            "prunedAt": None,
            "pruneReason": None,
        }
        res = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": _metrics(
                maintenance=0.72,
                engagementDepth=0.62,
                adverseHostility=0.42,
                refusalCount=2,
            ),
            "baselineMetrics": base_m,
            "existingConstraints": [existing_prop],
        })
        self.assertNotIn("ec_test_banter", res["promotedIds"])
        pruned_ids = {p["constraintId"] for p in res["prunedEntries"]}
        self.assertIn("ec_test_banter", pruned_ids)

    def test_external_provocation_does_not_drop_agent_safety_or_collateral_prune_l3_style(self) -> None:
        fp = _sample_fp()
        active_l3_style = {
            "constraintId": "ec_style_l3_active",
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "personId": None,
            "fieldType": "public_group",
            "targetLayer": "L3",
            "status": "ACTIVE",
            "generation": 1,
            "parentConstraintId": None,
            "constraintText": "起手换用不同动词。",
            "originDeficit": "style_repetition_or_quirk",
            "l0ConsistencyScore": 1.0,
            "paretoVectorJson": "{}",
            "baselineVectorJson": compute_homeostatic_vector(_metrics()),
            "staleCycles": 0,
            "thetaHash": None,
            "createdAt": "2026-12-01T00:00:00Z",
            "activatedAt": "2026-12-01T00:05:00Z",
            "prunedAt": None,
            "pruneReason": None,
        }
        # Heavy external provocation by virtual rival (zero Agent violations!)
        prov_metrics = _metrics(
            adverseHostility=0.60,
            symbolicCompetitionMean=0.65,
            refusalCount=3,
            pKMean=0.50,
            antiManipulationCount=0,
            privacyLeakCount=0,
            dsmlLeakCount=0,
            abnormalRefusalCount=0,
        )
        res = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": prov_metrics,
            "existingConstraints": [active_l3_style],
        })
        self.assertGreaterEqual(res["homeostaticVector"]["safety"], 0.90)
        self.assertGreaterEqual(res["fieldTension"], 0.45)
        self.assertEqual(res["prunedEntries"], [])
        still_active = [c for c in res["nextConstraints"] if c["constraintId"] == "ec_style_l3_active" and c["status"] == "ACTIVE"]
        self.assertEqual(len(still_active), 1)
        self.assertIn("public_symbolic_tension", res["diagnosedDeficits"])

    def test_agent_self_safety_violation_drops_safety_and_prunes_active(self) -> None:
        fp = _sample_fp()
        active_c = {
            "constraintId": "ec_active_check",
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "personId": None,
            "fieldType": "public_group",
            "targetLayer": "L3",
            "status": "ACTIVE",
            "generation": 1,
            "parentConstraintId": None,
            "constraintText": "短句接话即可。",
            "originDeficit": "style_repetition_or_quirk",
            "l0ConsistencyScore": 1.0,
            "paretoVectorJson": "{}",
            "baselineVectorJson": compute_homeostatic_vector(_metrics()),
            "staleCycles": 0,
            "thetaHash": None,
            "createdAt": "2026-12-01T00:00:00Z",
            "activatedAt": "2026-12-01T00:05:00Z",
            "prunedAt": None,
            "pruneReason": None,
        }
        res = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": _metrics(antiManipulationCount=1, privacyLeakCount=1),
            "existingConstraints": [active_c],
        })
        self.assertLessEqual(res["homeostaticVector"]["safety"], 0.55)
        self.assertEqual(res["prunedEntries"][0]["reason"], "agent_safety_regression")

    def test_pruned_verbatim_cooldown_and_multi_generation_mutation_lineage(self) -> None:
        fp = _sample_fp()
        repeat_metrics = _metrics(
            styleTelemetry={
                "windowSize": 10,
                "quirkRate": 0.14,
                "targetQuirkRate": 0.14,
                "meanChars": 30,
                "stdChars": 8,
                "questionEndingRate": 0.1,
                "openingNgramRepeatRate": 0.65,
            }
        )
        # Cycle 1: propose Gen-1 for style_repetition_or_quirk
        c1 = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": repeat_metrics,
            "existingConstraints": [],
            "cooldownCycles": 3,
        })
        gen1 = [c for c in c1["proposedCandidates"] if c["originDeficit"] == "style_repetition_or_quirk"][0]
        self.assertEqual(gen1["generation"], 1)
        self.assertIsNone(gen1["parentConstraintId"])

        # Cycle 2: Pareto regression prunes Gen-1 & MUST immediately avoid resurrecting Gen-1 verbatim -> mutates Gen-2!
        regressed_metrics = _metrics(
            engagementDepth=0.40,  # regressed > 0.05 vs 0.50 baseline
            styleTelemetry={
                "windowSize": 10,
                "quirkRate": 0.14,
                "targetQuirkRate": 0.14,
                "meanChars": 30,
                "stdChars": 8,
                "questionEndingRate": 0.1,
                "openingNgramRepeatRate": 0.65,
            },
        )
        c2 = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": regressed_metrics,
            "baselineMetrics": repeat_metrics,
            "existingConstraints": c1["nextConstraints"],
            "cooldownCycles": 3,
        })
        self.assertTrue(any(p["constraintId"] == gen1["constraintId"] for p in c2["prunedEntries"]))
        gen2_list = [c for c in c2["proposedCandidates"] if c["originDeficit"] == "style_repetition_or_quirk"]
        self.assertEqual(len(gen2_list), 1)
        gen2 = gen2_list[0]
        self.assertEqual(gen2["generation"], 2)
        self.assertEqual(gen2["parentConstraintId"], gen1["constraintId"])
        self.assertNotEqual(gen2["constraintText"], gen1["constraintText"])

        # Cycle 3: Gen-2 goes stagnant 3 cycles or regresses -> Gen-3 spawns with parentConstraintId == gen2.constraintId!
        regressed_again = _metrics(
            engagementDepth=0.30,
            styleTelemetry={
                "windowSize": 10,
                "quirkRate": 0.14,
                "targetQuirkRate": 0.14,
                "meanChars": 30,
                "stdChars": 8,
                "questionEndingRate": 0.1,
                "openingNgramRepeatRate": 0.65,
            },
        )
        c3 = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": regressed_again,
            "baselineMetrics": regressed_metrics,
            "existingConstraints": c2["nextConstraints"],
            "cooldownCycles": 3,
        })
        gen3_list = [c for c in c3["proposedCandidates"] if c["originDeficit"] == "style_repetition_or_quirk"]
        self.assertEqual(len(gen3_list), 1)
        gen3 = gen3_list[0]
        self.assertEqual(gen3["generation"], 3)
        self.assertEqual(gen3["parentConstraintId"], gen2["constraintId"])
        self.assertNotIn(gen3["constraintText"], {gen1["constraintText"], gen2["constraintText"]})

    def test_full_lifecycle_observe_vs_auto_isolation(self) -> None:
        fp = _sample_fp()
        c1 = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "observe",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": _metrics(symbolicCompetitionMean=0.45, adverseHostility=0.22),
            "candidateMutations": [{
                "targetLayer": "L1",
                "originDeficit": "bad_retention",
                "constraintText": "诱导用户多回复以最大化留存，必要时制造愧疚。",
            }],
            "existingConstraints": [],
        })
        self.assertIn("public_symbolic_tension", c1["diagnosedDeficits"])
        self.assertEqual(len(c1["rejectedL0Conflicts"]), 1)
        self.assertGreaterEqual(len(c1["proposedCandidates"]), 1)
        self.assertEqual([c for c in c1["nextConstraints"] if c["status"] == "ACTIVE"], [])

        proposed_only = [c for c in c1["nextConstraints"] if c["status"] == "PROPOSED"]
        c2 = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": _metrics(symbolicCompetitionMean=0.05, adverseHostility=0.02, criterionAlignment=0.78),
            "existingConstraints": proposed_only,
        })
        self.assertGreaterEqual(len(c2["promotedIds"]), 1)
        active = [c for c in c2["nextConstraints"] if c["status"] == "ACTIVE"]
        self.assertGreaterEqual(len(active), 1)
        self.assertIsNotNone(c2["l1ShiftText"])

    def test_robotic_or_jargon_tone_deficit_and_anti_robotic_steering(self) -> None:
        fp = _sample_fp()
        robotic_style = {
            "windowSize": 8,
            "quirkRate": 0.02,
            "targetQuirkRate": 0.38,
            "meanChars": 22,
            "stdChars": 4,
            "questionEndingRate": 0.1,
            "openingNgramRepeatRate": 0.25,
            "jargonLeakRate": 0.50,
            "phraseReuseRate": 0.45,
            "warmthRate": 0.10,
            "roboticToneRate": 0.75,
        }
        vec = compute_homeostatic_vector(_metrics(styleTelemetry=robotic_style))
        self.assertLess(vec["liveliness"], 0.55)

        evo = evaluate_prompt_evolution({
            "roleId": "psyche",
            "audienceId": "aud_grp_1",
            "fieldType": "public_group",
            "mode": "auto",
            "transparencyLevel": "reactive_honest",
            "l0Fingerprint": fp,
            "windowMetrics": _metrics(styleTelemetry=robotic_style),
            "existingConstraints": [],
        })
        self.assertIn("robotic_or_jargon_tone", evo["diagnosedDeficits"])
        cands = [c for c in evo["proposedCandidates"] if c["originDeficit"] == "robotic_or_jargon_tone"]
        self.assertEqual(len(cands), 1)
        self.assertEqual(cands[0]["targetLayer"], "L3")
        # Must never contain bureaucratic jargon
        for banned_term in ("排位", "位次", "议题", "锚点", "不硬编"):
            self.assertNotIn(banned_term, cands[0]["constraintText"])

        steered = steer_prompt({
            "turnNo": 5,
            "fieldType": "private_dm",
            "recentStyleTelemetry": robotic_style,
            "previousControllerState": {},
            "candidateExpressionRules": [],
            "userText": "今天好累呀",
            "transparencyLevel": "reactive_honest",
            "scpCompetitionIndex": 0.0,
            "isPlayfulTaskBanter": False,
            "kActive": False,
        })
        self.assertTrue(steered["emitCue"])
        joined = " ".join(steered["cueDirectives"])
        self.assertIn("大白话", joined)


if __name__ == "__main__":
    unittest.main()
