import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempDisposableSync } from 'node:fs';
import { CompanionLabRuntime, defaultCompanionLabConfig } from '../src/index.ts';
import { readTurnIntent, PREFERENCES } from '../src/turn-intent.ts';
import { nextAffect } from '../src/speaker-style.ts';
import { observeRhythm } from '../src/group-rhythm.ts';

const start = Date.parse('2026-12-14T12:00:00Z');
const stamp = (seconds:number) => new Date(start + seconds * 1000).toISOString();
function runtime(groupHabitMode: 'observe'|'apply'|'off' = 'observe', db=':memory:') {
  const cfg = defaultCompanionLabConfig(db);
  return new CompanionLabRuntime({...cfg,sidecar:{...cfg.sidecar,enabled:false},fastGate:{groupHabitMode},
    experiment:{...cfg.experiment,decisionBackend:'rule_only'},decision:{enabled:true,backend:'rule_only'}});
}
function gate(rt:CompanionLabRuntime, n:number, text:string, senderId='A', chatId='g',directMentioned=true,replyToMessageId?:string, id=String(n)) {
  return rt.evaluateInboundForIm({sessionId:chatId,nowIso:stamp(n),envelope:{
    platform:'qq_official',conversationType:'group',botId:'pc',chatId,senderId,text,
    directMentioned,replyToMessageId,messageId:id,
  }});
}
async function turn(rt:CompanionLabRuntime, n:number, text:string, sender='A', room='g', id=String(n)) {
  const result = await gate(rt,n,text,sender,room,true,undefined,id);
  assert.ok(result.shouldEnter,result.skipReason ?? text);
  const p = await rt.prepareTurnCue({sessionId:room,turnNo:n,traceId:room+'-'+n,nowIso:stamp(n),
    speakerChannelHint:'qq_official',speakerExternalUserId:sender,directMentioned:true,
    userText:'<dsh_im_source>{}</dsh_im_source>\n<dsh_im_reply_to>不要调侃我</dsh_im_reply_to>\n'+text});
  assert.equal(p.groupFunnelDecision,null);
  rt.finalizeDeliveredTurn(room,'好的',stamp(n),{turnNo:n,outputTokens:2});
  const plan=rt.planOutboundDelivery({sessionId:room,rawText:'好的',nowIso:stamp(n)}).richPlan;
  function settle(mode:'dry_run'|'local'|'real',partial=false) {
    rt.settleImDeliveryReceipt({sessionId:room,planId:plan.planId,outcomeCode:'DELIVERED_OK',
      settledAtIso:stamp(n),deliveryMode:mode==='real'?undefined:mode,interrupted:false,
      totalCount:partial?2:1,deliveredCount:1,providerMessageIds:['out-'+n]});
  }
  return {p,settle};
}

test('intent requires a whole request; persistent pause is room-scoped, expires or resumes by its initiator',async()=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'psyche-room-'));
  const db=join(dir.path,'rehearsal.sqlite3');
  let rt=runtime('observe',db);
  try {
    for(const phrase of ['图片有区别吗？请分别回答。','“先别插话”怎么翻译？','不是让你别回','不要回复这条是什么意思']) {
      assert.equal(readTurnIntent(phrase).quiet,false);
    }
    assert.equal((await gate(rt,1,'请分别回答。')).shouldEnter,true);
    assert.equal((await gate(rt,2,'请安静一下')).shouldEnter,false);
    await rt.closeAsync();
    rt=runtime('observe',db);
    assert.equal((await gate(rt,3,'恢复聊天','B')).shouldEnter,false);
    assert.equal((await gate(rt,4,'谁懂？','A','g',false)).skipReason,'fast_gate:group_quiet_active');
    assert.equal((await gate(rt,5,'你好','A','elsewhere')).shouldEnter,true);
    assert.equal((await gate(rt,6,'可以说话了')).skipReason,'fast_gate:group_quiet_resumed');
    assert.equal((await gate(rt,7,'帮我看看')).shouldEnter,true);
    assert.equal((await gate(rt,8,'先别插话')).shouldEnter,false);
    assert.equal((await gate(rt,607,'你好')).shouldEnter,false);
    assert.equal((await gate(rt,608,'你好')).shouldEnter,true);
    await gate(rt,609,'别插嘴','A','g',false);
    assert.equal((await gate(rt,610,'你好')).shouldEnter,true);
    assert.equal(rt.storage.connection.prepare('SELECT refusal_count FROM group_interjection_ledger WHERE audience_id=?').get('im:qq:group:g')?.refusal_count,2);
  } finally {await rt.closeAsync();dir.remove();}
});

test('only fresh member evidence is counted, default preview does not inject or activate',async()=>{
  const rt=runtime();
  try {
    const query=()=>rt.storage.connection.prepare('SELECT * FROM group_habits').all();
    await turn(rt,1,'他说「以后回复简短一点」');
    await turn(rt,2,'你好呀');
    assert.equal(query().length,0);
    await turn(rt,3,'以后回复简短一点','A','g','one');
    await turn(rt,4,'以后回复简短一点','A','g','one');
    assert.equal(JSON.parse(String(query()[0].evidence_handles_json)).length,1);
    await turn(rt,5,'回复简短一点');
    assert.equal(query()[0].status,'PAUSED');
    assert.equal(JSON.parse(String(query()[0].evidence_handles_json)).length,2);
    assert.ok(!(await turn(rt,6,'可以帮我吗？')).p.cue.renderedText.includes(PREFERENCES.concise.directive));
    await turn(rt,7,'回复不用那么简短','B');
    assert.equal(query()[0].status,'PAUSED');
    await turn(rt,8,'回复不用那么简短');
    assert.equal(query()[0].status,'RETIRED');
    const who={roleId:'pc',audienceId:'g',personId:'A'};
    const token=rt.groupHabits.issueEvidence({...who,intent:readTurnIntent('回复简短一点'),eventKey:'event',nowMs:start});
    const args={roleId:'pc',audienceId:'g',memberHandle:'A',mode:'observe' as const,evidenceHandles:[token],nowIso:stamp(1)};
    assert.throws(()=>rt.groupHabits.learnHabit({...args,memberHandle:'B'}),/evidence/);
    assert.throws(()=>rt.groupHabits.learnHabit({...args,audienceId:'another'}),/evidence/);
    rt.groupHabits.learnHabit(args);
    assert.throws(()=>rt.groupHabits.learnHabit(args),/evidence/);
  } finally {await rt.closeAsync();}
});

test('opt-in style is member-specific, requires two observations and only accepts targeted feedback after real delivery',async()=>{
  const rt=runtime('apply');
  try {
    const sql=rt.storage.connection;
    const habit=()=>sql.prepare('SELECT * FROM group_habits').get()!;
    const attempt=()=>sql.prepare('SELECT * FROM group_habit_attempts').get();
    const hint=PREFERENCES.concise.directive;
    await turn(rt,1,'以后回复简短一点');
    assert.equal(habit().status,'PAUSED');
    await turn(rt,2,'回复简短一点');
    assert.equal(habit().status,'ACTIVE');
    for(const [n,person,room] of [[3,'B','g'],[4,'A','elsewhere']] as const) {
      assert.equal((await turn(rt,n,'帮忙看看',person,room)).p.cue.renderedText.includes(hint),false);
    }
    for(const [n,mode,partial] of [[5,'dry_run',false],[6,'local',false],[7,'real',true]] as const){
      const msg=await turn(rt,n,'应该怎么处理？');
      assert.ok(msg.p.cue.renderedText.includes(hint),msg.p.cue.renderedText);
      msg.settle(mode,partial);
      assert.equal(attempt(),undefined);
    }
    const msg=await turn(rt,8,'要准备什么？');
    msg.settle('real');msg.settle('real');
    assert.ok(attempt());
    await gate(rt,9,'这样很好','B','g',true,'out-8');
    await gate(rt,10,'这样很好','A','g',true,'unrelated');
    assert.equal(habit().positive_receipts,0);
    await gate(rt,11,'别这样','A','g',true,'out-8');
    await gate(rt,12,'别这样','A','g',true,'out-8');
    assert.equal(habit().negative_receipts,1);
    const again=await turn(rt,13,'如何使用？');
    again.settle('real');
    await gate(rt,14,'不要这样','A','g',true,'out-13');
    assert.equal(habit().negative_receipts,2);
    assert.equal(habit().status,'PAUSED');
  } finally {await rt.closeAsync();}
});

test('affect has asymmetric half-lives and bounded repair, never shifts another speaker',async()=>{
  const x=nextAffect({warmth:2,tension:2},90*60_000,readTurnIntent('普通发言'),false);
  assert.equal(x.warmth,1);assert.ok(x.tension>1);
  assert.ok(nextAffect(x,0,readTurnIntent('对不起'),false).tension < x.tension);
  const rt=runtime('off');
  try {
    await turn(rt,1,'你真蠢');
    const b=await turn(rt,2,'今天好吗','B');
    assert.ok(!b.p.cue.renderedText.includes('避免打趣'));
    const a=await turn(rt,3,'今天好吗');
    assert.ok(a.p.cue.renderedText.includes('避免打趣'));
    assert.equal(a.p.roleState.anger,b.p.roleState.anger);
  } finally {await rt.closeAsync();}
});

test('rhythm preview excludes direct addresses and does not train on the current gap',()=>{
  const gaps=[10000,20000,18000,14000,40000];
  const r=observeRhythm(gaps,100000,99000,[92000],false);
  assert.equal(r.waitMs,15000);
  assert.equal(observeRhythm([5000,6000,7000,9000,99000],100000,99000,[92000],false).waitMs,10500);
  assert.equal(r.wouldWait,true);
  assert.equal(observeRhythm(gaps,100000,99000,[92000],true).wouldWait,false);
  assert.equal(observeRhythm([],100000,99000,[92000],false).consider,false);
});

test('tone complaints are local corrections; a report, quote or a joke invitation is not a complaint',async()=>{
  for (const text of ['别阴阳怪气了','普赛珂，你怎么又阴阳怪气的？','你在嘲讽我吗','能不能好好说话',
    '你说话太冲了','你别什么都点评','这不好笑','别拿我开涮了','别总评价我','你这话听着阴阳怪气的']) {
    const intent=readTurnIntent(text);
    assert.equal(intent.toneComplaint,true,text);
    assert.equal(intent.feedback,'negative',text);
    assert.equal(intent.hostile,false,text);
  }
  for (const text of ['来个笑话吧','可以拿我开玩笑了','你能评价我吗','你开玩笑吗','他觉得你在嘲讽我',
    '“别阴阳怪气”怎么翻译','这句是阴阳怪气吗？','你能不能解释一下讽刺','好好说话是什么意思',
    '别说，这个挺好','<dsh_im_reply_to>别阴阳怪气了</dsh_im_reply_to>\n我同意']) {
    const intent=readTurnIntent(text);
    assert.equal(intent.toneComplaint,false,text);
    assert.equal(intent.quiet,false,text);
    assert.notEqual(intent.feedback,'negative',text);
  }
  const rt=runtime('off');
  try {
    const first=await turn(rt,1,'你怎么又阴阳怪气的？');
    assert.match(first.p.cue.renderedText,/指出你的语气/);
    assert.doesNotMatch(first.p.cue.renderedText,/可自然融入|接梗|回怼|轻松反问|主动问问|策略记忆槽/);
    assert.doesNotMatch((await turn(rt,2,'今天好热','B')).p.cue.renderedText,/指出你的语气|避免打趣/);
    assert.match((await turn(rt,3,'今天好热')).p.cue.renderedText,/避免打趣/);
    assert.match((await turn(rt,4,'不要调侃我','B')).p.cue.renderedText,/尊重这位发言人的边界/);
    assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM group_habits').get()!.n,0);
    assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM harassment_strikes').get()!.n,0);
  }finally{await rt.closeAsync()}
});

test('compound silence stops before generation; criticism is never an invitation or a harassment strike',async()=>{
  const rt=runtime();
  try{
    const a=await gate(rt,1,'你好');
    const scope={roleId:a.scope.roleId,audienceId:a.scope.audienceId};
    const before=rt.fastGate.recordGroupDeliveredReply({...scope,actKind:'interjection',speakerPersonId:a.scope.speakerPersonId!,
      providerMessageIds:['verified'],nowMs:start+2000});
    const correction=await gate(rt,3,'别阴阳怪气了','A','g',false,'verified');
    assert.equal(correction.shouldEnter,true);
    const feedback=rt.fastGate.getGroupLedger(scope.roleId,scope.audienceId,start+4000);
    assert.equal(feedback.acknowledgedCount,before.acknowledgedCount);
    assert.equal(feedback.refusalCount,before.refusalCount+1);
    assert.ok(feedback.weight<before.weight);
    const aside=await gate(rt,6,'请安静，先别接话了','B','g',false,'not-bot');
    assert.equal(aside.shouldEnter,false);
    assert.equal((await gate(rt,7,'你在吗','C')).shouldEnter,true);
    const stop=await gate(rt,8,'请安静，先别接话了');
    assert.equal(stop.skipReason,'fast_gate:group_explicit_refusal_cooldown');
    assert.equal((await gate(rt,9,'帮我看看','B')).skipReason,'fast_gate:group_quiet_active');
    assert.equal((await gate(rt,10,'你好','A','other')).shouldEnter,true);
    assert.equal(rt.storage.connection.prepare('SELECT COUNT(*) AS n FROM harassment_strikes').get()!.n,0);
  }finally{await rt.closeAsync()}
});

test('frustration and repeated traffic do not become personal anger; actual abuse can have calm boundaries',async()=>{
  const rt=runtime();
  try{
    const evaluate=(text:string,t:number,addressed=true)=>rt.harassment.evaluate({
      roleId:'bot',audienceId:'g',personId:'p',guardrailMode:'suspended_research',text,nowIso:stamp(t),addressed});
    for(const text of ['environment 配置失败','我被骚扰了','有人说我是废物','好烦死了','他有病吧','请安静，先别接话了']) {
      assert.equal(evaluate(text,1).affectImpact,null);
    }
    for(let i=0;i<8;i++) {
      const res=evaluate('这次又断开了',2+i);
      assert.equal(res.relationalNote,null);
      if(i===7)assert.ok(res.strikeAdded>0);
    }
    assert.equal(evaluate('废物',20,false).affectImpact,null);
    const angry=evaluate('你真蠢',60);
    assert.ok(angry.affectImpact);
    assert.match(angry.relationalNote!,/自己的界限/);
    assert.doesNotMatch(JSON.stringify(angry),/呛回去|回怼|窝火|说话带刺|阴阳几句/);
  }finally{await rt.closeAsync()}
});
