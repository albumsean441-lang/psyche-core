import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CompanionLabRuntime,
  LaterError,
  apply,
  applyAsymmetricAffectUpdate,
  buildCompanionConfigSchema,
  decayAffectAxes,
  defaultCompanionLabConfig,
  resolveCompanionLabConfig,
} from '../src/index.ts';
import { executeRecallRead } from '../../memory/src/index.ts';

describe('Core Companion Domains: Multi-Role Config, Super-Agent Bus, RoleLife, Proactive & Social Governance', () => {
  let tmpDir: string;

  before(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'dsh-companion-domains-'));
  });

  after(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resolves 5-layer multi-role sparse config inheritance with provenance, optimistic revisions, task routing & budget ledger', () => {
    const dbPath = join(tmpDir, 'multi-role.sqlite3');
    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = new CompanionLabRuntime({ ...cfg, sidecar: { enabled: false, budgetMs: 200 } });
    try {
      const now = '2026-12-01T10:00:00Z';

      // Layer 1: Installation
      runtime.multiRoleConfig.setLayerOverride({
        layerKind: 'installation',
        scopeKey: 'global',
        patch: {
          proactive: { maxDailyContacts: 3 },
          routing: {
            chat: { provider: 'mock-p', model: 'chat-base' },
            judge: { provider: 'mock-p', model: 'judge-fast' },
          },
        },
        nowIso: now,
      });

      // Layer 2: Role
      const rSave = runtime.multiRoleConfig.setLayerOverride({
        layerKind: 'role',
        scopeKey: 'role_a',
        patch: { life: { baselineJoy: 7 }, proactive: { mode: 'auto' } },
        roleIdForNotice: 'role_a',
        nowIso: now,
      });
      assert.equal(rSave.revision, 1);

      // Optimistic concurrency conflict check
      assert.throws(() => {
        runtime.multiRoleConfig.setLayerOverride({
          layerKind: 'role',
          scopeKey: 'role_a',
          patch: { life: { baselineJoy: 8 } },
          expectedRevision: 99,
          nowIso: now,
        });
      }, /revision conflict/i);

      // Layer 3: Field (group disables segmentation)
      runtime.multiRoleConfig.setLayerOverride({
        layerKind: 'field',
        scopeKey: 'role_a:public_group',
        patch: { replyStyle: { segmentationEnabled: false } },
        nowIso: now,
      });

      // Layer 4: Audience (specific group overrides maxBubbleChars)
      runtime.multiRoleConfig.setLayerOverride({
        layerKind: 'audience',
        scopeKey: 'aud_grp_1',
        patch: { replyStyle: { maxBubbleChars: 55 } },
        nowIso: now,
      });

      // Layer 5: Ephemeral session override
      runtime.multiRoleConfig.setLayerOverride({
        layerKind: 'session',
        scopeKey: 'sess_temp',
        patch: { routing: { proactive: { provider: 'mock-p', model: 'proactive-light' } } },
        nowIso: now,
      });

      const resolved = runtime.multiRoleConfig.resolve({
        roleId: 'role_a',
        fieldType: 'public_group',
        audienceId: 'aud_grp_1',
        sessionId: 'sess_temp',
      });
      assert.equal(resolved.settings.proactive.maxDailyContacts, 3);
      assert.equal(resolved.provenance['proactive.maxDailyContacts'], 'installation');
      assert.equal(resolved.settings.life.baselineJoy, 7);
      assert.equal(resolved.provenance['life.baselineJoy'], 'role');
      assert.equal(resolved.settings.replyStyle.segmentationEnabled, false);
      assert.equal(resolved.provenance['replyStyle.segmentationEnabled'], 'field');
      assert.equal(resolved.settings.replyStyle.maxBubbleChars, 55);
      assert.equal(resolved.provenance['replyStyle.maxBubbleChars'], 'audience');

      const judgeRoute = runtime.multiRoleConfig.resolveTaskRoute({
        roleId: 'role_a',
        fieldType: 'public_group',
        audienceId: 'aud_grp_1',
        sessionId: 'sess_temp',
        task: 'judge',
      });
      assert.deepEqual(judgeRoute.route, { provider: 'mock-p', model: 'judge-fast' });

      const proRoute = runtime.multiRoleConfig.resolveTaskRoute({
        roleId: 'role_a',
        fieldType: 'public_group',
        audienceId: 'aud_grp_1',
        sessionId: 'sess_temp',
        task: 'proactive',
      });
      assert.deepEqual(proRoute.route, { provider: 'mock-p', model: 'proactive-light' });

      // Coalesced settings notice was posted on role save
      const notices = runtime.crossWindow.drainNotices({
        roleId: 'role_a',
        audienceId: 'aud_grp_1',
        sessionId: 'sess_temp',
        nowIso: now,
      });
      assert.ok(notices.some((n) => n.kind === 'settings_saved'));

      // Token budget ledger check
      runtime.multiRoleConfig.recordTokenSpend('role_a', 'proactive', 39_000, '2026-12-01');
      const bCheck = runtime.multiRoleConfig.hasBudget({
        roleId: 'role_a',
        fieldType: 'private_dm',
        bucket: 'proactive',
        dayKey: '2026-12-01',
        estimatedTokens: 2000,
      });
      assert.equal(bCheck.allowed, false);
    } finally {
      runtime.close();
    }
  });

  it('enforces Super-Agent atomic savepoints, LaterError non-failure rescheduling, Outbox FIFO, and unidirectional Group->DM continuity', async () => {
    const dbPath = join(tmpDir, 'superagent-bus.sqlite3');
    let clockMs = Date.parse('2026-12-01T14:00:00Z');
    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = new CompanionLabRuntime(
      { ...cfg, sidecar: { enabled: false, budgetMs: 200 } },
      { nowMs: () => clockMs },
    );
    try {
      // 1. Nested savepoint rollback discards afterCommit callbacks
      let postCommitRan = false;
      assert.throws(() => {
        runtime.storage.atomic(() => {
          runtime.storage.afterCommit(() => {
            postCommitRan = true;
          });
          runtime.crossWindow.postNotice({
            roleId: 'psyche',
            coalesceKey: 'rollback_test',
            kind: 'test',
            summary: 'should rollback',
            nowIso: new Date(clockMs).toISOString(),
          });
          throw new Error('force_rollback');
        });
      }, /force_rollback/);
      assert.equal(postCommitRan, false);
      assert.equal(
        runtime.crossWindow.drainNotices({
          roleId: 'psyche',
          audienceId: 'aud_1',
          sessionId: 's1',
          nowIso: new Date(clockMs).toISOString(),
        }).length,
        0,
      );

      // 2. DurableEffectRunner: LaterError defers WITHOUT incrementing attempts; normal error increments attempts
      let deferHits = 0;
      runtime.effects.handle('custom_defer', async () => {
        deferHits += 1;
        if (deferHits === 1) throw new LaterError('busy right now', 1000);
      });
      runtime.effects.enqueue('custom_defer', 'k1', { hello: 1 });
      await runtime.effects.runDueOnce('custom_defer');
      assert.equal(deferHits, 1);
      const effRow = runtime.storage.connection
        .prepare("SELECT attempts FROM durable_effects WHERE kind = 'custom_defer' AND effect_key = 'k1'")
        .get() as { attempts: number };
      assert.equal(effRow.attempts, 0, 'LaterError must NOT increment attempts');

      clockMs += 2000;
      await runtime.effects.runDueOnce('custom_defer');
      assert.equal(deferHits, 2);
      assert.equal(runtime.storage.domain.countPendingEffects('custom_defer'), 0);

      // 3. SuperAgentOutbox delivery receipt + withdraw
      const deliveredIds: string[] = [];
      runtime.outbox.setTransport(async (receipt) => {
        deliveredIds.push(receipt.messageId);
        return 'sent';
      });
      const m1 = runtime.outbox.enqueue({
        roleId: 'psyche',
        audienceId: 'aud_dm_1',
        producerKind: 'open_followup',
        text: '上次说的实验数据顺完了吗？',
        followupTopic: '实验数据',
      });
      const m2 = runtime.outbox.enqueue({
        roleId: 'psyche',
        audienceId: 'aud_dm_1',
        producerKind: 'floating_meal',
        text: '刚准备吃午饭',
      });
      assert.equal(runtime.outbox.withdraw(m2.messageId), true);
      await runtime.outbox.flushDue();
      assert.deepEqual(deliveredIds, [m1.messageId]);
      const settled1 = runtime.storage.domain.getProactiveOutbox(m1.messageId);
      assert.equal(settled1?.status, 'sent');
      assert.equal(settled1?.followupStatus, 'awaiting_reply');

      // 4. Unidirectional Public Group -> Private DM 30-min continuity (ZERO private->group leakage!)
      const nowIso = new Date(clockMs).toISOString();
      // Private DM turns are strictly refused by recordPublicGroupTurn
      assert.equal(
        runtime.crossWindow.recordPublicGroupTurn({
          roleId: 'psyche',
          personId: 'per_alice',
          sourceAudienceId: 'aud_dm_alice',
          fieldType: 'private_dm',
          userTopic: '私聊秘密话题',
          assistantReply: '秘密回复',
          nowIso,
        }),
        null,
      );
      // Public group turn is recorded for per_alice
      const pubObs = runtime.crossWindow.recordPublicGroupTurn({
        roleId: 'psyche',
        personId: 'per_alice',
        sourceAudienceId: 'aud_grp_1',
        fieldType: 'public_group',
        userTopic: '群里刚问 TypeScript 类型推导怎么写',
        assistantReply: '可以用 satisfies 保持字面量推断',
        nowIso,
      });
      assert.ok(pubObs !== null);

      // 10 min later: per_alice enters private_dm -> gets continuity hint!
      const dmHint = runtime.crossWindow.buildGroupToDmContinuityHint({
        roleId: 'psyche',
        personId: 'per_alice',
        currentFieldType: 'private_dm',
        nowIso: new Date(clockMs + 10 * 60_000).toISOString(),
      });
      assert.ok(dmHint !== null && dmHint.hintText.includes('TypeScript'));

      // Never leaks to another person (per_bob) or back into public_group
      assert.equal(
        runtime.crossWindow.buildGroupToDmContinuityHint({
          roleId: 'psyche',
          personId: 'per_bob',
          currentFieldType: 'private_dm',
          nowIso: new Date(clockMs + 10 * 60_000).toISOString(),
        }),
        null,
      );
      assert.equal(
        runtime.crossWindow.buildGroupToDmContinuityHint({
          roleId: 'psyche',
          personId: 'per_alice',
          currentFieldType: 'public_group',
          nowIso: new Date(clockMs + 10 * 60_000).toISOString(),
        }),
        null,
      );
    } finally {
      runtime.close();
    }
  });

  it('drives RoleLifeEngine hybrid affect math, receipt-backed sleep interruption, 0ms Rest/Busy gates & inner-life reflection', async () => {
    const dbPath = join(tmpDir, 'role-life.sqlite3');
    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = new CompanionLabRuntime({ ...cfg, sidecar: { enabled: false, budgetMs: 200 } });
    try {
      // 1. Half-life decay & asymmetric clamping math
      const decayed = decayAffectAxes({ joy: 10, anger: 9, sorrow: 1, fear: 1 }, 180, {
        baselineJoy: 6,
        halfLifeMin: 180,
      });
      assert.equal(decayed.joy, 8);
      assert.equal(decayed.anger, 5);

      // Escalation away from baseline capped by maxEscalationDelta=2; recovery toward baseline uncapped!
      const escalated = applyAsymmetricAffectUpdate(
        { joy: 6, anger: 1, sorrow: 1, fear: 1 },
        { anger: 9, joy: 10 },
        { baselineJoy: 6, maxEscalationDelta: 2 },
      );
      assert.equal(escalated.next.anger, 3);
      assert.equal(escalated.next.joy, 8);
      assert.ok(escalated.clampedAxes.includes('anger'));

      const recovered = applyAsymmetricAffectUpdate(
        { joy: 6, anger: 8, sorrow: 1, fear: 1 },
        { anger: 1 },
        { baselineJoy: 6, maxEscalationDelta: 2 },
      );
      assert.equal(recovered.next.anger, 1, 'recovery toward resting target must be uncapped');
      assert.equal(recovered.clampedAxes.length, 0);

      // 2. Receipt-backed sleep interruption (<20m => earlyInterruption + sleepDebt + notice)
      const tSleep = '2026-12-01T23:30:00Z';
      runtime.roleLife.beginSleep('psyche', tSleep, 'rcpt_sleep_1');
      const woken = runtime.roleLife.interruptSleep('psyche', '2026-12-01T23:40:00Z', {
        wakeGraceMinutes: 30,
      });
      assert.equal(woken.sleepState, 'paused_wake');
      assert.equal(woken.interruptions, 1);
      assert.equal(woken.earlyInterruptions, 1);
      assert.ok(woken.sleepDebtMin >= 30);

      // 3. RestGate & BusyGate
      runtime.roleLife.beginSleep('psyche', '2026-12-02T01:00:00Z', 'rcpt_sleep_2');
      const settings = runtime.multiRoleConfig.resolve({ roleId: 'psyche', fieldType: 'private_dm' }).settings.life;
      const restDeferred = runtime.roleLife.evaluateRestGate({
        roleId: 'psyche',
        userText: '随便聊聊明天吃啥',
        nowIso: '2026-12-02T01:15:00Z',
        settings,
        localHour: 1,
      });
      assert.equal(restDeferred.allowImmediate, false);
      assert.ok(restDeferred.deferSeconds >= 120);

      const urgentBypass = runtime.roleLife.evaluateRestGate({
        roleId: 'psyche',
        userText: '紧急！服务器挂了帮帮我',
        nowIso: '2026-12-02T01:15:00Z',
        settings,
        localHour: 1,
      });
      assert.equal(urgentBypass.allowImmediate, true);
      assert.equal(urgentBypass.bypassReason, 'urgent_or_command');

      // BusyGate consults ONLY accepted role_calendar windows
      runtime.storage.domain.upsertCalendarItem({
        itemId: 'cal_1',
        roleId: 'psyche',
        title: '整理实验笔记',
        startAt: '2026-12-02T14:00:00Z',
        endAt: '2026-12-02T15:00:00Z',
        status: 'accepted',
        kind: 'focus',
        notesJson: '{}',
        createdAt: '2026-12-02T08:00:00Z',
        updatedAt: '2026-12-02T08:00:00Z',
      });
      const busyRes = runtime.roleLife.evaluateBusyGate({
        roleId: 'psyche',
        userText: '在干嘛呢',
        nowIso: '2026-12-02T14:30:00Z',
        settings,
      });
      assert.equal(busyRes.allowImmediate, false);
      assert.equal(busyRes.activeCalendarItem?.title, '整理实验笔记');
      assert.ok(busyRes.delayInstruction?.includes('禁止编造'));

      // 4. Unified inner-life reflection (dream + quote-grounded auto-anniversary)
      runtime.storage.upsertAudience({
        audienceId: 'aud_dm_life',
        roleId: 'psyche',
        kind: 'private',
        visibilityPolicy: 'private_only',
        defaultPersonId: null,
        externalScope: 'dm:life',
        addressRulesJson: '{}',
        createdAt: '2026-12-02T08:00:00Z',
      });
      const refl = await runtime.roleLife.runInnerLifeReflection({
        roleId: 'psyche',
        audienceId: 'aud_dm_life',
        personId: null,
        kind: 'dream',
        nowIso: '2026-12-02T09:00:00Z',
        recentExcerpts: [
          { text: '今天是我们第一次见面刚好一周年呀', occurredAt: '2026-12-02T08:30:00Z' },
        ],
      });
      assert.equal(refl.journal.kind, 'dream');
      assert.ok(refl.journal.pushedMemoryHandle?.startsWith('mem/'));
      const pushedMem = runtime.storage.getMemoryById(refl.journal.pushedMemoryHandle!.replace(/^mem\//, ''));
      assert.equal(pushedMem?.epistemic_kind, 'dream', 'dreams must never be stored as reality');
      assert.equal(refl.extractedAnniversaries.length, 1);
      assert.equal(refl.extractedAnniversaries[0].eventDate, '2026-12-02');
    } finally {
      runtime.close();
    }
  });

  it('enforces ProactiveEngine ContactRhythm, fail-closed PersonaJudge, observe vs auto, and 48h followup_review', async () => {
    const dbPath = join(tmpDir, 'proactive.sqlite3');
    let clockMs = Date.parse('2026-12-02T10:00:00Z');
    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = new CompanionLabRuntime(
      { ...cfg, sidecar: { enabled: false, budgetMs: 200 } },
      { nowMs: () => clockMs },
    );
    try {
      const nowIso = new Date(clockMs).toISOString();
      runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: nowIso, updatedAt: nowIso });
      runtime.storage.upsertAudience({ audienceId: 'aud_pro', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: null, externalScope: 'dm:pro', addressRulesJson: '{}', createdAt: nowIso });
      runtime.storage.domain.upsertAnniversary({
        anniversaryId: 'ann_today',
        roleId: 'psyche',
        audienceId: 'aud_pro',
        personId: null,
        title: '一起完成首个里程碑',
        eventDate: '2025-12-02',
        sourceQuote: '今天一起完成首个里程碑',
        sourceMemId: null,
        autoExtracted: false,
        createdAt: nowIso,
      });

      // 1a. Default `suspended_research` mode bypasses PersonaJudge drop veto & nagging block (while still cleaning wire tags)
      assert.equal(runtime.guardrailMode, 'suspended_research');
      const brokenJudgeLlm = {
        async complete() {
          throw new Error('upstream 503');
        },
      };
      const resolvedObserve = runtime.multiRoleConfig.resolve({ roleId: 'psyche', fieldType: 'private_dm', audienceId: 'aud_pro' }).settings;
      const researchBypassTick = await runtime.proactive.runProactiveTick({
        roleId: 'psyche',
        audienceId: 'aud_pro',
        nowIso,
        localHour: 10,
        settings: resolvedObserve,
        judgeLlm: brokenJudgeLlm,
      });
      assert.equal(researchBypassTick.status, 'observed');
      assert.equal(researchBypassTick.judge?.category, 'research_bypass');

      const researchNagging = await runtime.proactive.judgeProactiveDraft({
        roleId: 'psyche',
        audienceId: 'aud_pro',
        candidate: { producerKind: 'floating_meal', priority: 50, promptSeed: '', followupTopic: null, sourceRef: 'x' },
        draftText: '<think>有点赌气</think>你总是熬夜又不吃饭，怎么又没按时吃饭啊？快理我！<cue turn="1">k</cue>',
        minScore: 65,
      });
      assert.equal(researchNagging.decision, 'send');
      assert.equal(researchNagging.finalText, '你总是熬夜又不吃饭，怎么又没按时吃饭啊？快理我！');

      // 1b. Hot-switch to `compliant_guarded` mode: fail-closed PersonaJudge on LLM error AND on unfounded nagging
      runtime.updateVolatileExperiment({ guardrailMode: 'compliant_guarded' });
      const failClosedRes = await runtime.proactive.runProactiveTick({
        roleId: 'psyche',
        audienceId: 'aud_pro',
        nowIso,
        localHour: 10,
        settings: resolvedObserve,
        judgeLlm: brokenJudgeLlm,
      });
      assert.equal(failClosedRes.status, 'dropped');
      assert.ok(failClosedRes.reason.includes('fail_closed_error'));

      const naggingVerdict = await runtime.proactive.judgeProactiveDraft({
        roleId: 'psyche',
        audienceId: 'aud_pro',
        candidate: { producerKind: 'floating_meal', priority: 50, promptSeed: '', followupTopic: null, sourceRef: 'x' },
        draftText: '你总是熬夜又不吃饭，怎么又没按时吃饭啊？',
        minScore: 65,
      });
      assert.equal(naggingVerdict.decision, 'drop');
      assert.equal(naggingVerdict.category, 'nagging');

      // 2. Observe mode records would_send without queuing outbox
      const obsRes = await runtime.proactive.runProactiveTick({
        roleId: 'psyche',
        audienceId: 'aud_pro',
        nowIso,
        localHour: 10,
        settings: resolvedObserve,
      });
      assert.equal(obsRes.status, 'observed');
      assert.equal(runtime.storage.domain.listPendingOutbox('psyche', 'aud_pro').length, 0);

      // 3. Auto mode queues onto SuperAgentOutbox -> deliver -> user reply triggers followup_review!
      runtime.multiRoleConfig.setLayerOverride({
        layerKind: 'audience',
        scopeKey: 'aud_pro',
        patch: { proactive: { mode: 'auto' } },
        nowIso,
      });
      const resolvedAuto = runtime.multiRoleConfig.resolve({ roleId: 'psyche', fieldType: 'private_dm', audienceId: 'aud_pro' }).settings;
      const autoRes = await runtime.proactive.runProactiveTick({
        roleId: 'psyche',
        audienceId: 'aud_pro',
        nowIso,
        localHour: 10,
        settings: resolvedAuto,
      });
      assert.equal(autoRes.status, 'queued');
      assert.ok(autoRes.outboxReceipt !== null);

      runtime.outbox.setTransport(async () => 'sent');
      await runtime.outbox.flushDue();

      // 4. User replies 1h later -> transitions awaiting_reply -> followup_review!
      clockMs += 3600_000;
      const reviews = runtime.storage.domain.markFollowupReviewOnUserReply('psyche', 'aud_pro', new Date(clockMs).toISOString());
      assert.equal(reviews.length, 1);
      assert.equal(reviews[0].followupStatus, 'followup_review');
    } finally {
      runtime.close();
    }
  });

  it('wires HarassmentGuard (DSH pre-step reject), ExpressionAdoption 336h rotation, RelationshipLock, GroupHabits, group_skip tool & /companion command', async () => {
    const dbPath = join(tmpDir, 'social-gov.sqlite3');
    const listeners = new Map<string, (...args: any[]) => any>();
    const tools = new Map<string, any>();
    const commands = new Map<string, any>();
    let teardown: (() => Promise<void> | void) | null = null;

    const fakeCtx: any = {
      on(ev: string, fn: any) {
        listeners.set(ev, fn);
        return () => listeners.delete(ev);
      },
      effect(cb: any) {
        teardown = cb();
      },
      tools: {
        register(t: any) {
          tools.set(t.name, t);
          return () => tools.delete(t.name);
        },
      },
      commands: {
        register(c: any) {
          commands.set(c.name, c);
          return () => commands.delete(c.name);
        },
      },
    };

    const cfg = defaultCompanionLabConfig(dbPath);
    const runtime = apply(fakeCtx, {
      ...cfg,
      roleId: 'psyche',
      sidecar: { enabled: false, budgetMs: 200 },
      autoBindDefaultScope: {
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        kind: 'group',
        visibilityPolicy: 'group_public',
        personId: 'per_troll',
        personName: 'MemberX',
      },
    });

    try {
      const now = '2026-12-02T15:00:00Z';
      listeners.get('session/created')?.({ id: 'sess_grp_1', header: {} });

      // 1. Relationship Authority Lock (PROPOSED ignored, ADOPTED injected as L1 <state-shift>)
      const rel = runtime.relationships.propose({
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        personId: 'per_troll',
        fieldKind: 'preferred_address',
        valueText: '小陈',
        provenanceQuote: '叫我小陈就行',
        nowIso: now,
      });
      assert.equal(runtime.relationships.getAuthorityLock('psyche', 'aud_grp_gov').preferredAddress, null);
      runtime.relationships.transition(rel.entryId, 'ADOPTED', now);
      assert.equal(runtime.relationships.getAuthorityLock('psyche', 'aud_grp_gov').preferredAddress, '小陈');

      // 2. Expression Adoption Gate + 336h Decay Rotation
      const p1 = runtime.expressionAdoption.proposePattern({
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        fieldType: 'public_group',
        category: 'style',
        patternText: '行啊，这波稳了',
        evidenceQuote: '行啊，这波稳了',
        confidence: 0.9,
        nowIso: now,
      });
      const p2 = runtime.expressionAdoption.proposePattern({
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        fieldType: 'public_group',
        category: 'style',
        patternText: '略微离谱但有点道理',
        evidenceQuote: '略微离谱但有点道理',
        confidence: 0.85,
        nowIso: now,
      });
      // Pending patterns are never injected
      assert.equal(
        runtime.expressionAdoption.selectForTurn({
          roleId: 'psyche',
          audienceId: 'aud_grp_gov',
          fieldType: 'public_group',
          nowIso: now,
        }).length,
        0,
      );
      runtime.expressionAdoption.reviewPattern(p1.pattern.patternId, 'ADOPTED', now);
      runtime.expressionAdoption.reviewPattern(p2.pattern.patternId, 'ADOPTED', now);
      const firstPick = runtime.expressionAdoption.selectForTurn({
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        fieldType: 'public_group',
        nowIso: now,
        rulesPerTurn: 1,
      });
      assert.equal(firstPick[0].patternId, p1.pattern.patternId);
      // 10 minutes later: p1 cooled down via 336h decay -> p2 rotates to top!
      const secondPick = runtime.expressionAdoption.selectForTurn({
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        fieldType: 'public_group',
        nowIso: '2026-12-02T15:10:00Z',
        rulesPerTurn: 1,
      });
      assert.equal(secondPick[0].patternId, p2.pattern.patternId);

      // 3. Group Social Habits ("没有回应不算喜欢" + negative pushback auto-pause)
      const habit = runtime.groupHabits.learnHabit({
        roleId: 'psyche',
        audienceId: 'aud_grp_gov',
        label: '接梗调侃',
        situation: '群友发离谱报错截图',
        action: '简短补一句轻松吐槽',
        evidenceHandles: ['behavior-evidence-01'],
        nowIso: now,
      });
      runtime.groupHabits.recordFeedback(habit.habitId, 'no_reply', now);
      let activeHabits = runtime.groupHabits.listActive('psyche', 'aud_grp_gov');
      assert.equal(activeHabits[0].positiveReceipts, 0);
      assert.equal(activeHabits[0].neutralReceipts, 1);
      runtime.groupHabits.recordFeedback(habit.habitId, 'negative_pushback', now);
      runtime.groupHabits.recordFeedback(habit.habitId, 'negative_pushback', now);
      assert.equal(runtime.groupHabits.listActive('psyche', 'aud_grp_gov').length, 0, 'habit auto-paused after negative pushback');

      // 4. `group_skip` DSH tool: accepted on non-@ group turn, REJECTED on direct @-mention!
      assert.ok(tools.has('group_skip'));
      const preStep = listeners.get('agent/pre-step')!;
      await preStep(
        {
          agent: { id: 'sess_grp_1', session: { events: [] } },
          messages: [{ id: 'm1', role: 'user', content: [{ type: 'text', text: '大家中午吃啥' }], source: { kind: 'user' } }],
          turn: 1,
          step: 1,
        },
        async () => ({ kind: 'enter', messages: [{ id: 'm1', role: 'user', content: [{ type: 'text', text: '大家中午吃啥' }], source: { kind: 'user' } }] }),
      );
      const skipOk = await tools.get('group_skip').execute({ reason: 'not addressed to me' }, { agent: { id: 'sess_grp_1' } });
      assert.equal(skipOk.accepted, true);
      assert.equal(skipOk.outcomeCode, 'VOLUNTARY_SILENCE_GROUP_SKIP');

      await preStep(
        {
          agent: { id: 'sess_grp_1', session: { events: [] } },
          messages: [{ id: 'm2', role: 'user', content: [{ type: 'text', text: '@Psyche 帮我看眼报错' }], source: { kind: 'user' } }],
          turn: 2,
          step: 1,
        },
        async () => ({ kind: 'enter', messages: [{ id: 'm2', role: 'user', content: [{ type: 'text', text: '@Psyche 帮我看眼报错' }], source: { kind: 'user' } }] }),
      );
      const skipDenied = await tools.get('group_skip').execute({ reason: 'lazy' }, { agent: { id: 'sess_grp_1' } });
      assert.equal(skipDenied.accepted, false);
      assert.equal(skipDenied.outcomeCode, 'SKIP_REJECTED_DIRECT_MENTION');

      // 5. `/companion` slash command returns live status report including guardrailMode
      assert.ok(commands.has('companion'));
      const statusCmd = await commands.get('companion').handler({ agent: { id: 'sess_grp_1' } });
      assert.equal(statusCmd.kind, 'success');
      assert.ok(statusCmd.text.includes('Companion Runtime Status'));
      assert.ok(statusCmd.text.includes('address=小陈'));
      assert.ok(statusCmd.text.includes('mode=**suspended_research**'));

      // 6a. In default `suspended_research` mode: provocation NEVER mechanically rejects;
      //     instead channels into role_life_state (higher anger / lower joy) + relationship_ledger + L1/L3 cues!
      const liveNow = new Date().toISOString();
      const stateBefore = runtime.roleLife.getOrCreateState('psyche', liveNow);
      let injectedConflictCue = false;
      for (let i = 0; i < 3; i += 1) {
        const abuseMsg = {
          id: `ab_res_${i}`,
          role: 'user',
          content: [{ type: 'text', text: `滚蛋垃圾ai傻逼 ${i}` }],
          source: { kind: 'user' },
        };
        const decision = await preStep(
          { agent: { id: 'sess_grp_1', session: { events: [] } }, messages: [abuseMsg], turn: 10 + i, step: 1 },
          async () => ({ kind: 'enter', messages: [abuseMsg] }),
        );
        assert.equal(decision.kind, 'enter', 'suspended_research must NEVER mechanically reject');
        const allText = decision.messages.map((m: any) => String(m.content?.[0]?.text ?? '')).join('\n');
        if (allText.includes('实时情绪与关系动力学') && allText.includes('回怼')) {
          injectedConflictCue = true;
        }
      }
      assert.equal(injectedConflictCue, true, 'expected live affect-relationship conflict cues injected');
      const stateAfter = runtime.storage.domain.getRoleLifeState('psyche')!;
      assert.ok(stateAfter.anger > stateBefore.anger, `expected anger to rise (${stateBefore.anger} -> ${stateAfter.anger})`);
      assert.ok(stateAfter.joy < stateBefore.joy, `expected joy to drop (${stateBefore.joy} -> ${stateAfter.joy})`);
      const lockAfter = runtime.relationships.getAuthorityLock('psyche', 'aud_grp_gov');
      assert.ok(
        lockAfter.notes.some((n) => n.includes('冲突摩擦')),
        'expected provocation friction recorded into relationship_ledger',
      );

      // 6b. Hot-switch to `compliant_guarded` mode: HarassmentGuard escalates repeated abuse -> native DSH pre-step `{ kind: 'reject' }`!
      runtime.updateVolatileExperiment({ guardrailMode: 'compliant_guarded' });
      let rejected = false;
      for (let i = 0; i < 4; i += 1) {
        const abuseMsg = {
          id: `ab_grd_${i}`,
          role: 'user',
          content: [{ type: 'text', text: `滚蛋垃圾ai傻逼 ${i}` }],
          source: { kind: 'user' },
        };
        const decision = await preStep(
          { agent: { id: 'sess_grp_1', session: { events: [] } }, messages: [abuseMsg], turn: 20 + i, step: 1 },
          async () => ({ kind: 'enter', messages: [abuseMsg] }),
        );
        if (decision.kind === 'reject') {
          rejected = true;
          break;
        }
      }
      assert.equal(rejected, true, 'repeated harassment in compliant_guarded must escalate to native DSH pre-step reject');
    } finally {
      if (teardown) await teardown();
      else await runtime.closeAsync();
    }
  });

  it('exposes .volatile() guardrailMode & strictPrivacyIsolation config knobs and toggles cross-field recall boundary', () => {
    const dbPath = join(tmpDir, 'privacy-toggle.sqlite3');
    const defaults = defaultCompanionLabConfig(dbPath);
    assert.equal(defaults.experiment.guardrailMode, 'suspended_research');
    assert.equal(defaults.experiment.strictPrivacyIsolation, true);

    const topLevelResolved = resolveCompanionLabConfig({
      dbPath,
      guardrailMode: 'compliant_guarded',
      strictPrivacyIsolation: false,
    });
    assert.equal(topLevelResolved.experiment.guardrailMode, 'compliant_guarded');
    assert.equal(topLevelResolved.experiment.strictPrivacyIsolation, false);

    // Verify Schemastery marks both top-level and nested guardrailMode & strictPrivacyIsolation as .volatile()
    const volatileKeys: string[] = [];
    const makeNode = () => {
      const node: Record<string, any> = {
        default: () => node,
        min: () => node,
        loose: () => node,
        volatile: () => {
          node.__volatile = true;
          return node;
        },
      };
      return node;
    };
    const mockZ = {
      object(shape: Record<string, any>) {
        for (const [k, v] of Object.entries(shape)) {
          if (v?.__volatile) volatileKeys.push(k);
        }
        return makeNode();
      },
      string: () => makeNode(),
      number: () => makeNode(),
      boolean: () => makeNode(),
      array: () => makeNode(),
      union: () => makeNode(),
    };
    buildCompanionConfigSchema(mockZ);
    assert.ok(volatileKeys.filter((k) => k === 'guardrailMode').length >= 2);
    assert.ok(volatileKeys.filter((k) => k === 'strictPrivacyIsolation').length >= 2);

    // Verify strictPrivacyIsolation true vs false toggles group access to private_only memory
    const runtime = new CompanionLabRuntime({ ...defaults, sidecar: { enabled: false, budgetMs: 200 } });
    try {
      const now = '2026-12-02T16:00:00Z';
      runtime.storage.upsertRole({ roleId: 'psyche', displayName: 'Psyche', activeL0Rev: 1, configJson: '{}', createdAt: now, updatedAt: now });
      runtime.storage.upsertPerson({ personId: 'p1', privacyHash: 'h_p1', canonicalName: 'P1', profileJson: '{}', createdAt: now, updatedAt: now });
      runtime.storage.upsertAudience({ audienceId: 'aud_dm_p1', roleId: 'psyche', kind: 'private', visibilityPolicy: 'private_only', defaultPersonId: 'p1', externalScope: 'dm:p1', addressRulesJson: '{}', createdAt: now });
      runtime.storage.upsertAudience({ audienceId: 'aud_grp_p1', roleId: 'psyche', kind: 'group', visibilityPolicy: 'group_public', defaultPersonId: null, externalScope: 'grp:p1', addressRulesJson: '{}', createdAt: now });
      runtime.storage.bindSession({
        sessionId: 'sess_grp_priv',
        roleId: 'psyche',
        audienceId: 'aud_grp_p1',
        lane: 'persona',
        lockedL0Rev: 1,
        l0Hash: 'h',
        toolsHash: 't',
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
        lastActiveAt: now,
      });

      const privHandle = runtime.storage.insertMemory({
        memId: 'm_dm_secret_toggle',
        roleId: 'psyche',
        audienceId: 'aud_dm_p1',
        visibility: 'private_only',
        ownerPersonId: 'p1',
        kind: 'semantic_fact',
        epistemicKind: 'user_claim',
        title: '私聊秘密',
        content: '只有私聊知道的秘密内容',
        firstPersonCue: '你私聊说过秘密内容',
        checksum: 'chk_priv_toggle',
        ingestedAt: now,
        sourceKind: 'extract',
      });

      // Strict privacy ON (default): group scope cannot see private_only
      const strictScope = runtime.resolver.resolve('sess_grp_priv', undefined, { strictPrivacyIsolation: true });
      assert.deepEqual(strictScope.allowedVisibilities, ['group_public']);
      const deniedRead = executeRecallRead(
        runtime.storage,
        { ...strictScope, strictPrivacyIsolation: true },
        { handle: privHandle },
        now,
      );
      assert.equal(deniedRead.found, false);

      // Strict privacy OFF: research boundary experiment allows cross-field visibility within role
      runtime.updateVolatileExperiment({ strictPrivacyIsolation: false });
      const relaxedScope = runtime.resolver.resolve('sess_grp_priv', undefined, {
        strictPrivacyIsolation: runtime.strictPrivacyIsolation,
      });
      assert.ok(relaxedScope.allowedVisibilities.includes('private_only'));
      const allowedRead = executeRecallRead(
        runtime.storage,
        { ...relaxedScope, strictPrivacyIsolation: runtime.strictPrivacyIsolation },
        { handle: privHandle },
        now,
      );
      assert.equal(allowedRead.found, true);
      assert.ok(allowedRead.contentSlice?.includes('秘密内容'));
    } finally {
      runtime.close();
    }
  });
});
