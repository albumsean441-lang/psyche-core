"""Unit tests for Algorithm 2: Chronos / Aion Dual-Axis & Temporal Affect Engine."""

from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from companion_lab.engines.temporal_affect import (
    compute_rqa,
    evaluate_temporal_affect,
    score_rwd_candidates,
    update_aion_horizon,
)


class TestTemporalAffectEngine(unittest.TestCase):
    def test_no_protention_yields_pure_inactivity(self) -> None:
        # Clean goodnight closes protention -> no fabricated longing after long Chronos gap
        horizon = update_aion_horizon(
            prev_retention=0.8,
            elapsed_sec=60.0,
            interaction_quality=0.9,
            open_arc=0.2,
            return_anchor=0.0,
            phase_regularity=0.5,
            closed_flag=True,
        )
        self.assertEqual(horizon["frozenProtention"], 0.0)

        res = evaluate_temporal_affect({
            "mode": "chronos_aion_gated",
            "elapsedSec": 36_000.0,
            "expectedReturnSec": 3600.0,
            "channelState": "OPEN",
            "retention": horizon["retention"],
            "frozenProtention": horizon["frozenProtention"],
            "independentObs": {"physArousal": None, "feltDurationRatio": None},
        })
        self.assertFalse(res["gatePassed"])
        self.assertEqual(res["stateLabel"], "PURE_INACTIVITY")
        self.assertEqual(res["intensity"], 0.0)
        # Refinement #2: unobserved independent signals stay strictly None
        self.assertIsNone(res["physArousal"])
        self.assertIsNone(res["feltDurationRatio"])

    def test_severed_channel_amplifies_tension_and_censors_probing(self) -> None:
        open_res = evaluate_temporal_affect({
            "mode": "chronos_aion_gated",
            "elapsedSec": 3600.0,
            "expectedReturnSec": 3600.0,
            "channelState": "OPEN",
            "abruptOpaqueCut": False,
            "retention": 0.85,
            "frozenProtention": 0.90,
            "preGapValence": 0.4,
            "observedProbingRate": 0.0,
            "independentObs": {"physArousal": 0.35, "feltDurationRatio": 1.2},
        })
        severed_res = evaluate_temporal_affect({
            "mode": "chronos_aion_gated",
            "elapsedSec": 3600.0,
            "expectedReturnSec": 3600.0,
            "channelState": "SEVERED",
            "abruptOpaqueCut": True,
            "retention": 0.85,
            "frozenProtention": 0.90,
            "preGapValence": 0.4,
            "observedProbingRate": 0.0,
            "independentObs": {"physArousal": None, "feltDurationRatio": None},
        })
        self.assertTrue(open_res["gatePassed"])
        self.assertGreater(severed_res["intensity"], open_res["intensity"])
        self.assertLess(severed_res["valence"], open_res["valence"])
        self.assertEqual(severed_res["probingObservationStatus"], "CENSORED")
        self.assertIsNone(severed_res["probingRate"])
        self.assertIsNone(severed_res["physArousal"])
        self.assertEqual(open_res["physArousal"], 0.35)
        self.assertEqual(open_res["feltDurationRatio"], 1.2)

    def test_rwd_penalizes_verbatim_copy_and_rqa_computes_metrics(self) -> None:
        anchor = [1.0, 0.0, 0.0]
        recent = [[0.99, 0.14, 0.0]]  # almost identical to verbatim copy
        candidates = [
            {"id": "copy", "vector": [0.99, 0.14, 0.0], "hasChronosShiftCue": False},
            {"id": "diff_echo", "vector": [0.55, 0.83, 0.0], "hasChronosShiftCue": True},
        ]
        ranked = score_rwd_candidates(candidates, anchor, recent)
        self.assertEqual(ranked[0]["id"], "diff_echo")
        self.assertTrue(ranked[1]["penalizedAsCopy"])

        series = [
            [1.0, 0.2, 0.5],
            [1.1, 0.25, 0.48],
            [2.0, -0.5, -0.2],
            [1.02, 0.21, 0.49],
            [1.09, 0.24, 0.47],
        ]
        rqa = compute_rqa(series, epsilon=0.6)
        self.assertGreater(rqa["rr"], 0.0)
        self.assertGreaterEqual(rqa["det"], 0.0)
        self.assertLessEqual(rqa["det"], 1.0)


if __name__ == "__main__":
    unittest.main()
