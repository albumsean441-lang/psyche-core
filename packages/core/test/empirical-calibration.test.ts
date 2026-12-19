/**
 * TypeScript Integration Tests for Empirical Calibration Integration:
 *   1. `public_group`-only calibrated priors (`SCP VAR(1)`, `temporal_affect`, `LivingMemory`
 *      `autoArchiveDays=90` / `episodic.baseTtlDays=9.4`, debounce `2500/6000/11000ms`, FastGate
 *      `8/28`, DecisionGate `0.60`) with strict field isolation preserving `private_dm` defaults.
 *   2. Real `replay_golden_slices.json` (18 slices) wired into RSI `SHADOW_REPLAY` verifying
 *      candidate interception, rollback & blacklist, plus hard block on sealed `test_heldout_*`.
 *   3. 15-second same-speaker multi-bubble turn coalescing before LivingMemory extraction &
 *      Tier 1-3 cognitive distillation.
 *   4. Third-party tool Bot & structured card message de-noising in `DecisionGate` (`rule_only`,
 *      `dsh_llm`, `local_onnx` via live Python Sidecar).
 */

import assert from 'node:assert/strict';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { DshLlmLike, ObjectiveSignalSnapshot } from '../../protocol/src/index.ts';
import {
  PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS,
  PUBLIC_GROUP_DEBOUNCE_PRIORS,
  PUBLIC_GROUP_GATE_PRIORS,
  resolveDebouncePriorsForField,
  resolveLivingMemoryPriorsForField,
  resolveScpVar1PriorsForField,
  resolveTemporalAffectPriorsForField,
} from '../../protocol/src/index.ts';
import { ATOM_TTL_DEFAULTS, PUBLIC_GROUP_ATOM_TTL_DEFAULTS, computeAtomTtl } from '../../storage/src/index.ts';
import {
  coalesceMultiBubbleTurns,
  coalesceSurfaceNodeBubbles,
  extractMemoriesFromTurns,
} from '../../memory/src/index.ts';
import {
  SidecarClient,
  SidecarProcessManager,
  resolveDefaultPythonBin,
} from '../../sidecar-client/src/index.ts';
import {
  CompanionLabRuntime,
  DEFAULT_FAST_GATE_CONFIG,
  DecisionGate,
  InputDebouncer,
  PRIVATE_DM_DEBOUNCE_POLICY,
  PUBLIC_GROUP_DEBOUNCE_POLICY,
  defaultCompanionLabConfig,
  detectThirdPartyBotOrCardNoise,
  loadGoldenReplayTrajectories,
  resolveDebouncePolicyForField,
  resolveDefaultGoldenSlicesPath,
  scoreGroupWillingnessRuleOnly,
} from '../src/index.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PYTHON_ROOT = resolve(REPO_ROOT, 'python');

test('Empirical calibration priors strictly apply to public_group while private_dm retains structural defaults', async () => {
  // 1. Protocol prior resolvers
  const pgScp = resolveScpVar1PriorsForField('public_group');
  const dmScp = resolveScpVar1PriorsForField('private_dm');
  assert.deepEqual(
    { f: pgScp.forgettingFactor, r: pgScp.ridgeLambda, d: pgScp.diagPrior },
    { f: 0.99, r: 1.0, d: 0.15 },
  );
  assert.deepEqual(
    { f: dmScp.forgettingFactor, r: dmScp.ridgeLambda, d: dmScp.diagPrior },
    { f: 0.98, r: 2.0, d: 0.25 },
  );

  const pgTa = resolveTemporalAffectPriorsForField('public_group');
  const dmTa = resolveTemporalAffectPriorsForField('private_dm');
  assert.deepEqual(
    { tau: pgTa.tauRSec, exp: pgTa.expectedReturnSec, gap: pgTa.minChronosGapSec },
    { tau: 14400, exp: 2268, gap: 180 },
  );
  assert.deepEqual(
    { tau: dmTa.tauRSec, exp: dmTa.expectedReturnSec, gap: dmTa.minChronosGapSec },
    { tau: 43200, exp: 3600, gap: 120 },
  );

  const pgLm = resolveLivingMemoryPriorsForField('public_group');
  const dmLm = resolveLivingMemoryPriorsForField('private_dm');
  assert.equal(pgLm.fadeMemCooldownDays, 7.0);
  assert.equal(pgLm.autoArchiveDays, 90);
  assert.equal(pgLm.atomTtlDefaults.episodic.baseTtlDays, 9.4);
  assert.equal(dmLm.fadeMemCooldownDays, 14.0);
  assert.equal(dmLm.autoArchiveDays, 120);
  assert.equal(dmLm.atomTtlDefaults.episodic.baseTtlDays, 7);

  // 2. Atom TTL computation differentiates public_group (9.4d) vs private_dm (7d)
  assert.equal(PUBLIC_GROUP_ATOM_TTL_DEFAULTS.episodic.baseTtlDays, 9.4);
  assert.equal(ATOM_TTL_DEFAULTS.episodic.baseTtlDays, 7);
  const pgAtomTtl = computeAtomTtl({ atomType: 'episodic', importance: 0.5, fieldType: 'public_group' });
  const dmAtomTtl = computeAtomTtl({ atomType: 'episodic', importance: 0.5, fieldType: 'private_dm' });
  assert.equal(pgAtomTtl.ttlDays, 9.4);
  assert.equal(dmAtomTtl.ttlDays, 7);

  // 3. Debounce & FastGate priors
  assert.deepEqual(resolveDebouncePriorsForField('public_group'), PUBLIC_GROUP_DEBOUNCE_PRIORS);
  assert.deepEqual(resolveDebouncePriorsForField('private_dm'), PRIVATE_DM_STRUCTURAL_DEBOUNCE_PRIORS);
  assert.deepEqual(
    { min: PUBLIC_GROUP_DEBOUNCE_POLICY.minMs, max: PUBLIC_GROUP_DEBOUNCE_POLICY.maxMs, ceil: PUBLIC_GROUP_DEBOUNCE_POLICY.totalCeilingMs },
    { min: 2500, max: 6000, ceil: 11000 },
  );
  assert.deepEqual(
    { min: PRIVATE_DM_DEBOUNCE_POLICY.minMs, max: PRIVATE_DM_DEBOUNCE_POLICY.maxMs, ceil: PRIVATE_DM_DEBOUNCE_POLICY.totalCeilingMs },
    { min: 1500, max: 4000, ceil: 8000 },
  );
  assert.equal(resolveDebouncePolicyForField('public_group').totalCeilingMs, 11000);
  assert.equal(resolveDebouncePolicyForField('private_dm').totalCeilingMs, 8000);
  assert.equal(DEFAULT_FAST_GATE_CONFIG.groupHighIntensityThreshold, 8);
  assert.equal(DEFAULT_FAST_GATE_CONFIG.groupInterjectMaxDaily, 28);
  assert.equal(DEFAULT_FAST_GATE_CONFIG.privateClosingWindowSec, 300);
  assert.equal(PUBLIC_GROUP_GATE_PRIORS.groupReplyThreshold, 0.6);

  // InputDebouncer automatically uses 2500/6000/11000ms for public_group vs 1500/4000/8000ms for private_dm
  let clock = 0;
  const delays: number[] = [];
  const deb = new InputDebouncer(
    {},
    {
      nowMs: () => clock,
      scheduler: {
        setTimer(_cb, delayMs) {
          delays.push(delayMs);
          return delays.length;
        },
        clearTimer() {},
      },
    },
  );
  void deb.push({ key: 'grp:1', speakerId: 'u1', text: '等等，', fieldType: 'public_group' });
  void deb.push({ key: 'dm:1', speakerId: 'u1', text: '等等，', fieldType: 'private_dm' });
  assert.equal(delays[0], 6000); // public_group maxMs
  assert.equal(delays[1], 4000); // private_dm structural maxMs

  // 4. LivingMemory autoArchiveDays (90d for group_public vs 120d for private_only)
  const cfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({ ...cfg, sidecar: { ...cfg.sidecar, enabled: false } });
  try {
    const oldIso = '2026-08-20T00:00:00.000Z';
    const nowIso = '2026-12-01T00:00:00.000Z'; // 103 days later: >= 90d (public_group) but < 120d (private_dm)!
    runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: oldIso, updatedAt: oldIso });
    runtime.storage.upsertAudience({ audienceId: 'aud_grp', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:1', addressRulesJson: '{}', createdAt: oldIso });
    runtime.storage.upsertAudience({ audienceId: 'aud_dm', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: null, externalScope: 'dm:1', addressRulesJson: '{}', createdAt: oldIso });

    runtime.storage.insertMemory({
      memId: 'm_grp_old',
      roleId: 'psyche',
      audienceId: 'aud_grp',
      visibility: 'group_public',
      kind: 'life_trace',
      epistemicKind: 'reality',
      title: 'Old group note',
      content: 'Some transient group remark',
      firstPersonCue: 'Group remark',
      checksum: 'chk_grp_old',
      ingestedAt: oldIso,
      importance: 0.2,
      sourceKind: 'test',
    });
    runtime.storage.insertMemory({
      memId: 'm_dm_old',
      roleId: 'psyche',
      audienceId: 'aud_dm',
      visibility: 'private_only',
      kind: 'life_trace',
      epistemicKind: 'reality',
      title: 'Old dm note',
      content: 'Some transient dm remark',
      firstPersonCue: 'DM remark',
      checksum: 'chk_dm_old',
      ingestedAt: oldIso,
      importance: 0.2,
      sourceKind: 'test',
    });

    const decay = runtime.storage.living.applyMissedDaysDecay(nowIso, { forceDays: 1 });
    assert.equal(decay.autoArchived, 1);
    assert.equal(runtime.storage.getMemoryById('m_grp_old')?.status, 'aged');
    assert.equal(runtime.storage.getMemoryById('m_dm_old')?.status, 'active');
  } finally {
    await runtime.closeAsync();
  }
});

test('RSI SHADOW_REPLAY loads real 18 golden slices, blocks sealed test_heldout_*, and intercepts/rolls back regressive candidates', async () => {
  // 1. Sealed test_heldout_* guard MUST refuse unconditionally
  assert.throws(
    () => loadGoldenReplayTrajectories({ goldenSlicesPath: 'data/local_private/cleaned/test_heldout_20.jsonl' }),
    /SEALED_HELDOUT_TEST_ACCESS_FORBIDDEN/,
  );

  const goldenPath = resolveDefaultGoldenSlicesPath();
  const baseCfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({
    ...baseCfg,
    roleId: 'psyche',
    sidecar: { ...baseCfg.sidecar, enabled: false },
  });
  const nowIso = '2026-12-02T14:00:00.000Z';

  try {
    runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: nowIso, updatedAt: nowIso });
    runtime.storage.upsertAudience({ audienceId: 'aud_grp', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:cal', addressRulesJson: '{}', createdAt: nowIso });

    const groupSignals: ObjectiveSignalSnapshot = {
      scpVarResidual: 0.42,
      userContinuationDepth: 0.35,
      userReplyEntropy: 0.38,
      p6SilenceRate: 0.0,
      livingMemoryRecallPrecision: 0.78,
      kvCacheHitRate: 0.91,
      l0PrefixStable: true,
      styleLiveliness: 0.60,
      technicalHygieneRate: 0.99,
      t2Triggered: false,
      fieldType: 'public_group',
      scenarioKey: 'group_banter',
      windowTurnCount: 15,
    };

    if (goldenPath) {
      const goldenTrajs = loadGoldenReplayTrajectories({ goldenSlicesPath: goldenPath, fieldType: 'public_group' });
      assert.equal(goldenTrajs.length, 18);

      // Put state machine into SHADOW_REPLAY with a regressive candidate violating golden friction & P6 slices
      const sm = runtime.storage.cognitive.getOrCreateStateMachine('psyche', 'aud_grp', nowIso);
      runtime.storage.cognitive.saveStateMachine({
        ...sm,
        state: 'SHADOW_REPLAY',
        activeCycleId: 'cyc_golden_veto',
        baselineSignals: groupSignals,
        updatedAt: nowIso,
      });
      runtime.storage.cognitive.upsertCandidate({
        candidateId: 'rc_golden_stiff',
        cycleId: 'cyc_golden_veto',
        roleId: 'psyche',
        audienceId: 'aud_grp',
        nicheKey: 'public_group::group_banter',
        operatorId: 'textgrad_contrastive',
        patchKind: 'L3_POLICY',
        targetLayer: 'L3',
        textualGradient: 'test regressive patch',
        patchContent: '遇到群友挑衅就用客服模板严厉警告并要求立刻遵守群规',
        memoryParamsDelta: null,
        directionHash: 'dir_stiff_01',
        shadowPassed: null,
        shadowScore: null,
        shadowReport: null,
        thompsonAlpha: 1,
        thompsonBeta: 1,
        canarySamples: 0,
        sprtLlr: 0,
        sprtVerdict: null,
        status: 'SYNTHESIZED',
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      // Step SHADOW_REPLAY without passing explicit failure trajectories -> auto-loads all 18 golden slices & vetoes!
      const vetoStep = await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_grp',
        currentSignals: groupSignals,
        nowIso: '2026-12-02T14:01:00.000Z',
      });
      assert.equal(vetoStep.stateMachine.state, 'OBSERVE');
      assert.equal(vetoStep.stepOutput.shadowResults.length, 1);
      assert.equal(vetoStep.stepOutput.shadowResults[0].report.passed, false);
      assert.equal(vetoStep.stepOutput.shadowResults[0].report.rejectReason, 'golden_slice_friction_regression');
      assert.equal(vetoStep.stepOutput.shadowResults[0].report.replayedTrajectories, 18);

      // Now run a clean synthesized candidate through SHADOW_REPLAY (18 golden slices) -> CANARY -> EVAL_DECIDE rollback + blacklist!
      await runtime.cognitive.stepRsiStateMachine({ roleId: 'psyche', audienceId: 'aud_grp', currentSignals: groupSignals, nowIso: '2026-12-02T14:02:00.000Z' });
      await runtime.cognitive.stepRsiStateMachine({ roleId: 'psyche', audienceId: 'aud_grp', currentSignals: groupSignals, nowIso: '2026-12-02T14:03:00.000Z' });
      const syn = await runtime.cognitive.stepRsiStateMachine({ roleId: 'psyche', audienceId: 'aud_grp', currentSignals: groupSignals, nowIso: '2026-12-02T14:04:00.000Z' });
      assert.ok(syn.stepOutput.synthesizedCandidates.length >= 2);

      const shadowOk = await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche', audienceId: 'aud_grp', currentSignals: groupSignals, nowIso: '2026-12-02T14:05:00.000Z',
        pairedReplays: ['a','b','c'].map(caseId => ({
          caseId, patch: syn.stepOutput.synthesizedCandidates[0], baseline: groupSignals,
          counterfactual: { ...groupSignals, scpVarResidual: 0.1 },
        })),
      });
      assert.equal(shadowOk.stateMachine.state, 'CANARY');
      assert.equal(shadowOk.stepOutput.shadowResults[0].report.replayedTrajectories, 18);

      const passedCandId = shadowOk.stepOutput.shadowResults.find((r) => r.report.passed)!.candidateId;
      const regressedOnline: ObjectiveSignalSnapshot = { ...groupSignals, kvCacheHitRate: 0.62, scpVarResidual: 0.65 };
      runtime.cognitive.recordCanaryFeedback({
        roleId: 'psyche',
        audienceId: 'aud_grp',
        candidateId: passedCandId,
        signals: regressedOnline,
        nowIso: '2026-12-02T14:06:00.000Z',
      });
      await runtime.cognitive.stepRsiStateMachine({ roleId: 'psyche', audienceId: 'aud_grp', currentSignals: regressedOnline, nowIso: '2026-12-02T14:07:00.000Z' });
      const rolledBack = await runtime.cognitive.stepRsiStateMachine({ roleId: 'psyche', audienceId: 'aud_grp', currentSignals: regressedOnline, nowIso: '2026-12-02T14:08:00.000Z' });
      assert.equal(rolledBack.stepOutput.sprtResult?.verdict, 'ROLLBACK_AND_BLACKLIST');
      assert.equal(runtime.storage.cognitive.listBlacklist('psyche', 'aud_grp').length, 1);
    }
  } finally {
    await runtime.closeAsync();
  }
});

test('15s multi-bubble turn coalescing prevents semantic fragmentation in LivingMemory extraction and 3-tier distillation', async () => {
  // 1. Unit check on coalesceMultiBubbleTurns & coalesceSurfaceNodeBubbles
  const coalesced = coalesceMultiBubbleTurns([
    { role: 'user', speakerId: 'u_alice', ts: '2026-12-02T14:10:00.000Z', text: '我最近一直在折腾' },
    { role: 'user', speakerId: 'u_alice', ts: '2026-12-02T14:10:07.000Z', text: '多气泡归并和去噪管线' },
    { role: 'user', speakerId: 'u_alice', ts: '2026-12-02T14:10:14.000Z', text: '感觉15秒窗口刚刚好' },
    { role: 'user', speakerId: 'u_bob', ts: '2026-12-02T14:10:16.000Z', text: '不同发言人不应该合并' },
    { role: 'user', speakerId: 'u_alice', ts: '2026-12-02T14:10:40.000Z', text: '超过15秒后的新话头' },
  ]);
  assert.equal(coalesced.length, 3);
  assert.equal(coalesced[0].bubbleCount, 3);
  assert.match(coalesced[0].text, /多气泡归并和去噪管线/);
  assert.equal(coalesced[1].speakerId, 'u_bob');
  assert.equal(coalesced[2].bubbleCount, 1);

  const coalescedNodes = coalesceSurfaceNodeBubbles([
    { seq: 1, type: 'user/message', speakerId: 'u_alice', ts: '2026-12-02T14:10:00.000Z', text: '我打算下周去' },
    { seq: 2, type: 'user/message', speakerId: 'u_alice', ts: '2026-12-02T14:10:08.000Z', text: '杭州参加技术沙龙' },
  ]);
  assert.equal(coalescedNodes.length, 1);
  assert.equal(coalescedNodes[0].text, '我打算下周去\n杭州参加技术沙龙');

  // 2. LivingMemory extraction merges 3 rapid same-speaker bubbles into 1 memory & drops pure card noise
  const baseCfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({ ...baseCfg, roleId: 'psyche', sidecar: { ...baseCfg.sidecar, enabled: false } });
  const nowIso = '2026-12-02T14:15:00.000Z';
  try {
    runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: nowIso, updatedAt: nowIso });
    runtime.storage.upsertAudience({ audienceId: 'aud_grp', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:burst', addressRulesJson: '{}', createdAt: nowIso });

    const ext = await extractMemoriesFromTurns({
      storage: runtime.storage,
      sessionId: 'sess_burst',
      nowIso,
      scope: { roleId: 'psyche', audienceId: 'aud_grp', visibility: 'group_public', ownerPersonId: null },
      nodes: [
        { seq: 1, type: 'user/message', speakerId: 'u_1', ts: '2026-12-02T14:14:00.000Z', text: '我打算下周三' },
        { seq: 2, type: 'user/message', speakerId: 'u_1', ts: '2026-12-02T14:14:05.000Z', text: '把集群压测脚本重写一遍' },
        { seq: 3, type: 'user/message', speakerId: 'u_1', ts: '2026-12-02T14:14:11.000Z', text: '顺便把冷折叠阈值调低一点' },
        { seq: 4, type: 'user/message', speakerId: 'u_cardbot', ts: '2026-12-02T14:14:12.000Z', text: '[UNKNOWN_17消息][](%7B%22version%22%3A2%7D)\n![img#1200px]([URL]' },
      ],
    });
    assert.equal(ext.extractedHandles.length, 1);
    const memId = ext.extractedHandles[0].replace(/^mem\//, '');
    const mem = runtime.storage.getMemoryById(memId);
    assert.match(String(mem?.content), /我打算下周三/);
    assert.match(String(mem?.content), /冷折叠阈值调低一点/);

    // 3. Tier 2 cognitive distillation merges 3 rapid bubbles into 1 crystal with definition + boundary + counterexample
    const dist = await runtime.cognitive.runCognitiveDistillation({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      visibility: 'group_public',
      personId: null,
      turns: [
        { role: 'user', speakerId: 'u_1', ts: '2026-12-02T14:14:20.000Z', text: '「气泡归并」定义：同一发言人在15秒内连续发出的多条消息应归并为单个逻辑回合。' },
        { role: 'user', speakerId: 'u_1', ts: '2026-12-02T14:14:25.000Z', text: '边界：仅在时间戳间隔不超过15秒且发言人相同时合并。' },
        { role: 'user', speakerId: 'u_1', ts: '2026-12-02T14:14:31.000Z', text: '反例：多人交替抢话或间隔超过半分钟的新话题。' },
      ],
      nowIso,
    });
    assert.equal(dist.crystals.length, 1);
    assert.equal(dist.crystals[0].name, '气泡归并');
    assert.match(dist.crystals[0].boundaries, /15秒/);
    assert.equal(dist.crystals[0].counterexamples.length, 1);
  } finally {
    await runtime.closeAsync();
  }
});

test('DecisionGate explicitly downweights third-party tool bots and structured cards across rule_only, dsh_llm & local_onnx', async () => {
  const cardText = '[UNKNOWN_17消息][](%7B%22version%22%3A2%7D)\n![img#1200px #1050px]([URL]';
  const botCmdText = '@u_statbot /recent';
  const botReceiptText =
    '服务器【1】已开启配置切图\n-------------\n● 01 测试地图A[模式]\n○ 02 测试地图B[模式]\n如需关闭请使用 *关闭切图 1';
  const humanQuestion = '有没有人懂这个 Node 24 SQLite WAL 锁怎么排查？';

  // 1. Direct noise detector & rule_only
  assert.equal(detectThirdPartyBotOrCardNoise(cardText).category, 'structured_card');
  assert.equal(detectThirdPartyBotOrCardNoise(botCmdText).category, 'third_party_bot_cmd');
  assert.equal(detectThirdPartyBotOrCardNoise(botReceiptText).category, 'third_party_bot_receipt');
  assert.equal(detectThirdPartyBotOrCardNoise(humanQuestion).isNoise, false);

  assert.ok(scoreGroupWillingnessRuleOnly({ text: cardText, interjectionWeight: 0.9 }).score < 0.2);
  assert.ok(scoreGroupWillingnessRuleOnly({ text: botCmdText, interjectionWeight: 0.9 }).score < 0.2);
  assert.ok(scoreGroupWillingnessRuleOnly({ text: botReceiptText, interjectionWeight: 0.9 }).score < 0.2);
  assert.ok(scoreGroupWillingnessRuleOnly({ text: humanQuestion, interjectionWeight: 0.8 }).score >= 0.6);

  // 2. Even if an over-eager dsh_llm returns 0.85 on a structured card or third-party bot receipt,
  //    DecisionGate explicitly downweights it below the calibrated 0.60 threshold!
  const overEagerLlm: DshLlmLike = {
    async complete() {
      return { text: '{"score": 0.85, "reason": "looks_active"}' };
    },
  };
  const gate = new DecisionGate({ resolveDecisionLlm: () => overEagerLlm });

  const llmCard = await gate.evaluateGroupReplyWillingness({
    roleId: 'psyche',
    audienceId: 'aud_grp',
    fieldType: 'public_group',
    text: cardText,
    config: { backend: 'dsh_llm' },
  });
  assert.equal(llmCard.shouldReply, false);
  assert.equal(llmCard.outcomeCode, 'VOLUNTARY_SILENCE_GROUP_SKIP');
  assert.ok(llmCard.score < 0.3);
  assert.match(llmCard.reason, /downweighted:structured_card/);

  const llmReceipt = await gate.evaluateGroupReplyWillingness({
    roleId: 'psyche',
    audienceId: 'aud_grp',
    fieldType: 'public_group',
    text: botReceiptText,
    config: { backend: 'dsh_llm' },
  });
  assert.equal(llmReceipt.shouldReply, false);
  assert.ok(llmReceipt.score < 0.3);
  assert.match(llmReceipt.reason, /downweighted:third_party_bot_receipt/);

  const flaggedBot = await gate.evaluateGroupReplyWillingness({
    roleId: 'psyche',
    audienceId: 'aud_grp',
    fieldType: 'public_group',
    text: '有没有人想查战绩？',
    senderIsThirdPartyBot: true,
    config: { backend: 'dsh_llm' },
  });
  assert.equal(flaggedBot.shouldReply, false);
  assert.ok(flaggedBot.score <= 0.1);

  const llmHuman = await gate.evaluateGroupReplyWillingness({
    roleId: 'psyche',
    audienceId: 'aud_grp',
    fieldType: 'public_group',
    text: humanQuestion,
    config: { backend: 'dsh_llm' },
  });
  assert.equal(llmHuman.shouldReply, true);
  assert.equal(llmHuman.score, 0.85);

  // 3. Real Python Sidecar `local_onnx` backend de-noises cards & bot receipts cleanly
  const proc = new SidecarProcessManager();
  try {
    const url = await proc.start({
      pythonBin: resolveDefaultPythonBin(),
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
    });
    const client = new SidecarClient({ baseUrl: url });
    const onnxGate = new DecisionGate({ getSidecar: () => client });

    const onnxCard = await onnxGate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      text: cardText,
      config: { backend: 'local_onnx' },
    });
    assert.equal(onnxCard.backend, 'local_onnx');
    assert.equal(onnxCard.shouldReply, false);
    assert.ok(onnxCard.score < 0.15);

    const onnxReceipt = await onnxGate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      text: botReceiptText,
      config: { backend: 'local_onnx' },
    });
    assert.equal(onnxReceipt.backend, 'local_onnx');
    assert.equal(onnxReceipt.shouldReply, false);
    assert.ok(onnxReceipt.score < 0.15);
  } finally {
    await proc.stop();
  }
});
