import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { DecisionGate, buildLayaSystemOnePayload } from '../src/decision-gate.ts';
import { actionFeedback } from '../src/group-evidence.ts';
import { reviewInterjection } from '../src/group-participation.ts';
import { actionHint, assessParticipation, socialEvidence } from '../src/social-decision.ts';
import type { GroupHistoryTurn } from '../../protocol/src/index.ts';

const base={roleId:'r',audienceId:'g',text:'大家觉得新版本好用吗？',groupHistory:[] as GroupHistoryTurn[]};
const line=(text:string,speaker=1,ageMs=3000):GroupHistoryTurn=>({speaker,text,ageMs,image:false});
const conf={backend:'http_classifier',httpProtocol:'laya',enabled:true,groupReplyThreshold:.6,
  endpointUrl:'http://127.0.0.1/laya',fallbackToDshOnError:false} as const;
const intent={choice:'engaging_topic',probabilities:{engaging_topic:.9,two_person_or_noise:.1}};
const contribution={probabilities:{inform:.01,perspective:.91,ask:.02,acknowledge:.02,support:.01,repair:.01,wait:.02}};
const risk={probabilities:{safe:.96,interrupt:.02,judge:.01,mismatch:.01}};
const answers={intent,contribution,risk};
const choose=(k:string) => ({probabilities:{safe:0,interrupt:0,judge:0,mismatch:0,[k]:1}});

test('one System-1 request, eight bounded summaries, no local history, action from the same wrapper',async()=>{
  const calls:any[]=[];
  const gate=new DecisionGate({fetchImpl:async(_,opts)=>{
    calls.push(JSON.parse(String(opts?.body)));
    return Response.json({data:{result:{answers}}});
  }});
  const r=await gate.evaluateGroupReplyWillingness({...base,config:conf,senderName:'real-name',
    recentTurns:Array.from({length:10},(_,i)=>'line'+i+'a'.repeat(155)),groupHistory:[line('only-local')]});
  assert.equal(calls.length,1);
  const req=calls[0];
  assert.deepEqual(Object.keys(req.questions),['intent','addressed','contribution','risk']);
  assert.doesNotMatch(req.state,/real-name|only-local|line[01]/);
  assert.match(req.state,/speaker1: 大家/);
  const lines=req.state.split('\n').filter((s:string)=>s.startsWith('line'));
  assert.equal(lines.length,8);
  assert.ok(lines.join('').length<=640);
  assert.equal(r.social?.strategy,'perspective');
  assert.equal(r.social?.source,'systemone');
  assert.equal(r.social?.metrics.value,.91);
  assert.equal(r.shouldReply,true);
  const other=buildLayaSystemOnePayload({task:'debounce_completeness',text:'等下',recentTurns:[],social:true});
  assert.deepEqual(Object.keys(other.questions as object),['completeness']);
});

test('model evidence can veto, never invent an invitation, reopen a boundary or authorize an unrelated repair',async()=>{
  let count=0, response:unknown=answers;
  const gate=new DecisionGate({fetchImpl:async()=>{count++;return Response.json({answers:response})}});
  const judge=(text=base.text)=>gate.evaluateGroupReplyWillingness({...base,text,config:conf});
  for (const [label,why] of [['judge','personal_judgement'],['interrupt','interrupting_peers'],['mismatch','tone_mismatch']]) {
    response={...answers,risk:choose(label)};
    const d=await judge('我刚拍了一张星空照');
    assert.equal(d.shouldReply,false);
    assert.equal(d.social?.hold,why);
  }
  response={...answers,contribution:{probabilities:{...contribution.probabilities,perspective:0,wait:.93}}};
  assert.equal((await judge()).social?.hold,'nothing_to_add');
  response=answers;
  const before=count;
  for(const text of ['哈哈哈','昨天的','别插话了','他是不是故意的','不用找人陪我聊聊','这件事我已经知道为什么了']){
    const result=await judge(text);
    assert.equal(result.shouldReply,false,text);
    assert.equal(result.unscored,true);
  }
  assert.equal(count,before);
  assert.ok((await gate.evaluateGroupReplyWillingness({...base,directMentioned:true,config:conf})).shouldReply);
  assert.equal(count,before);
  response={...answers,intent:{choice:'tell_bot_quiet'}};
  assert.ok(!(await judge()).shouldReply);
  assert.equal((await gate.evaluateGroupReplyWillingness({...base,config:{...conf,groupReplyThreshold:0}})).shouldReply,false);
  assert.equal((await judge('夜车？？')).shouldReply,false);
  response={intent,contribution:{probabilities:{repair:1}}};
  assert.equal((await judge()).social?.strategy,'inform');
  for(const malformed of [null,{}, {probabilities:{judge:1}}, {probabilities:{...risk.probabilities,safe:NaN}},
    {probabilities:{...risk.probabilities,judge:1}}, {probabilities:{...risk.probabilities,judge:'0.01'}}]) {
    assert.equal(socialEvidence({risk:malformed}),undefined);
  }
});

test('missing extra questions, HTTP failure, and ordinary local rules retain the same policy boundaries',async()=>{
  for(const payload of [{answers:{intent}}, {score:.84}, null]) {
    const gate=new DecisionGate({fetchImpl:async()=>payload?Response.json(payload):new Response('',{status:530})});
    const judge=(text:string)=>gate.evaluateGroupReplyWillingness({...base,text,config:conf});
    const open=await judge('今天好难受，有没有人愿意听我说说');
    assert.equal(open.social?.strategy,'support');
    assert.equal((await judge('有人愿意陪我聊聊吗？')).social?.strategy,'support');
    assert.equal(open.fallbackUsed,!payload);
    assert.equal(open.classifierFailure,payload?undefined:'http');
    assert.equal((await judge('我刚学会了弹钢琴')).participation,'share');
    for(const text of ['我不怎么用电脑','我已经知道为什么了','没多少时间了','他怎么会不知道','我心情好难受','我试试会不会掉']){
      assert.equal((await judge(text)).shouldReply,false,text);
    }
    for(const text of ['我不怎么用，怎么配置？','我没多少预算，大家有什么建议？','谁来帮我看看配置？']) {
      assert.equal((await judge(text)).shouldReply,true,text);
    }
    assert.equal((await gate.evaluateGroupReplyWillingness({...base,groupHistory:[line(base.text)],config:conf})).social?.hold,'duplicate_turn');
  }
});

test('distinguish peer suggestions and venting from requests by speaker, time and intent',async()=>{
  let requests=0;
  const gate=new DecisionGate({fetchImpl:async()=>{requests++;return Response.json({answers})}});
  const judge=(text:string,groupHistory:GroupHistoryTurn[],recentReplyToSpeaker=false)=>
    gate.evaluateGroupReplyWillingness({...base,text,groupHistory,recentReplyToSpeaker,config:conf});
  const peer=line('我没有合适的相机',2), exclamation=line('无语了！');
  const suggestion='那为什么不换一台？',complaint='这程序怎么跑得这么慢';
  assert.equal((await judge(suggestion,[peer])).reason,'peer_continuation');
  assert.equal((await judge(complaint,[exclamation])).reason,'venting');
  assert.equal((await judge('他这下怎么说？',[])).reason,'rhetorical_aside');
  assert.equal(requests,0);
  assert.ok((await judge(suggestion,[{...peer,ageMs:61_000}])).shouldReply);
  assert.ok((await judge(suggestion,[{...peer,speaker:1}])).shouldReply);
  assert.ok((await judge(suggestion,[peer],true)).shouldReply);
  assert.ok((await judge(complaint,[{...exclamation,speaker:2}])).shouldReply);
  assert.ok((await judge(complaint+'，怎么解决？',[exclamation])).shouldReply);
  assert.ok((await judge('英语这回怎么说？',[])).shouldReply);
  assert.equal(assessParticipation(base,{action:'share'},.7,.6)?.strategy,'acknowledge');
});

test('an explicit invitation with corroborating addressee can outweigh ambiguous noise, never a local or model veto', async()=>{
  const mixed={...answers,intent:{choice:'two_person_or_noise',probabilities:{two_person_or_noise:.84,open_question_or_help:.16}},
    addressed:{probabilities:{group_or_bot:.9,other_human:.1}}};
  let payload:unknown=mixed;
  const gate=new DecisionGate({fetchImpl:async()=>Response.json({answers:payload})});
  const judge=(text:string,threshold=.6)=>gate.evaluateGroupReplyWillingness({...base,text,
    config:{...conf,groupReplyThreshold:threshold}});
  const choice=await judge('各位，露营帐篷选轻一点的还是空间大一点的？');
  assert.equal(choice.participation,'choice');
  assert.equal(choice.social?.strategy,'perspective');
  assert.ok(choice.social?.corroborated);
  const help='启动出现错误，有谁可以帮忙看看？';
  assert.equal((await judge(help)).social?.strategy,'inform');
  assert.equal((await judge(help,.99)).shouldReply,false);
  assert.equal((await judge('大家觉得他是不是故意的？')).shouldReply,false);
  for(const denied of [
    {...mixed,risk:choose('interrupt')}, {...mixed,risk:choose('judge')},
    {...mixed,addressed:{probabilities:{group_or_bot:.1,other_human:.9}}},
    {...mixed,contribution:undefined},{...mixed,intent:{choice:'tell_bot_quiet'}},
  ]){
    payload=denied;
    assert.equal((await judge(help)).shouldReply,false);
  }
});

test('choice of action uses scoped, smoothed evidence only for compatible actions',()=>{
  const go=(n:number)=>assessParticipation({...base,feedbackForAction:k=>k==='ask'?{positive:0,negative:n}:undefined},
    {action:'share',grounded:true},.65,.6)!;
  assert.equal(go(2).strategy,'ask');
  assert.equal(go(3).strategy,'acknowledge');
  const evaluate=(baseScore:number)=>assessParticipation({...base,feedbackForAction:()=>({positive:1000,negative:0})},
    {action:'repair'},baseScore,.6)!;
  assert.ok(evaluate(.5).score<=.581);
  assert.equal(evaluate(.3).strategy,'observe');
  assert.equal(evaluate(.3).score,.3);
  assert.equal(evaluate(.7).strategy,'repair');
  const crowded=assessParticipation({...base,groupHistory:[line('甲',1),line('乙',2),line('丙',3)]},
    {action:'celebrate'},.66,.6)!;
  assert.equal(crowded.strategy,'observe');
  assert.equal(crowded.metrics.interruption,.55);
});

test('only a final unsolicited appraisal is dropped and the retained reply stays verbatim',()=>{
  const clean='这三本都能收集。“海军航空”也在其中。';
  const aside='看这进度才收了两件，急不来。';
  assert.equal(reviewInterjection(clean+aside),clean);
  assert.equal(reviewInterjection(aside),'');
  assert.equal(reviewInterjection('以你现在的水平，已经很不错了。'),'');
  assert.equal(reviewInterjection('你肯定是心虚了。'+clean),'');
  for(const text of ['同步进度才到两成，剩下的包要等网络恢复。','我刚学这个的时候也急不来。','你可以打开进度页面看看。',clean]){
    assert.equal(reviewInterjection(text),text);
  }
});

const stamp=Date.parse('2026-12-25T02:00:00Z');
const iso=(dt:number)=>new Date(stamp+dt).toISOString();
function runtime(){
  return new CompanionLabRuntime(resolveCompanionLabConfig({dbPath:':memory:',roleId:'role',sidecar:{enabled:false},
    apiServer:{enabled:false},experiment:{evolutionMode:'observe',decisionBackend:'rule_only'},
    decision:{enabled:true,backend:'rule_only'}}),{nowMs:()=>stamp});
}

test('an unacknowledged delivery has a counter but no negative weight, correction is not a reward',async t=>{
  const rt=runtime();
  t.after(()=>rt.closeAsync());
  const {scope}=await rt.evaluateInboundForIm({sessionId:'s',nowIso:iso(0),envelope:{
    botId:'bot',platform:'qq_official',chatId:'room',senderId:'u',conversationType:'group',directMentioned:true,text:'在吗'}});
  const gate=rt.fastGate;
  gate.recordGroupDeliveredReply({...scope,actKind:'interjection',nowMs:stamp});
  for(let i=1;i<=3;i++)gate.evaluateGroupGate({...scope,nowMs:stamp+i*100,text:'继续刚才的讨论',directMentioned:false,quotedReplyToRole:false});
  const row=gate.getGroupLedger(scope.roleId,scope.audienceId,stamp+1000);
  assert.equal(row.ignoredCount,1);
  assert.equal(row.weight,.7);
  gate.recordGroupDeliveredReply({...scope,actKind:'interjection',nowMs:stamp+1200,providerMessageIds:['answer']});
  gate.evaluateGroupGate({...scope,nowMs:stamp+1500,text:'你说错了',directMentioned:false,quotedReplyToRole:true,replyToMessageId:'answer'});
  assert.equal(gate.getGroupLedger(scope.roleId,scope.audienceId,stamp+1600).weight,.7);
  assert.equal(gate.getGroupLedger(scope.roleId,scope.audienceId,stamp+1600).awaitingJson,null);
});

test('bridge passes an action through the cue, trims at delivery and credits only the exact external receipt',async t=>{
  const rt=runtime(), bridge=rt.createBridgeService();
  t.after(()=>rt.closeAsync());
  const sessionId='session', text='我刚学会了弹钢琴';
  const ask=(id:string,body:string,dt:number,who='member',quote?:string)=>bridge.evaluateInbound({
    sessionId,groupHistory:[],nowIso:iso(dt),envelope:{platform:'qq_official',botId:'bot',chatId:'room',
      senderId:who,conversationType:'group',directMentioned:false,text:body,messageId:id,replyToMessageId:quote,receivedAtIso:iso(dt)}});
  const r=await ask('first',text,0);
  assert.equal(r.shouldEnter,true);
  const {roleId,audienceId}=r.scope;
  const stats=(session=sessionId,room=audienceId,dt=5000)=>actionFeedback(rt.storage,roleId,room,session,stamp+dt);
  const p=await rt.prepareTurnCue({sessionId,turnNo:1,traceId:'trace',nowIso:iso(0),userText:text,
    imEventId:'first',imTransport:true,imAddressed:false,directMentioned:true,speakerChannelHint:'qq',speakerExternalUserId:'member'});
  assert.ok(p.cue.renderedText.includes(actionHint.ask));
  const actual='我有点好奇，第一首弹的是什么？';
  const rawText=actual+'看这进度才练两天，急不来。';
  rt.finalizeDeliveredTurn(sessionId,rawText,iso(1),{turnNo:1});
  assert.equal(bridge.consumeSilence!(sessionId,1),false);
  const plan=rt.planOutboundDelivery({sessionId,turnNo:1,rawText,nowIso:iso(2)}).richPlan;
  assert.equal(plan.sanitizedText,actual);
  assert.ok(!JSON.stringify(plan.segments).includes('急不来'));
  bridge.settleDelivery({planId:plan.planId,sessionId,outcomeCode:'DELIVERED_OK',deliveryMode:'external',
    deliveredCount:1,totalCount:1,interrupted:false,providerQuoteIds:['only'],settledAtIso:iso(3)});
  await ask('other','谢谢你',100,'outsider','only');
  await ask('unlinked','谢谢你',150,'member','wrong');
  assert.deepEqual(stats(),{});
  await ask('one','别这样',200,'member','only');
  await ask('again','谢谢你',300,'member','only');
  assert.deepEqual(stats(),{ask:{positive:0,negative:1}});
  assert.deepEqual(stats('other'),{});
  assert.deepEqual(stats(sessionId,'other'),{});
  assert.deepEqual(stats(sessionId,audienceId,90),{});
  assert.deepEqual(stats(sessionId,audienceId,31*86400_000),{});
});
