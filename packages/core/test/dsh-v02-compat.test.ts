import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  CompanionColdCompactor,
  adaptDshSessionForCompactor,
  isRealDshSession,
  readDshSessionEvents,
  type DshSessionEventLike,
  type RealDshSessionLike,
} from '../../memory/src/index.ts';
import {
  createDshLlmBridge,
  defaultCompanionLabConfig,
  inspectSessionEvents,
  mountCompanionLab,
  type DshNativeLlmServiceLike,
} from '../src/index.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

test('DSH manifest aligns engines.dsh and host peers for 0.2, 0.3 and tested 0.4 builds, localized meta, and <=256KiB package icon', () => {
  const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')) as Record<string, any>;
  const range = pkg.engines?.dsh;
  assert.match(range, /\b0\.3\.0-rc\.2\b/);
  for (const tested of ['0.4.0-rc.2', '0.4.1-alpha.1']) {
    assert.ok(range.split(' || ').includes(tested));
  }
  assert.match(range, /\b0\.2\.2-rc\.5\b/);
  for (const peer of ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-session']) {
    assert.equal(pkg.peerDependencies[peer], range);
    assert.equal(pkg.dependencies?.[peer], undefined);
  }
  assert.ok(existsSync(resolve(REPO_ROOT, pkg.dsh.bundle.patch)));
  assert.equal(pkg.icon, './assets/icon-180.png');
  assert.equal(pkg.exports?.['./icon'], './assets/icon-180.png');
  assert.equal(pkg.exports?.['./locale/*.json'], './locale/*.json');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('locale/*.json'));
  assert.ok(pkg.files.includes('assets/icon-180.png'));

  const iconPath = resolve(REPO_ROOT, pkg.icon);
  assert.ok(existsSync(iconPath), 'icon file must exist');
  assert.ok(statSync(iconPath).size <= 256 * 1024, 'icon must stay within DSH 256 KiB limit');

  for (const loc of ['en', 'zh']) {
    const locPath = resolve(REPO_ROOT, 'locale', `${loc}.json`);
    assert.ok(existsSync(locPath), `locale/${loc}.json must exist`);
    const parsed = JSON.parse(readFileSync(locPath, 'utf8')) as { meta?: { title?: string; description?: string } };
    assert.ok(parsed.meta?.title && parsed.meta.title.trim().length > 0);
    assert.ok(parsed.meta?.description && parsed.meta.description.trim().length > 10);
  }
});

test('DSH 0.2.x Session v4 (snapshotEvents/eventAt without .events + startSeq/endSeq SurfaceOp + system/message)', async () => {
  const l0 = '# Companion Core Persona (L0 — Frozen)\n自然真实对话，不套用客服腔。\n<!-- /companion-l0 -->';
  const log: DshSessionEventLike[] = [
    {
      seq: 0,
      type: 'system/message',
      surfaceOp: 'append',
      data: {
        turn: 1,
        step: 1,
        message: {
          id: 'sys_0',
          role: 'system',
          content: [
            { type: 'text', text: l0 },
            { type: 'text', text: '# DSH Runtime\nWorkspace tools ready.' },
          ],
          source: {
            kind: 'system-prompt',
            reset: true,
            sections: [
              { name: 'companion-l0-frozen', state: 'active', order: 10, contentIndex: 0 },
              { name: 'runtime', state: 'active', order: 100, contentIndex: 1 },
            ],
          },
        },
      },
    },
    {
      seq: 1,
      type: 'request/header',
      data: {
        header: {
          config: { provider: 'deepseek-official', model: 'deepseek-flash' },
          tools: [{ name: 'recall_read', description: 'Read recall graph', parameters: { type: 'object' } }],
        },
        reason: 'initial',
      },
    },
    {
      seq: 2,
      type: 'user/message',
      surfaceOp: 'append',
      data: { id: 'u_2', role: 'user', content: [{ type: 'text', text: '我最近在写开题报告。' }], source: { kind: 'user' } },
    },
    {
      seq: 3,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 1,
        step: 1,
        message: { id: 'a_3', role: 'assistant', content: [{ type: 'text', text: '卡在哪个章节了？' }], source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-flash' } },
      },
    },
    {
      seq: 4,
      type: 'user/message',
      surfaceOp: 'append',
      data: { id: 'u_4', role: 'user', content: [{ type: 'text', text: '第三章实验设计。' }], source: { kind: 'user' } },
    },
    {
      seq: 5,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 2,
        step: 1,
        message: { id: 'a_5', role: 'assistant', content: [{ type: 'text', text: '先把对照组写清楚。' }], source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-flash' } },
      },
    },
    {
      seq: 6,
      type: 'user/message',
      surfaceOp: 'append',
      data: { id: 'u_6', role: 'user', content: [{ type: 'text', text: '好，我今晚改一下。' }], source: { kind: 'user' } },
    },
    {
      seq: 7,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 3,
        step: 1,
        message: { id: 'a_7', role: 'assistant', content: [{ type: 'text', text: '改完发我看看。' }], source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-flash' } },
      },
    },
  ];
  const surfaceNodes = [0, 2, 3, 4, 5, 6, 7];
  const recordedOps: unknown[] = [];

  // Exact DSH 0.2.x Session surface: NO `.events` array; uses `header.version=4`, `seq`, `eventAt()`, `snapshotEvents()`
  const v4Session: RealDshSessionLike = {
    id: 'sess_dsh_v4',
    header: { version: 4 },
    get seq() {
      return log.length;
    },
    eventAt(seq: number) {
      return log[seq];
    },
    snapshotEvents(fromSeq = 0, toSeqExclusive = log.length) {
      return log.slice(fromSeq, toSeqExclusive);
    },
    surface: { nodes: surfaceNodes, replaceGeneration: 0 },
    append(type, data, intent) {
      recordedOps.push(intent.surfaceOp);
      const op = intent.surfaceOp as { op: 'replace'; startSeq?: number; endSeq?: number };
      assert.equal(typeof op.startSeq, 'number', 'DSH 0.2.x Session.append must receive startSeq');
      assert.equal(typeof op.endSeq, 'number', 'DSH 0.2.x Session.append must receive endSeq');
      assert.equal('start' in op, false, 'DSH 0.2.x Session.append must NOT send legacy start key');
      const seq = log.length;
      log.push({ seq, type, data, surfaceOp: intent.surfaceOp });
      const sIdx = surfaceNodes.indexOf(op.startSeq!);
      const eIdx = surfaceNodes.indexOf(op.endSeq!);
      if (sIdx >= 0 && eIdx >= sIdx) {
        surfaceNodes.splice(sIdx, eIdx - sIdx + 1, seq);
      }
      return { seq };
    },
  };

  assert.equal(isRealDshSession(v4Session), true);
  assert.equal(readDshSessionEvents(v4Session).length, 8);

  // 1. Context inspector parses DSH v4 `system/message` (with NO header.system!)
  const preReport = inspectSessionEvents(readDshSessionEvents(v4Session), {
    sessionId: v4Session.id,
    expectedL0Text: l0,
  });
  assert.equal(preReport.l0PrefixStable, true);
  assert.ok(preReport.buckets.frozenL0.tokens > 0);
  assert.ok(preReport.buckets.otherSystem.tokens > 0);
  assert.deepEqual(preReport.toolNames, ['recall_read']);

  // 2. Cold compactor emits `{ op: 'replace', startSeq, endSeq }` cleanly
  const adapted = adaptDshSessionForCompactor(v4Session);
  assert.equal(adapted.surfaceNodes.length, 6, 'system/message stays head; 6 conversation nodes projected');
  const compactor = new CompanionColdCompactor();
  const foldRes = await compactor.runColdMaintenance({
    session: v4Session,
    retainRecentTurns: 2,
    minFoldNodes: 2,
    extractBeforeFold: async () => [],
    summarizeEpisode: async () => ({ handle: 'ep/v4_fold', summary: '聊了开题报告第三章实验设计。' }),
  });
  assert.equal(foldRes.folded, true);
  assert.deepEqual(recordedOps[0], { op: 'replace', startSeq: 2, endSeq: 5 });

  // 3. Post-compaction context inspector understands `{ op: 'replace', startSeq, endSeq }`
  const postReport = inspectSessionEvents(readDshSessionEvents(v4Session), {
    sessionId: v4Session.id,
    expectedL0Text: l0,
  });
  assert.equal(postReport.compactions.length, 1);
  assert.equal(postReport.compactions[0].startSeq, 2);
  assert.equal(postReport.compactions[0].endSeq, 5);
  assert.equal(postReport.archivedNodes, 4);
});

test('DSH 0.2.x host hooks: interpolate:false, command definitionId, pre-step spread, turn-stopping snapshotEvents & fork inheritedEventCount', async () => {
  const listeners = new Map<string, Array<(...args: any[]) => unknown>>();
  const registeredSections: Array<Record<string, unknown>> = [];
  const registeredCommands: Array<Record<string, unknown>> = [];
  const seenRoutes: Array<{ provider: string; model: string }> = [];

  const fakeCtx = {
    on(event: string, fn: (...args: any[]) => unknown) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
      return () => {};
    },
    systemPrompt: {
      getSectionOrder(name: string) {
        return name === 'DEPLOYMENT_PERSONA_PREFIX' ? 0 : 100;
      },
      section(spec: Record<string, unknown>) {
        registeredSections.push(spec);
        return () => {};
      },
      context() {
        return () => {};
      },
    },
    commands: {
      register(cmd: Record<string, unknown>) {
        registeredCommands.push(cmd);
        return () => {};
      },
    },
    llm: {
      async *stream(opts: { provider: string; model: string }) {
        seenRoutes.push({ provider: opts.provider, model: opts.model });
        yield { type: 'text-delta', text: 'ok' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    } as DshNativeLlmServiceLike,
  };

  const base = defaultCompanionLabConfig(':memory:');
  const runtime = mountCompanionLab(fakeCtx, {
    ...base,
    dbPath: ':memory:',
    apiServer: { enabled: false },
    sidecar: { enabled: false, budgetMs: 120 },
  });

  try {
    // 1. systemPrompt.section passes interpolate: false
    assert.equal(registeredSections.length, 1);
    assert.equal(registeredSections[0].name, 'companion-l0-frozen');
    assert.equal(registeredSections[0].interpolate, false);
    assert.equal(registeredSections[0].order, 10);

    // 2. commands carry stable definitionId
    assert.deepEqual(
      registeredCommands.map((c) => c.definitionId).sort(),
      ['dsh-companion-lab:companion', 'dsh-companion-lab:context'],
    );

    // 3. session/created reads DSH 0.2.x top-level `session.inheritedEventCount`
    const nowIso = '2026-12-03T12:00:00.000Z';
    runtime.storage.upsertRole({
      roleId: 'companion-default',
      displayName: 'Default',
      activeL0Rev: 1,
      configJson: '{}',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    runtime.storage.upsertAudience({
      audienceId: 'aud_parent',
      roleId: 'companion-default',
      kind: 'private',
      visibilityPolicy: 'private_only',
      defaultPersonId: null,
      externalScope: 'dsh:parent_v4',
      addressRulesJson: '{}',
      createdAt: nowIso,
    });
    runtime.storage.bindSession({
      sessionId: 'parent_v4',
      roleId: 'companion-default',
      audienceId: 'aud_parent',
      lane: 'persona',
      lockedL0Rev: 1,
      l0Hash: 'h_v4',
      toolsHash: 't_v4',
      l1Epoch: 2,
      stickyProvider: 'deepseek-official',
      stickyModel: 'deepseek-flash',
      experimentRunId: null,
      experimentArm: null,
      lastCompactedSeq: -1,
      parentSessionId: null,
      forkFromSeq: null,
      controllerStateJson: '{}',
      forkInheritedAt: null,
      lastActiveAt: nowIso,
    });

    const onCreated = listeners.get('session/created')![0];
    onCreated({
      id: 'child_v4',
      inheritedEventCount: 14,
      header: { version: 4, isSeeded: true, parentSession: 'parent_v4' },
    });
    const childBinding = runtime.storage.getSessionBinding('child_v4');
    assert.ok(childBinding);
    assert.equal(childBinding.parentSessionId, 'parent_v4');
    assert.equal(childBinding.forkFromSeq, 14);

    // 4. agent/pre-step preserves startsRequestSeries and reads payload.modelSelection
    const v4Events = [
      {
        seq: 0,
        type: 'assistant/message',
        surfaceOp: 'append',
        data: {
          turn: 1,
          step: 1,
          message: { id: 'a1', role: 'assistant', content: [{ type: 'text', text: '收到啦，先歇会儿。' }] },
        },
      },
    ];
    const mockAgent = {
      id: 'child_v4',
      model: { current: () => ({ provider: 'deepseek-official', model: 'deepseek-v4-flash' }) },
      session: {
        id: 'child_v4',
        header: { version: 4 },
        seq: 1,
        snapshotEvents: () => v4Events,
        eventAt: (seq: number) => v4Events[seq],
        surface: { nodes: [0] },
        append: () => ({ seq: 1 }),
      },
    };
    // Seed a memory + cross-window notice so L1/L3 messages are appended and exercise decision rewrite
    runtime.storage.insertMemory({
      memId: 'm_v4_1',
      roleId: 'companion-default',
      audienceId: 'aud_parent',
      visibility: 'private_only',
      ownerPersonId: null,
      kind: 'semantic_fact',
      epistemicKind: 'reality',
      title: '无糖乌龙茶',
      content: '无糖乌龙茶 冰饮偏好',
      firstPersonCue: '你平时爱喝冰的无糖乌龙茶。',
      checksum: 'chk_v4_1',
      ingestedAt: nowIso,
      importance: 0.92,
      sourceKind: 'runtime',
    });
    runtime.crossWindow.postNotice({
      roleId: 'companion-default',
      coalesceKey: 'v4-smoke-notice',
      kind: 'role_life_shift',
      summary: '刚忙完手头的事，精神还不错。',
      payload: { energy: 85 },
      nowIso,
    });

    const preStep = listeners.get('agent/pre-step')![0];
    const decision = (await preStep(
      {
        agent: mockAgent,
        turn: 1,
        step: 1,
        signal: new AbortController().signal,
        modelSelection: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
        messages: [{ role: 'user', content: [{ type: 'text', text: '无糖乌龙茶' }], source: { kind: 'user' } }],
      },
      async () => ({
        kind: 'enter',
        startsRequestSeries: true,
        messages: [{ role: 'user', content: [{ type: 'text', text: '无糖乌龙茶' }], source: { kind: 'user' } }],
      }),
    )) as { kind: string; startsRequestSeries?: boolean; messages: unknown[] };

    assert.equal(decision.kind, 'enter');
    assert.equal(decision.startsRequestSeries, true, 'pre-step must preserve startsRequestSeries');
    assert.ok(decision.messages.length >= 2, 'L1/L3 plugin notice should be appended');

    // 5. agent/turn-stopping reads v4 snapshotEvents() without .events
    const turnStopping = listeners.get('agent/turn-stopping')![0];
    const beforeState = runtime.roleLife.getOrCreateState('companion-default', nowIso);
    turnStopping({ agent: mockAgent, turn: 1, signal: new AbortController().signal });
    const afterState = runtime.roleLife.getOrCreateState('companion-default', nowIso);
    assert.ok(afterState.workload24h >= beforeState.workload24h, 'finalizeDeliveredTurn ran cleanly via snapshotEvents()');

    // 6. /context command works on v4 session without .events
    const ctxCmd = registeredCommands.find((c) => c.name === 'context') as {
      handler: (inv: { agent: unknown }) => Promise<{ kind: string; text: string }>;
    };
    const cmdRes = await ctxCmd.handler({ agent: mockAgent });
    assert.equal(cmdRes.kind, 'success');
    assert.match(cmdRes.text, /Companion Context Budget/);
  } finally {
    await runtime.closeAsync();
  }
});

test('createDshLlmBridge satisfies DSH 0.2.x reasoningEffort validation (never sends null & falls back on UNSUPPORTED_REASONING_EFFORT)', async () => {
  const seenOpts: Array<Record<string, unknown>> = [];

  // 1. disableThinking MUST NOT pass `reasoningEffort: null`
  const strictV2Llm: DshNativeLlmServiceLike = {
    async resolveModelInfo() {
      return { reasoning: undefined };
    },
    async *stream(opts) {
      seenOpts.push(opts as unknown as Record<string, unknown>);
      if ('reasoningEffort' in opts && opts.reasoningEffort !== undefined) {
        yield {
          type: 'finish',
          reason: {
            kind: 'error',
            failure: { code: 'UNSUPPORTED_REASONING_EFFORT', message: 'does not support reasoning effort' },
          },
        };
        return;
      }
      yield { type: 'text-delta', text: '0.82' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };

  const bridge1 = createDshLlmBridge(strictV2Llm, {
    resolveRoute: () => ({ provider: 'deepseek-official', model: 'deepseek-flash' }),
    defaultDisableThinking: true,
  });
  const res1 = await bridge1.complete({ prompt: 'score', strictTokenCap: true, maxTokens: 48 });
  assert.equal(res1.text, '0.82');
  assert.equal('reasoningEffort' in seenOpts[0], false, 'must omit reasoningEffort when model has no reasoning');

  // 2. Auto-retry when adapter without resolveModelInfo returns UNSUPPORTED_REASONING_EFFORT chunk
  const seenOpts2: Array<Record<string, unknown>> = [];
  const retryV2Llm: DshNativeLlmServiceLike = {
    async *stream(opts) {
      seenOpts2.push(opts as unknown as Record<string, unknown>);
      if (opts.reasoningEffort !== undefined) {
        yield {
          type: 'finish',
          reason: {
            kind: 'error',
            failure: { code: 'UNSUPPORTED_REASONING_EFFORT', message: 'provider does not support reasoning effort "high"' },
          },
        };
        return;
      }
      yield { type: 'text-delta', text: 'recovered without reasoningEffort' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };

  const bridge2 = createDshLlmBridge(retryV2Llm, {
    resolveRoute: () => ({ provider: 'custom', model: 'non-thinking-model' }),
    defaultReasoningEffort: 'high',
  });
  const res2 = await bridge2.complete({ prompt: 'hello' });
  assert.equal(seenOpts2.length, 2);
  assert.equal(seenOpts2[0].reasoningEffort, 'high');
  assert.equal('reasoningEffort' in seenOpts2[1], false);
  assert.equal(res2.text, 'recovered without reasoningEffort');
});

test('Regression suite (P0-1..P2-3): Cordis root trap, v4 plugin source kind, unbound FK memorize, recall budget, config unwrap & /rsi/elites', async () => {
  // P0-1: Proxy ctx whose `.root` throws Cordis 4 error without inject
  const listeners = new Map<string, Array<(...args: any[]) => unknown>>();
  const proxyCtx = new Proxy(
    {
      on(event: string, fn: (...args: any[]) => unknown) {
        const list = listeners.get(event) ?? [];
        list.push(fn);
        listeners.set(event, list);
        return () => {};
      },
    },
    {
      get(target, prop, receiver) {
        if (prop === 'root') {
          throw new Error('cannot get property "root" without inject');
        }
        return Reflect.get(target, prop, receiver);
      },
    },
  );

  // P2-2: Schemastery-like raw objects & `.get()` wrappers in rawConfig.experiment
  const fakeSchemaInstance = { type: 'union', list: ['a', 'b'] };
  const runtime = mountCompanionLab(proxyCtx as any, {
    dbPath: ':memory:',
    sidecar: { enabled: true, url: 'http://127.0.0.1:1', budgetMs: 80 },
    apiServer: { enabled: true, host: '127.0.0.1', port: 0 },
    experiment: {
      scpMode: fakeSchemaInstance,
      temporalMode: { get: () => 'chronos_only' },
      transparencyLevel: fakeSchemaInstance,
      l1Transport: fakeSchemaInstance,
      cueCleanupMode: fakeSchemaInstance,
      evolutionMode: fakeSchemaInstance,
      maxCueChars: fakeSchemaInstance,
      idleFoldMinutes: { get: () => 25 },
      highThinkingMaxTokensFloor: fakeSchemaInstance,
      decisionGroupThreshold: fakeSchemaInstance,
      decisionDebounceThreshold: fakeSchemaInstance,
      decisionMaxTokens: fakeSchemaInstance,
      decisionEndpointUrl: fakeSchemaInstance,
      minUserSlots: fakeSchemaInstance,
      minChannelSlots: fakeSchemaInstance,
      mmrLambda: fakeSchemaInstance,
      channelMemoryEnabled: fakeSchemaInstance,
    } as any,
  });

  try {
    // P2-2 assertions: clean serialized primitives/defaults
    assert.equal(runtime.experimentConfig.scpMode, 'scp_idiographic');
    assert.equal(runtime.experimentConfig.temporalMode, 'chronos_only');
    assert.equal(runtime.experimentConfig.maxCueChars, 400);
    assert.equal(runtime.experimentConfig.idleFoldMinutes, 25);
    assert.equal(runtime.experimentConfig.mmrLambda, 0.7);
    assert.equal(runtime.experimentConfig.decisionEndpointUrl, '');
    assert.equal(runtime.experimentConfig.channelMemoryEnabled, false);

    // P0-2: pre-step emits producer-owned `plugin:dsh-companion-lab` (never bare `'plugin'`)
    const nowIso = '2026-12-04T10:00:00.000Z';
    runtime.crossWindow.postNotice({
      roleId: runtime.config.roleId!,
      coalesceKey: 'p02-notice',
      kind: 'role_life_shift',
      summary: '刚才醒来精神不错',
      payload: { energy: 80 },
      nowIso,
    });
    const preStep = listeners.get('agent/pre-step')![0];
    const decision = (await preStep(
      {
        agent: { id: 'sess_unbound_reg_1' },
        turn: 1,
        step: 1,
        signal: new AbortController().signal,
        messages: [{ role: 'user', content: [{ type: 'text', text: '早上好呀' }], source: { kind: 'user' } }],
      },
      async () => ({
        kind: 'enter',
        startsRequestSeries: true,
        messages: [{ role: 'user', content: [{ type: 'text', text: '早上好呀' }], source: { kind: 'user' } }],
      }),
    )) as { messages: Array<{ source?: { kind?: string } }> };
    const pluginNotices = decision.messages.filter((m) => m.source?.kind === 'plugin:dsh-companion-lab');
    assert.ok(pluginNotices.length >= 1, 'must emit producer-owned plugin:dsh-companion-lab source kind');
    assert.equal(
      decision.messages.some((m) => m.source?.kind === 'plugin'),
      false,
      'must never emit bare source.kind === "plugin"',
    );

    // P0-3 & P2-1: Unbound Tier-3 session memorizes & recalls without FOREIGN KEY constraint failed
    const memRes = await runtime.callMemorizeLongTermMemory(
      'sess_unbound_reg_1',
      {
        content: '用户喜欢在冬天喝热燕麦拿铁。',
        atomType: 'preference',
        importance: 0.85,
      },
      nowIso,
    );
    assert.equal(memRes.ok, true);
    assert.ok(memRes.atomId);

    // P1-1: Budget does not fail due to 50s of LLM thinking pause, only when actual tool work exceeds 20s
    const budget = runtime.getOrCreateTurnBudget('sess_unbound_reg_1', 'turn_1');
    assert.equal(budget.remainingMs(Date.now() + 60_000), 20_000);
    const recRes = await runtime.callRecallLongTermMemory('sess_unbound_reg_1', { query: '燕麦拿铁' }, nowIso);
    assert.equal(recRes.ok, true);
    assert.ok(recRes.items.length >= 1);

    budget.charge(20_001, 0);
    const exhaustedRes = await runtime.callRecallLongTermMemory('sess_unbound_reg_1', { query: '燕麦拿铁' }, nowIso);
    assert.equal(exhaustedRes.ok, false);
    assert.equal(exhaustedRes.errorCode, 'time_budget_exhausted');

    // P1-2 & P2-3: Health probes sidecar & /api/companion/rsi/elites returns 200
    const apiInfo = await runtime.ensureApiServerStarted();
    assert.ok(apiInfo && apiInfo.port > 0);
    const healthResp = await fetch(`${apiInfo.url}/api/companion/health`);
    assert.equal(healthResp.status, 200);
    const healthJson = (await healthResp.json()) as { sidecarReady: boolean; sidecarStatus: string };
    assert.equal(healthJson.sidecarReady, false);
    assert.equal(healthJson.sidecarStatus, 'degraded');

    const elitesResp = await fetch(`${apiInfo.url}/api/companion/rsi/elites`);
    assert.equal(elitesResp.status, 200);
    assert.deepEqual(await elitesResp.json(), []);
  } finally {
    await runtime.closeAsync();
  }
});
