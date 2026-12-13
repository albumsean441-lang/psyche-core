                                                                       

              
                 
                     
                                                                
                                 
                          
  

function fresh(scope       , at        ) {
  return {
    varState: {}                           ,
    retention: 0,
    frozenProtention: null                 ,
    preGapValence: 0,
    psiSensitivity: 0.35,
    prevConfidence: 0.25,
    prevT2Flags: []            ,
    probeStreak: 0,
    lastFieldType: scope.fieldType,
    lastEventMs: at,
  };
}

                 
                                      
                           
                          
                    
                 
  

function touch   (map                , key        , value   , limit        ) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value );
  return value;
}

/** Bounded, process-local observations. No message bodies, no cross-group person history. */
export class InteractionObservations {
          people = new Map                                  ();
          channels = new Map                  ();
          participants = new Map                             ();

          channel(id        )           {
    return touch(this.channels, id, this.channels.get(id) ?? {
      outcome: null, latencyMs: null, latencyZ: null, samples: [], reset: false,
    }, 512);
  }

  recordOutcome(sessionId        , outcome                     )       {
    this.channel(sessionId).outcome = outcome;
  }

  resetSession(sessionId        )       {
    this.channels.delete(sessionId);
    this.channel(sessionId).reset = true;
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

  begin(scope       , sessionId        , nowMs        ) {
    const c = this.channel(sessionId);
    const group = scope.fieldType === 'public_group';
    const person = scope.nameCollision ? null : scope.speakerPersonId;
    const key = JSON.stringify([scope.roleId, scope.audienceId, person, person ? null : sessionId]);
    const trackable = !scope.nameCollision && (!group || !!person);
    // Anonymous speakers in a public group never inherit another person's trajectory.
    const tracker = trackable
      ? touch(this.people, key, this.people.get(key) ?? fresh(scope, nowMs), 4096)
      : fresh(scope, nowMs);
    let activeAudienceCount = 0;
    if (group) {
      const groupKey = JSON.stringify([scope.roleId, scope.audienceId]);
      const seen = touch(this.participants, groupKey, this.participants.get(groupKey) ?? new Map                (), 512);
      for (const [id, time] of seen) if (time < nowMs - 300_000) seen.delete(id);
      if (person) touch(seen, person, nowMs, 512);
      activeAudienceCount = seen.size;
    }
    const outcome = c.outcome;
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
      activeAudienceCount,
    };
    c.outcome = null;
    c.latencyMs = c.latencyZ = null;
    c.reset = false;
    return { tracker, context };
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