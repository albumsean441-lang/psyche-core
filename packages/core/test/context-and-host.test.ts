import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidecarProcessManager, resolveDefaultPythonBin } from '../../sidecar-client/src/index.ts';
import {
  apply,
  buildCompanionConfigSchema,
  createDshLlmBridge,
  defaultCompanionLabConfig,
  formatContextBudgetReport,
  getCompanionRuntime,
  inspectSessionEvents,
  inspectSessionJsonlFile,
  resolveCompanionLabConfig,
  type DshAgentLike,
  type DshNativeLlmServiceLike,
} from '../src/index.ts';

const PYTHON_BIN = resolveDefaultPythonBin();
const PYTHON_ROOT = fileURLToPath(new URL('../../../python', import.meta.url));

describe('DSH Context Inspector, ctx.llm Bridge, .volatile() Config & Full Host Lifecycle', () => {
  let tmpDir: string;
  let procMgr: SidecarProcessManager;

  before(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-core-host-'));
    procMgr = new SidecarProcessManager();
    await procMgr.start({
      pythonBin: PYTHON_BIN,
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
      authToken: 'tok-core-host',
    });
  });

  after(() => {
    procMgr.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('classifies Frozen L0, L1/L3 injections, Episode Digests, Tool Schemas, Compactions & L0 drift in ContextBudgetReport', () => {
    const l0 = '# Companion Core Persona (L0 — Frozen)\n保持自然分寸，不套用客服腔。\n<!-- /companion-l0 -->';
    const systemV1 = `${l0}\n\n# DSH Runtime\nFollow workspace conventions.`;
    const systemV2Drifted = `# Companion Core Persona (L0 — Frozen)\n被意外改写的人格\n<!-- /companion-l0 -->\n\n# DSH Runtime`;

    const events = [
      {
        seq: 0,
        type: 'request/header',
        data: {
          header: {
            system: systemV1,
            tools: [{ name: 'recall_read', description: 'Read recall graph', parameters: { type: 'object' } }],
          },
        },
      },
      {
        seq: 1,
        type: 'user/message',
        surfaceOp: 'append',
        data: { role: 'user', content: [{ type: 'text', text: '我最近在改开题报告，有点累。' }], source: { kind: 'user' } },
      },
      {
        seq: 2,
        type: 'user/message',
        surfaceOp: 'append',
        data: {
          role: 'user',
          content: [{ type: 'text', text: '<state-shift epoch="1" reason="stage_shift">放松自然交流</state-shift>' }],
          source: { kind: 'plugin', plugin: 'dsh-companion-lab', form: 'notice', summary: 'L1' },
        },
      },
      {
        seq: 3,
        type: 'user/message',
        surfaceOp: 'append',
        data: {
          role: 'user',
          content: [{ type: 'text', text: '<cue turn="1">recall mem/m1</cue>' }],
          source: { kind: 'plugin', plugin: 'dsh-companion-lab', form: 'notice', summary: 'L3' },
        },
      },
      {
        seq: 4,
        type: 'assistant/message',
        surfaceOp: 'append',
        data: {
          turn: 1,
          usage: { inputTokens: 800, cacheReadTokens: 600, outputTokens: 120, reasoningTokens: 40 },
          message: {
            role: 'assistant',
            content: [
              { type: 'reasoning', text: '先查一下开题报告记录。' },
              { type: 'tool-call', name: 'recall_read', arguments: { handle: 'mem/m1' } },
              { type: 'text', text: '第三章写到哪儿了？' },
            ],
          },
        },
      },
      {
        seq: 5,
        type: 'tool/result',
        surfaceOp: 'append',
        data: {
          message: {
            role: 'tool',
            content: [{ type: 'tool-result', content: [{ type: 'text', text: '{"found":true,"handle":"mem/m1"}' }] }],
          },
        },
      },
      // Fold seq 1..3 into an episode digest
      {
        seq: 6,
        type: 'user/message',
        surfaceOp: { op: 'replace', start: 1, end: 3 },
        data: {
          role: 'user',
          content: [{ type: 'text', text: '[Episode digest ep/1 — background continuity only]\n聊过开题报告。' }],
          source: { kind: 'plugin', plugin: 'dsh-companion-lab', form: 'notice', summary: 'digest' },
        },
      },
      // Runtime context notice (must land in otherInjected, not user)
      {
        seq: 7,
        type: 'user/message',
        surfaceOp: 'append',
        data: {
          role: 'user',
          content: [{ type: 'text', text: 'cwd=/tmp' }],
          source: { kind: 'runtime-context' },
        },
      },
    ];

    const report = inspectSessionEvents(events, { sessionId: 'sess_inspect', expectedL0Text: l0 });
    assert.equal(report.l0PrefixStable, true);
    assert.ok(report.buckets.frozenL0.tokens > 0);
    assert.ok(report.buckets.otherSystem.tokens > 0);
    assert.equal(report.toolCount, 1);
    assert.deepEqual(report.toolNames, ['recall_read']);
    assert.equal(report.buckets.episodeDigest.count, 1);
    assert.equal(report.buckets.otherInjected.count, 1);
    assert.equal(report.buckets.assistantAnswer.count, 1);
    assert.equal(report.buckets.assistantReasoning.count, 1);
    assert.equal(report.buckets.assistantToolCall.count, 1);
    assert.equal(report.buckets.toolResult.count, 1);
    assert.equal(report.archivedNodes, 3);
    assert.equal(report.compactions.length, 1);
    assert.equal(report.compactions[0].kind, 'episode_digest');
    assert.equal(report.providerUsage.cacheHitRatio, Number((600 / 1400).toFixed(4)));

    const formatted = formatContextBudgetReport(report);
    assert.ok(formatted.includes('System · Frozen L0 Prefix'));
    assert.ok(formatted.includes('L0 Prefix Lock: **STABLE**'));
    assert.ok(formatted.includes('Provider Billed'));

    // Test JSONL round-trip (real DSH {"type":"session","version":0,"id":...} header) + L0 prefix drift detection
    const jsonlPath = join(tmpDir, 'session.jsonl');
    const lines = [
      JSON.stringify({ type: 'session', version: 0, id: 'sess_jsonl_1', createdAt: Date.now() }),
      ...events.map((e) => JSON.stringify(e)),
      JSON.stringify({ seq: 8, type: 'request/header', data: { header: { system: systemV2Drifted, tools: [] } } }),
    ];
    writeFileSync(jsonlPath, `${lines.join('\n')}\n`, 'utf8');
    const driftedReport = inspectSessionJsonlFile(jsonlPath, { expectedL0Text: l0 });
    assert.equal(driftedReport.sessionId, 'sess_jsonl_1');
    assert.equal(driftedReport.totalEvents, events.length + 1);
    assert.equal(driftedReport.l0PrefixStable, false);
    assert.deepEqual(driftedReport.l0PrefixBreakSeqs, [8]);
  });

  it('bridges DSH ctx.llm.stream() with automatic reasoning-model max-tokens retry', async () => {
    const seenMaxTokens: number[] = [];
    const mockNativeLlm: DshNativeLlmServiceLike = {
      async *stream(opts) {
        seenMaxTokens.push(opts.maxTokens ?? 0);
        if (seenMaxTokens.length === 1) {
          yield { type: 'reasoning-delta', text: 'thinking hard...' };
          yield { type: 'finish', reason: { kind: 'max-tokens' } };
          return;
        }
        yield { type: 'text-delta', text: '最终正式回答' };
        yield { type: 'usage', usage: { inputTokens: 120, outputTokens: 18, cacheReadTokens: 80, reasoningTokens: 32 } };
        yield { type: 'finish', reason: { kind: 'stop' } };
      },
    };

    const bridge = createDshLlmBridge(mockNativeLlm, {
      resolveRoute: () => ({ provider: 'mock-provider', model: 'mock-reasoning-model' }),
    });

    const resp = await bridge.complete({
      system: 'test',
      prompt: 'hi',
      maxTokens: 512,
    });

    assert.equal(seenMaxTokens.length, 2);
    assert.equal(seenMaxTokens[0], 512);
    assert.ok(seenMaxTokens[1] >= 2048);
    assert.equal(resp.text, '最终正式回答');
    assert.equal(resp.model, 'mock-provider/mock-reasoning-model');
    assert.equal(resp.usage?.cacheReadTokens, 80);
  });

  it('builds Schemastery schema with .volatile() hot-reload fields and keeps autoBindDefaultScope fail-closed when disabled', () => {
    let volatileCalls = 0;
    const makeNode = () => {
      const node: Record<string, any> = {
        default() {
          return node;
        },
        min() {
          return node;
        },
        loose() {
          return node;
        },
        volatile() {
          volatileCalls += 1;
          node.__volatile = true;
          return node;
        },
      };
      return node;
    };
    const mockZ = {
      object: () => makeNode(),
      string: () => makeNode(),
      number: () => makeNode(),
      boolean: () => makeNode(),
      array: () => makeNode(),
      union: () => makeNode(),
    };

    buildCompanionConfigSchema(mockZ);
    assert.ok(volatileCalls >= 10, `expected >=10 .volatile() calls, got ${volatileCalls}`);

    const disabledBind = resolveCompanionLabConfig({
      dbPath: ':memory:',
      autoBindDefaultScope: { enabled: false, audienceId: 'aud_should_not_bind' },
    });
    assert.equal(disabledBind.autoBindDefaultScope, undefined);

    const enabledBind = resolveCompanionLabConfig({
      dbPath: ':memory:',
      autoBindDefaultScope: { enabled: true, audienceId: 'aud_dm_live', personId: 'per_u' },
    });
    assert.equal(enabledBind.autoBindDefaultScope?.audienceId, 'aud_dm_live');
    assert.equal(enabledBind.autoBindDefaultScope?.visibilityPolicy, 'private_only');
  });

  it('mounts full DSH host hooks (systemPrompt, recall_read, /context, pre-step, turn-stopping) & runs agent idle consolidation write-back with real Python Sidecar', async () => {
    const dbPath = join(tmpDir, 'full-host.sqlite3');
    const listeners = new Map<string, (...args: any[]) => any>();
    const captured: { section?: { name: string; order: number; text: string | ((c: any) => string) } } = {};
    const registeredTools = new Map<string, any>();
    const registeredCommands = new Map<string, any>();
    let effectTeardown: (() => Promise<void> | void) | undefined;

    const fakeCtx: any = {
      on(event: string, listener: (...args: any[]) => any) {
        listeners.set(event, listener);
        return () => listeners.delete(event);
      },
      effect(cb: () => () => Promise<void> | void) {
        effectTeardown = cb();
      },
      systemPrompt: {
        section(spec: any) {
          captured.section = spec;
          return () => {};
        },
        context() {
          return () => {};
        },
      },
      tools: {
        register(tool: any) {
          registeredTools.set(tool.name, tool);
          return () => registeredTools.delete(tool.name);
        },
      },
      commands: {
        register(cmd: any) {
          registeredCommands.set(cmd.name, cmd);
          return () => registeredCommands.delete(cmd.name);
        },
      },
      llm: {
        async *stream() {
          yield { type: 'text-delta', text: '聊了冰拿铁和改成热美式的新习惯。' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        },
      },
    };

    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = apply(fakeCtx, {
      ...cfg,
      roleId: 'psyche',
      llmRoute: { provider: 'mock', model: 'mock-chat' },
      autoBindDefaultScope: {
        roleId: 'psyche',
        audienceId: 'aud_dm_host',
        kind: 'private',
        visibilityPolicy: 'private_only',
        personId: 'per_host',
        personName: 'HostUser',
      },
      sidecar: {
        enabled: true,
        url: procMgr.url,
        authToken: 'tok-core-host',
        budgetMs: 2500,
      },
    });

    try {
      assert.equal(getCompanionRuntime(fakeCtx), runtime);
      const registeredSystemSection = captured.section;
      assert.ok(registeredSystemSection);
      assert.equal(registeredSystemSection!.name, 'companion-l0-frozen');
      const l0Text =
        typeof registeredSystemSection!.text === 'function'
          ? registeredSystemSection!.text({})
          : registeredSystemSection!.text;
      assert.ok(l0Text.includes('# Companion Core Persona'));
      assert.ok(l0Text.includes('<!-- /companion-l0 -->'));

      // Bind session via session/created
      listeners.get('session/created')?.({ id: 'sess_host_1', header: {} });

      // Seed an older preference + newer contradicting preference in SQLite to verify real Python memory.consolidate -> TS transactional write-back!
      const tOld = '2026-11-20T08:00:00Z';
      const tNew = '2026-12-01T08:00:00Z';
      const oldHandle = runtime.storage.insertMemory({
        memId: 'm_pref_old',
        roleId: 'psyche',
        audienceId: 'aud_dm_host',
        visibility: 'private_only',
        ownerPersonId: 'per_host',
        kind: 'semantic_fact',
        epistemicKind: 'user_claim',
        title: '咖啡偏好',
        content: '我平时每天习惯喝冰拿铁咖啡，最喜欢加冰块。',
        firstPersonCue: '你平时爱喝冰拿铁。',
        checksum: 'chk_pref_old',
        eventAt: tOld,
        ingestedAt: tOld,
        sourceKind: 'extract',
      });
      const newHandle = runtime.storage.insertMemory({
        memId: 'm_pref_new',
        roleId: 'psyche',
        audienceId: 'aud_dm_host',
        visibility: 'private_only',
        ownerPersonId: 'per_host',
        kind: 'semantic_fact',
        epistemicKind: 'user_claim',
        title: '咖啡偏好更新',
        content: '我现在不再喝冰拿铁咖啡了，医生让戒冰饮，改成喝热美式。',
        firstPersonCue: '你现在戒掉冰拿铁改喝热美式了。',
        checksum: 'chk_pref_new',
        eventAt: tNew,
        ingestedAt: tNew,
        sourceKind: 'extract',
      });
      // Embed both memories so hybrid vector+FTS retrieval works
      const batch = await runtime.embedder.embedBatch([
        '咖啡偏好 我平时每天习惯喝冰拿铁咖啡',
        '咖啡偏好更新 我现在不再喝冰拿铁咖啡了 改成喝热美式',
      ]);
      runtime.storage.upsertMemoryVecChunk({
        memId: 'm_pref_old',
        chunkSeq: 0,
        chunkText: '咖啡偏好 冰拿铁',
        modelId: batch.modelId,
        embedding: batch.vectors[0],
        contentHash: 'h_old',
      });
      runtime.storage.upsertMemoryVecChunk({
        memId: 'm_pref_new',
        chunkSeq: 0,
        chunkText: '咖啡偏好更新 不再喝冰拿铁 改喝热美式',
        modelId: batch.modelId,
        embedding: batch.vectors[1],
        contentHash: 'h_new',
      });

      // Verify agent/pre-step injects sparse L3 <cue> on step=1 and skips on step=2
      const preStepHook = listeners.get('agent/pre-step')!;
      const userMsg = {
        id: 'u1',
        role: 'user',
        content: [{ type: 'text', text: '最近咖啡喝冰拿铁还是热美式好？' }],
        source: { kind: 'user' },
      };
      const step1Decision = await preStepHook(
        { agent: { id: 'sess_host_1', session: { events: [] } }, messages: [userMsg], turn: 1, step: 1 },
        async () => ({ kind: 'enter', messages: [userMsg] }),
      );
      assert.equal(step1Decision.kind, 'enter');
      assert.ok(step1Decision.messages.length >= 2, 'expected L3 <cue> injected at step 1');
      assert.ok(
        step1Decision.messages.some((m: any) => String(m.content?.[0]?.text ?? '').startsWith('<cue')),
        'expected injected <cue> message',
      );

      const step2Decision = await preStepHook(
        { agent: { id: 'sess_host_1', session: { events: [] } }, messages: [userMsg], turn: 1, step: 2 },
        async () => ({ kind: 'enter', messages: [userMsg] }),
      );
      assert.equal(step2Decision.messages.length, 1, 'step > 1 must not re-inject cues');

      // Verify recall_read & group_skip DSH tool registration + explicit error render
      const recallTool = registeredTools.get('recall_read');
      assert.ok(recallTool !== undefined && registeredTools.has('group_skip'));
      const okToolOut = await recallTool.execute(
        { handle: newHandle },
        { agent: { id: 'sess_host_1' } },
      );
      assert.equal(okToolOut.found, true);
      assert.equal(okToolOut.handle, newHandle);

      const errToolOut = await recallTool.execute(
        { handle: 'mem/nonexistent' },
        { agent: { id: 'sess_host_1' } },
      );
      assert.equal(errToolOut.found, false);
      assert.equal(errToolOut.errorCode, 'HANDLE_NOT_FOUND_OR_UNAUTHORIZED');
      const renderedErr = recallTool.output.render({ handle: 'mem/nonexistent' }, errToolOut);
      assert.ok(renderedErr[0].text.includes('HANDLE_NOT_FOUND_OR_UNAUTHORIZED'));

      // Run agent idle maintenance inside exclusive runMaintenance lock + flush + Python memory.consolidate
      const sessionEvents: any[] = [
        { seq: 0, type: 'request/header', data: { header: { system: l0Text, tools: [{ name: 'recall_read' }] } } },
        { seq: 1, type: 'user/message', surfaceOp: 'append', data: { role: 'user', content: [{ type: 'text', text: '我最近戒冰饮改喝热美式了' }], source: { kind: 'user' } } },
        { seq: 2, type: 'assistant/message', surfaceOp: 'append', data: { turn: 1, message: { role: 'assistant', content: [{ type: 'text', text: '嗯，热美式对胃友好些。' }] } } },
        { seq: 3, type: 'user/message', surfaceOp: 'append', data: { role: 'user', content: [{ type: 'text', text: '顺便把开题报告提纲过一遍' }], source: { kind: 'user' } } },
        { seq: 4, type: 'assistant/message', surfaceOp: 'append', data: { turn: 2, message: { role: 'assistant', content: [{ type: 'text', text: '行，发我看看。' }] } } },
        { seq: 5, type: 'user/message', surfaceOp: 'append', data: { role: 'user', content: [{ type: 'text', text: '等下吃完饭发你' }], source: { kind: 'user' } } },
        { seq: 6, type: 'assistant/message', surfaceOp: 'append', data: { turn: 3, message: { role: 'assistant', content: [{ type: 'text', text: '好，慢慢吃。' }] } } },
      ];
      const surfaceNodeSeqs = [1, 2, 3, 4, 5, 6];
      let maintenanceLockUsed = false;
      let flushed = false;

      const fakeAgent: DshAgentLike = {
        id: 'sess_host_1',
        session: {
          id: 'sess_host_1',
          events: sessionEvents,
          surface: { nodes: surfaceNodeSeqs },
          append(type, data, intent) {
            const seq = sessionEvents.length;
            sessionEvents.push({ seq, type, data, surfaceOp: intent.surfaceOp });
            assert.ok('start' in intent.surfaceOp);
            const sIdx = surfaceNodeSeqs.indexOf(intent.surfaceOp.start);
            const eIdx = surfaceNodeSeqs.indexOf(intent.surfaceOp.end);
            if (sIdx >= 0 && eIdx >= sIdx) {
              surfaceNodeSeqs.splice(sIdx, eIdx - sIdx + 1, seq);
            }
            return { seq };
          },
        },
        async runMaintenance(work) {
          maintenanceLockUsed = true;
          return work(new AbortController().signal);
        },
      };

      // Verify agent/turn-stopping audits reply cleanly
      listeners.get('agent/turn-stopping')?.({ agent: fakeAgent, turn: 3 });

      const maint = await runtime.runAgentIdleMaintenance(fakeAgent, {
        nowIso: '2026-12-01T14:00:00Z',
        retainRecentTurns: 2,
        minFoldNodes: 3,
        flush: async () => {
          flushed = true;
        },
      });

      assert.equal(maintenanceLockUsed, true);
      assert.equal(flushed, true);
      assert.equal(maint.memoryFolded, true);
      assert.ok(maint.digestHandle?.startsWith('ep/'));
      assert.equal(maint.consolidation.fallbackUsed, false);
      assert.ok(maint.consolidation.response.stats.conflictCount >= 1, 'expected conflict between old iced latte & new hot americano');
      assert.ok(maint.consolidation.applied.insertedConflicts >= 1);

      // Confirm TS transactionally superseded old memory and linked `supersedes` edge in SQLite!
      const oldMemRow = runtime.storage.getMemoryById('m_pref_old');
      assert.equal(oldMemRow?.superseded_by, 'm_pref_new');
      const conflicts = runtime.storage.listMemoryConflicts('psyche', 'aud_dm_host');
      assert.ok(conflicts.length >= 1);
      const newObj = runtime.storage.getRecallObjectWithAcl(newHandle, {
        roleId: 'psyche',
        audienceId: 'aud_dm_host',
        allowedVisibilities: ['private_only'],
      });
      assert.ok(
        newObj?.outgoingEdges.some((e) => e.edge_type === 'supersedes' && e.dst_handle === oldHandle),
        'expected supersedes edge written by TS transaction',
      );

      // Verify `/context` & `/companion` commands output structured reports
      const contextCmd = registeredCommands.get('context');
      assert.ok(contextCmd !== undefined && registeredCommands.has('companion'));
      const cmdRes = await contextCmd.handler({ agent: fakeAgent });
      assert.equal(cmdRes.kind, 'success');
      assert.ok(cmdRes.text.includes('System · Frozen L0 Prefix'));
      assert.ok(cmdRes.text.includes('Injected · Episode Digests'));
      assert.ok(cmdRes.text.includes('Compactions: **1** ops'));
    } finally {
      if (effectTeardown) {
        await effectTeardown();
      } else {
        await runtime.closeAsync();
      }
    }
  });
});
