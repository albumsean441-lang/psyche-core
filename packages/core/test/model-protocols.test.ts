import test from 'node:test';
import assert from 'node:assert/strict';
import { DecisionGate } from '../src/decision-gate.ts';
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

  // 3. Laya protocol adapter
  const layaRes = await gate.evaluateGroupReplyWillingness({
    roleId: 'r1',
    audienceId: 'g1',
    text: '有没有推荐的番剧？',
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
  assert.equal(requests.at(-1)?.headers['X-API-Key'], 'laya-tok');
  assert.equal(requests.at(-1)?.body.protocol, 'laya');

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
  let seenProtocol: string | null = null;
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
          seenProtocol = body.protocol ?? null;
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
    sessionId: 'im:group:g1',
    turnNo: 1,
    userText: '有人吗？这个怎么弄？',
    directMentioned: false,
    speakerChannelHint: 'im',
    speakerExternalUserId: 'u1',
    nowIso: '2026-12-09T11:00:00Z',
  });
  assert.equal(seenProtocol, 'laya');
  assert.equal(dshCalled, 0);
  assert.equal(cue1.groupFunnelDecision?.fallbackUsed, true);
  assert.ok(runtime.getDegradationHints().some((h) => h.code === 'decision_endpoint_error'));

  // 3. Once Laya endpoint returns valid JSON, hint clears
  returnHtml = false;
  const cue2 = await runtime.prepareTurnCue({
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
    sessionId: 'im:group:g1',
    roleId: 'companion-default',
    audienceId: 'im:im:group:g1',
    fieldType: 'public_group',
    recentMessages: [],
    nowIso: '2026-12-09T11:05:00Z',
    traceId: 'idle_backfill_test',
  });
  const missingAfter = runtime.storage.living.listMemoriesMissingEmbeddingModel('openai:BAAI/bge-m3', 10);
  assert.equal(missingAfter.length, 0);
  runtime.close();
});
