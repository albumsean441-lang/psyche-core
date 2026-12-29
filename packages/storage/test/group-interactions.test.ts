import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { CompanionLabRuntime, defaultCompanionLabConfig } from '../../core/src/index.ts';
import { recordGroupInteraction, readGroupInteractions } from '../src/group-interactions.ts';
import type { GroupInteraction } from '../../protocol/src/im-bridge.ts';

const now = Date.parse('2026-12-01T16:00:00.000Z');
const day = 86_400_000;
function setup(t: TestContext) {
  const cfg=defaultCompanionLabConfig(':memory:');
  const rt=new CompanionLabRuntime({...cfg,sidecar:{...cfg.sidecar,enabled:false},apiServer:{...cfg.apiServer,enabled:false}});
  t.after(()=>rt.closeAsync());
  for (const room of ['a','b']) rt.ensureImScopeBound(room, {channel:'qq',conversationType:'group',
    chatId:room,botId:'bot',senderId:'x',conversationTitle:'群'+room},new Date(now).toISOString());
  const event:GroupInteraction = {sessionId:'a',botId:'bot',chatId:'a',atMs:now,eventId:'raw_event_secret',
    sender:{id:'raw_alice',name:'甲'},targets:[{id:'raw_bob',name:'乙',kind:'mention'}]};
  return { store:rt.storage, role:rt.resolver.resolve('a').roleId, event };
}

test('daily summary attributes a directed pair once, stores neither body nor provider IDs, and rolls at Beijing midnight', t => {
  const {store,role,event} = setup(t);
  assert.ok(recordGroupInteraction(store, event, now));
  assert.equal(recordGroupInteraction(store, event, now), false);
  assert.ok(recordGroupInteraction(store,{...event,eventId:'another',atMs:now-1,targets:[
    ...event.targets,{...event.targets[0],kind:'reply'}, {id:'raw_alice',kind:'reply'},
  ]},now));
  const [room] = readGroupInteractions(store,role,null,now);
  assert.deepEqual(room.links.map(r=>[r.day,r.mentions,r.replies]),[['2026-12-01',0,1],['2026-12-02',1,0]]);
  assert.equal(room.days.length,30);
  assert.equal(room.names[room.links[0].from],'甲');
  assert.equal(room.names[room.links[0].to],'乙');
  assert.doesNotMatch(JSON.stringify(room),/raw_|eventId|seen|sessionId/);
  assert.doesNotMatch(JSON.stringify(store.connection.prepare('SELECT * FROM group_peer_links').all()),/raw_/);
  assert.equal(store.connection.prepare('SELECT count(*) n FROM channel_observations').get()!.n,0);
});

test('sessions, rooms and bots cannot write or combine identities outside their own scope', t => {
  const {store,role,event} = setup(t);
  for (const invalid of [{sessionId:'b'},{chatId:'b'},{sessionId:'absent'},{botId:'bot2'},{atMs:now-day-1},
    {atMs:NaN},{eventId:''},{targets:[{id:'all',kind:'mention' as const}]}])
    assert.equal(recordGroupInteraction(store,{...event,...invalid},now),false);
  assert.ok(recordGroupInteraction(store,event,now));
  assert.ok(recordGroupInteraction(store,{...event,chatId:'b',sessionId:'b',roomLabel:'开发测试群'},now));
  const rooms = readGroupInteractions(store,role,null,now);
  assert.equal(rooms.length,2);
  assert.notEqual(rooms[0].links[0].from,rooms[1].links[0].from);
  assert.equal(readGroupInteractions(store,role,'im:qq:group:b',now)[0].label,'开发测试群');
  assert.deepEqual(readGroupInteractions(store,'different-role',null,now),[]);
  assert.deepEqual(readGroupInteractions(store,role,'im:qq:dm:x',now),[]);
});

test('30-day window hides expired data and cascades pruning without deleting active rows',t=>{
  const {store,role,event} = setup(t);
  recordGroupInteraction(store,event,now);
  assert.equal(readGroupInteractions(store,role,null,now+29*day).length,1);
  assert.equal(readGroupInteractions(store,role,null,now+30*day).length,0);
  assert.ok(recordGroupInteraction(store,{...event,atMs:now+30*day},now+30*day));
  for (const table of ['group_peer_links','group_peer_days'])
    assert.equal(store.connection.prepare('SELECT count(*) n FROM '+table).get()!.n,1);
});
