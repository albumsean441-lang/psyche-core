/**
 * Comprehensive TypeScript Integration Tests for Living Cognitive Engine (v0.3.0):
 *   1. SQLite Schema v6 creation + live v5 -> v6 migration preserving legacy recall rows
 *   2. 7-State Frontier RSI State Machine persistence, transitions ledger, MAP-Elites commit,
 *      live LivingMemory param tuning sync, FadeMem policy decay, atomic rollback, blacklist,
 *      QUARANTINE lock & explicit release
 *   3. Immutable L0 Prefix & KV Cache preservation: lazy `recall_read` pointers in L3 cue,
 *      page-0-only active reinforcement, 3D ACL blocking private mind/crystal/skill leaks into groups
 *   4. 3-Tier Cognitive Distillation & Anti-Concept-Pollution (`hypothesis -> verified`, bi-temporal
 *      `refines`/`superseded_by` closing superseded crystals, real isolated Python subprocess sandbox
 *      verification & `run_distilled_skill` static DSH tool refusing unverified/malicious skills)
 *   5. Read-only `CompanionApiServer` v0.3.0 endpoints (`/rsi/state`, `/rsi/map-elites`,
 *      `/cognitive/user-models`, `/cognitive/crystals`, `/cognitive/skills`, `overview.cognitiveSummary`)
 *   6. Live TS <-> Python Sidecar HTTP RPC Write-Intent verification (`rsi.step`, `distill.extract`,
 *      `skill.verify`, `skill.execute`)
 */

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { ObjectiveSignalSnapshot, ShadowReplayPair } from '../../protocol/src/index.ts';
import { CompanionStorage, SCHEMA_VERSION } from '../../storage/src/index.ts';
import { executeRecallRead } from '../../memory/src/index.ts';
import { CompanionApiServer } from '../../api-server/src/index.ts';
import {
  SidecarClient,
  SidecarProcessManager,
  resolveDefaultPythonBin,
} from '../../sidecar-client/src/index.ts';
import {
  CompanionLabRuntime,
  computeObjectiveScalarReward,
  computeReplyShannonEntropy,
  defaultCompanionLabConfig,
  mountCompanionLab,
} from '../src/index.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PYTHON_ROOT = resolve(REPO_ROOT, 'python');

function makeSignals(overrides: Partial<ObjectiveSignalSnapshot> = {}): ObjectiveSignalSnapshot {
  return {
    scpVarResidual: 0.14,
    userContinuationDepth: 0.72,
    userReplyEntropy: 0.68,
    p6SilenceRate: 0.0,
    livingMemoryRecallPrecision: 0.78,
    kvCacheHitRate: 0.91,
    l0PrefixStable: true,
    styleLiveliness: 0.80,
    technicalHygieneRate: 0.99,
    t2Triggered: false,
    fieldType: 'private_dm',
    scenarioKey: 'research_chat',
    windowTurnCount: 10,
    ...overrides,
  };
}

function seedDmAndGroupScopes(runtime: CompanionLabRuntime, nowIso: string): void {
  runtime.storage.upsertRole({
    roleId: 'psyche',
    displayName: 'Psyche',
    activeL0Rev: 1,
    configJson: '{}',
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  runtime.storage.upsertPerson({
    personId: 'person_alice',
    privacyHash: 'hash_alice',
    canonicalName: 'Alice',
    profileJson: '{}',
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  runtime.storage.upsertAudience({
    audienceId: 'aud_dm_alice',
    roleId: 'psyche',
    kind: 'private',
    visibilityPolicy: 'private_only',
    defaultPersonId: 'person_alice',
    externalScope: 'dm:alice',
    addressRulesJson: '{}',
    createdAt: nowIso,
  });
  runtime.storage.upsertAudience({
    audienceId: 'aud_grp_lab',
    roleId: 'psyche',
    kind: 'group',
    visibilityPolicy: 'group_public',
    defaultPersonId: null,
    externalScope: 'grp:lab',
    addressRulesJson: '{}',
    createdAt: nowIso,
  });
  runtime.storage.bindSession({
    sessionId: 'sess_dm_alice',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    lane: 'persona',
    lockedL0Rev: 1,
    l0Hash: 'frozen_l0_hash_v1',
    toolsHash: 'tools_hash_static',
    l1Epoch: 0,
    stickyProvider: null,
    stickyModel: null,
    experimentRunId: null,
    experimentArm: null,
    lastCompactedSeq: -1,
    parentSessionId: null,
    forkFromSeq: null,
    controllerStateJson: '{}',
    forkInheritedAt: null,
    lastActiveAt: nowIso,
  });
  runtime.storage.bindSession({
    sessionId: 'sess_grp_lab',
    roleId: 'psyche',
    audienceId: 'aud_grp_lab',
    lane: 'persona',
    lockedL0Rev: 1,
    l0Hash: 'frozen_l0_hash_v1',
    toolsHash: 'tools_hash_static',
    l1Epoch: 0,
    stickyProvider: null,
    stickyModel: null,
    experimentRunId: null,
    experimentArm: null,
    lastCompactedSeq: -1,
    parentSessionId: null,
    forkFromSeq: null,
    controllerStateJson: '{}',
    forkInheritedAt: null,
    lastActiveAt: nowIso,
  });
}

test('SQLite schema migrates v5 with recall objects intact and an empty admission audit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'psyche-v5-to-v6-'));
  const dbPath = join(dir, 'legacy_v5.sqlite');
  try {
    // Construct a minimal legacy v5 DB with old strict CHECK constraints on recall_objects & recall_edges
    const raw = new DatabaseSync(dbPath);
    raw.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
      INSERT INTO schema_migrations(version, applied_at) VALUES (5, '2026-12-01T00:00:00Z');
      CREATE TABLE roles (role_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, active_l0_rev INTEGER NOT NULL DEFAULT 1, config_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE audiences (audience_id TEXT PRIMARY KEY, role_id TEXT NOT NULL REFERENCES roles(role_id), kind TEXT NOT NULL, visibility_policy TEXT NOT NULL, default_person_id TEXT, external_scope TEXT, address_rules_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
      CREATE TABLE recall_objects (
        handle TEXT PRIMARY KEY,
        object_type TEXT NOT NULL CHECK (object_type IN ('memory','episode_digest','turn_slice','person_card')),
        role_id TEXT NOT NULL REFERENCES roles(role_id),
        audience_id TEXT NOT NULL REFERENCES audiences(audience_id),
        visibility TEXT NOT NULL,
        preview_text TEXT NOT NULL,
        target_table TEXT NOT NULL,
        target_pk TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE recall_edges (
        src_handle TEXT NOT NULL REFERENCES recall_objects(handle) ON DELETE CASCADE,
        dst_handle TEXT NOT NULL REFERENCES recall_objects(handle) ON DELETE CASCADE,
        edge_type TEXT NOT NULL CHECK (edge_type IN ('derived_from','episodic_anchor','involves_person','supersedes','same_topic')),
        weight REAL NOT NULL DEFAULT 1.0,
        valid_at TEXT NOT NULL,
        invalid_at TEXT,
        instruction_hint TEXT,
        PRIMARY KEY (src_handle, dst_handle, edge_type)
      );
      INSERT INTO roles VALUES ('r1', 'Role 1', 1, '{}', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
      INSERT INTO audiences VALUES ('a1', 'r1', 'private', 'private_only', NULL, NULL, '{}', '2026-12-01T00:00:00Z');
      INSERT INTO recall_objects VALUES ('mem/legacy_01', 'memory', 'r1', 'a1', 'private_only', 'Legacy memory', 'memories', 'legacy_01', '2026-12-01T00:00:00Z');
    `);
    raw.close();

    // Opening with CompanionStorage MUST migrate v5 -> v6 cleanly without losing legacy recall_objects!
    const storage = new CompanionStorage(dbPath);
    storage.open();
    try {
      const ver = storage.connection
        .prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'")
        .get() as { value: string };
      assert.equal(Number(ver.value), SCHEMA_VERSION);
      assert.equal(SCHEMA_VERSION, 12);
      assert.equal(storage.connection.prepare('SELECT count(*) AS n FROM group_admission_audit').get()?.n,0);

      const legacy = storage.connection.prepare("SELECT preview_text FROM recall_objects WHERE handle = 'mem/legacy_01'").get() as { preview_text: string };
      assert.equal(legacy.preview_text, 'Legacy memory');

      // Now inserting v6 cognitive object types & bi-temporal `refines` edges MUST succeed!
      const c1 = storage.cognitive.insertConceptCrystal({
        roleId: 'r1',
        audienceId: 'a1',
        visibility: 'private_only',
        kind: 'concept_crystal',
        name: 'Migrated Concept',
        definition: 'Verifies upgraded recall_objects CHECK constraint.',
        nowIso: '2026-12-02T12:00:00Z',
      });
      const c2 = storage.cognitive.insertConceptCrystal({
        roleId: 'r1',
        audienceId: 'a1',
        visibility: 'private_only',
        kind: 'concept_crystal',
        name: 'Migrated Concept v2',
        definition: 'Refines migrated concept.',
        relationEdge: { targetCrystalId: c1.crystalId, edgeType: 'refines' },
        nowIso: '2026-12-02T12:05:00Z',
      });
      assert.equal(c2.parentCrystalId, c1.crystalId);
    } finally {
      storage.close();
    }
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 50 });
    } catch {
      // Ignore transient Windows WAL handle release delay in OS temp dir
    }
  }
});

test('RSI shadow requires independent measured outcomes for the exact candidate and refuses stale passes', async () => {
  const baseCfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({ ...baseCfg, roleId: 'psyche', sidecar: { ...baseCfg.sidecar, enabled: false } });
  const scope = { roleId: 'psyche', audienceId: 'aud_dm_alice' };
  const nowIso = '2026-12-02T10:00:00.000Z';
  const currentSignals = makeSignals({ scpVarResidual: 0.6 });
  const tick = { ...scope, nowIso, currentSignals, useGoldenSlicesInShadowReplay: false };
  const store = runtime.storage.cognitive;
  try {
    seedDmAndGroupScopes(runtime, nowIso);
    await runtime.cognitive.stepRsiStateMachine(tick);
    await runtime.cognitive.stepRsiStateMachine(tick);
    const syn = await runtime.cognitive.stepRsiStateMachine(tick);
    const patch = syn.stepOutput.synthesizedCandidates[0];
    const pairs = ['a','b','c'].map(caseId => ({
      caseId, patch, baseline: currentSignals, counterfactual: makeSignals(),
    }));
    const trial = async (pairedReplays: ShadowReplayPair[]) => {
      store.saveStateMachine(syn.stateMachine);
      store.upsertCandidate(patch);
      const step = await runtime.cognitive.stepRsiStateMachine({
        ...tick, recentFailureTrajectories: [{}, { scpVarResidual: 0.98, styleLiveliness: 0.1 }], pairedReplays,
      });
      const report = step.stepOutput.shadowResults.find(r => r.candidateId === patch.candidateId)!.report;
      assert.equal(step.stateMachine.state, report.passed ? 'CANARY' : 'OBSERVE');
      return report;
    };
    for (const invalid of [
      [], pairs.slice(0,2), [...pairs,pairs[0]],
      pairs.map(x => ({...x, patch:{...x.patch,patchContent:'无关的占位文字'}})),
      pairs.map(x => ({...x, patch:{...x.patch,audienceId:'another'}})),
      pairs.map(x => ({...x, counterfactual:{...x.counterfactual,kvCacheHitRate:Number.NaN}})),
    ]) {
      const r = await trial(invalid);
      assert.equal(r.evidence,'unverified');
      assert.equal(r.passed,false);
      assert.equal(r.predictedRewardDelta,0);
    }
    const unchanged = await trial(pairs.map(x => ({...x,counterfactual:x.baseline})));
    assert.equal(unchanged.evidence,'paired');
    assert.equal(unchanged.passed,false);
    assert.equal(unchanged.predictedRewardDelta,0);
    const regression = await trial(pairs.map(x => ({...x,counterfactual:makeSignals({l0PrefixStable:false})})));
    assert.equal(regression.passed,false);
    assert.equal(regression.l0ImmutableOk,false);
    const verified = await trial(pairs);
    assert.equal(verified.passed,true);
    assert.equal(verified.pairedCount,3);
    store.upsertCandidate({...patch, status:'SHADOW_PASSED',shadowPassed:true,
      shadowReport:{...verified,evidence:undefined,pairedCount:undefined}});
    const stale = await runtime.cognitive.stepRsiStateMachine(tick);
    assert.equal(stale.stateMachine.state,'OBSERVE');
  } finally { await runtime.closeAsync(); }
});

test('7-State Frontier RSI State Machine runs full cycle, syncs LivingMemory params, decays stale elites, and enforces QUARANTINE circuit breaker', async () => {
  const baseCfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({
    ...baseCfg,
    roleId: 'psyche',
    sidecar: { ...baseCfg.sidecar, enabled: false },
  });
  const nowIso = '2026-12-02T10:00:00.000Z';
  seedDmAndGroupScopes(runtime, nowIso);
  runtime.setActiveL0('Frozen research persona L0 text', 'frozen_l0_hash_v1');

  try {
    // 0. Objective Shannon entropy check (anti-Goodhart)
    assert.ok(computeReplyShannonEntropy('哈哈哈') < computeReplyShannonEntropy('我们从第一性原理拆解一下这个非线性反馈闭环的收敛边界'));

    // 1. Capture healthy steady-state baseline in OBSERVE, then verify P6 External Disturbance counterfactual freeze
    const baseSig = makeSignals({ livingMemoryRecallPrecision: 0.72, scpVarResidual: 0.16, userContinuationDepth: 0.62, userReplyEntropy: 0.56, styleLiveliness: 0.74 });
    runtime.storage.cognitive.getOrCreateStateMachine('psyche', 'aud_dm_alice', nowIso, {
      quarantineThreshold: 2,
      metaEvolveCadence: 1,
    });
    const steadyRes = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: baseSig,
      nowIso: '2026-12-02T10:02:00.000Z',
    });
    assert.equal(steadyRes.stateMachine.state, 'OBSERVE');
    assert.equal(steadyRes.stepOutput.diagnosis?.causeClass, 'STABLE_NO_DRIFT');

    const p6Res = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: makeSignals({ p6SilenceRate: 0.45, t2Triggered: true, scpVarResidual: 0.48 }),
      recentFailureTrajectories: [{ missingnessClass: 'STRUCTURAL_MISSING', outcomeCode: 'SM_RATE_LIMIT' }],
      nowIso: '2026-12-02T10:05:00.000Z',
    });
    assert.equal(p6Res.stateMachine.state, 'OBSERVE');
    assert.equal(p6Res.stepOutput.diagnosis?.causeClass, 'P6_EXTERNAL_DISTURBANCE');

    // 2. LivingMemory parameter drift -> full 7-state cycle -> COMMIT_ELITE syncs volatile mmrLambda -> META_EVOLVE -> OBSERVE
    const memDrift = makeSignals({ livingMemoryRecallPrecision: 0.42, kvCacheHitRate: 0.65 });
    const s1 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: memDrift,
      recentFailureTrajectories: [{ kind: 'memory_miss', duplicateRecall: true }, { kind: 'duplicate_recall' }],
      nowIso: '2026-12-02T10:10:00.000Z',
    });
    assert.equal(s1.stateMachine.state, 'CAUSAL_DIAGNOSE');
    assert.equal(s1.stepOutput.diagnosis?.causeClass, 'LIVING_MEMORY_PARAM_DRIFT');

    const s2 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: memDrift,
      nowIso: '2026-12-02T10:11:00.000Z',
    });
    assert.equal(s2.stateMachine.state, 'SYNTHESIZE');

    const s3 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: memDrift,
      nowIso: '2026-12-02T10:12:00.000Z',
    });
    assert.equal(s3.stateMachine.state, 'SHADOW_REPLAY');
    assert.ok(s3.stepOutput.synthesizedCandidates.length >= 2);
    assert.equal(s3.stepOutput.synthesizedCandidates[0].patchKind, 'MEMORY_PARAMS');

    const s4 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: memDrift,
      recentFailureTrajectories: [{ memoryMiss: true, duplicateRecall: true }],
      pairedReplays: ['a','b','c'].map(caseId => ({
        caseId, patch: s3.stepOutput.synthesizedCandidates[0], baseline: memDrift,
        counterfactual: { ...memDrift, livingMemoryRecallPrecision: 0.92 },
      })),
      nowIso: '2026-12-02T10:13:00.000Z',
    });
    assert.equal(s4.stateMachine.state, 'CANARY');

    const chosenCand = s3.stepOutput.synthesizedCandidates[0];
    const improvedMem = makeSignals({
      livingMemoryRecallPrecision: 0.92,
      kvCacheHitRate: 0.94,
      scpVarResidual: 0.08,
      userContinuationDepth: 0.90,
      userReplyEntropy: 0.85,
      styleLiveliness: 0.90,
    });
    // Sequential Wald SPRT verification: first 3 observations keep CONTINUE_CANARY,
    // next 5 positive observations cross upper bound A (~2.8904) -> COMMIT_ELITE!
    for (let i = 0; i < 3; i += 1) {
      runtime.cognitive.recordCanaryFeedback({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        candidateId: chosenCand.candidateId,
        signals: improvedMem,
        rewardOverride: computeObjectiveScalarReward(improvedMem),
        nowIso: `2026-12-02T10:14:0${i}.000Z`,
      });
    }

    const s5 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: improvedMem,
      nowIso: '2026-12-02T10:15:00.000Z',
    });
    assert.equal(s5.stateMachine.state, 'EVAL_DECIDE');

    const s5Cont = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: improvedMem,
      nowIso: '2026-12-02T10:15:10.000Z',
    });
    assert.equal(s5Cont.stepOutput.sprtResult?.verdict, 'CONTINUE_CANARY');
    assert.equal(s5Cont.stateMachine.state, 'CANARY');

    for (let i = 3; i < 8; i += 1) {
      runtime.cognitive.recordCanaryFeedback({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        candidateId: chosenCand.candidateId,
        signals: improvedMem,
        rewardOverride: computeObjectiveScalarReward(improvedMem),
        nowIso: `2026-12-02T10:15:2${i}.000Z`,
      });
    }
    const s5Ready = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: improvedMem,
      nowIso: '2026-12-02T10:15:40.000Z',
    });
    assert.equal(s5Ready.stateMachine.state, 'EVAL_DECIDE');

    const s6 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: improvedMem,
      nowIso: '2026-12-02T10:16:00.000Z',
    });
    assert.equal(s6.stepOutput.sprtResult?.verdict, 'COMMIT_ELITE');
    assert.ok(s6.committedElite);
    assert.equal(s6.stateMachine.state, 'META_EVOLVE');
    // Verify volatile mmrLambda synced from committed MEMORY_PARAMS elite
    assert.equal(runtime.experimentConfig.mmrLambda, baseCfg.experiment.mmrLambda);
    assert.equal(runtime.memoryTuningForScope('psyche','aud_dm_alice'), undefined);
    runtime.updateVolatileExperiment({evolutionMode:'auto'});
    assert.deepEqual(runtime.memoryTuningForScope('psyche','aud_dm_alice'), s6.stateMachine.activeMemoryParams);
    assert.equal(runtime.memoryTuningForScope('psyche','another-room'), undefined);
    // Verify L0 prefix hash stayed 100% immutable!
    assert.equal(runtime.activeL0Hash, 'frozen_l0_hash_v1');

    // Step META_EVOLVE -> OBSERVE
    const s7 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: improvedMem,
      nowIso: '2026-12-02T10:17:00.000Z',
    });
    assert.equal(s7.stateMachine.state, 'OBSERVE');

    // Check prepareTurnCue surfaces lazy `recall_read(policy/...)` handle WITHOUT mutating L0
    const turnCue = await runtime.prepareTurnCue({
      sessionId: 'sess_dm_alice',
      turnNo: 1,
      userText: '我们继续聊昨天的架构设计',
      traceId: 'tr_cognitive_01',
      scenarioKey: 'research_chat',
      nowIso: '2026-12-02T10:18:00.000Z',
    });
    assert.equal(turnCue.cognitivePolicy?.mode, 'elite');
    assert.equal(turnCue.cognitivePolicy?.recallHandle, s6.committedElite.recallHandle);
    assert.match(turnCue.cue.renderedText, /recall_read\(policy\//);
    assert.equal(runtime.activeL0Hash, 'frozen_l0_hash_v1');

    // 3. Consecutive rollbacks (>= quarantineThreshold=2) trigger atomic rollback + blacklist + QUARANTINE lock!
    const polDrift = makeSignals({
      scpVarResidual: 0.48,
      userContinuationDepth: 0.30,
      userReplyEntropy: 0.28,
      livingMemoryRecallPrecision: 0.92,
      kvCacheHitRate: 0.94,
    });
    const kvCrash = makeSignals({
      kvCacheHitRate: 0.55,
      scpVarResidual: 0.45,
      livingMemoryRecallPrecision: 0.92,
      l0PrefixStable: false,
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const tBase = 20 + attempt * 10;
      await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        currentSignals: polDrift,
        nowIso: `2026-12-02T10:${tBase}:00.000Z`,
      });
      await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        currentSignals: polDrift,
        nowIso: `2026-12-02T10:${tBase + 1}:00.000Z`,
      });
      const syn = await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        currentSignals: polDrift,
        nowIso: `2026-12-02T10:${tBase + 2}:00.000Z`,
      });
      assert.ok(syn.stepOutput.synthesizedCandidates.length >= 1);
      const shadowStep = await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        currentSignals: polDrift,
        pairedReplays: ['a','b','c'].map(caseId => ({
          caseId, patch: syn.stepOutput.synthesizedCandidates[0], baseline: polDrift,
          counterfactual: { ...polDrift, scpVarResidual: 0.08 },
        })),
        nowIso: `2026-12-02T10:${tBase + 3}:00.000Z`,
      });
      assert.equal(shadowStep.stateMachine.state, 'CANARY');
      const passedResult = shadowStep.stepOutput.shadowResults.find((r) => r.report.passed);
      assert.ok(passedResult);
      runtime.cognitive.recordCanaryFeedback({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        candidateId: passedResult.candidateId,
        signals: kvCrash,
        nowIso: `2026-12-02T10:${tBase + 4}:00.000Z`,
      });
      await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        currentSignals: kvCrash,
        nowIso: `2026-12-02T10:${tBase + 5}:00.000Z`,
      });
      const evalRes = await runtime.cognitive.stepRsiStateMachine({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        currentSignals: kvCrash,
        nowIso: `2026-12-02T10:${tBase + 6}:00.000Z`,
      });
      assert.equal(evalRes.stepOutput.sprtResult?.verdict, 'ROLLBACK_AND_BLACKLIST');
      if (attempt === 0) {
        // META_EVOLVE -> OBSERVE before attempt 2
        assert.equal(evalRes.stateMachine.state, 'META_EVOLVE');
        await runtime.cognitive.stepRsiStateMachine({
          roleId: 'psyche',
          audienceId: 'aud_dm_alice',
          currentSignals: baseSig,
          nowIso: `2026-12-02T10:${tBase + 7}:00.000Z`,
        });
      } else {
        assert.equal(evalRes.stateMachine.state, 'QUARANTINE');
      }
    }

    // Blacklist populated & QUARANTINE blocks further steps until explicit release
    const blk = runtime.storage.cognitive.listBlacklist('psyche', 'aud_dm_alice');
    assert.equal(blk.length, 2);

    const lockedStep = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: polDrift,
      nowIso: '2026-12-02T10:50:00.000Z',
    });
    assert.equal(lockedStep.stateMachine.state, 'QUARANTINE');

    const released = runtime.cognitive.releaseQuarantine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      reason: 'operator_verified_baseline',
      nowIso: '2026-12-02T10:55:00.000Z',
    });
    assert.equal(released.stateMachine.state, 'OBSERVE');
    assert.equal(released.stateMachine.consecutiveRollbacks, 0);

    // 4. FadeMem decay archives long-inactive MAP-Elites policies
    const faded = runtime.cognitive.applyFadeMemDecay('2027-03-15T10:00:00.000Z');
    assert.ok(faded.fadedPolicies >= 1);
  } finally {
    await runtime.closeAsync();
  }
});

test('3-Tier Distillation enforces Anti-Concept-Pollution, 3D ACL, page-0 recall_read reinforcement, and real isolated Python skill sandbox via static run_distilled_skill', async () => {
  const registeredTools = new Map<string, (args: any, execCtx: any) => Promise<any>>();
  const fakeCtx = {
    on: () => () => {},
    tools: {
      register: (tool: { name: string; execute: (args: any, execCtx: any) => Promise<any> }) => {
        registeredTools.set(tool.name, tool.execute);
        return () => registeredTools.delete(tool.name);
      },
    },
  };

  const runtime = mountCompanionLab(fakeCtx, {
    dbPath: ':memory:',
    roleId: 'psyche',
    sidecar: { enabled: false, pythonRootDir: PYTHON_ROOT },
  });
  const nowIso = '2026-12-02T11:00:00.000Z';
  seedDmAndGroupScopes(runtime, nowIso);

  try {
    // Verify static tool registration includes `run_distilled_skill` (tools_hash remains constant!)
    assert.ok(registeredTools.has('run_distilled_skill'));
    const toolCountBefore = registeredTools.size;

    // Seed initial Tier 2 Concept Crystal
    const oldCrystal = runtime.storage.cognitive.insertConceptCrystal({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      ownerPersonId: 'person_alice',
      kind: 'concept_crystal',
      name: '渐进遗忘曲线',
      definition: '按固定天数删除旧记忆',
      nowIso: '2026-12-01T11:00:00.000Z',
    });
    runtime.cognitive.promoteConceptCrystal(oldCrystal.crystalId, 'user_confirmed', '2026-12-01T11:05:00.000Z');

    // Run 3-Tier Distillation WITHOUT autoVerifySkills -> everything MUST start as `hypothesis`!
    const dist = await runtime.cognitive.runCognitiveDistillation({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      personId: 'person_alice',
      scpPredictionError: 0.38,
      turns: [
        {
          role: 'user',
          text: (
            '本质上我们要用第一性原理分析记忆衰减。最讨厌机械说教。' +
            '「渐进遗忘曲线」定义：半衰期按主动检索次数非线性延长，推翻并取代固定天数硬删除旧记忆。' +
            '边界：仅主动工具召回强化，被动注入不强化。反例：冷折叠归档后未再访问的噪声记忆。'
          ),
        },
        {
          role: 'assistant',
          text: [
            '实现一个半衰期留存计算微工具：',
            '```python',
            'import math',
            'def calc_fademem_retention(days: float, half_life: float) -> float:',
            '    if half_life <= 0:',
            '        return 0.0',
            '    return round(math.exp(-math.log(2.0) * max(0.0, days) / half_life), 4)',
            '```',
            '```python',
            'def test_half_life():',
            '    assert calc_fademem_retention(0.0, 14.0) == 1.0',
            '    assert calc_fademem_retention(14.0, 14.0) == 0.5',
            '```',
          ].join('\n'),
        },
      ],
      nowIso,
      autoVerifySkills: false,
    });

    assert.ok(dist.userModel);
    assert.equal(dist.userModel.status, 'hypothesis');
    assert.equal(dist.crystals.length, 1);
    assert.equal(dist.crystals[0].status, 'hypothesis');
    assert.equal(dist.skills.length, 1);
    assert.equal(dist.skills[0].status, 'hypothesis');

    // Unverified `hypothesis` skill MUST be refused by `run_distilled_skill`!
    const runTool = registeredTools.get('run_distilled_skill')!;
    const refused = await runTool(
      { toolName: 'calc_fademem_retention', args: { days: 14, half_life: 14 } },
      { sessionId: 'sess_dm_alice' },
    );
    assert.equal(refused.ok, false);
    assert.match(String(refused.error), /SKILL_NOT_VERIFIED_OR_NOT_FOUND/);

    // Verify clean skill via REAL isolated Python subprocess -> promotes `hypothesis -> verified`
    const verifyRes = await runtime.cognitive.verifyAndPromoteSkill(dist.skills[0].skillId, '2026-12-02T11:02:00.000Z');
    assert.ok(verifyRes);
    assert.equal(verifyRes.report.passed, true);
    assert.equal(verifyRes.report.astClean, true);
    assert.equal(verifyRes.skill.status, 'verified');

    // Now static `run_distilled_skill` executes the verified skill cleanly while tool count never changed!
    assert.equal(registeredTools.size, toolCountBefore);
    const execOk = await runTool(
      { toolName: 'calc_fademem_retention', args: { days: 14, half_life: 14 } },
      { sessionId: 'sess_dm_alice' },
    );
    assert.equal(execOk.ok, true);
    assert.equal(execOk.result, 0.5);

    // Malicious Tier 3 skill MUST be blocked by AST gate & remain rejected / unexecutable!
    const badSkill = runtime.storage.cognitive.upsertExecutableSkill({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      name: 'Malicious OS probe',
      description: 'Tries to import os',
      toolName: 'evil_os_probe',
      pythonCode: "import os\ndef evil_os_probe():\n    return os.listdir('.')\n",
      unitTestCode: 'def test_evil():\n    assert evil_os_probe() is not None\n',
      nowIso,
    });
    const badVerify = await runtime.cognitive.verifyAndPromoteSkill(badSkill.skillId, '2026-12-02T11:03:00.000Z');
    assert.ok(badVerify);
    assert.equal(badVerify.report.passed, false);
    assert.equal(badVerify.report.astClean, false);
    assert.equal(badVerify.skill.status, 'rejected');

    const badExec = await runTool({ toolName: 'evil_os_probe', args: {} }, { sessionId: 'sess_dm_alice' });
    assert.equal(badExec.ok, false);

    // Promote superseding Tier 2 crystal -> old crystal atomically transitions to `superseded`!
    const promotedCrystal = runtime.cognitive.promoteConceptCrystal(
      dist.crystals[0].crystalId,
      'user_confirmed',
      '2026-12-02T11:04:00.000Z',
    );
    assert.equal(promotedCrystal?.status, 'verified');
    const oldAfter = runtime.storage.cognitive.getConceptCrystalById(oldCrystal.crystalId);
    assert.equal(oldAfter?.status, 'superseded');
    assert.equal(oldAfter?.supersededBy, dist.crystals[0].crystalId);

    // `recall_read` lazy-loading + page-0-only reinforcement + strict 3D ACL blocking private leaks into public group!
    const dmScope = {
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      allowedVisibilities: ['private_only', 'role_shared'] as const,
      strictPrivacyIsolation: true,
    };
    const grpScope = {
      roleId: 'psyche',
      audienceId: 'aud_grp_lab',
      allowedVisibilities: ['group_public', 'role_shared'] as const,
      strictPrivacyIsolation: true,
    };

    const rPage0 = executeRecallRead(runtime.storage, dmScope, { handle: dist.crystals[0].recallHandle, offset: 0 }, '2026-12-02T11:05:00.000Z');
    assert.equal(rPage0.found, true);
    assert.equal(rPage0.objectType, 'concept_crystal');
    const afterP0 = runtime.storage.cognitive.getConceptCrystalById(dist.crystals[0].crystalId)!;
    assert.equal(afterP0.activeAccessCount, 1);

    // Page > 0 pagination MUST NOT double-reinforce!
    const rPage1 = executeRecallRead(runtime.storage, dmScope, { handle: dist.crystals[0].recallHandle, offset: 10 }, '2026-12-02T11:06:00.000Z');
    assert.equal(rPage1.found, true);
    const afterP1 = runtime.storage.cognitive.getConceptCrystalById(dist.crystals[0].crystalId)!;
    assert.equal(afterP1.activeAccessCount, 1);

    // Group scope attempting to read private mind/crystal/skill MUST be denied (ACL_DENIED / NOT_FOUND)!
    for (const privHandle of [dist.userModel.recallHandle, dist.crystals[0].recallHandle, dist.skills[0].recallHandle]) {
      const denied = executeRecallRead(runtime.storage, grpScope, { handle: privHandle }, '2026-12-02T11:07:00.000Z');
      assert.equal(denied.found, false);
    }

    // 5. Read-only `CompanionApiServer` v0.3.0 endpoints
    const apiServer = new CompanionApiServer(runtime, { host: '127.0.0.1', port: 0 });
    try {
      const info = await apiServer.start();

      const rsiRes = await fetch(`${info.url}/api/companion/rsi/state?roleId=psyche`);
      assert.equal(rsiRes.status, 200);
      const rsiJson = (await rsiRes.json()) as Record<string, unknown[]>;
      assert.ok(Array.isArray(rsiJson.stateMachines));
      assert.ok(Array.isArray(rsiJson.transitions));
      assert.ok(Array.isArray(rsiJson.metaOperators));

      const elitesRes = await fetch(`${info.url}/api/companion/rsi/map-elites?roleId=psyche`);
      assert.equal(elitesRes.status, 200);
      assert.ok(Array.isArray(await elitesRes.json()));

      const umRes = await fetch(`${info.url}/api/companion/cognitive/user-models?roleId=psyche`);
      assert.equal(umRes.status, 200);
      const umList = (await umRes.json()) as Array<{ modelId: string }>;
      assert.equal(umList.length, 1);

      const cryRes = await fetch(`${info.url}/api/companion/cognitive/crystals?roleId=psyche&status=verified`);
      assert.equal(cryRes.status, 200);
      const cryList = (await cryRes.json()) as Array<{ status: string }>;
      assert.equal(cryList.length, 1);
      assert.equal(cryList[0].status, 'verified');

      const skRes = await fetch(`${info.url}/api/companion/cognitive/skills?roleId=psyche&status=verified`);
      assert.equal(skRes.status, 200);
      const skList = (await skRes.json()) as Array<{ toolName: string }>;
      assert.equal(skList.length, 1);
      assert.equal(skList[0].toolName, 'calc_fademem_retention');

      const ovRes = await fetch(`${info.url}/api/companion/overview?roleId=psyche`);
      assert.equal(ovRes.status, 200);
      const ov = (await ovRes.json()) as { cognitiveSummary?: { verifiedCrystalsCount: number; verifiedSkillsCount: number } };
      assert.equal(ov.cognitiveSummary?.verifiedCrystalsCount, 1);
      assert.equal(ov.cognitiveSummary?.verifiedSkillsCount, 1);
    } finally {
      await apiServer.stop();
    }
  } finally {
    await runtime.closeAsync();
  }
});

test('Live TS <-> Python Sidecar HTTP RPC executes rsi.step, distill.extract, skill.verify & skill.execute without fallback', async () => {
  const proc = new SidecarProcessManager();
  let runtime: CompanionLabRuntime | null = null;
  try {
    const url = await proc.start({
      pythonBin: resolveDefaultPythonBin(),
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
    });
    const client = new SidecarClient({ baseUrl: url });
    const baseCfg = defaultCompanionLabConfig(':memory:');
    runtime = new CompanionLabRuntime(
      { ...baseCfg, roleId: 'psyche', sidecar: { ...baseCfg.sidecar, enabled: true, url } },
      { sidecar: client },
    );
    const nowIso = '2026-12-02T13:00:00.000Z';
    seedDmAndGroupScopes(runtime, nowIso);

    // 1. Live Python Sidecar `rsi.step`
    const step1 = await runtime.cognitive.stepRsiStateMachine({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      currentSignals: makeSignals({ scpVarResidual: 0.44, userContinuationDepth: 0.32 }),
      nowIso,
    });
    assert.equal(step1.fallbackUsed, false);
    assert.equal(step1.stateMachine.state, 'CAUSAL_DIAGNOSE');

    // 2. Live Python Sidecar `distill.extract` + `skill.verify` + `skill.execute`
    const dist = await runtime.cognitive.runCognitiveDistillation({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      personId: 'person_alice',
      scpPredictionError: 0.25,
      autoVerifySkills: true,
      turns: [
        {
          role: 'user',
          text: '「双时间轴边」定义：在知识图谱边上同时记录有效时间与失效时间，避免覆盖历史演化轨迹。',
        },
        {
          role: 'assistant',
          text: [
            '```python',
            'def score_weighted_sum(x: float, y: float) -> float:',
            '    return round(0.6 * x + 0.4 * y, 4)',
            '```',
            '```python',
            'def test_ws():',
            '    assert score_weighted_sum(10.0, 5.0) == 8.0',
            '```',
          ].join('\n'),
        },
      ],
      nowIso,
    });
    assert.equal(dist.fallbackUsed, false);
    assert.equal(dist.crystals.length, 1);
    assert.equal(dist.skills.length, 1);
    assert.equal(dist.skills[0].status, 'verified');
    assert.equal(dist.skills[0].skillKind, 'sidecar_hotpatch');

    const hotpatches = runtime.cognitive.listControlledHotpatches('psyche', 'aud_dm_alice');
    assert.equal(hotpatches.length, 1);

    const execRes = await runtime.cognitive.executeVerifiedSkill({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      toolName: 'score_weighted_sum',
      args: { x: 10.0, y: 5.0 },
      nowIso,
    });
    assert.equal(execRes.ok, true);
    assert.equal(execRes.result, 8.0);
  } finally {
    if (runtime) await runtime.closeAsync();
    await proc.stop();
  }
});
