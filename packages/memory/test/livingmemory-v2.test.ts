import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CompanionLabRuntime, defaultCompanionLabConfig, mountCompanionLab } from '../../core/src/index.ts';
import {
  AgenticRecallBudget,
  ProfileManager,
  executeForgetLongTermMemory,
  executeMemorizeLongTermMemory,
  executeReadMemoryEvidence,
  executeRecallLongTermMemory,
  executeRecallRead,
  executeUpdateUserProfile,
  extractMemoriesFromTurns,
} from '../src/index.ts';
import {
  CompanionStorage,
  classifyFactAtomType,
  computeAtomDecayScore,
  computeAtomTtl,
} from '../../storage/src/index.ts';

function setupStorage(): CompanionStorage {
  const storage = new CompanionStorage(':memory:');
  storage.open();
  const now = '2026-12-01T00:00:00.000Z';
  storage.upsertRole({
    roleId: 'psyche',
    displayName: 'Psyche',
    activeL0Rev: 1,
    configJson: '{}',
    createdAt: now,
    updatedAt: now,
  });
  storage.upsertPerson({
    personId: 'p_alice',
    privacyHash: 'h_alice',
    canonicalName: 'Alice',
    profileJson: '{}',
    createdAt: now,
    updatedAt: now,
  });
  storage.upsertAudience({
    audienceId: 'aud_dm_alice',
    roleId: 'psyche',
    kind: 'private',
    visibilityPolicy: 'private_only',
    defaultPersonId: 'p_alice',
    externalScope: 'dm:alice',
    addressRulesJson: '{}',
    createdAt: now,
  });
  storage.upsertAudience({
    audienceId: 'aud_grp_public',
    roleId: 'psyche',
    kind: 'group',
    visibilityPolicy: 'group_public',
    defaultPersonId: null,
    externalScope: 'grp:public',
    addressRulesJson: '{}',
    createdAt: now,
  });
  return storage;
}

test('Typed memory_atoms TTL curves & 3-stage lifecycle (active -> expired -> forgotten -> purged)', () => {
  // Decay curves match astrbot_plugin_livingmemory
  assert.equal(computeAtomDecayScore('step', 2, 1.5), 1.0);
  assert.equal(computeAtomDecayScore('step', 2, 2.5), 0.05);
  assert.equal(Number(computeAtomDecayScore('linear', 100, 25).toFixed(2)), 0.75);
  assert.equal(Number(computeAtomDecayScore('exponential', 10, 5).toFixed(2)), 0.5);

  // Planned event keeps base TTL past eventAt
  const plannedTtl = computeAtomTtl({
    atomType: 'planned',
    importance: 0.5,
    reinforcementCount: 0,
    eventAt: '2026-12-06T00:00:00.000Z',
    nowIso: '2026-12-01T00:00:00.000Z',
  });
  assert.equal(plannedTtl.decayType, 'step');
  assert.equal(plannedTtl.ttlDays, 7); // (5 days until event + 2 base) * (0.5 + 0.5) * 1.0

  assert.equal(classifyFactAtomType({ text: '明天打算去图书馆复习', epistemicKind: 'plan' }), 'planned');
  assert.equal(classifyFactAtomType({ text: '我特别喜欢喝乌龙茶' }), 'preference');
  assert.equal(classifyFactAtomType({ text: '阿哲是我大学室友', memoryKind: 'relational_bond' }), 'relational');

  const storage = setupStorage();
  try {
    storage.insertMemory({
      memId: 'm_plan_1',
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      ownerPersonId: 'p_alice',
      kind: 'semantic_fact',
      epistemicKind: 'plan',
      title: 'Plan coffee',
      content: 'Tomorrow grab coffee',
      firstPersonCue: 'Plan to grab coffee tomorrow',
      checksum: 'chk_plan_1',
      ingestedAt: '2026-12-01T00:00:00.000Z',
      sourceKind: 'test',
    });

    const atom = storage.living.insertFactAtom({
      atomId: 'atm_life_1',
      parentMemId: 'm_plan_1',
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      ownerPersonId: 'p_alice',
      atomType: 'planned',
      content: 'Tomorrow grab coffee',
      ttlDays: 2,
      expiresAt: '2026-12-03T00:00:00.000Z',
      nowIso: '2026-12-01T00:00:00.000Z',
    });
    assert.equal(atom.status, 'active');

    // Stage 1: active -> expired
    const s1 = storage.living.runAtomLifecycle('2026-12-04T00:00:00.000Z');
    assert.equal(s1.expired, 1);
    assert.equal(s1.forgotten, 0);
    assert.equal(storage.living.listFactAtoms({ parentMemId: 'm_plan_1' })[0]?.status, 'expired');

    // Stage 2: expired -> forgotten (after 7 days)
    const s2 = storage.living.runAtomLifecycle('2026-12-12T00:00:00.000Z', { forgetDelayDays: 7 });
    assert.equal(s2.forgotten, 1);
    assert.equal(storage.living.listFactAtoms({ parentMemId: 'm_plan_1' })[0]?.status, 'forgotten');

    // Stage 3: forgotten -> purged (after 30 days)
    const s3 = storage.living.runAtomLifecycle('2027-01-15T00:00:00.000Z', {
      forgetDelayDays: 7,
      purgeDelayDays: 30,
    });
    assert.equal(s3.purged, 1);
    assert.equal(storage.living.listFactAtoms({ parentMemId: 'm_plan_1' }).length, 0);
  } finally {
    storage.close();
  }
});

test('Strict active-only reinforcement, page-0-only cursor read, missed-days decay & restorable archive', async () => {
  const cfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({
    ...cfg,
    roleId: 'psyche',
    sidecar: { ...cfg.sidecar, enabled: false },
    autoBindDefaultScope: {
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      kind: 'private',
      visibilityPolicy: 'private_only',
      personId: 'p_alice',
      personName: 'Alice',
    },
  });

  try {
    const now0 = '2026-12-01T10:00:00.000Z';
    runtime.ensureSessionBoundIfConfigured('sess_alice', now0);

    // Explicit memorize creates memory + typed atom + raw source + vector
    const memRes = await runtime.callMemorizeLongTermMemory(
      'sess_alice',
      {
        title: 'Alice loves jasmine tea',
        content: 'Alice drinks hot jasmine oolong tea every evening when writing thesis drafts. '.repeat(6),
        atomType: 'preference',
        importance: 0.75,
        rawQuote: 'Alice: I always brew jasmine oolong tea at night while writing my thesis.',
      },
      now0,
    );
    assert.equal(memRes.ok, true);
    assert.ok(memRes.atomId);
    assert.ok(memRes.sourceId);
    assert.equal(memRes.vectorWritten, true);

    // Passive prepareTurnCue MUST NEVER bump active_access_count!
    await runtime.prepareTurnCue({
      sessionId: 'sess_alice',
      turnNo: 1,
      userText: '晚安，今天还是喝了茉莉乌龙茶',
      traceId: 'tr_passive_1',
      nowIso: '2026-12-01T10:05:00.000Z',
    });
    const afterPassive = runtime.storage.getMemoryById(memRes.memId);
    assert.equal(Number(afterPassive?.active_access_count ?? 0), 0);

    // Explicit recall_long_term_memory DOES reinforce + writes RecallTrace(agentic=true)
    const recalled = await runtime.callRecallLongTermMemory(
      'sess_alice',
      { query: 'jasmine oolong tea' },
      '2026-12-01T10:06:00.000Z',
    );
    assert.equal(recalled.ok, true);
    assert.ok(recalled.items.some((i) => i.memId === memRes.memId));
    assert.ok(recalled.reinforcedIds.includes(memRes.memId));
    assert.equal(Number(runtime.storage.getMemoryById(memRes.memId)?.active_access_count), 1);

    const traces = runtime.storage.living.listRecallTraces({ roleId: 'psyche', limit: 5 });
    assert.ok(traces.some((t) => t.agentic === true && t.injectedIds.includes(memRes.memId)));

    // read_memory_evidence page 0 reinforces (+1 -> 2), page > 0 does NOT double-count (stays 2!)
    const page0 = runtime.callReadMemoryEvidence(
      'sess_alice',
      { memId: memRes.memId, offset: 0, limit: 200 },
      '2026-12-01T10:07:00.000Z',
    );
    assert.equal(page0.ok, true);
    assert.equal(page0.reinforced, true);
    assert.equal(page0.atoms.length, 1);
    assert.equal(page0.sources.length, 1);
    assert.equal(Number(runtime.storage.getMemoryById(memRes.memId)?.active_access_count), 2);

    const page1 = runtime.callReadMemoryEvidence(
      'sess_alice',
      { memId: memRes.memId, offset: 200, limit: 200 },
      '2026-12-01T10:07:05.000Z',
    );
    assert.equal(page1.ok, true);
    assert.equal(page1.reinforced, false);
    assert.equal(Number(runtime.storage.getMemoryById(memRes.memId)?.active_access_count), 2);

    // recall_read page > 0 also NEVER double-counts
    const rrPage1 = executeRecallRead(
      runtime.storage,
      { roleId: 'psyche', audienceId: 'aud_dm_alice', allowedVisibilities: ['private_only'] },
      { handle: memRes.handle, offset: 200, limit: 200 },
      '2026-12-01T10:07:10.000Z',
    );
    assert.equal(rrPage1.found, true);
    assert.equal(Number(runtime.storage.getMemoryById(memRes.memId)?.active_access_count), 2);

    // Missed-days decay halves active_access_count (x 0.5^days) and compensates missed days
    const d1 = runtime.storage.living.applyMissedDaysDecay('2026-12-01T23:00:00.000Z');
    assert.equal(d1.missedDays, 1);
    assert.equal(Number(runtime.storage.getMemoryById(memRes.memId)?.active_access_count), 1);

    // Same day re-run is idempotent (missedDays = 0)
    const dSame = runtime.storage.living.applyMissedDaysDecay('2026-12-01T23:30:00.000Z');
    assert.equal(dSame.missedDays, 0);

    // 3 days later -> compensates 3 days and halves 3 times (1 * 0.5^3 = 0.125)
    const dCatchup = runtime.storage.living.applyMissedDaysDecay('2026-12-04T09:00:00.000Z');
    assert.equal(dCatchup.missedDays, 3);
    assert.equal(Number(runtime.storage.getMemoryById(memRes.memId)?.active_access_count), 0.125);

    // Restorable archive removes FTS + dormants atoms; restore rebuilds FTS + reactivates atoms!
    const archived = runtime.storage.living.archiveMemory(memRes.memId, 'test_archive', '2026-12-05T00:00:00.000Z');
    assert.equal(archived, true);
    assert.equal(runtime.storage.getMemoryById(memRes.memId)?.status, 'aged');
    assert.equal(runtime.storage.living.listFactAtoms({ parentMemId: memRes.memId })[0]?.status, 'dormant');

    const restored = runtime.storage.living.restoreArchivedMemory(memRes.memId, '2026-12-06T00:00:00.000Z');
    assert.equal(restored, true);
    assert.equal(runtime.storage.getMemoryById(memRes.memId)?.status, 'active');
    assert.equal(runtime.storage.living.listFactAtoms({ parentMemId: memRes.memId })[0]?.status, 'active');
  } finally {
    await runtime.closeAsync();
  }
});

test('ProfileManager 4-section merge, confidence/evidence gating, pending review & versioned history', () => {
  const storage = setupStorage();
  try {
    const pm = new ProfileManager(storage);
    storage.insertMemory({
      memId: 'm_ev_1',
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      visibility: 'private_only',
      ownerPersonId: 'p_alice',
      kind: 'semantic_fact',
      epistemicKind: 'user_claim',
      title: 'Alice profile fact',
      content: 'Alice prefers Rust and hates verbose lists.',
      firstPersonCue: 'Alice prefers Rust',
      checksum: 'chk_ev_1',
      ingestedAt: '2026-12-01T00:00:00.000Z',
      sourceKind: 'test',
    });

    const r1 = pm.applyUpdates({
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      personId: 'p_alice',
      nowIso: '2026-12-01T01:00:00.000Z',
      updates: [
        {
          section: 'basic',
          field: 'nickname',
          value: 'Alice',
          operation: 'set',
          evidence: ['m_ev_1'],
          confidence: 0.9,
        },
        {
          section: 'preferences',
          field: 'languages',
          value: 'Rust',
          operation: 'append',
          evidence: ['mem/m_ev_1'],
          confidence: 0.85,
        },
        // Low-confidence -> queued in pending!
        {
          section: 'preferences',
          field: 'drinks',
          value: 'Matcha',
          operation: 'append',
          evidence: ['m_ev_1'],
          confidence: 0.45,
        },
        // Unverified evidence -> queued in pending!
        {
          section: 'status',
          field: 'mood',
          value: 'sleepy',
          operation: 'set',
          evidence: ['nonexistent_mem'],
          confidence: 0.9,
        },
      ],
    });
    assert.equal(r1.appliedCount, 2);
    assert.equal(r1.queuedPendingCount, 2);
    assert.equal(r1.profile.version, 2);
    assert.equal(r1.profile.profile.basic.nickname, 'Alice');
    assert.deepEqual(r1.profile.profile.preferences.languages, ['Rust']);
    assert.equal(r1.profile.pending.length, 2);

    // Approve first pending item -> bumps version to 3 + appends history
    const approved = pm.decidePending(r1.profile.profileId, 0, 'approve', '2026-12-01T02:00:00.000Z');
    assert.ok(approved);
    assert.equal(approved.version, 3);
    assert.deepEqual(approved.profile.preferences.drinks, ['Matcha']);
    assert.equal(approved.pending.length, 1);

    // Reject remaining pending item
    const rejected = pm.decidePending(r1.profile.profileId, 0, 'reject', '2026-12-01T02:05:00.000Z');
    assert.ok(rejected);
    assert.equal(rejected.version, 3);
    assert.equal(rejected.pending.length, 0);

    const history = pm.getProfileHistory(r1.profile.profileId);
    assert.equal(history.length, 3); // init v1, apply v2, approve v3

    const promptBlock = pm.renderPromptBlock('psyche', 'aud_dm_alice', 'p_alice');
    assert.match(promptBlock, /用户画像\(v3\)/);
    assert.match(promptBlock, /Rust/);
  } finally {
    storage.close();
  }
});

test('AgenticRecallBudget caps calls, 3D ACL blocks cross-scope forget/read, and extractor creates atoms+sources', async () => {
  const storage = setupStorage();
  try {
    const pm = new ProfileManager(storage);
    const extracted = await extractMemoriesFromTurns({
      storage,
      nodes: [
        {
          seq: 1,
          type: 'user/message',
          text: '我明天打算去调试数据库索引优化，记得提醒我。',
        },
      ],
      scope: {
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        visibility: 'private_only',
        ownerPersonId: 'p_alice',
      },
      sessionId: 'sess_ext_1',
      nowIso: '2026-12-01T08:00:00.000Z',
    });
    assert.equal(extracted.extractedHandles.length, 1);
    assert.equal(extracted.atomsCreated, 1);
    assert.equal(extracted.sourcesSaved, 1);
    const privHandle = extracted.extractedHandles[0];
    const privMemId = privHandle.replace(/^mem\//, '');
    assert.equal(storage.living.listFactAtoms({ parentMemId: privMemId })[0]?.atomType, 'planned');
    assert.equal(storage.living.getMemorySources(privMemId).length, 1);

    // Public group scope MUST NOT be able to read or forget private DM memory!
    const publicScope = {
      roleId: 'psyche',
      audienceId: 'aud_grp_public',
      allowedVisibilities: ['group_public'] as const,
      defaultWriteVisibility: 'group_public' as const,
      speakerPersonId: 'p_bob',
      strictPrivacyIsolation: true,
    };
    const budget = new AgenticRecallBudget({ maxCalls: 2, timeBudgetMs: 10_000 });
    const crossRead = executeReadMemoryEvidence({
      storage,
      scope: publicScope,
      args: { handle: privHandle },
      budget,
      nowIso: '2026-12-01T08:05:00.000Z',
    });
    assert.equal(crossRead.ok, false);
    assert.equal(crossRead.errorCode, 'NOT_FOUND_OR_UNAUTHORIZED');

    const crossForget = executeForgetLongTermMemory({
      storage,
      scope: publicScope,
      args: { handle: privHandle },
      nowIso: '2026-12-01T08:06:00.000Z',
    });
    assert.equal(crossForget.ok, false);
    assert.equal(crossForget.errorCode, 'NOT_FOUND_OR_UNAUTHORIZED');

    // Call #2 consumes last call slot; Call #3 MUST be blocked by shared AgenticRecallBudget!
    const r2 = await executeRecallLongTermMemory({
      storage,
      scope: publicScope,
      args: { query: '数据库' },
      budget,
      nowIso: '2026-12-01T08:07:00.000Z',
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.items.length, 0);

    const r3 = await executeRecallLongTermMemory({
      storage,
      scope: publicScope,
      args: { query: '数据库' },
      budget,
      nowIso: '2026-12-01T08:08:00.000Z',
    });
    assert.equal(r3.ok, false);
    assert.equal(r3.errorCode, 'call_budget_exhausted');

    // Authorized private scope CAN update profile & forget its own memory
    const privScope = {
      roleId: 'psyche',
      audienceId: 'aud_dm_alice',
      allowedVisibilities: ['private_only'] as const,
      defaultWriteVisibility: 'private_only' as const,
      speakerPersonId: 'p_alice',
      strictPrivacyIsolation: true,
    };
    const profRes = executeUpdateUserProfile({
      profileManager: pm,
      scope: privScope,
      args: { section: 'task_preferences', field: 'style', value: 'concise', operation: 'append' },
      nowIso: '2026-12-01T08:09:00.000Z',
    });
    assert.equal(profRes.ok, true);
    assert.equal(profRes.appliedCount, 1);

    const ownForget = executeForgetLongTermMemory({
      storage,
      scope: privScope,
      args: { memId: privMemId, mode: 'forget' },
      nowIso: '2026-12-01T08:10:00.000Z',
    });
    assert.equal(ownForget.ok, true);
    assert.equal(storage.getMemoryById(privMemId)?.status, 'retracted');
    assert.equal(storage.living.listFactAtoms({ parentMemId: privMemId })[0]?.status, 'forgotten');
  } finally {
    storage.close();
  }
});

test('mountCompanionLab statically registers all 5 LivingMemory v2 agentic tools alongside recall_read', async () => {
  const registeredTools: string[] = [];
  const fakeCtx = {
    on: () => () => {},
    tools: {
      register: (tool: { name: string }) => {
        registeredTools.push(tool.name);
        return () => {};
      },
    },
  };
  const runtime = mountCompanionLab(fakeCtx, {
    dbPath: ':memory:',
    roleId: 'psyche',
    sidecar: { enabled: false },
  });
  try {
    for (const expected of [
      'recall_read',
      'group_skip',
      'dispatch_task',
      'recall_long_term_memory',
      'read_memory_evidence',
      'memorize_long_term_memory',
      'forget_long_term_memory',
      'update_user_profile',
    ]) {
      assert.ok(registeredTools.includes(expected), `missing tool ${expected}`);
    }
  } finally {
    await runtime.closeAsync();
  }
});
