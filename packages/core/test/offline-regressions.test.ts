import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mountCompanionLab } from '../src/plugin.ts';
import { turnUserEvents } from '../src/turn-accounting.ts';
import { DecisionGate, scoreGroupWillingnessRuleOnly } from '../src/decision-gate.ts';

function fixture(t: TestContext) {
  const hooks = new Map<string,Function>();
  const noop = () => {};
  const rt = mountCompanionLab({on(n:string,f:Function){ hooks.set(n,f);return noop; },
    tools:{register:()=>noop},systemPrompt:{section:()=>noop,getSectionOrder:()=>5},effect:noop} as any,
    {dbPath:':memory:',sidecar:{enabled:false},apiServer:{enabled:false},decision:{enabled:true,backend:'rule_only'},
      experiment:{decisionBackend:'rule_only',evolutionMode:'observe'}} as any);
  t.after(()=>rt.closeAsync());
  const bridge=rt.createBridgeService();
  const agent={id:'s',session:{id:'s',events:[] as any[]}};
  const now=Date.now();
  let seq=0;
  function message(actor:string,text:string,direct=true){
    const src={platform:'qq_official' as const,botId:'b',chatId:'g',conversationType:'group' as const,
      senderId:actor,messageId:'m'+(++seq),directMentioned:direct, senderName:actor};
    const msg={role:'user',source:{kind:'companion-im',...src},
      content:[{type:'text',text:'<dsh_im_source>'+JSON.stringify(src)+'</dsh_im_source>\n'+text}]};
    return {msg,env:{...src,text,receivedAtIso:new Date(now).toISOString()}};
  }
  const step=async (turn:number,step:number,messages:object[])=>hooks.get('agent/pre-step')!(
    {agent,turn,step,messages},async()=>({kind:'enter',messages}));
  async function complete(turn:number){
    const rawText='请接着告诉我测试进展。';
    agent.session.events.push({type:'assistant/message',data:{turn,step:1,usage:{inputTokens:100,outputTokens:10},
      message:{role:'assistant',content:[{type:'text',text:rawText}]}}});
    await hooks.get('agent/turn-stopping')!({agent,turn});
    const plan=bridge.planOutbound({sessionId:'s',turnNo:turn,rawText});
    bridge.settleDelivery({sessionId:'s',planId:plan.planId,outcomeCode:'DELIVERED_OK',deliveredCount:1,
      totalCount:1,interrupted:false,providerMessageIds:['p'+turn],deliveryMode:'external',settledAtIso:new Date(now+1000).toISOString()});
  }
  return {rt,bridge,agent,step,complete,now,message,db:rt.storage.connection};
}

test('turn events with no turn field are bounded by their start and end',()=>{
  const boundary=(turn:number)=>({type:'turn/start',data:{turn}});
  const msg=(name:string)=>({type:'user/message',data:{name}});
  assert.deepEqual(turnUserEvents([boundary(1),msg('a'),boundary(2),msg('b'),{type:'turn/end'},msg('c')],2),
    [{name:'b',role:'user'}]);
  assert.deepEqual(turnUserEvents([msg('a')],2),[]);
});

test('speaker changes are sticky for the turn and suppress all personal effects, not room receipts',async t=>{
  const {rt,bridge,agent,step,complete,message,db}=fixture(t);
  const a=message('alice','可以给我的实验设计提个建议吗'), b=message('bob','我来补充另外一种情况');
  await bridge.evaluateInbound({sessionId:'s',envelope:a.env});
  await step(1,1,[a.msg]);
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,'person:qq:alice');
  await step(1,2,[message('alice','再加一条条件').msg]);
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,'person:qq:alice');
  await step(1,3,[b.msg]);
  await step(1,4,[a.msg]);
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,null);
  await complete(1);
  const row=db.prepare("SELECT person_id AS p,json_extract(notes_json,'$.groupOnly') AS g FROM channel_observations WHERE outcome_code='DELIVERED_OK'").get();
  assert.equal(row?.p,null);
  assert.equal(row?.g,1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM cross_window_observations").get()?.n,0);
  assert.equal(db.prepare("SELECT json_extract(sidecar_trace_json,'$.trajectory.groupOnly') AS g FROM turn_telemetry WHERE turn_no=1 AND output_tokens>0").get()?.g,1);
  await step(2,1,[a.msg]);
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,'person:qq:alice');
  agent.session.events.push({type:'turn/start',data:{turn:2}},{type:'user/message',data:b.msg});
  await complete(2);
  assert.equal(db.prepare("SELECT count(*) AS n FROM channel_observations WHERE outcome_code='DELIVERED_OK' AND person_id IS NULL").get()?.n,2);
  await step(3,1,[message('alice','').msg]);
  assert.equal(rt.getLastUserTurnMeta('s')?.directMentioned,true);
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,null);
});

test('rule fallback needs substantive evidence, and gates a follow-up by the last confirmed addressee',async t=>{
  const {rt,bridge,step,complete,message,now}=fixture(t);
  const assess=(text:string,recentTurns:string[]=[])=>scoreGroupWillingnessRuleOnly({text,recentTurns,interjectionWeight:.7}).score;
  for (const text of ['？','这几行代码我放好了','配置','我只是随便路过一下','[图片]']) assert.ok(assess(text)<.6);
  assert.ok(scoreGroupWillingnessRuleOnly({text:'？',recentReplyToSpeaker:true}).score>=.6);
  assert.ok(scoreGroupWillingnessRuleOnly({text:'别回了',recentReplyToSpeaker:true}).score<.6);
  assert.ok(assess('这个版本的插件怎么安装')>=.6);
  assert.ok(assess('这个版本可以吗',['成员: 这个版本支持语音'])>=.6);
  assert.ok(assess('这个版本可以吗',['成员: 天气很好'])<.6);
  const a=message('alice','我遇到一点问题，可以帮我吗');
  await bridge.evaluateInbound({sessionId:'s',envelope:a.env});
  await step(1,1,[a.msg]);
  await complete(1);
  const follow=(name:string,seconds:number)=>bridge.evaluateInbound({sessionId:'s',envelope:message(name,'我试了还是不行',false).env,
    nowIso:new Date(now+seconds*1000).toISOString()});
  assert.equal((await follow('alice',16)).shouldEnter,true);
  assert.equal((await follow('bob',25)).shouldEnter,false);
  assert.equal((await follow('alice',36)).shouldEnter,false);
  await step(2,1,[message('alice','再问个问题').msg]);
  await complete(2);
  assert.equal((await follow('alice',200)).shouldEnter,false);
  assert.ok(rt);
});

test('a legacy transport notice and its bare body count as just one speaker',async t=>{
  const {rt,step,message}=fixture(t);
  const legacy=(id:string)=>[
    {...message(id,'').msg,source:{kind:'plugin:dsh-im'}},
    {role:'user',source:{kind:'user'},content:[{type:'text',text:'请接着说'}]},
  ];
  await step(1,1,legacy('alice'));
  await step(1,2,legacy('alice'));
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,'person:qq:alice');
  await step(1,3,legacy('bob'));
  assert.equal(rt.resolveAgenticScope('s').speakerPersonId,null);
});

test('confirmed addressee is advisory context in HTTP scoring; it never forces a reply',async ()=>{
  const seen:string[]=[];
  const gate=new DecisionGate({fetchImpl:async (_url,init)=>{
    seen.push(String(init?.body));
    return Response.json({score:0.1,reason:'off-topic'});
  }});
  for (const confirmed of [false,true]) {
    const d=await gate.evaluateGroupReplyWillingness({text:'那这个呢',roleId:'r',audienceId:'g',
      recentTurns:['previous'],recentReplyToSpeaker:confirmed,
      config:{enabled:true,backend:'http_classifier',httpProtocol:'laya',endpointUrl:'http://127.0.0.1:1/score'}});
    assert.equal(d.backend,'http_classifier');
    assert.equal(d.shouldReply,false);
  }
  assert.doesNotMatch(seen[0],/投递记录/);
  assert.match(seen[1],/投递记录/);
});

test('distillation requires speaker feedback and drops legacy residual snippets',async t=>{
  const {rt}=fixture(t);
  const run=async(text:string,error:number,prev?:any)=>{
    const d=await rt.cognitive.runCognitiveDistillation({roleId:'r',audienceId:'g',visibility:'group_public',personId:'p',previewOnly:true,
      turns:[{role:'user',text}],scpPredictionError:error,previewModel:prev});
    return d.intents?.userModelIntent?.model;
  };
  for (const text of ['我试试机械键盘','这次并不敷衍','“答非所问”是什么意思','早啊']) {
    assert.deepEqual(await run(text,2),await run(text,0));
    assert.deepEqual((await run(text,2))?.frictionTriggers,[]);
  }
  const model=await run('你的回复太敷衍了',0);
  assert.deepEqual(model?.frictionTriggers,['trigger:敷衍']);
  const cleaned=await run('你好',1,{roleId:'r',audienceId:'g',personId:'p',predictionErrorEma:.9,
    model:{...model,frictionTriggers:['trigger:敷衍','high_pred_error_context:old']}});
  assert.deepEqual(cleaned?.frictionTriggers,['trigger:敷衍']);
});
