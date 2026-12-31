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
    assert.ok(!obsRows.some((o) => o.outcome_code === 'DELIVERED_OK'), 'IM generation alone cannot establish delivery');
    assert.ok(obsRows.some((o) => o.outcome_code === 'SM_RATE_LIMITED_429' && o.missingness_class === 'STRUCTURAL_MISSING'));
  } finally {
    await runtime.closeAsync();
  }
});

test('DSH request compatibility records terminal failures, preserving retry, cancellation and success', async () => {
  const { ctx, listeners } = createMockCtx();
  const runtime = mountCompanionLab(ctx as any, {
    dbPath: ':memory:', roleId: 'psyche', sidecar: {enabled:false}, apiServer: {enabled:false},
  });
  try {
    const legacy = listeners.get('agent/request-error')?.[0]?.fn;
    const finish = listeners.get('agent/request-finish')?.[0]?.fn;
    assert.ok(legacy && finish);
    for (const event of ['agent/request-error', 'agent/request-finish']) {
      assert.deepEqual(listeners.get(event)?.[0]?.opts, { global: true, prepend: true });
    }
    const base = {agent: {id:'session-probe'}, turn:2, step:3, config:{provider:'probe',model:'tiny'}};
    const failure = {status:429,code:'RATE_LIMIT',message:'back off',requestId:'private-request-id'};
    let calls = 0;
    const next = async () => { calls++; };
    const retry = {kind:'retry', beforeResend: async()=>{}};
    for (const kind of ['stop','aborted','tool-calls','max-tokens']) {
      await finish({...base, reason:{kind,failure}}, next);
    }
    const failed = {...base, reason:{kind:'error',failure}};
    assert.equal(await finish(failed,async()=>retry),retry);
    assert.equal(await legacy({...base, failure},async()=>retry),retry);
    await finish({...failed,signal:AbortSignal.abort()},next);
    await legacy({...base, failure:{code:'ABORTED',message:'cancelled'}},next);
    await assert.rejects(async () => finish(failed,async()=>{throw new Error('host error')}),/host error/);
    assert.equal(runtime.storage.domain.listTurnTelemetry({limit:10}).length,0);

    await legacy({...base, config:undefined,provider:'legacy',failure},next);
    await finish({...failed,turn:3,reason:{kind:'error',failure:{code:'QUOTA_EXHAUSTED',message:'no balance'}}},next);
    await finish({...failed,turn:4,reason:{kind:'error',failure:{code:'RATE_LIMIT',message:'private-provider-detail'}}},next);
    assert.equal(calls,9);
    const rows = runtime.storage.domain.listTurnTelemetry({limit:10});
    assert.equal(rows.length,3);
    assert.equal(rows.find(r=>r.turnNo===4)?.l3SkipReason,'SM_RATE_LIMITED_429');
    const previous = rows.find(r=>r.turnNo===2)!;
    assert.equal(previous.l3SkipReason,'SM_RATE_LIMITED_429');
    assert.equal(previous.provider,'legacy');
    const modern = rows.find(r=>r.turnNo===3)!;
    assert.equal(modern.l3SkipReason,'SM_QUOTA_EXHAUSTED');
    assert.equal(modern.provider,'probe');
    assert.equal(modern.model,'tiny');
    assert.equal(modern.stepNo,3);
    const observations = runtime.storage.connection.prepare('SELECT * FROM channel_observations WHERE session_id = ?').all('session-probe');
    assert.doesNotMatch(JSON.stringify([rows,observations]),/private-request-id|private-provider-detail/);
  } finally { await runtime.closeAsync(); }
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

test('dsh-im QQ group turns with stripped @mention never return pre-step reject (prevents TURN_BLOCKED)', async () => {
  const { ctx, listeners } = createMockCtx();
  const runtime = mountCompanionLab(ctx as any, {
    dbPath: ':memory:',
    roleId: 'companion-default',
    sidecar: { enabled: false },
    apiServer: { enabled: false },
    decision: { enabled: true, backend: 'rule_only', groupReplyThreshold: 0.6 },
  });

  try {
    const preStep = listeners.get('agent/pre-step')![0];
    // QQ payload shape after mention stripping: no @bot token, no channel/chatId fields
    const qqMessages = [
      {
        role: 'user',
        source: { kind: 'user' },
        content: [
          {
            type: 'text',
            text: '<dsh_im_source>{"conversationType":"group","senderId":"USER_A","senderName":"测试成员甲"}</dsh_im_source>\n\n早上好',
          },
        ],
      },
    ];

    const decision = (await preStep.fn(
      {
        agent: { id: 'sess_qq_morning', session: { id: 'sess_qq_morning', events: [] } },
        turn: 3,
        step: 1,
        signal: new AbortController().signal,
        messages: qqMessages,
      },
      async () => ({ kind: 'enter', startsRequestSeries: true, messages: qqMessages }),
    )) as { kind: string; messages: unknown[] };

    assert.equal(decision.kind, 'enter', 'QQ @mention-stripped greeting must enter instead of TURN_BLOCKED');
    assert.equal(runtime.getLastUserTurnMeta('sess_qq_morning')?.directMentioned, true);

    // Even when skipMainModel would trigger (e.g. third-party bot flag on an IM session),
    // pre-step must NEVER return { kind: 'reject' } on IM-bridged sessions.
    const botMsgs = [
      {
        role: 'user',
        source: { kind: 'user' },
        content: [
          {
            type: 'text',
            text: '<dsh_im_source>{"conversationType":"group","senderId":"bot_999","isBot":true}</dsh_im_source>\n\n战绩查询',
          },
        ],
      },
    ];
    const botDecision = (await preStep.fn(
      {
        agent: { id: 'sess_qq_morning', session: { id: 'sess_qq_morning', events: [] } },
        turn: 4,
        step: 1,
        signal: new AbortController().signal,
        messages: botMsgs,
      },
      async () => ({ kind: 'enter', messages: botMsgs }),
    )) as { kind: string };
    assert.equal(botDecision.kind, 'enter', 'IM-bridged sessions must never emit pre-step reject -> TURN_BLOCKED');
    const botNotices = (botDecision as { messages?: Array<{ content?: Array<{ text?: string }> }> }).messages ?? [];
    assert.ok(
      botNotices.some((m) => String(m.content?.[0]?.text ?? '').includes('group_skip')),
      'IM-bridged skipMainModel turn should inject silent group_skip directive instead of rejecting',
    );
  } finally {
    await runtime.closeAsync();
  }
});

test('decision.apiKey and decision.maxTokens up to 128 propagate cleanly and syncLiveConfig updates resolver roleId', async () => {
  const { ctx } = createMockCtx();
  let capturedAuth = '';
  let capturedMaxTokens = 0;
  let liveRoleId = 'role-v1';

  const runtime = mountCompanionLab(
    {
      ...ctx,
      llm: {
        async *stream(req: { maxTokens?: number }) {
          capturedMaxTokens = Number(req.maxTokens ?? 0);
          yield { type: 'text-delta', text: '{"score":0.85,"reason":"ok"}' };
          yield { type: 'finish', reason: { kind: 'stop' } };
        },
      },
    } as any,
    {
      dbPath: ':memory:',
      roleId: { get: () => liveRoleId },
      llmRoute: { provider: 'mock', model: 'mock-flash' },
      sidecar: { enabled: false },
      apiServer: { enabled: false },
      decision: {
        enabled: true,
        backend: 'dsh_llm',
        maxTokens: 112,
        endpointUrl: 'https://classifier.example/score',
        apiKey: 'sk-decision-live',
      },
    } as any,
  );

  try {
    await runtime.prepareTurnCue({
      sessionId: 'sess_dec_align',
      turnNo: 1,
      userText: '帮我看下这段报错',
      traceId: 'trace_dec_1',
      directMentioned: false,
    });
    // Ensure roleId hot reload propagates to unbound Tier 3 resolver
    liveRoleId = 'role-v2';
    runtime.syncLiveConfig();
    assert.equal(runtime.resolver.resolve('sess_unbound_after_reload').roleId, 'role-v2');

    // Verify 32..128 maxTokens ceiling is honored by DecisionGate
    const llmDec = await runtime.decisionGate.evaluateGroupReplyWillingness({
      roleId: 'role-v2',
      audienceId: 'group:1',
      text: '谁懂怎么配吗？',
      config: { backend: 'dsh_llm', maxTokens: 112 },
    });
    assert.equal(llmDec.shouldReply, true);
    assert.equal(capturedMaxTokens, 112);

    // Verify decision.apiKey propagates to HTTP classifier even via a custom fetch Gate
    const { DecisionGate } = await import('../src/decision-gate.ts');
    const httpGate = new DecisionGate({
      getDefaultConfig: () => runtime.config.decision ?? {},
      fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
        capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
        return new Response(JSON.stringify({ score: 0.72, reason: 'ok' }), { status: 200 });
      }) as typeof fetch,
    });
    const httpDec = await httpGate.evaluateGroupReplyWillingness({
      roleId: 'role-v2',
      audienceId: 'group:1',
      text: '怎么配？',
      config: { backend: 'http_classifier' },
    });
    assert.equal(httpDec.shouldReply, true);
    assert.equal(capturedAuth, 'Bearer sk-decision-live');
  } finally {
    await runtime.closeAsync();
  }
});


test('volatile config resolution unwraps Cordis-boxed embeddings, decision, l0Persona, debounce & fastGate', async () => {
  const { buildCompanionConfigSchema } = await import('../src/config.ts');
  const box = <T,>(v: T) => ({ get: () => v });

  const resolved = resolveCompanionLabConfig({
    roleId: box('psyche-custom'),
    sidecar: { enabled: box(false), budgetMs: box(400) },
    embeddings: {
      baseUrl: box('https://emb.example/v1'),
      apiKey: box('sk-secret-emb'),
      model: box('BAAI/bge-m3'),
      localDims: box(256),
    },
    llmRoute: {
      provider: box('deepseek'),
      model: box('deepseek-chat'),
    },
    l0Persona: {
      roleName: box('普赛珂测试'),
      personaBrief: box('冷静、嘴硬但可靠'),
      sampleUtterances: box(['哼，随你便。', '等会儿我看看。']),
      autoCompileViaLlm: box(true),
    },
    decision: {
      enabled: box(true),
      backend: box('http_classifier'),
      provider: box('openai'),
      model: box('gpt-4o-mini'),
      groupReplyThreshold: box(0.32),
      debounceCompleteThreshold: box(0.75),
      maxTokens: box(64),
      timeoutMs: box(2200),
      endpointUrl: box('https://cls.example/score'),
      apiKey: box('sk-secret-dec'),
      apiKeyEnv: box('DEC_KEY'),
      onnxModelPath: box('/tmp/model.onnx'),
    },
    debounce: {
      enabled: box(true),
      minMs: box(900),
      maxMs: box(2400),
      totalCeilingMs: box(6000),
      maxMergedChars: box(4000),
    },
    fastGate: {
      groupHighIntensityWindowSec: box(90),
      groupHighIntensityThreshold: box(6),
      groupHighIntensityCooldownSec: box(120),
      groupInterjectMinIntervalSec: box(60),
      groupInterjectMaxDaily: box(42),
    },
  });

  assert.equal(resolved.roleId, 'psyche-custom');
  assert.equal(resolved.sidecar.enabled, false);
  assert.equal(resolved.sidecar.budgetMs, 400);
  assert.equal(resolved.embeddings?.baseUrl, 'https://emb.example/v1');
  assert.equal(resolved.embeddings?.apiKey, 'sk-secret-emb');
  assert.equal(resolved.embeddings?.model, 'BAAI/bge-m3');
  assert.equal(resolved.embeddings?.localDims, 256);
  assert.equal(resolved.llmRoute?.provider, 'deepseek');
  assert.equal(resolved.l0Persona?.roleName, '普赛珂测试');
  assert.deepEqual(resolved.l0Persona?.sampleUtterances, ['哼，随你便。', '等会儿我看看。']);
  assert.equal(resolved.decision?.backend, 'http_classifier');
  assert.equal(resolved.decision?.provider, 'openai');
  assert.equal(resolved.decision?.model, 'gpt-4o-mini');
  assert.equal(resolved.decision?.groupReplyThreshold, 0.32);
  assert.equal(resolved.decision?.apiKey, 'sk-secret-dec');
  assert.equal(resolved.debounce?.minMs, 900);
  assert.equal(resolved.fastGate?.groupInterjectMaxDaily, 42);

  // Verify schema marks nested fields volatile and marks secret fields cleanly
  const tags: string[] = [];
  const makeNode = (kind: string, shape?: Record<string, unknown>) => {
    const node: any = {
      kind,
      shape,
      default() { return node; },
      loose() { return node; },
      min() { return node; },
      role(r: string) { tags.push(`${kind}:role=${r}`); return node; },
      volatile() { tags.push(`${kind}:volatile`); return node; },
    };
    return node;
  };
  const mockZ = {
    object: (shape: Record<string, unknown>) => makeNode('object', shape),
    string: () => makeNode('string'),
    number: () => makeNode('number'),
    boolean: () => makeNode('boolean'),
    array: () => makeNode('array'),
    union: () => makeNode('union'),
  };
  const schema = buildCompanionConfigSchema(mockZ as any);
  assert.ok(schema.shape.embeddings);
  assert.ok(schema.shape.decision);
  assert.ok(schema.shape.fastGate.shape.groupInterjectMaxDaily);
  assert.ok(tags.includes('string:role=secret'));
  assert.ok(tags.filter((t) => t.endsWith(':volatile')).length >= 25);
});

test('mountCompanionLab configures auto:false on settings and hot-reloads volatile config without restart', async () => {
  const { ctx } = createMockCtx();
  let configureCall: unknown = null;
  const llmCalls: Array<{ provider?: string; model?: string }> = [];
  (ctx as any).llm = {
    async *stream(req: { provider?: string; model?: string }) {
      llmCalls.push({ provider: req.provider, model: req.model });
      yield { type: 'text-delta', text: '{"score":0.82,"reason":"ok"}' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  (ctx as any).inject = (deps: readonly string[], cb: (subCtx: any) => void) => {
    if (deps.includes('settings')) {
      cb({
        effect: (fn: () => void) => fn(),
        settings: {
          configure(opts: unknown) {
            configureCall = opts;
            return () => {};
          },
        },
      });
    }
  };

  let embModel = '';
  let decProvider = '';
  let decModel = '';
  let decBackend = 'rule_only';
  let personaBrief = '初始安静设定';

  const rawConfig = {
    dbPath: ':memory:',
    sidecar: { enabled: { get: () => false } },
    apiServer: { enabled: { get: () => false } },
    embeddings: {
      baseUrl: { get: () => (embModel ? 'http://127.0.0.1:9999/v1' : '') },
      model: { get: () => embModel },
      apiKey: { get: () => 'k' },
      localDims: { get: () => 128 },
    },
    l0Persona: {
      roleName: { get: () => 'Psyche' },
      personaBrief: { get: () => personaBrief },
      sampleUtterances: { get: () => ['嗯。'] },
      autoCompileViaLlm: { get: () => false },
    },
    decision: {
      enabled: { get: () => true },
      backend: { get: () => decBackend },
      provider: { get: () => decProvider },
      model: { get: () => decModel },
      groupReplyThreshold: { get: () => 0.45 },
      debounceCompleteThreshold: { get: () => 0.65 },
      maxTokens: { get: () => 48 },
      timeoutMs: { get: () => 1200 },
    },
  };

  const runtime = mountCompanionLab(ctx as any, rawConfig as any);
  try {
    assert.deepEqual(configureCall, { auto: false });
    assert.ok(runtime.embedder.modelId.startsWith('local-ngram-hash'));
    assert.ok(runtime.activeL0Text.includes('初始安静设定'));

    // Live volatile update simulating DSH Settings edit without plugin restart
    embModel = 'BAAI/bge-m3';
    decBackend = 'dsh_llm';
    decProvider = 'deepseek';
    decModel = 'deepseek-chat';
    personaBrief = '热重载后更毒舌的伙伴设定';

    await runtime.prepareTurnCue({
      sessionId: 'sess_hot_reload',
      turnNo: 1,
      userText: '在群里说句话吧',
      traceId: 'trace_hot_1',
      directMentioned: false,
    });

    assert.equal(runtime.embedder.modelId, 'openai:BAAI/bge-m3');
    assert.ok(runtime.activeL0Text.includes('热重载后更毒舌的伙伴设定'));
    assert.equal(runtime.config.decision?.provider, 'deepseek');
    assert.equal(runtime.config.decision?.model, 'deepseek-chat');

    await runtime.decisionGate.evaluateGroupReplyWillingness({
      roleId: 'companion-default',
      audienceId: 'group:123',
      fieldType: 'public_group',
      recentTurns: ['A: 今天好无聊'],
      text: '有人在吗',
    });
    assert.ok(llmCalls.some((c) => c.provider === 'deepseek' && c.model === 'deepseek-chat'));
  } finally {
    await runtime.closeAsync();
  }
});
