import assert from 'node:assert/strict';
import test from 'node:test';
import { CompanionLabRuntime, resolveCompanionLabConfig } from '../src/index.ts';
import { InteractionObservations, laggedPolarity, observeAxes } from '../src/interaction-observations.ts';

const start = Date.parse('2026-12-01T12:00:00Z');
const scope = {roleId:'test-role', audienceId:'im:qq:group:g', fieldType:'public_group' as const,
  speakerPersonId:'person:qq:self'};

test('SCP polarity uses only the previous speaker vector and masks unobserved dimensions', () => {
  const {tracker} = new InteractionObservations().begin(scope, 's', start);
  assert.equal(laggedPolarity(tracker.varState), 0);
  assert.equal(laggedPolarity({ last_e:[.5,.5,1,0] }), 1);
  assert.equal(laggedPolarity({ last_e:[.5,.5,0,0] }), -1);
  assert.equal(laggedPolarity({ last_e:[.5,.5,1,1] }), -1);
  assert.equal(laggedPolarity({ last_e:[NaN,0,1,0] }), 0);
  const e = {maintenance:.5, engagementDepth:.8, criterionAlignment:.5, adverseHostility:0};
  observeAxes(tracker, {effectiveness:e, alignmentObserved:false, gapObserved:false});
  assert.deepEqual(tracker.observedAxes.counts, [0,1,0,1]);
  observeAxes(tracker, {effectiveness:{...e,maintenance:.2, criterionAlignment:1}, alignmentObserved:true, gapObserved:true});
  assert.deepEqual(tracker.observedAxes.counts, [1,2,1,2]);
  assert.deepEqual(tracker.observedAxes.means, [.2,.8,1,0]);
});

test('SCP covariance uses equal weights for distinct earlier complete peers in this group only', async () => {
  const rt = new CompanionLabRuntime(resolveCompanionLabConfig({
    dbPath: ':memory:', roleId: 'test-role', sidecar:{enabled:false}, apiServer:{enabled:false},
  }));
  try {
    const obs = new InteractionObservations(rt.storage);
    const at = new Date(start).toISOString();
    rt.storage.connection.prepare('INSERT INTO roles(role_id,display_name,created_at,updated_at) VALUES(?,?,?,?)')
      .run('other','other',at,at);
    const store = (id:string, ts:number, axis:number, n=5, chat='g', roleId=scope.roleId, missing=false) => {
      rt.ensureImScopeBound(chat,{channel:'qq',conversationType:'group',chatId:chat,senderId:id},at);
      const local = {...scope, roleId, speakerPersonId:'person:qq:'+id, audienceId:'im:qq:group:'+chat};
      const v = obs.begin(local, chat, start+ts, id+ts);
      const A = Array.from({length:8}, () => Array(8).fill(0));
      const B = Array.from({length:8}, () => Array(4).fill(0));
      A[0][0] = n; A[7][7]=n; B[7][0]=n;
      v.tracker.varState = {A,B,W:B,n_eff:n,last_e:[0,0,0,0],lagged_polarity:id==='p4',extra:'not stored'};
      for (let i=0;i<n;i++) observeAxes(v.tracker,{
        gapObserved:true, alignmentObserved:!missing,
        effectiveness:{maintenance:Number(axis===0), engagementDepth:Number(axis===1),
          criterionAlignment:Number(axis===2), adverseHostility:Number(axis===3)},
      });
      assert.equal(v.commit(),true);
    };
    store('self',0,2);
    store('p0',1,0,24);
    store('p1',2,1);
    store('p2',3,2);
    store('p3',4,3);
    store('missing',2,2,12,'g',scope.roleId,true);
    store('small',3,1,4);
    store('other-chat',1,2,5,'q');
    store('other-role',1,2,5,'g','other');
    store('p4',5,-1);
    const early=obs.groupEvidence(scope,start+5)!;
    assert.equal(early.eligible,4);
    assert.equal(early.covariance,null);
    const current=new InteractionObservations(rt.storage).groupEvidence(scope,start+6)!;
    assert.equal(current.peers,7);
    assert.equal(current.eligible,5);
    assert.equal(current.prior?.contributors,8); // Pooled regression legitimately uses the speaker's past.
    assert.equal(current.prior?.A[7][7],5); // Old contemporaneous polarity equations excluded.
    assert.equal(current.prior?.B[7][0],5);
    assert.doesNotMatch(JSON.stringify(current),/person:|not stored/);
    assert.ok(current.covariance);
    current.covariance.forEach((row,i)=>row.forEach((x,j)=>assert.ok(Math.abs(x-(i === j ? .2 : -.05))<1e-10)));
    assert.equal(obs.groupEvidence({...scope,fieldType:'private_dm'},start+6),null);
    assert.equal(obs.groupEvidence({...scope,speakerPersonId:null},start+6),null);
    assert.equal(obs.groupEvidence({...scope,nameCollision:true},start+6),null);
  } finally {
    await rt.closeAsync();
  }
});
