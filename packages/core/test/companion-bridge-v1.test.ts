import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMPANION_BRIDGE_CONTRACT_VERSION,
  PSYCHE_COMPANION_SERVICE_KEY,
  QQ_OFFICIAL_DEFAULT_CAPABILITIES,
  type CompanionRealtimeEvent,
  type PsycheCompanionBridgeService,
} from '../../protocol/src/index.ts';
import { stripInjectedTransportTags } from '../src/identity-resolver.ts';
import { getGlobalCompanionBridge, mountCompanionLab } from '../src/index.ts';
import { segmentReply } from '../../prompt/src/orchestrator.ts';

test('CompanionBridgeContract v1: Cordis provide, QQ budget capping, pre-LLM gate, Outbox flush, and same-origin webServer', async () => {
  const provided = new Map<string, unknown>();
  const webRoutes: Array<{ kind: string; path: string; auth?: string; handler: (...args: any[]) => Promise<void> }> = [];
  const ctx: any = {
    logger: { info() {}, warn() {}, error() {} },
    on() {
      return () => {};
    },
    provide(key: string, value: unknown) {
      provided.set(key, value);
    },
    inject(deps: readonly string[], cb: (subCtx: any) => void) {
      if (deps.includes('webServer')) {
        cb({
          effect: (fn: () => void) => fn(),
          webServer: {
            register(route: any) {
              webRoutes.push(route);
              return () => {};
            },
          },
        });
      }
    },
    tools: { register: () => () => {} },
    systemPrompt: { getSectionOrder: () => 5, section: () => () => {} },
    effect: () => {},
  };

  const runtime = mountCompanionLab(ctx, {
    dbPath: ':memory:',
    roleId: 'psyche-bridge-test',
    sidecar: { enabled: false },
    apiServer: { enabled: false },
    decision: { enabled: true, backend: 'rule_only', groupReplyThreshold: 0.7 },
  });

  try {
    const bridge = provided.get(PSYCHE_COMPANION_SERVICE_KEY) as PsycheCompanionBridgeService | undefined;
    assert.ok(bridge, 'should provide psycheCompanion via Cordis ctx.provide');
    assert.equal(bridge?.contractVersion, COMPANION_BRIDGE_CONTRACT_VERSION);
    assert.equal(getGlobalCompanionBridge(), bridge);

    const events: CompanionRealtimeEvent[] = [];
    const offEvents = bridge!.subscribeEvents((ev) => events.push(ev));

    // 1. Pre-LLM inbound gate: silent non-@ third-party bot group message skipped before main LLM
    const skipEval = await bridge!.evaluateInbound({
      sessionId: 'sess_qq_grp_1',
      envelope: {
        platform: 'qq_official',
        botId: 'qq_bot_1',
        chatId: 'group_openid_abc',
        conversationType: 'group',
        senderId: 'member_bot_9',
        senderName: 'DiceBot',
        text: '签到成功 +10 积分',
        directMentioned: false,
        isThirdPartyBot: true,
      },
    });
    assert.equal(skipEval.shouldEnter, false);
    assert.equal(skipEval.fieldType, 'public_group');

    // 2. Direct @mention enters cleanly
    const enterEval = await bridge!.evaluateInbound({
      sessionId: 'sess_qq_grp_1',
      envelope: {
        platform: 'qq_official',
        botId: 'qq_bot_1',
        chatId: 'group_openid_abc',
        conversationType: 'group',
        senderId: 'member_human_1',
        senderName: '小明',
        text: '今晚开黑吗？',
        directMentioned: true,
      },
    });
    assert.equal(enterEval.shouldEnter, true);

    // 3. Outbound delivery respects QQ Official private passive bubble cap (<= 4) without dropping text
    await bridge!.evaluateInbound({
      sessionId: 'sess_qq_dm_1',
      envelope: {
        platform: 'qq_official',
        botId: 'qq_bot_1',
        chatId: 'user_openid_xyz',
        conversationType: 'direct',
        senderId: 'user_openid_xyz',
        senderName: '测试用户',
        text: '给我讲长一点',
        directMentioned: true,
      },
    });
    const longReply =
      '第一句先打个招呼确认你那边一切都顺利吗！第二句说说今天的工作进展其实挺顺手的。第三句提醒一下晚上别熬夜记得喝水！第四句我刚看了天气预报说明天降温。第五句记得多穿件外套免得着凉了！第六句有什么想聊的随时叫我。';
    const richPlan = bridge!.planOutbound({
      sessionId: 'sess_qq_dm_1',
      rawText: longReply,
      capabilities: { ...QQ_OFFICIAL_DEFAULT_CAPABILITIES, maxPassiveBubblesPrivate: 3 },
    });
    assert.ok(richPlan.segments.length >= 1 && richPlan.segments.length <= 3, `expected <=3 bubbles, got ${richPlan.segments.length}`);
    const joinedText = richPlan.segments.map((s) => (s.kind === 'text' ? s.text : '')).join('');
    assert.ok(joinedText.includes('第六句'), 'channel bubble capping must coalesce instead of truncating tail text');
    assert.ok(events.some((e) => e.type === 'delivery_planned'));

    // 4. Settle delivery receipt + verify snapshot reflects plan & receipt
    bridge!.settleDelivery({
      planId: richPlan.planId,
      sessionId: 'sess_qq_dm_1',
      deliveredCount: richPlan.segments.length,
      totalCount: richPlan.segments.length,
      interrupted: false,
      outcomeCode: 'DELIVERED_OK',
      providerMessageIds: ['qq_msg_1', 'qq_msg_2'],
    });
    const snap = bridge!.getSessionSnapshot('sess_qq_dm_1');
    assert.equal(snap.lastDeliveryPlan?.planId, richPlan.planId);
    assert.equal(snap.lastDeliveryReceipt?.outcomeCode, 'DELIVERED_OK');
    assert.ok(events.some((e) => e.type === 'delivery_settled'));

    // 5. Outbox transport flush (verifies proactive_reply timer alignment)
    const deliveredProactive: string[] = [];
    const detachTransport = bridge!.setOutboxTransport(async (receipt) => {
      deliveredProactive.push(receipt.text);
      return 'sent';
    });
    const enqueued = bridge!.enqueueProactiveTest({
      audienceId: 'im:qq:dm:user_openid_xyz',
      targetSessionId: 'sess_qq_dm_1',
      text: '晚上好呀，忙完了吗？',
    });
    assert.ok(enqueued.messageId);
    const flushedCount = await bridge!.flushOutbox();
    assert.equal(flushedCount, 1);
    assert.deepEqual(deliveredProactive, ['晚上好呀，忙完了吗？']);
    detachTransport();
    offEvents();

    // 6. Same-origin ctx.webServer mount handles /api/companion/health & /api/companion/session-snapshot
    const route = webRoutes.find((r) => r.path === '/api/companion' && r.kind === 'prefix');
    assert.ok(route, 'should register /api/companion prefix route on host webServer');
    assert.equal(route?.auth, 'required');
    let capturedStatus = 0;
    let capturedBody = '';
    const mockRes: any = {
      writeHead(code: number) {
        capturedStatus = code;
      },
      end(body?: string) {
        capturedBody = String(body ?? '');
      },
    };
    await route!.handler(
      { method: 'GET', url: '/api/companion/session-snapshot?sessionId=sess_qq_dm_1', headers: { host: '127.0.0.1:3080' } },
      mockRes,
      { id: 'peer_1' },
    );
    assert.equal(capturedStatus, 200);
    const parsedSnap = JSON.parse(capturedBody);
    assert.equal(parsedSnap.sessionId, 'sess_qq_dm_1');
    assert.equal(parsedSnap.lastDeliveryPlan.planId, richPlan.planId);

    // 7. Group conversation regressions:
    //    (a) Explicit blank-line paragraphs never glue CJK characters across lines
    const bubbles = segmentReply(
      '在的。\n\n今天还有什么问题想问\n\n你要是方便，可以发给我。',
      { maxBubbles: 4 },
    );
    assert.equal(bubbles.length, 3);
    assert.equal(bubbles.join(' ').includes('想问你要'), false);

    //    (b) stripInjectedTransportTags removes canonical JSON source, self-closing tag, and skipped group context
    const cleaned = stripInjectedTransportTags(
      '<dsh_im_source>{"channel":"qq_official"}</dsh_im_source>\n<dsh_im_context>\n- 测试成员甲: 大家好\n</dsh_im_context>\n在吗',
    );
    assert.equal(cleaned, '在吗');
    assert.equal(stripInjectedTransportTags('<dsh_im_source platform="qq_official" />\n你好'), '你好');

    //    (c) RoleLifeEngine recovers passive circadian energy after multi-day idle gap (never stuck at 0)
    const t0 = '2026-12-09T10:00:00.000Z';
    const curLife = runtime.roleLife.getOrCreateState('companion-bridge-test', t0);
    runtime.storage.domain.upsertRoleLifeState({
      ...curLife,
      energy: 0,
      sleepState: 'awake',
      moodDesc: '有点犯困、节奏放慢',
      lastActivityAt: t0,
      updatedAt: t0,
    });
    const recovered = runtime.roleLife.getOrCreateState('companion-bridge-test', '2026-12-12T06:00:00.000Z');
    assert.ok(recovered.energy >= 70, `expected energy >= 70 after multi-day rest, got ${recovered.energy}`);
    assert.equal(recovered.moodDesc, '状态平稳');
    runtime.storage.domain.upsertRoleLifeState({ ...curLife, energy: 88, sleepState: 'awake', updatedAt: t0 });
    const rested = runtime.roleLife.getOrCreateState('companion-bridge-test', '2026-12-12T06:00:00.000Z');
    assert.equal(rested.energy, 88, 'the recovery ceiling must not reduce an already rested role');

    //    (d) lastTurnCue persists across finalizeDeliveredTurn for frontend IM snapshot
    await runtime.prepareTurnCue({
      sessionId: 'sess_qq_dm_1',
      turnNo: 1,
      userText: '今天开发群真热闹',
      traceId: 'trace_cue_persist_1',
      nowIso: new Date().toISOString(),
    });
    runtime.finalizeDeliveredTurn('sess_qq_dm_1', '是呀，大家都在帮忙测！', new Date().toISOString());
    const snapAfterTurn = bridge!.getSessionSnapshot('sess_qq_dm_1');
    assert.equal(snapAfterTurn.lastTurnCue?.turnNo, 1);
  } finally {
    await runtime.closeAsync();
  }
});
