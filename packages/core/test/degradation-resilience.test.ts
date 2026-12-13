import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CompanionLabRuntime,
  defaultCompanionLabConfig,
  mountCompanionLab,
} from '../src/index.ts';
import { SidecarProcessManager } from '../../sidecar-client/src/index.ts';

test('SidecarProcessManager rejects cleanly with bilingual ENOENT message when Python binary is missing', async () => {
  const mgr = new SidecarProcessManager();
  await assert.rejects(
    () =>
      mgr.start({
        pythonBin: 'nonexistent-python-binary-psyche-test-99999',
        pythonRootDir: process.cwd(),
        startupTimeoutMs: 2000,
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.match(err.message, /ENOENT/);
      assert.match(err.message, /未检测到 Python/);
      assert.match(err.message, /Python executable not found/);
      return true;
    },
  );
});

test('Zero-Python graceful degradation: host mount, dialogue cue, RSI, distillation, Tier-3 sandbox & health diagnostics', async () => {
  const warnings: string[] = [];
  const infos: string[] = [];
  const listeners = new Map<string, Array<(...args: any[]) => unknown>>();

  const fakeCtx = {
    on(event: string, fn: (...args: any[]) => unknown) {
      const list = listeners.get(event) ?? [];
      list.push(fn);
      listeners.set(event, list);
      return () => {};
    },
    logger: {
      info: (...args: unknown[]) => infos.push(args.map(String).join(' ')),
      warn: (...args: unknown[]) => warnings.push(args.map(String).join(' ')),
      error: (...args: unknown[]) => warnings.push(args.map(String).join(' ')),
    },
  };

  const base = defaultCompanionLabConfig(':memory:');
  const runtime = mountCompanionLab(fakeCtx, {
    ...base,
    dbPath: ':memory:',
    apiServer: {
      enabled: true,
      host: '127.0.0.1',
      port: 0,
    },
    sidecar: {
      enabled: true,
      pythonBin: 'nonexistent-python-binary-psyche-test-99999',
      budgetMs: 120,
    },
    experiment: {
      ...base.experiment,
      decisionBackend: 'local_onnx',
    },
  });

  try {
    // 1. Missing Python must degrade cleanly without crashing or stalling subsequent calls
    const client1 = await runtime.ensureSidecarStarted();
    assert.equal(client1, null);
    assert.equal(runtime.sidecarStatus, 'degraded');
    assert.ok(runtime.sidecarLastError && runtime.sidecarLastError.includes('ENOENT'));

    const t0 = performance.now();
    const client2 = await runtime.ensureSidecarStarted();
    assert.equal(client2, null);
    assert.ok(performance.now() - t0 < 50, 'Backoff cooldown must skip repeated spawn attempts');

    // 2. Unbound brand-new DSH session still works out of the box (Tier-3 session_isolated)
    const nowIso = '2026-12-02T12:00:00.000Z';
    const prepared = await runtime.prepareTurnCue({
      sessionId: 'dsh-zero-python-sess-1',
      turnNo: 1,
      userText: '今天代码写得好累，能陪我聊聊吗？',
      traceId: 'trace-zero-py-1',
      nowIso,
    });
    assert.equal(prepared.identity.fieldType, 'session_isolated');
    assert.equal(prepared.harassment.verdict, 'allow');

    // 3. DecisionGate with local_onnx (missing sidecar & weights) falls back smoothly to deterministic rules
    const dec = await runtime.decisionGate.evaluateGroupReplyWillingness({
      roleId: prepared.identity.roleId,
      audienceId: prepared.identity.audienceId,
      fieldType: 'public_group',
      text: '有人懂 TypeScript 报错怎么修吗？',
      directMentioned: false,
      config: { backend: 'local_onnx' },
    });
    assert.equal(dec.fallbackUsed, true);
    assert.equal(typeof dec.shouldReply, 'boolean');

    // 4. Living Cognitive Engine (RSI + 3-tier distillation) works via pure-TS fallback
    const dist = await runtime.cognitive.runCognitiveDistillation({
      roleId: prepared.identity.roleId,
      audienceId: prepared.identity.audienceId,
      visibility: prepared.identity.allowedVisibilities[0],
      personId: 'p_zero_py',
      turns: [
        {
          role: 'user',
          text: '定义「第一性原理」：从不可再分的基础假设出发推导结论。边界：仅适用于闭环形式系统。\n```python\ndef add_pair(a: int, b: int) -> int:\n    return a + b\n```',
          ts: nowIso,
        },
      ],
      nowIso,
      autoVerifySkills: true,
    });
    assert.equal(dist.fallbackUsed, true);
    assert.ok(dist.crystals.length >= 1, 'Tier-2 crystal should still distill without Python');
    assert.equal(dist.skills.length, 1);
    assert.equal(dist.skills[0].status, 'rejected', 'Unverified skill must stay rejected without Python sandbox');
    assert.match(dist.skills[0].sandboxReport?.stderr ?? '', /PYTHON_NOT_FOUND|未检测到 Python/);

    // 5. WebUI/API health endpoint & /companion report expose clear bilingual degradation hints
    const apiInfo = await runtime.ensureApiServerStarted();
    assert.ok(apiInfo && apiInfo.port > 0);
    const resp = await fetch(`${apiInfo.url}/api/companion/health`);
    assert.equal(resp.status, 200);
    const health = (await resp.json()) as {
      status: string;
      sidecarReady: boolean;
      sidecarStatus: string;
      sidecarLastError: string | null;
      embeddingModelId: string;
      degradationHints: Array<{ component: string; code: string; zh: string; en: string }>;
    };
    assert.equal(health.status, 'ok');
    assert.equal(health.sidecarReady, false);
    assert.equal(health.sidecarStatus, 'degraded');
    assert.ok(health.sidecarLastError);
    assert.equal(health.embeddingModelId, 'local-ngram-hash-128');

    const hintCodes = new Set(health.degradationHints.map((h) => h.code));
    assert.ok(hintCodes.has('sidecar_degraded'));
    assert.ok(hintCodes.has('embeddings_local_fallback'));
    assert.ok(hintCodes.has('onnx_weights_missing'));
    for (const h of health.degradationHints) {
      assert.ok(h.zh.length > 10 && h.en.length > 10);
    }

    const report = runtime.formatCompanionStatusReport('dsh-zero-python-sess-1', nowIso);
    assert.match(report, /sidecar=\*\*degraded\*\*/);
    assert.match(report, /local-ngram-hash-128/);
    assert.match(report, /Runtime Notes \/ 降级提示/);
    assert.ok(warnings.some((w) => w.includes('Python Sidecar degraded')));
  } finally {
    await runtime.closeAsync();
  }
});

test('Mid-run Sidecar unreachable URL degrades seamlessly via callWithFallback without throwing', async () => {
  const base = defaultCompanionLabConfig(':memory:');
  const runtime = new CompanionLabRuntime({
    ...base,
    dbPath: ':memory:',
    apiServer: { enabled: false },
    sidecar: {
      enabled: true,
      url: 'http://127.0.0.1:1',
      budgetMs: 80,
    },
  });

  try {
    const nowIso = '2026-12-02T12:10:00.000Z';
    const prepared = await runtime.prepareTurnCue({
      sessionId: 'dsh-dead-sidecar-sess',
      turnNo: 1,
      userText: '帮我记住我喜欢无糖乌龙茶',
      traceId: 'trace-dead-sidecar',
      nowIso,
    });
    assert.equal(prepared.identity.fieldType, 'session_isolated');
    assert.equal(prepared.harassment.verdict, 'allow');

    const rsiRes = await runtime.cognitive.stepRsiStateMachine({
      roleId: prepared.identity.roleId,
      audienceId: prepared.identity.audienceId,
      currentSignals: {
        fieldType: 'public_group',
        t2Triggered: false,
        windowTurnCount: 1,
        scenarioKey: 'default',
        scpVarResidual: 0.12,
        userContinuationDepth: 0.72,
        userReplyEntropy: 0.65,
        p6SilenceRate: 0.05,
        livingMemoryRecallPrecision: 0.8,
        kvCacheHitRate: 0.92,
        styleLiveliness: 0.8,
        technicalHygieneRate: 1,
        l0PrefixStable: true,
      },
      nowIso,
    });
    assert.equal(rsiRes.fallbackUsed, true);
    assert.equal(rsiRes.stateMachine.state, 'OBSERVE');
  } finally {
    await runtime.closeAsync();
  }
});
