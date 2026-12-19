import { createHash } from 'node:crypto';
                                                                       
                                                                   
import { STRUCTURAL_DEFAULT_TEMPORAL_AFFECT_PRIORS } from '../../protocol/src/empirical-priors.js';
                                                          

              
                 
                     
                                                                
                                 
                          
  

function fresh(scope       , at        ) {
  return {
    varState: {}                           ,
    observedAxes: { counts: [0,0,0,0], means: [0,0,0,0] },
    retention: 0,
    frozenProtention: null                 ,
    preGapValence: 0,
    psiSensitivity: 0.35,
    prevConfidence: 0.25,
    prevT2Flags: []            ,
    probeStreak: 0,
    lastFieldType: scope.fieldType,
    lastEventMs: at,
    lastDirectMs: null                 ,
    directGapsSec: []            ,
  };
}

                 
                                      
                         
                           
                          
                    
                 
  

                                        
const digest = (value        ) => createHash('sha256').update(value).digest('hex');
const MIN_AXIS_OBSERVATIONS = 5;
const MIN_BETWEEN_PEERS = 5; // A four-dimensional sample covariance has rank at most n - 1.

/** Compatibility with older sidecars. Current-turn polarity contains two of the targets. */
export function laggedPolarity(state                     ) {
  const last = state.last_e;
  return Array.isArray(last) && last.length === 4 && last.every(Number.isFinite)
    ? last[3] > 0.5 ? -1 : bounded(2 * last[2] - 1, 0, -1) : 0;
}

/** Store actual observations only. Neutral imputations are useful to the VAR but
 * cannot be treated as observed user feedback for a between-speaker baseline. */
export function observeAxes(tracker         , signals                                      
                                                        ) {
  const { counts, means } = tracker.observedAxes;
  const e = signals.effectiveness;
  const values = [signals.gapObserved ? e.maintenance : null, e.engagementDepth,
    signals.alignmentObserved ? e.criterionAlignment : null, e.adverseHostility];
  values.forEach((value,i) => {
    if (value === null || !Number.isFinite(value) || value < 0 || value > 1) return;
    counts[i]++;
    means[i] += (value - means[i]) / counts[i];
  });
}

function sampleCovariance(members            ) {
  if (members.length < MIN_BETWEEN_PEERS) return null;
  // One vector per person. A prolific member must not dominate by message count.
  const mean = members[0].map((_,i) => members.reduce((s,x) => s+x[i],0) / members.length);
  return mean.map((a,i) => mean.map((b,j) =>
    members.reduce((s,x) => s+(x[i]-a)*(x[j]-b),0)/(members.length-1)));
}

function bounded(x         , fallback        , min = 0, max = 1) {
  return typeof x === 'number' && Number.isFinite(x) ? Math.max(min, Math.min(max, x)) : fallback;
}

// Project the RPC result onto a fixed numeric schema. Never persist RPC extras,
// message bodies, display names or a model's free-form explanation.
function checkpoint(s                  ) {
  const v = s.varState ?? {};
  const vector = (x         , n        ) => Array.isArray(x) && x.length === n && x.every(Number.isFinite);
  const matrix = (x         , n        ) => Array.isArray(x) && x.length === 8 && x.every(row => vector(row, n));
  const varState = matrix(v.A, 8) && matrix(v.B, 4) && matrix(v.W, 4) && vector(v.last_e, 4)
    ? { A: v.A, B: v.B, W: v.W, last_e: v.last_e,
        lagged_polarity: v.lagged_polarity === true,
        n_eff: bounded(v.n_eff, 0, 0, 1e6), last_prediction_error: bounded(v.last_prediction_error, 0, 0, 1e6) }
    : {};
  const a = s.observedAxes;
  const observedAxes = a && vector(a.counts,4) && vector(a.means,4)
    && a.counts.every(n => Number.isSafeInteger(n) && n >= 0)
    && a.means.every(x => x >= 0 && x <= 1)
    ? { counts:[...a.counts], means:[...a.means] }
    : { counts:[0,0,0,0], means:[0,0,0,0] };
  return {
    varState,
    observedAxes,
    lastDirectMs: typeof s.lastDirectMs === 'number' && Number.isSafeInteger(s.lastDirectMs) && s.lastDirectMs > 0
      ? s.lastDirectMs : null,
    directGapsSec: Array.isArray(s.directGapsSec)
      ? s.directGapsSec.filter(x => Number.isFinite(x) && x >= 300).slice(-12) : [],
    retention: bounded(s.retention, 0),
    frozenProtention: Number.isFinite(s.frozenProtention) ? bounded(s.frozenProtention, 0) : null,
    preGapValence: bounded(s.preGapValence, 0, -1),
    psiSensitivity: bounded(s.psiSensitivity, 0.35, 0.1, 2),
    prevConfidence: bounded(s.prevConfidence, 0.25),
    prevT2Flags: Array.isArray(s.prevT2Flags)
      ? s.prevT2Flags.filter(x => typeof x === 'string' && /^(CLOSURE_CONFIDENCE|CLOSURE_RESIGNATION|FIELD_SWITCH_RESET|NARRATIVE_LOCKED|UNILATERAL_REFRAMING_RISK|SUSPENSION_CHANNEL|SUSPENSION_CONTINUITY)$/.test(x)).slice(0, 7)
      : [],
    probeStreak: Math.floor(bounded(s.probeStreak, 0, 0, 10000)),
  };
}

/** Estimate the next direct contact using only completed, earlier gaps. */
export function directReturnClock(tracker         , now        , missing         ) {
  const prior = STRUCTURAL_DEFAULT_TEMPORAL_AFFECT_PRIORS.expectedReturnSec;
  const gaps = [...tracker.directGapsSec].sort((a,b) => a-b);
  const n = gaps.length;
  const elapsed = !missing && tracker.lastDirectMs !== null && tracker.lastDirectMs <= now
    ? (now - tracker.lastDirectMs) / 1000 : null;
  // Shrink a short history towards the structural prior, on the log scale for long-tailed gaps.
  const median = n ? (gaps[Math.floor((n-1)/2)] + gaps[Math.floor(n/2)]) / 2 : prior;
  const expected = n < 5 ? prior : Math.round(prior * (Math.min(172800, median) / prior) ** (n / (n + 5)));
  if (elapsed !== null && elapsed >= 300) tracker.directGapsSec = [...tracker.directGapsSec, elapsed].slice(-12);
  tracker.lastDirectMs = now;
  return { elapsed, expected, samples: n, learned: n >= 5 };
}

function touch   (map                , key        , value   , limit        ) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value );
  return value;
}

/** Session outcomes are transient. Identified speakers can resume a scoped checkpoint. */
export class InteractionObservations {
                   storage                   ;
  constructor(storage                   ) { this.storage = storage; }
          people = new Map                                  ();
          channels = new Map                  ();
          participants = new Map                             ();

          channel(id        )           {
    return touch(this.channels, id, this.channels.get(id) ?? {
      outcome: null, latencyMs: null, latencyZ: null, samples: [], reset: false,
    }, 512);
  }

  recordOutcome(sessionId        , outcome                     , person                )       {
    const channel = this.channel(sessionId);
    channel.outcome = outcome;
    channel.person = person;
  }

  resetSession(sessionId        )       {
    this.channels.delete(sessionId);
    this.channel(sessionId).reset = true;
    // A reset must also cancel pending continuations for the *other* speakers in this session.
    this.storage?.connection.prepare(
      "UPDATE interaction_trajectories SET state_json = json_set(state_json,'$.frozenProtention',NULL,'$.retention',0,'$.probeStreak',0,'$.lastDirectMs',NULL,'$.directGapsSec',json('[]')) WHERE json_extract(state_json,'$.session') = ?"
    ).run(digest(sessionId));
  }

  recordLatency(sessionId        , ms               )       {
    const c = this.channel(sessionId);
    c.latencyMs = c.latencyZ = null;
    if (ms == null || !Number.isFinite(ms) || ms <= 0) return;
    c.latencyMs = ms;
    const n = c.samples.length;
    if (n >= 5) {
      const avg = c.samples.reduce((a, b) => a + b, 0) / n;
      const sd = Math.sqrt(c.samples.reduce((s, t) => s + (t - avg) ** 2, 0) / n);
      c.latencyZ = Math.max(0, Math.min(4, (ms - avg) / Math.max(1, sd)));
    }
    c.samples.push(ms);
    if (c.samples.length > 32) c.samples.shift();
  }

  /** Pool only past, numeric normal equations. No shared lag vector, identifiers or private chats. */
  groupPrior(scope       , nowMs        ) {
    return this.groupEvidence(scope, nowMs)?.prior ?? null;
  }

  groupEvidence(scope       , nowMs        ) {
    if (!this.storage || scope.fieldType !== 'public_group' || !scope.speakerPersonId || scope.nameCollision) return null;
    try {
      const rows = this.storage.connection.prepare(
        "SELECT person_id, state_json FROM interaction_trajectories " +
        "WHERE role_id=? AND audience_id=? AND field_type='public_group' AND last_event_ms<? " +
        "AND json_extract(state_json,'$.varState.n_eff')>0 ORDER BY last_event_ms DESC, person_id LIMIT 128"
      ).all(scope.roleId, scope.audienceId, nowMs);
      const A = Array.from({length:8}, () => Array        (8).fill(0));
      const B = Array.from({length:8}, () => Array        (4).fill(0));
      let contributors = 0;
      let peers = 0;
      const members             = [];
      for (const row of rows) {
        const { varState: state, observedAxes } = checkpoint(JSON.parse(String(row.state_json)));
        if (!state.A || !state.B || !state.n_eff) continue;
        const a = state.A              , b = state.B              ;
        if (Math.abs(a[0][0] - state.n_eff) > 1e-4) continue;
        if (row.person_id !== scope.speakerPersonId) {
          peers++;
          if (observedAxes.counts.every(n => n >= MIN_AXIS_OBSERVATIONS)) members.push(observedAxes.means);
        }
        // Older equations used contemporaneous polarity. Retain only the clean
        // submatrix, exactly as if the old observations had no polarity feature.
        const dim = state.lagged_polarity ? 8 : 7;
        for (let i=0;i<dim;i++) {
          for (let j=0;j<dim;j++) A[i][j] += a[i][j];
          for (let j=0;j<4;j++) B[i][j] += b[i][j];
        }
        contributors++;
      }
      return {
        prior: contributors >= 2 && A[0][0] >= 25 ? { A, B, contributors } : null,
        peers, eligible: members.length, covariance: sampleCovariance(members),
      };
    } catch { return null; }
  }

  attend(scope       , nowMs        ) {
    const groupKey = JSON.stringify([scope.roleId, scope.audienceId]);
    const seen = touch(this.participants, groupKey, this.participants.get(groupKey) ?? new Map                (), 512);
    for (const [id, time] of seen) if (time < nowMs - 300_000) seen.delete(id);
    if (scope.speakerPersonId && !scope.nameCollision) touch(seen, scope.speakerPersonId, nowMs, 512);
    return seen.size;
  }

  begin(scope       , sessionId        , nowMs        , turnKey         ) {
    const c = this.channel(sessionId);
    const group = scope.fieldType === 'public_group';
    const person = scope.nameCollision ? null : scope.speakerPersonId;
    const key = JSON.stringify([scope.roleId, scope.audienceId, scope.fieldType, person, person ? null : sessionId]);
    const trackable = !scope.nameCollision && (!group || !!person);
    // Anonymous speakers in a public group never inherit another person's trajectory.
    const persistent = !!(this.storage && person && scope.fieldType !== 'session_isolated' && turnKey);
    const ids = [scope.roleId, scope.audienceId, person, scope.fieldType]         ;
    const event = digest(JSON.stringify([sessionId, turnKey ?? nowMs]));
    let restored = false;
    let replay = false;
    let readFailed = false;
    const tracker = !persistent && trackable
      ? touch(this.people, key, this.people.get(key) ?? fresh(scope, nowMs), 4096)
      : fresh(scope, nowMs);
    if (persistent) {
      try {
        // Read only the field bit of a verified person. Never load another audience's checkpoint.
        const last = this.storage .connection.prepare("SELECT field_type FROM interaction_trajectories WHERE role_id=? AND person_id=? " +
          "AND field_type IN ('public_group','private_dm') AND last_event_ms<? AND last_event_ms>=? ORDER BY last_event_ms DESC LIMIT 1")
          .get(scope.roleId,person ,nowMs,nowMs-86400000);
        if (last?.field_type === 'public_group' || last?.field_type === 'private_dm') tracker.lastFieldType = last.field_type;
        const row = this.storage .connection.prepare(
          'SELECT last_event_ms,last_turn_key,state_json FROM interaction_trajectories WHERE role_id=? AND audience_id=? AND person_id=? AND field_type=?'
        ).get(...ids);
        if (row) {
          replay = row.last_turn_key === event || Number(row.last_event_ms) > nowMs;
          if (!replay) {
            const saved = JSON.parse(String(row.state_json));
            Object.assign(tracker, checkpoint(saved), { lastEventMs: Number(row.last_event_ms) });
            restored = true;
          }
        }
      } catch { readFailed = true; }
    }
    if (c.reset) {
      tracker.lastDirectMs = null;
      tracker.directGapsSec = [];
      tracker.frozenProtention = null;
      tracker.retention = 0;
      tracker.probeStreak = 0;
    }
    const commit = () => {
      if (!persistent || replay || readFailed) return false;
      try {
        const value = JSON.stringify({ ...checkpoint(tracker), session: digest(sessionId) });
        const change = this.storage .connection.prepare(
          'INSERT INTO interaction_trajectories(role_id,audience_id,person_id,field_type,last_event_ms,last_turn_key,state_json) ' +
          'VALUES (?,?,?,?,?,?,?) ON CONFLICT(role_id,audience_id,person_id,field_type) DO UPDATE SET ' +
          'last_event_ms=excluded.last_event_ms,last_turn_key=excluded.last_turn_key,state_json=excluded.state_json ' +
          'WHERE excluded.last_event_ms >= interaction_trajectories.last_event_ms AND excluded.last_turn_key <> interaction_trajectories.last_turn_key'
        ).run(...ids, nowMs, event, value);
        return change.changes === 1;
      } catch { return false; } // A checkpoint failure cannot block the reply.
    };
    const activeAudienceCount = group ? this.attend(scope,nowMs) : 0;
    const outcome = c.person && c.person !== person ? null : c.outcome;
    const context = {
      priorOutcome: outcome,
      channelSuspended: outcome === 'SM_UPSTREAM_OUTAGE' || outcome === 'SM_CIRCUIT_BREAKER' || outcome === 'SM_HEALTH_CUTOFF',
      refusal: outcome === 'SM_REFUSAL_CLASSIFIER' || outcome === 'SM_REFUSAL_IN_WEIGHT',
      quota: outcome === 'SM_QUOTA_EXHAUSTED' || outcome === 'SM_RATE_LIMITED_429',
      interrupted: outcome === 'DELIVERED_INTERRUPTED',
      continuityWiped: c.reset,
      latencyMs: c.latencyMs,
      latencyZ: c.latencyZ,
      trackable,
      restored, replay, readFailed,
      activeAudienceCount,
    };
    c.outcome = null;
    c.person = null;
    c.latencyMs = c.latencyZ = null;
    c.reset = false;
    return { tracker, context, commit };
  }
}

export function horizonSignals(text        ) {
  const returnAnchor = /(?:待会|等下|稍后|回头|明天|下次|一会).{0,8}(?:再聊|回来|再来|继续|再说|找你)|\b(?:back soon|talk (?:later|tomorrow))\b/i.test(text);
  return {
    hasDialogue: text.trim().length > 0,
    closed: !returnAnchor && /(?:晚安|再见|先这样|不聊了|拜拜|good night|goodbye)[。！!~\s]*$/i.test(text),
    openArc: /(?:还没说完|先别走|待续|接着聊|to be continued)/i.test(text),
    returnAnchor,
  };
}


//# sourceURL=packages\core\src\interaction-observations.ts