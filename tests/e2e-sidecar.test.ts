import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RetrievePayload, RetrieveResponse, SidecarMeta } from '../packages/protocol/src/index.ts';
import { CompanionStorage, TOKENIZER_VERSION, buildFtsMatchExpr, tokenize } from '../packages/storage/src/index.ts';
import { SidecarClient, SidecarProcessManager, resolveDefaultPythonBin } from '../packages/sidecar-client/src/index.ts';
import { apply, defaultCompanionLabConfig, CompanionLabRuntime } from '../packages/core/src/index.ts';

const PYTHON_BIN = resolveDefaultPythonBin();
const PYTHON_ROOT = fileURLToPath(new URL('../python', import.meta.url));

describe('TS <-> Python Sidecar E2E Integration', () => {
  let tmpDir: string;
  let dbPath: string;
  let procMgr: SidecarProcessManager;
  let client: SidecarClient;
  const authToken = 'test-secret-token';

  before(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-companion-e2e-'));
    dbPath = join(tmpDir, 'companion.sqlite3');
    procMgr = new SidecarProcessManager();
    const url = await procMgr.start({
      pythonBin: PYTHON_BIN,
      pythonRootDir: PYTHON_ROOT,
      host: '127.0.0.1',
      port: 0,
      authToken,
    });
    client = new SidecarClient({ baseUrl: url, authToken });
  });

  after(() => {
    procMgr.stop();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('reuses the owned process after an RPC failure and closes it with the runtime', async () => {
    const rt = new CompanionLabRuntime({
      ...defaultCompanionLabConfig(':memory:'),
      sidecar: { enabled: true, pythonBin: PYTHON_BIN, pythonRootDir: PYTHON_ROOT, budgetMs: 2000 },
    });
    let url = '';
    try {
      const first = await rt.ensureSidecarStarted();
      assert.ok(first);
      url = first.url;
      const meta = { traceId: 'synthetic', deterministicSeed: 'synthetic',
        algorithmId: 'baseline.chronos_aion_v1', volatileParams: {}, budgetMs: 2000 };
      const failed = await first.callWithFallback('temporal.evaluate', meta,
        { elapsedSec: 'not-a-number' }, () => ({ failed: true }));
      assert.equal(failed.provenance.fallbackUsed, true);
      rt.resetSidecarBackoff();
      assert.equal(await rt.ensureSidecarStarted(), first);
      assert.equal(await rt.probeSidecarHealth(2000), true);
      const next = await first.callWithFallback('temporal.evaluate', meta,
        { frozenProtention: null, elapsedSec: 4000 }, () => ({ stateLabel: 'fallback' }));
      assert.equal(next.provenance.fallbackUsed, false);
      assert.equal(next.data.stateLabel, 'INSUFFICIENT_PRIOR');
    } finally { await rt.closeAsync(); }
    await assert.rejects(fetch(url + '/health', { signal: AbortSignal.timeout(1000) }));
  });

  it('restores a speaker after restart, keeps groups apart, and never infers a prior from the return', async () => {
    const cfg = defaultCompanionLabConfig(join(tmpDir, 'trajectory.sqlite3'));
    const open = () => new CompanionLabRuntime({
      ...cfg, sidecar: { enabled: true, url: procMgr.url, authToken, budgetMs: 2000 },
      experiment: { ...cfg.experiment, sidecarBudgetMs: 2000 },
    });
    let rt = open();
    const base = Date.parse('2026-12-01T04:00:00Z');
    const turn = async (room: string, speaker: string, n: number, text: string) => {
      const nowIso = new Date(base + n * 1200000).toISOString();
      rt.ensureImScopeBound(room, { channel: 'qq_official', conversationType: 'group',
        chatId: room, botId: 'bot', senderId: speaker }, nowIso);
      const traceId = 'obs-' + n;
      const result = await rt.prepareTurnCue({ sessionId: room, turnNo: n, userText: text,
        speakerChannelHint: 'qq_official', speakerExternalUserId: speaker, traceId, directMentioned: true, nowIso });
      rt.finalizeDeliveredTurn(room, '嗯，接着说吧', nowIso, { outputTokens: 7, turnNo: n });
      const plan = rt.planOutboundDelivery({sessionId:room,rawText:'嗯，接着说吧',turnNo:n,nowIso}).richPlan;
      rt.settleImDeliveryReceipt({sessionId:room,planId:plan.planId,outcomeCode:'DELIVERED_OK',
        deliveredCount:1,totalCount:1,interrupted:false,providerMessageIds:['m'+n],settledAtIso:nowIso,deliveryMode:'external'});
      const row = rt.storage.connection.prepare('SELECT sidecar_trace_json FROM turn_telemetry WHERE trace_id=?').get(traceId);
      return { result, trace: JSON.parse(String(row!.sidecar_trace_json)) };
    };
    try {
      const first = await turn('roomA', 'alex', 1, '我待会回来继续，测试原文保密');
      assert.equal(first.trace.temporal.stateLabel, 'INSUFFICIENT_PRIOR');
      assert.equal(first.trace.scp.predictionSource, 'initial');
      assert.equal(first.trace.scp.predictionError, null);
      assert.equal(first.trace.temporal.clock, 'direct_prior');
      assert.equal(first.trace.trajectory.checkpointed, true);
      assert.equal(first.result.identity.speakerPersonId, 'person:qq:alex');
      const dbText = String(rt.storage.connection.prepare('SELECT state_json FROM interaction_trajectories').get()!.state_json);
      assert.doesNotMatch(dbText, /测试原文|alex|roomA/);
      assert.equal(JSON.parse(dbText).frozenProtention, 0.4);
      assert.ok(JSON.parse(dbText).varState.A.length === 8);
      await rt.closeAsync();
      rt = open();
      assert.equal((await turn('roomB', 'alex', 2, '我回来继续了')).trace.trajectory.restored, false);
      assert.equal((await turn('roomA', 'bob', 3, '我回来了')).trace.temporal.gatePassed, false);
      const resumed = await turn('roomA', 'alex', 4, '我回来了，接着刚才的说吧');
      assert.equal(resumed.trace.trajectory.restored, true);
      assert.equal(resumed.trace.scp.nEff, 1);
      assert.equal(resumed.trace.scp.predictionSource, 'insufficient');
      assert.equal(resumed.trace.temporal.elapsedSec, 3600);
      assert.equal(resumed.trace.temporal.gatePassed, true);
      assert.equal(resumed.trace.trajectory.evidenceCue, 'temporal_resume');
      assert.equal(resumed.trace.trajectory.evidenceCueEmitted, true);
      assert.match(resumed.result.cue.renderedText, /接续上次/);
      const plain = await turn('roomA', 'alex', 5, '继续');
      assert.equal(plain.trace.temporal.protentionKnown, false);
      assert.equal(plain.trace.trajectory.evidenceCue, null);
      await turn('roomA', 'alex', 6, '我等下再聊');
      rt.createBridgeService().noteSessionReset?.('roomA');
      const reset = await turn('roomA', 'alex', 7, '我回来了，刚才怎么忘了上下文？');
      assert.equal(reset.trace.temporal.gatePassed, false);
      assert.equal(reset.trace.trajectory.evidenceCue, 'recursive_reset');
      const scoped = reset.result.identity;
    await rt.research.audit(scoped,new Date(base+8*1200000).toISOString(),rt.sidecar,true);
    const audit = rt.research.read<any>(scoped,'audit');
    assert.equal(audit.samples,6);
    assert.equal(audit.p6.leaked,0);
    assert.ok(audit.sna && !audit.sna.unavailable, JSON.stringify(audit.sna));
    assert.ok(audit.governance && !audit.governance.unavailable, JSON.stringify(audit.governance));
    assert.deepEqual(audit.governance.fertilityAudit,{checked:6,mismatches:0});
    assert.equal(audit.sna.meta.masked,true);
    assert.equal(audit.sna.nodes.length,3);
    assert.doesNotMatch(JSON.stringify(audit.sna),/alex|bob|roomA|roomB|测试原文/);
    const metrics = rt.buildWindowMetricsFromAudit(reset.result.identity.audienceId);
      assert.deepEqual(metrics.observedSamples, { turns: 6, scp: 6, recursive: 6 });
      assert.equal(metrics.kActiveRate, 1 / 6);
      assert.ok(metrics.pKMax > 0.55);
      assert.ok(metrics.pKMean < metrics.pKMax);
      assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM interaction_trajectories').get()?.n, 3);
    } finally { await rt.closeAsync(); }
  });

  it('switches a cold speaker from scoped group to personal prediction and preserves direct returns through ambient turns', async () => {
    const cfg = defaultCompanionLabConfig(join(tmpDir, 'group-shared.sqlite3'));
    const rt = new CompanionLabRuntime({
      ...cfg, sidecar: {enabled:true, url:procMgr.url, authToken, budgetMs:2000},
      experiment: {...cfg.experiment,sidecarBudgetMs:2000},
    });
    let n=0;
    const turn = async (speaker:string, text:string, addressed=true) => {
      const traceId = 'group-'+(++n);
      const nowIso = new Date(Date.parse('2026-12-01T04:00:00Z') + n*600000).toISOString();
      rt.ensureImScopeBound('g',{channel:'qq_official',conversationType:'group',chatId:'g',botId:'bot',
        senderId:speaker},nowIso);
      await rt.prepareTurnCue({sessionId:'g',turnNo:n,traceId,nowIso,userText:text,
        speakerChannelHint:'qq_official',speakerExternalUserId:speaker,directMentioned:true,imAddressed:addressed});
      rt.finalizeDeliveredTurn('g','嗯。',nowIso,{outputTokens:3,turnNo:n});
      const row=rt.storage.connection.prepare('SELECT sidecar_trace_json FROM turn_telemetry WHERE trace_id=?').get(traceId);
      return JSON.parse(String(row!.sidecar_trace_json));
    };
    try {
      for (const name of ['alpha','beta']) {
        for (let i=0;i<15;i++) await turn(name,'测试一下');
      }
      const init=await turn('new','我待会回来继续');
      assert.equal(init.scp.predictionSource,'initial');
      const ambient=await turn('new','群里的普通聊天',false);
      assert.equal(ambient.temporal.clock,'group');
      assert.equal(ambient.temporal.protentionKnown,false);
      assert.equal(ambient.scp.predictionSource,'group');
      assert.equal(ambient.scp.predictionError,ambient.scp.groupError);
      assert.equal(typeof ambient.scp.individualError,'number');
      const resume=await turn('new','回来继续刚才的');
      assert.equal(resume.temporal.elapsedSec,1200);
      assert.equal(resume.temporal.protentionKnown,true);
      assert.equal(resume.trajectory.evidenceCue,'temporal_resume');
      for (let i=3;i<30;i++) await turn('new','测试一下');
      const mature=await turn('new','继续聊');
      assert.equal(mature.temporal.clock,'direct_learned');
      assert.equal(mature.scp.predictionSource,'individual');
      assert.equal(mature.scp.predictionError,mature.scp.individualError);
      assert.ok(mature.scp.priorNEff>=25);
      // alpha / beta have many messages but no observed alignment feedback.
      assert.equal(mature.scp.betweenEligible,0);
      assert.equal(mature.scp.ergodicityStatus,'INSUFFICIENT_BETWEEN_PEERS');
      const cases = ['说得对','说得对，'+'继续'.repeat(26),'不是这个意思','你真蠢，没错','说得对'];
      for (const [index,text] of cases.entries()) {
        for (let i=0;i<6;i++) await turn('peer'+index,text);
      }
      const flat = await turn('new','说得对');
      assert.equal(flat.scp.betweenEligible,5);
      assert.equal(flat.scp.ergodicityStatus,'INSUFFICIENT_BETWEEN_RANK');
      assert.equal(flat.scp.dErg,null);
      assert.equal(flat.scp.laggedPolarity,0);
      // Until now all peers had identical gaps. One later return supplies
      // independent variation in the fourth axis without a synthetic prior.
      await turn('peer4','说得对');
      const complete = await turn('new','不是这个意思');
      assert.equal(complete.scp.laggedPolarity,1);
      assert.equal(complete.scp.betweenEligible,5);
      assert.equal(complete.scp.betweenRank,4);
      assert.equal(complete.scp.ergodicityStatus,'COMPUTED');
      assert.ok(Number.isFinite(complete.scp.dErg));
    } finally { await rt.closeAsync(); }
  });

  it('sends adopted expressions through Python and records only the selected cue', async () => {
    const rt = new CompanionLabRuntime({
      ...defaultCompanionLabConfig(join(tmpDir, 'expressions.sqlite3')),
      sidecar: { enabled: true, url: procMgr.url, authToken, budgetMs: 2000 },
    });
    try {
      const nowIso = '2026-12-01T12:00:00Z';
      const scope = rt.createBridgeService().ensureImScopeBound('expression-test', {
        platform: 'qq_official', botId: 'test', chatId: 'room', senderId: 'speaker',
        conversationType: 'group', text: 'hello', directMentioned: true,
      }, nowIso);
      const options = { roleId: scope.roleId, audienceId: scope.audienceId, fieldType: scope.fieldType };
      for (const phrase of ['随手记一下', '听起来很有意思']) {
        const item = rt.expressionAdoption.proposePattern({ ...options, category: 'style',
          patternText: phrase, evidenceQuote: phrase, confidence: 0.9, nowIso });
        rt.expressionAdoption.reviewPattern(item.pattern.patternId, 'ADOPTED', nowIso);
      }
      const turn = await rt.prepareTurnCue({ sessionId: 'expression-test', turnNo: 1,
        userText: 'hello', traceId: 'expression-1', directMentioned: true, nowIso });
      assert.equal(turn.steerResult?.provenance.fallbackUsed, false);
      assert.equal(turn.steerResult?.data.selectedRuleIds.length, 1);
      const patterns = rt.storage.domain.listExpressionPatterns(options);
      assert.equal(patterns.length, 2);
      assert.equal(patterns.reduce((count, p) => count + p.injectionCount, 0), 1);
      const chosen = patterns.find(p => p.injectionCount === 1)!;
      assert.equal(turn.cue.renderedText.split(chosen.patternText).length, 2);
    } finally { await rt.closeAsync(); }
  });

  it('executes full TS-tokenized FTS5 retrieval, SCP, Temporal, RecursiveObs & Fail-Open timeout', async () => {
    const now = '2026-12-01T00:00:00Z';
    const storage = new CompanionStorage(dbPath);
    storage.open();
    storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertPerson({ personId: 'per_a', privacyHash: 'n_1111111111', canonicalName: 'A', profileJson: '{}', createdAt: now, updatedAt: now });
    storage.upsertAudience({ audienceId: 'aud_dm_a', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: 'per_a', externalScope: 'dm:a', addressRulesJson: '{}', createdAt: now });
    storage.upsertAudience({ audienceId: 'aud_grp_1', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:1', addressRulesJson: '{}', createdAt: now });

    storage.insertMemory({
      memId: 'm_dm_1',
      roleId: 'psyche',
      audienceId: 'aud_dm_a',
      visibility: 'private_only',
      ownerPersonId: 'per_a',
      kind: 'episode',
      epistemicKind: 'reality',
      title: '薄荷糖和开题报告',
      content: '昨晚在私聊说开题报告卡住了，聊到凌晨一点。',
      firstPersonCue: '昨晚你聊到开题报告卡住了，熬到很晚。',
      checksum: 'chk_dm_1',
      ingestedAt: now,
      arousal: 0.8,
      sourceKind: 'extract',
    });

    // Test Fork inheritance through apply()
    const cfg = defaultCompanionLabConfig(dbPath);
    const listeners = new Map<string, (...args: any[]) => any>();
    const runtime = apply(
      {
        on(event, listener) {
          listeners.set(event, listener);
          return () => listeners.delete(event);
        },
      },
      { ...cfg, sidecar: { enabled: true, url: procMgr.url, authToken, budgetMs: 2000 } },
    );

    runtime.storage.bindSession({
      sessionId: 'sess_main',
      roleId: 'psyche',
      audienceId: 'aud_dm_a',
      lane: 'persona',
      lockedL0Rev: 1,
      l0Hash: 'l0_1',
      toolsHash: 't_1',
      l1Epoch: 1,
      stickyProvider: 'deepseek',
      stickyModel: 'deepseek-chat',
      experimentRunId: 'exp_e2e',
      experimentArm: 'control',
      lastCompactedSeq: -1,
      parentSessionId: null,
      forkFromSeq: null,
      controllerStateJson: '{"quirkSchmittState":"NEUTRAL"}',
      forkInheritedAt: null,
      lastActiveAt: now,
    });

    listeners.get('session/created')?.({
      id: 'sess_fork',
      header: { isSeeded: true, parentSession: 'sess_main', inheritedEventCount: 8 },
    });
    const forkBinding = runtime.storage.getSessionBinding('sess_fork');
    assert.equal(forkBinding?.parentSessionId, 'sess_main');
    assert.equal(forkBinding?.forkFromSeq, 8);

    // TS single-source tokenization -> Python read-only FTS5 retrieval over HTTP JSON-RPC
    const queryText = '开题报告好难写';
    const tokens = tokenize(queryText);
    const meta: SidecarMeta = {
      traceId: 'trace-e2e-1',
      deterministicSeed: 'seed-e2e-1',
      algorithmId: 'baseline.fts_ppr_affect_v1',
      volatileParams: {},
      budgetMs: 2000,
    };

    const ret = await client.callWithFallback<RetrievePayload, RetrieveResponse>(
      'memory.retrieve',
      meta,
      {
        scope: {
          roleId: 'psyche',
          audienceId: 'aud_dm_a',
          allowedVisibilities: ['private_only'],
          speakerPersonId: 'per_a',
        },
        queryText,
        queryTokens: tokens,
        queryFtsMatch: buildFtsMatchExpr(tokens),
        tokenizerVersion: TOKENIZER_VERSION,
        recentTurnTexts: [],
        alreadyInSurfaceHandles: [],
        affectState: { valence: -0.2, arousal: 0.6, joy: 5, anger: 1, sorrow: 3, fear: 2 },
        candidateLimits: { maxInlineCards: 3, maxChars: 400 },
        dbPath,
      },
      () => ({ shouldEmit: false, skipReason: 'fallback', topicDriftScore: 0, cards: [], spilledHandles: [] }),
    );

    assert.equal(ret.provenance.fallbackUsed, false);
    assert.equal(ret.data.shouldEmit, true);
    assert.equal(ret.data.cards[0].handle, 'mem/m_dm_1');

    // Verify Fail-Open fallback when pointing to unreachable port with tight budget
    const brokenClient = new SidecarClient({ baseUrl: 'http://127.0.0.1:1', authToken });
    const fb = await brokenClient.callWithFallback<RetrievePayload, RetrieveResponse>(
      'memory.retrieve',
      { ...meta, budgetMs: 30 },
      {
        scope: { roleId: 'psyche', audienceId: 'aud_dm_a', allowedVisibilities: ['private_only'], speakerPersonId: null },
        queryText,
        queryTokens: tokens,
        queryFtsMatch: buildFtsMatchExpr(tokens),
        tokenizerVersion: TOKENIZER_VERSION,
        recentTurnTexts: [],
        alreadyInSurfaceHandles: [],
        affectState: { valence: 0, arousal: 0, joy: 6, anger: 1, sorrow: 1, fear: 1 },
        candidateLimits: { maxInlineCards: 3, maxChars: 400 },
        dbPath,
      },
      () => ({ shouldEmit: false, skipReason: 'fail_open_fallback', topicDriftScore: 0, cards: [], spilledHandles: [] }),
    );
    assert.equal(fb.provenance.fallbackUsed, true);
    assert.equal(fb.data.skipReason, 'fail_open_fallback');

    runtime.close();
    storage.close();
  });
});
