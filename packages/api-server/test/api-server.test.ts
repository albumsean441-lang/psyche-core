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
