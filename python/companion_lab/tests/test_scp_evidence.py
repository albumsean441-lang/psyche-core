"""Time direction and eligibility checks for SCP between-speaker diagnostics."""

import copy
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from companion_lab.engines.scp_field import evaluate_scp_field, compute_ergodicity_divergence


def point(state=None, *, align=0.5, hostility=0.0, **options):
    return evaluate_scp_field({
        "fieldType": "public_group", "prevVarState": state,
        "currentEffectiveness": {"engagementDepth": 0.6, "maintenance": 0.2,
                                 "criterionAlignment": align, "adverseHostility": hostility},
        **options,
    })


def history(steps):
    state = None
    for t in range(steps):
        state = point(state, align=float(t % 2))["nextVarState"]
    return state


class TestScpEvidence(unittest.TestCase):
    def test_current_polarity_cannot_predict_its_own_target(self):
        state = history(12)
        before = copy.deepcopy(state)
        a = point(state, exogenousInputs={"narrativePolarity": -1.0})
        b = point(state, exogenousInputs={"narrativePolarity": 1.0})
        self.assertEqual(a, b)
        self.assertEqual(state, before)
        self.assertEqual(a["laggedPolarity"], 1)
        changed = point(state, hostility=1.0)
        self.assertEqual(changed["nextVarState"]["A"], a["nextVarState"]["A"])
        self.assertEqual(point(changed["nextVarState"])["laggedPolarity"], -1)

    def test_legacy_contaminated_feature_removed_before_first_forecast(self):
        dirty = history(35)
        dirty.pop("lagged_polarity")
        clean = copy.deepcopy(dirty)
        for x in (clean, dirty):
            for i in range(8):
                x["A"][i][-1] = x["A"][-1][i] = 0 if x is clean else 100
            x["B"][-1] = [0 if x is clean else 100] * 4
            x["W"][-1] = [0 if x is clean else -50] * 4
        a = point(dirty)
        self.assertEqual(a, point(clean))
        self.assertTrue(a["nextVarState"]["lagged_polarity"])
        self.assertEqual(a["priorNEff"], round(dirty["n_eff"], 6))
        self.assertEqual(a["predictionSource"], "individual")
        self.assertGreater(a["nextVarState"]["A"][-1][-1], 0)

    def test_rank_and_support_are_independent_of_personal_sample_count(self):
        state = history(36)
        cov = (np.eye(4) * 0.25 - 0.05).tolist()
        def run(c, eligible=5):
            return point(state, betweenPersonCov=c, betweenEligible=eligible)
        valid = run(cov)
        self.assertEqual(valid["ergodicityStatus"], "COMPUTED")
        self.assertEqual(valid["betweenRank"], 4)
        self.assertGreater(valid["dErg"], 0)
        self.assertEqual(run(cov, 4)["ergodicityStatus"], "INSUFFICIENT_BETWEEN_PEERS")
        self.assertEqual(run(None)["ergodicityStatus"], "NO_BETWEEN_BASELINE")
        self.assertEqual(point(history(6), betweenPersonCov=cov, betweenEligible=5)["ergodicityStatus"],
                         "INSUFFICIENT_N")
        for c in ([[1.0]], [[1.0]*4]*4, np.diag([1.,1.,1.,0.]).tolist(),
                  np.diag([1.,1.,1.,1e-12]).tolist(), np.diag([1.,1.,1.,-1.]).tolist(),
                  np.triu(np.ones((4,4))).tolist(), [["not-a-number"] * 4] * 4):
            r = run(c)
            self.assertIsNone(r["dErg"])
            self.assertNotEqual(r["ergodicityStatus"], "COMPUTED")
            self.assertEqual(r["nextVarState"],valid["nextVarState"])
            self.assertEqual(r["predictionError"],valid["predictionError"])
            self.assertIsNone(compute_ergodicity_divergence(np.eye(4), c, 26.)[1])
        self.assertEqual(run(np.diag([1.,1.,1.,0.]).tolist())["betweenRank"], 3)

    def test_smooth_comparator_is_shadow_only(self):
        a = np.zeros((8, 8))
        a[0, 0] = 40
        prior = {"A": a.tolist(), "B": np.zeros((8, 4)).tolist(), "contributors": 3}
        state = history(14)
        result = point(state, groupPrior=prior)
        self.assertEqual(result["predictionSource"], "adjusted")
        self.assertEqual(result["predictionError"], result["adjustedError"])
        self.assertIsNotNone(result["smoothError"])
        self.assertNotEqual(result["smoothError"], result["predictionError"])
        self.assertEqual(result["nextVarState"], point(state)["nextVarState"])
        for n in (4,36):
            self.assertIsNone(point(history(n), groupPrior=prior)["smoothError"])


if __name__ == "__main__":
    unittest.main()
