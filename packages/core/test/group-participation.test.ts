import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { DecisionGate, scoreGroupWillingnessRuleOnly } from '../src/decision-gate.ts';
import { personalAside, participationHint } from '../src/group-participation.ts';
import type { GroupHistoryTurn } from '../../protocol/src/index.ts';

const history = (speaker:number, text:string, ageMs=5000, other:Partial<GroupHistoryTurn>={}):GroupHistoryTurn =>
  ({speaker, text, ageMs, image:false, ...other});
const base={roleId:'r',audienceId:'a',interjectionWeight:0.75};
function judge(score=0.92) {
  const prompts:string[]=[];
  const gate = new DecisionGate({resolveDecisionLlm:()=>({async complete(p:any){
    prompts.push(p.prompt);
    return {text:JSON.stringify({score,reason:'test'})};
  }})});
  const ask=(text:string,groupHistory:GroupHistoryTurn[]=[], extra:Partial<Parameters<DecisionGate['evaluateGroupReplyWillingness']>[0]>={})=>
    gate.evaluateGroupReplyWillingness({...base,text,groupHistory,config:{enabled:true,backend:'dsh_llm',groupReplyThreshold:0.6},...extra});
  return {ask,prompts};
}

test('a concrete share, cheer, offer to chat or group choice can open a turn without a mention',async()=>{
  const {ask,prompts}=judge();
  for(const [text,action] of [['好耶！','celebrate'],['我刚画了一张水彩','share'],
    ['明天准备去爬山','share'],['有没有人陪我聊聊','company'],['大家，有点纠结选什么键盘','choice']]){
    const past=[history(2,'only in local history')];
    const result=await ask(text,past);
    assert.equal(result.participation,action,text);
    assert.ok(result.shouldReply);
    assert.ok(scoreGroupWillingnessRuleOnly({...base,text,groupHistory:past}).score>=0.6);
  }
  assert.ok(prompts.length>0 && !prompts.join('').includes('only in local history'));
  assert.equal((await judge(0.12).ask('好耶！')).shouldReply,false);
  assert.equal((await ask('好耶！',[],{groupHistory:undefined})).shouldReply,false);
  assert.equal((await ask('太好了！',[],{config:{backend:'rule_only',groupReplyThreshold:0.9}})).shouldReply,false);
  assert.equal((await ask('好耶！',[],{senderIsThirdPartyBot:true})).shouldReply,false);
  assert.equal((await ask('好耶！',[],{replyToPeer:true})).shouldReply,false);
});

test('an actual image needs a nearby same-author human caption, never a remote instruction',async()=>{
  const {ask}=judge(),own=history(1,'这是我刚拍的');
  const image=(past:GroupHistoryTurn[])=>ask('[图片]',past,{hasImage:true});
  assert.equal((await image([own])).participation,'shared_image');
  assert.equal((await ask('[图片]',[own])).shouldReply,false);
  for(const context of [[],[{...own,speaker:2}],[{...own,ageMs:21_000}],[{...own,ageMs:-1}],
    [{...own,service:true}],[{...own,toPeer:true}],[own,history(2,'换个话题',20)],[history(1,'刚才说的那句')]]){
    assert.equal((await image(context)).shouldReply,false);
  }
  assert.equal((await ask('[卡片消息] 小程序 我刚画了幅画')).shouldReply,false);
  const prompt=history(0,'方便把截图发来吗？',35_000);
  const reply={hasImage:true,recentReplyToSpeaker:true};
  assert.equal((await ask('[图片]',[prompt],reply)).participation,'requested_image');
  assert.equal((await image([prompt])).shouldReply,false);
  assert.equal((await ask('[图片]',[history(0,'刚才提过图片。')],reply)).shouldReply,false);
  assert.equal((await ask('帮我看看这张图？',[],{hasImage:true})).shouldReply,true);
});

test('the same short question needs a verified recipient and a recent matching claim to trigger repair',async()=>{
  const {ask}=judge(),reply=history(0,'那就坐夜车回去吧。',44_000);
  const yes={recentReplyToSpeaker:true};
  assert.equal((await ask('夜车？？',[reply],yes)).participation,'repair');
  for(const context of [[],[{...reply,ageMs:121_000}],[{...reply,speaker:2}],[{...reply,text:'我刚才说的是河边。'}]]){
    assert.equal((await ask('夜车？？',context,yes)).shouldReply,false);
  }
  assert.equal((await ask('夜车？？',[reply])).shouldReply,false);
  assert.equal((await ask('夜车？？',[reply],{...yes,replyToPeer:true})).shouldReply,false);
  assert.equal((await ask('怎么回事？？',[reply])).shouldReply,true);
});

test('shared topic takes two distinct voices; crowding, recent tension and repeated offers leave room',async()=>{
  const {ask}=judge();
  const idea='突然想到，天台的晚霞会更红';
  const a=history(2,'快看晚霞',80_000),b=history(3,'晚霞在西边',12_000);
  assert.equal((await ask(idea,[a,b])).participation,'topic');
  for(const older of [{...a,speaker:3},{...a,service:true},{...a,toPeer:true},{...a,ageMs:155_000}]){
    assert.equal((await ask(idea,[older,b])).shouldReply,false);
  }
  const plan='明天准备去看日出';
  for(const turns of [[history(0,'我也喜欢',10_000)],[history(1,'',2000,{toPeer:true})],
    [history(1,'今晚打算看星星',17_000,{entered:true})],
    [history(3,'别再阴阳怪气了')],[history(3,'今天好难受')],
    [history(2,'早点回来'),history(3,'去哪儿'),history(4,'晚上见')]]){
    assert.equal((await ask(plan,turns)).shouldReply,false);
  }
  for(const text of ['行','嗯','哈哈哈','昨天的','他是不是故意的','别帮腔了','你们俩想去吗','他们在说阴阳怪气']){
    assert.equal((await ask(text,[a,b])).shouldReply,false,text);
  }
  assert.equal((await ask('好耶！',[history(0,'好呀',100_000)])).shouldReply,true);
  assert.equal((await ask('请问怎么配置插件？',[history(1,'',1000,{entered:true})])).shouldReply,true);
});

test('judgment filter is narrow and keeps technical suggestions and first-person reactions',()=>{
  for(const text of ['这个习惯肯定是被大家带偏的。','你们两个干脆搭个伴吧。','你是不是心虚了？','他这人就是嘴硬。']){
    assert.ok(personalAside(text),text);
  }
  for(const text of ['我也有点好奇。','你是不是安装了两个版本的插件？','你们可以试试把字体调大一些。','我理解错了，抱歉。']){
    assert.equal(personalAside(text),false,text);
  }
});

test('a prior draft does not invite a second speaker; logistics and complaints do not trigger a reply',async()=>{
  const {ask}=judge();
  const sent=history(2,'我刚拍到的',21_000,{entered:true});
  const caption=history(1,'我的新纪录',1_000);
  const image=(past:GroupHistoryTurn[])=>ask('[图片]',past,{hasImage:true});
  assert.equal((await image([sent,caption])).reason,'same_turn');
  assert.equal((await image([history(1,'都怪你们',5000),caption])).shouldReply,false);
  assert.equal((await image([caption])).shouldReply,true);
  for(const text of ['有没有组队的','谁来一起开黑吗？','有人拼车吗','我想把这个机器人禁言了','今天有直播是吧','我今天差点就赢了','我刚发现他又在说我']){
    assert.equal((await ask(text)).shouldReply,false,text);
  }
  assert.equal((await ask('组队功能怎么设置？')).shouldReply,true);
  const q={...base,text:'这个怎么做',interjectionWeight:0.2,groupHistory:[sent],hasImage:true};
  assert.ok(scoreGroupWillingnessRuleOnly(q).score>=0.6);
  assert.ok(scoreGroupWillingnessRuleOnly({...q,hasImage:false}).score<0.6);
  assert.equal((await ask(q.text,[sent],{hasImage:true,replyToPeer:true})).shouldReply,false);
  assert.equal((await ask('好耶！',[history(0,'抱歉',5_000)])).shouldReply,false);
  assert.equal((await ask('你是不是安装了两个版本？',[],{directMentioned:true})).shouldReply,true);
});

test('the actual IM admission reaches the prompt, a personal jab stays silent only on that spontaneous turn',async t=>{
  const at='2026-12-27T03:00:00.000Z';
  const rt=new CompanionLabRuntime(resolveCompanionLabConfig({dbPath:':memory:',roleId:'role',
    sidecar:{enabled:false},apiServer:{enabled:false},experiment:{evolutionMode:'observe',decisionBackend:'rule_only'},
    decision:{enabled:true,backend:'rule_only',groupReplyThreshold:0.6}}),{nowMs:()=>Date.parse(at)});
  t.after(()=>rt.closeAsync());
  const bridge=rt.createBridgeService();
  const sessionId='test-session',rawText='这肯定是被你们带出来的。';
  for(const turnNo of [1,2,3]){
    const direct=turnNo===2, text=direct?'请引用那句话':'好耶！';
    const envelope={platform:'qq_official' as const,botId:'bot',chatId:'room',senderId:'speaker',
      messageId:'msg'+turnNo,conversationType:'group' as const,directMentioned:direct,receivedAtIso:at,text};
    const r=await bridge.evaluateInbound({sessionId,envelope,groupHistory:[],nowIso:at});
    assert.ok(r.shouldEnter,r.skipReason??'');
    assert.equal(r.ambientFocus,direct?undefined:'current');
    const p=await rt.prepareTurnCue({sessionId,turnNo,traceId:'trace'+turnNo,nowIso:at,
      userText:text,imEventId:envelope.messageId,speakerChannelHint:'qq',speakerExternalUserId:'speaker',
      directMentioned:true,imTransport:true,imAddressed:direct});
    assert.equal(p.cue.renderedText.includes(participationHint.celebrate),!direct);
    const body=turnNo===3?'耶，我也开心起来了！':rawText;
    rt.finalizeDeliveredTurn(sessionId,body,at,{turnNo});
    assert.equal(bridge.consumeSilence!(sessionId,turnNo+1),false);
    assert.equal(bridge.consumeSilence!(sessionId,turnNo),turnNo===1);
    const plan=rt.planOutboundDelivery({sessionId,turnNo,rawText:body,nowIso:at}).richPlan;
    assert.equal(plan.sanitizedText,turnNo===1?'':body);
    if(turnNo===1)assert.equal(plan.segments.length,0);
  }
});
