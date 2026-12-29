import type { PeerRoom, SnaFieldGraph, SnaNode, SnaEdge } from '../../types/protocol';

// A deep link selects the most recent available room, never a hard-coded sample.
// If a selected room subsequently disappears, do not silently show a different group.
export function initialRoom(rooms: readonly PeerRoom[] | undefined, hash: string) {
  return hash === '#sna/peers' ? rooms?.[0]?.key ?? '' : '';
}

export function peerTotals(room: PeerRoom) {
  const days = new Map<string, number>();
  for (const row of room.links) days.set(row.day, (days.get(row.day) ?? 0) + row.mentions + row.replies);
  return room.days.map(day => days.get(day) ?? 0);
}

// Compute each slice independently. A missing day has no edges. A reply is always
// directed from the new speaker to the quoted member, never to the AI by default.
export function peerGraph(room: PeerRoom, day?: string): SnaFieldGraph {
  const members = new Map<string, { sent: number; received: number; replies: number; mentions: number; contacts: Set<string> }>();
  const counts = new Map<string, {source: string; target: string; kind: 'mention' | 'reply'; count: number}>();
  const member = (id: string) => {
    if (!members.has(id)) members.set(id, {sent:0, received:0, mentions:0, replies:0, contacts:new Set()});
    return members.get(id)!;
  };
  let total = 0;
  for (const row of room.links) {
    if ((day && row.day !== day) || row.from === row.to) continue;
    for (const kind of ['mention', 'reply'] as const) {
      const n = kind === 'mention' ? row.mentions : row.replies;
      if (!Number.isSafeInteger(n) || n < 1) continue;
      const key = JSON.stringify([row.from, row.to, kind]);
      const pair = counts.get(key) ?? {source: row.from, target: row.to, kind, count: 0};
      pair.count += n;
      counts.set(key, pair);
      total += n;
      const a = member(row.from), b = member(row.to);
      a.sent += n;
      b.received += n;
      if (kind === 'mention') a.mentions += n;
      else a.replies += n;
      a.contacts.add(row.to);
      b.contacts.add(row.from);
    }
  }
  const max = Math.max(1, ...[...members.values()].map(m => m.sent + m.received));
  const maxEdge = Math.max(1, ...[...counts.values()].map(m => m.count));
  const nodes: SnaNode[] = Array.from(members, ([id, m]) => ({
    id, label: room.names[id] || '群友·' + id.slice(0,4), role: 'human_casual', roleBadge: '群成员',
    peer: {...m, contacts: m.contacts.size}, fieldAffinity: 'public_group',
    turnCount: m.sent + m.received, mentionCount: m.mentions, weight: (m.sent + m.received) / max,
    centrality: m.contacts.size / Math.max(1, members.size - 1),
    audienceGaze: 0, meanKappaComp: null, maxPK: null, meanHostility: null,
  }));
  nodes.sort((a,b) => b.turnCount - a.turnCount || a.id.localeCompare(b.id));
  const edges: SnaEdge[] = Array.from(counts.values(), pair => ({
    ...pair, weight: pair.count / maxEdge, tension: null,
    label: (day ?? room.days.length + ' 日汇总') + ' · ' +
      (pair.kind === 'mention' ? '明确提及 ' : '引用回复 ') + pair.count + ' 次',
  }));
  return {
    nodes, edges,
    meta: {source: 'peer_daily', audienceId: room.key, totalInteractions: total, aiInterjectionRatio: 0,
      meanSymbolicCompetition: null, peakTensionTurn: null, communityCohesion: null},
  };
}
