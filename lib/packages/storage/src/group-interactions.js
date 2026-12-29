import { createHash } from 'node:crypto';
                                                                        
                                                

const DAY = 86_400_000;
const dayAt = (ms        ) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);
const digest = (...parts          ) => createHash('sha256').update(JSON.stringify(parts)).digest();
const key = (...parts          ) => digest(...parts).toString('hex').slice(0, 24);
const validMember = (v         )              =>
  typeof v === 'string' && /^[\w-]{1,96}$/.test(v) && !/^(all|everyone)$/i.test(v);
function display(name         , id        ) {
  if (typeof name !== 'string') return null;
  const label = name.trim();
  return label && label !== id && label.length <= 64 && !/[<>\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label) ? label : null;
}

// 2^17 bits per active room/day. This survives reconnects without an event log.
// A false positive can undercount very busy rooms. Never use these counts for policy.
function firstSeen(bits            , room        , id        ) {
  const hash = digest(room, 'provider-event', id);
  let fresh = false;
  for (let i = 0; i < 6; i++) {
    const pos = hash.readUInt32BE(i * 4) % (bits.length * 8);
    const mask = 1 << (pos % 8);
    if (!(bits[pos >>> 3] & mask)) fresh = true;
    bits[pos >>> 3] |= mask;
  }
  return fresh;
}

export function recordGroupInteraction(store                  , e                  , now = Date.now()) {
  if (!e?.sessionId || !e.botId || !e.chatId || typeof e.eventId !== 'string' || !e.eventId.trim() ||
      e.eventId.length > 256 || !Number.isFinite(e.atMs) || e.atMs < now - DAY || e.atMs > now + 60_000 ||
      !validMember(e.sender?.id) || !Array.isArray(e.targets) || e.targets.length > 16) return false;
  const audience = 'im:qq:group:' + e.chatId;
  const scope = store.connection.prepare(`
    SELECT b.role_id FROM session_bindings b JOIN audiences a
      ON a.audience_id=b.audience_id AND a.role_id=b.role_id
    WHERE b.session_id=? AND a.audience_id=? AND a.kind='group' AND a.visibility_policy='group_public'
      AND b.lane='persona' AND json_valid(a.external_scope)
      AND json_extract(a.external_scope,'$.channel')='qq'
      AND json_extract(a.external_scope,'$.chatId')=? AND json_extract(a.external_scope,'$.botId')=?
  `).get(e.sessionId, audience, e.chatId, e.botId);
  if (!scope) return false;
  const role = String(scope.role_id), day = dayAt(e.atMs);
  const room = key('room', role, audience, e.botId);
  const sender = key(room, e.sender.id);
  const targets = new Map                                             ();
  for (const t of e.targets) {
    if (!validMember(t?.id) || t.id === e.sender.id || (t.kind !== 'mention' && t.kind !== 'reply')) continue;
    if (!targets.has(t.id) || t.kind === 'reply') targets.set(t.id, t);
  }
  if (!targets.size) return false;

  return store.transaction(db => {
    const prefix = [role, audience, room, day];
    db.prepare('DELETE FROM group_peer_days WHERE day < ?').run(dayAt(now - 29 * DAY));
    const old = db.prepare('SELECT seen FROM group_peer_days WHERE role_id=? AND audience_id=? AND room_key=? AND day=?')
      .get(...prefix);
    const bits = old ? new Uint8Array(old.seen              ) : new Uint8Array(16384);
    if (!firstSeen(bits, room, e.eventId)) return false;
    db.prepare(`INSERT INTO group_peer_days(role_id,audience_id,room_key,day,room_label,seen) VALUES(?,?,?,?,?,?)
      ON CONFLICT(role_id,audience_id,room_key,day) DO UPDATE SET seen=excluded.seen,
        room_label=coalesce(excluded.room_label,room_label)`).run(...prefix, display(e.roomLabel, e.chatId), bits);
    const write = db.prepare(`INSERT INTO group_peer_links
      (role_id,audience_id,room_key,day,sender_key,target_key,sender_label,target_label,mentions,replies)
      VALUES(?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(role_id,audience_id,room_key,day,sender_key,target_key) DO UPDATE SET
        sender_label=coalesce(excluded.sender_label,sender_label),
        target_label=coalesce(excluded.target_label,target_label),
        mentions=mentions+excluded.mentions,replies=replies+excluded.replies`);
    for (const t of targets.values()) {
      write.run(...prefix, sender, key(room, t.id), display(e.sender.name, e.sender.id), display(t.name, t.id),
        Number(t.kind === 'mention'), Number(t.kind === 'reply'));
    }
    return true;
  });
}

// Each room has its own pseudonyms and calendar. Never return identities shared with
// the role graph. Limit the displayed pairs consistently across all days of a replay.
export function readGroupInteractions(store                  , role        , audience               , now = Date.now()) {
  const db = store.connection;
  const days = Array.from({length: 30}, (_, i) => dayAt(now - (29 - i) * DAY));
  const scopes = db.prepare(`SELECT d.audience_id,d.room_key,max(d.day) AS latest,
      coalesce(d.room_label,json_extract(a.external_scope,'$.title')) AS title,json_extract(a.external_scope,'$.botId') AS bot
    FROM group_peer_days d JOIN audiences a ON a.audience_id=d.audience_id AND a.role_id=d.role_id
    WHERE d.role_id=? AND (? IS NULL OR d.audience_id=?) AND d.day BETWEEN ? AND ?
      AND a.kind='group' AND a.visibility_policy='group_public' AND json_valid(a.external_scope)
    GROUP BY d.audience_id,d.room_key ORDER BY latest DESC,d.room_key LIMIT 12`)
    .all(role, audience, audience, days[0], days[29]);
  const rows = db.prepare(`WITH pairs AS (
      SELECT sender_key,target_key,sum(mentions+replies) AS total,count(*) OVER() AS pair_count
      FROM group_peer_links WHERE role_id=? AND audience_id=? AND room_key=? AND day BETWEEN ? AND ?
      GROUP BY sender_key,target_key ORDER BY total DESC,sender_key,target_key LIMIT 128
    )
    SELECT day,sender_key,target_key,sender_label,target_label,mentions,replies,pair_count
      FROM group_peer_links JOIN pairs USING(sender_key,target_key)
      WHERE role_id=? AND audience_id=? AND room_key=? AND day BETWEEN ? AND ?
      ORDER BY day,sender_key,target_key`);
  return scopes.flatMap(s => {
    const room = String(s.room_key), aud = String(s.audience_id);
    if (!s.bot || room !== key('room', role, aud, String(s.bot))) return [];
    const scope = [role, aud, room, days[0], days[29]];
    const entries = rows.all(...scope, ...scope);
    if (!entries.length) return [];
    const people = new Map                ();
    const links = entries.map(r => {
      const from = String(r.sender_key), to = String(r.target_key);
      if (r.sender_label) people.set(from, String(r.sender_label));
      if (r.target_label) people.set(to, String(r.target_label));
      return {day: String(r.day), from, to, mentions: Number(r.mentions), replies: Number(r.replies)};
    });
    return [{ key: room, label: display(s.title, aud) ?? 'QQ 群 · ' + aud.slice(-6),
      days, links, names: Object.fromEntries(people), limited: Number(entries[0].pair_count) > 128 }];
  });
}


//# sourceURL=packages\storage\src\group-interactions.ts