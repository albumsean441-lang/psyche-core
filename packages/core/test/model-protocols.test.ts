import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLayaSystemOnePayload,
  DecisionGate,
  extractScoreFromClassifierPayload,
  resolveHttpClassifierUrl,
} from '../src/decision-gate.ts';
import { createDefaultEmbeddingProvider, resolveEmbeddingProtocol } from '../../memory/src/embeddings.ts';
import { CompanionLabRuntime, parseProviderModelRef } from '../src/plugin.ts';
import { resolveCompanionLabConfig } from '../src/config.ts';

test('DecisionGate direct protocols (openai_chat, ollama, laya, jev) bypass DSH llm and support DSH fallback', async () => {
  let dshCalled = 0;
  const requests: Array<{ url: string; headers: Record<string, string>; body: any }> = [];

  const gate = new DecisionGate({
    resolveDecisionLlm: () => ({
      async complete() {
        dshCalled += 1;
        return { text: '{"score":0.82,"reason":"dsh_fb"}' };
      },
    }),
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      requests.push({
        url: urlStr,
        headers: (init?.headers as Record<string, string>) ?? {},
        body: parsedBody,
      });

      if (urlStr.endsWith('/v1/chat/completions')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '<think>checking</think>{"score":0.79,"reason":"direct_oai"}' } }],
          }),
          { status: 200 },
        );
      }
      if (urlStr.endsWith('/api/chat')) {
        return new Response(
          JSON.stringify({ message: { content: '{"score":0.74,"reason":"local_ollama"}' } }),
          { status: 200 },
        );
      }
      if (urlStr.includes('/laya')) {
        return new Response(
          JSON.stringify({ reply_probability: 0.71, reason: 'laya_hook' }),
          { status: 200 },
        );
      }
      if (urlStr.includes('/jev')) {
        return new Response(
          JSON.stringify({ results: [{ index: 0, relevance_score: 0.88 }] }),
          { status: 200 },
        );
      }
      return new Response('down', { status: 503 });
    }) as typeof fetch,
  });

  // 1. Direct OpenAI chat bypasses DSH ctx.llm
  const oaiRes = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '谁知道这个报错怎么修？',
    config: {
      backend: 'openai_chat',
      endpointUrl: 'https://small.example.com/v1',
      model: 'qwen2.5-0.5b',
      apiKey: 'sk-dec',
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(oaiRes.backend, 'openai_chat');
  assert.equal(oaiRes.shouldReply, true);
  assert.equal(oaiRes.score, 0.79);
  assert.equal(dshCalled, 0);
  assert.equal(requests.at(-1)?.headers.Authorization, 'Bearer sk-dec');

  // 2. Direct Ollama bypasses DSH ctx.llm
  const ollamaRes = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '今晚开黑吗？',
    config: {
      backend: 'ollama',
      endpointUrl: 'http://127.0.0.1:11434',
      model: 'qwen3:0.6b',
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(ollamaRes.backend, 'ollama');
  assert.equal(ollamaRes.shouldReply, true);
  assert.equal(requests.at(-1)?.body.think, false);
  assert.equal(dshCalled, 0);

  // 3. Laya protocol adapter (auto-appends /v1/systemone, sends Jev System-1 payload, supports both System-1 & legacy flat JSON)
  const layaRes = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '有没有推荐的番剧？',
    senderName: '小明',
    recentTurns: ['小红: 周末好无聊'],
    config: {
      backend: 'http_classifier',
      httpProtocol: 'laya',
      endpointUrl: 'https://scorer.example.com/laya',
      apiKey: 'laya-tok',
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(layaRes.backend, 'http_classifier');
  assert.equal(layaRes.score, 0.71);
  assert.equal(requests.at(-1)?.url, 'https://scorer.example.com/laya/v1/systemone');
  assert.equal(requests.at(-1)?.headers['X-API-Key'], 'laya-tok');
  assert.equal(requests.at(-1)?.body.model, 'multilingual');
  assert.ok(String(requests.at(-1)?.body.state).includes('小明: 有没有推荐的番剧？'));
  assert.ok(requests.at(-1)?.body.questions?.intent);
  assert.ok(requests.at(-1)?.body.questions?.addressed);

  // Users with a custom scoring path still expect the original flat Laya request.
  await gate.evaluateGroupReplyWillingness({
    roleId: 'r2',
    audienceId: 'g2',
    text: '有人用过吗？',
    recentTurns: ['甲: 这个库刚发布'],
    config: {
      backend: 'http_classifier',
      httpProtocol: 'laya',
      endpointUrl: 'https://scorer.example.com/laya/score',
    },
  });
  const legacy = requests.at(-1)!;
  assert.equal(legacy.url, 'https://scorer.example.com/laya/score');
  assert.equal(legacy.body.protocol, 'laya');
  assert.equal(legacy.body.role_id, 'r2');
  assert.equal(legacy.body.audience_id, 'g2');
  assert.equal(legacy.body.input, '有人用过吗？');
  assert.deepEqual(legacy.body.recent_turns, ['甲: 这个库刚发布']);
  assert.equal(legacy.body.questions, undefined);

  // 4. JEV / reranker protocol adapter
  const jevRes = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '这个方案稳不稳？',
    config: {
      backend: 'http_classifier',
      httpProtocol: 'jev',
      endpointUrl: 'https://scorer.example.com/jev',
      model: 'jev-reranker-v1',
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(jevRes.backend, 'http_classifier');
  assert.equal(jevRes.score, 0.88);
  assert.equal(requests.at(-1)?.body.protocol, 'jev');
  assert.equal(dshCalled, 0);

  // 5. Failed external endpoint falls back to DSH ctx.llm when fallbackToDshOnError=true
  const fbRes = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '大家觉得呢？',
    config: {
      backend: 'http_classifier',
      httpProtocol: 'laya',
      endpointUrl: 'https://scorer.example.com/down',
      fallbackToDshOnError: true,
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(fbRes.backend, 'dsh_llm');
  assert.equal(fbRes.fallbackUsed, true);
  assert.equal(fbRes.score, 0.82);
  assert.equal(dshCalled, 1);

  // 6. With fallbackToDshOnError=false, degrades directly to rule_only without waking DSH ctx.llm
  const noDshFb = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '哈哈',
    config: {
      backend: 'http_classifier',
      endpointUrl: 'https://scorer.example.com/down',
      fallbackToDshOnError: false,
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(noDshFb.backend, 'rule_only');
  assert.equal(noDshFb.fallbackUsed, true);
  assert.equal(dshCalled, 1);
});

test('Multi-protocol Embedding adapters support OpenAI, Ollama (v2 & legacy), Gemini, DashScope, and Cohere with safe fallback', async () => {
  assert.equal(resolveEmbeddingProtocol({ baseUrl: 'http://127.0.0.1:11434', model: 'nomic-embed-text' }), 'ollama');
  assert.equal(resolveEmbeddingProtocol({ baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'text-embedding-004' }), 'gemini');
  assert.equal(resolveEmbeddingProtocol({ baseUrl: 'https://dashscope.aliyuncs.com', model: 'text-embedding-v3' }), 'dashscope');
  assert.equal(resolveEmbeddingProtocol({ baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'text-embedding-v3' }), 'openai');
  assert.equal(resolveEmbeddingProtocol({ baseUrl: 'https://api.cohere.com/v2', model: 'embed-v4.0' }), 'cohere');

  const seenUrls: string[] = [];
  const fetchMock = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    seenUrls.push(u);
    const headers = (init?.headers as Record<string, string>) ?? {};
    const body = init?.body ? JSON.parse(String(init.body)) : {};

    if (u === 'https://emb.example.com/v1/embeddings') {
      assert.equal(body.dimensions, 256);
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }] }), { status: 200 });
    }
    if (u === 'http://127.0.0.1:11434/api/embed') {
      return new Response('not found', { status: 404 });
    }
    if (u === 'http://127.0.0.1:11434/api/embeddings') {
      return new Response(JSON.stringify({ embedding: [0.4, 0.5] }), { status: 200 });
    }
    if (u.includes(':batchEmbedContents')) {
      assert.equal(headers['x-goog-api-key'], 'gm-key');
      return new Response(JSON.stringify({ embeddings: [{ values: [0.6, 0.7, 0.8] }] }), { status: 200 });
    }
    if (u.includes('/services/embeddings/text-embedding/text-embedding')) {
      assert.equal(headers.Authorization, 'Bearer ds-key');
      return new Response(JSON.stringify({ output: { embeddings: [{ text_index: 0, embedding: [0.9, 0.1] }] } }), { status: 200 });
    }
    if (u === 'https://api.cohere.com/v2/embed') {
      return new Response(JSON.stringify({ embeddings: { float: [[0.2, 0.8, 0.5]] } }), { status: 200 });
    }
    return new Response('err', { status: 500 });
  }) as typeof fetch;

  const oai = createDefaultEmbeddingProvider({
    protocol: 'openai',
    baseUrl: 'https://emb.example.com/v1/embeddings',
    model: 'BAAI/bge-m3',
    outputDims: 256,
    fetchImpl: fetchMock,
  });
  const oaiRes = await oai.embedBatch(['hello']);
  assert.equal(oaiRes.modelId, 'openai:BAAI/bge-m3');
  assert.equal(oaiRes.dims, 3);
  assert.equal(oaiRes.fallbackUsed, false);

  const ollama = createDefaultEmbeddingProvider({
    protocol: 'ollama',
    model: 'nomic-embed-text',
    fetchImpl: fetchMock,
  });
  const ollamaRes = await ollama.embedBatch(['hi']);
  assert.equal(ollamaRes.modelId, 'ollama:nomic-embed-text');
  assert.equal(ollamaRes.dims, 2);
  assert.equal(ollamaRes.fallbackUsed, false);

  const gemini = createDefaultEmbeddingProvider({
    protocol: 'gemini',
    model: 'models/text-embedding-004',
    apiKey: 'gm-key',
    outputDims: 512,
    fetchImpl: fetchMock,
  });
  const geminiRes = await gemini.embedBatch(['test']);
  assert.equal(geminiRes.modelId, 'gemini:text-embedding-004');
  assert.equal(geminiRes.dims, 3);
  assert.equal(geminiRes.fallbackUsed, false);

  const dash = createDefaultEmbeddingProvider({
    protocol: 'dashscope',
    model: 'text-embedding-v3',
    apiKey: 'ds-key',
    fetchImpl: fetchMock,
  });
  const dashRes = await dash.embedBatch(['测试']);
  assert.equal(dashRes.modelId, 'dashscope:text-embedding-v3');
  assert.equal(dashRes.dims, 2);

  const cohere = createDefaultEmbeddingProvider({
    protocol: 'cohere',
    model: 'embed-v4.0',
    apiKey: 'co-key',
    fetchImpl: fetchMock,
  });
  const cohereRes = await cohere.embedBatch(['cohere']);
  assert.equal(cohereRes.modelId, 'cohere:embed-v4.0');
  assert.equal(cohereRes.dims, 3);

  // Broken remote endpoint falls back cleanly with local modelId so SQLite vector spaces never mix
  const broken = createDefaultEmbeddingProvider({
    protocol: 'openai',
    baseUrl: 'https://down.example.com/v1',
    model: 'bge-m3',
    localDims: 64,
    fetchImpl: fetchMock,
  });
  const fbRes = await broken.embedOne('fallback');
  assert.equal(fbRes.fallbackUsed, true);
  assert.equal(fbRes.modelId, 'local-ngram-hash-64');
  assert.equal(fbRes.dims, 64);
});

test('CompanionLabRuntime hot-reloads new decision & embedding protocols via syncLiveConfig', () => {
  let rawCfg: Record<string, unknown> = {
    dbPath: ':memory:',
    sidecar: { enabled: false },
    embeddings: { protocol: 'local_hash', localDims: 128 },
    decision: { backend: 'dsh_llm', httpProtocol: 'auto', fallbackToDshOnError: true },
  };
  const runtime = new CompanionLabRuntime(
    resolveCompanionLabConfig(rawCfg),
    {
      liveConfigReader: () => resolveCompanionLabConfig(rawCfg),
    },
  );
  assert.equal(runtime.embedder.modelId, 'local-ngram-hash-128');
  assert.equal(runtime.decisionGate.resolveEffectiveConfig().backend, 'dsh_llm');

  rawCfg = {
    ...rawCfg,
    embeddings: { protocol: 'ollama', baseUrl: 'http://127.0.0.1:11434', model: 'bge-m3', localDims: 128 },
    decision: {
      backend: 'http_classifier',
      httpProtocol: 'jev',
      fallbackToDshOnError: false,
      endpointUrl: 'https://scorer.local/jev',
    },
  };
  runtime.syncLiveConfig();
  assert.equal(runtime.embedder.modelId, 'ollama:bge-m3');
  const dec = runtime.decisionGate.resolveEffectiveConfig();
  assert.equal(dec.backend, 'http_classifier');
  assert.equal(dec.httpProtocol, 'jev');
  assert.equal(dec.fallbackToDshOnError, false);
  runtime.close();
});

test('parseProviderModelRef handles provider/model slash values without losing DSH fallback route', () => {
  assert.deepEqual(parseProviderModelRef('opencode-go/hy4-flash', ''), {
    provider: 'opencode-go',
    model: 'hy4-flash',
  });
  assert.deepEqual(parseProviderModelRef('opencode-go/hy4-flash', 'laya-v1', true), {
    provider: 'opencode-go',
    model: 'hy4-flash',
  });
  assert.deepEqual(parseProviderModelRef('opencode-go', 'hy4-flash'), {
    provider: 'opencode-go',
    model: 'hy4-flash',
  });
  assert.equal(parseProviderModelRef('opencode-go', ''), null);
});

test('prepareTurnCue passes httpProtocol & fallbackToDshOnError, detects HTML SPA responses in health diagnostics, and backfills vectors on idle', async () => {
  let seenUrl: string | null = null;
  let seenHasSystemOneQuestions = false;
  let returnHtml = true;
  let dshCalled = 0;

  const runtime = new CompanionLabRuntime(
    resolveCompanionLabConfig({
      dbPath: ':memory:',
      sidecar: { enabled: false },
      embeddings: {
        protocol: 'openai',
        baseUrl: 'https://emb.example.com/v1',
        model: 'BAAI/bge-m3',
        localDims: 64,
      },
      decision: {
        enabled: true,
        backend: 'http_classifier',
        httpProtocol: 'laya',
        fallbackToDshOnError: false,
        endpointUrl: 'https://ai.example.com/laya',
        groupReplyThreshold: 0.6,
      },
    }),
    {
      decisionLlm: {
        async complete() {
          dshCalled += 1;
          return { text: '{"score":0.9,"reason":"dsh"}' };
        },
      },
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        const u = String(url);
        if (u.includes('/laya')) {
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          seenUrl = u;
          seenHasSystemOneQuestions = Boolean(body.questions?.intent && body.questions?.addressed);
          if (returnHtml) {
            return new Response('<!doctype html><html><title>New API</title></html>', {
              status: 200,
              headers: { 'content-type': 'text/html; charset=utf-8' },
            });
          }
          return new Response(JSON.stringify({ reply_probability: 0.85, reason: 'laya_ok' }), { status: 200 });
        }
        if (u.includes('/embeddings')) {
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          const inputs = Array.isArray(body.input) ? body.input : [];
          return new Response(
            JSON.stringify({
              data: inputs.map((_: unknown, idx: number) => ({ index: idx, embedding: [0.5, 0.25, 0.75, 0.1] })),
            }),
            { status: 200 },
          );
        }
        return new Response('not found', { status: 404 });
      }) as typeof fetch,
    },
  );

  // 1. Bind group session via ensureImScopeBound and insert historical memory indexed only with old local-ngram-hash-128
  runtime.ensureImScopeBound(
    'im:group:g1',
    { channel: 'im', conversationType: 'group', chatId: 'g1', senderId: 'u1' },
    '2026-12-09T10:00:00Z',
  );
  runtime.storage.insertMemory({
    memId: 'mem_legacy_1',
    roleId: 'companion-default',
    audienceId: 'im:im:group:g1',
    visibility: 'group_public',
    kind: 'semantic_fact',
    epistemicKind: 'reality',
    title: '群友喜欢猫',
    content: '周末常讨论猫猫',
    firstPersonCue: '群友喜欢猫',
    checksum: 'legacy_checksum_1',
    ingestedAt: '2026-12-09T10:00:00Z',
    sourceKind: 'chat',
  });
  runtime.storage.upsertMemoryVecChunk({
    memId: 'mem_legacy_1',
    chunkSeq: 0,
    chunkText: '群友喜欢猫\n周末常讨论猫猫',
    modelId: 'local-ngram-hash-128',
    embedding: new Float32Array(128),
    contentHash: 'legacy_hash',
  });

  // 2. prepareTurnCue on public_group: must pass httpProtocol='laya' & fallbackToDshOnError=false,
  //    detect HTML SPA page, NOT call DSH llm (since fallbackToDshOnError=false), and surface health hint
  const cue1 = await runtime.prepareTurnCue({
    traceId: 'decision-fallback',
    sessionId: 'im:group:g1',
    turnNo: 1,
    userText: '有人吗？这个怎么弄？',
    directMentioned: false,
    speakerChannelHint: 'im',
    speakerExternalUserId: 'u1',
    nowIso: '2026-12-09T11:00:00Z',
  });
  assert.equal(seenUrl, 'https://ai.example.com/laya/v1/systemone');
  assert.equal(seenHasSystemOneQuestions, true);
  assert.equal(dshCalled, 0);
  assert.equal(cue1.groupFunnelDecision?.fallbackUsed, true);
  assert.ok(runtime.getDegradationHints().some((h) => h.code === 'decision_endpoint_error'));

  // 3. Once Laya endpoint returns valid JSON, hint clears
  returnHtml = false;
  const cue2 = await runtime.prepareTurnCue({
    traceId: 'decision-recovered',
    sessionId: 'im:group:g1',
    turnNo: 2,
    userText: '有人吗？这个怎么弄？',
    directMentioned: false,
    speakerChannelHint: 'im',
    speakerExternalUserId: 'u1',
    nowIso: '2026-12-09T11:01:00Z',
  });
  assert.equal(cue2.groupFunnelDecision?.backend, 'http_classifier');
  assert.equal(cue2.groupFunnelDecision?.score, 0.85);
  assert.equal(runtime.getDegradationHints().some((h) => h.code === 'decision_endpoint_error'), false);

  // 4. Idle maintenance backfills historical memory into openai:BAAI/bge-m3 chunks
  await runtime.runIdleMaintenance({
    personId: null,
    roleId: 'companion-default',
    audienceId: 'im:im:group:g1',
    fieldType: 'public_group',
    windowMetrics: runtime.buildWindowMetricsFromAudit('im:im:group:g1'),
    nowIso: '2026-12-09T11:05:00Z',
    traceId: 'idle_backfill_test',
  });
  const missingAfter = runtime.storage.living.listMemoriesMissingEmbeddingModel('openai:BAAI/bge-m3', 10);
  assert.equal(missingAfter.length, 0);
  runtime.close();
});

test('Laya System-1 (/v1/systemone) URL normalization, calibrated group scoring, and debounce completeness', async () => {
  assert.equal(
    resolveHttpClassifierUrl('https://ai.example.com/laya', 'laya'),
    'https://ai.example.com/laya/v1/systemone',
  );
  assert.equal(
    resolveHttpClassifierUrl('https://ai.example.com/laya/', 'laya'),
    'https://ai.example.com/laya/v1/systemone',
  );
  assert.equal(
    resolveHttpClassifierUrl('https://ai.example.com/laya/v1/systemone', 'laya'),
    'https://ai.example.com/laya/v1/systemone',
  );
  assert.equal(
    resolveHttpClassifierUrl('https://custom.local/v1/score', 'laya'),
    'https://custom.local/v1/score',
  );

  // Calibrated System-1 response cases (mirrors live multilingual laya-serve outputs)
  const openHelp = extractScoreFromClassifierPayload(
    {
      model: 'laya-rl-agent',
      answers: {
        intent: {
          type: 'choice',
          choice: 'open_question_or_help',
          probabilities: {
            open_question_or_help: 0.84,
            engaging_topic: 0.04,
            two_person_or_noise: 0.1,
            tell_bot_quiet: 0.02,
          },
        },
        addressed: {
          type: 'choice',
          choice: 'other_human',
          probabilities: { group_or_bot: 0.23, other_human: 0.77 },
        },
      },
    },
    'laya',
    { interjectionWeight: 0.7 },
  );
  assert.ok(openHelp && openHelp.score >= 0.85, `expected >= 0.85, got ${openHelp?.score}`);
  assert.match(openHelp!.reason, /^laya:open_question_or_help/);

  // Direct 2-person follow-up ("你都开发了什么") must be skipped via directed_peer penalty
  const peerFollowup = extractScoreFromClassifierPayload(
    {
      model: 'laya-rl-agent',
      answers: {
        intent: {
          type: 'choice',
          choice: 'engaging_topic',
          probabilities: {
            open_question_or_help: 0.08,
            engaging_topic: 0.66,
            two_person_or_noise: 0.26,
            tell_bot_quiet: 0.0,
          },
        },
        addressed: {
          type: 'choice',
          choice: 'other_human',
          probabilities: { group_or_bot: 0.03, other_human: 0.97 },
        },
      },
    },
    'laya',
    { interjectionWeight: 0.7 },
  );
  assert.ok(peerFollowup && peerFollowup.score < 0.55, `expected < 0.55, got ${peerFollowup?.score}`);
  assert.match(peerFollowup!.reason, /^laya:directed_peer/);

  // Explicit stop ("机器人别插嘴") hard veto
  const quietVeto = extractScoreFromClassifierPayload(
    {
      model: 'laya-rl-agent',
      answers: {
        intent: {
          type: 'choice',
          choice: 'tell_bot_quiet',
          probabilities: {
            open_question_or_help: 0.0,
            engaging_topic: 0.0,
            two_person_or_noise: 0.0,
            tell_bot_quiet: 1.0,
          },
        },
      },
    },
    'laya',
  );
  assert.ok(quietVeto && quietVeto.score <= 0.05);
  assert.match(quietVeto!.reason, /^laya:tell_bot_quiet/);

  // Classification as a bystander outweighs being mentioned as the topic.
  const aboutBot = extractScoreFromClassifierPayload(
    {
      model: 'laya-rl-agent',
      answers: {
        intent: {
          type: 'choice',
          choice: 'two_person_or_noise',
          probabilities: {
            open_question_or_help: 0.04,
            engaging_topic: 0.28,
            two_person_or_noise: 0.51,
            tell_bot_quiet: 0.16,
          },
        },
        addressed: {
          type: 'choice',
          choice: 'group_or_bot',
          probabilities: { group_or_bot: 0.73, other_human: 0.27 },
        },
      },
    },
    'laya',
    { interjectionWeight: 0.7 },
  );
  assert.ok(aboutBot && aboutBot.score < 0.6, `expected < 0.6, got ${aboutBot?.score}`);
  assert.match(aboutBot!.reason, /^laya:two_person_or_noise/);

  // Pure noise ("人机" / "[图片]") stays near 0
  const pureNoise = extractScoreFromClassifierPayload(
    {
      model: 'laya-rl-agent',
      answers: {
        intent: {
          type: 'choice',
          choice: 'two_person_or_noise',
          probabilities: {
            open_question_or_help: 0.01,
            engaging_topic: 0.04,
            two_person_or_noise: 0.9,
            tell_bot_quiet: 0.05,
          },
        },
        addressed: {
          type: 'choice',
          choice: 'other_human',
          probabilities: { group_or_bot: 0.05, other_human: 0.95 },
        },
      },
    },
    'laya',
    { interjectionWeight: 0.7 },
  );
  assert.ok(pureNoise && pureNoise.score < 0.1);

  // Debounce completeness via /v1/systemone
  const debouncePayload = buildLayaSystemOnePayload({
    task: 'debounce_completeness',
    text: '等等，我刚想说',
    recentTurns: [],
  });
  assert.equal(debouncePayload.model, 'multilingual');
  assert.ok((debouncePayload.questions as Record<string, unknown>).completeness);

  const compRes = extractScoreFromClassifierPayload(
    {
      model: 'laya-rl-agent',
      answers: {
        completeness: {
          type: 'choice',
          choice: 'incomplete',
          probabilities: { complete: 0.22, incomplete: 0.78 },
        },
      },
    },
    'laya',
  );
  assert.ok(compRes && compRes.score === 0.22);
  assert.match(compRes!.reason, /^laya:incomplete/);

  // End-to-end DecisionGate call against mocked /v1/systemone server
  let seenBody: any = null;
  const gate = new DecisionGate({
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(url), 'https://ai.example.com/laya/v1/systemone');
      seenBody = JSON.parse(String(init?.body ?? '{}'));
      return new Response(
        JSON.stringify({
          model: 'laya-rl-agent',
          answers: {
            intent: {
              type: 'choice',
              choice: 'engaging_topic',
              probabilities: {
                open_question_or_help: 0.17,
                engaging_topic: 0.81,
                two_person_or_noise: 0.01,
                tell_bot_quiet: 0.01,
              },
            },
            addressed: {
              type: 'choice',
              choice: 'group_or_bot',
              probabilities: { group_or_bot: 0.81, other_human: 0.19 },
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch,
  });

  const decision = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '大家觉得 Codex 和 Claude Code 哪个好用？',
    senderName: '测试成员甲',
    recentTurns: ['测试成员乙: 最近写代码好累'],
    config: {
      backend: 'http_classifier',
      httpProtocol: 'laya',
      endpointUrl: 'https://ai.example.com/laya',
      apiKey: 'secret-tok',
      groupReplyThreshold: 0.6,
    },
  });
  assert.equal(decision.backend, 'http_classifier');
  assert.equal(decision.fallbackUsed, false);
  assert.equal(decision.shouldReply, true);
  assert.ok(decision.score >= 0.9);
  assert.equal(seenBody?.model, 'multilingual');
  assert.ok(String(seenBody?.state).includes('Recent chat:\n测试成员乙: 最近写代码好累'));
  assert.ok(String(seenBody?.state).includes('Latest message:\n测试成员甲: 大家觉得 Codex 和 Claude Code 哪个好用？'));
});

test('even a high model score cannot volunteer an opinion on other people, noise, or an unaddressed tone complaint',async()=>{
  let asked=0;
  const gate=new DecisionGate({resolveDecisionLlm:()=>({async complete(){asked++;return {text:'{"score":0.99}'}}})});
  const check=(text:string,opts:object={})=>gate.evaluateGroupReplyWillingness({
    roleId:'agent',audienceId:'g',fieldType:'public_group',text,
    config:{backend:'dsh_llm',groupReplyThreshold:0.6},...opts,
  });
  for(const s of ['一直不清楚为什么会让人觉得阴阳怪气','她这话像贴吧里出来的','我今天难过到崩溃','大家觉得他到底想干什么？','她到底什么心态','别这么说','你是不是在挖苦我','[图片]']){
    assert.equal((await check(s)).shouldReply,false,s);
  }
  assert.equal((await check('哪款软件好用？',{replyToPeer:true})).shouldReply,false);
  assert.equal(asked,0);
  for(const s of ['看起来好像是昨天的','你俩凑个队吗？','勉强还能玩','哈哈','群友吗','我觉得还是原来的版本好用','他又输了三把','昨晚的']) {
    assert.equal((await check(s)).shouldReply,false,s);
  }
  for(const s of ['谁知道怎么修这个报错？','大家怎么看这个方案？','有没有人一起玩','我终于上岸了','请问什么叫阴阳怪气','来个笑话吧',
    '看看我刚刚画的风景','我终于把作品画完了','想找个人聊聊','客户端启动失败了','有没有人能陪我聊聊，我真的很难过']) {
    assert.equal((await check(s)).shouldReply,true,s);
  }
  const local=(text:string)=>check(text,{config:{backend:'rule_only',groupReplyThreshold:0.6}});
  for (const s of ['你们昨天也在吗','他一开口就问群友什么段位','有人说这个没用','群友吗']) {
    assert.equal((await local(s)).shouldReply,false,s);
  }
  for (const s of ['看看我画的头像','大家怎么看这个方案','想找个人聊聊']) {
    assert.equal((await local(s)).shouldReply,true,s);
  }
  assert.equal((await check('？',{recentReplyToSpeaker:true})).shouldReply,true);
  assert.equal((await check('你是不是在挖苦我？',{quotedReplyToRole:true})).shouldReply,true);
  assert.equal((await check('[图片]',{directMentioned:true})).shouldReply,true);
  assert.equal((await check('这个词又出现了',{termOffer:true})).shouldReply,true);
});
