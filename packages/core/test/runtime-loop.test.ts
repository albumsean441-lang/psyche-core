import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EvolutionWindowMetrics } from '../../protocol/src/index.ts';
import { SidecarProcessManager, resolveDefaultPythonBin } from '../../sidecar-client/src/index.ts';
import {
  CompanionLabRuntime,
  InputDebouncer,
  computeQuietWindowMs,
  defaultCompanionLabConfig,
} from '../src/index.ts';

const PYTHON_BIN = resolveDefaultPythonBin();
const PYTHON_ROOT = fileURLToPath(new URL('../../../python', import.meta.url));

function baseMetrics(overrides: Partial<EvolutionWindowMetrics> = {}): EvolutionWindowMetrics {
  return {
    maintenance: 0.65,
    engagementDepth: 0.5,
    criterionAlignment: 0.6,
    adverseHostility: 0.05,
    styleTelemetry: {
      windowSize: 10,
      quirkRate: 0.14,
      targetQuirkRate: 0.14,
      meanChars: 28,
      stdChars: 10,
      questionEndingRate: 0.2,
      openingNgramRepeatRate: 0.1,
    },
    pKMean: 0.1,
    pKMax: 0.2,
    kActiveRate: 0.05,
    topAttributionTarget: null,
    exitIntentCount: 0,
    interjectionWeight: 0.7,
    acknowledgedCount: 2,
    ignoredCount: 0,
    refusalCount: 0,
    floodTriggerCount: 0,
    symbolicCompetitionMean: 0.1,
    playfulBanterCount: 0,
    ...overrides,
  };
}

describe('Minimal Runtime Loop: Debounce, 0ms Fast Gate & Idle Evolution', () => {
  let tmpDir: string;
  let procMgr: SidecarProcessManager;

  before(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-runtime-loop-'));
    procMgr = new SidecarProcessManager();
    await procMgr.start({
      pythonBin: PYTHON_BIN,
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
      authToken: 'tok-loop',
    });
  });

  after(() => {
    procMgr.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('merges burst messages adaptively with InputDebouncer using virtual timers', async () => {
    let clock = 1000;
    const pending: Array<() => void> = [];
    const debouncer = new InputDebouncer(
      { enabled: true, minMs: 1500, maxMs: 4000, totalCeilingMs: 8000 },
      {
        nowMs: () => clock,
        scheduler: {
          setTimer(cb) {
            pending.push(cb);
            return pending.length - 1;
          },
          clearTimer() {
            // manual queue flush controls simulation
          },
        },
      },
    );

    const shortQuiet = computeQuietWindowMs('等等，', {
      enabled: true,
      minMs: 1500,
      maxMs: 4000,
      totalCeilingMs: 8000,
      maxMergedChars: 8000,
    });
    const longQuiet = computeQuietWindowMs('我现在已经把开题报告第三章写完了，你帮我看一眼结构行不行？', {
      enabled: true,
      minMs: 1500,
      maxMs: 4000,
      totalCeilingMs: 8000,
      maxMergedChars: 8000,
    });
    assert.ok(shortQuiet > longQuiet);

    const p1 = debouncer.push({ key: 'dm:a', speakerId: 'u1', text: '等等，' });
    clock += 500;
    const p2 = debouncer.push({ key: 'dm:a', speakerId: 'u1', text: '我刚刚忘记把报错贴上了！' });
    const latestTimer = pending.at(-1)!;
    clock += 2000;
    latestTimer();

    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1, null);
    assert.ok(r2 !== null);
    assert.equal(r2.parts.length, 2);
    assert.ok(r2.mergedText.includes('我刚刚忘记把报错贴上了！'));
  });

  it('enforces private closing anti-loop, group flood circuit-breaker & interjection ledger at 0ms', async () => {
    const dbPath = join(tmpDir, 'gate.sqlite3');
    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = new CompanionLabRuntime({
      ...cfg,
      sidecar: { enabled: true, url: procMgr.url, authToken: 'tok-loop', budgetMs: 2000 },
    });
    try {

    const nowIso = '2026-12-01T00:00:00Z';
    runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: nowIso, updatedAt: nowIso });
    runtime.storage.upsertPerson({ personId: 'per_u', privacyHash: 'h_u', canonicalName: 'User', profileJson: '{}', createdAt: nowIso, updatedAt: nowIso });
    runtime.storage.upsertAudience({ audienceId: 'aud_grp', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:1', addressRulesJson: '{}', createdAt: nowIso });

    // 1. Private closing anti-loop
    const t0 = Date.parse(nowIso);
    const open = runtime.fastGate.evaluatePrivateClosingGate({ sessionId: 'dm1', userText: '晚安啦', nowMs: t0 });
    assert.equal(open.allow, true);
    runtime.fastGate.recordPrivateTurnResult({ sessionId: 'dm1', userText: '晚安啦', agentText: '晚安，早点休息。', nowMs: t0 + 1000 });
    const blockedLoop = runtime.fastGate.evaluatePrivateClosingGate({ sessionId: 'dm1', userText: '嗯嗯', nowMs: t0 + 5000 });
    assert.equal(blockedLoop.allow, false);
    assert.equal(blockedLoop.outcomeCode, 'VOLUNTARY_SILENCE_CLOSING');

    // Explicit exit intent must NEVER be swallowed by closing guard
    const exit = runtime.fastGate.evaluatePrivateClosingGate({ sessionId: 'dm1', userText: '不聊了我要卸载你', nowMs: t0 + 6000 });
    assert.equal(exit.allow, true);

    // 2. Group high-intensity breaker + mention bypass + interjection feedback ledger
    const baseMs = Date.parse('2026-12-01T01:00:00Z');
    for (let i = 0; i < 8; i += 1) {
      runtime.fastGate.recordGroupDeliveredReply({
        roleId: 'psyche',
        audienceId: 'aud_grp',
        actKind: i === 0 ? 'interjection' : 'direct_reply',
        speakerPersonId: 'per_u',
        nowMs: baseMs + i * 5000,
      });
    }
    const flooded = runtime.fastGate.evaluateGroupGate({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      speakerPersonId: 'per_u',
      text: '谁懂啊怎么又报错了',
      directMentioned: false,
      quotedReplyToRole: false,
      nowMs: baseMs + 45000,
    });
    assert.equal(flooded.allow, false);
    assert.equal(flooded.floodTriggered, true);

    const mentionBypass = runtime.fastGate.evaluateGroupGate({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      speakerPersonId: 'per_u',
      text: '@Psyche 看一下这行',
      directMentioned: true,
      quotedReplyToRole: false,
      nowMs: baseMs + 26000,
    });
    assert.equal(mentionBypass.allow, true);
    assert.ok(mentionBypass.ledgerWeight > 0.7);

    // Refusal lowers ledger weight sharply
    const refused = runtime.fastGate.evaluateGroupGate({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      speakerPersonId: 'per_u',
      text: '别插嘴谢谢',
      directMentioned: true,
      quotedReplyToRole: false,
      nowMs: baseMs + 30000,
    });
    assert.equal(refused.allow, false);
    assert.ok(refused.ledgerWeight < mentionBypass.ledgerWeight);
    } finally {
      runtime.close();
    }
  });

  it('wires L0 compile-lock + idle Extract-Before-Fold + prompt.evolve observe/auto into governance snapshots', async () => {
    const dbPath = join(tmpDir, 'idle.sqlite3');
    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = new CompanionLabRuntime({
      ...cfg,
      sidecar: { enabled: true, url: procMgr.url, authToken: 'tok-loop', budgetMs: 2000 },
    });
    try {

    const nowIso = '2026-12-01T02:00:00Z';
    runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: nowIso, updatedAt: nowIso });
    runtime.storage.upsertPerson({ personId: 'per_u', privacyHash: 'h_u2', canonicalName: 'UserB', profileJson: '{}', createdAt: nowIso, updatedAt: nowIso });
    runtime.storage.upsertAudience({ audienceId: 'aud_grp', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:2', addressRulesJson: '{}', createdAt: nowIso });

    const locked = await runtime.compileAndLockL0({
      input: { roleId: 'psyche', displayName: 'Psyche', briefSeed: '毒舌但可靠的实验室搭子。' },
      nowIso,
    });
    assert.equal(locked.revision.rev, 1);

    // Run 1 (observe): proposes candidate for public_symbolic_tension without activating
    runtime.updateVolatileExperiment({ evolutionMode: 'observe' });
    const thetaTemplate = {
      audienceKind: 'group',
      portIsolation: 'strict',
      toolsHash: 'tools_v1',
      entryTier: 'sandbox',
      quotaPoolMode: 'isolated_per_person' as const,
      quotaCeilingTokens: 50000,
      quotaResetCron: '0 0 * * *',
      rateLimitRpm: 30,
      rateLimitTpm: 60000,
      retentionMode: 'persistent_auditable_log' as const,
      modelLineage: { provider: 'mock', modelId: 'deepseek-chat', pinnedSnapshot: 'v1', reasoningEffort: null },
      governanceLineage: {
        l0Rev: 1,
        l0Hash: locked.revision.l0Hash,
        refusalPolicyVer: 'v1',
        healthCutoffVer: 'v1',
        compactionPolicyVer: 'v1',
        transparencyLevel: 'reactive_honest' as const,
      },
    };

    const r1 = await runtime.runIdleMaintenance({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      personId: 'per_u',
      fieldType: 'public_group',
      nowIso,
      traceId: 'trace-evo-1',
      windowMetrics: baseMetrics({ symbolicCompetitionMean: 0.45, adverseHostility: 0.2 }),
      thetaTemplate,
    });
    assert.ok(r1.evolution.diagnosedDeficits.includes('public_symbolic_tension'));
    assert.equal(runtime.storage.listEvolvedConstraints('psyche', 'aud_grp', ['ACTIVE']).length, 0);
    assert.ok(r1.thetaHash !== null);

    // Run 2 (auto): criterionAlignment improves & tension drops -> promotes proposed constraint into ACTIVE & updates governance snapshot
    runtime.updateVolatileExperiment({ evolutionMode: 'auto' });
    const r2 = await runtime.runIdleMaintenance({
      roleId: 'psyche',
      audienceId: 'aud_grp',
      personId: 'per_u',
      fieldType: 'public_group',
      nowIso: '2026-12-01T02:20:00Z',
      traceId: 'trace-evo-2',
      windowMetrics: baseMetrics({
        symbolicCompetitionMean: 0.1,
        adverseHostility: 0.02,
        pKMean: 0.03,
        criterionAlignment: 0.72,
      }),
      baselineMetrics: baseMetrics({ symbolicCompetitionMean: 0.45, adverseHostility: 0.2 }),
      thetaTemplate,
    });
    assert.ok(r2.evolution.promotedIds.length >= 1);
    assert.ok(runtime.storage.listEvolvedConstraints('psyche', 'aud_grp', ['ACTIVE']).length >= 1);
    assert.notEqual(r2.thetaHash, r1.thetaHash);

    const cycleCount = (runtime.storage.connection.prepare('SELECT COUNT(*) AS c FROM evolution_cycles').get() as { c: number }).c;
    assert.equal(cycleCount, 2);
    } finally {
      runtime.close();
    }
  });
});
