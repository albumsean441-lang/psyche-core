import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { InteractionObservations, horizonSignals } from '../src/interaction-observations.ts';
import { parseDshImSourceFromText } from '../src/identity-resolver.ts';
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

test('identified checkpoints ignore duplicate and stale deliveries, anonymous speakers and collisions', async () => {
  const rt = runtime();
  try {
    bind(rt, 's');
    const scope = rt.resolver.resolve('s', { channelHint: 'qq', externalUserId: 'speaker' });
    const obs = new InteractionObservations(rt.storage);
    const current = obs.begin(scope, 's', start, 'event1');
    current.tracker.frozenProtention = 0;
    current.tracker.prevConfidence = 0.38;
    current.tracker.psiSensitivity = 0.71;
    current.tracker.probeStreak = 1;
    current.tracker.prevT2Flags = ['SUSPENSION_CHANNEL', 'not a flag'];
    assert.equal(current.commit(), true);
    assert.equal(obs.begin(scope, 's', start + 1, 'event1').commit(), false);
    assert.equal(obs.begin(scope, 's', start - 1, 'late').commit(), false);
    const resume = obs.begin(scope, 's', start + 2, 'event2');
    assert.equal(resume.tracker.frozenProtention, 0);
    assert.equal(resume.tracker.prevConfidence, 0.38);
    assert.equal(resume.tracker.psiSensitivity, 0.71);
    assert.deepEqual(resume.tracker.prevT2Flags, ['SUSPENSION_CHANNEL']);
    for (const untrusted of [{ ...scope, speakerPersonId: null }, { ...scope, nameCollision: true }]) {
      const skipped = obs.begin(untrusted, 's', start + 3, 'event3');
      assert.equal(skipped.context.restored, false);
      assert.equal(skipped.commit(), false);
    }
    obs.recordOutcome('s', 'DELIVERED_INTERRUPTED', 'someone_else');
    assert.equal(obs.begin(scope, 's', start + 4, 'event4').context.interrupted, false);
    assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM interaction_trajectories').get()?.n, 1);
  } finally { await rt.closeAsync(); }
});

test('the QQ bridge and transport tag resolve once and do not double count a group interaction', async () => {
  const rt = runtime();
  try {
    const nowIso = new Date(start).toISOString();
    const gate = await rt.createBridgeService().evaluateInbound({ sessionId: 'qq', nowIso,
      envelope: { platform: 'qq_official', botId: 'test', chatId: 'g1', senderId: 'speaker',
        conversationType: 'group', text: '你好呀', directMentioned: true } });
    assert.equal(gate.shouldEnter, true);
    const meta = parseDshImSourceFromText('<dsh_im_source>{"channel":"qq_official","conversationType":"group","chatId":"g1","senderId":"speaker"}</dsh_im_source>')!;
    rt.ensureImScopeBound('qq', meta, nowIso);
    const turn = await rt.prepareTurnCue({ sessionId: 'qq', turnNo: 1, traceId: 'qq-1', nowIso,
      userText: '你好呀', speakerChannelHint: meta.channel, speakerExternalUserId: meta.senderId, directMentioned: true });
    assert.equal(turn.identity.speakerPersonId, gate.scope.speakerPersonId);
    assert.equal(turn.groupFunnelDecision, null);
    assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM persons').get()?.n, 1);
    const ledger = rt.fastGate.getGroupLedger(turn.identity.roleId, turn.identity.audienceId, start);
    rt.storage.saveGroupInterjectionLedger({ ...ledger, weight: 0.35, acknowledgedCount: 2, ignoredCount: 4 });
    const audit = rt.buildWindowMetricsFromAudit(turn.identity.audienceId, turn.identity.roleId);
    assert.deepEqual([audit.interjectionWeight, audit.acknowledgedCount, audit.ignoredCount], [0.35, 2, 4]);
    assert.equal(rt.buildWindowMetricsFromAudit('other').ignoredCount, 0);
    rt.finalizeDeliveredTurn('qq', '测试回复', nowIso, { turnNo: 1, outputTokens: 6 });
    const plan = rt.planOutboundDelivery({ sessionId: 'qq', rawText: '测试回复', nowIso }).richPlan;
    rt.settleImDeliveryReceipt({ planId: plan.planId, sessionId: 'qq', outcomeCode: 'DELIVERED_OK',
      deliveredCount: 1, totalCount: 1, interrupted: false, settledAtIso: nowIso });
    const linked = rt.storage.connection.prepare("SELECT notes_json FROM channel_observations WHERE outcome_code='DELIVERED_OK'").get();
    assert.equal(JSON.parse(String(linked?.notes_json)).generationTraceId, 'qq-1');
  } finally { await rt.closeAsync(); }
});

test('folding attributed turns previews each speaker separately and cannot publish hypotheses or skills', async () => {
  const rt = runtime();
  try {
    bind(rt, 's');
    const nowIso = new Date(start).toISOString();
    rt.ensureImScopeBound('s', { channel: 'qq', conversationType: 'group', senderId: 'other', chatId: 'g1' }, nowIso);
    const nodes = ['speaker','other','speaker','unknown','other','speaker','speaker'].map((id, seq) => ({
      seq, type: 'user/message' as const, sourceKind: 'companion-im', sourceSpeakerId: id,
      text: '<dsh_im_source>' + JSON.stringify({ senderId: id, channel: 'qq_official', chatId: 'g1',
        conversationType: 'group' }) + '</dsh_im_source>我喜欢把这个步骤称为「测试概念」，定义：只用于离线验证的演练用词' + seq,
    }));
    const agent = { id: 's', session: { id: 's', surfaceNodes: nodes, append() { return nodes.length; } } };
    await rt.runAgentIdleMaintenance(agent as any, { retainRecentTurns: 2, minFoldNodes: 3, nowIso });
    const summary = String(rt.storage.connection.prepare('SELECT input_summary_json FROM evolution_cycles').get()?.input_summary_json);
    const preview = JSON.parse(summary).distillationPreview;
    assert.equal(preview.speakers, 2);
    assert.equal(preview.turns, 4);
    const concepts=rt.storage.connection.prepare("SELECT person_id,body FROM research_candidates WHERE kind='concept' ORDER BY person_id").all();
    assert.deepEqual(concepts.map(c=>c.person_id),['person:qq:other','person:qq:speaker']);
    assert.ok(concepts.every(c=>JSON.parse(String(c.body)).samples===2));
    assert.doesNotMatch(summary, /测试概念|unknown|person:qq/);
    for (const t of ['idiographic_user_models','concept_crystals','executable_skills','rsi_candidates']) {
      assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM ' + t).get()?.n, 0);
    }
  } finally { await rt.closeAsync(); }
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
    assert.equal(feedbackAdjustment({ yes: 0, no: 0, refused: 0 }, { yes: 1, no: 4, refused: 0 }), 0);
    assert.equal(feedbackAdjustment({ yes: 0, no: 0, refused: 0 }, { yes: 3, no: 0, refused: 2 }), 0.05);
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
