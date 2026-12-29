/**
 * Super-Agent Cross-Session Coordination Backbone:
 *   1. `LaterError` + `DurableEffectRunner` (SQLite-backed coalescing effect queue with
 *      generation guard, ordered/concurrent limits, non-failure deferral, and exponential backoff).
 *   2. `SuperAgentOutbox` (atomic receipt + effect enqueue, per-audience sequential delivery,
 *      channel transport seam for future DSH/IM adapters, and clean withdrawal).
 *   3. `CrossWindowBridge` (non-waking coalescing session notices + strict unidirectional
 *      Public Group -> Private DM 30-minute continuity projection with zero private leakage).
 */

                                                             
             
                   
                       
                   
                     
                            
                                    

/**
 * Signals that a durable effect cannot run right now (e.g. quiet hours, wake grace,
 * busy gate, or paused transport). Reschedules without incrementing failure attempts.
 */
export class LaterError extends Error {
           deferMs         ;

  constructor(message        , deferMs         ) {
    super(message);
    this.name = 'LaterError';
    this.deferMs = deferMs;
  }
}

export const FAILURES_BEFORE_ERROR = 3;

                                       
                                
                                               
                             
 

                                   
                                                                                        
                               
                                              
                            
 

export class DurableEffectRunner {
                   storage                  ;
                   nowMs              ;
                   handlers = new Map                                 ();
                   runningKeys = new Set        ();
                   activeTasks = new Set               ();
          stopped = false;

  constructor(storage                  , opts                                    = {}) {
    this.storage = storage;
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  handle                    (
    kind        ,
    run                                                                          ,
    options                       = {},
  )       {
    const ordered = options.ordered ?? false;
    const baseLimit = options.limit ?? (() => 1);
    this.handlers.set(kind, {
      run: run                                  ,
      limit: ordered ? () => Math.min(1, baseLimit()) : baseLimit,
      retryMs: options.retryMs ?? [2000, 60_000],
      ordered,
    });
  }

  enqueue(kind        , effectKey        , payload         , dueMs         )                   {
    const now = this.nowMs();
    return this.storage.domain.enqueueDurableEffect({
      kind,
      effectKey,
      payload,
      dueAt: new Date(dueMs ?? now).toISOString(),
      nowIso: new Date(now).toISOString(),
    });
  }

  cancel(kind        , effectKey        )       {
    this.storage.domain.cancelDurableEffect(kind, effectKey);
  }

  /**
   * Dispatch all due effects across registered handlers (deterministic single tick —
   * ideal for both timer loops and synchronous test driving).
   */
  async runDueOnce(onlyKind         )                  {
    if (this.stopped) return 0;
    const now = this.nowMs();
    const nowIso = new Date(now).toISOString();
    let startedCount = 0;

    for (const [kind, handler] of this.handlers) {
      if (onlyKind && kind !== onlyKind) continue;
      const runningForKind = [...this.runningKeys].filter((k) => k.startsWith(`${kind}:`)).length;
      const dueRows = this.storage.domain.listDueEffects(kind, nowIso, 16 + runningForKind, handler.ordered);
      const ready =
        handler.ordered && runningForKind > 0
          ? []
          : dueRows.filter((r) => !this.runningKeys.has(`${kind}:${r.effectKey}`));

      let room = ready.length > 0 ? handler.limit() - runningForKind : 0;
      for (const row of ready) {
        if (room <= 0) break;
        room -= 1;
        startedCount += 1;
        const rk = `${kind}:${row.effectKey}`;
        this.runningKeys.add(rk);
        const task = this.executeAttempt(kind, handler, row).finally(() => {
          this.runningKeys.delete(rk);
          this.activeTasks.delete(task);
        });
        this.activeTasks.add(task);
      }
    }

    if (this.activeTasks.size > 0) {
      await Promise.allSettled([...this.activeTasks]);
    }
    return startedCount;
  }

  async drain()                {
    this.stopped = true;
    await Promise.allSettled([...this.activeTasks]);
  }

          async executeAttempt(
    kind        ,
    handler                         ,
    row                  ,
  )                {
    let err         ;
    let failed = false;
    try {
      const payload = JSON.parse(row.payloadJson)           ;
      await handler.run(payload, row.effectKey, row);
    } catch (e) {
      failed = true;
      err = e;
    }

    if (!failed) {
      this.storage.domain.completeDurableEffect(kind, row.effectKey, row.seq, row.generation);
      return;
    }
    if (this.stopped) return;

    if (err instanceof LaterError) {
      const deferMs = err.deferMs ?? handler.retryMs[0];
      this.storage.domain.rescheduleDurableEffect({
        kind,
        effectKey: row.effectKey,
        seq: row.seq,
        generation: row.generation,
        nextDueAt: new Date(this.nowMs() + Math.max(50, deferMs)).toISOString(),
        incrementAttempts: false,
      });
      return;
    }

    const backoff = Math.min(handler.retryMs[1], handler.retryMs[0] * 2 ** Math.min(row.attempts, 16));
    this.storage.domain.rescheduleDurableEffect({
      kind,
      effectKey: row.effectKey,
      seq: row.seq,
      generation: row.generation,
      nextDueAt: new Date(this.nowMs() + backoff).toISOString(),
      incrementAttempts: true,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
  }
}

                                                                                                                      

                                                                                             

/**
 * Super-Agent Receipt-Backed Cross-Session Outbox.
 * Persists outbound proactive messages atomically with durable delivery effects so
 * any DSH session or external IM adapter can deliver them sequentially without race conditions.
 */
export class SuperAgentOutbox {
                   storage                  ;
                   effects                     ;
                   nowMs              ;
  followupHours                                                                      ;
          transport                         = null;
          paused = false;

  constructor(
    storage                  ,
    effects                     ,
    opts                                                                          = {},
  ) {
    this.storage = storage;
    this.effects = effects;
    this.nowMs = opts.nowMs ?? (() => Date.now());
    this.transport = opts.transport ?? null;

    this.effects.handle(
      'proactive_reply',
      async (_payload, messageId) => {
        await this.deliverOne(messageId);
      },
      {
        limit: () => (this.paused ? 0 : 1),
        retryMs: [5000, 300_000],
      },
    );
  }

  setTransport(transport                        )       {
    this.transport = transport;
  }

  setPaused(paused         )       {
    this.paused = paused;
  }

  enqueue(params   
                                
                            
                                
                                             
                                  
                          
                                                
                                  
                                           
                            
   )                     {
    const now = this.nowMs();
    const nowIso = new Date(now).toISOString();
    const expiresAt =
      params.expiresInMs !== undefined
        ? new Date(now + Math.max(60_000, params.expiresInMs)).toISOString()
        : null;

    return this.storage.atomic(() => {
      const receipt = this.storage.domain.enqueueProactiveOutbox({
        messageId: params.messageId,
        roleId: params.roleId,
        audienceId: params.audienceId,
        targetSessionId: params.targetSessionId,
        producerKind: params.producerKind,
        text: params.text,
        metadata: params.metadata,
        createdAt: nowIso,
        expiresAt,
        followupTopic: params.followupTopic,
      });
      this.effects.enqueue('proactive_reply', receipt.messageId, { audienceId: receipt.audienceId }, params.dueMs ?? now);
      return receipt;
    });
  }

  withdraw(messageId        )          {
    return this.storage.atomic(() => {
      const existing = this.storage.domain.getProactiveOutbox(messageId);
      if (!existing || existing.status !== 'pending') return false;
      this.storage.domain.settleProactiveOutbox({ messageId, status: 'cancelled' });
      this.effects.cancel('proactive_reply', messageId);
      return true;
    });
  }

  async flushDue()                  {
    return this.effects.runDueOnce('proactive_reply');
  }

          async deliverOne(messageId        )                {
    const receipt = this.storage.domain.getProactiveOutbox(messageId);
    if (!receipt || receipt.status !== 'pending') return;

    const nowIso = new Date(this.nowMs()).toISOString();
    if (receipt.expiresAt && receipt.expiresAt < nowIso) {
      this.storage.domain.settleProactiveOutbox({ messageId, status: 'expired' });
      return;
    }

    if (!this.transport) {
      throw new LaterError('No outbox delivery transport attached yet', 30_000);
    }

    // Preserve per-audience FIFO ordering: hold later messages if an earlier pending message exists
    const pendingForAudience = this.storage.domain.listPendingOutbox(receipt.roleId, receipt.audienceId);
    const earlier = pendingForAudience.find(
      (r) => r.messageId !== receipt.messageId && r.createdAt < receipt.createdAt && r.attempts < FAILURES_BEFORE_ERROR,
    );
    if (earlier) {
      throw new LaterError(`Waiting behind earlier outbox message ${earlier.messageId}`, 5000);
    }

    const outcome = await this.transport(receipt);
    if (outcome === 'waiting') {
      throw new LaterError('Target session or channel temporarily unavailable', 10_000);
    }

    const settledAt=new Date(this.nowMs()).toISOString();
    this.storage.atomic(() => {
      if (this.storage.domain.getProactiveOutbox(messageId)?.status!=='pending') return;
      this.storage.domain.settleProactiveOutbox({
        messageId,
        status: outcome==='dry_run' || outcome==='unverified' ? 'channel_ignored' : outcome,
        deliveryMode: outcome==='dry_run' || outcome==='unverified' ? outcome : outcome==='sent' ? 'external': undefined,
        deliveredAt: outcome === 'sent' ? settledAt : null,
        followupHours: this.followupHours?.(receipt.roleId, receipt.audienceId, receipt.targetSessionId),
      });
      if (outcome === 'sent') {
        // Post a non-waking receipt notice so the next active turn knows a proactive message landed
        this.storage.domain.postCrossWindowNotice({
          roleId: receipt.roleId,
          targetAudienceId: receipt.audienceId,
          targetSessionId: receipt.targetSessionId,
          coalesceKey: `proactive_delivered:${receipt.messageId}`,
          kind: 'proactive_delivered',
          summary: `你刚主动发过一条消息（${receipt.producerKind}）：${receipt.text.slice(0, 60)}`,
          payload: {
            messageId: receipt.messageId,
            producerKind: receipt.producerKind,
            deliveredAt: settledAt,
            followupTopic: receipt.followupTopic,
          },
          nowIso:settledAt,
        });
      }
    });
  }
}

                                       
                            
                                                              
                              
 

/**
 * Super-Agent Cross-Window Continuity & Coalescing Notice Bridge.
 *
 * Security invariant:
 *   - Group -> Private DM continuity is strictly UNIDIRECTIONAL.
 *   - Private DM utterances NEVER enter `cross_window_observations` (enforced both in TS & SQLite CHECK).
 *   - Only the SAME `(roleId, personId)`'s own public group topic & assistant reply are projected.
 */
export class CrossWindowBridge {
                   storage                  ;

  constructor(storage                  ) {
    this.storage = storage;
  }

  postNotice(params   
                            
                                              
                                             
                                 
                          
                             
                                               
                            
   )                       {
    return this.storage.domain.postCrossWindowNotice({
      roleId: params.roleId,
      targetAudienceId: params.targetAudienceId,
      targetSessionId: params.targetSessionId,
      coalesceKey: params.coalesceKey,
      kind: params.kind,
      summary: params.summary,
      payload: params.payload ?? {},
      nowIso: params.nowIso,
    });
  }

  drainNotices(params   
                            
                                
                               
                            
                            
   )                         {
    return this.storage.domain.drainCrossWindowNotices(params);
  }

  /**
   * Record a public-group interaction for potential 30-minute DM handoff.
   * Silently refuses non-`public_group` scopes so private secrets can never cross windows.
   */
  recordPublicGroupTurn(params   
                            
                                     
                                      
                                  
                               
                                    
                            
   )                                   {
    if (params.fieldType !== 'public_group' || !params.personId) return null;
    const cleanTopic = params.userTopic.trim();
    if (cleanTopic.length < 4) return null;
    return this.storage.domain.recordPublicGroupObservation({
      roleId: params.roleId,
      personId: params.personId,
      sourceAudienceId: params.sourceAudienceId,
      topicSummary: cleanTopic.slice(0, 160),
      assistantSummary: params.assistantReply.trim().slice(0, 160),
      occurredAt: params.nowIso,
    });
  }

  /**
   * Build a natural Group -> Private DM continuity hint when the same person switches from
   * a public group to a private DM within `lookbackMinutes` (default 30 min).
   */
  buildGroupToDmContinuityHint(params   
                            
                                     
                                         
                            
                                      
   )                              {
    // Strictly unidirectional: ONLY project into private_dm, NEVER into public_group!
    if (params.currentFieldType !== 'private_dm' || !params.personId) return null;
    const lookbackMin = Math.max(1, params.lookbackMinutes ?? 30);
    const nowMs = Date.parse(params.nowIso);
    if (!Number.isFinite(nowMs)) return null;
    const sinceIso = new Date(nowMs - lookbackMin * 60_000).toISOString();

    const obs = this.storage.domain.listRecentPublicGroupObservations({
      roleId: params.roleId,
      personId: params.personId,
      sinceIso,
      nowIso: params.nowIso,
      limit: 2,
    });
    if (obs.length === 0) return null;

    const latest = obs[0];
    const diffMin = Math.max(1, Math.round((nowMs - Date.parse(latest.occurredAt)) / 60_000));
    const lines = obs.map((o) => {
      const replyPart = o.assistantSummary ? `；你当时回的是「${o.assistantSummary.slice(0, 70)}」` : '';
      return `- 对方刚在公开群里聊到「${o.topicSummary.slice(0, 80)}」${replyPart}`;
    });
    const hintText = `[跨窗承接 · 约${diffMin}分钟前]\n${lines.join('\n')}\n（仅自然延续同一立场与上下文，不要提及其他群友发言。）`;
    return {
      hintText,
      observations: obs,
      minutesAgo: diffMin,
    };
  }
}


//# sourceURL=packages\core\src\superagent-bus.ts