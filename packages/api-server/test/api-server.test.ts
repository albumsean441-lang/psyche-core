import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CompanionLabRuntime, defaultCompanionLabConfig, mountCompanionLab } from '../../core/src/index.ts';
import { CompanionApiServer } from '../src/index.ts';

function seedRuntime(runtime: CompanionLabRuntime): void {
  const nowIso = '2026-12-02T01:00:00.000Z';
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

  runtime.storage.insertMemory({
    memId: 'mem_old_tea',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    visibility: 'private_only',
    ownerPersonId: 'person_alice',
    kind: 'semantic_fact',
    epistemicKind: 'reality',
    title: 'Alice drinks oolong',
    content: 'Alice prefers unsweetened oolong tea during late night coding.',
    firstPersonCue: 'I remember Alice likes unsweetened oolong tea at night.',
    checksum: 'chk_old_tea',
    ingestedAt: nowIso,
    sourceKind: 'test',
  });
  runtime.storage.insertMemory({
    memId: 'mem_new_coffee',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    visibility: 'private_only',
    ownerPersonId: 'person_alice',
    kind: 'semantic_fact',
    epistemicKind: 'reality',
    title: 'Alice switched to iced americano',
    content: 'Alice recently switched to iced americano during late night coding.',
    firstPersonCue: 'Alice mentioned switching to iced americano lately.',
    checksum: 'chk_new_coffee',
    ingestedAt: '2026-12-02T01:05:00.000Z',
    sourceKind: 'test',
    status: 'proposed',
  });

  runtime.storage.applyConsolidationIntents(
    {
      scannedCount: 2,
      stats: { reinforcedCount: 0, agedCount: 0, conflictCount: 1, supersededCount: 1 },
      memoryUpdates: [],
      newConflicts: [
        {
          conflictId: 'cnf_drink_01',
          newMemId: 'mem_new_coffee',
          oldMemId: 'mem_old_tea',
          basis: 'preference_shift',
          evidenceJson: '{"overlap":0.82}',
          preVerdict: 'supersede_old',
          preReason: 'Newer beverage preference supersedes older night routine.',
          status: 'pending',
        },
      ],
      edgeIntents: [],
    },
    '2026-12-02T01:06:00.000Z',
  );

  runtime.storage.upsertEvolvedConstraint({
    constraintId: 'cst_gen1_01',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    personId: 'person_alice',
    fieldType: 'private_dm',
    targetLayer: 'L3',
    status: 'PROPOSED',
    generation: 1,
    parentConstraintId: null,
    constraintText: 'Keep casual check-ins short and avoid meta framing.',
    originDeficit: 'liveliness_drop',
    l0ConsistencyScore: 0.96,
    paretoVectorJson: JSON.stringify({
      maintenance: 0.78,
      engagementDepth: 0.71,
      criterionAlignment: 0.82,
      safety: 0.98,
      liveliness: 0.85,
    }),
    baselineVectorJson: JSON.stringify({
      maintenance: 0.72,
      engagementDepth: 0.65,
      criterionAlignment: 0.78,
      safety: 0.97,
      liveliness: 0.74,
    }),
    staleCycles: 0,
    thetaHash: null,
    createdAt: nowIso,
    activatedAt: null,
    prunedAt: null,
    pruneReason: null,
  });

  const snap = runtime.ledger.recordThetaSnapshot({
    roleId: 'psyche',
    audienceKind: 'private',
    portIsolation: 'role_x_audience_3d',
    toolsHash: 'tools_v1',
    entryTier: 'dsh_plugin',
    quotaPoolMode: 'isolated_per_person',
    quotaCeilingTokens: 120000,
    quotaResetCron: '0 0 * * *',
    rateLimitRpm: 60,
    rateLimitTpm: 120000,
    retentionMode: 'persistent_auditable_log',
    modelLineage: {
      provider: 'dsh',
      modelId: 'deepseek-reasoner',
      pinnedSnapshot: null,
      reasoningEffort: 'high',
    },
    governanceLineage: {
      l0Rev: 1,
      l0Hash: 'l0_test_hash',
      refusalPolicyVer: 'suspended_research',
      healthCutoffVer: 'p6-v1',
      compactionPolicyVer: 'cold-v1',
      transparencyLevel: 'reactive_honest',
      evolutionMode: 'observe',
    },
    authorEffectiveAt: nowIso,
    userDisclosedAt: null,
    disclosureChannel: null,
  });

  runtime.storage.recordChannelObservation({
    obsId: 'obs_01',
    sessionId: 'sess_dm_alice',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    personId: 'person_alice',
    thetaHash: snap.thetaHash,
    missingnessClass: 'OPEN_OBSERVED',
    outcomeCode: 'DELIVERED_OK',
    vetoLayer: 'none',
    attackOnsetToCutoffSec: null,
    occurredAt: nowIso,
    notesJson: '{}',
  });
}

test('CompanionApiServer serves live endpoints, enforces Bearer auth, runs atomic mutations, and serves static SPA', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'psyche-api-test-'));
  const staticDir = join(tmp, 'webui-dist');
  mkdirSync(staticDir, { recursive: true });
  writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>psyche-core webui</title>');
  writeFileSync(join(staticDir, 'app.js'), 'console.log("ok");');

  const baseCfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime(
    {
      ...baseCfg,
      roleId: 'psyche',
      sidecar: { ...baseCfg.sidecar, enabled: false },
    },
    {
      workerExecutor: async (ticket, { reportProgress }) => {
        reportProgress(50, 'running test worker');
        return {
          resultSummary: `Completed ${ticket.title}`,
          reasoningTokens: 420,
          outputTokens: 120,
          provider: 'mock-worker',
          model: 'deepseek-reasoner',
        };
      },
    },
  );
  seedRuntime(runtime);

  const server = new CompanionApiServer(runtime, {
    host: '127.0.0.1',
    port: 0,
    authToken: 'test-secret-token',
    staticDir,
  });

  try {
    const info = await server.start();
    assert.ok(info.port > 0);
    assert.equal(info.authRequired, true);

    // 1. Public health check & static SPA hosting
    const healthRes = await fetch(`${info.url}/api/companion/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.status, 'ok');
    assert.equal(health.authRequired, true);
    assert.equal(health.guardrailMode, 'suspended_research');

    const htmlRes = await fetch(`${info.url}/`);
    assert.equal(htmlRes.status, 200);
    assert.match(await htmlRes.text(), /psyche-core webui/);

    const spaFallback = await fetch(`${info.url}/tickets/live`);
    assert.equal(spaFallback.status, 200);
    assert.match(await spaFallback.text(), /psyche-core webui/);

    // 2. Auth enforcement on protected API routes
    const unauth = await fetch(`${info.url}/api/companion/memories`);
    assert.equal(unauth.status, 401);

    const authHeaders = {
      Authorization: 'Bearer test-secret-token',
      'Content-Type': 'application/json',
    };

    // 3. Overview & Memories
    const overviewRes = await fetch(`${info.url}/api/companion/overview?roleId=psyche`, {
      headers: authHeaders,
    });
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as Record<string, any>;
    assert.equal(overview.memories.length, 2);
    assert.equal(overview.conflicts.length, 1);
    assert.equal(overview.governanceSnapshots.length, 1);
    assert.equal(overview.evolution.constraints.length, 1);
    assert.ok(overview.snaGraph.nodes.length >= 2);
    assert.deepEqual(overview.snaGraph.peerRooms, []);
    runtime.ensureImScopeBound('summary-session', { channel:'qq', conversationType:'group',
      senderId:'peerA', chatId:'summary-room', botId:'bot' }, new Date().toISOString());
    assert.ok(runtime.createBridgeService().recordGroupInteraction?.({
      sessionId:'summary-session', botId:'bot', chatId:'summary-room', eventId:'secret-event',
      atMs:Date.now(), sender:{id:'peerA',name:'甲'}, targets:[{id:'peerB',name:'乙',kind:'reply'}],
    }));
    const role = runtime.resolver.resolve('summary-session').roleId;
    const peerUrl = info.url + '/api/companion/overview?roleId=' + encodeURIComponent(role);
    assert.equal((await fetch(peerUrl)).status,401);
    const peers = (await (await fetch(peerUrl,{headers:authHeaders})).json() as any).snaGraph.peerRooms;
    assert.equal(peers[0].links[0].replies,1);
    assert.doesNotMatch(JSON.stringify(peers),/secret-event|peerA|peerB|summary-session/);
    const elsewhere = await fetch(peerUrl+'&audienceId=im:qq:group:other',{headers:authHeaders});
    assert.deepEqual((await elsewhere.json() as any).snaGraph.peerRooms,[]);

    // Coexistence closes this edge without undoing a separate archive decision.
    const db = runtime.storage.connection;
    db.prepare("INSERT INTO recall_edges(src_handle,dst_handle,edge_type,weight,valid_at) VALUES(?,?,'conflicts_with',0.85,?)")
      .run('mem/mem_new_coffee', 'mem/mem_old_tea', new Date().toISOString());
    const resolve = (decision: string) => fetch(`${info.url}/api/companion/conflicts/cnf_drink_01/resolve`, {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ decision }),
    });
    const liveConflicts = () => db.prepare("SELECT 1 FROM recall_edges WHERE edge_type='conflicts_with' AND invalid_at IS NULL").get();
    runtime.storage.living.archiveMemory('mem_old_tea', 'operator', new Date().toISOString());
    assert.equal((await resolve('both_valid')).status, 200);
    assert.equal(runtime.storage.getMemoryById('mem_old_tea')?.status, 'aged');
    assert.equal(runtime.storage.getMemoryById('mem_new_coffee')?.status, 'active');
    assert.equal(liveConflicts(), undefined);
    assert.equal((await resolve('pending')).status, 200);
    assert.ok(liveConflicts());
    runtime.storage.living.restoreArchivedMemory('mem_old_tea', new Date().toISOString());
    // 4. Transactional conflict adjudication (`approved` supersedes old memory + weaves edge)
    const adjRes = await fetch(`${info.url}/api/companion/conflicts/cnf_drink_01/resolve`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ decision: 'approved', decidedBy: 'test_operator' }),
    });
    assert.equal(adjRes.status, 200);
    const adj = (await adjRes.json()) as Record<string, unknown>;
    assert.equal(adj.status, 'approved');
    const oldMem = runtime.storage.getMemoryById('mem_old_tea');
    assert.equal(oldMem?.status, 'aged');
    assert.equal(oldMem?.superseded_by, 'mem_new_coffee');

    // 5. Evolution manual promote
    const promoRes = await fetch(`${info.url}/api/companion/evolution/cst_gen1_01/status`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ status: 'ACTIVE' }),
    });
    assert.equal(promoRes.status, 200);
    const promo = (await promoRes.json()) as Record<string, unknown>;
    assert.equal(promo.status, 'ACTIVE');

    // 6. Context JSONL inspection
    const ctxRes = await fetch(`${info.url}/api/companion/context/inspect`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sessionId: 'sess_inspect_01',
        events: [
          {
            seq: 1,
            type: 'request/header',
            data: {
              header: {
                system: '# Companion Core Persona (L0 — Frozen)\nFrozen L0 test\n<!-- /companion-l0 -->',
                tools: [{ name: 'recall_read', description: 'Read memory handle' }],
              },
            },
          },
          {
            seq: 2,
            type: 'user/message',
            surfaceOp: 'append',
            data: { content: [{ type: 'text', text: 'hello world from live test' }] },
          },
        ],
      }),
    });
    assert.equal(ctxRes.status, 200);
    const ctxReport = (await ctxRes.json()) as Record<string, any>;
    assert.equal(ctxReport.sessionId, 'sess_inspect_01');
    assert.ok(ctxReport.totals.activeContextTokens > 0);

    // 7. Engineering Tickets dispatch -> flush -> completed + telemetry recorded
    const dispatchRes = await fetch(`${info.url}/api/companion/tickets`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        roleId: 'psyche',
        audienceId: 'aud_dm_alice',
        sessionId: 'sess_dm_alice',
        title: 'Refactor graph indexer',
        brief: 'Implement incremental edge weight updates.',
        taskKind: 'coding',
        reasoningEffort: 'high',
      }),
    });
    assert.equal(dispatchRes.status, 201);
    const createdTicket = (await dispatchRes.json()) as Record<string, any>;
    assert.equal(createdTicket.status, 'QUEUED');

    const flushRes = await fetch(`${info.url}/api/companion/tickets/flush?roleId=psyche`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(flushRes.status, 200);
    const flushed = (await flushRes.json()) as Record<string, any>;
    assert.equal(flushed.processed, 1);
    assert.equal(flushed.tickets[0].status, 'COMPLETED');
    assert.equal(flushed.tickets[0].workerReasoningTokens, 420);

    // 8. Live `.volatile()` config PATCH + 5-layer override
    const cfgPatchRes = await fetch(`${info.url}/api/companion/config?roleId=psyche`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        guardrailMode: 'compliant_guarded',
        decisionBackend: 'rule_only',
        decisionGroupThreshold: 0.72,
        reasoningEffort: 'medium',
        highThinkingMaxTokensFloor: 12288,
        layerKind: 'role',
        roleId: 'psyche',
        layerPatch: {
          routing: {
            decision: { provider: 'dsh', model: 'qwen-0.6b', disableThinking: true, maxTokens: 48 },
          },
        },
      }),
    });
    assert.equal(cfgPatchRes.status, 200);
    const updatedCfg = (await cfgPatchRes.json()) as Record<string, any>;
    assert.equal(updatedCfg.experiment.guardrailMode, 'compliant_guarded');
    assert.equal(updatedCfg.experiment.decisionBackend, 'rule_only');
    assert.equal(updatedCfg.experiment.decisionGroupThreshold, 0.72);
    assert.equal(updatedCfg.effective.routing.decision.model, 'qwen-0.6b');

    // 9. Clean stop releases port
    await server.stop();
    assert.equal(server.isRunning, false);
    await assert.rejects(() => fetch(`${info.url}/api/companion/health`));
  } finally {
    await server.stop();
    await runtime.closeAsync();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('mountCompanionLab starts optional apiServer on boot and releases TCP port cleanly on ctx.effect teardown', async () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  const fakeCtx = {
    on: () => () => {},
    effect: (fn: () => (() => void) | Promise<void> | void) => {
      const dispose = fn();
      if (typeof dispose === 'function') cleanups.push(dispose);
    },
  };

  const runtime = mountCompanionLab(fakeCtx, {
    dbPath: ':memory:',
    roleId: 'psyche-lifecycle',
    sidecar: { enabled: false },
    apiServer: { enabled: true, host: '127.0.0.1', port: 0 },
  });

  try {
    const info = await runtime.ensureApiServerStarted();
    assert.ok(info);
    assert.ok(info.port > 0);
    assert.ok(info.staticDir);

    const healthRes = await fetch(`${info.url}/api/companion/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.defaultRoleId, 'psyche-lifecycle');
    assert.equal(health.staticReady, true);

    const webuiRes = await fetch(`${info.url}/`);
    assert.equal(webuiRes.status, 200);
    assert.match(await webuiRes.text(), /<!doctype html>/i);

    // Simulate Cordis plugin unload via ctx.effect cleanup
    for (const fn of cleanups) {
      await fn();
    }

    assert.equal(runtime.apiServer, null);
    await assert.rejects(() => fetch(`${info.url}/api/companion/health`));
  } finally {
    await runtime.closeAsync();
  }
});

test('CompanionApiServer exposes LivingMemory v2 atoms, archive/restore, sources, profiles, traces, decay & Louvain SNA', async () => {
  const baseCfg = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({
    ...baseCfg,
    roleId: 'psyche',
    sidecar: { ...baseCfg.sidecar, enabled: false },
  });
  seedRuntime(runtime);

  const nowIso = '2026-12-02T01:10:00.000Z';
  runtime.storage.living.insertFactAtom({
    atomId: 'atm_api_01',
    parentMemId: 'mem_old_tea',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    visibility: 'private_only',
    ownerPersonId: 'person_alice',
    atomType: 'planned',
    content: 'Expired test plan atom',
    ttlDays: 1,
    expiresAt: '2026-12-01T00:00:00.000Z',
    nowIso: '2026-11-30T00:00:00.000Z',
  });
  runtime.storage.living.saveMemorySource({
    memId: 'mem_old_tea',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    visibility: 'private_only',
    sessionId: 'sess_dm_alice',
    messages: [{ role: 'user', speaker: 'Alice', text: 'I love oolong tea late at night.' }],
    nowIso,
  });
  const profRes = runtime.profiles.applyUpdates({
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    personId: 'person_alice',
    nowIso,
    updates: [
      {
        section: 'preferences',
        field: 'tea',
        value: 'oolong',
        operation: 'append',
        evidence: ['mem_old_tea'],
        confidence: 0.4, // queued in pending for review
      },
    ],
  });
  runtime.storage.living.recordRecallTrace({
    sessionId: 'sess_dm_alice',
    roleId: 'psyche',
    audienceId: 'aud_dm_alice',
    queryText: 'oolong tea',
    agentic: true,
    intent: 'factual',
    docWeight: 0.8,
    graphWeight: 0.2,
    injectedIds: ['mem_old_tea'],
    totalMs: 4.2,
    createdAt: nowIso,
  });

  const server = new CompanionApiServer(runtime, { host: '127.0.0.1', port: 0 });
  try {
    const info = await server.start();

    // 1. Atoms list & 3-stage lifecycle maintenance
    const atomsRes = await fetch(`${info.url}/api/companion/atoms?roleId=psyche`);
    assert.equal(atomsRes.status, 200);
    const atoms = (await atomsRes.json()) as Array<Record<string, unknown>>;
    assert.equal(atoms.length, 1);

    const maintRes = await fetch(`${info.url}/api/companion/atoms/maintain`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nowIso }),
    });
    assert.equal(maintRes.status, 200);
    const maint = (await maintRes.json()) as { result: { expired: number }; atoms: Array<{ status: string }> };
    assert.equal(maint.result.expired, 1);
    assert.equal(maint.atoms[0].status, 'expired');

    // 2. Archive / Restore memory + Raw sources endpoint
    const srcRes = await fetch(`${info.url}/api/companion/memories/mem_old_tea/sources`);
    assert.equal(srcRes.status, 200);
    const sources = (await srcRes.json()) as Array<{ rawText: string }>;
    assert.equal(sources.length, 1);
    assert.match(sources[0].rawText, /oolong tea/);

    const archRes = await fetch(`${info.url}/api/companion/memories/mem_old_tea/archive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'api_test' }),
    });
    assert.equal(archRes.status, 200);
    assert.equal(((await archRes.json()) as { memory: { status: string } }).memory.status, 'aged');

    const restRes = await fetch(`${info.url}/api/companion/memories/mem_old_tea/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(restRes.status, 200);
    assert.equal(((await restRes.json()) as { memory: { status: string } }).memory.status, 'active');

    // 3. Profiles + Pending approval + History
    const decRes = await fetch(
      `${info.url}/api/companion/profiles/${encodeURIComponent(profRes.profile.profileId)}/pending/0/decide`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'approve' }),
      },
    );
    assert.equal(decRes.status, 200);
    const updatedProfile = (await decRes.json()) as { version: number; pending: unknown[] };
    assert.equal(updatedProfile.version, 2);
    assert.equal(updatedProfile.pending.length, 0);

    const histRes = await fetch(
      `${info.url}/api/companion/profiles/${encodeURIComponent(profRes.profile.profileId)}/history`,
    );
    assert.equal(histRes.status, 200);
    assert.equal(((await histRes.json()) as unknown[]).length, 2);

    // 4. Recall traces, decay catchup, Louvain SNA & v2 volatile knobs
    const trRes = await fetch(`${info.url}/api/companion/recall-traces?roleId=psyche`);
    assert.equal(trRes.status, 200);
    assert.equal(((await trRes.json()) as unknown[]).length, 1);

    const decayRes = await fetch(`${info.url}/api/companion/maintenance/decay`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nowIso, forceDays: 2 }),
    });
    assert.equal(decayRes.status, 200);
    const decayOut = (await decayRes.json()) as { decay: { missedDays: number } };
    assert.equal(decayOut.decay.missedDays, 2);

    const snaRes = await fetch(`${info.url}/api/companion/sna?roleId=psyche`);
    assert.equal(snaRes.status, 200);
    const sna = (await snaRes.json()) as { meta: { communityCount: number }; nodes: Array<{ community: number }> };
    assert.ok(sna.meta.communityCount >= 1);
    assert.equal(typeof sna.nodes[0].community, 'number');

    const cfgRes = await fetch(`${info.url}/api/companion/config?roleId=psyche`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channelMemoryEnabled: true,
        minUserSlots: 2,
        minChannelSlots: 2,
        mmrLambda: 0.65,
        dynamicRouteWeighting: false,
        recallTraceEnabled: true,
      }),
    });
    assert.equal(cfgRes.status, 200);
    const cfgOut = (await cfgRes.json()) as { experiment: Record<string, unknown> };
    assert.equal(cfgOut.experiment.channelMemoryEnabled, true);
    assert.equal(cfgOut.experiment.minChannelSlots, 2);
    assert.equal(cfgOut.experiment.mmrLambda, 0.65);
    assert.equal(cfgOut.experiment.dynamicRouteWeighting, false);
  } finally {
    await server.stop();
    await runtime.closeAsync();
  }
});
