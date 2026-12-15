import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { directReturnClock, InteractionObservations } from '../src/interaction-observations.ts';

const start = Date.parse('2026-12-01T12:00:00Z');
const time = (ms: number) => new Date(start + ms).toISOString();
function runtime() {
  return new CompanionLabRuntime(resolveCompanionLabConfig({
    dbPath: ':memory:', roleId: 'test-role', sidecar: { enabled: false },
    apiServer: { enabled: false }, experiment: { evolutionMode: 'observe' },
    decision: { enabled: true, backend: 'rule_only', groupReplyThreshold: 0.6 },
  }), { nowMs: () => start });
}

test('group prior sums past normal equations only from the same role and room', async () => {
  const rt = runtime();
  try {
    const obs = new InteractionObservations(rt.storage);
    const scope = {roleId:'test-role', audienceId:'im:qq:group:g', fieldType:'public_group' as const, speakerPersonId:'c'};
    rt.storage.connection.prepare('INSERT INTO roles(role_id,display_name,created_at,updated_at) VALUES(?,?,?,?)')
      .run('other','other',time(0),time(0));
    const store = (senderId: string, ms: number, chatId='g', roleId='test-role') => {
      rt.ensureImScopeBound(chatId,{channel:'qq',conversationType:'group',chatId,senderId},time(ms));
      const t = obs.begin({...scope,speakerPersonId:'person:qq:'+senderId,audienceId:'im:qq:group:'+chatId,roleId},
        chatId, start+ms, 'event'+ms);
      const A = Array.from({length:8}, () => Array(8).fill(0));
      A[0][0]=13;
      const B = Array.from({length:8},()=>Array(4).fill(0));
      t.tracker.varState={A,B,W:B,n_eff:13,last_e:[.1,.2,.3,0]};
      assert.equal(t.commit(),true);
    };
    store('one',0);
    store('other-room',1,'other');
    store('other-role',1,'g','other');
    store('two',2);
    assert.equal(obs.groupPrior(scope,start+2),null);
    const prior=obs.groupPrior(scope,start+3)!;
    assert.equal(prior.contributors,2);
    assert.equal(prior.A[0][0],26);
    assert.deepEqual(Object.keys(prior).sort(),['A','B','contributors']);
    assert.equal(obs.groupPrior({...scope,fieldType:'private_dm'},start+3),null);
    assert.equal(obs.groupPrior({...scope,speakerPersonId:null},start+3),null);
    assert.equal(obs.groupPrior({...scope,nameCollision:true},start+3),null);
  } finally { await rt.closeAsync(); }
});

test('research affect cannot override a room limit, while direct replies and quiet commands still work', async () => {
  const rt = runtime();
  try {
    const send = (text: string, ms: number, directMentioned = false) => rt.evaluateInboundForIm({
      sessionId:'room', nowIso: time(ms),
      envelope:{ platform:'qq_official', botId:'bot', chatId:'g', conversationType:'group', senderId:'one',
        senderName:'A', messageId:'test'+ms, directMentioned, text },
    });
    const { scope } = await send('你好',0,true);
    assert.equal(rt.guardrailMode,'suspended_research');
    for (let i=1;i<=28;i++) {
      rt.fastGate.recordGroupDeliveredReply({...scope, actKind:'interjection', nowMs:start+i*60000});
      if (i === 1) {
        const soon = await send('垃圾ai，明天几点集合？',61000);
        assert.equal(soon.skipReason, 'fast_gate:group_interject_min_interval');
      }
    }
    const blocked = await send('垃圾ai，明天在哪里集合？',30*60000);
    assert.equal(blocked.shouldEnter,false);
    assert.equal(blocked.skipReason,'fast_gate:group_daily_interject_budget_exhausted');
    assert.equal((await send('在吗',31*60000,true)).shouldEnter,true);
    assert.equal((await send('请安静一下',32*60000,true)).skipReason,'fast_gate:group_explicit_refusal_cooldown');
    assert.equal((await send('垃圾ai，明天集合吗？',33*60000)).skipReason,'fast_gate:group_quiet_active');
    assert.equal(rt.fastGate.getGroupLedger(scope.roleId,scope.audienceId,start+33*60000).usedToday,28);
  } finally { await rt.closeAsync(); }
});

test('direct returns ignore ambient group messages and estimate before seeing the new gap', async () => {
  const rt = runtime();
  try {
    let obs = new InteractionObservations(rt.storage);
    rt.ensureImScopeBound('room',{channel:'qq',conversationType:'group',chatId:'g',senderId:'one'},time(0));
    const scope = {roleId:'test-role',audienceId:'im:qq:group:g',fieldType:'public_group' as const,speakerPersonId:'person:qq:one'};
    const event = (ms:number,direct=true) => {
      const t = obs.begin(scope,'room',start+ms,'event'+ms);
      const clock = direct ? directReturnClock(t.tracker,start+ms,t.context.continuityWiped) : null;
      assert.equal(t.commit(),true);
      return clock;
    };
    const hour=3600000;
    assert.equal(event(0)?.elapsed,null);
    event(3*hour,false);
    const second=event(4*hour)!;
    assert.equal(second.elapsed,14400);
    assert.equal(second.samples,0);
    assert.equal(second.expected,3600);
    for(let i=2;i<=5;i++) assert.equal(event(i*4*hour)?.learned,false);
    obs=new InteractionObservations(rt.storage);
    const next=event(20*hour+60000)!;
    assert.equal(next.samples,5);
    assert.equal(next.expected,7200);
    assert.equal(next.learned,true);
    obs.resetSession('room');
    assert.equal(event(21*hour)?.elapsed,null);
    assert.equal(event(22*hour)?.samples,0);
  } finally { await rt.closeAsync(); }
});

test('only a linked external receipt earns an interjection, only its recipient can acknowledge it', async () => {
  const rt=runtime();
  try {
    const bridge=rt.createBridgeService();
    const send=(senderId:string,text:string,directMentioned:boolean,ms:number,replyToMessageId?:string)=>
      bridge.evaluateInbound({sessionId:'s',nowIso:time(ms),envelope:{
        platform:'qq_official',botId:'bot',chatId:'room',conversationType:'group',senderId,text,
        directMentioned,replyToMessageId,
      }});
    const text='有没有人知道这个报错怎么办？';
    const gate=await send('alice',text,false,0);
    assert.equal(gate.shouldEnter,true,gate.skipReason ?? '');
    const {roleId,audienceId,speakerPersonId}=gate.scope;
    const ledger=()=>rt.fastGate.getGroupLedger(roleId,audienceId,start+10000);
    // The host supplies a synthetic mention after admission. It must not change the act kind.
    await rt.prepareTurnCue({sessionId:'s',traceId:'gen',turnNo:1,nowIso:time(0),userText:text,
      directMentioned:true,speakerChannelHint:'qq_official',speakerExternalUserId:'alice'});
    rt.finalizeDeliveredTurn('s','我看看',time(50),{turnNo:1,outputTokens:3});
    await send('bob','在吗',true,60);
    const plan=rt.planOutboundDelivery({sessionId:'s',rawText:'我看看',nowIso:time(75)}).richPlan;
    const receipt={sessionId:'s',planId:plan.planId,deliveryMode:'external' as const,outcomeCode:'DELIVERED_OK' as const,
      deliveredCount:1,totalCount:1,interrupted:false,providerMessageIds:['quoted'],settledAtIso:time(100)};
    bridge.settleDelivery({...receipt,sessionId:'wrong'});
    assert.equal(ledger().usedToday,0);
    bridge.settleDelivery(receipt);
    bridge.settleDelivery(receipt);
    assert.equal(ledger().usedToday,1);
    const read=()=>rt.storage.connection.prepare("SELECT person_id,notes_json FROM channel_observations WHERE outcome_code='DELIVERED_OK'").get()!;
    assert.equal(read().person_id,speakerPersonId);
    for(let i=0;i<4;i++) await send('bob','在吗',true,200+i);
    await send('alice','另一条消息',true,300,'unrelated');
    assert.equal(ledger().acknowledgedCount,0);
    assert.equal(ledger().ignoredCount,0);
    const quote=await send('alice','接着说吧',false,400,'quoted');
    assert.equal(quote.shouldEnter,true);
    assert.equal(ledger().acknowledgedCount,1);
    const note=JSON.parse(String(read().notes_json));
    assert.equal(note.actKind,'interjection');
    assert.equal(note.feedback,'quoted');
    assert.equal(note.generationTraceId,'gen');
    await send('alice','好的',true,450);
    assert.equal(ledger().acknowledgedCount,1);
    const unlinked=rt.planOutboundDelivery({sessionId:'s',rawText:'另外一条',nowIso:time(500)}).richPlan;
    bridge.settleDelivery({...receipt,planId:unlinked.planId});
    assert.equal(ledger().usedToday,1);
    rt.fastGate.recordGroupDeliveredReply({roleId,audienceId,speakerPersonId,actKind:'interjection',nowMs:start+1000});
    await send('bob','旁人发言',false,700000);
    assert.equal(ledger().ignoredCount,0);
    assert.equal(ledger().awaitingJson,null);
  } finally {await rt.closeAsync();}
});
