import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DshLlmLike, LlmTextRequest } from '../../protocol/src/index.ts';
import { computeStyleTelemetry, isHeavyTechnicalPrompt, isHeavyTechnicalReply } from '../../prompt/src/index.ts';
import { SidecarClient, SidecarProcessManager, resolveDefaultPythonBin } from '../../sidecar-client/src/index.ts';
import { createSandboxLlm } from '../../sandbox/src/index.ts';
import {
  CompanionLabRuntime,
  DEFAULT_DEBOUNCE_POLICY,
  DecisionGate,
  apply,
  buildCompanionConfigSchema,
  canTransitionTicket,
  computeSemanticQuietWindowMs,
  createDshLlmBridge,
  defaultCompanionLabConfig,
  resolveCompanionLabConfig,
  resolveReasoningTokenBudget,
  type DshNativeLlmServiceLike,
} from '../src/index.ts';

const PYTHON_BIN = resolveDefaultPythonBin();
const PYTHON_ROOT = fileURLToPath(new URL('../../../python', import.meta.url));

describe('High-Thinking Adaptation, Heavy-Task Style Exemption, Engineering Tickets & 4-Backend DecisionGate', () => {
  let tmpDir: string;
  let procMgr: SidecarProcessManager;
  let sidecar: SidecarClient;

  before(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-pillar123-'));
    procMgr = new SidecarProcessManager();
    const url = await procMgr.start({
      pythonBin: PYTHON_BIN,
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
      authToken: 'tok-p123',
    });
    sidecar = new SidecarClient({ baseUrl: url, authToken: 'tok-p123' });
  });

  after(() => {
    procMgr.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reserves generous max_tokens headroom for high-thinking & heavy tasks while honoring strictTokenCap for DecisionGate', async () => {
    // 1. Token budget math across effort levels
    const highBudget = resolveReasoningTokenBudget({ prompt: '重构架构', reasoningEffort: 'high' });
    assert.ok(highBudget.initialMaxTokens >= 8192);
    assert.ok(highBudget.retryMaxTokens >= 14336);
    assert.equal(highBudget.disableThinking, false);

    const maxBudget = resolveReasoningTokenBudget({ prompt: '数学证明', reasoningEffort: 'max' });
    assert.ok(maxBudget.initialMaxTokens >= 12288);
    assert.ok(maxBudget.retryMaxTokens >= 21504);

    const strictCap = resolveReasoningTokenBudget({
      prompt: 'score',
      maxTokens: 48,
      strictTokenCap: true,
    });
    assert.equal(strictCap.initialMaxTokens, 48);
    assert.equal(strictCap.disableThinking, true);
    assert.equal(strictCap.reasoningEffort, null);

    // 2. DSH native bridge forwards reasoningEffort & escalates retry headroom cleanly
    const seenOpts: Array<Record<string, unknown>> = [];
    const nativeLlm: DshNativeLlmServiceLike = {
      async *stream(opts) {
        seenOpts.push(opts as unknown as Record<string, unknown>);
        if (seenOpts.length === 1) {
          yield { type: 'reasoning-delta', text: 'long chain of thought...' };
          yield { type: 'usage', usage: { inputTokens: 200, outputTokens: 0, reasoningTokens: 4096 } };
          yield { type: 'finish', reason: { kind: 'max-tokens' } };
          return;
        }
        yield { type: 'text-delta', text: '```ts\nexport const ok = true;\n```' };
        yield { type: 'usage', usage: { inputTokens: 200, outputTokens: 24, reasoningTokens: 5120 } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    };
    const bridge = createDshLlmBridge(nativeLlm, {
      resolveRoute: () => ({ provider: 'mock', model: 'thinking-pro' }),
      defaultReasoningEffort: 'high',
      highThinkingMaxTokensFloor: 8192,
    });
    const out = await bridge.complete({ prompt: '请实现一段 TypeScript 代码', heavyTask: true });
    assert.equal(seenOpts.length, 2);
    assert.equal(seenOpts[0].reasoningEffort, 'high');
    assert.ok(Number(seenOpts[0].maxTokens) >= 8192);
    assert.ok(Number(seenOpts[1].maxTokens) >= 14336);
    assert.equal(out.retriedForEmptyContent, true);
  assert.equal(out.usage?.promptTokens,400);
  assert.equal(out.usage?.completionTokens,24);
  assert.equal(out.usage?.reasoningTokens,9216);
    assert.ok((out.reasoningTokens ?? 0) >= 9000);
    assert.ok(out.text.includes('export const ok = true'));

    // 3. OpenAI sandbox adapter forwards reasoning_effort & falls back on 400 unsupported field
    const bodies: Array<Record<string, unknown>> = [];
    const openaiLlm = createSandboxLlm({
      mode: 'openai',
      apiKey: 'dummy',
      model: 'mock-think',
      reasoningEffort: 'high',
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        bodies.push(body);
        if (bodies.length === 1) {
          return new Response('unknown field: reasoning_effort', { status: 400 });
        }
        return new Response(
          JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '完成推导。' } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const res = await openaiLlm.complete({ prompt: '帮我推导这个公式', maxTokens: 512 });
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].reasoning_effort, 'high');
    assert.ok(Number(bodies[0].max_tokens) >= 8192);
    assert.equal(bodies[1].reasoning_effort, undefined);
    assert.equal(res.text, '完成推导。');
  });

  it('exempts code blocks, structured technical lists & long research replies from StyleTelemetry casual penalties', () => {
    const codeReply = [
      '先给你一个最小可复现的 TypeScript 修复版本：',
      '```ts',
      'export function safeParse(raw: string): Record<string, unknown> {',
      '  return JSON.parse(raw) as Record<string, unknown>;',
      '}',
      '```',
      '1. 先检查入参边界是否为空字符串；',
      '2. 再补齐单元测试覆盖异常 JSON 场景。',
    ].join('\n');
    const longAnalysis =
      '### 根因分析与对比\n| 指标 | 基线 | 优化后 |\n| --- | --- | --- |\n| 延迟 | 820ms | 110ms |\n\n1. 首先定位到同步锁竞争导致事件循环阻塞；\n2. 其次在 SQLite WAL 模式下改用批处理事务，吞吐提升约 7 倍，并且彻底消除了连接抖动问题。';
    const casual1 = '先喝口温水歇五分钟呗，别硬熬啦。';
    const casual2 = '哈哈这波稳了呀，晚饭打算吃啥？';

    assert.equal(isHeavyTechnicalReply(codeReply), true);
    assert.equal(isHeavyTechnicalReply(longAnalysis), true);
    assert.equal(isHeavyTechnicalReply(casual1), false);
    assert.equal(isHeavyTechnicalPrompt('帮我写一段 TypeScript 代码排查这个报错'), true);
    assert.equal(isHeavyTechnicalPrompt('今晚吃拉面还是盖饭呀'), false);

    // Pure heavy coding/research window -> zero robotic/jargon penalty & casualWindowSize === 0
    const pureHeavy = computeStyleTelemetry([codeReply, longAnalysis]);
    assert.equal(pureHeavy.technicalTaskRate, 1);
    assert.equal(pureHeavy.exemptedHeavyCount, 2);
    assert.equal(pureHeavy.casualWindowSize, 0);
    assert.equal(pureHeavy.roboticToneRate, 0);
    assert.equal(pureHeavy.jargonLeakRate, 0);

    // Mixed window -> meanChars reflects ONLY the casual replies (~16 chars), never inflated by code blocks!
    const mixed = computeStyleTelemetry([codeReply, casual1, longAnalysis, casual2]);
    assert.equal(mixed.windowSize, 4);
    assert.equal(mixed.exemptedHeavyCount, 2);
    assert.equal(mixed.casualWindowSize, 2);
    assert.equal(mixed.technicalTaskRate, 0.5);
    assert.ok(mixed.meanChars <= 30, `expected casual meanChars <= 30, got ${mixed.meanChars}`);
    assert.equal(mixed.roboticToneRate, 0);
  });

  it('runs Engineering Ticket state machine, foreground dispatch_task tool, high-thinking companion-worker & CrossWindowBridge delivery with telemetry', async () => {
    const dbPath = join(tmpDir, 'tickets.sqlite3');
    const listeners = new Map<string, (...args: any[]) => any>();
    const tools = new Map<string, any>();
    let teardown: (() => Promise<void> | void) | undefined;
    const workerRequests: LlmTextRequest[] = [];

    const mockWorkerLlm: DshLlmLike = {
      async complete(req) {
        workerRequests.push(req);
        return {
          provider: 'mock-worker',
          model: 'deepseek-reasoner',
          text: '已完成重构：\n```ts\nexport const fixed = 42;\n```\n全部回归测试通过。',
          reasoningTokens: 3200,
          usage: { promptTokens: 420, completionTokens: 65, reasoningTokens: 3200 },
          finishReason: 'stop',
        };
      },
    };

    const fakeCtx: any = {
      on(ev: string, fn: any) {
        listeners.set(ev, fn);
        return () => listeners.delete(ev);
      },
      effect(cb: any) {
        teardown = cb();
      },
      tools: {
        register(t: any) {
          tools.set(t.name, t);
          return () => tools.delete(t.name);
        },
      },
      llm: mockWorkerLlm,
    };

    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = apply(fakeCtx, {
      ...cfg,
      roleId: 'psyche',
      sidecar: { enabled: false, budgetMs: 300 },
      autoBindDefaultScope: {
        roleId: 'psyche',
        audienceId: 'aud_dm_eng',
        kind: 'private',
        visibilityPolicy: 'private_only',
        personId: 'per_dev',
        personName: 'Dev',
      },
    });

    try {
      assert.ok(tools.has('dispatch_task'), 'dispatch_task tool must be statically mounted');
      assert.equal(canTransitionTicket('QUEUED', 'RUNNING'), true);
      assert.equal(canTransitionTicket('COMPLETED', 'RUNNING'), false);

      const now = '2026-12-02T01:20:00Z';
      listeners.get('session/created')?.({ id: 'sess_dm_eng', header: {} });

      // Seed a recall object to confirm billion-context snippets mount onto companion-worker
      runtime.storage.insertMemory({
        memId: 'm_bc_1',
        roleId: 'psyche',
        audienceId: 'aud_dm_eng',
        visibility: 'private_only',
        ownerPersonId: 'per_dev',
        kind: 'semantic_fact',
        epistemicKind: 'reality',
        title: '核心架构约束',
        content: 'TS控制面独占SQLite写锁，Python只读计算。',
        firstPersonCue: 'TS写Python读。',
        checksum: 'chk_bc_1',
        ingestedAt: now,
        sourceKind: 'seed',
      });

      // Dispatch via foreground DSH tool `dispatch_task`
      const receipt = await tools.get('dispatch_task').execute(
        {
          title: '排查并重构长上下文压缩模块',
          brief: '检查 surfaceOp replace 边界并补齐单元测试',
          taskKind: 'coding',
          reasoningEffort: 'high',
          attachBillionContext: true,
          notifyProactively: true,
        },
        { agent: { id: 'sess_dm_eng' } },
      );
      assert.equal(receipt.dispatched, true);
      assert.equal(receipt.status, 'QUEUED');
      assert.equal(receipt.workerProfile, 'companion-worker');
      assert.equal(receipt.reasoningEffort, 'high');

      // Test cancelling a separate queued ticket
      const cancelTkt = runtime.tickets.dispatch({
        roleId: 'psyche',
        audienceId: 'aud_dm_eng',
        sessionId: 'sess_dm_eng',
        title: '临时取消任务',
        brief: '取消测试',
      });
      const cancelled = runtime.tickets.cancel(cancelTkt.ticketId, 'user_cancelled');
      assert.equal(cancelled?.status, 'CANCELLED');

      // Execute due background worker ticket
      const processed = await runtime.tickets.flushDue();
      assert.equal(processed, 1);

      const done = runtime.tickets.getTicket(receipt.ticketId);
      assert.equal(done?.status, 'COMPLETED');
      assert.equal(done?.progressPct, 100);
      assert.ok((done?.workerDurationMs ?? 0) >= 1);
      assert.equal(done?.workerReasoningTokens, 3200);
      assert.ok(done?.resultSummary?.includes('export const fixed = 42'));

      // Worker received high reasoningEffort, heavyTask flag, generous maxTokens & billion-context snippet
      assert.equal(workerRequests.length, 1);
      assert.equal(workerRequests[0].reasoningEffort, 'high');
      assert.equal(workerRequests[0].heavyTask, true);
      assert.ok((workerRequests[0].maxTokens ?? 0) >= 12288);
      assert.ok(workerRequests[0].prompt.includes('Mounted billion-context'));

      // Foreground next turn automatically drains CrossWindowBridge worker completion into L1 <state-shift>
      const preStep = listeners.get('agent/pre-step')!;
      const userMsg = {
        id: 'u_check',
        role: 'user',
        content: [{ type: 'text', text: '刚才派出去的重构任务怎么样了？' }],
        source: { kind: 'user' },
      };
      const decision = await preStep(
        { agent: { id: 'sess_dm_eng', session: { events: [] } }, messages: [userMsg], turn: 2, step: 1 },
        async () => ({ kind: 'enter', messages: [userMsg] }),
      );
      assert.equal(decision.kind, 'enter');
      const injectedText = decision.messages.map((m: any) => String(m.content?.[0]?.text ?? '')).join('\n');
      assert.ok(injectedText.includes('后台工程交付'), 'expected worker_completed notice drained into foreground');
      assert.ok(injectedText.includes('export const fixed = 42'));

      // Proactive outbox also enqueued when notifyProactively=true
      const outboxPending = runtime.storage.domain.listPendingOutbox('psyche', 'aud_dm_eng');
      assert.equal(outboxPending.length, 1);
      assert.equal(outboxPending[0].producerKind, 'worker_completed');

      // Turn telemetry persisted worker duration & reasoning tokens
      const tel = runtime.storage.domain.listTurnTelemetry({ sessionId: 'sess_dm_eng', limit: 10 });
      const workerTel = tel.find((t) => t.workerTicketId === receipt.ticketId);
      assert.ok(workerTel !== undefined, 'expected worker turn_telemetry record');
      assert.ok((workerTel!.workerDurationMs ?? 0) >= 1);
      assert.equal(workerTel!.workerReasoningTokens, 3200);
    } finally {
      if (teardown) await teardown();
      else await runtime.closeAsync();
    }
  });

  it('supports all 4 hot-switchable DecisionGate backends (dsh_llm, http_classifier, local_onnx, rule_only) and 3-stage group funnel telemetry', async () => {
    // 1. Verify .volatile() schema & resolver defaults for DecisionGate + reasoningEffort
    const defaults = defaultCompanionLabConfig(':memory:');
    assert.equal(defaults.experiment.decisionBackend, 'dsh_llm');
    assert.equal(defaults.experiment.decisionMaxTokens, 48);
    assert.equal(defaults.experiment.reasoningEffort, 'high');
    assert.equal(defaults.experiment.highThinkingMaxTokensFloor, 8192);

    const resolvedTop = resolveCompanionLabConfig({
      dbPath: ':memory:',
      decisionBackend: 'http_classifier',
      decisionGroupThreshold: 0.62,
      decisionMaxTokens: 64,
      decisionEndpointUrl: 'http://classifier.local/score',
      reasoningEffort: 'max',
    });
    assert.equal(resolvedTop.experiment.decisionBackend, 'http_classifier');
    assert.equal(resolvedTop.experiment.decisionGroupThreshold, 0.62);
    assert.equal(resolvedTop.experiment.decisionMaxTokens, 64);
    assert.equal(resolvedTop.experiment.reasoningEffort, 'max');

    const volatileFields: string[] = [];
    const mk = () => {
      const n: Record<string, any> = {
        default: () => n,
        min: () => n,
        loose: () => n,
        volatile: () => {
          n.__v = true;
          return n;
        },
      };
      return n;
    };
    buildCompanionConfigSchema({
      object(shape: Record<string, any>) {
        for (const [k, v] of Object.entries(shape)) if (v?.__v) volatileFields.push(k);
        return mk();
      },
      string: mk,
      number: mk,
      boolean: mk,
      array: mk,
      union: mk,
    });
    assert.ok(volatileFields.includes('decisionBackend'));
    assert.ok(volatileFields.includes('reasoningEffort'));

    // 2. Backend 1: `dsh_llm` forces disableThinking=true, reasoningEffort=null, strictTokenCap=true, maxTokens in [32,64]
    const decLlmReqs: LlmTextRequest[] = [];
    const tinyFlashLlm: DshLlmLike = {
      async complete(req) {
        decLlmReqs.push(req);
        if (req.prompt.includes('路过吃瓜')) {
          return { text: '{"score":0.14,"reason":"水群路过"}' };
        }
        if (req.prompt.includes('等等，我刚刚')) {
          return { text: '{"score":0.21,"reason":"没说完"}' };
        }
        return { text: '{"score":0.84,"reason":"技术提问"}' };
      },
    };

    const gate = new DecisionGate({
      resolveDecisionLlm: () => tinyFlashLlm,
      getSidecar: () => sidecar,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { task: string; text: string };
        if (body.task === 'debounce_completeness') {
          return new Response(JSON.stringify({ complete_probability: 0.91, reason: 'laya_complete' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ reply_probability: 0.19, reason: 'laya_skip' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const dshSkip = await gate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_g',
      text: '路过吃瓜',
      config: { backend: 'dsh_llm', maxTokens: 48, groupReplyThreshold: 0.55 },
    });
    assert.equal(dshSkip.backend, 'dsh_llm');
    assert.equal(dshSkip.shouldReply, false);
    assert.equal(dshSkip.outcomeCode, 'VOLUNTARY_SILENCE_GROUP_SKIP');
    assert.equal(decLlmReqs[0].disableThinking, true);
    assert.equal(decLlmReqs[0].reasoningEffort, null);
    assert.equal(decLlmReqs[0].strictTokenCap, true);
    assert.equal(decLlmReqs[0].maxTokens, 48);

    const dshFrag = await gate.evaluateDebounceCompleteness({
      text: '等等，我刚刚',
      parts: ['等等，我刚刚'],
      config: { backend: 'dsh_llm', maxTokens: 40 },
    });
    assert.equal(dshFrag.isComplete, false);
    assert.ok(dshFrag.recommendedExtraWaitMs >= 1500);
    const extendedWait = computeSemanticQuietWindowMs('等等，我刚刚', DEFAULT_DEBOUNCE_POLICY, dshFrag);
    assert.ok(extendedWait >= 2500);

    // 3. Backend 2: `http_classifier` (external Laya / scoring endpoint)
    const httpSkip = await gate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_g',
      text: '随便发一句',
      config: { backend: 'http_classifier', endpointUrl: 'http://classifier.local/v1/score' },
    });
    assert.equal(httpSkip.backend, 'http_classifier');
    assert.equal(httpSkip.shouldReply, false);
    assert.equal(httpSkip.score, 0.19);

    const httpComplete = await gate.evaluateDebounceCompleteness({
      text: '晚饭吃拉面吧！',
      config: { backend: 'http_classifier', endpointUrl: 'http://classifier.local/v1/score' },
    });
    assert.equal(httpComplete.backend, 'http_classifier');
    assert.equal(httpComplete.isComplete, true);
    assert.equal(httpComplete.recommendedExtraWaitMs, 0);

    // 4. Backend 3: `local_onnx` via REAL Python Sidecar (`decision.score`)
    const onnxSkip = await gate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_g',
      text: '路过吃瓜',
      config: { backend: 'local_onnx', groupReplyThreshold: 0.55 },
    });
    assert.equal(onnxSkip.backend, 'local_onnx');
    assert.equal(onnxSkip.fallbackUsed, false);
    assert.equal(onnxSkip.shouldReply, false);
    assert.equal(onnxSkip.outcomeCode, 'VOLUNTARY_SILENCE_GROUP_SKIP');

    const onnxReply = await gate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_g',
      text: '有没有人懂这个 TypeScript 报错怎么排查？',
      config: { backend: 'local_onnx', groupReplyThreshold: 0.55 },
    });
    assert.equal(onnxReply.backend, 'local_onnx');
    assert.equal(onnxReply.shouldReply, true);

    // 5. Backend 4: `rule_only` 0ms fallback
    const ruleSkip = await gate.evaluateGroupReplyWillingness({
      roleId: 'psyche',
      audienceId: 'aud_g',
      text: '哈哈哈哈',
      config: { backend: 'rule_only' },
    });
    assert.equal(ruleSkip.backend, 'rule_only');
    assert.equal(ruleSkip.shouldReply, false);

    // 6. Full 3-stage funnel inside `apply()` `agent/pre-step`:
    //    Low-willingness group chatter -> rejected at Stage 2 WITHOUT waking main model + telemetry logged!
    const dbPath = join(tmpDir, 'funnel.sqlite3');
    const listeners = new Map<string, (...args: any[]) => any>();
    let teardown: (() => Promise<void> | void) | undefined;
    const fakeCtx: any = {
      on(ev: string, fn: any) {
        listeners.set(ev, fn);
        return () => listeners.delete(ev);
      },
      effect(cb: any) {
        teardown = cb();
      },
      llm: tinyFlashLlm,
    };

    const runtime = apply(fakeCtx, {
      ...defaultCompanionLabConfig(dbPath),
      roleId: 'psyche',
      sidecar: { enabled: true, url: procMgr.url, authToken: 'tok-p123', budgetMs: 1500 },
      autoBindDefaultScope: {
        roleId: 'psyche',
        audienceId: 'aud_grp_funnel',
        kind: 'group',
        visibilityPolicy: 'group_public',
        personId: 'per_m1',
        personName: 'M1',
      },
    });

    try {
      listeners.get('session/created')?.({ id: 'sess_funnel', header: {} });
      const preStep = listeners.get('agent/pre-step')!;

      // Below-threshold bystander chatter -> intercepted as VOLUNTARY_SILENCE_GROUP_SKIP (`{ kind: 'reject' }`)
      const skipMsg = {
        id: 'm_bystander',
        role: 'user',
        content: [{ type: 'text', text: '路过吃瓜' }],
        source: { kind: 'user' },
      };
      const skipDecision = await preStep(
        { agent: { id: 'sess_funnel', session: { events: [] } }, messages: [skipMsg], turn: 1, step: 1 },
        async () => ({ kind: 'enter', messages: [skipMsg] }),
      );
      assert.equal(skipDecision.kind, 'reject', 'below-threshold group chatter must NOT wake main model');

      // Hot-switch to `local_onnx` backend and send an open group question -> enters Stage 3!
      runtime.updateVolatileExperiment({ decisionBackend: 'local_onnx', decisionGroupThreshold: 0.55 });
      const askMsg = {
        id: 'm_ask',
        role: 'user',
        content: [{ type: 'text', text: '谁懂这个 SQLite WAL 锁报错咋办？' }],
        source: { kind: 'user' },
      };
      const enterDecision = await preStep(
        { agent: { id: 'sess_funnel', session: { events: [] } }, messages: [askMsg], turn: 2, step: 1 },
        async () => ({ kind: 'enter', messages: [askMsg] }),
      );
      assert.equal(enterDecision.kind, 'enter');

      // Inspect turn_telemetry: both Stage 2 decisions logged with backend, score & latency!
      const telemetry = runtime.storage.domain.listTurnTelemetry({ sessionId: 'sess_funnel', limit: 10 });
      assert.ok(telemetry.length >= 2);
      const tSkip = telemetry.find((t) => t.l3SkipReason === 'VOLUNTARY_SILENCE_GROUP_SKIP');
      assert.ok(tSkip !== undefined);
      assert.equal(tSkip!.decisionBackend, 'dsh_llm');
      assert.equal(tSkip!.decisionScore, 0.14);
      assert.ok((tSkip!.decisionMs ?? -1) >= 0);

      const tEnter = telemetry.find((t) => t.decisionBackend === 'local_onnx');
      assert.ok(tEnter !== undefined);
      assert.ok((tEnter!.decisionScore ?? 0) >= 0.55);

      const statusText = runtime.formatCompanionStatusReport('sess_funnel');
      assert.ok(statusText.includes('backend=**local_onnx**'));
    } finally {
      if (teardown) await teardown();
      else await runtime.closeAsync();
    }
  });
});
