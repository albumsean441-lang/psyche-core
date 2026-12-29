/**
 * Typed SQLite repositories for Super-Agent cross-session coordination,
 * 4-layer multi-role config inheritance, persistent RoleLifeState,
 * ProactiveOutbox, CrossWindowBridge, RelationshipLedger, ExpressionPatterns,
 * GroupHabits, and HarassmentStrikes.
 */

import { randomUUID } from 'node:crypto';
                                                
                                                             

                                                                                         

                                         
                                      
                            
                             
                            
                              
                             
 

                                   
                          
                       
                         
                          
                        
                               
                           
                           
                          
                                                            
                            
                                  
                                
                                 
                                      
                                         
                                         
                               
                                         
                                         
                             
 

                                   
                        
                             
                               
                       
                              
                            
                         
                         
                                    
 

                                       
                            
                          
                                           
                                          
                               
                        
                           
                               
                             
                                     
 

                                            
                         
                          
                            
                                    
                                
                                    
                              
 

                                   
             
          
               
                     
                  
              

                                                                                                    

                                     
                             
                          
                              
                                          
                                
                        
                                
                                         
                            
                             
                                      
                                    
                                        
                                          
                                        
 

                                    
                           
                          
                              
                                    
                                
                                    
                                                                     
                                        
                                     
                                      
                                      
                             
 

                                      
                          
                          
                         
                           
                         
                                                                                 
                        
                             
                             
                             
 

                                 
                             
                          
                                                   
                          
                         
                        
                                    
                                             
                             
 

                                            
                                 
                          
                              
                                   
                         
                             
                               
                                      
                                  
                             
 

                                                                                                            
                                                                                         

                                        
                           
                          
                              
                                   
                                            
                             
                                            
                            
                                   
                             
                             
 

                                                                         

                                       
                             
                          
                                     
                                
                                                         
                               
                              
                             
                                 
                                           
                              
                                  
                                         
                                      
                             
                             
 

                                
                           
                          
                              
                         
                             
                          
                              
                            
                                       
                                       
                                    
                                   
                                    
                                                   
                             
                             
 

                                      
                          
                              
                            
                                
                               
                                        
                                       
                                     
                                       
 

                                                                                   
                                                                                                  

                                       
                            
                          
                              
                             
                         
                         
                                         
                                           
                                 
                                                              
                                         
                                      
                               
                                   
                                        
                                            
                                    
                                           
                                                
                                             
                             
                                    
                             
                                      
 

                                     
                            
                             
                          
                              
                          
                           
                                     
                             
                          
                           
                              
                                 
                                    
                                        
                                           
                                                         
                                   
                               
                            
                                        
                                          
                                                  
                                                  
                                           
                                         
                                      
                                          
                                            
                                                 
                             
 

                                   
                           
                             
                          
                              
                          
                          
                            
                         
                                       
                                          
                                  
                              
                                       
                                          
                                        
                                     
                                         
                                           
                                                
                                    
                             
 

export class CompanionDomainRepo {
                   getDb                    ;
          effectSeq = 0;

  constructor(getDb                    ) {
    this.getDb = getDb;
  }

          get db()               {
    return this.getDb();
  }

  ensureRoleRow(roleId        , nowIso        )       {
    this.db.prepare(
      `INSERT OR IGNORE INTO roles(role_id, display_name, active_l0_rev, config_json, created_at, updated_at)
       VALUES (?, ?, 1, '{}', ?, ?)`,
    ).run(roleId, roleId, nowIso, nowIso);
  }

  // ---- 4-Layer Sparse Config Overrides ----

  upsertConfigLayer(params   
                                        
                              
                                
                                             
                                       
                            
   )                         {
    const blockName = params.blockName ?? 'default';
    const existing = this.getConfigLayer(params.layerKind, params.scopeKey, blockName);
    if (
      params.expectedRevision !== undefined &&
      (existing?.revision ?? 0) !== params.expectedRevision
    ) {
      throw new Error(
        `Config revision conflict on ${params.layerKind}:${params.scopeKey}:${blockName} (expected ${params.expectedRevision}, actual ${existing?.revision ?? 0})`,
      );
    }
    const nextRev = (existing?.revision ?? 0) + 1;
    const configJson = JSON.stringify(params.config);
    this.db.prepare(
      `INSERT INTO config_layer_overrides(layer_kind, scope_key, block_name, revision, config_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(layer_kind, scope_key, block_name) DO UPDATE SET
         revision = excluded.revision,
         config_json = excluded.config_json,
         updated_at = excluded.updated_at`,
    ).run(params.layerKind, params.scopeKey, blockName, nextRev, configJson, params.nowIso);

    return {
      layerKind: params.layerKind,
      scopeKey: params.scopeKey,
      blockName,
      revision: nextRev,
      configJson,
      updatedAt: params.nowIso,
    };
  }

  getConfigLayer(
    layerKind                 ,
    scopeKey        ,
    blockName = 'default',
  )                                {
    const row = this.db.prepare(
      `SELECT * FROM config_layer_overrides WHERE layer_kind = ? AND scope_key = ? AND block_name = ?`,
    ).get(layerKind, scopeKey, blockName)                                       ;
    if (!row) return null;
    return {
      layerKind: row.layer_kind                   ,
      scopeKey: String(row.scope_key),
      blockName: String(row.block_name),
      revision: Number(row.revision),
      configJson: String(row.config_json),
      updatedAt: String(row.updated_at),
    };
  }

  deleteConfigLayer(layerKind                 , scopeKey        , blockName = 'default')       {
    this.db.prepare(
      `DELETE FROM config_layer_overrides WHERE layer_kind = ? AND scope_key = ? AND block_name = ?`,
    ).run(layerKind, scopeKey, blockName);
  }

  // ---- Persistent Role Life State (Shared Cross-Session per Role) ----

  getRoleLifeState(roleId        )                          {
    const row = this.db.prepare('SELECT * FROM role_life_state WHERE role_id = ?').get(roleId)   
                               
                 ;
    if (!row) return null;
    return {
      roleId: String(row.role_id),
      joy: Number(row.joy),
      anger: Number(row.anger),
      sorrow: Number(row.sorrow),
      fear: Number(row.fear),
      baselineJoy: Number(row.baseline_joy ?? 6),
      valence: Number(row.valence),
      arousal: Number(row.arousal),
      energy: Number(row.energy),
      sleepState: String(row.sleep_state)                                  ,
      moodDesc: String(row.mood_desc ?? ''),
      conditionsJson: String(row.conditions_json ?? '[]'),
      sleepDebtMin: Number(row.sleep_debt_min ?? 0),
      interruptions: Number(row.interruptions ?? 0),
      earlyInterruptions: Number(row.early_interruptions ?? 0),
      wakeGraceUntil: row.wake_grace_until == null ? null : String(row.wake_grace_until),
      sleepStartedAt: row.sleep_started_at == null ? null : String(row.sleep_started_at),
      workload24h: Number(row.workload_24h ?? 0),
      lastReceiptRef: row.last_receipt_ref == null ? null : String(row.last_receipt_ref),
      lastActivityAt: row.last_activity_at == null ? null : String(row.last_activity_at),
      updatedAt: String(row.updated_at),
    };
  }

  upsertRoleLifeState(state                  )       {
    this.ensureRoleRow(state.roleId, state.updatedAt);
    this.db.prepare(
      `INSERT INTO role_life_state(
         role_id, joy, anger, sorrow, fear, baseline_joy, valence, arousal, energy,
         sleep_state, mood_desc, conditions_json, sleep_debt_min, interruptions,
         early_interruptions, wake_grace_until, sleep_started_at, workload_24h,
         last_receipt_ref, last_activity_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(role_id) DO UPDATE SET
         joy = excluded.joy,
         anger = excluded.anger,
         sorrow = excluded.sorrow,
         fear = excluded.fear,
         baseline_joy = excluded.baseline_joy,
         valence = excluded.valence,
         arousal = excluded.arousal,
         energy = excluded.energy,
         sleep_state = excluded.sleep_state,
         mood_desc = excluded.mood_desc,
         conditions_json = excluded.conditions_json,
         sleep_debt_min = excluded.sleep_debt_min,
         interruptions = excluded.interruptions,
         early_interruptions = excluded.early_interruptions,
         wake_grace_until = excluded.wake_grace_until,
         sleep_started_at = excluded.sleep_started_at,
         workload_24h = excluded.workload_24h,
         last_receipt_ref = excluded.last_receipt_ref,
         last_activity_at = excluded.last_activity_at,
         updated_at = excluded.updated_at`,
    ).run(
      state.roleId,
      state.joy,
      state.anger,
      state.sorrow,
      state.fear,
      state.baselineJoy,
      state.valence,
      state.arousal,
      state.energy,
      state.sleepState,
      state.moodDesc,
      state.conditionsJson,
      state.sleepDebtMin,
      state.interruptions,
      state.earlyInterruptions,
      state.wakeGraceUntil,
      state.sleepStartedAt,
      state.workload24h,
      state.lastReceiptRef,
      state.lastActivityAt,
      state.updatedAt,
    );
  }

  // ---- Durable Coalescing Effect Queue (Super-Agent Pattern) ----

  enqueueDurableEffect(params   
                          
                               
                              
                           
                            
   )                   {
    if (this.effectSeq === 0) {
      const maxRow = this.db.prepare('SELECT IFNULL(MAX(seq), 0) AS s FROM durable_effects').get()   
                        
                   ;
      this.effectSeq = Number(maxRow?.s ?? 0);
    }
    const seq = ++this.effectSeq;
    const payloadJson = JSON.stringify(params.payload);
    this.db.prepare(
      `INSERT INTO durable_effects(kind, effect_key, payload_json, seq, generation, attempts, due_at, since, last_error)
       VALUES (?, ?, ?, ?, 1, 0, ?, ?, NULL)
       ON CONFLICT(kind, effect_key) DO UPDATE SET
         payload_json = excluded.payload_json,
         generation = durable_effects.generation + 1,
         attempts = 0,
         due_at = excluded.due_at,
         last_error = NULL`,
    ).run(params.kind, params.effectKey, payloadJson, seq, params.dueAt, params.nowIso);

    const row = this.db.prepare(
      'SELECT * FROM durable_effects WHERE kind = ? AND effect_key = ?',
    ).get(params.kind, params.effectKey)                           ;
    return this.mapEffectRow(row);
  }

  listDueEffects(kind        , nowIso        , limit = 16, ordered = false)                     {
    const sql = ordered
      ? 'SELECT * FROM durable_effects WHERE kind = ? ORDER BY seq ASC LIMIT 1'
      : 'SELECT * FROM durable_effects WHERE kind = ? AND due_at <= ? ORDER BY seq ASC LIMIT ?';
    const rows = (ordered
      ? this.db.prepare(sql).all(kind)
      : this.db.prepare(sql).all(kind, nowIso, limit))                             ;
    return rows
      .map((r) => this.mapEffectRow(r))
      .filter((r) => r.dueAt <= nowIso);
  }

  completeDurableEffect(kind        , effectKey        , seq        , generation        )          {
    const res = this.db.prepare(
      'DELETE FROM durable_effects WHERE kind = ? AND effect_key = ? AND seq = ? AND generation = ?',
    ).run(kind, effectKey, seq, generation);
    return Number(res.changes) > 0;
  }

  rescheduleDurableEffect(params   
                          
                               
                         
                                
                               
                                        
                                          
   )          {
    const res = params.incrementAttempts
      ? this.db.prepare(
          `UPDATE durable_effects
           SET attempts = attempts + 1, due_at = ?, last_error = ?
           WHERE kind = ? AND effect_key = ? AND seq = ? AND generation = ?`,
        ).run(
          params.nextDueAt,
          params.errorMessage ? params.errorMessage.slice(0, 1000) : null,
          params.kind,
          params.effectKey,
          params.seq,
          params.generation,
        )
      : this.db.prepare(
          `UPDATE durable_effects
           SET due_at = ?
           WHERE kind = ? AND effect_key = ? AND seq = ? AND generation = ?`,
        ).run(params.nextDueAt, params.kind, params.effectKey, params.seq, params.generation);
    return Number(res.changes) > 0;
  }

  cancelDurableEffect(kind        , effectKey        )       {
    this.db.prepare('DELETE FROM durable_effects WHERE kind = ? AND effect_key = ?').run(kind, effectKey);
  }

  countPendingEffects(kind         )         {
    const row = (kind
      ? this.db.prepare('SELECT COUNT(*) AS c FROM durable_effects WHERE kind = ?').get(kind)
      : this.db.prepare('SELECT COUNT(*) AS c FROM durable_effects').get())                              ;
    return Number(row?.c ?? 0);
  }

          mapEffectRow(row                         )                   {
    return {
      kind: String(row.kind),
      effectKey: String(row.effect_key),
      payloadJson: String(row.payload_json),
      seq: Number(row.seq ?? 0),
      generation: Number(row.generation ?? 1),
      attempts: Number(row.attempts ?? 0),
      dueAt: String(row.due_at),
      since: String(row.since ?? row.due_at),
      lastError: row.last_error == null ? null : String(row.last_error),
    };
  }

  // ---- Super-Agent Coalescing Cross-Window Notices ----

  postCrossWindowNotice(params   
                            
                                              
                                             
                                 
                          
                             
                                              
                            
   )                       {
    const audience = params.targetAudienceId ?? null;
    const session = params.targetSessionId ?? null;
    const payloadJson = JSON.stringify(params.payload);

    // Coalesce with any unconsumed notice sharing the exact target + coalesce_key
    const existing = this.db.prepare(
      `SELECT notice_id FROM cross_window_notices
       WHERE role_id = ?
         AND COALESCE(target_audience_id, '') = ?
         AND COALESCE(target_session_id, '') = ?
         AND coalesce_key = ?
         AND consumed_at IS NULL
       LIMIT 1`,
    ).get(params.roleId, audience ?? '', session ?? '', params.coalesceKey)                                      ;

    if (existing?.notice_id) {
      this.db.prepare(
        `UPDATE cross_window_notices
         SET kind = ?, summary = ?, payload_json = ?, created_at = ?
         WHERE notice_id = ?`,
      ).run(params.kind, params.summary, payloadJson, params.nowIso, existing.notice_id);
      return {
        noticeId: existing.notice_id,
        roleId: params.roleId,
        targetAudienceId: audience,
        targetSessionId: session,
        coalesceKey: params.coalesceKey,
        kind: params.kind,
        summary: params.summary,
        payloadJson,
        createdAt: params.nowIso,
        consumedAt: null,
      };
    }

    const noticeId = `ntc_${randomUUID().slice(0, 12)}`;
    this.db.prepare(
      `INSERT INTO cross_window_notices(
         notice_id, role_id, target_audience_id, target_session_id,
         coalesce_key, kind, summary, payload_json, created_at, consumed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(noticeId, params.roleId, audience, session, params.coalesceKey, params.kind, params.summary, payloadJson, params.nowIso);

    return {
      noticeId,
      roleId: params.roleId,
      targetAudienceId: audience,
      targetSessionId: session,
      coalesceKey: params.coalesceKey,
      kind: params.kind,
      summary: params.summary,
      payloadJson,
      createdAt: params.nowIso,
      consumedAt: null,
    };
  }

  drainCrossWindowNotices(params   
                            
                                
                               
                            
                            
   )                         {
    const limit = Math.max(1, params.limit ?? 12);
    const rows = this.db.prepare(
      `SELECT * FROM cross_window_notices
       WHERE role_id = ?
         AND consumed_at IS NULL
         AND (
           (target_session_id IS NOT NULL AND target_session_id = ?)
           OR (target_session_id IS NULL AND target_audience_id IS NOT NULL AND target_audience_id = ?)
           OR (target_session_id IS NULL AND target_audience_id IS NULL)
         )
       ORDER BY created_at ASC
       LIMIT ?`,
    ).all(params.roleId, params.sessionId, params.audienceId, limit)                             ;

    if (rows.length === 0) return [];
    const ids = rows.map((r) => String(r.notice_id));
    const placeholders = ids.map(() => '?').join(',');
    this.db.prepare(
      `UPDATE cross_window_notices SET consumed_at = ? WHERE notice_id IN (${placeholders})`,
    ).run(params.nowIso, ...ids);

    return rows.map((r) => ({
      noticeId: String(r.notice_id),
      roleId: String(r.role_id),
      targetAudienceId: r.target_audience_id == null ? null : String(r.target_audience_id),
      targetSessionId: r.target_session_id == null ? null : String(r.target_session_id),
      coalesceKey: String(r.coalesce_key),
      kind: String(r.kind),
      summary: String(r.summary),
      payloadJson: String(r.payload_json),
      createdAt: String(r.created_at),
      consumedAt: params.nowIso,
    }));
  }

  // ---- Unidirectional Public Group -> Private DM Continuity Observations ----

  recordPublicGroupObservation(params   
                            
                              
                                      
                                  
                                      
                                
   )                            {
    const obsId = `cwo_${randomUUID().slice(0, 12)}`;
    this.db.prepare(
      `INSERT INTO cross_window_observations(
         obs_id, role_id, person_id, source_audience_id, source_field_type,
         topic_summary, assistant_summary, occurred_at
       ) VALUES (?, ?, ?, ?, 'public_group', ?, ?, ?)`,
    ).run(
      obsId,
      params.roleId,
      params.personId,
      params.sourceAudienceId,
      params.topicSummary.slice(0, 240),
      params.assistantSummary.slice(0, 240),
      params.occurredAt,
    );
    return {
      obsId,
      roleId: params.roleId,
      personId: params.personId,
      sourceAudienceId: params.sourceAudienceId,
      topicSummary: params.topicSummary.slice(0, 240),
      assistantSummary: params.assistantSummary.slice(0, 240),
      occurredAt: params.occurredAt,
    };
  }

  listRecentPublicGroupObservations(params   
                            
                              
                              
                            
                            
   )                              {
    const rows = this.db.prepare(
      `SELECT * FROM cross_window_observations
       WHERE role_id = ?
         AND person_id = ?
         AND source_field_type = 'public_group'
         AND occurred_at >= ?
         AND occurred_at <= ?
       ORDER BY occurred_at DESC
       LIMIT ?`,
    ).all(params.roleId, params.personId, params.sinceIso, params.nowIso, Math.max(1, params.limit ?? 3))           
             
             
       ;
    return rows.map((r) => ({
      obsId: String(r.obs_id),
      roleId: String(r.role_id),
      personId: String(r.person_id),
      sourceAudienceId: String(r.source_audience_id),
      topicSummary: String(r.topic_summary),
      assistantSummary: String(r.assistant_summary),
      occurredAt: String(r.occurred_at),
    }));
  }

  // ---- Proactive Outbox & Followup Review Lifecycle ----

  enqueueProactiveOutbox(params   
                                
                            
                                
                                             
                                  
                          
                                                
                               
                                       
                                           
   )                     {
    const messageId = params.messageId ?? `out_${randomUUID().slice(0, 12)}`;
    const metadata = {...params.metadata};
    delete metadata.deliveryMode; // Only settlement can attest to the transport outcome.
    const metadataJson = JSON.stringify(metadata);
    this.db.prepare(
      `INSERT OR IGNORE INTO proactive_outbox(
         message_id, role_id, audience_id, target_session_id, producer_kind, text,
         metadata_json, status, attempts, created_at, expires_at, followup_status, followup_topic
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, 'none', ?)`,
    ).run(
      messageId,
      params.roleId,
      params.audienceId,
      params.targetSessionId ?? null,
      params.producerKind,
      params.text,
      metadataJson,
      params.createdAt,
      params.expiresAt ?? null,
      params.followupTopic ?? null,
    );
    return this.getProactiveOutbox(messageId) ;
  }

  getProactiveOutbox(messageId        )                            {
    const row = this.db.prepare('SELECT * FROM proactive_outbox WHERE message_id = ?').get(messageId)   
                               
                 ;
    return row ? this.mapOutboxRow(row) : null;
  }

  listPendingOutbox(roleId         , audienceId         )                       {
    let sql = `SELECT * FROM proactive_outbox WHERE status = 'pending'`;
    const args            = [];
    if (roleId) {
      sql += ' AND role_id = ?';
      args.push(roleId);
    }
    if (audienceId) {
      sql += ' AND audience_id = ?';
      args.push(audienceId);
    }
    sql += ' ORDER BY created_at ASC';
    const rows = this.db.prepare(sql).all(...(args            ))                             ;
    return rows.map((r) => this.mapOutboxRow(r));
  }

  settleProactiveOutbox(params   
                               
                                                               
                                                                  
                                         
                                    
   )                            {
    const cur = this.getProactiveOutbox(params.messageId);
    if (!cur || cur.status !== 'pending') return cur;
    const deliveredAt = params.status === 'sent' ? (params.deliveredAt ?? new Date().toISOString()) : cur.deliveredAt;
    const hasFollowup = params.status === 'sent' && Boolean(cur.followupTopic);
    const followupHours = params.followupHours ?? 48;
    const followupDueAt =
      hasFollowup && deliveredAt
        ? new Date(Date.parse(deliveredAt) + followupHours * 3600_000).toISOString()
        : null;
    const followupStatus                 = hasFollowup ? 'awaiting_reply' : cur.followupStatus;

    this.db.prepare(
      `UPDATE proactive_outbox
       SET status = ?,
           attempts = attempts + 1,
           delivered_at = ?,
           followup_due_at = COALESCE(?, followup_due_at),
           followup_status = ?,
           metadata_json = CASE WHEN ? IS NOT NULL AND json_valid(metadata_json)
             THEN json_set(metadata_json,'$.deliveryMode',?) ELSE metadata_json END
       WHERE message_id = ? AND status='pending'`,
    ).run(params.status, deliveredAt, followupDueAt, followupStatus,
      params.deliveryMode??null,params.deliveryMode??null,params.messageId);
    if (params.status==='sent' && params.deliveryMode==='external') {
      this.db.prepare(`UPDATE proactive_audit SET delivered_at=?
        WHERE role_id=? AND audience_id=? AND producer_kind=? AND draft_text=? AND mode='auto'
          AND judge_decision IN ('send','rewrite') AND delivered_at IS NULL
          AND audit_id=(SELECT CASE WHEN json_valid(metadata_json) THEN json_extract(metadata_json,'$.auditId') END
            FROM proactive_outbox WHERE message_id=? AND status='sent')
          AND 1=(SELECT count(*) FROM proactive_outbox o WHERE o.role_id=? AND o.audience_id=?
            AND CASE WHEN json_valid(o.metadata_json) THEN json_extract(o.metadata_json,'$.auditId') END=proactive_audit.audit_id)`)
        .run(deliveredAt,cur.roleId,cur.audienceId,cur.producerKind,cur.text,cur.messageId,cur.roleId,cur.audienceId);
    }
    return this.getProactiveOutbox(params.messageId);
  }

  /**
   * When the user sends their first reply within 48h after a delivered proactive thread,
   * transition `awaiting_reply -> followup_review` so the same turn's LLM semantically evaluates it.
   */
  matchFollowups(role        , audience        , now        , session        ,
    groupSpeaker               , matches                            )                       {
    this.db.prepare("UPDATE proactive_outbox SET followup_status='expired' WHERE role_id=? AND audience_id=? " +
      "AND followup_status IN ('awaiting_reply','followup_review') AND julianday(followup_due_at)<julianday(?)")
      .run(role,audience,now);
    const rows = this.db.prepare("SELECT * FROM proactive_outbox WHERE role_id=? AND audience_id=? " +
      "AND status='sent' AND followup_status IN ('awaiting_reply','followup_review') " +
      "AND (target_session_id IS NULL OR target_session_id=?) ORDER BY delivered_at DESC LIMIT 10")
      .all(role,audience,session).map(row => this.mapOutboxRow(row));
    const hits = rows.filter(row => {
      if (groupSpeaker !== null) {
        try { if (!groupSpeaker || JSON.parse(row.metadataJson).personId !== groupSpeaker) return false; }
        catch { return false; }
      }
      return !!row.followupTopic && matches(row.followupTopic);
    }).slice(0,3);
    for (const row of hits) this.db.prepare("UPDATE proactive_outbox SET followup_status='followup_review' WHERE message_id=?").run(row.messageId);
    return hits;
  }

  markFollowupReviewOnUserReply(roleId        , audienceId        , nowIso        )                       {
    // First expire any overdue awaiting_reply items
    this.db.prepare(
      `UPDATE proactive_outbox
       SET followup_status = 'expired'
       WHERE role_id = ? AND audience_id = ? AND followup_status = 'awaiting_reply'
         AND followup_due_at IS NOT NULL AND followup_due_at < ?`,
    ).run(roleId, audienceId, nowIso);

    const rows = this.db.prepare(
      `SELECT * FROM proactive_outbox
       WHERE role_id = ? AND audience_id = ? AND status = 'sent'
         AND followup_status = 'awaiting_reply'
         AND (followup_due_at IS NULL OR followup_due_at >= ?)
       ORDER BY delivered_at DESC
       LIMIT 3`,
    ).all(roleId, audienceId, nowIso)                             ;

    if (rows.length === 0) return [];
    const ids = rows.map((r) => String(r.message_id));
    const placeholders = ids.map(() => '?').join(',');
    this.db.prepare(
      `UPDATE proactive_outbox SET followup_status = 'followup_review' WHERE message_id IN (${placeholders})`,
    ).run(...ids);

    return rows.map((r) => ({ ...this.mapOutboxRow(r), followupStatus: 'followup_review'          }));
  }

  listFollowupReviews(roleId        , audienceId        )                       {
    const rows = this.db.prepare(
      `SELECT * FROM proactive_outbox
       WHERE role_id = ? AND audience_id = ? AND followup_status = 'followup_review'
       ORDER BY delivered_at DESC
       LIMIT 5`,
    ).all(roleId, audienceId)                             ;
    return rows.map((r) => this.mapOutboxRow(r));
  }

  resolveFollowupReview(messageId        , status                         = 'resolved')       {
    this.db.prepare(
      `UPDATE proactive_outbox SET followup_status = ? WHERE message_id = ?`,
    ).run(status, messageId);
  }

  listRecentSentProactive(roleId        , audienceId        , limit = 10)                       {
    const rows = this.db.prepare(
      `SELECT * FROM proactive_outbox
       WHERE role_id = ? AND audience_id = ? AND status = 'sent'
       ORDER BY delivered_at DESC
       LIMIT ?`,
    ).all(roleId, audienceId, limit)                             ;
    return rows.map((r) => this.mapOutboxRow(r));
  }

          mapOutboxRow(row                         )                     {
    return {
      messageId: String(row.message_id),
      roleId: String(row.role_id),
      audienceId: String(row.audience_id),
      targetSessionId: row.target_session_id == null ? null : String(row.target_session_id),
      producerKind: String(row.producer_kind),
      text: String(row.text),
      metadataJson: String(row.metadata_json ?? '{}'),
      status: String(row.status)                         ,
      attempts: Number(row.attempts ?? 0),
      createdAt: String(row.created_at),
      deliveredAt: row.delivered_at == null ? null : String(row.delivered_at),
      expiresAt: row.expires_at == null ? null : String(row.expires_at),
      followupDueAt: row.followup_due_at == null ? null : String(row.followup_due_at),
      followupStatus: String(row.followup_status ?? 'none')                  ,
      followupTopic: row.followup_topic == null ? null : String(row.followup_topic),
    };
  }

  recordProactiveAudit(row                   )       {
    this.db.prepare(
      `INSERT INTO proactive_audit(
         audit_id, role_id, audience_id, mode, producer_kind, draft_text,
         judge_decision, judge_category, judge_score, judge_reason, delivered_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.auditId,
      row.roleId,
      row.audienceId,
      row.mode,
      row.producerKind,
      row.draftText,
      row.judgeDecision,
      row.judgeCategory,
      row.judgeScore,
      row.judgeReason,
      row.deliveredAt,
      row.createdAt,
    );
  }

  listRecentProactiveAudits(roleId        , audienceId        , limit = 20)                      {
    const rows = this.db.prepare(
      `SELECT * FROM proactive_audit
       WHERE role_id = ? AND audience_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    ).all(roleId, audienceId, limit)                             ;
    return rows.map((r) => ({
      auditId: String(r.audit_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      mode: String(r.mode)                      ,
      producerKind: String(r.producer_kind),
      draftText: r.draft_text == null ? null : String(r.draft_text),
      judgeDecision: String(r.judge_decision)                                      ,
      judgeCategory: r.judge_category == null ? null : String(r.judge_category),
      judgeScore: r.judge_score == null ? null : Number(r.judge_score),
      judgeReason: r.judge_reason == null ? null : String(r.judge_reason),
      deliveredAt: r.delivered_at == null ? null : String(r.delivered_at),
      createdAt: String(r.created_at),
    }));
  }

  // ---- Role Calendar / Agenda ----

  upsertCalendarItem(item                     )       {
    this.db.prepare(
      `INSERT INTO role_calendar(item_id, role_id, title, start_at, end_at, status, kind, notes_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET
         title = excluded.title,
         start_at = excluded.start_at,
         end_at = excluded.end_at,
         status = excluded.status,
         kind = excluded.kind,
         notes_json = excluded.notes_json,
         updated_at = excluded.updated_at`,
    ).run(
      item.itemId,
      item.roleId,
      item.title,
      item.startAt,
      item.endAt,
      item.status,
      item.kind,
      item.notesJson,
      item.createdAt,
      item.updatedAt,
    );
  }

  listActiveCalendarWindows(roleId        , atIso        )                        {
    const rows = this.db.prepare(
      `SELECT * FROM role_calendar
       WHERE role_id = ?
         AND status IN ('accepted', 'active')
         AND start_at <= ?
         AND end_at >= ?
       ORDER BY start_at ASC`,
    ).all(roleId, atIso, atIso)                             ;
    return rows.map((r) => this.mapCalendarRow(r));
  }

  listCalendarItems(roleId        , limit = 20)                        {
    const rows = this.db.prepare(
      `SELECT * FROM role_calendar WHERE role_id = ? ORDER BY start_at ASC LIMIT ?`,
    ).all(roleId, limit)                             ;
    return rows.map((r) => this.mapCalendarRow(r));
  }

          mapCalendarRow(r                         )                      {
    return {
      itemId: String(r.item_id),
      roleId: String(r.role_id),
      title: String(r.title),
      startAt: String(r.start_at),
      endAt: String(r.end_at),
      status: String(r.status)                                 ,
      kind: String(r.kind),
      notesJson: String(r.notes_json ?? '{}'),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ---- Role Journals (Diary / Dream / Self-Review) & Anniversaries ----

  insertRoleJournal(row                )       {
    this.db.prepare(
      `INSERT INTO role_journals(journal_id, role_id, kind, day_key, title, body, mood_snapshot_json, pushed_memory_handle, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.journalId,
      row.roleId,
      row.kind,
      row.dayKey,
      row.title,
      row.body,
      row.moodSnapshotJson,
      row.pushedMemoryHandle,
      row.createdAt,
    );
  }

  listRoleJournals(roleId        , kind                         , limit = 10)                   {
    const rows = (kind
      ? this.db.prepare(
          'SELECT * FROM role_journals WHERE role_id = ? AND kind = ? ORDER BY created_at DESC LIMIT ?',
        ).all(roleId, kind, limit)
      : this.db.prepare(
          'SELECT * FROM role_journals WHERE role_id = ? ORDER BY created_at DESC LIMIT ?',
        ).all(roleId, limit))                             ;
    return rows.map((r) => ({
      journalId: String(r.journal_id),
      roleId: String(r.role_id),
      kind: String(r.kind)                          ,
      dayKey: String(r.day_key),
      title: String(r.title),
      body: String(r.body),
      moodSnapshotJson: String(r.mood_snapshot_json ?? '{}'),
      pushedMemoryHandle: r.pushed_memory_handle == null ? null : String(r.pushed_memory_handle),
      createdAt: String(r.created_at),
    }));
  }

  upsertAnniversary(row                           )       {
    this.db.prepare(
      `INSERT INTO interaction_anniversaries(
         anniversary_id, role_id, audience_id, person_id, title, event_date,
         source_quote, source_mem_id, auto_extracted, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(role_id, audience_id, title, event_date) DO UPDATE SET
         source_quote = CASE WHEN length(excluded.source_quote) > 0 THEN excluded.source_quote ELSE interaction_anniversaries.source_quote END,
         source_mem_id = COALESCE(excluded.source_mem_id, interaction_anniversaries.source_mem_id)`,
    ).run(
      row.anniversaryId,
      row.roleId,
      row.audienceId,
      row.personId,
      row.title,
      row.eventDate,
      row.sourceQuote,
      row.sourceMemId,
      row.autoExtracted ? 1 : 0,
      row.createdAt,
    );
  }

  listAnniversaries(roleId        , audienceId        )                              {
    const rows = this.db.prepare(
      `SELECT * FROM interaction_anniversaries
       WHERE role_id = ? AND audience_id = ?
       ORDER BY event_date ASC`,
    ).all(roleId, audienceId)                             ;
    return rows.map((r) => ({
      anniversaryId: String(r.anniversary_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      personId: r.person_id == null ? null : String(r.person_id),
      title: String(r.title),
      eventDate: String(r.event_date),
      sourceQuote: String(r.source_quote ?? ''),
      sourceMemId: r.source_mem_id == null ? null : String(r.source_mem_id),
      autoExtracted: Number(r.auto_extracted) === 1,
      createdAt: String(r.created_at),
    }));
  }

  // ---- Relationship Ledger & Preferred-Address Lock ----

  upsertRelationshipEntry(row                       )       {
    this.db.prepare(
      `INSERT INTO relationship_ledger(
         entry_id, role_id, audience_id, person_id, field_kind, value_text,
         status, revision, provenance_quote, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(entry_id) DO UPDATE SET
         value_text = excluded.value_text,
         status = excluded.status,
         revision = relationship_ledger.revision + 1,
         provenance_quote = excluded.provenance_quote,
         updated_at = excluded.updated_at`,
    ).run(
      row.entryId,
      row.roleId,
      row.audienceId,
      row.personId,
      row.fieldKind,
      row.valueText,
      row.status,
      row.revision,
      row.provenanceQuote,
      row.createdAt,
      row.updatedAt,
    );
  }

  listRelationshipEntries(
    roleId        ,
    audienceId        ,
    statuses                                      ,
  )                          {
    let sql = 'SELECT * FROM relationship_ledger WHERE role_id = ? AND audience_id = ?';
    const args            = [roleId, audienceId];
    if (statuses && statuses.length > 0) {
      sql += ` AND status IN (${statuses.map(() => '?').join(',')})`;
      args.push(...statuses);
    }
    sql += ' ORDER BY updated_at DESC';
    const rows = this.db.prepare(sql).all(...(args            ))                             ;
    return rows.map((r) => ({
      entryId: String(r.entry_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      personId: r.person_id == null ? null : String(r.person_id),
      fieldKind: String(r.field_kind)                         ,
      valueText: String(r.value_text),
      status: String(r.status)                            ,
      revision: Number(r.revision),
      provenanceQuote: String(r.provenance_quote ?? ''),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  // ---- Expression Patterns (Adoption Gate + 336h Decay Rotation) ----

  upsertExpressionPattern(row                      )       {
    this.db.prepare(
      `INSERT INTO expression_patterns(
         pattern_id, role_id, audience_id, field_type, category, pattern_text,
         usage_guide, avoid_when, evidence_quote, status, confidence,
         injection_count, last_injected_at, rotation_decay_hours, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(pattern_id) DO UPDATE SET
         pattern_text = excluded.pattern_text,
         usage_guide = excluded.usage_guide,
         avoid_when = excluded.avoid_when,
         status = excluded.status,
         confidence = excluded.confidence,
         rotation_decay_hours = excluded.rotation_decay_hours,
         updated_at = excluded.updated_at`,
    ).run(
      row.patternId,
      row.roleId,
      row.audienceId,
      row.fieldType,
      row.category,
      row.patternText,
      row.usageGuide,
      row.avoidWhen,
      row.evidenceQuote,
      row.status,
      row.confidence,
      row.injectionCount,
      row.lastInjectedAt,
      row.rotationDecayHours,
      row.createdAt,
      row.updatedAt,
    );
  }

  listExpressionPatterns(params   
                            
                                        
                                   
                                                           
   )                         {
    let sql = 'SELECT * FROM expression_patterns WHERE role_id = ?';
    const args            = [params.roleId];
    if (params.audienceId !== undefined) {
      sql += ' AND (audience_id IS NULL OR audience_id = ?)';
      args.push(params.audienceId);
    }
    if (params.fieldType) {
      sql += ' AND field_type = ?';
      args.push(params.fieldType);
    }
    if (params.statuses && params.statuses.length > 0) {
      sql += ` AND status IN (${params.statuses.map(() => '?').join(',')})`;
      args.push(...params.statuses);
    }
    sql += ' ORDER BY confidence DESC, updated_at DESC';
    const rows = this.db.prepare(sql).all(...(args            ))                             ;
    return rows.map((r) => ({
      patternId: String(r.pattern_id),
      roleId: String(r.role_id),
      audienceId: r.audience_id == null ? null : String(r.audience_id),
      fieldType: String(r.field_type)             ,
      category: String(r.category)                                    ,
      patternText: String(r.pattern_text),
      usageGuide: String(r.usage_guide ?? ''),
      avoidWhen: String(r.avoid_when ?? ''),
      evidenceQuote: String(r.evidence_quote ?? ''),
      status: String(r.status)                           ,
      confidence: Number(r.confidence),
      injectionCount: Number(r.injection_count),
      lastInjectedAt: r.last_injected_at == null ? null : String(r.last_injected_at),
      rotationDecayHours: Number(r.rotation_decay_hours ?? 336),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  recordExpressionPatternInjection(patternId        , nowIso        )       {
    this.db.prepare(
      `UPDATE expression_patterns
       SET injection_count = injection_count + 1,
           last_injected_at = ?,
           updated_at = ?
       WHERE pattern_id = ?`,
    ).run(nowIso, nowIso, patternId);
  }

  // ---- Group Social Habits ----

  upsertGroupHabit(row               )       {
    this.db.prepare(
      `INSERT INTO group_habits(
         habit_id, role_id, audience_id, label, situation, action, boundaries,
         cues_json, evidence_handles_json, member_handle,
         positive_receipts, neutral_receipts, negative_receipts, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(habit_id) DO UPDATE SET
         label = excluded.label,
         situation = excluded.situation,
         action = excluded.action,
         boundaries = excluded.boundaries,
         cues_json = excluded.cues_json,
         evidence_handles_json = excluded.evidence_handles_json,
         status = excluded.status,
         updated_at = excluded.updated_at`,
    ).run(
      row.habitId,
      row.roleId,
      row.audienceId,
      row.label,
      row.situation,
      row.action,
      row.boundaries,
      row.cuesJson,
      row.evidenceHandlesJson,
      row.memberHandle,
      row.positiveReceipts,
      row.neutralReceipts,
      row.negativeReceipts,
      row.status,
      row.createdAt,
      row.updatedAt,
    );
  }

  listGroupHabits(roleId        , audienceId        , activeOnly = true)                  {
    const sql = activeOnly
      ? `SELECT * FROM group_habits WHERE role_id = ? AND audience_id = ? AND status = 'ACTIVE' ORDER BY updated_at DESC`
      : `SELECT * FROM group_habits WHERE role_id = ? AND audience_id = ? ORDER BY updated_at DESC`;
    const rows = this.db.prepare(sql).all(roleId, audienceId)                             ;
    return rows.map((r) => ({
      habitId: String(r.habit_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      label: String(r.label),
      situation: String(r.situation),
      action: String(r.action),
      boundaries: String(r.boundaries ?? ''),
      cuesJson: String(r.cues_json ?? '[]'),
      evidenceHandlesJson: String(r.evidence_handles_json ?? '[]'),
      memberHandle: r.member_handle == null ? null : String(r.member_handle),
      positiveReceipts: Number(r.positive_receipts ?? 0),
      neutralReceipts: Number(r.neutral_receipts ?? 0),
      negativeReceipts: Number(r.negative_receipts ?? 0),
      status: String(r.status)                           ,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  recordGroupHabitFeedback(
    habitId        ,
    outcome                                     ,
    nowIso        ,
  )       {
    // Explicit rule: silence/no-reply is recorded as neutral, NEVER positive ("没有回应不算喜欢")
    const col =
      outcome === 'positive'
        ? 'positive_receipts'
        : outcome === 'negative'
          ? 'negative_receipts'
          : 'neutral_receipts';
    this.db.prepare(
      `UPDATE group_habits SET ${col} = ${col} + 1, updated_at = ? WHERE habit_id = ?`,
    ).run(nowIso, habitId);
  }

  // ---- Harassment Strike Ladder ----

  getHarassmentStrike(roleId        , audienceId        , personId        )                             {
    const r = this.db.prepare(
      `SELECT * FROM harassment_strikes WHERE role_id = ? AND audience_id = ? AND person_id = ?`,
    ).get(roleId, audienceId, personId)                                       ;
    if (!r) return null;
    return {
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      personId: String(r.person_id),
      strikePoints: Number(r.strike_points ?? 0),
      strikeCount: Number(r.strike_count ?? 0),
      cooldownUntil: r.cooldown_until == null ? null : String(r.cooldown_until),
      blockedUntil: r.blocked_until == null ? null : String(r.blocked_until),
      lastReason: r.last_reason == null ? null : String(r.last_reason),
      lastStrikeAt: r.last_strike_at == null ? null : String(r.last_strike_at),
    };
  }

  upsertHarassmentStrike(row                     )       {
    this.db.prepare(
      `INSERT INTO harassment_strikes(
         role_id, audience_id, person_id, strike_points, strike_count,
         cooldown_until, blocked_until, last_reason, last_strike_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(role_id, audience_id, person_id) DO UPDATE SET
         strike_points = excluded.strike_points,
         strike_count = excluded.strike_count,
         cooldown_until = excluded.cooldown_until,
         blocked_until = excluded.blocked_until,
         last_reason = excluded.last_reason,
         last_strike_at = excluded.last_strike_at`,
    ).run(
      row.roleId,
      row.audienceId,
      row.personId,
      row.strikePoints,
      row.strikeCount,
      row.cooldownUntil,
      row.blockedUntil,
      row.lastReason,
      row.lastStrikeAt,
    );
  }

  // ---- Lightweight Engineering Tickets ----

  insertEngineeringTicket(row                      )       {
    this.db.prepare(
      `INSERT INTO engineering_tickets(
         ticket_id, role_id, audience_id, session_id, title, brief, task_kind, status,
         worker_profile, reasoning_effort, attach_billion_context, notify_proactively,
         progress_pct, progress_summary, result_summary, result_artifact_ref, error_text,
         worker_duration_ms, worker_reasoning_tokens, worker_output_tokens,
         created_at, started_at, updated_at, completed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      row.ticketId,
      row.roleId,
      row.audienceId,
      row.sessionId,
      row.title,
      row.brief,
      row.taskKind,
      row.status,
      row.workerProfile,
      row.reasoningEffort,
      row.attachBillionContext ? 1 : 0,
      row.notifyProactively ? 1 : 0,
      row.progressPct,
      row.progressSummary,
      row.resultSummary,
      row.resultArtifactRef,
      row.errorText,
      row.workerDurationMs,
      row.workerReasoningTokens,
      row.workerOutputTokens,
      row.createdAt,
      row.startedAt,
      row.updatedAt,
      row.completedAt,
    );
  }

  getEngineeringTicket(ticketId        )                              {
    const r = this.db.prepare('SELECT * FROM engineering_tickets WHERE ticket_id = ?').get(ticketId)   
                               
                 ;
    return r ? this.mapTicketRow(r) : null;
  }

  updateEngineeringTicket(
    ticketId        ,
    patch   
                                                
                                    
                                        
                                             
                                                 
                                         
                                                
                                                     
                                                  
                                         
                                           
                                 
     ,
  )                              {
    const existing = this.getEngineeringTicket(ticketId);
    if (!existing) return null;
    const next                       = {
      ...existing,
      status: patch.status ?? existing.status,
      progressPct: patch.progressPct !== undefined ? Math.max(0, Math.min(100, Math.round(patch.progressPct))) : existing.progressPct,
      progressSummary: patch.progressSummary !== undefined ? patch.progressSummary : existing.progressSummary,
      resultSummary: patch.resultSummary !== undefined ? patch.resultSummary : existing.resultSummary,
      resultArtifactRef: patch.resultArtifactRef !== undefined ? patch.resultArtifactRef : existing.resultArtifactRef,
      errorText: patch.errorText !== undefined ? patch.errorText : existing.errorText,
      workerDurationMs: patch.workerDurationMs !== undefined ? patch.workerDurationMs : existing.workerDurationMs,
      workerReasoningTokens:
        patch.workerReasoningTokens !== undefined ? patch.workerReasoningTokens : existing.workerReasoningTokens,
      workerOutputTokens:
        patch.workerOutputTokens !== undefined ? patch.workerOutputTokens : existing.workerOutputTokens,
      startedAt: patch.startedAt !== undefined ? patch.startedAt : existing.startedAt,
      completedAt: patch.completedAt !== undefined ? patch.completedAt : existing.completedAt,
      updatedAt: patch.updatedAt,
    };
    this.db.prepare(
      `UPDATE engineering_tickets
       SET status = ?, progress_pct = ?, progress_summary = ?,
           result_summary = ?, result_artifact_ref = ?, error_text = ?,
           worker_duration_ms = ?, worker_reasoning_tokens = ?, worker_output_tokens = ?,
           started_at = ?, completed_at = ?, updated_at = ?
       WHERE ticket_id = ?`,
    ).run(
      next.status,
      next.progressPct,
      next.progressSummary,
      next.resultSummary,
      next.resultArtifactRef,
      next.errorText,
      next.workerDurationMs,
      next.workerReasoningTokens,
      next.workerOutputTokens,
      next.startedAt,
      next.completedAt,
      next.updatedAt,
      ticketId,
    );
    return next;
  }

  listEngineeringTickets(params   
                            
                                 
                                                           
                            
   )                         {
    let sql = 'SELECT * FROM engineering_tickets WHERE role_id = ?';
    const args            = [params.roleId];
    if (params.audienceId) {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    if (params.statuses && params.statuses.length > 0) {
      sql += ` AND status IN (${params.statuses.map(() => '?').join(',')})`;
      args.push(...params.statuses);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    args.push(Math.max(1, params.limit ?? 20));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapTicketRow(r));
  }

          mapTicketRow(r                         )                       {
    return {
      ticketId: String(r.ticket_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      sessionId: String(r.session_id),
      title: String(r.title),
      brief: String(r.brief),
      taskKind: String(r.task_kind)                       ,
      status: String(r.status)                           ,
      workerProfile: String(r.worker_profile ?? 'companion-worker'),
      reasoningEffort: String(r.reasoning_effort ?? 'high')                                           ,
      attachBillionContext: Number(r.attach_billion_context ?? 1) === 1,
      notifyProactively: Number(r.notify_proactively ?? 0) === 1,
      progressPct: Number(r.progress_pct ?? 0),
      progressSummary: String(r.progress_summary ?? ''),
      resultSummary: r.result_summary == null ? null : String(r.result_summary),
      resultArtifactRef: r.result_artifact_ref == null ? null : String(r.result_artifact_ref),
      errorText: r.error_text == null ? null : String(r.error_text),
      workerDurationMs: r.worker_duration_ms == null ? null : Number(r.worker_duration_ms),
      workerReasoningTokens: r.worker_reasoning_tokens == null ? null : Number(r.worker_reasoning_tokens),
      workerOutputTokens: r.worker_output_tokens == null ? null : Number(r.worker_output_tokens),
      createdAt: String(r.created_at),
      startedAt: r.started_at == null ? null : String(r.started_at),
      updatedAt: String(r.updated_at),
      completedAt: r.completed_at == null ? null : String(r.completed_at),
    };
  }

  // ---- Turn Telemetry (DecisionGate & Background Worker Metrics) ----

  recordTurnTelemetry(input                    )         {
    const traceId = input.traceId ?? `tel_${randomUUID().slice(0, 14)}`;
    this.db.prepare(
      `INSERT INTO turn_telemetry(
         trace_id, session_id, role_id, audience_id, turn_no, step_no, theta_hash,
         provider, model, l0_hash, tools_hash,
         prompt_tokens, cache_read_tokens,
         output_tokens, reasoning_tokens, usage_source, total_ms,
         l3_emitted, l3_bytes, l3_skip_reason, cue_handles_json,
         style_metrics_json, sidecar_trace_json,
         decision_backend, decision_score, decision_ms,
         worker_ticket_id, worker_duration_ms, worker_reasoning_tokens,
         created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(trace_id) DO UPDATE SET
         prompt_tokens = COALESCE(excluded.prompt_tokens, turn_telemetry.prompt_tokens),
         cache_read_tokens = COALESCE(excluded.cache_read_tokens, turn_telemetry.cache_read_tokens),
         output_tokens = COALESCE(excluded.output_tokens, turn_telemetry.output_tokens),
         reasoning_tokens = COALESCE(excluded.reasoning_tokens, turn_telemetry.reasoning_tokens),
         total_ms = COALESCE(excluded.total_ms, turn_telemetry.total_ms),
         decision_backend = COALESCE(excluded.decision_backend, turn_telemetry.decision_backend),
         decision_score = COALESCE(excluded.decision_score, turn_telemetry.decision_score),
         decision_ms = COALESCE(excluded.decision_ms, turn_telemetry.decision_ms),
         worker_ticket_id = COALESCE(excluded.worker_ticket_id, turn_telemetry.worker_ticket_id),
         worker_duration_ms = COALESCE(excluded.worker_duration_ms, turn_telemetry.worker_duration_ms),
         worker_reasoning_tokens = COALESCE(excluded.worker_reasoning_tokens, turn_telemetry.worker_reasoning_tokens),
         sidecar_trace_json = excluded.sidecar_trace_json`,
    ).run(
      traceId,
      input.sessionId,
      input.roleId,
      input.audienceId,
      input.turnNo,
      input.stepNo ?? 1,
      input.thetaHash ?? null,
      input.provider ?? 'dsh',
      input.model ?? 'routed',
      input.l0Hash ?? 'default_l0',
      input.toolsHash ?? 'dsh_tools',
      input.promptTokens ?? null,
      input.cacheReadTokens ?? null,
      input.outputTokens ?? null,
      input.reasoningTokens ?? null,
      input.usageSource ?? 'estimated',
      input.totalMs ?? null,
      input.l3Emitted ? 1 : 0,
      input.l3Bytes ?? 0,
      input.l3SkipReason ?? null,
      JSON.stringify(input.cueHandles ?? []),
      JSON.stringify(input.styleMetrics ?? {}),
      JSON.stringify(input.sidecarTrace ?? {}),
      input.decisionBackend ?? null,
      input.decisionScore ?? null,
      input.decisionMs ?? null,
      input.workerTicketId ?? null,
      input.workerDurationMs ?? null,
      input.workerReasoningTokens ?? null,
      input.createdAt,
    );
    return traceId;
  }

  listTurnTelemetry(params   
                                
                             
                                 
                            
   )                     {
    let sql = 'SELECT * FROM turn_telemetry WHERE 1 = 1';
    const args            = [];
    if (params.sessionId) {
      sql += ' AND session_id = ?';
      args.push(params.sessionId);
    }
    if (params.roleId) {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId) {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    args.push(Math.max(1, params.limit ?? 30));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      traceId: String(r.trace_id),
      sessionId: String(r.session_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      turnNo: Number(r.turn_no ?? 0),
      stepNo: Number(r.step_no ?? 1),
      provider: String(r.provider ?? 'dsh'),
      model: String(r.model ?? 'routed'),
      outputTokens: r.output_tokens == null ? null : Number(r.output_tokens),
      reasoningTokens: r.reasoning_tokens == null ? null : Number(r.reasoning_tokens),
      totalMs: r.total_ms == null ? null : Number(r.total_ms),
      l3Emitted: Number(r.l3_emitted ?? 0) === 1,
      l3SkipReason: r.l3_skip_reason == null ? null : String(r.l3_skip_reason),
      decisionBackend: r.decision_backend == null ? null : String(r.decision_backend),
      decisionScore: r.decision_score == null ? null : Number(r.decision_score),
      decisionMs: r.decision_ms == null ? null : Number(r.decision_ms),
      workerTicketId: r.worker_ticket_id == null ? null : String(r.worker_ticket_id),
      workerDurationMs: r.worker_duration_ms == null ? null : Number(r.worker_duration_ms),
      workerReasoningTokens: r.worker_reasoning_tokens == null ? null : Number(r.worker_reasoning_tokens),
      sidecarTraceJson: String(r.sidecar_trace_json ?? '{}'),
      createdAt: String(r.created_at),
    }));
  }
}


//# sourceURL=packages\storage\src\companion-records.ts