                                                                   

// Use only past arrivals. A median resists a single long gap. No random sampling,
// extra model request or actual veto. The same function is used for offline replay.
export function observeRhythm(gaps          , now        , last        , replies          , addressed         ) {
  const sorted = [...gaps].sort((a,b) => a-b);
  const mid = sorted.length >> 1;
  const typical = sorted.length < 5 ? null : (sorted[mid] + sorted[(sorted.length - 1) >> 1]) / 2;
  const waitMs = typical === null ? 0 : Math.max(5_000, Math.min(15_000, Math.round(1.5 * typical)));
  const latest = Math.max(0, ...replies.filter(t => t <= now));
  const consider = !addressed && typical !== null;
  const wouldWait = consider && latest > 0 && now - latest < waitMs;
  const gap = now - last;
  const next = last && gap > 0 && gap <= 3_600_000 ? [...gaps, gap].slice(-12) : gaps;
  return { next, consider, wouldWait, waitMs };
}

              
                                                                                   
                                         
  
export function advanceRoom(storage                  , p   
                                                                                    
 , replies          , addressed         , pause         , resume         , durationSec        ) {
  const db = storage.connection;
  const scope = [p.roleId,p.audienceId];
  const clock = db.prepare('SELECT * FROM group_conversation_state WHERE role_id=? AND audience_id=?')
    .get(...scope)                     ;
  const last = clock?.last_ms ?? 0;
  const stale = p.nowMs < last;
  let until = clock?.quiet_until ?? 0;
  let by = clock?.quiet_by ?? null;
  if (until <= p.nowMs) { until = 0; by = null; }
  const resumed = !stale && !!by && resume && by === p.speakerPersonId;
  const started = !stale && pause && !!p.speakerPersonId && !by;
  if (resumed) { until = 0; by = null; }
  if (started) { until = p.nowMs + durationSec * 1000; by = p.speakerPersonId; }
  const rhythm = observeRhythm(JSON.parse(clock?.gaps_json ?? '[]'), p.nowMs, last, replies, addressed);
  const consider = rhythm.consider && !by && !resumed && !pause;
  if (!stale) db.prepare(`INSERT INTO group_conversation_state
    (role_id,audience_id,last_ms,gaps_json,quiet_until,quiet_by,considered,would_wait)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(role_id,audience_id) DO UPDATE SET
    last_ms=excluded.last_ms, gaps_json=excluded.gaps_json, quiet_until=excluded.quiet_until,
    quiet_by=excluded.quiet_by, considered=excluded.considered, would_wait=excluded.would_wait`)
    .run(...scope,p.nowMs,JSON.stringify(rhythm.next),until,by,(clock?.considered ?? 0)+Number(consider),
      (clock?.would_wait ?? 0)+Number(consider && rhythm.wouldWait));
  return { quiet: !!by, resumed, started, wouldWait: consider && rhythm.wouldWait };
}


//# sourceURL=packages\core\src\group-rhythm.ts