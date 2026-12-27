import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { QQ_OFFICIAL_DEFAULT_CAPABILITIES } from '../../protocol/src/index.ts';
import { DecisionGate, extractScoreFromClassifierPayload } from '../src/decision-gate.ts';
import { explicitAlignment } from '../src/group-evidence.ts';
import { interjectionWindow } from '../src/fast-gate.ts';
import { ForecastShadow, pairedErrors, selectForecast } from '../src/forecast-shadow.ts';

const start = Date.parse('2026-12-20T09:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();
function fixture() {
  let now = start;
  const rt = new CompanionLabRuntime(resolveCompanionLabConfig({
    dbPath:':memory:',roleId:'probe',sidecar:{enabled:false},apiServer:{enabled:false},
    fastGate:{groupInterjectMaxDaily:4,groupInterjectMinIntervalSec:1},
    decision:{enabled:true,backend:'rule_only'},experiment:{evolutionMode:'observe',decisionBackend:'rule_only'},
  }),{nowMs:()=>now,fetchImpl:async()=>{throw Error('offline')}});
  const bridge = rt.createBridgeService();
  const bind = (sid:string,chatId='room') => rt.ensureImScopeBound(sid,{
    channel:'qq',conversationType:'group',chatId,senderId:'member',botId:'bot',
  },iso(now));
  bind('s'); bind('same'); bind('other','second');
  const incoming = (id:string, text:string, patch:Record<string,unknown>={},sessionId='s') => bridge.evaluateInbound({
    sessionId, nowIso:iso(now),envelope:{platform:'qq_official',botId:'bot',chatId:'room',conversationType:'group',
      senderId:'member',directMentioned:false,messageId:id,receivedAtIso:iso(now),text,...patch},
  });
  const deliver = async (turnNo:number, ok=true) => {
    const text='请帮我看看配置', id='e'+turnNo;
    assert((await incoming(id,text,{directMentioned:true})).shouldEnter);
    await rt.prepareTurnCue({sessionId:'s',turnNo,nowIso:iso(now),userText:text,traceId:'trace'+turnNo,
      speakerExternalUserId:'member',speakerChannelHint:'qq',directMentioned:true,imEventId:id});
    rt.finalizeDeliveredTurn('s','测试回答',iso(now),{turnNo,outputTokens:3});
    const plan=bridge.planOutbound({sessionId:'s',rawText:'测试回答',turnNo,nowIso:iso(now),capabilities:QQ_OFFICIAL_DEFAULT_CAPABILITIES});
    bridge.settleDelivery({planId:plan.planId,sessionId:'s',outcomeCode: ok?'DELIVERED_OK':'DELIVERED_INTERRUPTED',
      settledAtIso:iso(now),deliveredCount:ok?1:0,totalCount:1,interrupted:!ok,deliveryMode:'external',
      providerMessageIds:['passive'+turnNo],providerQuoteIds:turnNo===5?[]:['out'+(turnNo===6?7:turnNo)]});
  };
  return {rt,bridge,incoming,deliver,at:(ms:number)=>{now=ms;}};
}

test('Laya wrappers preserve weight, zero scores and inner wait hints',async()=>{
  const raw={answers:{intent:{choice:'open_question_or_help', probabilities:{open_question_or_help:.62}}}};
  for (const weight of [.2,.35,.7,1]) {
    const score=(s:unknown)=>extractScoreFromClassifierPayload(s,'laya',{interjectionWeight:weight});
    for(const payload of [{data:raw},{result:raw},{output:raw},{data:{output:{result:raw}}}])
      assert.deepEqual(score(payload),score(raw));
    assert.equal(score({data:{score:.7,recommendedExtraWaitMs:5},recommendedExtraWaitMs:9})?.extraWaitMs,5);
    assert.equal(score({result:{score:0}})?.score,0);
    assert.equal(score({output:0})?.score,0);
    assert.equal(score({data:{...raw,recommended_extra_wait_ms:12},recommendedExtraWaitMs:50})?.extraWaitMs,12);
  }
  const request=async (fetchImpl:typeof fetch,endpointUrl='http://127.0.0.1/score')=>new DecisionGate({fetchImpl}).evaluateGroupReplyWillingness({
    roleId:'r',audienceId:'g',fieldType:'public_group',text:'有谁能帮我看看配置？',interjectionWeight:.35,
    config:{backend:'http_classifier',enabled:true,endpointUrl,httpProtocol:'laya',timeoutMs:110},
  });
  const v=await request(async()=>Response.json({data:raw}));
  assert.equal(v.shouldReply,false);assert.equal(v.score,.5325);
  assert.equal((await request(async()=>Response.json(0))).fallbackUsed,false);
  assert.equal((await request(async()=>new Response('not-json'))).classifierFailure,'invalid_json');
  assert.equal((await request(async()=>Response.json({}))).classifierFailure,'missing_score');
  assert.equal((await request(async()=>new Response('',{status:503}))).classifierFailure,'http');
  assert.equal((await request(async()=>{throw Error('offline')})).classifierFailure,'network');
  assert.equal((await request(async()=>{throw Error('offline')},'')).classifierFailure,'configuration');
  let aborted=false;
  const stalled=await request(async(_url,opts)=>{
    const response=new Response();
    response.text=()=>new Promise((_resolve,reject)=>opts?.signal?.addEventListener('abort',()=>{
      aborted=true;
      reject(new Error('cancelled'));
    }));
    return response;
  });
  assert.equal(stalled.classifierFailure,'timeout');
  assert.equal(aborted,true);
});

test('reserve is group scoped, revision checked, never borrows from tomorrow or blocks a direct request',async()=>{
  const {rt,bridge,incoming,at}=fixture();
  try {
    const inspect=(session:string)=>bridge.manageGroupTrial!(session,{action:'inspect',layer:'audience'}) as any;
    const set=(revision:number,mode:string,count=1)=>bridge.manageGroupTrial!('s',
      {action:'schedule',layer:'audience',revision,reserve:{mode,count}}) as any;
    assert.equal(inspect('s').effective.reserve,undefined);
    assert.throws(()=>set(0,'enforce',4));
    const first=set(0,'observe');
    assert.throws(()=>set(0,'off'));
    const scope=rt.resolver.resolve('s');
    for(let j=0;j<3;j++)rt.fastGate.recordGroupDeliveredReply({...scope,actKind:'interjection',nowMs:start+j*600000});
    at(start+2000000);
    assert.equal(inspect('other').effective.reserve,undefined);
    assert.equal(inspect('same').window.available,1);
    assert.equal(inspect('same').window.wouldHold,true);
    const result=set(first.reserveRevision,'enforce');
    assert.equal(result.window.available,0);
    const probe=()=>incoming('test','有人知道插件怎么配置吗？');
    assert.equal((await probe()).skipReason,'fast_gate:group_evening_reserved');
    assert.equal(inspect('s').sampled,1);
    assert.equal((await incoming('direct','测试',{directMentioned:true})).shouldEnter,true);
    assert.equal(inspect('s').used,3);
    at(Date.parse('2026-12-20T12:00Z'));
    assert.equal(inspect('s').window.available,1);
    assert.notEqual((await probe()).skipReason,'fast_gate:group_evening_reserved');
    rt.fastGate.recordGroupDeliveredReply({...scope,actKind:'interjection',nowMs:Date.parse('2026-12-20T12:00Z')});
    at(Date.parse('2026-12-20T12:01Z'));
    assert.equal((await probe()).skipReason,'fast_gate:group_daily_interject_budget_exhausted');
    assert.equal(inspect('s').evening.sampled,1);
    at(Date.parse('2026-12-20T16:15Z'));
    assert.equal((await probe()).skipReason,'fast_gate:group_daily_interject_budget_exhausted');
    assert.equal(inspect('s').evening.sampled,1);
    at(start+86400000);
    assert.equal(inspect('s').used,0);
    assert.equal(inspect('s').window.available,3);
    assert.equal(set(result.reserveRevision,'off').window.available,4);
    assert.equal(interjectionWindow(start,1,0,{count:4,mode:'enforce'}).available,1);
  } finally {await rt.closeAsync();}
});

test('only an attributable, fresh human quote earns one evidence label on a successful reply',async()=>{
  for(const s of ['解决了吗？','真的没有帮助','没错吗？','他说你说错了','谢谢你个头','不是没错','“说得对”','谢谢你，但是不对'])
    assert.equal(explicitAlignment(s),undefined);
  const {rt,bridge,deliver,incoming,at}=fixture();
  const evidence=()=>rt.storage.connection.prepare("SELECT json_extract(notes_json,'$.alignmentEvidence.label') AS v " +
    "FROM channel_observations WHERE json_extract(notes_json,'$.alignmentEvidence.label') IS NOT NULL ORDER BY julianday(occurred_at)").all().map(r=>r.v);
  try {
    await deliver(1); at(start+5000);
    rt.storage.connection.prepare("UPDATE channel_observations SET occurred_at=? WHERE outcome_code='DELIVERED_OK'")
      .run('2026-12-20T17:00:00+08:00');
    const reply={replyToMessageId:'out1'};
    await incoming('m0','解决了吗？',reply);
    await incoming('m1','谢谢你',{...reply,senderId:'other'});
    await incoming('m2','谢谢你',{...reply,isThirdPartyBot:true});
    await incoming('m3','谢谢你',reply,'same');
    await incoming('m4','谢谢你',{directMentioned:true});
    await incoming('passive','谢谢你',{replyToMessageId:'passive1'});
    assert.deepEqual(evidence(),[]);
    await incoming('m5','问题解决了',reply);
    await incoming('m6','不是这个意思',reply);
    assert.deepEqual(evidence(),['confirmed']);
    at(start+10_000);await deliver(2);
    at(start+11_000);await incoming('m5','问题解决了',{replyToMessageId:'out2'});
    await incoming('m7','你理解错了',{replyToMessageId:'out2'});
    assert.deepEqual(evidence(),['confirmed','corrected']);
    at(start+20_000);await deliver(3,false);
    await incoming('m8','谢谢你',{replyToMessageId:'out3'});
    at(start+30_000);await deliver(4);
    at(start+631_000);await incoming('m9','谢谢你',{replyToMessageId:'out4'});
    assert.deepEqual(evidence(),['confirmed','corrected']);
    await deliver(5);
    await incoming('m10','没错',{replyToMessageId:'passive5'});
    const view = bridge.manageGroupTrial!('s',{layer:'audience',action:'inspect'}) as any;
    assert.deepEqual(view.quotes,{delivered:4,confirmed:1,corrected:1});
    await deliver(6);await deliver(7);
    await incoming('m11','没错',{replyToMessageId:'out7'});
    assert.deepEqual(evidence(),['confirmed','corrected']);
  } finally {await rt.closeAsync();}
});

test('an unverified mention cannot label the SCP axis, a fresh quote labels it once',async()=>{
  const {rt,deliver,incoming,at}=fixture();
  try {
    await deliver(1);
    const observe=async (turnNo:number,quote?:string) => {
      at(start+turnNo*10000);
      const text='没错',id='test'+turnNo;
      const verdict=await incoming(id,text,{directMentioned:true,replyToMessageId:quote});
      assert.equal(verdict.shouldEnter,true);
      const nowIso=iso(start+turnNo*10000);
      await rt.prepareTurnCue({sessionId:'s',turnNo,traceId:id,nowIso,userText:text,directMentioned:true,
        imEventId:id,speakerExternalUserId:'member',speakerChannelHint:'qq'});
      rt.finalizeDeliveredTurn('s','测试',nowIso,{turnNo,outputTokens:1});
      return rt.storage.connection.prepare(
        "SELECT json_extract(sidecar_trace_json,'$.signals.alignmentObserved') AS labeled FROM turn_telemetry WHERE trace_id=?"
      ).get(id)?.labeled;
    };
    assert.equal(await observe(2),0);
    assert.equal(await observe(3,'out1'),1);
    assert.equal(await observe(4,'out1'),0);
  } finally {await rt.closeAsync();}
});

test('forecast comparison uses four completed cycles and never replaces the production loss',async()=>{
  const scores={priorNEff:8,predictionSource:'adjusted',adjustedError:.5,groupError:.6,smoothError:.4,individualError:.2};
  assert.equal(pairedErrors({...scores,priorNEff:25}),undefined);
  assert.equal(pairedErrors({...scores,smoothError:null}),undefined);
  const totals=pairedErrors(scores)!;
  const days=Array.from({length:4},()=>({n:1,totals}));
  assert.equal(selectForecast(days).choice,'individual');
  assert.equal(selectForecast(days.slice(1)).choice,'adjusted');
  assert.equal(selectForecast([{n:1,totals:{...totals,individual:1.1}},...days.slice(1)]).choice,'adjusted');
  const {rt,deliver}=fixture();
  try {
    await deliver(1);
    const db=rt.storage.connection, {roleId,audienceId}=rt.resolver.resolve('s');
    for(let d=0;d<5;d++){
      const ts=d===1?'2026-12-20T07:50:00+08:00':iso(start-d*86400000);
      const loss={...scores,individualError:d===0?10:.2};
      db.prepare("UPDATE turn_telemetry SET created_at=?,sidecar_trace_json=? WHERE trace_id=?")
        .run(ts,JSON.stringify({scp:loss}),'trace'+(d+1));
      if(d<4)await deliver(d+2);
    }
    const shadow=new ForecastShadow();
    const probe=shadow.compare(rt.storage,roleId,audienceId,start,scores);
    assert.equal(probe?.n,4);assert.equal(probe?.choice,'individual');
    assert.equal(probe?.error,.2);assert.equal(probe?.baseline,.5);
    assert.equal(shadow.compare(rt.storage,roleId,'other',start,scores)?.choice,'adjusted');
    assert.equal(scores.predictionSource,'adjusted');
  } finally {await rt.closeAsync();}
});
