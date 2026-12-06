import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { mountCompanionLab, resolveCompanionLabConfig } from '../src/index.ts';
import { parseDshImSourceFromText, stripInjectedTransportTags } from '../src/identity-resolver.ts';

function createMockCtx() {
  const listeners = new Map<string, Array<{ fn: (...args: any[]) => unknown; opts?: unknown }>>();
  const tools = new Map<string, any>();
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    on(event: string, listener: (...args: any[]) => unknown, opts?: unknown) {
      const arr = listeners.get(event) ?? [];
      arr.push({ fn: listener, opts });
      listeners.set(event, arr);
      return () => {};
    },
    tools: {
      register(tool: any) {
        tools.set(tool.name, tool);
        return () => {};
      },
    },
    systemPrompt: {
      getSectionOrder: () => 5,
      section: () => () => {},
    },
    effect: () => {},
  };
  return { ctx, listeners, tools };
}

test('L0 boot persistence + hash matches wrapped activeL0Text and consistent roleId across tiers', async () => {
  const { ctx } = createMockCtx();
  const runtime = mountCompanionLab(ctx as any, {
    dbPath: ':memory:',
    roleId: 'psyche-live',
    sidecar: { enabled: false },
    apiServer: { enabled: false },
  });

  try {
    const expectedHash = createHash('sha256').update(runtime.activeL0Text).digest('hex');
    assert.equal(runtime.activeL0Hash, expectedHash);

    const rev = runtime.storage.getActiveL0Revision('psyche-live');
    assert.ok(rev, 'initial L0 revision rev 1 must be persisted in role_l0_revisions');
    assert.equal(rev?.rev, 1);
    assert.equal(rev?.l0Hash, runtime.activeL0Hash);
    assert.equal(rev?.renderedL0Text, runtime.activeL0Text);

    // Unbound Tier 3 session uses config.roleId instead of hardcoded 'default'
    const unbound = runtime.resolver.resolve('sess_tier3_check');
    assert.equal(unbound.tier, 3);
    assert.equal(unbound.roleId, 'psyche-live');
  } finally {
    await runtime.closeAsync();
  }
});

test('dsh-im <dsh_im_source> metadata extraction, transport tag stripping, and dynamic group/DM binding', async () => {
  const inlineRaw =
    '<dsh_im_source>{"channel":"qq","conversationType":"group","senderId":"123456","senderName":"Alice","chatId":"998877","conversationTitle":"TestGroup","botId":"777"}</dsh_im_source>\n\n' +
    '<dsh_im_reply_to>msg_42</dsh_im_reply_to>\n' +
    '<system-reminder>skill hint</system-reminder>\n' +
    '你好呀，今晚还测试吗？';

  const parsed = parseDshImSourceFromText(inlineRaw);
  assert.ok(parsed);
  assert.equal(parsed?.channel, 'qq');
  assert.equal(parsed?.conversationType, 'group');
  assert.equal(parsed?.senderId, '123456');
  assert.equal(parsed?.chatId, '998877');

  const cleaned = stripInjectedTransportTags(inlineRaw);
  assert.equal(cleaned, '你好呀，今晚还测试吗？');

  const { ctx, listeners } = createMockCtx();
  const runtime = mountCompanionLab(ctx as any, {
    dbPath: ':memory:',
    roleId: 'companion-default',
    sidecar: { enabled: false },
    apiServer: { enabled: false },
    decision: { enabled: true, backend: 'rule_only', groupReplyThreshold: 0.25 },
  });

  try {
    const preStep = listeners.get('agent/pre-step')![0];
    assert.deepEqual(preStep.opts, { global: true });

    // Simulate real @xmanrui/dsh-im notice + skill-catalog + time-context + model-selection messages
    const messages = [
      {
        role: 'user',
        source: { kind: 'skill-catalog' },
        content: [{ type: 'text', text: '<system-reminder>available skills</system-reminder>' }],
      },
      {
        role: 'user',
        source: { kind: 'time-context' },
        content: [{ type: 'text', text: 'Current time: 2026-12-06' }],
      },
      {
        role: 'user',
        source: { kind: 'model-selection' },
        content: [{ type: 'text', text: 'Using model deepseek-reasoner' }],
      },
      {
        role: 'user',
        source: { kind: 'plugin:dsh-im', form: 'notice' },
        content: [
          {
            type: 'text',
            text: '<dsh_im_source>{"channel":"qq","conversationType":"group","senderId":"u1001","senderName":"小夏","chatId":"grp_42","botId":"bot_9"}</dsh_im_source>',
          },
        ],
      },
      {
        role: 'user',
        source: { kind: 'user' },
        content: [{ type: 'text', text: '@bot 帮我看下这个报错' }],
      },
    ];

    const decision = (await preStep.fn(
      {
        agent: {
          id: 'dsh_qq_group_42',
          session: {
            id: 'dsh_qq_group_42',
            events: [
              {
                type: 'assistant/attempt',
                data: { turn: 1, provider: 'deepseek', model: 'deepseek-reasoner', usage: { output_tokens: 42, reasoning_tokens: 18 }, elapsedMs: 320 },
              },
              {
                type: 'assistant/message',
                data: { turn: 1, message: { content: [{ type: 'text', text: '我看了一下，这个地方是列名写错了。' }] } },
              },
            ],
          },
          model: { current: () => ({ provider: 'deepseek', model: 'deepseek-reasoner' }) },
        },
        turn: 1,
        step: 1,
        signal: new AbortController().signal,
        messages,
      },
      async () => ({ kind: 'enter', startsRequestSeries: true, messages }),
    )) as { kind: string; messages: unknown[] };

    assert.equal(decision.kind, 'enter');

    // Group binding & speaker alias should now resolve as public_group + speakerPersonId
    const resolvedScope = runtime.resolver.resolve('dsh_qq_group_42', {
      channelHint: 'qq',
      externalUserId: 'u1001',
    });
    assert.equal(resolvedScope.tier, 1);
    assert.equal(resolvedScope.fieldType, 'public_group');
    assert.equal(resolvedScope.audienceId, 'im:qq:group:grp_42');
    assert.equal(resolvedScope.speakerPersonId, 'person:qq:u1001');

    // Clean userText without skill-catalog/time-context/model-selection leakage
    const lastUser = runtime.getLastUserTurnMeta('dsh_qq_group_42');
    assert.equal(lastUser?.text, '@bot 帮我看下这个报错');

    // Simulate turn-stopping & request-error hooks
    const turnStopping = listeners.get('agent/turn-stopping')![0];
    turnStopping.fn({
      agent: {
        id: 'dsh_qq_group_42',
        session: {
          id: 'dsh_qq_group_42',
          events: [
            {
              type: 'assistant/attempt',
              data: { turn: 1, provider: 'deepseek', model: 'deepseek-reasoner', usage: { output_tokens: 42, reasoning_tokens: 18 }, elapsedMs: 320 },
            },
            {
              type: 'assistant/message',
              data: { turn: 1, message: { content: [{ type: 'text', text: '我看了一下，这个地方是列名写错了。' }] } },
            },
          ],
        },
      },
      turn: 1,
    });

    let nextCalled = false;
    const reqErr = listeners.get('agent/request-error')![0];
    await reqErr.fn(
      { agent: { id: 'dsh_qq_group_42' }, turn: 2, error: Object.assign(new Error('429 rate limited'), { status: 429 }) },
      async () => {
        nextCalled = true;
        return undefined;
      },
    );
    assert.equal(nextCalled, true, 'agent/request-error must preserve DSH waterfall next() chain');

    const telemetry = runtime.storage.domain.listTurnTelemetry({ limit: 10 });
    assert.ok(telemetry.some((t) => t.sessionId === 'dsh_qq_group_42' && t.outputTokens === 42 && t.reasoningTokens === 18));
    const obsRows = runtime.storage.connection.prepare('SELECT outcome_code, missingness_class FROM channel_observations WHERE session_id = ?').all('dsh_qq_group_42') as Array<{ outcome_code: string; missingness_class: string }>;
    assert.ok(obsRows.some((o) => o.outcome_code === 'DELIVERED_OK' && o.missingness_class === 'OPEN_OBSERVED'));
    assert.ok(obsRows.some((o) => o.outcome_code === 'SM_RATE_LIMITED_429' && o.missingness_class === 'STRUCTURAL_MISSING'));
  } finally {
    await runtime.closeAsync();
  }
});

test('GET /api/companion/experiments, fallback tools list, ticket session_isolated recall, and config unwrapping', async () => {
  const wrappedCfg = resolveCompanionLabConfig({
    dbPath: ':memory:',
    roleId: { get: () => 'custom-role' },
    sidecar: { get: () => ({ enabled: false }) },
    apiServer: { enabled: { get: () => true }, host: { get: () => '127.0.0.1' }, port: { get: () => 0 } },
    l0Persona: { roleName: { get: () => '小曦' }, personaBrief: { get: () => '测试角色' } },
  } as any);
  assert.equal(wrappedCfg.roleId, 'custom-role');
  assert.equal(wrappedCfg.sidecar.enabled, false);
  assert.equal(wrappedCfg.apiServer?.enabled, true);
  assert.equal(wrappedCfg.l0Persona?.roleName, '小曦');

  const { ctx } = createMockCtx();
  const runtime = mountCompanionLab(ctx as any, wrappedCfg);
  try {
    const info = await runtime.ensureApiServerStarted();
    assert.ok(info, 'apiServer should start on ephemeral port');
    const nowIso = new Date().toISOString();

    // Seed an experiment_runs row and verify GET /api/companion/experiments uses started_at (no HTTP 500)
    runtime.storage.connection
      .prepare(
        `INSERT INTO experiment_runs(run_id, name, hypothesis, git_sha, config_json, seed, status, started_at)
         VALUES ('run_1', 'smoke-exp', 'test hypothesis', 'abc123', '{}', 'seed1', 'running', ?)`,
      )
      .run(nowIso);

    const expRes = await fetch(`${info!.url}/api/companion/experiments`);
    assert.equal(expRes.status, 200);
    const expRows = (await expRes.json()) as Array<{ runId: string; name: string; status: string; createdAt: string }>;
    assert.equal(expRows.length, 1);
    assert.equal(expRows[0].runId, 'run_1');
    assert.equal(expRows[0].createdAt, nowIso);

    // Verify GET /api/companion/context synthetic tools include run_distilled_skill
    const ctxRes = await fetch(`${info!.url}/api/companion/context`);
    assert.equal(ctxRes.status, 200);
    const ctxJson = (await ctxRes.json()) as { toolNames?: string[] };
    assert.ok(ctxJson.toolNames?.includes('run_distilled_skill'), 'fallback context tools must include run_distilled_skill');

    // Verify Ticket Billion-Context collects session_isolated recall objects when isolated: session
    const isolatedAud = 'isolated:sess_isolated_ticket';
    runtime.storage.upsertAudience({
      audienceId: isolatedAud,
      roleId: 'custom-role',
      kind: 'session_isolated',
      visibilityPolicy: 'session_isolated',
      defaultPersonId: null,
      externalScope: null,
      addressRulesJson: '{}',
      createdAt: nowIso,
    });
    runtime.storage.bindSession({
      sessionId: 'sess_isolated_ticket',
      roleId: 'custom-role',
      audienceId: isolatedAud,
      lane: 'persona',
      lockedL0Rev: 1,
      l0Hash: runtime.activeL0Hash,
      toolsHash: 'dsh_tools',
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
    runtime.storage.registerEpisodeDigest({
      digestId: 'isolated_digest_1',
      roleId: 'custom-role',
      audienceId: isolatedAud,
      visibility: 'session_isolated',
      ownerPersonId: null,
      sessionId: 'sess_isolated_ticket',
      startSeq: 0,
      endSeq: 4,
      title: 'Isolated Session Diagnostic',
      summary: 'Isolated session diagnostic context snippet',
      nowIso,
    });

    let capturedBrief = '';
    const customTickets = runtime.tickets;
    // Dispatch through a temporary ticket with Billion-Context attached
    const { ticketId } = customTickets.dispatch({
      sessionId: 'sess_isolated_ticket',
      roleId: 'custom-role',
      audienceId: isolatedAud,
      title: 'Check isolated context',
      brief: 'Verify session_isolated snippet injection',
      attachBillionContext: true,
      nowIso,
    });
    // Use workerLlm mock to capture Billion-Context prompt if set, else check recall_objects directly
    const snippets = (customTickets as any).collectBillionContextSnippets(
      customTickets.getTicket(ticketId),
    ) as string[];
    capturedBrief = snippets.join('\n');
    assert.ok(
      capturedBrief.includes('Isolated session diagnostic context snippet'),
      'collectBillionContextSnippets must include session_isolated objects for isolated: sessions',
    );
  } finally {
    await runtime.closeAsync();
  }
});
