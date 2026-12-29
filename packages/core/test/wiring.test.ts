import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { test, type TestContext } from 'node:test';
import { CompanionLabRuntime } from '../src/plugin.ts';
import { defaultCompanionLabConfig } from '../src/config.ts';
import { completedUsage, followsTopic, utcTime } from '../src/turn-accounting.ts';
import { extractDshImSourceFromMessages } from '../src/identity-resolver.ts';
import { reviewRoute } from '../src/review-route.ts';
import { fingerprint } from '../src/research-observer.ts';

const at = (day:number,hour:number,min:number) => new Date(2026,11,day,hour,min).toISOString();
function fixture(t:TestContext) {
  const cfg=defaultCompanionLabConfig(':memory:');
  const rt=new CompanionLabRuntime({...cfg,sidecar:{...cfg.sidecar,enabled:false},apiServer:{...cfg.apiServer,enabled:false}});
  t.after(()=>rt.closeAsync());
  const db=rt.storage.connection;
  const bind=(room='g',who='alice') => {
    rt.ensureImScopeBound(room,{channel:'qq_official',conversationType:'group',chatId:room,
      senderId:who,botId:'bot'},at(20,12,0));
    return rt.resolver.resolve(room);
  };
  return {rt,bind,db};
}

test('source is the latest user envelope only, and may not disagree with IM event identity',()=>{
  const tag=(senderId:string)=>'<dsh_im_source>'+JSON.stringify({senderId,chatId:'g',
    conversationType:'group',channel:'qq',messageId:'1'})+'</dsh_im_source>';
  const message={role:'user',source:{kind:'companion-im',senderId:'a',chatId:'g',messageId:'1'},
    content:[{type:'text',text:tag('a')+'body'+tag('b')}]};
  assert.equal(extractDshImSourceFromMessages([message])?.senderId,'a');
  assert.equal(extractDshImSourceFromMessages([message,{role:'user',content:[{type:'text',text:'new'}]}]),null);
  for (const change of [{senderId:'b'},{messageId:'2'},{chatId:'other'},{conversationType:'direct'}])
    assert.equal(extractDshImSourceFromMessages([{...message,source:{...message.source,...change}}]),null);
});

test('usage joins final steps, ignores retries and preserves unknown counts and time offsets',()=>{
  const event=(step:number,usage?:object,type='assistant/message',turn=7)=>({type,data:{turn,step,usage}});
  const events=[event(1,{outputTokens:777},'assistant/attempt'),
    event(1,{inputTokens:40,cacheReadTokens:60,outputTokens:7,reasoningTokens:1}),
    event(2,{prompt_tokens:8,completion_tokens:5},'assistant/attempt'),event(2),
    event(3,{outputTokens:777},'assistant/attempt'),event(1,{outputTokens:100},undefined,6)];
  assert.deepEqual(completedUsage(events,7),{promptTokens:108,outputTokens:12,cacheReadTokens:undefined,
    cacheCoverage:{steps:2,measured:1,knownReadTokens:60},
    reasoningTokens:undefined,usageSource:'provider_report'});
  assert.equal(completedUsage([...events,event(3,undefined,'assistant/message',8)],8).usageSource,'estimated');
  assert.equal(utcTime('2026-12-19T01:00:00+08:00'),'2026-12-18T17:00:00.000Z');
  assert.equal(followsTopic('项目进度怎么样啦','项目进度'),true);
  assert.equal(followsTopic('最近天气怎么样','项目进度'),false);
});

test('same text for two senders can settle in reverse order, once and only on complete external delivery',async t=>{
  const {rt,bind,db}=fixture(t);
  const scope=bind();
  const rawText='好呀，接着聊吧。';
  const plan=async (turnNo:number,who:string) => {
    const nowIso=at(20,12,turnNo);
    bind('g',who);
    await rt.prepareTurnCue({sessionId:'g',turnNo,userText:'我准备接着听听'+turnNo,
      directMentioned:true,traceId:'trace-'+turnNo,speakerExternalUserId:who,speakerChannelHint:'qq',nowIso});
    rt.finalizeDeliveredTurn('g',rawText,nowIso,{turnNo,outputTokens:7});
    return rt.planOutboundDelivery({sessionId:'g',rawText,turnNo,nowIso}).richPlan.planId;
  };
  const settle=(planId:string,override:object={})=>rt.settleImDeliveryReceipt({
    sessionId:'g',planId,settledAtIso:at(20,12,6),deliveryMode:'external',deliveredCount:1,
    totalCount:1,interrupted:false,outcomeCode:'DELIVERED_OK',providerMessageIds:[planId],...override});
  const who=()=>db.prepare('SELECT person_id FROM cross_window_observations ORDER BY rowid').all().map(r=>r.person_id);
  const a=await plan(1,'alice'), b=await plan(2,'bob');
  const partial=await plan(3,'carol'), dry=await plan(4,'dan');
  const energy=()=>rt.storage.domain.getRoleLifeState(scope.roleId)!.energy;
  const before=energy();
  settle(a,{sessionId:'bad'});
  settle(partial,{totalCount:2});
  settle(dry,{deliveryMode:'dry_run'});
  assert.equal(energy(),before);
  assert.deepEqual(who(),[]);
  settle(b); settle(b);
  assert.deepEqual(who(),['person:qq:bob']);
  settle(a); settle(partial); settle(dry);
  assert.deepEqual(who(),['person:qq:bob','person:qq:alice']);
  assert.equal(db.prepare("SELECT count(*) n FROM channel_observations WHERE outcome_code='DELIVERED_OK'").get()!.n,2);
  assert.equal(db.prepare("SELECT count(*) n FROM observation_state WHERE slot LIKE 'affect:%'").get()!.n,2);
  const other=await plan(5,'eve');
  rt.createBridgeService().noteSessionReset?.('g');
  settle(other);
  assert.equal(who().length,2);
});

test('semantic timer respects command bypass and the incomplete vs complete distinction',async t=>{
  const {rt}=fixture(t);
  const delay=(text:string)=>rt.createBridgeService().debounceDelay!({parts:[text],group:true,elapsedMs:0});
  assert.equal(await delay('/help'),0);
  assert.ok((await delay('还有就是，'))>(await delay('可以吗？')));
});

test('night and morning observation create deduplicated drafts but never send, wake or write a real journal',async t=>{
  const {rt,db,bind}=fixture(t);
  const scope=bind();
  const before=rt.storage.domain.getRoleLifeState(scope.roleId);
  const clock=(time:string)=>rt.research.clock(time,rt.multiRoleConfig,rt.proactive,rt.fastGate);
  await clock(at(20,23,30));
  await clock(at(20,23,36));
  await clock(at(21,8,15));
  await clock(at(21,8,21));
  assert.deepEqual(rt.storage.domain.getRoleLifeState(scope.roleId),before);
  const items=db.prepare('SELECT kind FROM research_candidates ORDER BY kind').all().map(r=>r.kind);
  assert.deepEqual(items,['contact','diary','dream'],JSON.stringify(rt.research.read(scope,'contact')));
  for(const name of ['role_journals','proactive_outbox','rsi_state_machine','executable_skills'])
    assert.equal(db.prepare('SELECT count(*) n FROM '+name).get()?.n,0,name);
});

test('review is scope-bound and cannot execute a candidate or disclose a stale snapshot',async t=>{
  const {rt,db,bind}=fixture(t);
  const one=bind(), two=bind('g2');
  rt.research.candidate(one,'skill',{text:'never run'},at(20,12,1));
  const id=db.prepare('SELECT id FROM research_candidates').get()!.id;
  const request=async (scope:typeof one,data?:object,header=true) => {
    const req=Object.assign(Readable.from([JSON.stringify(data??{})]),{
      method:data?'POST':'GET',url:'/review?scope='+fingerprint([scope.roleId,scope.audienceId]),
      headers:{'content-type':'application/json','x-psyche-settings':header?'1':'0'}});
    let status=0,body:any;
    const res={writeHead(code:number){status=code;},end(bytes:string){body=JSON.parse(bytes);}};
    await reviewRoute(req as any,res as any,rt.storage,rt.ledger);
    return {status,body};
  };
  assert.equal((await request(one)).body.items.length,1);
  assert.equal((await request(one)).body.contact.total,0);
  rt.research.candidate(one,'contact',{reason:'guardrail_suspended_research',score:100,draft:'观察草稿'},at(20,13,0));
  const contacts=(await request(one)).body;
  assert.equal(contacts.contact.candidates.total,1);
  assert.equal(contacts.contact.outbox.total,0);
  const candidate=contacts.items.find((i:{kind:string})=>i.kind==='contact');
  assert.equal(JSON.parse(candidate.body).score,null);
  assert.equal((await request(two)).body.contact.candidates.total,0);
  assert.equal((await request(one,{action:'review',id:candidate.id})).body.contact.candidates.reviewed,1);
  assert.equal((await request(one,{action:'delete',id:candidate.id})).body.contact.candidates.total,0);
  assert.equal((await request(two)).body.items.length,0);
  assert.equal((await request(two,{action:'review',id})).status,404);
  assert.equal((await request(one,{action:'review',id},false)).status,403);
  assert.equal((await request(one,{action:'publish',id})).status,400);
  assert.ok((await request(one,{action:'review',id})).body.items[0].reviewed_at);
  const role={...one,audienceId:'role_self'};
  assert.equal((await request(role,{action:'disclosed',id})).status,409);
  const cal=await request(role,{action:'calendar',title:'review',start:at(21,8,0),end:at(21,10,0)});
  assert.equal(cal.body.calendar.length,1);
  assert.equal((await request(role,{action:'cancel',id:cal.body.calendar[0].itemId})).body.calendar.length,0);
  assert.equal((await request(one,{action:'delete',id})).body.items.length,0);
  assert.equal(db.prepare('SELECT count(*) n FROM executable_skills').get()!.n,0);
});

test('background tasks reserve in-flight capacity and account reported and estimated usage separately',async t=>{
  const {rt,bind,db}=fixture(t);
  const {roleId,fieldType,audienceId}=bind();
  let resolve!: (v:any)=>void;
  const block=new Promise<any>(r=>{ resolve=r; });
  const params={roleId,fieldType,audienceId,task:'memory' as const,
    fallbackRoute:()=>({provider:'fake',model:'test'})};
  const now=()=>Date.parse(at(20,12,1));
  const guard=(fn:()=>Promise<any>)=>rt.multiRoleConfig.guardedTask({...params,baseLlm:{complete:fn}},rt.circuitBreaker,now)!;
  const llm=guard(()=>block);
  const req={prompt:'hi',maxTokens:90000};
  const first=llm.complete(req);
  await assert.rejects(llm.complete(req),/budget/);
  resolve({text:'hello',usage:{promptTokens:12,completionTokens:6,cacheReadTokens:2}});
  await first;
  await guard(async()=>({text:'你好'})).complete(req);
  const row=db.prepare('SELECT * FROM task_spend').get()!;
  assert.equal(row.reported,20);
  assert.ok(Number(row.estimated)>0);
  const fail=guard(async()=>{throw new Error('429');});
  for(let n=0;n<5;n++) await assert.rejects(fail.complete(req),/429/);
  await assert.rejects(fail.complete(req),/circuit/);
  const after=now()+600001;
  assert.ok(rt.circuitBreaker.canCall('fake',after));
  assert.equal(rt.circuitBreaker.canCall('fake',after),false);
  rt.circuitBreaker.recordSuccess('fake');
  assert.ok(rt.circuitBreaker.canCall('fake',after));
});

test('active L1 is speaker-scoped, rendered once, and retracts on removal',async t=>{
  const {rt,bind}=fixture(t);
  const scope=bind();
  const rule={roleId:scope.roleId,audienceId:scope.audienceId,personId:'person:qq:alice',
    fieldType:'public_group' as const,constraintId:'c1',targetLayer:'L1' as const,generation:1,
    parentConstraintId:null,constraintText:'测试约束少用问号',originDeficit:'liveliness_drop',
    l0ConsistencyScore:0.96,paretoVectorJson:'{}',baselineVectorJson:'{}',staleCycles:0,thetaHash:null,
    createdAt:at(20,12,0),activatedAt:at(20,12,0),prunedAt:null,pruneReason:null};
  const turn=async(n:number,who='alice')=>(await rt.prepareTurnCue({sessionId:'g',turnNo:n,
    speakerChannelHint:'qq',speakerExternalUserId:who,traceId:'t'+n,userText:'今天项目怎么样',
    directMentioned:true,nowIso:at(20,12,n)})).stateShiftMessage?.text ?? '';
  rt.storage.upsertEvolvedConstraint({...rule,status:'ACTIVE'});
  assert.doesNotMatch(await turn(1,'bob'),/测试约束/);
  assert.match(await turn(2),/测试约束少用问号/);
  assert.doesNotMatch(await turn(3),/测试约束/);
  rt.storage.upsertEvolvedConstraint({...rule,status:'PRUNED',prunedAt:at(20,12,4)});
  assert.match(await turn(5),/已撤销/);
  assert.doesNotMatch(await turn(6),/已撤销/);
});

test('affect updates reach the next turn only for the same room and verified sender',async t=>{
  const {rt,bind}=fixture(t);
  const ask=async(room:string,who:string,n:number)=>{
    bind(room,who);
    return rt.prepareTurnCue({sessionId:room,speakerChannelHint:'qq',speakerExternalUserId:who,turnNo:n,
      userText:'好耶我太开心了',directMentioned:true,traceId:'affect'+n,nowIso:at(20,12,n)});
  };
  const first=await ask('g','alice',1);
  const nowIso=at(20,12,1), rawText='听起来真不错。';
  rt.finalizeDeliveredTurn('g',rawText,nowIso,{turnNo:1});
  const plan=rt.planOutboundDelivery({sessionId:'g',rawText,turnNo:1,nowIso}).richPlan;
  assert.equal((await ask('g','alice',2)).roleState.joy,first.roleState.joy);
  rt.settleImDeliveryReceipt({sessionId:'g',planId:plan.planId,deliveryMode:'external',
    totalCount:1,deliveredCount:1,interrupted:false,outcomeCode:'DELIVERED_OK',settledAtIso:at(20,12,2)});
  assert.ok((await ask('g','alice',3)).roleState.joy>first.roleState.joy);
  assert.equal((await ask('g','bob',4)).roleState.joy,first.roleState.joy);
  assert.equal((await ask('other','alice',5)).roleState.joy,first.roleState.joy);
  assert.equal(rt.storage.domain.getRoleLifeState(first.identity.roleId)?.joy,first.roleState.joy);
});

test('a follow-up requires the right member, topic and successful delivery',async t=>{
  const {rt,db,bind}=fixture(t);
  const {roleId,audienceId}=bind();
  const out=rt.outbox.enqueue({roleId,audienceId,targetSessionId:'g',producerKind:'manual_im_proactive',
    metadata:{personId:'person:qq:alice'},text:'项目有新进展吗',followupTopic:'项目进展'});
  rt.storage.domain.settleProactiveOutbox({messageId:out.messageId,status:'sent',deliveredAt:at(20,12,0),followupHours:3});
  const status=()=>db.prepare('SELECT followup_status AS s FROM proactive_outbox WHERE message_id=?').get(out.messageId)!.s;
  const ask=(turnNo:number,who:string,userText:string)=>rt.prepareTurnCue({sessionId:'g',turnNo,
    traceId:'f'+turnNo,userText,speakerChannelHint:'qq',speakerExternalUserId:who,
    directMentioned:true,nowIso:at(20,12,turnNo)});
  await ask(1,'bob','项目进展不错');
  await ask(2,'alice','明天天气很好');
  assert.equal(status(),'awaiting_reply');
  for(const n of [3,4]){
    const prep=await ask(n,'alice','项目进展顺利');
    assert.equal(prep.followupReviews.length,1);
    const rawText='听起来很顺利！',nowIso=at(20,12,n);
    rt.finalizeDeliveredTurn('g',rawText,nowIso,{turnNo:n});
    assert.equal(status(),'followup_review');
    const plan=rt.planOutboundDelivery({sessionId:'g',rawText,turnNo:n,nowIso}).richPlan;
    rt.settleImDeliveryReceipt({sessionId:'g',planId:plan.planId,deliveryMode:'external',
      totalCount:n===3?2:1,deliveredCount:1,interrupted:false,outcomeCode:'DELIVERED_OK',settledAtIso:nowIso});
    assert.equal(status(),n===3?'followup_review':'resolved');
  }
});

test('verified person crossing fields emits only a switch flag and never inherits group state',async t=>{
  const {rt,bind}=fixture(t);
  bind();
  const prep=(sessionId:string,n:number,who:string)=>rt.prepareTurnCue({sessionId,turnNo:n,
    speakerChannelHint:'qq',speakerExternalUserId:who,directMentioned:true,traceId:'field'+n,
    userText:'早上好',nowIso:at(20,12,n)});
  await prep('g',1,'alice');
  for(const [who,n] of [['alice',2],['bob',3]] as const){
    rt.ensureImScopeBound(who,{channel:'qq',conversationType:'direct',senderId:who,chatId:who,botId:'bot'},at(20,12,n));
    await prep(who,n,who);
    rt.finalizeDeliveredTurn(who,'好呀',at(20,12,n),{turnNo:n});
    const row=rt.storage.connection.prepare('SELECT sidecar_trace_json FROM turn_telemetry WHERE trace_id=?').get('field'+n)!;
    const trajectory=JSON.parse(String(row.sidecar_trace_json)).trajectory;
    assert.equal(trajectory.fieldSwitched,who==='alice');
    assert.equal(trajectory.restored,false);
  }
});
