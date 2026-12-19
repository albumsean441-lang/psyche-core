import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createHash } from 'node:crypto';
import { defaultCompanionLabConfig, CompanionLabRuntime } from '../src/index.ts';
import { executeForgetLongTermMemory, executeMemorizeLongTermMemory, type AgenticScope } from '../../memory/src/index.ts';

const nowIso = '2026-12-01T10:30:00Z';
const args = {title:'同一喜好',content:'我喜欢喝茉莉茶',atomType:'preference' as const};
function fixture(t:TestContext) {
  const cfg = defaultCompanionLabConfig(':memory:');
  const rt = new CompanionLabRuntime({...cfg, sidecar:{...cfg.sidecar,enabled:false}, apiServer:{...cfg.apiServer,enabled:false}});
  t.after(()=>rt.closeAsync());
  const storage = rt.storage;
  const scope = (person:string|null,room='g'):AgenticScope => ({
    roleId:'r', audienceId:'im:qq:group:'+room, defaultWriteVisibility:'group_public',
    speakerPersonId:person, allowedVisibilities:['group_public','private_only'],strictPrivacyIsolation:false,
  });
  const put = (person:string|null) => executeMemorizeLongTermMemory({storage,scope:scope(person),args,nowIso});
  const remove = (person:string|null, input:Parameters<typeof executeForgetLongTermMemory>[0]['args']) =>
    executeForgetLongTermMemory({storage,scope:scope(person),args:input,nowIso});
  return {rt,storage,put,remove};
}

test('group memory deduplication checks ownership for legacy and new checksums', async t=>{
  const {storage,put,remove} = fixture(t);
  const alice = await put('alice');
  const legacy = createHash('sha256').update('semantic_fact|user_claim|同一喜好|我喜欢喝茉莉茶').digest('hex');
  storage.connection.prepare('UPDATE memories SET checksum=? WHERE mem_id=?').run(legacy,alice.memId);
  const count = () => Number(storage.getMemoryById(alice.memId)!.validated_count);
  const before = count();
  assert.equal((await put(null)).ok,false);
  const bob = await put('bob');
  assert.ok(bob.ok && !bob.deduplicated);
  assert.notEqual(alice.memId,bob.memId);
  assert.equal(storage.getMemoryById(bob.memId)?.owner_person_id,'bob');
  assert.equal((await put('bob')).memId,bob.memId);
  assert.equal(count(),before);
  assert.equal((await put('alice')).memId,alice.memId);
  assert.equal(count(),before+1);
  assert.equal(remove('bob',{handle:alice.handle}).ok,false);
  assert.equal(remove('bob',{memId:alice.memId,mode:'archive'}).ok,false);
  assert.equal(remove('bob',{query:'茉莉茶'}).memId,bob.memId);
  assert.equal(remove('bob',{query:'茉莉茶'}).ok,false);
  assert.equal(storage.getMemoryById(alice.memId)?.status,'active');
  assert.equal(remove('alice',{handle:alice.handle}).ok,true);
});

test('known group members can manage ownerless room facts, not facts in a different audience', t=>{
  const {storage,remove} = fixture(t);
  for (const id of ['g','other']) storage.insertMemory({
    memId:id, roleId:'r', audienceId:'im:qq:group:'+id, visibility:'group_public', ownerPersonId:null,
    kind:'semantic_fact', epistemicKind:'user_claim', title:'group calendar', content:'group meeting',
    firstPersonCue:'meeting',checksum:id, ingestedAt:nowIso, sourceKind:'test',
  });
  assert.equal(remove(null,{handle:'mem/g'}).ok,false);
  assert.equal(remove('alice',{handle:'mem/other'}).ok,false);
  assert.equal(remove('alice',{query:'meeting',mode:'archive'}).memId,'g');
  assert.equal(storage.getMemoryById('g')?.status,'aged');
  assert.equal(storage.getMemoryById('other')?.status,'active');
});

test('a change in turn participants blocks both memory write tools until a new turn',async t=>{
  const {rt,storage} = fixture(t);
  rt.ensureImScopeBound('s',{channel:'qq',conversationType:'group',chatId:'g',senderId:'alice'},nowIso);
  const start = (turnNo:number) => rt.prepareTurnCue({sessionId:'s',turnNo,nowIso,traceId:'t'+turnNo,
    userText:'记住我的茶饮喜好',speakerChannelHint:'qq',speakerExternalUserId:'alice',
    directMentioned:true,imAddressed:true});
  await start(1);
  const saved = await rt.callMemorizeLongTermMemory('s',args,nowIso);
  assert.equal(saved.ok,true);
  const peer = {channel:'qq',conversationType:'group',senderId:'bob',chatId:'g'};
  rt.observeTurnParticipants('s',1,[{role:'user',source:{kind:'companion-im',...peer},
    content:[{type:'text',text:'<dsh_im_source>'+JSON.stringify(peer)+'</dsh_im_source>\n我也喜欢'}]}]);
  assert.equal((await rt.callMemorizeLongTermMemory('s',args,nowIso)).ok,false);
  assert.equal(rt.callForgetLongTermMemory('s',{memId:saved.memId},nowIso).ok,false);
  assert.equal(storage.getMemoryById(saved.memId)?.status,'active');
  await start(2);
  assert.equal(rt.callForgetLongTermMemory('s',{handle:saved.handle},nowIso).ok,true);
});
