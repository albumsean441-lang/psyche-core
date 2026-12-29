import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SNA_GRAPH as demo, DEFAULT_TURN_METRICS as turns } from '../src/api/mock-data.ts';
import { matchedTurns, placeNodes, selectScene, tense, radius } from '../src/views/social/graph.ts';
import { placeLabels } from '../src/views/social/labels.ts';
import { initialRoom, peerGraph, peerTotals } from '../src/views/social/peers.ts';

test('a peer deep link selects the newest actual room without relying on sample data', () => {
  const rooms = [{ key: 'room-1' }, { key: 'room-2' }];
  assert.equal(initialRoom(rooms, '#sna/peers'), 'room-1');
  assert.equal(initialRoom(rooms, '#sna'), '');
  assert.equal(initialRoom([], '#sna/peers'), '');
  assert.equal(initialRoom(undefined, '#sna/peers'), '');
});

test('daily peer playback uses only real directions and counts within the selected day', () => {
  const room = demo.peerRooms[0];
  const first = peerGraph(room, room.days[0]);
  assert.equal(first.meta.totalInteractions, 7);
  assert.equal(first.nodes.find(n => n.id === 'a').peer.sent, 5);
  assert.equal(first.nodes.find(n => n.id === 'b').peer.received, 5);
  assert.equal(first.edges.find(e => e.source === 'a' && e.kind === 'reply').count, 3);
  assert.ok(!first.edges.some(e => e.source === 'b' && e.target === 'a'));
  assert.deepEqual(peerGraph(room,'empty').edges, []);
  const full = peerGraph(room);
  assert.equal(full.meta.totalInteractions, peerTotals(room).reduce((a,b)=>a+b,0));
  assert.equal(full.nodes.reduce((a,n)=>a+n.peer.sent,0), full.meta.totalInteractions);
  assert.ok(full.edges.every(e => e.tension === null));
  assert.ok(full.nodes.every(n => n.role !== 'ai_agent'));
});

function star(count) {
  const nodes = Array.from({ length: count }, (_, i) => i === 0 ? demo.nodes[0] : {
    ...demo.nodes[1], id: 'm' + i, label: '成员' + i + '的长昵称', weight: 1 / count,
  });
  const edges = nodes.slice(1).map(n => ({
    source: n.id, target: nodes[0].id, kind: 'reply', tension: null, weight: n.weight, label: '1 confirmed replies',
  }));
  return { nodes, edges, meta: { ...demo.meta, source: 'confirmed_role_replies', audienceId: 'group-a' } };
}

test('one hop includes incoming and outgoing links, two hops cannot cascade beyond depth', () => {
  const direct = selectScene(demo, 'circle', 'member_casual', 1, 'all');
  assert.deepEqual(direct.nodes.map(n => n.id), ['psyche', 'member_casual', 'member_game', 'member_bystander']);
  assert.equal(direct.edges.length, 5);
  assert.ok(direct.edges.every(e => demo.edges.includes(e)));
  const chain = star(5);
  chain.edges = chain.edges.map((e, i) => ({ ...e, target: chain.nodes[i].id }));
  assert.deepEqual(selectScene(chain, 'circle', 'psyche', 2, 'all').nodes.map(n => n.id), ['psyche', 'm1', 'm2']);
});

test('an aggregate star never invents member ties, including two-hop and chord views', () => {
  const g = star(25);
  for (const mode of ['circle', 'network', 'chord']) {
    const scene = selectScene(g, mode, 'm1', 2, 'all');
    assert.equal(scene.nodes.length, 25);
    assert.deepEqual(scene.edges, g.edges);
  }
  assert.equal(selectScene(g, 'circle', 'm1', 1, 'all').nodes.length, 2);
  assert.equal(selectScene(g, 'circle', 'm1', 2, 'tense').nodes.length, 1);
  assert.equal(selectScene(g, 'network', '', 1, 'tense').nodes.length, 0);
});

test('filter first, omit dangling edges and distinguish unknown tension from a conflict probe', () => {
  const g = { ...demo, edges: [...demo.edges, { ...demo.edges[0], target: 'absent' }] };
  assert.equal(selectScene(g, 'network', '', 1, 'all').edges.length, demo.edges.length);
  assert.equal(selectScene(g, 'circle', 'member_casual', 2, 'reply').edges.length, 2);
  assert.equal(selectScene(g, 'chord', '', 1, 'tense').edges.length, 3);
  assert.equal(tense({ kind: 'reply', tension: null }), false);
  assert.equal(tense({ kind: 'reply', tension: .45 }), true);
  assert.equal(tense({ kind: 'conflict_probe', tension: null }), true);
});

test('live playback requires a matching role, audience and known person, never a session fallback', () => {
  const g = star(3);
  const base = { ...turns[0], turnNo: 6, observedRoleId: 'psyche', audienceId: 'group-a', speakerId: 'm1' };
  const other = { ...base, turnNo: 3, audienceId: 'group-b' };
  const earlier = { ...base, turnNo: 1, speakerId: 'm2' };
  const rows = [base, { ...base, observedRoleId: undefined }, { ...base, observedRoleId: 'other' },
    { ...base, speakerId: 'psyche' }, { ...base, speakerId: 'absent' }, other, earlier];
  assert.deepEqual(matchedTurns(g, rows), [earlier, base]);
  assert.deepEqual(matchedTurns({ ...g, meta: { ...g.meta, audienceId: 'all_audiences' } }, rows), [earlier, other, base]);
  assert.equal(rows[0], base);
});

test('demo and local replay preserve original numbering and never reorder the input', () => {
  const reversed = turns.slice().reverse();
  for (const source of [undefined, 'local_metrics']) {
    assert.deepEqual(matchedTurns({ ...demo, meta: { ...demo.meta, source } }, reversed), turns);
  }
  assert.equal(reversed[0], turns.at(-1));
});

test('layouts are stable, finite and complete from empty to oversized input', () => {
  for (const size of [0, 1, 2, 25, 150]) {
    for (const mode of ['network', 'circle', 'chord']) {
      const g = star(size);
      const result = placeNodes(g, mode, 'psyche');
      assert.equal(result.size, size);
      assert.deepEqual(result, placeNodes(g, mode, 'psyche'));
      for (const n of g.nodes) {
        const p = result.get(n.id);
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && radius(n, size) > 0);
      }
    }
  }
});

test('narrow view places labels away from adjacent nodes and prioritizes the selection', () => {
  const g = star(25);
  const points = new Map(g.nodes.map((node, i) => [node.id, {
    node, r: radius(node, 25), x: 25 + (i % 5) * 48, y: 26 + Math.floor(i / 5) * 62,
  }]));
  const selected = new Set(['m12']);
  const labels = placeLabels(points, selected, 250, 310, true, true);
  assert.ok(labels.has('m12'));
  assert.ok(labels.size > 8);
  for (const [id, label] of labels) {
    const x = points.get(id).x + label.x, y = points.get(id).y + label.y;
    assert.ok(x > 0 && x < 250 && y > 0 && y < 310);
    for (const p of points.values()) assert.ok(Math.hypot(x - p.x, y - p.y) > p.r + 5);
  }
  assert.deepEqual([...placeLabels(points, selected, 250, 310, true, false).keys()], ['m12']);
});
