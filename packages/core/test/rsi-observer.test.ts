import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionApiServer } from '../../api-server/src/index.ts';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { cacheUsage, lastRsiObservation, observeRsi, type OfflineReplayRequest, type OfflineReplayResult } from '../src/rsi-observer.ts';

function fixture(mode: 'observe' | 'off' = 'observe') {
  const start = Date.parse('2026-12-01T12:00:00Z');
  let now = start;
  const iso = (ms: number) => new Date(ms).toISOString();
  const rt = new CompanionLabRuntime(resolveCompanionLabConfig({
    dbPath: ':memory:', roleId: 'test', sidecar: { enabled: false },
    apiServer: { enabled: false }, experiment: { evolutionMode: mode, idleFoldMinutes: 1 },
    decision: { enabled: true, backend: 'rule_only' },
  }), { nowMs: () => now });
  const db = rt.storage.connection;
  const session = { id: 's', events: [], surface: { nodes: [] }, append() { return 1; } };
  rt.ensureImScopeBound(session.id, {
    channel: 'qq', conversationType: 'group', senderId: 'speaker', chatId: 'test', botId: 'bot',
  }, iso(start));
  const { roleId, audienceId } = rt.storage.getSessionBinding(session.id)!;
  const thetaHash = rt.ensureCurrentThetaSnapshot({ roleId, audienceKind: 'group', nowIso: iso(start) });
  const opts = () => ({ roleId, audienceId, fieldType: 'public_group' as const, maxCueChars: 400,
    nowIso: iso(now), guardrailMode: rt.guardrailMode });
  let i = 0;
  function add(residual = 0.55, notes = {}, failure = false, empty = false) {
    const traceId = 'sensitive-trace-' + ++i;
    const base = { sessionId: session.id, roleId, audienceId, thetaHash };
    if (!failure) rt.storage.domain.recordTurnTelemetry({
      ...base, traceId, turnNo: i, outputTokens: 10, l0Hash: 'prefix',
      sidecarTrace: empty ? {} : { signals: { effectiveness: { engagementDepth: 0.7 }, userReplyEntropy: 0.8 },
        recursiveObs: { continuitySuspended: false }, scp: { predictionError: residual } },
      styleMetrics: empty ? {} : { replyEntropy: 0.8, cleanOutput: true },
      ...cacheUsage({ inputTokens: 20, cacheReadTokens: 80 }), createdAt: iso(++now),
    });
    rt.ledger.recordObservation({
      ...base, obsId: 'obs-' + i, outcomeCode: failure ? 'SM_UPSTREAM_OUTAGE' : 'DELIVERED_OK',
      vetoLayer: failure ? 'upstream' : 'none', occurredAt: iso(++now),
      notes: { source: 'companion_bridge_v1', generationTraceId: traceId,
        deliveredCount: 1, totalCount: 1, interrupted: false, ...notes },
    });
  }
  async function tick() {
    const agent = { id: session.id, session, async runMaintenance(work: any) { return work(); } };
    rt.recordObservedSession(session, agent);
    now += 61000;
    assert.equal(await rt.runScheduledIdleMaintenanceTick(async () => true, msg => assert.fail(msg), () => session), 1);
    return lastRsiObservation(db, roleId, audienceId);
  }
  return { rt, db, opts, add, tick, read: () => observeRsi(db, opts()) };
}

test('scheduled observe replays held-out deliveries once without writing live policy, skills or tasks', async () => {
  const { rt, db, opts, add, tick, read } = fixture();
  try {
    for (let i = 0; i < 24; i++) add(i < 12 || i >= 20 ? 0.1 : 0.55);
    const result = await tick();
    assert.equal(result?.status, 'replayed', JSON.stringify(result));
    assert.deepEqual(result.stages, ['OBSERVE', 'CAUSAL_DIAGNOSE', 'SYNTHESIZE', 'SHADOW_REPLAY']);
    assert.deepEqual([result.delivered, result.baselineTurns, result.diagnosisTurns, result.heldOut, result.replayedTurns],
      [12, 12, 8, 4, 4]);
    assert.equal(result.values.scpVarResidual, 0.55);
    assert.equal(result.holdout.values.scpVarResidual, 0.1);
    assert.equal(result.holdout.coverage.scpVarResidual, 4);
    assert.equal(result.values.kvCacheHitRate, 0.8);
    assert.equal(result.values.livingMemoryRecallPrecision, null);
    assert.ok(result.candidates > 0);
    assert.equal(result.version, 2);
    assert.equal(result.passed, 0);
    assert.equal(result.unverified, result.candidates);
    assert.equal(result.predictedDelta, null);
    assert.equal(result.offlineOnly, true);
    const draft = JSON.parse(String(db.prepare("SELECT body FROM research_candidates WHERE kind='rsi'").get()?.body));
    assert.ok(draft.offlineOnly && draft.drafts.length>0);
    assert.equal(draft.window,result.windowId);
    assert.equal(draft.control, null);
    for (const c of draft.drafts) {
      assert.equal(c.report.evidence, 'unverified');
      assert.equal(c.report.predictedRewardDelta, 0);
      assert.equal(c.passed, null);
    }
    assert.equal(db.prepare("SELECT count(*) AS n FROM experiment_runs").get()!.n,1);
    assert.doesNotMatch(JSON.stringify(result), /sensitive-trace|patchContent/);
    assert.deepEqual(await read(), { ...result, reused: true });
    assert.match(rt.formatCompanionStatusReport('s', opts().nowIso), /RSI 离线观察.*回放 4/);
    for (const table of ['rsi_state_machine', 'rsi_transitions', 'rsi_candidates', 'rsi_map_elites',
      'engineering_tickets', 'executable_skills']) {
      assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get()?.n, 0, table);
    }
    const api = new CompanionApiServer(rt);
    const scoped = new URLSearchParams({ audienceId: opts().audienceId, roleId: opts().roleId });
    assert.equal(api['queryRsiState'](scoped).observations.length, 1);
    assert.equal(api['queryRsiState'](new URLSearchParams({ audienceId: 'other' })).observations.length, 0);
    for (let i = 1; i <= 40; i++) {
      const cycle = db.prepare('SELECT * FROM evolution_cycles LIMIT 1').get()!;
      db.prepare('INSERT INTO evolution_cycles (' + Object.keys(cycle).join(',') + ') VALUES (' +
        Object.keys(cycle).map(() => '?').join(',') + ')').run(...Object.values({
          ...cycle, cycle_id: 'old-' + i, created_at: '2026-11-01T00:00:00Z', input_summary_json: '{}',
        }));
    }
    const view = api['queryEvolution'](scoped);
    assert.equal(view.summary.totalCycles, 41);
    assert.equal(view.cycles.length, 40);
    assert.deepEqual(view.cycles.at(-1)?.rsiObservation, result);
    add();
    assert.equal((await read()).reused, false);
  } finally { await rt.closeAsync(); }
});

test('ignores duplicates, partial receipts, uncorrelated deliveries, interrupted turns and cross-session data', async () => {
  const { rt, db, add, read } = fixture();
  try {
    add();
    add(0.8, { generationTraceId: 'sensitive-trace-1' });
    add(0.8, { totalCount: 2 });
    add(0.8, { interrupted: true });
    add(0.8, { generationTraceId: 'absent' });
    add(0.8, { source: 'dry-run' });
    add();
    add(0.8, { deliveredCount: '1', totalCount: '1' });
    db.prepare("UPDATE turn_telemetry SET session_id='other' WHERE trace_id='sensitive-trace-7'").run();
    const result = await read();
    assert.equal(result.status, 'insufficient');
    assert.equal(result.delivered, 1);
    assert.equal(result.outages, 0);
    assert.equal(result.replayedTurns, 0);
    for (let i = 0; i < 12; i++) add(0.1, {}, false, true);
    assert.equal((await read()).status, 'insufficient');
  } finally { await rt.closeAsync(); }
});

test('mixed-person receipts stay outside RSI and unknown cache readings do not count as misses', async () => {
  const { rt, db, add, read } = fixture();
  try {
    for (let i = 0; i < 13; i++) add();
    db.prepare("UPDATE turn_telemetry SET sidecar_trace_json=json_set(sidecar_trace_json,'$.trajectory',json(?)) WHERE turn_no=13")
      .run('{"groupOnly":true}');
    db.prepare("UPDATE turn_telemetry SET cache_read_tokens=NULL WHERE turn_no<=6").run();
    const result = await read();
    assert.equal(result.delivered, 12);
    assert.equal(result.coverage.kvCacheHitRate, 2);
    assert.equal(result.values.kvCacheHitRate, null);
    assert.equal(result.passed, 0);
  } finally { await rt.closeAsync(); }
});

test('local paired evaluator binds each draft to its whole holdout, bypasses cached observations and never applies it', async () => {
  const { rt, db, add, tick, opts, read } = fixture();
  try {
    for (let i=0; i<12; i++) add(i<8 ? 0.55 : 0.45);
    const cached = await tick();
    assert.equal(cached.unverified, cached.candidates);
    const before = db.prepare('SELECT total_changes() AS n').get()!.n;
    const sample = (r: OfflineReplayRequest): OfflineReplayResult => ({
      scopeId:r.scopeId,windowId:r.windowId,patch:r.patch,
      pairs:r.holdout.map(({caseId,observed})=>{
        const baseline = { fieldType:r.fieldType,scenarioKey:r.scenarioKey,windowTurnCount:1,
          scpVarResidual:0.45,userReplyEntropy:0.8,userContinuationDepth:0.7,styleLiveliness:0.8,
          technicalHygieneRate:1,kvCacheHitRate:0.8,p6SilenceRate:0,t2Triggered:false,
          livingMemoryRecallPrecision:0.75,l0PrefixStable:true,...observed };
        return { caseId, baseline, counterfactual:{...baseline,scpVarResidual:0.08} };
      }),
    });
    const requests: OfflineReplayRequest[] = [];
    const evaluated = await observeRsi(db,{ ...opts(),evaluateOffline: async r => {
      requests.push(r);
      return sample(r);
    }});
    assert.equal(evaluated.reused,false);
    assert.equal(evaluated.windowId,cached.windowId);
    assert.equal(requests.length,cached.candidates);
    assert.ok(requests.length > 0);
    assert.equal(evaluated.pairedCandidates,requests.length);
    assert.equal(evaluated.passed,requests.length);
    assert.ok(evaluated.predictedDelta > 0);
    for (const r of requests) {
      assert.doesNotMatch(JSON.stringify(r),/sensitive-trace|"prefix"|im:qq:group|obs-\d/);
      assert.equal(r.windowId,cached.windowId);
      assert.equal(new Set(r.holdout.map(p=>p.caseId)).size,4);
      assert.ok(r.holdout.every(p=>p.observed.scpVarResidual===0.45));
      assert.ok(r.patch.candidateId && r.patch.cycleId && r.patch.patchContent);
    }
    const invalid: ((r:OfflineReplayRequest)=>OfflineReplayResult)[] = [
      () => sample(requests[0]),
      r => ({...sample(r),scopeId:'wrong'}),
      r => ({...sample(r),windowId:'wrong'}),
      r => ({...sample(r),pairs:sample(r).pairs.slice(1)}),
      r => ({...sample(r),pairs:sample(r).pairs.map(p=>({...p,caseId:r.holdout[0].caseId}))}),
      r => ({...sample(r),pairs:sample(r).pairs.map(p=>({...p,baseline:{...p.baseline,scpVarResidual:0.9}}))}),
      r => {
        Object.assign(r.patch,{patchContent:'mutated-draft'});
        Object.assign(r.holdout[0].observed,{scpVarResidual:1});
        return sample(r);
      },
      () => { throw new Error('offline-only'); },
    ];
    for (const evaluateOffline of invalid) {
      const drafts: object[] = [];
      const result = await observeRsi(db,{...opts(),evaluateOffline,onCandidates:(_id,c)=>drafts.push(...c)});
      assert.equal(result.passed,0);
      assert.equal(result.unverified,requests.length);
      assert.equal(result.predictedDelta,null);
      assert.equal(drafts.length,requests.length);
      assert.doesNotMatch(JSON.stringify(drafts),/mutated-draft/);
      assert.equal(result.holdout.values.scpVarResidual,0.45);
    }
    assert.deepEqual(await read(),{...cached,reused:true});
    assert.equal(db.prepare('SELECT total_changes() AS n').get()!.n,before);
  } finally { await rt.closeAsync(); }
});

test('an unmeasured holdout cannot be counted as a replay', async () => {
  const { rt, add, read } = fixture();
  try {
    for (let i = 0; i < 12; i++) add(0.55, {}, false, i >= 8);
    const result = await read();
    assert.equal(result.status, 'insufficient');
    assert.equal(result.heldOut, 4);
    assert.equal(result.replayedTurns, 0);
    assert.equal(result.candidates, 0);
  } finally { await rt.closeAsync(); }
});

test('stable evidence stays in observation and structural failures freeze synthesis', async () => {
  const { rt, add, read } = fixture();
  try {
    for (let i = 0; i < 12; i++) add(0.1);
    const before = await read();
    assert.equal(before.status, 'observed', JSON.stringify(before));
    assert.equal(before.candidates, 0);
    for (let i = 0; i < 5; i++) add(0, {}, true);
    const after = await read();
    assert.equal(after.status, 'frozen', JSON.stringify(after));
    assert.equal(after.candidates, 0);
    assert.equal(after.delivered, before.delivered);
    assert.equal(after.outages, 5);
  } finally { await rt.closeAsync(); }
});

test('disabled evolution never starts observer', async () => {
  const { rt, add, tick } = fixture('off');
  try {
    for (let i = 0; i < 12; i++) add();
    assert.equal(await tick(), null);
  } finally { await rt.closeAsync(); }
});

test('provider total and DSH split usage count cache once and leave unknowns missing', () => {
  const expected = { promptTokens: 100, cacheReadTokens: 80 };
  assert.deepEqual(cacheUsage({ prompt_tokens: 100, prompt_cache_hit_tokens: 80 }), expected);
  assert.deepEqual(cacheUsage({ inputTokens: 10, cacheReadTokens: 80, cacheWriteTokens: 10 }), expected);
  assert.deepEqual(cacheUsage({ prompt_tokens: 100 }), {});
  assert.deepEqual(cacheUsage({ prompt_tokens: 10, prompt_cache_hit_tokens: 80 }), {});
  assert.deepEqual(cacheUsage({ inputTokens: 1, cacheReadTokens: 0 }), { promptTokens: 1, cacheReadTokens: 0 });
});
