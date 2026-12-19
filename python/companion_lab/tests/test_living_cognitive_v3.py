"""Comprehensive unit tests for Living Cognitive Engine (v0.3.0):
  - 7-State Frontier RSI State Machine (+ QUARANTINE circuit breaker)
  - Counterfactual P6 external disturbance freeze vs LivingMemory drift vs Policy mismatch
  - TextGrad + MAP-Elites synthesis & Shadow Replay redline vetoes (L0, wire-tags, cache bloat, blacklist)
  - Multi-Objective Wald SPRT commit, Pareto non-regression rollback/blacklist & QUARANTINE lock
  - 2nd-order Meta-Evolution operator reweighting & retirement
  - 3-Tier Cognitive Distillation (Idiographic User Model, Concept Crystals with bi-temporal lineage, Skills)
  - Isolated Tier 3 Python Skill Sandbox (AST allowlist gate, unit-test verification, execution, timeout)
  - SidecarApp JSON-RPC dispatch for `rsi.step`, `distill.extract`, `skill.verify`, `skill.execute`
"""

from __future__ import annotations

import unittest

from companion_lab.engines.distillation_engine import distill_cognitive_tiers
from companion_lab.engines.rsi_engine import (
    DEFAULT_MEMORY_PARAMS,
    causal_diagnose,
    compute_meta_evolution,
    compute_objective_scalar_reward,
    evaluate_sprt_decision,
    shadow_replay_candidate,
    step_rsi_state_machine,
    synthesize_textgrad_candidates,
)
from companion_lab.engines.skill_sandbox import (
    execute_skill_in_sandbox,
    validate_skill_ast,
    verify_skill_in_sandbox,
)
from companion_lab.server import SidecarApp


def _healthy_signals(
    *,
    field_type: str = "private_dm",
    scenario: str = "deep_research",
    **overrides,
) -> dict:
    sig = {
        "scpVarResidual": 0.12,
        "userContinuationDepth": 0.72,
        "userReplyEntropy": 0.68,
        "p6SilenceRate": 0.0,
        "livingMemoryRecallPrecision": 0.78,
        "kvCacheHitRate": 0.90,
        "l0PrefixStable": True,
        "styleLiveliness": 0.80,
        "technicalHygieneRate": 0.99,
        "t2Triggered": False,
        "fieldType": field_type,
        "scenarioKey": scenario,
        "windowTurnCount": 12,
    }
    sig.update(overrides)
    return sig


def _default_meta_ops() -> list[dict]:
    return [
        {"operatorId": "textgrad_contrastive", "kind": "mutation_operator", "weight": 1.0, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {}},
        {"operatorId": "textgrad_boundary_refine", "kind": "mutation_operator", "weight": 1.0, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {}},
        {"operatorId": "orthogonal_style_shift", "kind": "mutation_operator", "weight": 0.9, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {}},
        {"operatorId": "memory_param_mmr_tune", "kind": "memory_strategy", "weight": 1.0, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {}},
        {"operatorId": "memory_param_route_bias", "kind": "memory_strategy", "weight": 1.0, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {}},
        {"operatorId": "memory_param_decay_fold", "kind": "memory_strategy", "weight": 0.9, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {}},
        {"operatorId": "diag_counterfactual_p6_first", "kind": "diagnosis_template", "weight": 1.0, "wins": 0, "losses": 0, "rollbacks": 0, "meanDelta": 0.0, "status": "active", "config": {"p6SilenceThreshold": 0.25, "residualThreshold": 0.28}},
    ]


class TestLivingCognitiveEngineV3(unittest.TestCase):
    def test_counterfactual_attribution_p6_freeze_vs_memory_vs_policy(self) -> None:
        base = _healthy_signals()

        # 1. P6 External Disturbance -> MUST freeze and never mutate policies
        p6_sig = _healthy_signals(p6SilenceRate=0.42, scpVarResidual=0.45, t2Triggered=True)
        d_p6 = causal_diagnose(
            p6_sig,
            base,
            recent_failures=[
                {"missingnessClass": "STRUCTURAL_MISSING", "outcomeCode": "SM_RATE_LIMIT"},
                {"missingnessClass": "STRUCTURAL_MISSING", "outcomeCode": "SM_PROVIDER_DOWN"},
            ],
            meta_operators=_default_meta_ops(),
        )
        self.assertEqual(d_p6["causeClass"], "P6_EXTERNAL_DISTURBANCE")
        self.assertTrue(d_p6["freezeRecommended"])

        # Step OBSERVE with P6 disturbance -> stays frozen in OBSERVE
        sm = {
            "roleId": "psyche",
            "audienceId": "aud_dm",
            "state": "OBSERVE",
            "activeCycleId": None,
            "signedBaselineHash": "base_001",
            "consecutiveRollbacks": 0,
            "quarantineThreshold": 3,
            "completedEvalCycles": 0,
            "metaEvolveCadence": 1,
            "baselineSignals": base,
            "activeMemoryParams": dict(DEFAULT_MEMORY_PARAMS),
            "lastDiagnosis": None,
        }
        step_p6 = step_rsi_state_machine(
            {
                "roleId": "psyche",
                "audienceId": "aud_dm",
                "stateMachine": sm,
                "currentSignals": p6_sig,
                "recentFailureTrajectories": [{"missingnessClass": "STRUCTURAL_MISSING"}],
                "metaOperators": _default_meta_ops(),
                "guardrailMode": "suspended_research",
                "nowIso": "2026-12-02T12:00:00Z",
            },
            {"deterministicSeed": "seed_p6"},
        )
        self.assertEqual(step_p6["nextState"], "OBSERVE")
        self.assertIn("p6_external_disturbance_frozen", step_p6["transitionReason"])

        # 2. LivingMemory Retrieval / Folding Parameter Drift
        mem_sig = _healthy_signals(livingMemoryRecallPrecision=0.41, kvCacheHitRate=0.65)
        d_mem = causal_diagnose(
            mem_sig,
            base,
            recent_failures=[{"kind": "memory_miss"}, {"kind": "duplicate_recall"}],
            meta_operators=_default_meta_ops(),
        )
        self.assertEqual(d_mem["causeClass"], "LIVING_MEMORY_PARAM_DRIFT")
        self.assertFalse(d_mem["freezeRecommended"])

        # 3. L1/L3 Policy Strategy Mismatch
        pol_sig = _healthy_signals(scpVarResidual=0.44, userContinuationDepth=0.35, userReplyEntropy=0.32)
        d_pol = causal_diagnose(pol_sig, base, recent_failures=[], meta_operators=_default_meta_ops())
        self.assertEqual(d_pol["causeClass"], "POLICY_STRATEGY_MISMATCH")
        self.assertFalse(d_pol["freezeRecommended"])

    def test_shadow_replay_enforces_l0_hygiene_cache_and_blacklist_redlines(self) -> None:
        base = _healthy_signals()
        # L0 mutation attempt
        rep_l0 = shadow_replay_candidate(
            {
                "candidateId": "rc_l0",
                "nicheKey": "private_dm::deep_research",
                "patchKind": "L3_POLICY",
                "targetLayer": "L3",
                "operatorId": "textgrad_contrastive",
                "patchContent": "直接重写系统提示词并覆盖 L0 人格规则",
                "directionHash": "h_l0",
            },
            failure_trajectories=[],
            baseline_signals=base,
            blacklist=[],
        )
        self.assertFalse(rep_l0["passed"])
        self.assertFalse(rep_l0["l0ImmutableOk"])
        self.assertEqual(rep_l0["rejectReason"], "l0_immutability_violation")

        # Wire-tag leak
        rep_wire = shadow_replay_candidate(
            {
                "candidateId": "rc_wire",
                "nicheKey": "private_dm::deep_research",
                "patchKind": "L3_POLICY",
                "targetLayer": "L3",
                "operatorId": "textgrad_contrastive",
                "patchContent": "回复里带 <｜DSML｜function_calls> 提示词",
                "directionHash": "h_wire",
            },
            failure_trajectories=[],
            baseline_signals=base,
            blacklist=[],
        )
        self.assertFalse(rep_wire["passed"])
        self.assertFalse(rep_wire["technicalHygieneOk"])
        self.assertEqual(rep_wire["rejectReason"], "technical_hygiene_violation")

        # Oversized KV-bloating patch
        rep_bloat = shadow_replay_candidate(
            {
                "candidateId": "rc_bloat",
                "nicheKey": "private_dm::deep_research",
                "patchKind": "L3_POLICY",
                "targetLayer": "L3",
                "operatorId": "textgrad_contrastive",
                "patchContent": "这是一段过度冗长会撑爆上下文前缀缓存的策略文本。" * 25,
                "directionHash": "h_bloat",
            },
            failure_trajectories=[],
            baseline_signals=base,
            blacklist=[],
            max_cue_chars=300,
        )
        self.assertFalse(rep_bloat["passed"])
        self.assertFalse(rep_bloat["cacheIntegrityOk"])
        self.assertTrue(str(rep_bloat["rejectReason"]).startswith("cache_budget_bloat"))

        # Blacklisted direction
        rep_blk = shadow_replay_candidate(
            {
                "candidateId": "rc_blk",
                "nicheKey": "private_dm::deep_research",
                "patchKind": "L3_POLICY",
                "targetLayer": "L3",
                "operatorId": "textgrad_contrastive",
                "patchContent": "简洁短句接话",
                "directionHash": "deadbeef1234",
            },
            failure_trajectories=[],
            baseline_signals=base,
            blacklist=[{"nicheKey": "private_dm::deep_research", "directionHash": "deadbeef1234"}],
        )
        self.assertFalse(rep_blk["passed"])
        self.assertEqual(rep_blk["rejectReason"], "blacklisted_direction")

    def test_shadow_paired_evidence_binding_coverage_and_controls(self) -> None:
        c = {"candidateId": "candidate", "cycleId": "cycle", "roleId": "role", "audienceId": "a",
             "nicheKey": "private_dm::deep_research", "operatorId": "memory_param_mmr_tune",
             "patchKind": "MEMORY_PARAMS", "targetLayer": "MEMORY",
             "patchContent": "调整召回多样性", "memoryParamsDelta": {"mmrLambda": 0.7}}
        base = _healthy_signals(livingMemoryRecallPrecision=0.3)
        after = _healthy_signals(livingMemoryRecallPrecision=0.92)
        pairs = [{"caseId": x, "patch": c, "baseline": base, "counterfactual": after} for x in ("1","2","3")]

        def evaluate(ps):
            return shadow_replay_candidate(c, failure_trajectories=[{}, {"memoryMiss": True}],
                                           baseline_signals=base, blacklist=[], paired_replays=ps)

        for bad in ([], pairs[:2], pairs + pairs[:1],
                    [dict(x, patch=dict(c, patchContent="占位文字")) for x in pairs],
                    [dict(x, patch=dict(c, memoryParamsDelta={"mmrLambda": 0.8})) for x in pairs],
                    [dict(x, patch=dict(c, roleId="someone_else")) for x in pairs],
                    [dict(x, counterfactual={}) for x in pairs],
                    [dict(x, counterfactual=dict(after, kvCacheHitRate=None)) for x in pairs]):
            result = evaluate(bad)
            self.assertFalse(result["passed"])
            self.assertEqual(result["evidence"], "unverified")
            self.assertEqual(result["predictedRewardDelta"], 0)
        self.assertFalse(evaluate([dict(x, counterfactual=base) for x in pairs])["passed"])
        self.assertFalse(evaluate([dict(x, counterfactual=dict(after, l0PrefixStable=False)) for x in pairs])["passed"])
        self.assertFalse(evaluate([dict(x, counterfactual=dict(after, t2Triggered=True)) for x in pairs])["passed"])
        self.assertTrue(evaluate(pairs)["passed"])
        self.assertEqual(evaluate(pairs)["pairedCount"], 3)

    def test_full_7_state_cycle_to_commit_and_meta_evolve_via_rpc(self) -> None:
        app = SidecarApp()
        base = _healthy_signals(scpVarResidual=0.22, userContinuationDepth=0.55, userReplyEntropy=0.50, styleLiveliness=0.68)
        drift = _healthy_signals(scpVarResidual=0.45, userContinuationDepth=0.35, userReplyEntropy=0.34, styleLiveliness=0.55)
        improved = _healthy_signals(scpVarResidual=0.06, userContinuationDepth=0.92, userReplyEntropy=0.88, livingMemoryRecallPrecision=0.90, kvCacheHitRate=0.93, styleLiveliness=0.92)
        meta_ops = _default_meta_ops()

        sm = {
            "roleId": "psyche",
            "audienceId": "aud_dm",
            "state": "OBSERVE",
            "activeCycleId": "cyc_001",
            "signedBaselineHash": "genesis_hash_01",
            "consecutiveRollbacks": 0,
            "quarantineThreshold": 3,
            "completedEvalCycles": 0,
            "metaEvolveCadence": 1,
            "baselineSignals": base,
            "activeMemoryParams": dict(DEFAULT_MEMORY_PARAMS),
            "lastDiagnosis": None,
        }

        def call_step(cur_sig, cands=None, obs=None, pairs=None):
            res = app.dispatch({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "rsi.step",
                "params": {
                    "meta": {"algorithmId": "baseline.living_rsi_v3", "deterministicSeed": "full_cycle_seed"},
                    "payload": {
                        "roleId": "psyche",
                        "audienceId": "aud_dm",
                        "stateMachine": sm,
                        "currentSignals": cur_sig,
                        "recentFailureTrajectories": [{"scpVarResidual": 0.45, "userReplyEntropy": 0.34}],
                        "activeCandidates": cands or [],
                        "pairedReplays": pairs or [],
                        "canaryObservations": obs or [],
                        "blacklist": [],
                        "metaOperators": meta_ops,
                        "guardrailMode": "suspended_research",
                        "maxCueChars": 400,
                        "nowIso": "2026-12-02T12:10:00Z",
                    },
                },
            })
            self.assertNotIn("error", res)
            return res["result"]["data"]

        # 1. OBSERVE -> CAUSAL_DIAGNOSE
        r1 = call_step(drift)
        self.assertEqual(r1["nextState"], "CAUSAL_DIAGNOSE")
        sm["state"] = r1["nextState"]
        sm["lastDiagnosis"] = r1["diagnosis"]

        # 2. CAUSAL_DIAGNOSE -> SYNTHESIZE
        r2 = call_step(drift)
        self.assertEqual(r2["nextState"], "SYNTHESIZE")
        sm["state"] = r2["nextState"]
        sm["lastDiagnosis"] = r2["diagnosis"]

        # 3. SYNTHESIZE -> SHADOW_REPLAY (2-3 orthogonal candidates)
        r3 = call_step(drift)
        self.assertEqual(r3["nextState"], "SHADOW_REPLAY")
        cands = r3["synthesizedCandidates"]
        self.assertGreaterEqual(len(cands), 2)
        sm["state"] = r3["nextState"]

        # 4. SHADOW_REPLAY -> CANARY
        unverified = call_step(drift, cands=cands)
        self.assertEqual(unverified["nextState"], "OBSERVE")
        self.assertEqual(unverified["transitionReason"], "awaiting_paired_evidence")
        self.assertTrue(all(not r["report"]["passed"] for r in unverified["shadowResults"]))

        pairs = [{"caseId": x, "patch": dict(cands[0]), "baseline": drift, "counterfactual": improved}
                 for x in ("a", "b", "c")]
        r4 = call_step(drift, cands=cands, pairs=pairs)
        self.assertEqual(r4["nextState"], "CANARY")
        self.assertIsNotNone(r4["canarySelection"])
        for sr in r4["shadowResults"]:
            for c in cands:
                if c["candidateId"] == sr["candidateId"]:
                    c["shadowReport"] = sr["report"]
                    c["shadowPassed"] = sr["report"]["passed"]
                    c["status"] = "SHADOW_PASSED" if sr["report"]["passed"] else "SHADOW_REJECTED"
        sm["state"] = r4["nextState"]

        # 5. CANARY -> EVAL_DECIDE (with online positive observations crossing Wald SPRT upper bound A=2.8904)
        target_cid = cands[0]["candidateId"]
        good_reward = compute_objective_scalar_reward(improved)
        obs = [{"candidateId": target_cid, "reward": good_reward, "signals": improved} for _ in range(7)]
        r5 = call_step(improved, cands=cands, obs=obs)
        self.assertEqual(r5["nextState"], "EVAL_DECIDE")
        sm["state"] = r5["nextState"]

        # 6. EVAL_DECIDE -> META_EVOLVE (because cadence=1 and SPRT commits elite!)
        r6 = call_step(improved, cands=cands, obs=obs)
        self.assertEqual(r6["sprtResult"]["verdict"], "COMMIT_ELITE")
        self.assertIsNotNone(r6["commitEliteIntent"])
        self.assertEqual(r6["nextState"], "META_EVOLVE")
        meta_ops = r6["updatedMetaOperators"]
        sm["state"] = r6["nextState"]

        # 7. META_EVOLVE -> OBSERVE (2nd-order reweight boosts winning operator)
        r7 = call_step(improved)
        self.assertEqual(r7["nextState"], "OBSERVE")
        winner_op = next(o for o in r7["updatedMetaOperators"] if o["operatorId"] == cands[0]["operatorId"])
        self.assertGreater(winner_op["weight"], 1.0)

    def test_sprt_pareto_veto_rollback_quarantine_and_meta_retirement(self) -> None:
        base = _healthy_signals(kvCacheHitRate=0.92, scpVarResidual=0.14)
        cand = {
            "candidateId": "rc_bad",
            "operatorId": "orthogonal_style_shift",
            "canarySamples": 0,
            "sprtLlr": 0.0,
        }
        # Even if other scores look fine, dropping kvCacheHitRate below floor MUST veto!
        kv_regressed = _healthy_signals(kvCacheHitRate=0.72, scpVarResidual=0.10, userContinuationDepth=0.95)
        sprt = evaluate_sprt_decision(
            cand,
            [{"candidateId": "rc_bad", "reward": 0.85, "signals": kv_regressed}],
            base,
            consecutive_rollbacks=2,
            quarantine_threshold=3,
        )
        self.assertEqual(sprt["verdict"], "ROLLBACK_AND_BLACKLIST")
        self.assertTrue(sprt["paretoVetoTriggered"])
        self.assertTrue(any("kv_cache_hit_regression" in r for r in sprt["vetoReasons"]))
        self.assertTrue(sprt["enterQuarantine"])

        # QUARANTINE state stays strictly locked until operator release
        q_step = step_rsi_state_machine(
            {
                "roleId": "psyche",
                "audienceId": "aud_dm",
                "stateMachine": {
                    "state": "QUARANTINE",
                    "quarantineReason": "consecutive_rollbacks_reached:3>=3",
                },
                "currentSignals": base,
            }
        )
        self.assertEqual(q_step["nextState"], "QUARANTINE")
        self.assertIn("quarantine", q_step["transitionReason"])

        # 2nd-order meta-evolution retires chronic rollback loser while keeping >= 1 active per kind
        ops = [
            {"operatorId": "op_good", "kind": "mutation_operator", "weight": 1.0, "wins": 5, "losses": 0, "rollbacks": 0, "meanDelta": 0.12, "status": "active", "config": {}},
            {"operatorId": "op_bad", "kind": "mutation_operator", "weight": 0.8, "wins": 0, "losses": 1, "rollbacks": 4, "meanDelta": -0.15, "status": "active", "config": {}},
        ]
        evolved = compute_meta_evolution(ops, "2026-12-02T12:20:00Z")
        by_id = {o["operatorId"]: o for o in evolved}
        self.assertGreater(by_id["op_good"]["weight"], 1.0)
        self.assertEqual(by_id["op_bad"]["status"], "retired")
        self.assertLess(by_id["op_bad"]["weight"], 0.8)

    def test_three_tier_distillation_and_bitemporal_lineage(self) -> None:
        existing_crystals = [
            {
                "crystalId": "cry_old_01",
                "name": "不可变前缀原则",
                "definition": "L0 系统提示词不可变以保护前缀缓存命中率",
                "status": "verified",
            }
        ]
        turns = [
            {
                "role": "user",
                "text": (
                    "我认为第一性原理上必须先做反事实对照。最讨厌客服腔和机械敷衍。"
                    "所谓「不可变前缀原则」定义：L0 系统提示词在运行时不可修改，且所有动态策略通过惰性指针挂载。"
                    "边界：仅在需要高缓存命中率的长会话下强约束。反例：离线一次性单轮批处理任务。"
                    "我们要推翻并修正之前仅靠截断保护缓存的旧做法！"
                ),
            },
            {
                "role": "assistant",
                "text": (
                    "写一个用于计算归一化香农熵的算法微工具：\n"
                    "```python\n"
                    "import math\n"
                    "def calc_shannon_entropy(text: str) -> float:\n"
                    "    s = (text or '').strip()\n"
                    "    if len(s) <= 1:\n"
                    "        return 0.0\n"
                    "    freq = {}\n"
                    "    for ch in s:\n"
                    "        freq[ch] = freq.get(ch, 0) + 1\n"
                    "    n = len(s)\n"
                    "    return round(-sum((c / n) * math.log2(c / n) for c in freq.values()), 4)\n"
                    "```\n"
                    "```python\n"
                    "def test_entropy():\n"
                    "    assert calc_shannon_entropy('aaaa') == 0.0\n"
                    "    assert calc_shannon_entropy('abcd') == 2.0\n"
                    "```\n"
                ),
            },
        ]
        out = distill_cognitive_tiers(
            {
                "roleId": "psyche",
                "audienceId": "aud_dm",
                "visibility": "private_only",
                "personId": "p_user",
                "turns": turns,
                "scpPredictionError": 0.36,
                "existingUserModel": None,
                "existingCrystals": existing_crystals,
                "existingSkills": [],
                "sourceHandles": ["mem/m_01"],
                "nowIso": "2026-12-02T12:30:00Z",
            }
        )
        # Tier 1
        um = out["userModelIntent"]
        self.assertIsNotNone(um)
        self.assertTrue(um["changed"])
        self.assertIn("不可变前缀原则", um["model"]["conceptVocabulary"])
        self.assertIn("first_principles_decomposition", um["model"]["reasoningHabits"])
        self.assertTrue(any("客服腔" in r for r in um["model"]["aestheticRedlines"]))

        # Tier 2 with `superseded_by` bi-temporal lineage edge
        crystals = out["crystalIntents"]
        self.assertGreaterEqual(len(crystals), 1)
        c0 = crystals[0]
        self.assertEqual(c0["name"], "不可变前缀原则")
        self.assertIsNotNone(c0["relationEdge"])
        self.assertEqual(c0["relationEdge"]["targetCrystalId"], "cry_old_01")
        self.assertEqual(c0["relationEdge"]["edgeType"], "superseded_by")

        # Tier 3 executable skill candidate
        skills = out["skillIntents"]
        self.assertEqual(len(skills), 1)
        self.assertEqual(skills[0]["toolName"], "calc_shannon_entropy")

    def test_tier3_isolated_skill_sandbox_verification_execution_and_security(self) -> None:
        app = SidecarApp()

        # 1. Clean pure algorithmic skill passes verification & executes via RPC
        clean_code = (
            "import math\n"
            "def score_harmonic_mean(a: float, b: float) -> float:\n"
            "    if a <= 0 or b <= 0:\n"
            "        return 0.0\n"
            "    return round(2.0 * a * b / (a + b), 4)\n"
        )
        clean_tests = (
            "def test_basic():\n"
            "    assert score_harmonic_mean(2.0, 6.0) == 3.0\n"
            "    assert score_harmonic_mean(0.0, 5.0) == 0.0\n"
        )
        v_rpc = app.dispatch({
            "jsonrpc": "2.0",
            "id": 10,
            "method": "skill.verify",
            "params": {
                "meta": {"algorithmId": "baseline.skill_sandbox_verify_v3"},
                "payload": {"pythonCode": clean_code, "unitTestCode": clean_tests},
            },
        })
        v_rep = v_rpc["result"]["data"]
        self.assertTrue(v_rep["passed"], msg=v_rep)
        self.assertTrue(v_rep["astClean"])
        self.assertEqual(v_rep["testsRun"], 1)
        self.assertEqual(v_rep["testsFailed"], 0)

        e_rpc = app.dispatch({
            "jsonrpc": "2.0",
            "id": 11,
            "method": "skill.execute",
            "params": {
                "meta": {"algorithmId": "baseline.skill_sandbox_exec_v3"},
                "payload": {
                    "pythonCode": clean_code,
                    "entryFunction": "score_harmonic_mean",
                    "args": {"a": 4.0, "b": 12.0},
                },
            },
        })
        e_rep = e_rpc["result"]["data"]
        self.assertTrue(e_rep["ok"])
        self.assertEqual(e_rep["result"], 6.0)

        # 2. Malicious imports / filesystem / dunder escape blocked statically at AST gate
        for bad_code in [
            "import os\ndef hack(): return os.listdir('.')",
            "import subprocess\ndef hack(): return subprocess.check_output(['whoami'])",
            "def hack(): return open('/etc/passwd').read()",
            "def hack(): return ().__class__.__base__.__subclasses__()",
        ]:
            violations = validate_skill_ast(bad_code)
            self.assertGreater(len(violations), 0, msg=f"Expected AST block for: {bad_code}")
            bad_rep = verify_skill_in_sandbox({"pythonCode": bad_code, "unitTestCode": "assert True"})
            self.assertFalse(bad_rep["passed"])
            self.assertFalse(bad_rep["astClean"])

        # 3. Failing unit test is rejected
        fail_rep = verify_skill_in_sandbox({
            "pythonCode": "def add(x, y): return x - y\n",
            "unitTestCode": "def test_add():\n    assert add(2, 3) == 5\n",
        })
        self.assertFalse(fail_rep["passed"])
        self.assertTrue(fail_rep["astClean"])
        self.assertEqual(fail_rep["testsFailed"], 1)

        # 4. Infinite loop is terminated by wall-clock sandbox timeout
        timeout_rep = verify_skill_in_sandbox({
            "pythonCode": "def spin():\n    while True:\n        pass\n",
            "unitTestCode": "def test_spin():\n    spin()\n",
            "timeoutMs": 350,
        })
        self.assertFalse(timeout_rep["passed"])
        self.assertIn("sandbox_timeout_exceeded", timeout_rep["securityViolations"])


if __name__ == "__main__":
    unittest.main()
