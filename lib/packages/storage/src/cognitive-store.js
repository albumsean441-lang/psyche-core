/**
 * Single-Writer SQLite Store for the Living Cognitive Engine (v0.3.0):
 *   - 7-State Frontier RSI State Machine + Transition Ledger
 *   - MAP-Elites QD Archive (externalized via `recall_objects`, FadeMem decayed)
 *   - TextGrad Candidates, Blacklist & 2nd-Order Meta-Evolution Operators
 *   - Tier 1 Idiographic User Models, Tier 2 Concept Crystals & ReasoningBank,
 *     Tier 3 Sandboxed Executable Skills (strict `hypothesis` -> `verified` lifecycle)
 */

import { createHash, randomUUID } from 'node:crypto';
                                                
             
                   
                        
                     
                       
                      
                        
            
                          
                             
                           
                      
                  
                   
                          
                     
                    
                     
                        
               
           
                        
                      
                            
                     
              
                   
                                     
import { tokenize, tokensToFtsDoc } from './tokenizer.js';

const MS_PER_DAY = 86_400_000;

export const DEFAULT_MEMORY_TUNING_PARAMS                           = {
  mmrLambda: 0.7,
  docWeightBias: 0.0,
  fadeMemAgeThreshold: 0.18,
  idleFoldMinutes: 15,
  clusterSimilarityThreshold: 0.7,
};

export const DEFAULT_META_OPERATORS            
                              
                                  
                          
                                                     
    = [
  {
    operatorId: 'textgrad_contrastive',
    kind: 'mutation_operator',
    weight: 1.0,
    config: { strategy: 'contrastive_trajectory_diff', maxLen: 160 },
  },
  {
    operatorId: 'textgrad_boundary_refine',
    kind: 'mutation_operator',
    weight: 1.0,
    config: { strategy: 'narrow_scope_and_trigger', maxLen: 140 },
  },
  {
    operatorId: 'orthogonal_style_shift',
    kind: 'mutation_operator',
    weight: 0.9,
    config: { strategy: 'rhythm_and_angle_shift', maxLen: 140 },
  },
  {
    operatorId: 'memory_param_mmr_tune',
    kind: 'memory_strategy',
    weight: 1.0,
    config: { step: 0.08, bounds: [0.35, 0.9] },
  },
  {
    operatorId: 'memory_param_route_bias',
    kind: 'memory_strategy',
    weight: 1.0,
    config: { step: 0.1, bounds: [-0.25, 0.25] },
  },
  {
    operatorId: 'memory_param_decay_fold',
    kind: 'memory_strategy',
    weight: 0.9,
    config: { fadeStep: 0.04, foldStepMin: 5 },
  },
  {
    operatorId: 'diag_counterfactual_p6_first',
    kind: 'diagnosis_template',
    weight: 1.0,
    config: { p6SilenceThreshold: 0.25, residualThreshold: 0.28 },
  },
];

function safeJson   (raw         , fallback   )    {
  if (raw == null) return fallback;
  if (typeof raw === 'object') return raw     ;
  try {
    return JSON.parse(String(raw))     ;
  } catch {
    return fallback;
  }
}

function defaultScopeVisibilityForField(fieldType           )                   {
  if (fieldType === 'private_dm') return 'private_only';
  if (fieldType === 'public_group') return 'group_public';
  return 'session_isolated';
}

export function buildNicheKey(fieldType           , scenarioKey        )         {
  const cleanScenario = (scenarioKey || 'general').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'general';
  return `${fieldType}::${cleanScenario}`;
}

export class CognitiveStore {
                   getDb                    ;
                   runAtomic                                       ;

  constructor(getDb                    , runAtomic                                       ) {
    this.getDb = getDb;
    this.runAtomic = runAtomic;
  }

          get db()               {
    return this.getDb();
  }

  // Ensures role/audience FK rows exist before inserting into `recall_objects`
          ensureScopeFkInTx(
    db              ,
    roleId        ,
    audienceId        ,
    visibility                  ,
    nowIso        ,
  )       {
    const role = db.prepare('SELECT role_id FROM roles WHERE role_id = ?').get(roleId)   
                            
                 ;
    if (!role?.role_id) {
      db.prepare(
        `INSERT INTO roles(role_id, display_name, active_l0_rev, config_json, created_at, updated_at)
         VALUES (?, ?, 1, '{}', ?, ?)`,
      ).run(roleId, roleId, nowIso, nowIso);
    }
    const aud = db.prepare('SELECT audience_id FROM audiences WHERE audience_id = ?').get(audienceId)   
                                
                 ;
    if (!aud?.audience_id) {
      const safeVisibility                   = visibility ?? 'session_isolated';
      const kind =
        safeVisibility === 'private_only'
          ? 'private'
          : safeVisibility === 'group_public'
            ? 'group'
            : safeVisibility === 'role_shared'
              ? 'role_self'
              : 'session_isolated';
      db.prepare(
        `INSERT INTO audiences(audience_id, role_id, kind, visibility_policy, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(audienceId, roleId, kind, safeVisibility, nowIso);
    }
  }

  // =========================================================================
  // 1. RSI 7-State Machine & Audit Transitions
  // =========================================================================

  getOrCreateStateMachine(
    roleId        ,
    audienceId        ,
    nowIso        ,
    opts                                                                                 = {},
  )                        {
    return this.runAtomic((db) => {
      const existing = db
        .prepare('SELECT * FROM rsi_state_machine WHERE role_id = ? AND audience_id = ?')
        .get(roleId, audienceId)                                       ;
      if (existing) return this.mapStateMachineRow(existing);

      const qThresh = Math.max(1, Math.floor(opts.quarantineThreshold ?? 3));
      const cadence = Math.max(1, Math.floor(opts.metaEvolveCadence ?? 4));
      const genesisHash = createHash('sha256')
        .update(`baseline_genesis|${roleId}|${audienceId}`)
        .digest('hex')
        .slice(0, 16);

      db.prepare(
        `INSERT INTO rsi_state_machine(
          role_id, audience_id, state, active_cycle_id, signed_baseline_hash,
          consecutive_rollbacks, quarantine_threshold, completed_eval_cycles,
          meta_evolve_cadence, quarantine_reason, quarantined_at,
          baseline_signals_json, active_memory_params_json, last_diagnosis_json, updated_at
        ) VALUES (?, ?, 'OBSERVE', NULL, ?, 0, ?, 0, ?, NULL, NULL, NULL, ?, NULL, ?)`,
      ).run(
        roleId,
        audienceId,
        genesisHash,
        qThresh,
        cadence,
        JSON.stringify(DEFAULT_MEMORY_TUNING_PARAMS),
        nowIso,
      );

      this.ensureDefaultMetaOperatorsInTx(db, nowIso);

      const created = db
        .prepare('SELECT * FROM rsi_state_machine WHERE role_id = ? AND audience_id = ?')
        .get(roleId, audienceId)                           ;
      return this.mapStateMachineRow(created);
    });
  }

  saveStateMachine(record                       )                        {
    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO rsi_state_machine(
          role_id, audience_id, state, active_cycle_id, signed_baseline_hash,
          consecutive_rollbacks, quarantine_threshold, completed_eval_cycles,
          meta_evolve_cadence, quarantine_reason, quarantined_at,
          baseline_signals_json, active_memory_params_json, last_diagnosis_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(role_id, audience_id) DO UPDATE SET
          state = excluded.state,
          active_cycle_id = excluded.active_cycle_id,
          signed_baseline_hash = excluded.signed_baseline_hash,
          consecutive_rollbacks = excluded.consecutive_rollbacks,
          quarantine_threshold = excluded.quarantine_threshold,
          completed_eval_cycles = excluded.completed_eval_cycles,
          meta_evolve_cadence = excluded.meta_evolve_cadence,
          quarantine_reason = excluded.quarantine_reason,
          quarantined_at = excluded.quarantined_at,
          baseline_signals_json = excluded.baseline_signals_json,
          active_memory_params_json = excluded.active_memory_params_json,
          last_diagnosis_json = excluded.last_diagnosis_json,
          updated_at = excluded.updated_at`,
      ).run(
        record.roleId,
        record.audienceId,
        record.state,
        record.activeCycleId,
        record.signedBaselineHash,
        record.consecutiveRollbacks,
        record.quarantineThreshold,
        record.completedEvalCycles,
        record.metaEvolveCadence,
        record.quarantineReason,
        record.quarantinedAt,
        record.baselineSignals ? JSON.stringify(record.baselineSignals) : null,
        JSON.stringify(record.activeMemoryParams),
        record.lastDiagnosis ? JSON.stringify(record.lastDiagnosis) : null,
        record.updatedAt,
      );
      return record;
    });
  }

  listStateMachines(roleId         )                          {
    let sql = 'SELECT * FROM rsi_state_machine WHERE 1 = 1';
    const args            = [];
    if (roleId && roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(roleId);
    }
    sql += ' ORDER BY updated_at DESC LIMIT 50';
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapStateMachineRow(r));
  }

  appendTransition(input   
                            
                                
                                    
                                 
                               
                                   
                                                  
                                                      
                                                         
                               
   )                      {
    const transitionId = `rtr_${randomUUID().slice(0, 12)}`;
    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO rsi_transitions(
          transition_id, role_id, audience_id, cycle_id, from_state, to_state,
          trigger_reason, cause_class, signals_json, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        transitionId,
        input.roleId,
        input.audienceId,
        input.cycleId,
        input.fromState,
        input.toState,
        input.triggerReason.slice(0, 300),
        input.causeClass ?? null,
        input.signals ? JSON.stringify(input.signals) : null,
        JSON.stringify(input.payload ?? {}),
        input.createdAt,
      );
      return {
        transitionId,
        roleId: input.roleId,
        audienceId: input.audienceId,
        cycleId: input.cycleId,
        fromState: input.fromState,
        toState: input.toState,
        triggerReason: input.triggerReason.slice(0, 300),
        causeClass: input.causeClass ?? null,
        signals: input.signals ?? null,
        payload: input.payload ?? {},
        createdAt: input.createdAt,
      };
    });
  }

  listTransitions(params   
                             
                                 
                            
    = {})                        {
    let sql = 'SELECT * FROM rsi_transitions WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    sql += ' ORDER BY created_at DESC, rowid DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 60)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      transitionId: String(r.transition_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      cycleId: r.cycle_id == null ? null : String(r.cycle_id),
      fromState: String(r.from_state)            ,
      toState: String(r.to_state)            ,
      triggerReason: String(r.trigger_reason),
      causeClass: r.cause_class == null ? null : (String(r.cause_class)                    ),
      signals: safeJson                                (r.signals_json, null),
      payload: safeJson                         (r.payload_json, {}),
      createdAt: String(r.created_at),
    }));
  }

          mapStateMachineRow(r                         )                        {
    return {
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      state: String(r.state)            ,
      activeCycleId: r.active_cycle_id == null ? null : String(r.active_cycle_id),
      signedBaselineHash: String(r.signed_baseline_hash ?? 'baseline_genesis'),
      consecutiveRollbacks: Number(r.consecutive_rollbacks ?? 0),
      quarantineThreshold: Number(r.quarantine_threshold ?? 3),
      completedEvalCycles: Number(r.completed_eval_cycles ?? 0),
      metaEvolveCadence: Number(r.meta_evolve_cadence ?? 4),
      quarantineReason: r.quarantine_reason == null ? null : String(r.quarantine_reason),
      quarantinedAt: r.quarantined_at == null ? null : String(r.quarantined_at),
      baselineSignals: safeJson                                (r.baseline_signals_json, null),
      activeMemoryParams: {
        ...DEFAULT_MEMORY_TUNING_PARAMS,
        ...safeJson                                   (r.active_memory_params_json, {}),
      },
      lastDiagnosis: safeJson                              (r.last_diagnosis_json, null),
      updatedAt: String(r.updated_at),
    };
  }

  // =========================================================================
  // 2. MAP-Elites QD Archive (Externalized via `recall_objects` + FadeMem)
  // =========================================================================

  commitMapElite(input   
                               
                            
                                
                                  
                                 
                                                 
                                     
                                  
                                                            
                                                             
                             
                                           
                                   
                            
   )                      {
    const policyId = input.policyId ?? `pol_${randomUUID().slice(0, 12)}`;
    const nicheKey = buildNicheKey(input.fieldType, input.scenarioKey);
    const recallHandle = `policy/${policyId}`;
    const visibility = input.visibility ?? defaultScopeVisibilityForField(input.fieldType);
    const signedBaselineHash = createHash('sha256')
      .update(
        `${input.roleId}|${input.audienceId}|${nicheKey}|${input.patchKind}|${input.patchContent}|${JSON.stringify(input.memoryParams ?? {})}`,
      )
      .digest('hex')
      .slice(0, 20);
    const halfLifeDays = Math.max(3, input.halfLifeDays ?? 21);

    return this.runAtomic((db) => {
      this.ensureScopeFkInTx(db, input.roleId, input.audienceId, visibility, input.nowIso);

      // Demote previous ELITE in this exact niche so each MAP-Elites cell holds 1 active champion
      db.prepare(
        `UPDATE rsi_map_elites
         SET status = 'ARCHIVED_FADED', updated_at = ?
         WHERE role_id = ? AND audience_id = ? AND niche_key = ? AND status = 'ELITE'`,
      ).run(input.nowIso, input.roleId, input.audienceId, nicheKey);

      db.prepare(
        `INSERT INTO rsi_map_elites(
          policy_id, role_id, audience_id, field_type, scenario_key, niche_key,
          target_layer, patch_kind, patch_content, memory_params_json,
          fitness_vector_json, qd_score, signed_baseline_hash, recall_handle,
          half_life_days, active_access_count, last_activated_at, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.0, ?, 'ELITE', ?, ?)
        ON CONFLICT(policy_id) DO UPDATE SET
          patch_content = excluded.patch_content,
          memory_params_json = excluded.memory_params_json,
          fitness_vector_json = excluded.fitness_vector_json,
          qd_score = excluded.qd_score,
          signed_baseline_hash = excluded.signed_baseline_hash,
          status = 'ELITE',
          last_activated_at = excluded.last_activated_at,
          updated_at = excluded.updated_at`,
      ).run(
        policyId,
        input.roleId,
        input.audienceId,
        input.fieldType,
        input.scenarioKey,
        nicheKey,
        input.targetLayer,
        input.patchKind,
        input.patchContent,
        input.memoryParams ? JSON.stringify(input.memoryParams) : null,
        JSON.stringify(input.fitnessVector),
        Number(input.qdScore.toFixed(4)),
        signedBaselineHash,
        recallHandle,
        halfLifeDays,
        input.nowIso,
        input.nowIso,
        input.nowIso,
      );

      const preview = `[MAP-Elites ${nicheKey}] ${input.patchContent.slice(0, 120)}`;
      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'procedural_policy', ?, ?, ?, ?, 'rsi_map_elites', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
      ).run(recallHandle, input.roleId, input.audienceId, visibility, preview, policyId, input.nowIso);

      const row = db
        .prepare('SELECT * FROM rsi_map_elites WHERE policy_id = ?')
        .get(policyId)                           ;
      return this.mapEliteRow(row);
    });
  }

  getActiveElite(roleId        , audienceId        , nicheKey        )                             {
    const row = this.db
      .prepare(
        `SELECT * FROM rsi_map_elites
         WHERE role_id = ? AND audience_id = ? AND niche_key = ? AND status = 'ELITE'
         ORDER BY updated_at DESC LIMIT 1`,
      )
      .get(roleId, audienceId, nicheKey)                                       ;
    return row ? this.mapEliteRow(row) : null;
  }

  listMapElites(params   
                             
                                 
                                      
                            
    = {})                        {
    let sql = 'SELECT * FROM rsi_map_elites WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    if (params.status) {
      sql += ' AND status = ?';
      args.push(params.status);
    }
    sql += ' ORDER BY qd_score DESC, updated_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 80)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapEliteRow(r));
  }

  rollbackNicheToSignedHash(
    roleId        ,
    audienceId        ,
    nicheKey        ,
    signedBaselineHash        ,
    nowIso        ,
  )                             {
    return this.runAtomic((db) => {
      db.prepare(
        `UPDATE rsi_map_elites
         SET status = 'ROLLED_BACK', updated_at = ?
         WHERE role_id = ? AND audience_id = ? AND niche_key = ?
           AND status = 'ELITE' AND signed_baseline_hash <> ?`,
      ).run(nowIso, roleId, audienceId, nicheKey, signedBaselineHash);

      const target = db
        .prepare(
          `SELECT * FROM rsi_map_elites
           WHERE role_id = ? AND audience_id = ? AND niche_key = ? AND signed_baseline_hash = ?
           ORDER BY updated_at DESC LIMIT 1`,
        )
        .get(roleId, audienceId, nicheKey, signedBaselineHash)                                       ;

      if (!target) return null;
      db.prepare(
        `UPDATE rsi_map_elites SET status = 'ELITE', last_activated_at = ?, updated_at = ? WHERE policy_id = ?`,
      ).run(nowIso, nowIso, String(target.policy_id));
      const restored = db
        .prepare('SELECT * FROM rsi_map_elites WHERE policy_id = ?')
        .get(String(target.policy_id))                           ;
      return this.mapEliteRow(restored);
    });
  }

          mapEliteRow(r                         )                      {
    return {
      policyId: String(r.policy_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      fieldType: String(r.field_type)             ,
      scenarioKey: String(r.scenario_key),
      nicheKey: String(r.niche_key),
      targetLayer: String(r.target_layer)                          ,
      patchKind: String(r.patch_kind)                ,
      patchContent: String(r.patch_content),
      memoryParams: safeJson                                 (r.memory_params_json, null),
      fitnessVector: safeJson                        (r.fitness_vector_json, {}),
      qdScore: Number(r.qd_score ?? 0),
      signedBaselineHash: String(r.signed_baseline_hash),
      recallHandle: String(r.recall_handle),
      halfLifeDays: Number(r.half_life_days ?? 21),
      activeAccessCount: Number(r.active_access_count ?? 0),
      lastActivatedAt: String(r.last_activated_at),
      status: String(r.status)                   ,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // =========================================================================
  // 3. TextGrad Candidates, Blacklist & 2nd-Order Meta-Operators
  // =========================================================================

  upsertCandidate(cand                   )                    {
    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO rsi_candidates(
          candidate_id, cycle_id, role_id, audience_id, niche_key, operator_id,
          patch_kind, target_layer, textual_gradient, patch_content, memory_params_json,
          direction_hash, shadow_passed, shadow_score, shadow_report_json,
          thompson_alpha, thompson_beta, canary_samples, sprt_llr, sprt_verdict,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(candidate_id) DO UPDATE SET
          shadow_passed = excluded.shadow_passed,
          shadow_score = excluded.shadow_score,
          shadow_report_json = excluded.shadow_report_json,
          thompson_alpha = excluded.thompson_alpha,
          thompson_beta = excluded.thompson_beta,
          canary_samples = excluded.canary_samples,
          sprt_llr = excluded.sprt_llr,
          sprt_verdict = excluded.sprt_verdict,
          status = excluded.status,
          updated_at = excluded.updated_at`,
      ).run(
        cand.candidateId,
        cand.cycleId,
        cand.roleId,
        cand.audienceId,
        cand.nicheKey,
        cand.operatorId,
        cand.patchKind,
        cand.targetLayer,
        cand.textualGradient,
        cand.patchContent,
        cand.memoryParamsDelta ? JSON.stringify(cand.memoryParamsDelta) : null,
        cand.directionHash,
        cand.shadowPassed === null ? null : cand.shadowPassed ? 1 : 0,
        cand.shadowScore,
        cand.shadowReport ? JSON.stringify(cand.shadowReport) : null,
        cand.thompsonAlpha,
        cand.thompsonBeta,
        cand.canarySamples,
        cand.sprtLlr,
        cand.sprtVerdict,
        cand.status,
        cand.createdAt,
        cand.updatedAt,
      );
      return cand;
    });
  }

  listCandidates(params   
                             
                                 
                              
                                                      
                            
    = {})                      {
    let sql = 'SELECT * FROM rsi_candidates WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    if (params.cycleId) {
      sql += ' AND cycle_id = ?';
      args.push(params.cycleId);
    }
    if (params.statuses && params.statuses.length > 0) {
      sql += ` AND status IN (${params.statuses.map(() => '?').join(',')})`;
      args.push(...params.statuses);
    }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 50)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      candidateId: String(r.candidate_id),
      cycleId: String(r.cycle_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      nicheKey: String(r.niche_key),
      operatorId: String(r.operator_id),
      patchKind: String(r.patch_kind)                ,
      targetLayer: String(r.target_layer)                          ,
      textualGradient: String(r.textual_gradient ?? ''),
      patchContent: String(r.patch_content),
      memoryParamsDelta: safeJson                                          (r.memory_params_json, null),
      directionHash: String(r.direction_hash),
      shadowPassed: r.shadow_passed == null ? null : Number(r.shadow_passed) === 1,
      shadowScore: r.shadow_score == null ? null : Number(r.shadow_score),
      shadowReport: safeJson                           (r.shadow_report_json, null),
      thompsonAlpha: Number(r.thompson_alpha ?? 1),
      thompsonBeta: Number(r.thompson_beta ?? 1),
      canarySamples: Number(r.canary_samples ?? 0),
      sprtLlr: Number(r.sprt_llr ?? 0),
      sprtVerdict: r.sprt_verdict == null ? null : (String(r.sprt_verdict)               ),
      status: String(r.status)                      ,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  addBlacklistEntry(entry                                                                             )                     {
    const blacklistId = entry.blacklistId ?? `blk_${randomUUID().slice(0, 12)}`;
    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO rsi_blacklist(
          blacklist_id, role_id, audience_id, niche_key, direction_hash,
          operator_id, pattern_summary, rollback_reason, expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(blacklist_id) DO NOTHING`,
      ).run(
        blacklistId,
        entry.roleId,
        entry.audienceId,
        entry.nicheKey,
        entry.directionHash,
        entry.operatorId,
        entry.patternSummary.slice(0, 240),
        entry.rollbackReason.slice(0, 240),
        entry.expiresAt,
        entry.createdAt,
      );
      return { ...entry, blacklistId };
    });
  }

  listBlacklist(roleId        , audienceId        , nicheKey         , nowIso         )                       {
    let sql = 'SELECT * FROM rsi_blacklist WHERE role_id = ? AND audience_id = ?';
    const args            = [roleId, audienceId];
    if (nicheKey) {
      sql += ' AND niche_key = ?';
      args.push(nicheKey);
    }
    if (nowIso) {
      sql += ' AND (expires_at IS NULL OR expires_at > ?)';
      args.push(nowIso);
    }
    sql += ' ORDER BY created_at DESC LIMIT 100';
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      blacklistId: String(r.blacklist_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      nicheKey: String(r.niche_key),
      directionHash: String(r.direction_hash),
      operatorId: String(r.operator_id),
      patternSummary: String(r.pattern_summary),
      rollbackReason: String(r.rollback_reason),
      expiresAt: r.expires_at == null ? null : String(r.expires_at),
      createdAt: String(r.created_at),
    }));
  }

          ensureDefaultMetaOperatorsInTx(db              , nowIso        )       {
    const stmt = db.prepare(
      `INSERT INTO rsi_meta_operators(
        operator_id, kind, weight, wins, losses, rollbacks, mean_delta, status, config_json, updated_at
      ) VALUES (?, ?, ?, 0, 0, 0, 0.0, 'active', ?, ?)
      ON CONFLICT(operator_id) DO NOTHING`,
    );
    for (const op of DEFAULT_META_OPERATORS) {
      stmt.run(op.operatorId, op.kind, op.weight, JSON.stringify(op.config), nowIso);
    }
  }

  ensureDefaultMetaOperators(nowIso        )                          {
    return this.runAtomic((db) => {
      this.ensureDefaultMetaOperatorsInTx(db, nowIso);
      return this.listMetaOperators();
    });
  }

  listMetaOperators()                          {
    const rows = this.db
      .prepare('SELECT * FROM rsi_meta_operators ORDER BY weight DESC, operator_id ASC')
      .all()                             ;
    return rows.map((r) => ({
      operatorId: String(r.operator_id),
      kind: String(r.kind)                    ,
      weight: Number(r.weight ?? 1.0),
      wins: Number(r.wins ?? 0),
      losses: Number(r.losses ?? 0),
      rollbacks: Number(r.rollbacks ?? 0),
      meanDelta: Number(r.mean_delta ?? 0),
      status: String(r.status ?? 'active')                        ,
      config: safeJson                         (r.config_json, {}),
      updatedAt: String(r.updated_at),
    }));
  }

  upsertMetaOperator(op                       )                        {
    return this.runAtomic((db) => {
      db.prepare(
        `INSERT INTO rsi_meta_operators(
          operator_id, kind, weight, wins, losses, rollbacks, mean_delta, status, config_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(operator_id) DO UPDATE SET
          weight = excluded.weight,
          wins = excluded.wins,
          losses = excluded.losses,
          rollbacks = excluded.rollbacks,
          mean_delta = excluded.mean_delta,
          status = excluded.status,
          config_json = excluded.config_json,
          updated_at = excluded.updated_at`,
      ).run(
        op.operatorId,
        op.kind,
        Number(op.weight.toFixed(4)),
        op.wins,
        op.losses,
        op.rollbacks,
        Number(op.meanDelta.toFixed(5)),
        op.status,
        JSON.stringify(op.config),
        op.updatedAt,
      );
      return op;
    });
  }

  // =========================================================================
  // 4. Tier 1 — Idiographic User Models (`mind/<modelId>`)
  // =========================================================================

  getUserModel(
    roleId        ,
    audienceId        ,
    personId                           ,
  )                                    {
    const pid = (personId ?? '').trim();
    const row = this.db
      .prepare(
        'SELECT * FROM idiographic_user_models WHERE role_id = ? AND audience_id = ? AND person_id = ?',
      )
      .get(roleId, audienceId, pid)                                       ;
    return row ? this.mapUserModelRow(row) : null;
  }

  listUserModels(params   
                             
                                 
                            
    = {})                               {
    let sql = 'SELECT * FROM idiographic_user_models WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    sql += ' ORDER BY updated_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(100, params.limit ?? 50)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapUserModelRow(r));
  }

  upsertUserModel(input   
                            
                                
                                      
                                          
                                            
                                        
                                                 
                                                
                            
   )                             {
    const pid = (input.personId ?? '').trim();
    return this.runAtomic((db) => {
      this.ensureScopeFkInTx(db, input.roleId, input.audienceId, input.visibility, input.nowIso);

      const existing = db
        .prepare(
          'SELECT * FROM idiographic_user_models WHERE role_id = ? AND audience_id = ? AND person_id = ?',
        )
        .get(input.roleId, input.audienceId, pid)                                       ;

      const modelId = existing ? String(existing.model_id) : `um_${randomUUID().slice(0, 12)}`;
      const version = existing ? Number(existing.version ?? 1) + 1 : 1;
      const recallHandle = `mind/${modelId}`;
      const status                            =
        input.status ?? (existing ? (String(existing.status)                             ) : 'hypothesis');
      const prevEvidence = existing
        ? safeJson          (existing.evidence_handles_json, [])
        : [];
      const mergedEvidence = Array.from(
        new Set([...prevEvidence, ...(input.evidenceHandles ?? [])].filter(Boolean)),
      ).slice(-24);

      db.prepare(
        `INSERT INTO idiographic_user_models(
          model_id, role_id, audience_id, person_id, version, model_json,
          prediction_error_ema, status, evidence_handles_json, recall_handle, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(role_id, audience_id, person_id) DO UPDATE SET
          version = excluded.version,
          model_json = excluded.model_json,
          prediction_error_ema = excluded.prediction_error_ema,
          status = excluded.status,
          evidence_handles_json = excluded.evidence_handles_json,
          updated_at = excluded.updated_at`,
      ).run(
        modelId,
        input.roleId,
        input.audienceId,
        pid,
        version,
        JSON.stringify(input.model),
        Number(input.predictionErrorEma.toFixed(5)),
        status,
        JSON.stringify(mergedEvidence),
        recallHandle,
        existing ? String(existing.created_at) : input.nowIso,
        input.nowIso,
      );

      const preview = `[UserMind v${version} ${status}] vocab=${input.model.conceptVocabulary.slice(0, 3).join('/')} | habits=${input.model.reasoningHabits.slice(0, 2).join('; ')}`.slice(0, 160);
      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'user_model', ?, ?, ?, ?, 'idiographic_user_models', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
      ).run(recallHandle, input.roleId, input.audienceId, input.visibility, preview, modelId, input.nowIso);

      // Link provenance edges (`distilled_from`) to existing source handles
      for (const srcHandle of mergedEvidence.slice(-6)) {
        const dstOk = db
          .prepare('SELECT handle FROM recall_objects WHERE handle = ?')
          .get(srcHandle)                                   ;
        if (!dstOk?.handle) continue;
        db.prepare(
          `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
           VALUES (?, ?, 'distilled_from', 0.9, ?, 'Source evidence for idiographic user model')
           ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET invalid_at = NULL`,
        ).run(recallHandle, srcHandle, input.nowIso);
      }

      const row = db
        .prepare('SELECT * FROM idiographic_user_models WHERE model_id = ?')
        .get(modelId)                           ;
      return this.mapUserModelRow(row);
    });
  }

  promoteUserModel(modelId        , nowIso        )                                    {
    return this.runAtomic((db) => {
      const res = db
        .prepare(`UPDATE idiographic_user_models SET status = 'verified', updated_at = ? WHERE model_id = ?`)
        .run(nowIso, modelId);
      if (Number(res.changes) === 0) return null;
      const row = db
        .prepare('SELECT * FROM idiographic_user_models WHERE model_id = ?')
        .get(modelId)                           ;
      return this.mapUserModelRow(row);
    });
  }

          mapUserModelRow(r                         )                             {
    const emptyDoc                          = {
      conceptVocabulary: [],
      reasoningHabits: [],
      implicitPriors: [],
      aestheticRedlines: [],
      frictionTriggers: [],
    };
    return {
      modelId: String(r.model_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      personId: String(r.person_id ?? ''),
      version: Number(r.version ?? 1),
      model: { ...emptyDoc, ...safeJson                                  (r.model_json, {}) },
      predictionErrorEma: Number(r.prediction_error_ema ?? 0),
      status: String(r.status ?? 'hypothesis')                             ,
      evidenceHandles: safeJson          (r.evidence_handles_json, []),
      recallHandle: String(r.recall_handle),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // =========================================================================
  // 5. Tier 2 — Concept Crystals & ReasoningBank (`crystal/<crystalId>`)
  // =========================================================================

  insertConceptCrystal(input   
                                
                            
                                
                                          
                                           
                                      
                          
                                
                                 
                                                 
                                                 
                                 
                                                 
                             
                                       
                                                     
             
                                   
                            
   )                       {
    const crystalId = input.crystalId ?? `cry_${randomUUID().slice(0, 12)}`;
    const recallHandle = `crystal/${crystalId}`;
    const name = input.name.trim().slice(0, 100);
    const definition = input.definition.trim().slice(0, 800);
    const boundaries = (input.boundaries ?? '').trim().slice(0, 400);
    const counterexamples = (input.counterexamples ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 8);
    const derivationSteps = (input.derivationSteps ?? []).map((x) => x.trim()).filter(Boolean).slice(0, 10);
    const evidenceHandles = Array.from(new Set((input.evidenceHandles ?? []).filter(Boolean))).slice(0, 16);
    const confidence = Math.max(0, Math.min(1, Number(input.confidence ?? 0.55) || 0.55));
    const halfLifeDays = Math.max(7, input.halfLifeDays ?? 45);
    const parentCrystalId =
      input.relationEdge?.edgeType === 'refines' || input.relationEdge?.edgeType === 'superseded_by'
        ? input.relationEdge.targetCrystalId
        : null;

    return this.runAtomic((db) => {
      this.ensureScopeFkInTx(db, input.roleId, input.audienceId, input.visibility, input.nowIso);

      // ANTI-CONCEPT-POLLUTION INVARIANT: every newly distilled crystal starts strictly in `hypothesis`!
      db.prepare(
        `INSERT INTO concept_crystals(
          crystal_id, role_id, audience_id, visibility, owner_person_id, kind,
          name, definition, boundaries, counterexamples_json, derivation_steps_json,
          status, confidence, evidence_handles_json, parent_crystal_id, superseded_by,
          recall_handle, half_life_days, active_access_count, last_activated_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'hypothesis', ?, ?, ?, NULL, ?, ?, 0.0, ?, ?, ?)`,
      ).run(
        crystalId,
        input.roleId,
        input.audienceId,
        input.visibility,
        input.ownerPersonId ?? null,
        input.kind,
        name,
        definition,
        boundaries,
        JSON.stringify(counterexamples),
        JSON.stringify(derivationSteps),
        confidence,
        JSON.stringify(evidenceHandles),
        parentCrystalId,
        recallHandle,
        halfLifeDays,
        input.nowIso,
        input.nowIso,
        input.nowIso,
      );

      db.prepare('DELETE FROM concept_crystals_fts WHERE crystal_id = ?').run(crystalId);
      const ftsDoc = tokensToFtsDoc(
        tokenize(`${name} ${definition} ${boundaries} ${counterexamples.join(' ')} ${derivationSteps.join(' ')}`),
      );
      if (ftsDoc) {
        db.prepare('INSERT INTO concept_crystals_fts(crystal_id, tokens) VALUES (?, ?)').run(crystalId, ftsDoc);
      }

      const preview = `[${input.kind} · hypothesis] ${name}: ${definition.slice(0, 110)}`.slice(0, 160);
      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'concept_crystal', ?, ?, ?, ?, 'concept_crystals', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
      ).run(recallHandle, input.roleId, input.audienceId, input.visibility, preview, crystalId, input.nowIso);

      // Bi-temporal genealogy edge (`refines` or `superseded_by`) on LivingMemory `recall_edges`
      if (input.relationEdge) {
        const targetHandle = `crystal/${input.relationEdge.targetCrystalId}`;
        const targetObj = db
          .prepare('SELECT handle FROM recall_objects WHERE handle = ?')
          .get(targetHandle)                                   ;
        if (targetObj?.handle) {
          if (input.relationEdge.edgeType === 'refines') {
            db.prepare(
              `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
               VALUES (?, ?, 'refines', 0.95, ?, 'Newer crystal refines prior conceptual lineage')
               ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET invalid_at = NULL`,
            ).run(recallHandle, targetHandle, input.nowIso);
          } else {
            // `superseded_by`: old crystal points via `superseded_by` to new crystal (and new -> old `supersedes`)
            db.prepare(
              `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
               VALUES (?, ?, 'superseded_by', 1.0, ?, 'Prior crystal superseded by newer conceptual paradigm')
               ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET invalid_at = NULL`,
            ).run(targetHandle, recallHandle, input.nowIso);
            db.prepare(
              `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
               VALUES (?, ?, 'supersedes', 1.0, ?, 'Supersedes earlier concept crystal')
               ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET invalid_at = NULL`,
            ).run(recallHandle, targetHandle, input.nowIso);
          }
        }
      }

      for (const evHandle of evidenceHandles.slice(0, 6)) {
        const evObj = db
          .prepare('SELECT handle FROM recall_objects WHERE handle = ?')
          .get(evHandle)                                   ;
        if (!evObj?.handle) continue;
        db.prepare(
          `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
           VALUES (?, ?, 'distilled_from', 0.85, ?, 'Dialogue memory from which concept crystal was distilled')
           ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET invalid_at = NULL`,
        ).run(recallHandle, evHandle, input.nowIso);
      }

      const row = db
        .prepare('SELECT * FROM concept_crystals WHERE crystal_id = ?')
        .get(crystalId)                           ;
      return this.mapCrystalRow(row);
    });
  }

  promoteConceptCrystal(
    crystalId        ,
    verificationSource                                               ,
    nowIso        ,
  )                              {
    return this.runAtomic((db) => {
      const cur = db
        .prepare('SELECT * FROM concept_crystals WHERE crystal_id = ?')
        .get(crystalId)                                       ;
      if (!cur) return null;

      const nextConf = Math.min(1.0, Math.max(Number(cur.confidence ?? 0.6), 0.88));
      db.prepare(
        `UPDATE concept_crystals
         SET status = 'verified', confidence = ?, updated_at = ?, last_activated_at = ?
         WHERE crystal_id = ?`,
      ).run(nextConf, nowIso, nowIso, crystalId);

      const handle = String(cur.recall_handle);
      const preview = `[${String(cur.kind)} · verified/${verificationSource}] ${String(cur.name)}: ${String(cur.definition).slice(0, 100)}`.slice(0, 160);
      db.prepare('UPDATE recall_objects SET preview_text = ? WHERE handle = ?').run(preview, handle);

      // If this newly verified crystal supersedes an older crystal via `superseded_by` edge, close the older crystal
      const supersededTargets = db
        .prepare(
          `SELECT src_handle FROM recall_edges
           WHERE dst_handle = ? AND edge_type = 'superseded_by' AND invalid_at IS NULL`,
        )
        .all(handle)                                 ;
      for (const t of supersededTargets) {
        const oldId = t.src_handle.replace(/^crystal\//, '');
        db.prepare(
          `UPDATE concept_crystals SET status = 'superseded', superseded_by = ?, updated_at = ?
           WHERE crystal_id = ? AND status IN ('hypothesis', 'verified')`,
        ).run(crystalId, nowIso, oldId);
      }

      const updated = db
        .prepare('SELECT * FROM concept_crystals WHERE crystal_id = ?')
        .get(crystalId)                           ;
      return this.mapCrystalRow(updated);
    });
  }

  getConceptCrystalById(crystalId        )                              {
    const row = this.db
      .prepare('SELECT * FROM concept_crystals WHERE crystal_id = ?')
      .get(crystalId)                                       ;
    return row ? this.mapCrystalRow(row) : null;
  }

  listConceptCrystals(params   
                             
                                 
                                                                        
                                       
                            
    = {})                         {
    let sql = 'SELECT * FROM concept_crystals WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    if (params.status) {
      sql += ' AND status = ?';
      args.push(params.status);
    }
    if (params.kind) {
      sql += ' AND kind = ?';
      args.push(params.kind);
    }
    sql += ' ORDER BY updated_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 80)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapCrystalRow(r));
  }

          mapCrystalRow(r                         )                       {
    return {
      crystalId: String(r.crystal_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      visibility: String(r.visibility)                    ,
      ownerPersonId: r.owner_person_id == null ? null : String(r.owner_person_id),
      kind: String(r.kind)                      ,
      name: String(r.name),
      definition: String(r.definition),
      boundaries: String(r.boundaries ?? ''),
      counterexamples: safeJson          (r.counterexamples_json, []),
      derivationSteps: safeJson          (r.derivation_steps_json, []),
      status: String(r.status)                                  ,
      confidence: Number(r.confidence ?? 0.5),
      evidenceHandles: safeJson          (r.evidence_handles_json, []),
      parentCrystalId: r.parent_crystal_id == null ? null : String(r.parent_crystal_id),
      supersededBy: r.superseded_by == null ? null : String(r.superseded_by),
      recallHandle: String(r.recall_handle),
      halfLifeDays: Number(r.half_life_days ?? 45),
      activeAccessCount: Number(r.active_access_count ?? 0),
      lastActivatedAt: String(r.last_activated_at),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // =========================================================================
  // 6. Tier 3 — Sandboxed Executable Skills (`skill/<skillId>`)
  // =========================================================================

  upsertExecutableSkill(input   
                              
                            
                                
                                          
                          
                                 
                              
                                             
                                                             
                                                              
                                
                                  
                                   
                            
   )                        {
    const skillId = input.skillId ?? `skl_${randomUUID().slice(0, 12)}`;
    const recallHandle = `skill/${skillId}`;
    const toolName = input.toolName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 48);
    const codeSha256 = createHash('sha256')
      .update(`${input.pythonCode}\n---TESTS---\n${input.unitTestCode}`)
      .digest('hex');
    const skillKind                      = input.skillKind ?? 'micro_tool';
    const halfLifeDays = Math.max(7, input.halfLifeDays ?? 60);

    return this.runAtomic((db) => {
      this.ensureScopeFkInTx(db, input.roleId, input.audienceId, input.visibility, input.nowIso);

      // ANTI-CONCEPT-POLLUTION & SECURITY INVARIANT:
      // Any new or code-modified skill starts strictly as `hypothesis` until sandbox unit tests pass!
      db.prepare(
        `INSERT INTO executable_skills(
          skill_id, role_id, audience_id, visibility, name, description, tool_name, skill_kind,
          input_schema_json, output_schema_json, python_code, unit_test_code, code_sha256,
          status, sandbox_report_json, recall_handle, half_life_days, active_access_count,
          last_activated_at, verified_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'hypothesis', NULL, ?, ?, 0.0, ?, NULL, ?, ?)
        ON CONFLICT(skill_id) DO UPDATE SET
          name = excluded.name,
          description = excluded.description,
          tool_name = excluded.tool_name,
          skill_kind = excluded.skill_kind,
          input_schema_json = excluded.input_schema_json,
          output_schema_json = excluded.output_schema_json,
          python_code = excluded.python_code,
          unit_test_code = excluded.unit_test_code,
          code_sha256 = excluded.code_sha256,
          status = CASE
            WHEN executable_skills.code_sha256 = excluded.code_sha256 THEN executable_skills.status
            ELSE 'hypothesis'
          END,
          sandbox_report_json = CASE
            WHEN executable_skills.code_sha256 = excluded.code_sha256 THEN executable_skills.sandbox_report_json
            ELSE NULL
          END,
          verified_at = CASE
            WHEN executable_skills.code_sha256 = excluded.code_sha256 THEN executable_skills.verified_at
            ELSE NULL
          END,
          updated_at = excluded.updated_at`,
      ).run(
        skillId,
        input.roleId,
        input.audienceId,
        input.visibility,
        input.name.trim().slice(0, 80),
        input.description.trim().slice(0, 400),
        toolName,
        skillKind,
        JSON.stringify(input.inputSchema ?? { type: 'object', properties: {} }),
        JSON.stringify(input.outputSchema ?? { type: 'object' }),
        input.pythonCode,
        input.unitTestCode,
        codeSha256,
        recallHandle,
        halfLifeDays,
        input.nowIso,
        input.nowIso,
        input.nowIso,
      );

      const preview = `[Skill · hypothesis] ${toolName}: ${input.description.slice(0, 110)}`.slice(0, 160);
      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'executable_skill', ?, ?, ?, ?, 'executable_skills', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
      ).run(recallHandle, input.roleId, input.audienceId, input.visibility, preview, skillId, input.nowIso);

      const row = db
        .prepare('SELECT * FROM executable_skills WHERE skill_id = ?')
        .get(skillId)                           ;
      return this.mapSkillRow(row);
    });
  }

  recordSkillSandboxResult(
    skillId        ,
    report                           ,
    nowIso        ,
  )                               {
    const canPromote =
      report.passed && report.astClean && report.securityViolations.length === 0 && report.testsFailed === 0;
    const nextStatus = canPromote ? 'verified' : 'rejected';

    return this.runAtomic((db) => {
      const cur = db
        .prepare('SELECT * FROM executable_skills WHERE skill_id = ?')
        .get(skillId)                                       ;
      if (!cur) return null;

      db.prepare(
        `UPDATE executable_skills
         SET status = ?, sandbox_report_json = ?,
             verified_at = CASE WHEN ? = 'verified' THEN ? ELSE NULL END,
             last_activated_at = ?, updated_at = ?
         WHERE skill_id = ?`,
      ).run(nextStatus, JSON.stringify(report), nextStatus, nowIso, nowIso, nowIso, skillId);

      const preview = `[Skill · ${nextStatus}] ${String(cur.tool_name)}: ${String(cur.description).slice(0, 100)}`.slice(0, 160);
      db.prepare('UPDATE recall_objects SET preview_text = ? WHERE handle = ?').run(
        preview,
        String(cur.recall_handle),
      );

      const updated = db
        .prepare('SELECT * FROM executable_skills WHERE skill_id = ?')
        .get(skillId)                           ;
      return this.mapSkillRow(updated);
    });
  }

  getExecutableSkillById(skillId        )                               {
    const row = this.db
      .prepare('SELECT * FROM executable_skills WHERE skill_id = ?')
      .get(skillId)                                       ;
    return row ? this.mapSkillRow(row) : null;
  }

  findVerifiedSkillByToolName(
    roleId        ,
    audienceId        ,
    toolName        ,
    allowedVisibilities                              ,
  )                               {
    const cleanName = toolName.trim().toLowerCase();
    let sql = `SELECT * FROM executable_skills
               WHERE role_id = ? AND tool_name = ? AND status = 'verified'`;
    const args            = [roleId, cleanName];
    if (allowedVisibilities && allowedVisibilities.length > 0) {
      sql += ` AND (audience_id = ? OR visibility = 'role_shared') AND visibility IN (${allowedVisibilities.map(() => '?').join(',')})`;
      args.push(audienceId, ...allowedVisibilities);
    } else {
      sql += ' AND (audience_id = ? OR visibility = \'role_shared\')';
      args.push(audienceId);
    }
    sql += ' ORDER BY verified_at DESC LIMIT 1';
    const row = this.db.prepare(sql).get(...(args         ))                                       ;
    return row ? this.mapSkillRow(row) : null;
  }

  listExecutableSkills(params   
                             
                                 
                                                      
                                             
                            
    = {})                          {
    let sql = 'SELECT * FROM executable_skills WHERE 1 = 1';
    const args            = [];
    if (params.roleId && params.roleId !== 'ALL') {
      sql += ' AND role_id = ?';
      args.push(params.roleId);
    }
    if (params.audienceId && params.audienceId !== 'ALL') {
      sql += ' AND audience_id = ?';
      args.push(params.audienceId);
    }
    if (params.status) {
      sql += ' AND status = ?';
      args.push(params.status);
    }
    if (params.skillKind) {
      sql += ' AND skill_kind = ?';
      args.push(params.skillKind);
    }
    sql += ' ORDER BY updated_at DESC LIMIT ?';
    args.push(Math.max(1, Math.min(200, params.limit ?? 80)));
    const rows = this.db.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => this.mapSkillRow(r));
  }

          mapSkillRow(r                         )                        {
    return {
      skillId: String(r.skill_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      visibility: String(r.visibility)                    ,
      name: String(r.name),
      description: String(r.description),
      toolName: String(r.tool_name),
      skillKind: String(r.skill_kind ?? 'micro_tool')                       ,
      inputSchema: safeJson                         (r.input_schema_json, {}),
      outputSchema: safeJson                         (r.output_schema_json, {}),
      pythonCode: String(r.python_code),
      unitTestCode: String(r.unit_test_code),
      codeSha256: String(r.code_sha256),
      status: String(r.status)                                   ,
      sandboxReport: safeJson                                  (r.sandbox_report_json, null),
      recallHandle: String(r.recall_handle),
      halfLifeDays: Number(r.half_life_days ?? 60),
      activeAccessCount: Number(r.active_access_count ?? 0),
      lastActivatedAt: String(r.last_activated_at),
      verifiedAt: r.verified_at == null ? null : String(r.verified_at),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // =========================================================================
  // 7. Active-Only Reinforcement & FadeMem Decay on Cognitive Policies/Crystals
  // =========================================================================

  reinforceCognitiveObject(targetTable        , targetPk        , nowIso        )          {
    return this.runAtomic((db) => {
      if (targetTable === 'rsi_map_elites') {
        const r = db
          .prepare(
            `UPDATE rsi_map_elites
             SET active_access_count = active_access_count + 1.0,
                 half_life_days = MIN(180.0, half_life_days * 1.12),
                 last_activated_at = ?, updated_at = ?
             WHERE policy_id = ? AND status = 'ELITE'`,
          )
          .run(nowIso, nowIso, targetPk);
        return Number(r.changes) > 0;
      }
      if (targetTable === 'concept_crystals') {
        const r = db
          .prepare(
            `UPDATE concept_crystals
             SET active_access_count = active_access_count + 1.0,
                 half_life_days = MIN(365.0, half_life_days * 1.15),
                 last_activated_at = ?, updated_at = ?
             WHERE crystal_id = ? AND status IN ('hypothesis', 'verified')`,
          )
          .run(nowIso, nowIso, targetPk);
        return Number(r.changes) > 0;
      }
      if (targetTable === 'executable_skills') {
        const r = db
          .prepare(
            `UPDATE executable_skills
             SET active_access_count = active_access_count + 1.0,
                 half_life_days = MIN(365.0, half_life_days * 1.15),
                 last_activated_at = ?, updated_at = ?
             WHERE skill_id = ? AND status = 'verified'`,
          )
          .run(nowIso, nowIso, targetPk);
        return Number(r.changes) > 0;
      }
      return false;
    });
  }

  /**
   * LivingMemory FadeMem decay attached to long-inactive MAP-Elites policies & Concept Crystals
   * so externalized cognitive objects never accumulate unbounded context/archive bloat.
   */
  applyCognitiveFadeMemDecay(
    nowIso        ,
    opts                                                                    = {},
  )                                                                     {
    const nowMs = Date.parse(nowIso) || Date.now();
    const fadeThreshold = Math.max(0.05, Math.min(0.8, opts.fadeThreshold ?? 0.2));
    const minAgeDays = Math.max(1, opts.minAgeDays ?? 14);

    return this.runAtomic((db) => {
      let fadedPolicies = 0;
      const elites = db
        .prepare(
          `SELECT policy_id, half_life_days, active_access_count, last_activated_at
           FROM rsi_map_elites WHERE status = 'ELITE'`,
        )
        .all()           
                          
                               
                                    
                                  
        ;

      for (const e of elites) {
        const elapsedDays = Math.max(0, (nowMs - (Date.parse(e.last_activated_at) || nowMs)) / MS_PER_DAY);
        const effHl = Math.max(3, Number(e.half_life_days ?? 21)) * (1 + 0.2 * Math.log1p(Math.max(0, Number(e.active_access_count ?? 0))));
        const retention = Math.exp((-Math.LN2 * elapsedDays) / effHl);
        if (elapsedDays >= minAgeDays && retention < fadeThreshold) {
          db.prepare(
            `UPDATE rsi_map_elites SET status = 'ARCHIVED_FADED', updated_at = ? WHERE policy_id = ?`,
          ).run(nowIso, e.policy_id);
          fadedPolicies += 1;
        }
      }

      let fadedCrystals = 0;
      const crystals = db
        .prepare(
          `SELECT crystal_id, status, half_life_days, active_access_count, last_activated_at
           FROM concept_crystals WHERE status IN ('hypothesis', 'verified')`,
        )
        .all()           
                           
                       
                               
                                    
                                  
        ;

      for (const c of crystals) {
        const elapsedDays = Math.max(0, (nowMs - (Date.parse(c.last_activated_at) || nowMs)) / MS_PER_DAY);
        // Verified crystals decay slower than unverified hypotheses
        const mult = c.status === 'verified' ? 1.8 : 0.7;
        const effHl = Math.max(5, Number(c.half_life_days ?? 45) * mult) * (1 + 0.25 * Math.log1p(Math.max(0, Number(c.active_access_count ?? 0))));
        const retention = Math.exp((-Math.LN2 * elapsedDays) / effHl);
        if (elapsedDays >= minAgeDays && retention < fadeThreshold) {
          db.prepare(`UPDATE concept_crystals SET status = 'aged', updated_at = ? WHERE crystal_id = ?`).run(
            nowIso,
            c.crystal_id,
          );
          fadedCrystals += 1;
        }
      }

      return { fadedPolicies, fadedCrystals };
    });
  }
}


//# sourceURL=packages\storage\src\cognitive-store.ts