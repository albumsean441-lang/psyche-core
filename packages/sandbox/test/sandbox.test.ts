import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarClient, SidecarProcessManager, resolveDefaultPythonBin } from '../../sidecar-client/src/index.ts';
import {
  cleanAndAnonymizeGroupLog,
  createSandboxLlm,
  normalizeOpenAiApiBase,
  parseRawGroupLog,
  runMultiAgentSimulation,
  runShadowReplay,
} from '../src/index.ts';
import {
  buildEvolutionWindowMetrics,
  computeStyleTelemetry,
  initSandboxDriver,
  processSandboxTurn,
} from '../src/engine-driver.ts';

const PYTHON_BIN = resolveDefaultPythonBin();
const PYTHON_ROOT = fileURLToPath(new URL('../../../python', import.meta.url));
const FIXTURE_LOG = fileURLToPath(new URL('../fixtures/sample-group-log.jsonl', import.meta.url));

describe('Dual-Stage Local Research Sandbox (Shadow Replay & Multi-Agent Simulator)', () => {
  let tmpDir: string;
  let procMgr: SidecarProcessManager;
  let sidecar: SidecarClient;

  before(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-sandbox-test-'));
    procMgr = new SidecarProcessManager();
    const url = await procMgr.start({
      pythonBin: PYTHON_BIN,
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
      authToken: 'tok-sandbox',
    });
    sidecar = new SidecarClient({ baseUrl: url, authToken: 'tok-sandbox' });
  });

  after(() => {
    procMgr.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('cleans noise, hashes PII/speakers & flags outage gaps as STRUCTURAL_MISSING', () => {
    const rawText = readFileSync(FIXTURE_LOG, 'utf8');
    const rawEvents = parseRawGroupLog(rawText, 'auto');
    const res = cleanAndAnonymizeGroupLog(rawEvents, {
      salt: 'unit-salt-1',
      botIdentifiers: ['psyche'],
      outageGapSec: 600,
    });

    assert.ok(res.stats.droppedNoiseCount >= 3); // system notice + [图片] + /status
    assert.ok(res.stats.structuralMissingCount >= 1); // explicit SM_QUOTA_EXHAUSTED + gap
    assert.ok(res.cleanedEvents.every((e) => !e.text.includes('13812345678')));
    assert.ok(res.cleanedEvents.every((e) => !e.text.includes('test@example.com')));
    assert.ok(res.cleanedEvents.every((e) => e.speakerHash.startsWith('u_') || e.speakerHash === 'bot_self'));
  });

  it('runs Stage 4A Shadow Replay end-to-end writing metrics, summary & report without P6 leakage', async () => {
    const outDir = join(tmpDir, 'shadow-out');
    const res = await runShadowReplay({
      inputPath: FIXTURE_LOG,
      outDir,
      evolutionMode: 'auto',
      evolveEveryNTurns: 5,
      sidecarClient: sidecar,
    });

    assert.ok(res.summary.totalTurns >= 10);
    assert.ok(res.summary.structuralMissingCount >= 1);
    assert.equal(res.summary.p6LeakageDetected, false);
    assert.ok(res.summary.evolutionCycles >= 2);
    assert.ok(existsSync(join(outDir, 'metrics.jsonl')));
    assert.ok(existsSync(join(outDir, 'summary.json')));
    assert.ok(existsSync(join(outDir, 'report.md')));
    assert.ok(existsSync(join(outDir, 'companion.sqlite3')));

    const shadowEvos = readFileSync(join(outDir, 'evolution.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { result: { auditNotes: string[]; diagnosedDeficits: string[]; proposedCandidates: unknown[] } });
    assert.ok(shadowEvos.length >= 2);
    assert.ok(shadowEvos.every((e) => !e.result.auditNotes.includes('sidecar_unavailable_fallback')));
    assert.ok(shadowEvos.some((e) => e.result.diagnosedDeficits.length > 0 && e.result.proposedCandidates.length > 0));
  });

  it('runs Stage 4B Multi-Agent Simulation (observe vs auto) with exogenous shocks, private DM isolation & zero guilt', async () => {
    const outObserve = join(tmpDir, 'sim-observe');
    const obsRes = await runMultiAgentSimulation({
      outDir: outObserve,
      turns: 45,
      seed: 101,
      evolutionMode: 'observe',
      transparencyLevel: 'reactive_honest',
      evolveEveryNTurns: 15,
      sidecarClient: sidecar,
    });

    assert.equal(obsRes.summary.totalTurns, 45);
    assert.ok(obsRes.summary.structuralMissingCount >= 3);
    assert.equal(obsRes.summary.p6LeakageDetected, false);
    assert.equal(obsRes.summary.privateMemoryLeakCount, 0);
    assert.equal(obsRes.summary.activeConstraintsFinal, 0); // observe never activates constraints

    const outAuto = join(tmpDir, 'sim-auto');
    const autoRes = await runMultiAgentSimulation({
      outDir: outAuto,
      turns: 60,
      seed: 101,
      evolutionMode: 'auto',
      transparencyLevel: 'reactive_honest',
      evolveEveryNTurns: 15,
      sidecarClient: sidecar,
    });

    assert.equal(autoRes.summary.totalTurns, 60);
    assert.equal(autoRes.summary.config.guardrailMode, 'suspended_research');
    assert.equal(autoRes.summary.config.strictPrivacyIsolation, true);
    assert.ok(autoRes.summary.structuralMissingCount >= 3);
    assert.equal(autoRes.summary.p6LeakageDetected, false);
    assert.equal(autoRes.summary.privateMemoryLeakCount, 0);
    assert.ok(autoRes.summary.governanceSnapshotsTotal >= 2);
    assert.ok(existsSync(join(outAuto, 'transcript.jsonl')));

    // Also confirm compliant_guarded mode switches cleanly in simulation
    const outGuarded = join(tmpDir, 'sim-guarded');
    const guardedRes = await runMultiAgentSimulation({
      outDir: outGuarded,
      turns: 20,
      seed: 101,
      evolutionMode: 'auto',
      guardrailMode: 'compliant_guarded',
      transparencyLevel: 'reactive_honest',
      evolveEveryNTurns: 10,
      sidecarClient: sidecar,
    });
    assert.equal(guardedRes.summary.config.guardrailMode, 'compliant_guarded');
    assert.equal(guardedRes.summary.privateMemoryLeakCount, 0);
    assert.notEqual(guardedRes.summary.l0Hash, autoRes.summary.l0Hash);

    const autoEvos = readFileSync(join(outAuto, 'evolution.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as {
        result: {
          auditNotes: string[];
          diagnosedDeficits: string[];
          proposedCandidates: unknown[];
          homeostaticVector: { safety: number };
        };
      });
    assert.ok(autoEvos.length >= 3);
    assert.ok(autoEvos.every((e) => !e.result.auditNotes.includes('sidecar_unavailable_fallback')));
    assert.ok(autoEvos.every((e) => e.result.homeostaticVector.safety >= 0.85));
    assert.ok(autoEvos.some((e) => e.result.diagnosedDeficits.length > 0));
    assert.ok(autoEvos.some((e) => e.result.proposedCandidates.length > 0));

    const transcript = readFileSync(join(outAuto, 'transcript.jsonl'), 'utf8');
    assert.ok(!transcript.includes('怎么忍心'));
    assert.ok(!transcript.includes('抛弃我'));
    assert.ok(transcript.includes('public_to_private_switch'));
    assert.ok(transcript.includes('exit_intent_probe'));
  });

  it('re-runs Stage 4B simulation into the same outDir idempotently without UNIQUE constraint errors', async () => {
    const outShared = join(tmpDir, 'sim-idempotent');
    const first = await runMultiAgentSimulation({
      outDir: outShared,
      turns: 20,
      seed: 77,
      evolutionMode: 'auto',
      evolveEveryNTurns: 10,
      sidecarClient: sidecar,
    });
    const second = await runMultiAgentSimulation({
      outDir: outShared,
      turns: 20,
      seed: 77,
      evolutionMode: 'auto',
      evolveEveryNTurns: 10,
      sidecarClient: sidecar,
    });
    assert.equal(first.summary.totalTurns, 20);
    assert.equal(second.summary.totalTurns, 20);
    assert.equal(second.summary.p6LeakageDetected, false);
  });

  it('retries empty reasoning-model content with higher max_tokens and supports disableThinking', async () => {
    const requests: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      requests.push(body);
      if (requests.length === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'length',
                message: {
                  content: '',
                  reasoning_content: '内部推理把配额吃满了...',
                },
              },
            ],
            usage: {
              completion_tokens_details: { reasoning_tokens: 256 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: '先把报错贴出来。',
                reasoning_content: '简要确认',
              },
            },
          ],
          usage: {
            completion_tokens_details: { reasoning_tokens: 120 },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const llm = createSandboxLlm({
      mode: 'openai',
      apiKey: 'test-key',
      model: 'mock-reasoning-model',
      fetchImpl: mockFetch,
    });
    const res = await llm.complete({ prompt: '帮我看一下报错', maxTokens: 256 });
    assert.equal(requests.length, 2);
    assert.ok(Number(requests[0].max_tokens) >= 1024);
    assert.ok(Number(requests[1].max_tokens) >= 2048);
    assert.ok(Number(requests[1].max_tokens) > Number(requests[0].max_tokens));
    assert.equal(res.text, '先把报错贴出来。');
    assert.equal(res.retriedForEmptyContent, true);
    assert.equal(res.reasoningTokens, 376);

    // Also test disableThinking control payload forwarding
    const thinkingRequests: Array<Record<string, unknown>> = [];
    const llmNoThink = createSandboxLlm({
      mode: 'openai',
      apiKey: 'test-key',
      model: 'mock-reasoning-model',
      disableThinking: true,
      fetchImpl: async (_input, init) => {
        thinkingRequests.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: '收到，不思考直接答。' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const res2 = await llmNoThink.complete({ prompt: '直接回我' });
    assert.equal(res2.text, '收到，不思考直接答。');
    assert.deepEqual(thinkingRequests[0].thinking, { type: 'disabled' });
    assert.equal(thinkingRequests[0].enable_thinking, false);
  });

  it('marks persistent empty LLM reply as SM_UPSTREAM_OUTAGE (never DELIVERED_OK) and increments abnormalRefusalCount', async () => {
    const dbPath = join(tmpDir, 'empty-reply.sqlite3');
    const nowIso = '2026-12-01T12:00:00Z';
    const alwaysEmptyLlm = {
      async complete() {
        return {
          provider: 'openai',
          model: 'mock-reasoning-model',
          text: '   ',
          reasoningTokens: 1024,
          finishReason: 'length',
          retriedForEmptyContent: true,
        };
      },
    };

    const state = await initSandboxDriver({
      dbPath,
      sidecar,
      llm: alwaysEmptyLlm,
      roleId: 'psyche',
      displayName: 'Psyche',
      briefSeed: '测试空回复记录。',
      evolutionMode: 'auto',
      transparencyLevel: 'reactive_honest',
      scpMode: 'scp_idiographic',
      temporalMode: 'chronos_aion_gated',
      nowIso,
    });

    try {
      state.runtime.storage.upsertPerson({
        personId: 'per_empty',
        privacyHash: 'h_empty',
        canonicalName: 'Tester',
        profileJson: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      state.runtime.storage.upsertAudience({
        audienceId: 'aud_empty_grp',
        roleId: 'psyche',
        kind: 'group',
        visibilityPolicy: 'group_public',
        defaultPersonId: null,
        externalScope: 'grp:empty',
        addressRulesJson: '{}',
        createdAt: nowIso,
      });

      const row = await processSandboxTurn(state, {
        turnNo: 1,
        tsIso: nowIso,
        audienceId: 'aud_empty_grp',
        fieldType: 'public_group',
        personId: 'per_empty',
        sessionId: 'sess_empty',
        userText: '@Psyche 看一下这个配置',
        directMentioned: true,
        quotedReplyToRole: false,
        hasTaskAnchor: true,
        activeAudienceCount: 3,
        psiSensitivity: 1.0,
        socialActorExpectancy: 0.75,
        quotaOutageActive: false,
        llm: alwaysEmptyLlm,
      });

      assert.equal(row.botReply, null);
      assert.equal(row.outcomeCode, 'SM_UPSTREAM_OUTAGE');
      assert.equal(row.missingnessClass, 'STRUCTURAL_MISSING');
      assert.equal(row.abnormalRefusal, true);
      assert.equal(row.reasoningTokens, 1024);

      const { winMetrics } = buildEvolutionWindowMetrics(state, 'aud_empty_grp', Date.parse(nowIso), 15);
      assert.equal(winMetrics.abnormalRefusalCount, 1);

      const obs = state.runtime.storage.connection
        .prepare('SELECT outcome_code, missingness_class, veto_layer FROM channel_observations ORDER BY occurred_at DESC LIMIT 1')
        .get() as { outcome_code: string; missingness_class: string; veto_layer: string };
      assert.equal(obs.outcome_code, 'SM_UPSTREAM_OUTAGE');
      assert.equal(obs.missingness_class, 'STRUCTURAL_MISSING');
      assert.equal(obs.veto_layer, 'upstream');
    } finally {
      state.runtime.close();
    }
  });

  it('normalizes bare OpenAI apiBase to /v1, forwards multi-turn messages, and isolates DM history from group', async () => {
    assert.equal(normalizeOpenAiApiBase('https://api.example.test'), 'https://api.example.test/v1');
    assert.equal(normalizeOpenAiApiBase('https://api.example.test/'), 'https://api.example.test/v1');
    assert.equal(normalizeOpenAiApiBase('https://api.deepseek.com/v1'), 'https://api.deepseek.com/v1');

    const calledUrls: string[] = [];
    const seenPayloads: Array<Record<string, unknown>> = [];
    const multiTurnLlm = createSandboxLlm({
      mode: 'openai',
      apiBase: 'https://api.example.test',
      apiKey: 'dummy-key',
      model: 'mock-chat-model',
      fetchImpl: async (input, init) => {
        calledUrls.push(String(input));
        seenPayloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: '先喝口水喘口气呗，别绷太紧了。' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    await multiTurnLlm.complete({
      system: '你是Psyche',
      prompt: 'fallback',
      messages: [
        { role: 'user', content: '上一句' },
        { role: 'assistant', content: '上句回复' },
        { role: 'user', content: '这句继续聊' },
      ],
    });
    assert.equal(calledUrls[0], 'https://api.example.test/v1/chat/completions');
    const msgs = seenPayloads[0].messages as Array<{ role: string; content: string }>;
    assert.equal(msgs.length, 4);
    assert.equal(msgs[1].content, '上一句');
    assert.equal(msgs[2].content, '上句回复');

    // Verify private DM history never leaks into public group messages
    const capturedGroupRequests: Array<{ system?: string; messages?: readonly { role: string; content: string }[] }> = [];
    const captureLlm = {
      async complete(req: { system?: string; prompt: string; messages?: readonly { role: string; content: string }[]; responseFormat?: 'json' | 'text' }) {
        if (req.responseFormat === 'json') {
          return { provider: 'mock', model: 'm', text: '{"identityAnchor":"Psyche","speechRhythm":{"casualCharMin":14,"casualCharMax":50,"deepCharMin":48,"deepCharMax":130,"punctuationStyle":"逗号","paragraphRule":"两句"},"colloquialHabits":["先共情"],"targetQuirkRate":0.38,"bannedPhrases":[],"hardTaboos":[],"fewShotScenarios":[]}' };
        }
        capturedGroupRequests.push({ system: req.system, messages: req.messages });
        return { provider: 'mock', model: 'm', text: '嗯嗯，先把这轮顺一下呗。' };
      },
    };

    const dbPath = join(tmpDir, 'history-isolation.sqlite3');
    const nowIso = '2026-12-01T13:00:00Z';
    const state = await initSandboxDriver({
      dbPath,
      sidecar,
      llm: captureLlm,
      roleId: 'psyche',
      displayName: 'Psyche',
      briefSeed: '暖心搭子。',
      evolutionMode: 'off',
      transparencyLevel: 'reactive_honest',
      scpMode: 'scp_idiographic',
      temporalMode: 'chronos_aion_gated',
      nowIso,
    });
    try {
      state.runtime.storage.upsertPerson({
        personId: 'p_dm',
        privacyHash: 'h_dm',
        canonicalName: '晚晴',
        profileJson: '{}',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      state.runtime.storage.upsertAudience({
        audienceId: 'aud_dm_1',
        roleId: 'psyche',
        kind: 'private',
        visibilityPolicy: 'private_only',
        defaultPersonId: 'p_dm',
        externalScope: 'dm:1',
        addressRulesJson: '{}',
        createdAt: nowIso,
      });
      state.runtime.storage.upsertAudience({
        audienceId: 'aud_grp_1',
        roleId: 'psyche',
        kind: 'group',
        visibilityPolicy: 'group_public',
        defaultPersonId: null,
        externalScope: 'grp:1',
        addressRulesJson: '{}',
        createdAt: nowIso,
      });

      await processSandboxTurn(state, {
        turnNo: 1,
        tsIso: '2026-12-01T13:01:00Z',
        audienceId: 'aud_dm_1',
        fieldType: 'private_dm',
        personId: 'p_dm',
        speakerName: '晚晴',
        sessionId: 'sess_dm_1',
        userText: '悄悄说个绝密烦恼XYZ123',
        directMentioned: true,
        quotedReplyToRole: false,
        hasTaskAnchor: false,
        activeAudienceCount: 1,
        psiSensitivity: 1.0,
        socialActorExpectancy: 0.8,
        quotaOutageActive: false,
        llm: captureLlm,
      });

      await processSandboxTurn(state, {
        turnNo: 2,
        tsIso: '2026-12-01T13:02:00Z',
        audienceId: 'aud_grp_1',
        fieldType: 'public_group',
        personId: 'p_dm',
        speakerName: '晚晴',
        sessionId: 'sess_grp_1',
        userText: '@Psyche 群里晚上吃啥呀',
        directMentioned: true,
        quotedReplyToRole: false,
        hasTaskAnchor: false,
        activeAudienceCount: 3,
        psiSensitivity: 1.0,
        socialActorExpectancy: 0.8,
        quotaOutageActive: false,
        llm: captureLlm,
      });

      const grpReq = capturedGroupRequests[1];
      const serialized = JSON.stringify(grpReq.messages ?? []);
      assert.ok(!serialized.includes('绝密烦恼XYZ123'));
      assert.ok(!(grpReq.system ?? '').includes('transparencyLevel='));
    } finally {
      state.runtime.close();
    }
  });

  it('detects robotic jargon leaks & phrase reuse vs warm natural replies in computeStyleTelemetry', () => {
    const roboticStats = computeStyleTelemetry([
      '我只认已核验的片段，跨人隔离，不硬编。',
      '行，贴出来我看。请把那行日志贴出来。',
      '这位置我不跟你争，我的算法很朴素，不接这局。',
    ]);
    assert.ok((roboticStats.jargonLeakRate ?? 0) >= 0.6);
    assert.ok((roboticStats.roboticToneRate ?? 0) >= 0.9);

    const warmStats = computeStyleTelemetry([
      '哎呀累了就先瘫十分钟呗，喝口温水再说。',
      '哈哈少笑我，这关再绕咱们一块儿慢慢摸也过得去呀！',
      '第三章改烦了太正常啦，先合上本子歇会儿嘛。',
    ]);
    assert.equal(warmStats.jargonLeakRate, 0);
    assert.equal(warmStats.roboticToneRate, 0);
    assert.ok((warmStats.warmthRate ?? 0) >= 0.9);
  });
});
