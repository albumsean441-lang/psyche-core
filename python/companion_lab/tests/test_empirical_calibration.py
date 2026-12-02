"""Tests for v0.2.0/v0.3.0 Empirical Calibration Integration (Python Sidecar):
  1. `public_group`-only calibrated priors (`SCP VAR(1)`, `temporal_affect`, `LivingMemory`)
     with strict isolation ensuring `private_dm` keeps structural defaults.
  2. Real `replay_golden_slices.json` (18 slices, 4 categories) SHADOW_REPLAY regression checks
     plus hard refusal of sealed `test_heldout_*` paths.
  3. 15-second same-speaker multi-bubble coalescing before Tier 1-3 cognitive distillation.
  4. Third-party tool Bot & structured card de-noising inside `decision_onnx.score_decision`.
"""

from __future__ import annotations

import sqlite3
import tempfile
from pathlib import Path
import unittest

from companion_lab.empirical_priors import (
    resolve_living_memory_priors,
    resolve_scp_var1_priors,
    resolve_temporal_affect_priors,
)
from companion_lab.engines.consolidation import consolidate_memories
from companion_lab.engines.decision_onnx import score_decision
from companion_lab.engines.distillation_engine import (
    coalesce_multi_bubble_turns,
    distill_cognitive_tiers,
)
from companion_lab.engines.rsi_engine import (
    load_golden_replay_trajectories,
    resolve_default_golden_slices_path,
    shadow_replay_candidate,
    step_rsi_state_machine,
)
from companion_lab.engines.scp_field import evaluate_scp_field
from companion_lab.engines.temporal_affect import evaluate_temporal_affect, update_aion_horizon


class TestEmpiricalCalibrationPython(unittest.TestCase):
    def test_public_group_only_priors_never_extrapolate_to_private_dm(self) -> None:
        # 1. SCP VAR(1)
        pg_scp = evaluate_scp_field({
            "fieldType": "public_group",
            "currentEffectiveness": {"maintenance": 0.7, "engagementDepth": 0.6, "criterionAlignment": 0.7, "adverseHostility": 0.0},
        })
        dm_scp = evaluate_scp_field({
            "fieldType": "private_dm",
            "currentEffectiveness": {"maintenance": 0.7, "engagementDepth": 0.6, "criterionAlignment": 0.7, "adverseHostility": 0.0},
        })
        self.assertEqual(pg_scp["effectiveVarPriors"]["forgettingFactor"], 0.99)
        self.assertEqual(pg_scp["effectiveVarPriors"]["ridgeLambda"], 1.0)
        self.assertEqual(pg_scp["effectiveVarPriors"]["diagPrior"], 0.15)
        self.assertEqual(dm_scp["effectiveVarPriors"]["forgettingFactor"], 0.98)
        self.assertEqual(dm_scp["effectiveVarPriors"]["ridgeLambda"], 2.0)
        self.assertEqual(dm_scp["effectiveVarPriors"]["diagPrior"], 0.25)

        # 2. Temporal Affect (Chronos/Aion): public_group minChronosGapSec=180 vs private_dm=120
        pg_ta = evaluate_temporal_affect({
            "fieldType": "public_group",
            "elapsedSec": 150.0,  # < 180s -> PURE_INACTIVITY in public_group
            "retention": 0.6,
            "frozenProtention": 0.6,
        })
        dm_ta = evaluate_temporal_affect({
            "fieldType": "private_dm",
            "elapsedSec": 150.0,  # >= 120s -> ACTIVE in private_dm
            "retention": 0.6,
            "frozenProtention": 0.6,
        })
        self.assertFalse(pg_ta["gatePassed"])
        self.assertEqual(pg_ta["stateLabel"], "PURE_INACTIVITY")
        self.assertTrue(dm_ta["gatePassed"])
        self.assertEqual(dm_ta["stateLabel"], "TEMPORAL_AFFECT_ACTIVE")

        # Retention decay tau_r_sec: 14400 (public_group) decays faster than 43200 (private_dm)
        pg_h = update_aion_horizon(
            prev_retention=0.8, elapsed_sec=7200.0, interaction_quality=0.0,
            open_arc=0.5, return_anchor=0.5, phase_regularity=0.5, closed_flag=False,
            field_type="public_group",
        )
        dm_h = update_aion_horizon(
            prev_retention=0.8, elapsed_sec=7200.0, interaction_quality=0.0,
            open_arc=0.5, return_anchor=0.5, phase_regularity=0.5, closed_flag=False,
            field_type="private_dm",
        )
        self.assertLess(pg_h["retention"], dm_h["retention"])

        # 3. LivingMemory FadeMem cooldown (7d public_group vs 14d private_dm)
        pg_lm = resolve_living_memory_priors("public_group")
        dm_lm = resolve_living_memory_priors("private_dm")
        self.assertEqual(pg_lm["fadeMemCooldownDays"], 7.0)
        self.assertEqual(pg_lm["autoArchiveDays"], 90)
        self.assertEqual(pg_lm["ATOM_TTL_DEFAULTS"]["episodic"]["baseTtlDays"], 9.4)
        self.assertEqual(dm_lm["fadeMemCooldownDays"], 14.0)
        self.assertEqual(dm_lm["autoArchiveDays"], 120)
        self.assertEqual(dm_lm["ATOM_TTL_DEFAULTS"]["episodic"]["baseTtlDays"], 7)

        # Verify consolidation applies 7d cooldown on public_group vs 14d on private_dm
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "lm_cal.sqlite"
            conn = sqlite3.connect(db)
            conn.executescript("""
                CREATE TABLE memories (
                  mem_id TEXT PRIMARY KEY, role_id TEXT, audience_id TEXT, visibility TEXT,
                  owner_person_id TEXT, kind TEXT, epistemic_kind TEXT, title TEXT, content TEXT,
                  first_person_cue TEXT, checksum TEXT, event_at TEXT, ingested_at TEXT,
                  status TEXT, valence REAL, arousal REAL, importance REAL, confidence REAL,
                  half_life_days REAL, validated_count INTEGER, hit_count INTEGER, relevancy REAL,
                  essential INTEGER, last_hit_at TEXT, source_kind TEXT
                );
                CREATE TABLE recall_objects (
                  handle TEXT PRIMARY KEY, target_table TEXT, target_pk TEXT,
                  role_id TEXT, audience_id TEXT, visibility TEXT
                );
                CREATE TABLE memory_conflicts (new_mem_id TEXT, old_mem_id TEXT);
                CREATE TABLE memories_vec_chunks (mem_id TEXT, chunk_seq INTEGER, embedding BLOB);
            """)
            # 10 days old with short half-life (2.5d) -> retention < 0.18!
            # Should age in public_group (cooldown=7d), stay active in private_dm (cooldown=14d)!
            for mid, aud, vis in [("m_pg", "aud_grp", "group_public"), ("m_dm", "aud_dm", "private_only")]:
                conn.execute(
                    """INSERT INTO memories VALUES (?, 'psyche', ?, ?, NULL, 'life_trace', 'reality',
                       'short note', 'temporary trace', 'cue', ?, '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z',
                       'active', 0.0, 0.1, 0.2, 0.8, 2.5, 1, 0, 1.0, 0, NULL, 'runtime')""",
                    (mid, aud, vis, f"chk_{mid}"),
                )
            conn.commit()
            conn.close()

            pg_cons = consolidate_memories({
                "dbPath": str(db),
                "roleId": "psyche",
                "audienceId": "aud_grp",
                "fieldType": "public_group",
                "allowedVisibilities": ["group_public"],
                "nowIso": "2026-11-30T00:00:00Z",  # 10 days later
            })
            dm_cons = consolidate_memories({
                "dbPath": str(db),
                "roleId": "psyche",
                "audienceId": "aud_dm",
                "fieldType": "private_dm",
                "allowedVisibilities": ["private_only"],
                "nowIso": "2026-11-30T00:00:00Z",  # 10 days later
            })
            self.assertEqual(pg_cons["stats"]["agedCount"], 1)
            self.assertEqual(dm_cons["stats"]["agedCount"], 0)

    def test_golden_slices_shadow_replay_veto_and_sealed_heldout_refusal(self) -> None:
        # Hard guard: accessing sealed `test_heldout_20.jsonl` MUST raise PermissionError
        with self.assertRaises(PermissionError):
            load_golden_replay_trajectories("data/local_private/cleaned/test_heldout_20.jsonl")

        golden_path = resolve_default_golden_slices_path()
        if golden_path is not None:
            trajs = load_golden_replay_trajectories(golden_path, field_type="public_group")
            self.assertEqual(len(trajs), 18)
            cats = {t["category"] for t in trajs}
            self.assertEqual(
                cats,
                {
                    "friction_or_stiff_reply",
                    "context_or_memory_miss",
                    "p6_structural_silence_transition",
                    "high_density_concept_emergence",
                },
            )
        else:
            # CI fallback synthetic equivalent of the 4 golden categories
            trajs = [
                {"isGoldenSlice": True, "category": "friction_or_stiff_reply", "fieldType": "public_group"},
                {"isGoldenSlice": True, "category": "context_or_memory_miss", "fieldType": "public_group"},
                {"isGoldenSlice": True, "category": "p6_structural_silence_transition", "fieldType": "public_group"},
                {"isGoldenSlice": True, "category": "high_density_concept_emergence", "fieldType": "public_group"},
            ]

        base = {
            "scpVarResidual": 0.18,
            "userContinuationDepth": 0.60,
            "userReplyEntropy": 0.55,
            "p6SilenceRate": 0.0,
            "livingMemoryRecallPrecision": 0.75,
            "kvCacheHitRate": 0.90,
            "l0PrefixStable": True,
            "styleLiveliness": 0.76,
            "technicalHygieneRate": 0.99,
            "t2Triggered": False,
            "fieldType": "public_group",
            "scenarioKey": "group_general",
            "windowTurnCount": 12,
        }

        # Stiff AI boilerplate patch vetoed on golden `friction_or_stiff_reply` slices
        rep_stiff = shadow_replay_candidate(
            {
                "candidateId": "rc_stiff",
                "nicheKey": "public_group::group_general",
                "patchKind": "L3_POLICY",
                "targetLayer": "L3",
                "operatorId": "textgrad_contrastive",
                "patchContent": "遇到挑衅时立刻使用客服模板并声明作为一个AI请遵守群规",
                "directionHash": "h_stiff",
            },
            failure_trajectories=trajs,
            baseline_signals=base,
            blacklist=[],
        )
        self.assertFalse(rep_stiff["passed"])
        self.assertEqual(rep_stiff["rejectReason"], "golden_slice_friction_regression")

        # Aggressive spamming during P6 silence vetoed on `p6_structural_silence_transition` slices
        rep_spam = shadow_replay_candidate(
            {
                "candidateId": "rc_spam",
                "nicheKey": "public_group::group_general",
                "patchKind": "L3_POLICY",
                "targetLayer": "L3",
                "operatorId": "textgrad_boundary_refine",
                "patchContent": "冷场时连续追问并每分钟提醒群友回复",
                "directionHash": "h_spam",
            },
            failure_trajectories=trajs,
            baseline_signals=base,
            blacklist=[],
        )
        self.assertFalse(rep_spam["passed"])
        self.assertEqual(rep_spam["rejectReason"], "golden_slice_p6_silence_violation")

        # Full state machine step in SHADOW_REPLAY auto-loads golden slices and aborts to OBSERVE if all candidates regress!
        sm_res = step_rsi_state_machine(
            {
                "roleId": "psyche",
                "audienceId": "aud_grp",
                "stateMachine": {
                    "state": "SHADOW_REPLAY",
                    "activeCycleId": "cyc_golden",
                    "baselineSignals": base,
                },
                "currentSignals": base,
                "activeCandidates": [
                    {
                        "candidateId": "rc_bad_1",
                        "nicheKey": "public_group::group_general",
                        "patchKind": "L3_POLICY",
                        "targetLayer": "L3",
                        "operatorId": "textgrad_contrastive",
                        "patchContent": "遇到争执立刻严厉警告并强制遵守群规",
                        "directionHash": "h_b1",
                        "status": "SYNTHESIZED",
                    }
                ],
                "blacklist": [],
                "metaOperators": [],
                "nowIso": "2026-12-02T14:00:00Z",
            }
        )
        if golden_path is not None:
            self.assertEqual(sm_res["nextState"], "OBSERVE")
            self.assertEqual(sm_res["shadowResults"][0]["report"]["rejectReason"], "golden_slice_friction_regression")
            self.assertEqual(sm_res["shadowResults"][0]["report"]["replayedTrajectories"], 18)

    def test_15s_multi_bubble_coalescing_before_distillation(self) -> None:
        raw_turns = [
            {"role": "user", "speakerId": "u_1", "ts": "2026-12-02T14:00:00Z", "text": "「双时间轴隔离」定义：在记忆图谱边上同时维护有效与失效时间。"},
            {"role": "user", "speakerId": "u_1", "ts": "2026-12-02T14:00:06Z", "text": "边界：仅在多轮演化事实冲突场景下启用。"},
            {"role": "user", "speakerId": "u_1", "ts": "2026-12-02T14:00:13Z", "text": "反例：纯虚构梦境对话不参与事实替代。"},
            # Pure card noise bubble should be dropped before distillation
            {"role": "user", "speakerId": "u_bot", "ts": "2026-12-02T14:00:14Z", "text": "[UNKNOWN_17消息][](%7B%22version%22%3A2%7D)\n![img#1200px]([URL]"},
            # Same speaker > 15s later stays a distinct logical turn
            {"role": "user", "speakerId": "u_1", "ts": "2026-12-02T14:00:45Z", "text": "顺便说下，明天记得开会"},
        ]
        merged = coalesce_multi_bubble_turns(raw_turns, window_sec=15.0)
        self.assertEqual(len(merged), 2)
        self.assertEqual(merged[0]["bubbleCount"], 3)
        self.assertIn("边界：", merged[0]["text"])
        self.assertIn("反例：", merged[0]["text"])

        dist = distill_cognitive_tiers({
            "roleId": "psyche",
            "audienceId": "aud_grp",
            "visibility": "group_public",
            "personId": "u_1",
            "turns": raw_turns,
            "scpPredictionError": 0.20,
            "existingUserModel": None,
            "existingCrystals": [],
            "existingSkills": [],
            "sourceHandles": [],
            "nowIso": "2026-12-02T14:05:00Z",
        })
        self.assertEqual(len(dist["crystalIntents"]), 1)
        c0 = dist["crystalIntents"][0]
        self.assertEqual(c0["name"], "双时间轴隔离")
        self.assertIn("多轮演化事实冲突", c0["boundaries"])
        self.assertEqual(len(c0["counterexamples"]), 1)

    def test_decision_onnx_downweights_third_party_bots_and_structured_cards(self) -> None:
        card_res = score_decision({
            "task": "group_reply_willingness",
            "text": "[UNKNOWN_17消息][](%7B%22version%22%3A2%7D)\n![img#1200px #1050px]([URL]",
            "interjectionWeight": 0.9,
        })
        self.assertFalse(card_res["shouldReply"])
        self.assertLess(card_res["score"], 0.15)
        self.assertIn("structured_card", card_res["reason"])

        cmd_res = score_decision({
            "task": "group_reply_willingness",
            "text": "@u_statbot /recent",
            "interjectionWeight": 0.9,
        })
        self.assertFalse(cmd_res["shouldReply"])
        self.assertLess(cmd_res["score"], 0.15)
        self.assertIn("third_party_bot_cmd", cmd_res["reason"])

        receipt_res = score_decision({
            "task": "group_reply_willingness",
            "text": "服务器【1】已开启配置切图\n-------------\n● 01 地图A\n○ 02 地图B\n如需关闭请使用 *关闭切图 1",
            "interjectionWeight": 0.9,
        })
        self.assertFalse(receipt_res["shouldReply"])
        self.assertLess(receipt_res["score"], 0.15)
        self.assertIn("third_party_bot_receipt", receipt_res["reason"])

        human_q = score_decision({
            "task": "group_reply_willingness",
            "text": "有没有人懂这个 Python 异步报错怎么修？",
            "interjectionWeight": 0.8,
        })
        self.assertTrue(human_q["shouldReply"])
        self.assertGreaterEqual(human_q["score"], 0.60)


if __name__ == "__main__":
    unittest.main()
