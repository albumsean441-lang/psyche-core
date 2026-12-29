import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {CompanionLabRuntime,resolveCompanionLabConfig} from '../src/index.ts';
import {QQ_OFFICIAL_DEFAULT_CAPABILITIES} from '../../protocol/src/index.ts';
import {contactAuditView} from '../src/contact-audit.ts';
import {auditAdmission, groupAdmissionView} from '../src/group-audit.ts';

function fixture(t:TestContext) {
  let now=Date.parse('2026-12-20T09:00:00Z');
  const iso=()=>new Date(now).toISOString();
  const runtime=new CompanionLabRuntime(resolveCompanionLabConfig({dbPath:':memory:',roleId:'role',
    sidecar:{enabled:false},apiServer:{enabled:false},experiment:{evolutionMode:'observe',decisionBackend:'rule_only'},
    decision:{enabled:true,backend:'rule_only'},fastGate:{groupInterjectMinIntervalSec:1}}),
    {nowMs:()=>now,fetchImpl:async()=>{throw Error('offline')}});
  t.after(()=>runtime.closeAsync());
  const bridge=runtime.createBridgeService();
  for (const sid of ['s','other','elsewhere']) runtime.ensureImScopeBound(sid,{channel:'qq',conversationType:'group',
    chatId:sid==='elsewhere'?'outside':'room',botId:'bot',senderId:'member'},iso());
  const scope=runtime.resolver.resolve('s');
  const inspect=(sid='s',layer='session')=>bridge.manageGroupTrial!(sid,{action:'inspect',layer}) as any;
  const advance=(ms=130_000)=>{now+=ms;};
  return {runtime,bridge,scope,inspect,advance,iso};
}

test('admission audit follows exact turns, suppressions, simulations and receipts without copying text',async t=>{
  const {runtime:rt,bridge,inspect,advance,iso}=fixture(t);
  let turn=0;
  const text='我刚学会了弹钢琴';
  const start=async (direct=false)=>{
    advance(); turn++;
    const id='event'+turn;
    const gate=await bridge.evaluateInbound({sessionId:'s',groupHistory:[],nowIso:iso(),envelope:{
      platform:'qq_official',botId:'bot',chatId:'room',senderId:'member',conversationType:'group',
      directMentioned:direct,text,messageId:id,receivedAtIso:iso()}});
    assert.equal(gate.shouldEnter,true,gate.skipReason??'');
    await rt.prepareTurnCue({sessionId:'s',turnNo:turn,traceId:'trace'+turn,nowIso:iso(),userText:text,
      imEventId:id,imTransport:true,imAddressed:direct,directMentioned:true,speakerChannelHint:'qq',speakerExternalUserId:'member'});
  };
  const draft=(body='好耶，替你开心！')=>rt.finalizeDeliveredTurn('s',body,iso(),{turnNo:turn});
  const settle=(mode:'external'|'dry_run'|'local',status:'ok'|'partial'|'fail'='ok')=>{
    const body='好耶，替你开心！看这进度才收了两件，急不来。';
    draft(body);
    const plan=bridge.planOutbound({sessionId:'s',rawText:body,nowIso:iso(),turnNo:turn,capabilities:QQ_OFFICIAL_DEFAULT_CAPABILITIES});
    const report={sessionId:'s',deliveryMode:mode,planId:plan.planId,settledAtIso:iso(),deliveredCount:status==='fail'?0:1,
      totalCount:status==='partial'?2:1,interrupted:false,providerQuoteIds:['quote'+turn],
      outcomeCode:status==='fail'?'SM_UPSTREAM_OUTAGE' as const:'DELIVERED_OK' as const};
    bridge.settleDelivery({...report,sessionId:'other'});
    bridge.settleDelivery(report);
    bridge.settleDelivery({...report,outcomeCode:'DELIVERED_OK',deliveredCount:1,totalCount:1,deliveryMode:'external'});
    return plan;
  };
  await start(true);settle('external');
  assert.equal(inspect().admissions.total,0);
  await start();
  assert.equal(inspect().admissions.counts.admitted,1);
  assert.equal(inspect().scoredAccepted,1);
  const plan=settle('external');
  assert.equal(plan.sanitizedText,'好耶，替你开心！');
  const one=inspect().admissions.items[0];
  assert.equal(one.status,'delivered');
  assert.equal(one.planId,plan.planId);
  assert.equal(one.purpose,'share');
  assert.equal(one.threshold,.6);
  assert.equal(one.action,'ask');
  assert.ok(one.trimmed);
  assert.equal(inspect('other').admissions.total,0);
  assert.equal(inspect('other','audience').admissions.items[0].planId,undefined);
  assert.equal(inspect('elsewhere','audience').admissions.total,0);
  advance(1000);
  await bridge.evaluateInbound({sessionId:'s',nowIso:iso(),envelope:{platform:'qq_official',botId:'bot',
    chatId:'room',conversationType:'group',senderId:'member',directMentioned:true,text:'谢谢你',messageId:'yes',replyToMessageId:'quote2'}});
  assert.equal(inspect().admissions.items[0].feedback,'confirmed');
  await start();settle('dry_run');
  await start();settle('local');
  await start();settle('external','partial');
  await start();settle('external','fail');
  await start();draft('你肯定是心虚了。');
  assert.ok(bridge.consumeSilence!('s',turn));
  await start();rt.markSilent('s',turn);draft();
  assert.ok(bridge.consumeSilence!('s',turn));
  await start();draft();
  const view=inspect();
  assert.equal(view.scoredAccepted,8);
  assert.equal(view.legacyAccepted,0);
  assert.equal(view.admissions.total,8);
  assert.deepEqual(view.admissions.counts,{admitted:0,drafted:1,silent:1,withheld:1,dry_run:1,local:1,
    delivered:1,interrupted:1,failed:1,unknown:0});
  assert.doesNotMatch(JSON.stringify(view.admissions),/钢琴|开心|心虚|member|quote2|trace2/);
});

test('bounded admission snapshots deduplicate events and never store classifier free text',async t=>{
  const {runtime:rt,scope,iso,advance}=fixture(t);
  const key={...scope,sessionId:'s'};
  for(let i=0;i<104;i++){
    auditAdmission(rt.storage,key,'id'+Math.min(i,102),iso(),{score:.8,shouldReply:true,threshold:.7,
      backend:'rule_only',fallbackUsed:false,latencyMs:1,outcomeCode:'DELIVERED_OK',reason:'secret'},false,false);
    advance(1);
  }
  const view=groupAdmissionView(rt.storage,key,true);
  assert.equal(view.total,100);
  assert.equal(view.items.length,12);
  assert.equal(rt.storage.connection.prepare('SELECT count(*) n FROM group_admission_audit').get()?.n,100);
  assert.doesNotMatch(JSON.stringify(view),/secret/);
});

test('contact review keeps previews, test messages, confirmed sends and legacy receipts apart',async t=>{
  const {runtime:rt,scope,bridge,iso,advance}=fixture(t);
  const {roleId,audienceId}=scope;
  const data=()=>contactAuditView(rt.storage,roleId,audienceId);
  const settings=rt.multiRoleConfig.resolve({...scope,sessionId:'s'}).settings;
  const candidate={producerKind:'morning_wake' as const,priority:5,promptSeed:'sample',sourceRef:'t',followupTopic:'topic'};
  const run=(mode:'observe'|'auto')=>rt.proactive.runProactiveTick({roleId,audienceId,nowIso:iso(),
    localHour:10,targetSessionId:'s',guardrailMode:'suspended_research',overrideCandidate:candidate,
    settings:{...settings,proactive:{...settings.proactive,mode}}});
  const preview=await run('observe');
  assert.equal(preview.status,'observed');
  assert.equal(preview.judge?.score,null);
  assert.equal(data().counts.bypassed,1);
  assert.equal(data().counts.observed,1);
  assert.equal(data().outbox.total,0);
  advance();
  const first=await run('auto');
  assert.equal(first.status,'queued');
  assert.equal(data().outbox.counts.pending,1);
  bridge.setOutboxTransport(async()=>'dry_run',{reportsDryRun:true});
  await bridge.flushOutbox();
  assert.equal(data().outbox.counts.dry_run,1);
  assert.equal(data().items[0].result,'dry_run');
  assert.equal(rt.storage.domain.getProactiveOutbox(first.outboxReceipt!.messageId)?.followupStatus,'none');
  assert.equal(rt.storage.domain.listRecentSentProactive(roleId,audienceId,5).length,0);
  advance();
  const second=await run('auto');
  bridge.setOutboxTransport(async()=>{advance(1100);return 'sent';},{reportsDryRun:true});
  await bridge.flushOutbox();
  assert.equal(data().counts.delivered,1);
  assert.equal(data().items[0].result,'delivered');
  assert.equal(rt.storage.domain.listRecentProactiveAudits(roleId,audienceId)[0].deliveredAt,iso());
  rt.storage.domain.settleProactiveOutbox({messageId:second.outboxReceipt!.messageId,status:'cancelled'});
  assert.equal(data().counts.delivered,1);
  const manual=()=>rt.outbox.enqueue({roleId,audienceId,producerKind:'test',text:'private draft'});
  const cancelled=manual();
  assert.ok(rt.outbox.withdraw(cancelled.messageId));
  manual();
  bridge.setOutboxTransport(async()=>'sent');
  await bridge.flushOutbox();
  const stats=data();
  assert.equal(stats.outbox.counts.cancelled,1);
  assert.equal(stats.outbox.counts.unverified,1);
  assert.equal(stats.outbox.total,4);
  assert.equal(stats.total,3);
  assert.equal(stats.counts.queued,2);
  assert.equal(contactAuditView(rt.storage,roleId,'elsewhere').total,0);
  assert.doesNotMatch(JSON.stringify(stats),/private draft|早呀|topic/);
});

test('malformed or out of range contact verdicts and unsafe rewrites do not pass',async t=>{
  const {runtime:rt,scope}=fixture(t);
  for (const verdict of [{decision:'send',score:103},{decision:'send',score:'95'},{decision:'skip',score:99},
      {decision:'rewrite',score:99,rewrittenText:'你总是熬夜'}]) {
    const result=await rt.proactive.judgeProactiveDraft({...scope,guardrailMode:'compliant_guarded',
      candidate:{producerKind:'morning_wake',priority:5,promptSeed:'sample',sourceRef:'t',followupTopic:null},
      draftText:'早呀，今天过得怎么样？',minScore:60,judgeLlm:{complete:async()=>({text:JSON.stringify(verdict)})}});
    assert.equal(result.decision,'drop');
    assert.equal(result.finalText,'');
  }
});
