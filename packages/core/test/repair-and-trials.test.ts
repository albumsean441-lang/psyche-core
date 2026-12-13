import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { InteractionObservations, horizonSignals } from '../src/interaction-observations.ts';
import { feedbackAdjustment } from '../src/group-trials.ts';

const start = Date.parse('2026-12-01T12:00:00Z');
function runtime(clock: () => number = () => start) {
  return new CompanionLabRuntime(resolveCompanionLabConfig({
    dbPath: ':memory:', roleId: 'test-role', sidecar: { enabled: false },
    apiServer: { enabled: false }, experiment: { evolutionMode: 'observe', idleFoldMinutes: 1 },
    fastGate: { groupInterjectMaxDaily: 10, groupInterjectMinIntervalSec: 30 },
    decision: { enabled: true, backend: 'rule_only', groupReplyThreshold: 0.6 },
  }), { nowMs: clock });
}
function bind(rt: CompanionLabRuntime, id: string, group = 'g1') {
  rt.ensureImScopeBound(id, {
    channel: 'qq', conversationType: 'group', senderId: 'speaker', chatId: group, botId: 'test',
  }, new Date(start).toISOString());
}

test('the same fold after failed append uses one persisted digest and one anchor', async () => {
  const rt = runtime();
  try {
    bind(rt, 'retry');
    let fail = true;
    const nodes = Array.from({ length: 9 }, (_, seq) => ({
      seq, type: 'user/message' as const, text: 'message number ' + seq,
    }));
    const agent = { id: 'retry', session: { id: 'retry', surfaceNodes: nodes,
      append() { if (fail) throw new Error('simulated failure'); return 9; } } };
    const opts = { retainRecentTurns: 2, minFoldNodes: 3, nowIso: new Date(start).toISOString() };
    await assert.rejects(rt.runAgentIdleMaintenance(agent as any, opts), /simulated failure/);
    const query = rt.storage.connection.prepare(
      "SELECT m.mem_id FROM memories m JOIN episodic_anchors a USING(mem_id) WHERE source_kind='episode_digest'");
    const before = query.all();
    assert.equal(before.length, 1);
    fail = false;
    const retried = await rt.runAgentIdleMaintenance(agent as any, { ...opts, nowIso: new Date(start + 60000).toISOString() });
    assert.equal(retried.memoryFolded, true);
    assert.deepEqual(query.all(), before);
    nodes[0].text = 'changed event at the same position';
    await rt.runAgentIdleMaintenance(agent as any, opts);
    assert.equal(query.all().length, 2);
  } finally { await rt.closeAsync(); }
});

test('scheduled work uses host lock, backs off, records only failure stage and ignores detached sessions', async () => {
  let now = start;
  const rt = runtime(() => now);
  try {
    bind(rt, 'idle');
    const session = { id: 'idle', events: [], surface: { nodes: [] }, append() { return 1; } };
    let locks = 0;
    const agent = { id: 'idle', session, async runMaintenance(work: any) { locks++; return work(); } };
    rt.recordObservedSession(session, agent);
    now += 3600000;
    const warnings: string[] = [];
    const warn = (s: string) => warnings.push(s);
    const run = (flush: () => Promise<boolean>) => rt.runScheduledIdleMaintenanceTick(flush, warn, () => session);
    assert.equal(await run(async () => { throw new Error('secret-text'); }), 0);
    assert.match(warnings[0], /flush/);
    assert.doesNotMatch(warnings[0], /secret-text/);
    assert.equal(await run(async () => true), 0);
    now += 60001;
    assert.equal(await run(async () => true), 1);
    assert.equal(await run(async () => true), 0);
    rt.recordObservedSession(session, agent);
    now += 3600000;
    assert.equal(await rt.runScheduledIdleMaintenanceTick(undefined, warn, () => null), 0);
    assert.equal(locks, 2);
  } finally { await rt.closeAsync(); }
});

test('speaker, audience, and channel observations stay separate', () => {
  const obs = new InteractionObservations();
  const scope = { roleId: 'r', audienceId: 'a', fieldType: 'public_group' as const, speakerPersonId: 'p' };
  obs.begin(scope, 's', start).tracker.frozenProtention = 0.4;
  obs.recordOutcome('s', 'SM_UPSTREAM_OUTAGE');
  for (const ms of [500, 510, 490, 500, 505, 900]) obs.recordLatency('s', ms);
  const other = obs.begin({ ...scope, speakerPersonId: 'q' }, 's', start + 1);
  assert.equal(other.tracker.frozenProtention, null);
  assert.equal(other.context.activeAudienceCount, 2);
  assert.equal(other.context.channelSuspended, true);
  assert.ok(other.context.latencyZ! > 0);
  const prior = obs.begin(scope, 's', start + 2);
  assert.equal(prior.context.channelSuspended, false);
  assert.equal(prior.tracker.frozenProtention, 0.4);
  assert.equal(obs.begin({ ...scope, audienceId: 'b' }, 't', start + 3).tracker.frozenProtention, null);
  const anon = { ...scope, speakerPersonId: null };
  obs.begin(anon, 's', start).tracker.frozenProtention = 0.8;
  assert.equal(obs.begin(anon, 's', start).tracker.frozenProtention, null);
  obs.resetSession('t');
  assert.equal(obs.begin(scope, 't', start).context.continuityWiped, true);
  assert.equal(obs.begin(scope, 't', start).context.continuityWiped, false);
  assert.equal(horizonSignals('先这样，明天再聊').returnAnchor, true);
  assert.equal(horizonSignals('晚安').closed, true);
  assert.equal(horizonSignals('普通话题').openArc, false);
});

test('manual trial scopes, preview, optimistic apply, gate enforcement, rollback and expiry', async () => {
  let now = start;
  const rt = runtime(() => now);
  try {
    bind(rt, 's1'); bind(rt, 's2'); bind(rt, 's3', 'g2');
    const bridge = rt.createBridgeService();
    const run = (sid: string, action: string, args: any = {}) =>
      bridge.manageGroupTrial!(sid, { layer: 'audience', action, ...args }) as any;
    const p = { hours: 1, rule: { threshold: 0.85, daily: 1, interval: 10 } };
    assert.throws(() => run('missing', 'inspect'));
    assert.throws(() => run('s1', 'preview', { ...p, adaptive: true }));
    assert.throws(() => run('s1', 'preview', { ...p, rule: { ...p.rule, daily: 0 } }));
    const base = run('s1', 'inspect').effective;
    const preview = run('s1', 'preview', p);
    assert.deepEqual(run('s1', 'inspect').effective, base);
    assert.throws(() => run('s1', 'apply', { ...p, token: 'wrong' }));
    assert.throws(() => run('s3', 'apply', { ...p, token: preview.token }));
    const applied = run('s1', 'apply', { ...p, token: preview.token });
    assert.deepEqual(run('s2', 'inspect').effective, p.rule);
    assert.deepEqual(run('s3', 'inspect').effective, base);
    assert.throws(() => run('s1', 'rollback', { revision: 0 }));
    const scope = rt.resolver.resolve('s1');
    rt.fastGate.recordGroupDeliveredReply({ ...scope, actKind: 'interjection', nowMs: now });
    now += 60000;
    const gate = await bridge.evaluateInbound({ sessionId: 's1', nowIso: new Date(now).toISOString(),
      envelope: { platform: 'qq_official', botId: 'test', chatId: 'g1', senderId: 'speaker',
        conversationType: 'group', text: 'what should we do?', directMentioned: false } });
    assert.match(gate.skipReason!, /daily_interject_budget/);
    assert.equal(run('s1', 'inspect').skips.daily, 1);
    const override = { ...p, layer: 'session', rule: { ...p.rule, daily: 5 } };
    run('s1', 'apply', { ...override, token: run('s1', 'preview', override).token });
    assert.equal(run('s1', 'inspect').effective.daily, 5);
    assert.equal(run('s2', 'inspect').effective.daily, 1);
    run('s1', 'rollback', { revision: applied.revision });
    assert.deepEqual(run('s2', 'inspect').effective, base);
    now += 3600001;
    assert.deepEqual(run('s1', 'inspect').effective, base);
    assert.throws(() => run('s1', 'apply', { ...p, token: preview.token }));
    assert.equal(feedbackAdjustment({ yes: 0, no: 0, refused: 0 }, { yes: 1, no: 4, refused: 0 }), 0.05);
    assert.equal(feedbackAdjustment({ yes: 0, no: 0, refused: 0 }, { yes: 0, no: 4, refused: 0 }), 0);
  } finally { await rt.closeAsync(); }
});

test('simulated receipts do not create delivery observations or consume a QQ budget', async () => {
  const rt = runtime();
  try {
    bind(rt, 's');
    const bridge = rt.createBridgeService();
    const receipt = { planId: 'sim', sessionId: 's', deliveredCount: 1, totalCount: 1, interrupted: false,
      outcomeCode: 'DELIVERED_OK' as const };
    for (const deliveryMode of ['local', 'dry_run'] as const) bridge.settleDelivery({ ...receipt, deliveryMode });
    const count = () => rt.storage.connection.prepare("SELECT * FROM channel_observations WHERE outcome_code='DELIVERED_OK'").all().length;
    assert.equal(count(), 0);
    bridge.settleDelivery({ ...receipt, planId: 'sent', deliveryMode: 'external' });
    bridge.settleDelivery({ ...receipt, planId: 'sent', deliveryMode: 'external' });
    assert.equal(count(), 1);
    const theta = rt.storage.connection.prepare('SELECT user_disclosed_at FROM governance_snapshots').get();
    assert.equal(theta?.user_disclosed_at, null);
  } finally { await rt.closeAsync(); }
});
