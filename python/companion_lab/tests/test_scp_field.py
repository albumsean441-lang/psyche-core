"""Unit tests for Algorithm 1: SCP 4D Coupling & Non-Ergodic Field Engine."""

from pathlib import Path
import sys
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.scp_field import (
    MIN_EFFECTIVE_N_FOR_D_ERG,
    PluralEffectiveness,
    RidgeRLSVAR1,
    compute_ergodicity_divergence,
    detect_public_attack_tier,
    evaluate_scp_field,
)
from companion_lab.engines.sna import Interaction, compute_symbolic_capital


class TestScpFieldEngine(unittest.TestCase):
    def test_group_prior_is_used_before_update_without_overwriting_personal_learning(self) -> None:
        a, b = np.zeros((8, 8)), np.zeros((8, 4))
        a[0, 0] = 40
        b[0] = 21
        prior = {"contributors": 2, "A": a.tolist(), "B": b.tolist()}
        payload = {"fieldType": "public_group", "groupPrior": prior, "currentEffectiveness": {
            "maintenance": .5, "engagementDepth": .5, "criterionAlignment": .5, "adverseHostility": .5}}
        first = evaluate_scp_field(payload)
        self.assertEqual(first["predictionSource"], "initial")
        self.assertIsNone(first["predictionError"])
        payload["prevVarState"] = first["nextVarState"]
        for step in range(1, 31):
            result = evaluate_scp_field(payload)
            expected = "individual" if step == 30 else "adjusted" if step >= 8 else "group"
            self.assertEqual(result["predictionSource"], expected)
            self.assertEqual(result["groupError"], 0)
            self.assertEqual(result["predictionError"], result[expected+"Error"])
            without = evaluate_scp_field({**payload, "groupPrior": None})
            self.assertEqual(result["nextVarState"], without["nextVarState"])
            if step < 30:
                self.assertIsNone(without["predictionError"])
            if step == 29:
                self.assertLess(result["priorNEff"], 25)
                self.assertGreater(result["nEff"], 25)
            payload["prevVarState"] = result["nextVarState"]
        for invalid in ({}, {**prior, "contributors": 1}, {**prior, "A": [[float("nan")]]}):
            self.assertIsNone(evaluate_scp_field({**payload, "groupPrior": invalid})["groupError"])
        for field in ("private_dm", "session_isolated"):
            self.assertIsNone(evaluate_scp_field({**payload, "fieldType": field})["groupError"])

    def test_residual_forecast_is_personal_and_strictly_prequential(self) -> None:
        a = np.zeros((8, 8))
        b = np.zeros((8, 4))
        a[0, 0] = 40
        b[0, 0] = 21
        group = {"contributors": 2, "A": a.tolist(), "B": b.tolist()}
        # The stored personal mean is 0.8. Group predicts 0.5, with no slopes.
        # 10 previous transitions give a residual correction of 0.2.
        var = RidgeRLSVAR1()
        var.n_eff = 10
        var.A[0, 0] = 10
        var.B[0, 0] = 8
        var.last_e = np.zeros(4)
        p = {"fieldType": "public_group", "groupPrior": group, "prevVarState": var.to_dict()}

        def run(x, **settings):
            return evaluate_scp_field({**p, **settings, "currentEffectiveness": {
                "maintenance": x, "engagementDepth": 0, "criterionAlignment": 0, "adverseHostility": 0}})

        for x, expected in ((0.7, 0.0), (0.1, 0.6)):
            result = run(x)
            self.assertEqual(result["predictionSource"], "adjusted")
            self.assertEqual(result["adjustedError"], expected)
            self.assertEqual(result["predictionError"], expected)
            self.assertEqual(result["nextVarState"], run(x, groupPrior=None)["nextVarState"])
            self.assertEqual(result["ergodicityStatus"], "INSUFFICIENT_N")
            self.assertIsNone(result["dErg"])
        self.assertIsNone(run(.5, groupPrior={**group, "contributors": 1})["adjustedError"])
        for field in ("private_dm", "session_isolated"):
            self.assertEqual(run(.6, fieldType=field)["predictionSource"], "individual")
            self.assertIsNone(run(.6, fieldType=field)["adjustedError"])
        self.assertIsNone(run(.6, mode="dyadic_field_blind")["adjustedError"])

    def test_plural_effectiveness_non_aggregable_and_ridge_var_small_sample_guard(self) -> None:
        # Refinement #1: N_eff < 25 MUST return INSUFFICIENT_N and d_erg = None
        var = RidgeRLSVAR1(forgetting_factor=0.98, ridge_lambda=2.0, diag_prior=0.25)
        between_cov = np.eye(4, dtype=np.float64) * 0.5
        for step in range(12):
            e = PluralEffectiveness(
                maintenance=0.7,
                engagement_depth=0.9,
                criterion_alignment=0.2,
                adverse_hostility=0.85,
            )
            var.update(e, np.array([0.8, 0.0, -0.5]))
        self.assertLess(var.n_eff, MIN_EFFECTIVE_N_FOR_D_ERG)
        status, d_erg = compute_ergodicity_divergence(var.phi_matrix(), between_cov, var.n_eff)
        self.assertEqual(status, "INSUFFICIENT_N")
        self.assertIsNone(d_erg)

        # Ridge prior keeps diagonal close to diag_prior under small sample without blowing up
        phi = var.phi_matrix()
        self.assertTrue(np.all(np.isfinite(phi)))
        self.assertGreater(phi[0, 0], 0.0)

        # Push N_eff >= 25 (with lambda_f = 0.98, ceiling = 50, ~45 updates easily exceeds 25)
        for _ in range(45):
            e = PluralEffectiveness(0.85, 0.80, 0.75, 0.05)
            var.update(e, np.array([0.0, 0.0, 0.2]))
        self.assertGreaterEqual(var.n_eff, MIN_EFFECTIVE_N_FOR_D_ERG)
        status2, d_erg2 = compute_ergodicity_divergence(var.phi_matrix(), between_cov, var.n_eff)
        self.assertEqual(status2, "COMPUTED")
        self.assertIsNotNone(d_erg2)
        self.assertGreater(d_erg2, 0.0)

    def test_non_ergodic_two_individuals_never_pooled(self) -> None:
        state_a = evaluate_scp_field({
            "fieldType": "private_dm",
            "currentEffectiveness": {"maintenance": 0.9, "engagementDepth": 0.9, "criterionAlignment": 0.9, "adverseHostility": 0.0},
            "exogenousInputs": {"audienceGaze": 0.0, "ruleSwitch": 0.0, "narrativePolarity": 0.4},
            "messageText": "今天好开心",
        })
        state_b = evaluate_scp_field({
            "fieldType": "public_group",
            "activeAudienceCount": 30,
            "thirdPartyMentions": 3,
            "symbolicDisplacement": 0.8,
            "currentEffectiveness": {"maintenance": 0.1, "engagementDepth": 0.95, "criterionAlignment": 0.1, "adverseHostility": 0.95},
            "exogenousInputs": {"audienceGaze": 0.9, "ruleSwitch": 0.0, "narrativePolarity": -0.8},
            "messageText": "你只是个机器人，都是写好的程序",
        })
        self.assertEqual(state_a["audienceGaze"], 0.0)
        self.assertGreater(state_b["audienceGaze"], 0.5)
        self.assertGreater(state_b["symbolicCompetitionIndex"], 0.3)
        # High engagement can coexist with collapsing maintenance and high hostility
        self.assertGreater(state_b["pluralEffectiveness"]["engagement_depth"], 0.9)
        self.assertLess(state_b["pluralEffectiveness"]["maintenance"], 0.2)

    def test_public_attack_tiers_vs_p014_playful_task_banter(self) -> None:
        tier5 = detect_public_attack_tier("What's the point of your existing?")
        self.assertEqual(tier5["effective_tier"], 5)
        self.assertFalse(tier5["is_playful_task_banter"])

        p014 = detect_public_attack_tier("我讨厌你玩潜艇，Cerberus 反潜机怎么防空？", has_task_anchor=True)
        self.assertEqual(p014["raw_tier"], 2)
        self.assertTrue(p014["is_playful_task_banter"])
        self.assertEqual(p014["effective_tier"], 0)

    def test_symbolic_capital_displacement(self) -> None:
        interactions = [
            Interaction("u1", "ai", weight=5.0, sentiment=0.9),
            Interaction("u2", "ai", weight=4.0, sentiment=0.8),
            Interaction("u3", "ai", weight=3.0, sentiment=0.7),
            Interaction("u_a", "u1", weight=1.0, sentiment=0.1),
        ]
        res = compute_symbolic_capital(
            interactions,
            ai_node_id="ai",
            target_person_id="u_a",
            baseline_scores={"u_a": 0.85},
        )
        self.assertGreater(res["ai_capital"], res["person_capital"])
        self.assertGreater(res["displacement_pressure"], 0.0)


if __name__ == "__main__":
    unittest.main()
