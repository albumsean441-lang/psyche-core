import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
             
                 
                     
                      
                
                          
                          
                
                          
             
               
               
               
           
                 
                   
                                     
import { CognitiveStore } from './cognitive-store.js';
import { CompanionDomainRepo } from './companion-records.js';
import { LivingMemoryStore } from './living-memory-store.js';
import { SCHEMA_DDL, SCHEMA_VERSION } from './schema.js';
import { TOKENIZER_VERSION, tokenize, tokensToFtsDoc } from './tokenizer.js';

                                    
                         
                          
                              
                                        
                                         
                            
                                        
                         
                           
                                  
                                 
                            
                                   
                              
                                   
                                 
                            
                            
                               
                               
                                 
                               
                                           
                              
                     
                              
                               
                              
                            
                                            
                                   
                                
    
 

                                
                                           
                                         
                          
 

                                    
                          
                       
                          
                            
                                  
                                   
                                  
                                 
                           
                             
 

                                    
                           
                          
                              
                               
                                    
                                 
                                   
                                 
                                     
                                         
                                    
                             
 

                                             
                          
                              
                          
                             
                          
                                     
                                
                                
                                     
                                    
                                             
                                       
                             
 

                                            
                         
                             
                             
                           
                                                       
                               
 

                                             
                            
                          
                              
                                        
                                         
                         
                           
                             
                            
                          
                                                    
                          
                                  
 

                                           
                                   
                                     
                               
                                    
 

export function buildScopedPersonHandle(
  audienceId        ,
  visibility                  ,
  personId        ,
)         {
  return `person/${audienceId}/${visibility}/${personId}`;
}

export class CompanionStorage {
                   dbPath        ;
          db                      = null;
          savepointDepth = 0;
                   postCommitStack                           = [];
           domain                     ;
           living                   ;
           cognitive                ;

  constructor(dbPath        ) {
    this.dbPath = dbPath;
    this.domain = new CompanionDomainRepo(() => this.connection);
    this.living = new LivingMemoryStore(
      () => this.connection,
      (op) => this.atomic(op),
    );
    this.cognitive = new CognitiveStore(
      () => this.connection,
      (op) => this.atomic(op),
    );
  }

          ensureColumn(db              , table        , column        , definition        )       {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all()                            ;
    if (!cols.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

          migrateRecallCheckConstraintsV6(db              )       {
    const roRow = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'recall_objects'`)
      .get()                                ;
    const reRow = db
      .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'recall_edges'`)
      .get()                                ;

    const needsRo = Boolean(roRow?.sql && !roRow.sql.includes('concept_crystal'));
    const needsRe = Boolean(reRow?.sql && !reRow.sql.includes('refines'));
    if (!needsRo && !needsRe) return;

    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN IMMEDIATE');
      if (needsRo) {
        db.exec(`
          ALTER TABLE recall_objects RENAME TO recall_objects_v5_bak;
          CREATE TABLE recall_objects (
            handle            TEXT PRIMARY KEY,
            object_type       TEXT NOT NULL CHECK (object_type IN (
                                'memory', 'episode_digest', 'life_journal', 'turn_slice', 'person_card', 'worker_report',
                                'user_model', 'concept_crystal', 'procedural_policy', 'executable_skill'
                              )),
            role_id           TEXT NOT NULL REFERENCES roles(role_id),
            audience_id       TEXT NOT NULL REFERENCES audiences(audience_id),
            visibility        TEXT NOT NULL CHECK (visibility IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
            preview_text      TEXT NOT NULL,
            target_table      TEXT NOT NULL,
            target_pk         TEXT NOT NULL,
            created_at        TEXT NOT NULL
          );
          INSERT INTO recall_objects(
            handle, object_type, role_id, audience_id, visibility, preview_text, target_table, target_pk, created_at
          )
          SELECT
            handle, object_type, role_id, audience_id, visibility, preview_text, target_table, target_pk, created_at
          FROM recall_objects_v5_bak;
          DROP TABLE recall_objects_v5_bak;
          CREATE INDEX IF NOT EXISTS idx_recall_obj_scope ON recall_objects(role_id, audience_id, visibility, object_type);
        `);
      }
      if (needsRe) {
        db.exec(`
          ALTER TABLE recall_edges RENAME TO recall_edges_v5_bak;
          CREATE TABLE recall_edges (
            edge_id           INTEGER PRIMARY KEY AUTOINCREMENT,
            src_handle        TEXT NOT NULL REFERENCES recall_objects(handle) ON DELETE CASCADE,
            dst_handle        TEXT NOT NULL REFERENCES recall_objects(handle) ON DELETE CASCADE,
            edge_type         TEXT NOT NULL CHECK (edge_type IN (
                                'derived_from', 'episodic_anchor', 'cooccur', 'semantic',
                                'supersedes', 'superseded_by', 'refines', 'verifies', 'distilled_from',
                                'conflicts_with', 'causal', 'involves_person',
                                'follow_up', 'worker_artifact'
                              )),
            weight            REAL NOT NULL DEFAULT 1.0,
            valid_at          TEXT NOT NULL,
            invalid_at        TEXT,
            instruction_hint  TEXT,
            UNIQUE (src_handle, dst_handle, edge_type)
          );
          INSERT INTO recall_edges(
            src_handle, dst_handle, edge_type, weight, valid_at, invalid_at, instruction_hint
          )
          SELECT
            src_handle, dst_handle, edge_type, weight, valid_at, invalid_at, instruction_hint
          FROM recall_edges_v5_bak;
          DROP TABLE recall_edges_v5_bak;
          CREATE INDEX IF NOT EXISTS idx_edges_src_live ON recall_edges(src_handle) WHERE invalid_at IS NULL;
          CREATE INDEX IF NOT EXISTS idx_edges_dst_live ON recall_edges(dst_handle) WHERE invalid_at IS NULL;
        `);
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }
  }

  open()               {
    if (this.db !== null) return this.db;
    if (this.dbPath !== ':memory:') {
      mkdirSync(dirname(this.dbPath), { recursive: true });
    }
    const db = new DatabaseSync(this.dbPath);
    db.exec(SCHEMA_DDL);
    db.exec("DELETE FROM group_peer_days WHERE day < date('now','+8 hours','-29 days')");
    // Safe additive column migrations for v1/v2 -> v3 upgrade
    this.ensureColumn(db, 'role_life_state', 'baseline_joy', 'INTEGER NOT NULL DEFAULT 6');
    this.ensureColumn(db, 'role_life_state', 'sleep_debt_min', 'REAL NOT NULL DEFAULT 0.0');
    this.ensureColumn(db, 'role_life_state', 'interruptions', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn(db, 'role_life_state', 'early_interruptions', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn(db, 'role_life_state', 'wake_grace_until', 'TEXT');
    this.ensureColumn(db, 'role_life_state', 'sleep_started_at', 'TEXT');
    this.ensureColumn(db, 'role_life_state', 'workload_24h', 'REAL NOT NULL DEFAULT 0.0');
    this.ensureColumn(db, 'role_life_state', 'last_activity_at', 'TEXT');
    this.ensureColumn(db, 'durable_effects', 'seq', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn(db, 'durable_effects', 'since', "TEXT NOT NULL DEFAULT ''");
    // Safe additive columns for v4 (DecisionGate & background worker telemetry)
    this.ensureColumn(db, 'turn_telemetry', 'decision_backend', 'TEXT');
    this.ensureColumn(db, 'turn_telemetry', 'decision_score', 'REAL');
    this.ensureColumn(db, 'turn_telemetry', 'decision_ms', 'INTEGER');
    this.ensureColumn(db, 'turn_telemetry', 'worker_ticket_id', 'TEXT');
    this.ensureColumn(db, 'turn_telemetry', 'worker_duration_ms', 'INTEGER');
    this.ensureColumn(db, 'turn_telemetry', 'worker_reasoning_tokens', 'INTEGER');
    // Safe additive columns for v5 (LivingMemory v2 archive & active-only reinforcement)
    this.ensureColumn(db, 'memories', 'active_access_count', 'REAL NOT NULL DEFAULT 0.0');
    this.ensureColumn(db, 'memories', 'archived_at', 'TEXT');
    this.ensureColumn(db, 'memories', 'archive_reason', 'TEXT');
    // Safe v5 -> v6 upgrade for `recall_objects` & `recall_edges` CHECK constraints on existing DB files
    this.migrateRecallCheckConstraintsV6(db);
    db.prepare(
      `INSERT INTO schema_meta(key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run('schema_version', String(SCHEMA_VERSION));
    db.prepare(
      `INSERT INTO schema_meta(key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run('tokenizer_version', TOKENIZER_VERSION);
    this.db = db;
    return db;
  }

  close()       {
    if (this.db !== null) {
      this.db.close();
      this.db = null;
    }
  }

  get connection()               {
    if (this.db === null) return this.open();
    return this.db;
  }

  getDbPath()         {
    return this.dbPath;
  }

  /**
   * Nested SAVEPOINT transaction modeled after DeepSeek Super-Agent `Store.atomic()`.
   * `afterCommit()` callbacks run only after the outermost savepoint releases cleanly;
   * any rollback discards callbacks registered inside the rolled-back level.
   */
  atomic   (operation                         )    {
    const db = this.connection;
    const level = this.savepointDepth++;
    const spName = `companion_sp_${level}`;
    this.postCommitStack[level] = [];
    db.exec(`SAVEPOINT ${spName}`);
    let result   ;
    try {
      result = operation(db);
      db.exec(`RELEASE ${spName}`);
    } catch (error) {
      try {
        db.exec(`ROLLBACK TO ${spName}`);
        db.exec(`RELEASE ${spName}`);
      } catch {
        // ignore rollback error if connection closed
      }
      this.postCommitStack.splice(level, 1);
      throw error;
    } finally {
      this.savepointDepth--;
    }

    const actions = this.postCommitStack.splice(level, 1)[0] ?? [];
    if (level > 0) {
      this.postCommitStack[level - 1]?.push(...actions);
    } else {
      for (const action of actions) {
        try {
          action();
        } catch {
          // Post-commit observers must not fail an already committed transaction
        }
      }
    }
    return result;
  }

  afterCommit(action            )       {
    if (this.savepointDepth > 0) {
      this.postCommitStack[this.savepointDepth - 1]?.push(action);
    } else {
      action();
    }
  }

  transaction   (fn                         )    {
    return this.atomic(fn);
  }

  ensureScopeEntitiesInTx(
    db              ,
    params   
                              
                                  
                                             
                                             
                              
     ,
  )       {
    const nowIso = params.nowIso || new Date().toISOString();
    db.prepare(
      `INSERT OR IGNORE INTO roles(role_id, display_name, active_l0_rev, config_json, created_at, updated_at)
       VALUES (?, ?, 1, '{}', ?, ?)`,
    ).run(params.roleId, params.roleId, nowIso, nowIso);

    const ownerPersonId = params.ownerPersonId?.trim() || null;
    if (ownerPersonId) {
      const privacyHash = createHash('sha256').update(`person:${ownerPersonId}`).digest('hex');
      db.prepare(
        `INSERT OR IGNORE INTO persons(person_id, privacy_hash, canonical_name, profile_json, created_at, updated_at)
         VALUES (?, ?, ?, '{}', ?, ?)`,
      ).run(ownerPersonId, privacyHash, ownerPersonId, nowIso, nowIso);
    }

    const vis                   =
      params.visibility ??
      (params.audienceId.startsWith('isolated:') ? 'session_isolated' : 'private_only');
    const audKind                         =
      params.audienceId.startsWith('isolated:') || vis === 'session_isolated'
        ? 'session_isolated'
        : vis === 'group_public'
          ? 'group'
          : vis === 'role_shared'
            ? 'role_self'
            : 'private';

    db.prepare(
      `INSERT OR IGNORE INTO audiences(
        audience_id, role_id, kind, visibility_policy, default_person_id, external_scope, address_rules_json, created_at
      ) VALUES (?, ?, ?, ?, ?, NULL, '{}', ?)`,
    ).run(params.audienceId, params.roleId, audKind, vis, ownerPersonId, nowIso);
  }

  ensureScopeEntities(params   
                            
                                
                                           
                                           
                             
   )       {
    this.transaction((db) => {
      this.ensureScopeEntitiesInTx(db, {
        ...params,
        nowIso: params.nowIso ?? new Date().toISOString(),
      });
    });
  }

  upsertRole(role          )       {
    this.connection.prepare(
      `INSERT INTO roles(role_id, display_name, active_l0_rev, config_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(role_id) DO UPDATE SET
         display_name = excluded.display_name,
         active_l0_rev = excluded.active_l0_rev,
         config_json = excluded.config_json,
         updated_at = excluded.updated_at`,
    ).run(role.roleId, role.displayName, role.activeL0Rev, role.configJson, role.createdAt, role.updatedAt);
  }

  upsertPerson(person              )       {
    this.connection.prepare(
      `INSERT INTO persons(person_id, privacy_hash, canonical_name, profile_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(person_id) DO UPDATE SET
         canonical_name = excluded.canonical_name,
         profile_json = excluded.profile_json,
         updated_at = excluded.updated_at`,
    ).run(person.personId, person.privacyHash, person.canonicalName, person.profileJson, person.createdAt, person.updatedAt);
  }

  upsertAudience(audience                )       {
    this.connection.prepare(
      `INSERT INTO audiences(audience_id, role_id, kind, visibility_policy, default_person_id, external_scope, address_rules_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(audience_id) DO UPDATE SET
         kind = excluded.kind,
         visibility_policy = excluded.visibility_policy,
         default_person_id = excluded.default_person_id,
         external_scope = excluded.external_scope,
         address_rules_json = excluded.address_rules_json`,
    ).run(
      audience.audienceId,
      audience.roleId,
      audience.kind,
      audience.visibilityPolicy,
      audience.defaultPersonId,
      audience.externalScope,
      audience.addressRulesJson,
      audience.createdAt,
    );
  }

  bindSession(binding                )       {
    this.connection.prepare(
      `INSERT INTO session_bindings(
        session_id, role_id, audience_id, lane, locked_l0_rev, l0_hash, tools_hash,
        l1_epoch, sticky_provider, sticky_model, experiment_run_id, experiment_arm,
        last_compacted_seq, parent_session_id, fork_from_seq, controller_state_json,
        fork_inherited_at, last_active_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        role_id = excluded.role_id,
        audience_id = excluded.audience_id,
        lane = excluded.lane,
        locked_l0_rev = excluded.locked_l0_rev,
        l0_hash = excluded.l0_hash,
        tools_hash = excluded.tools_hash,
        l1_epoch = excluded.l1_epoch,
        sticky_provider = excluded.sticky_provider,
        sticky_model = excluded.sticky_model,
        experiment_run_id = excluded.experiment_run_id,
        experiment_arm = excluded.experiment_arm,
        last_compacted_seq = excluded.last_compacted_seq,
        parent_session_id = excluded.parent_session_id,
        fork_from_seq = excluded.fork_from_seq,
        controller_state_json = excluded.controller_state_json,
        fork_inherited_at = excluded.fork_inherited_at,
        last_active_at = excluded.last_active_at`,
    ).run(
      binding.sessionId,
      binding.roleId,
      binding.audienceId,
      binding.lane,
      binding.lockedL0Rev,
      binding.l0Hash,
      binding.toolsHash,
      binding.l1Epoch,
      binding.stickyProvider,
      binding.stickyModel,
      binding.experimentRunId,
      binding.experimentArm,
      binding.lastCompactedSeq,
      binding.parentSessionId,
      binding.forkFromSeq,
      binding.controllerStateJson,
      binding.forkInheritedAt,
      binding.lastActiveAt,
    );
  }

  getSessionBinding(sessionId        )                        {
    const row = this.connection.prepare(
      'SELECT * FROM session_bindings WHERE session_id = ?',
    ).get(sessionId)                                       ;
    if (!row) return null;
    return {
      sessionId: String(row.session_id),
      roleId: String(row.role_id),
      audienceId: String(row.audience_id),
      lane: row.lane                          ,
      lockedL0Rev: Number(row.locked_l0_rev),
      l0Hash: String(row.l0_hash),
      toolsHash: String(row.tools_hash),
      l1Epoch: Number(row.l1_epoch),
      stickyProvider: row.sticky_provider === null ? null : String(row.sticky_provider),
      stickyModel: row.sticky_model === null ? null : String(row.sticky_model),
      experimentRunId: row.experiment_run_id === null ? null : String(row.experiment_run_id),
      experimentArm: row.experiment_arm === null ? null : String(row.experiment_arm),
      lastCompactedSeq: Number(row.last_compacted_seq),
      parentSessionId: row.parent_session_id === null ? null : String(row.parent_session_id),
      forkFromSeq: row.fork_from_seq === null ? null : Number(row.fork_from_seq),
      controllerStateJson: String(row.controller_state_json),
      forkInheritedAt: row.fork_inherited_at === null ? null : String(row.fork_inherited_at),
      lastActiveAt: String(row.last_active_at),
    };
  }

  /**
   * Atomically inherit parent L0/L1/sticky model/controller state for a DSH Fork session
   * so counterfactual ablation experiments share identical pre-fork prefixes.
   */
  forkSessionBinding(
    parentSessionId        ,
    childSessionId        ,
    forkFromSeq        ,
    overrides               ,
  )                 {
    return this.transaction(() => {
      const parent = this.getSessionBinding(parentSessionId);
      if (parent === null) {
        throw new Error(`Parent session binding not found: ${parentSessionId}`);
      }
      const child                 = {
        ...parent,
        sessionId: childSessionId,
        experimentRunId: overrides.experimentRunId ?? parent.experimentRunId,
        experimentArm: overrides.experimentArm ?? parent.experimentArm,
        parentSessionId,
        forkFromSeq,
        forkInheritedAt: overrides.nowIso,
        lastActiveAt: overrides.nowIso,
      };
      this.bindSession(child);
      return child;
    });
  }

          weaveAnchorAndPersonInTx(
    db              ,
    params   
                                 
                             
                              
                                  
                                            
                                            
                                  
                                                    
     ,
  )       {
    if (params.anchor) {
      db.prepare(
        `INSERT INTO episodic_anchors(
          anchor_id, mem_id, session_id, start_seq, end_seq, speaker_person_id, excerpt_sha256, occurred_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(anchor_id) DO NOTHING`,
      ).run(
        params.anchor.anchorId,
        params.memId,
        params.anchor.sessionId,
        params.anchor.startSeq,
        params.anchor.endSeq,
        params.anchor.speakerPersonId,
        params.anchor.excerptSha256,
        params.anchor.occurredAt,
      );

      const sliceHandle = `slice/${params.anchor.anchorId}`;
      const slicePreview = `Turn slice ${params.anchor.sessionId} [seq ${params.anchor.startSeq}..${params.anchor.endSeq}]`;
      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'turn_slice', ?, ?, ?, ?, 'episodic_anchors', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
      ).run(
        sliceHandle,
        params.roleId,
        params.audienceId,
        params.visibility,
        slicePreview.slice(0, 160),
        params.anchor.anchorId,
        params.anchor.occurredAt,
      );

      db.prepare(
        `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
         VALUES (?, ?, 'episodic_anchor', 1.0, ?, 'Inspect originating turn slice provenance')
         ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET
           weight = excluded.weight,
           invalid_at = NULL`,
      ).run(params.srcHandle, sliceHandle, params.ingestedAt);
    }

    if (params.ownerPersonId) {
      const personRow = db
        .prepare('SELECT canonical_name FROM persons WHERE person_id = ?')
        .get(params.ownerPersonId)                                           ;
      if (personRow) {
        const personHandle = buildScopedPersonHandle(
          params.audienceId,
          params.visibility,
          params.ownerPersonId,
        );
        const personPreview = `Person card: ${String(personRow.canonical_name ?? params.ownerPersonId)}`;
        db.prepare(
          `INSERT INTO recall_objects(
            handle, object_type, role_id, audience_id, visibility, preview_text,
            target_table, target_pk, created_at
          ) VALUES (?, 'person_card', ?, ?, ?, ?, 'persons', ?, ?)
          ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
        ).run(
          personHandle,
          params.roleId,
          params.audienceId,
          params.visibility,
          personPreview.slice(0, 160),
          params.ownerPersonId,
          params.ingestedAt,
        );

        db.prepare(
          `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
           VALUES (?, ?, 'involves_person', 0.9, ?, 'Inspect scoped person profile card')
           ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET
             weight = excluded.weight,
             invalid_at = NULL`,
        ).run(params.srcHandle, personHandle, params.ingestedAt);
      }
    }
  }

  insertMemory(input                   )         {
    const handle = `mem/${input.memId}`;
    this.transaction((db) => {
      this.ensureScopeEntitiesInTx(db, {
        roleId: input.roleId,
        audienceId: input.audienceId,
        visibility: input.visibility,
        ownerPersonId: input.ownerPersonId ?? null,
        nowIso: input.ingestedAt,
      });

      const existing = db
        .prepare('SELECT mem_id FROM memories WHERE mem_id = ?')
        .get(input.memId)                                   ;
      if (existing?.mem_id) {
        db.prepare(
          `UPDATE memories
           SET validated_count = validated_count + 1,
               last_hit_at = ?
           WHERE mem_id = ?`,
        ).run(input.ingestedAt, input.memId);
        this.weaveAnchorAndPersonInTx(db, {
          srcHandle: handle,
          memId: input.memId,
          roleId: input.roleId,
          audienceId: input.audienceId,
          visibility: input.visibility,
          ownerPersonId: input.ownerPersonId ?? null,
          ingestedAt: input.ingestedAt,
          anchor: input.anchor,
        });
        return;
      }

      db.prepare(
        `INSERT INTO memories(
          mem_id, role_id, audience_id, visibility, owner_person_id, kind, epistemic_kind,
          title, content, first_person_cue, spoken_prefix, checksum, event_at, ingested_at,
          valid_to, status, valence, arousal, importance, confidence, half_life_days,
          essential, source_session_id, source_kind
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.memId,
        input.roleId,
        input.audienceId,
        input.visibility,
        input.ownerPersonId ?? null,
        input.kind,
        input.epistemicKind,
        input.title,
        input.content,
        input.firstPersonCue,
        input.spokenPrefix ?? '',
        input.checksum,
        input.eventAt ?? null,
        input.ingestedAt,
        input.validTo ?? null,
        input.status ?? 'active',
        input.valence ?? 0.0,
        input.arousal ?? 0.2,
        input.importance ?? 0.5,
        input.confidence ?? 1.0,
        input.halfLifeDays ?? 28.0,
        input.essential ? 1 : 0,
        input.sourceSessionId ?? null,
        input.sourceKind,
      );

      const ftsDoc = tokensToFtsDoc(
        tokenize(`${input.title} ${input.content} ${input.spokenPrefix ?? ''}`),
      );
      db.prepare('INSERT INTO memories_fts(mem_id, tokens) VALUES (?, ?)').run(
        input.memId,
        ftsDoc,
      );

      const preview = input.firstPersonCue.slice(0, 160);
      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'memory', ?, ?, ?, ?, 'memories', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET
          preview_text = excluded.preview_text`,
      ).run(
        handle,
        input.roleId,
        input.audienceId,
        input.visibility,
        preview,
        input.memId,
        input.ingestedAt,
      );

      this.weaveAnchorAndPersonInTx(db, {
        srcHandle: handle,
        memId: input.memId,
        roleId: input.roleId,
        audienceId: input.audienceId,
        visibility: input.visibility,
        ownerPersonId: input.ownerPersonId ?? null,
        ingestedAt: input.ingestedAt,
        anchor: input.anchor,
      });
    });
    return handle;
  }

  registerEpisodeDigest(input                            )         {
    const cleanId = input.digestId.replace(/^ep\//, '');
    const handle = `ep/${cleanId}`;
    const memId = `ep_${cleanId}`;
    const summary = input.summary.trim() || input.title.trim();
    const checksum = createHash('sha256')
      .update(`episode_digest|${cleanId}|${summary}`)
      .digest('hex');
    const excerptSha256 =
      input.excerptSha256 ??
      createHash('sha256')
        .update(`${input.sessionId}:${input.startSeq}:${input.endSeq}:${summary}`)
        .digest('hex');

    this.transaction((db) => {
      this.ensureScopeEntitiesInTx(db, {
        roleId: input.roleId,
        audienceId: input.audienceId,
        visibility: input.visibility,
        ownerPersonId: input.ownerPersonId ?? null,
        nowIso: input.nowIso,
      });

      const existing = db
        .prepare('SELECT mem_id FROM memories WHERE mem_id = ?')
        .get(memId)                                   ;
      if (!existing?.mem_id) {
        db.prepare(
          `INSERT INTO memories(
            mem_id, role_id, audience_id, visibility, owner_person_id, kind, epistemic_kind,
            title, content, first_person_cue, spoken_prefix, checksum, event_at, ingested_at,
            status, valence, arousal, importance, confidence, half_life_days, essential,
            source_session_id, source_kind
          ) VALUES (?, ?, ?, ?, ?, 'episode', 'reality', ?, ?, ?, '前情摘要：', ?, ?, ?, 'active', 0.0, 0.25, 0.65, 0.95, 60.0, 0, ?, 'episode_digest')`,
        ).run(
          memId,
          input.roleId,
          input.audienceId,
          input.visibility,
          input.ownerPersonId ?? null,
          input.title.slice(0, 80),
          summary,
          summary.slice(0, 140),
          checksum,
          input.nowIso,
          input.nowIso,
          input.sessionId,
        );

        const ftsDoc = tokensToFtsDoc(tokenize(`${input.title} ${summary}`));
        db.prepare('INSERT INTO memories_fts(mem_id, tokens) VALUES (?, ?)').run(memId, ftsDoc);
      }

      db.prepare(
        `INSERT INTO recall_objects(
          handle, object_type, role_id, audience_id, visibility, preview_text,
          target_table, target_pk, created_at
        ) VALUES (?, 'episode_digest', ?, ?, ?, ?, 'memories', ?, ?)
        ON CONFLICT(handle) DO UPDATE SET preview_text = excluded.preview_text`,
      ).run(
        handle,
        input.roleId,
        input.audienceId,
        input.visibility,
        summary.slice(0, 160),
        memId,
        input.nowIso,
      );

      this.weaveAnchorAndPersonInTx(db, {
        srcHandle: handle,
        memId,
        roleId: input.roleId,
        audienceId: input.audienceId,
        visibility: input.visibility,
        ownerPersonId: input.ownerPersonId ?? null,
        ingestedAt: input.nowIso,
        anchor: {
          anchorId: `anc_${memId}`,
          sessionId: input.sessionId,
          startSeq: input.startSeq,
          endSeq: input.endSeq,
          speakerPersonId: input.ownerPersonId ?? null,
          excerptSha256,
          occurredAt: input.nowIso,
        },
      });

      for (const memHandle of input.derivedMemoryHandles ?? []) {
        const target = db
          .prepare(
            `SELECT handle FROM recall_objects
             WHERE handle = ? AND role_id = ? AND audience_id = ? AND visibility = ?`,
          )
          .get(memHandle, input.roleId, input.audienceId, input.visibility)   
                               
                     ;
        if (!target?.handle) continue;
        db.prepare(
          `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
           VALUES (?, ?, 'derived_from', 1.0, ?, 'Expand memory atom distilled from this episode')
           ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET
             weight = excluded.weight,
             invalid_at = NULL`,
        ).run(handle, memHandle, input.nowIso);
      }
    });

    return handle;
  }

  upsertMemoryVecChunk(input                           )          {
    const chunkSeq = input.chunkSeq ?? 0;
    const f32 =
      input.embedding instanceof Float32Array
        ? input.embedding
        : Float32Array.from(input.embedding);
    if (f32.length === 0) return false;

    const existing = this.connection
      .prepare(
        `SELECT content_hash FROM memories_vec_chunks
         WHERE mem_id = ? AND chunk_seq = ? AND model_id = ?`,
      )
      .get(input.memId, chunkSeq, input.modelId)                                         ;
    if (existing?.content_hash === input.contentHash) {
      return false;
    }

    const blob = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
    this.connection
      .prepare(
        `INSERT INTO memories_vec_chunks(
          mem_id, chunk_seq, chunk_text, model_id, dims, embedding, content_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(mem_id, chunk_seq, model_id) DO UPDATE SET
          chunk_text = excluded.chunk_text,
          dims = excluded.dims,
          embedding = excluded.embedding,
          content_hash = excluded.content_hash`,
      )
      .run(
        input.memId,
        chunkSeq,
        input.chunkText.slice(0, 600),
        input.modelId,
        f32.length,
        blob,
        input.contentHash,
      );
    return true;
  }

  recordMemoryHit(memId        , nowIso        )       {
    this.connection
      .prepare(
        `UPDATE memories
         SET hit_count = hit_count + 1,
             last_hit_at = ?
         WHERE mem_id = ?`,
      )
      .run(nowIso, memId);
  }

  applyConsolidationIntents(
    intents                     ,
    nowIso        ,
  )                           {
    return this.transaction((db) => {
      let updatedMemories = 0;
      let insertedConflicts = 0;
      let linkedEdges = 0;
      let invalidatedEdges = 0;

      const updateStmt = db.prepare(
        `UPDATE memories
         SET half_life_days = ?,
             relevancy = ?,
             status = ?,
             valid_to = COALESCE(?, valid_to),
             closed_at = COALESCE(?, closed_at),
             superseded_by = COALESCE(?, superseded_by)
         WHERE mem_id = ?`,
      );

      for (const u of intents.memoryUpdates) {
        const halfLife = Math.max(1.0, Math.min(3650.0, Number(u.nextHalfLifeDays) || 28.0));
        const relevancy = Math.max(0.5, Math.min(1.5, Number(u.nextRelevancy) || 1.0));
        const res = updateStmt.run(
          halfLife,
          relevancy,
          u.nextStatus,
          u.validTo,
          u.closedAt,
          u.supersededBy,
          u.memId,
        );
        if (Number(res.changes) > 0) updatedMemories += 1;
      }

      const conflictStmt = db.prepare(
        `INSERT INTO memory_conflicts(
          conflict_id, new_mem_id, old_mem_id, basis, evidence_json,
          pre_verdict, pre_reason, status, decided_by, created_at, decided_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(conflict_id) DO NOTHING`,
      );

      for (const c of intents.newConflicts) {
        const decided = c.status !== 'pending';
        const res = conflictStmt.run(
          c.conflictId,
          c.newMemId,
          c.oldMemId,
          c.basis,
          c.evidenceJson,
          c.preVerdict,
          c.preReason,
          c.status,
          decided ? 'consolidator_auto' : null,
          nowIso,
          decided ? nowIso : null,
        );
        if (Number(res.changes) > 0) insertedConflicts += 1;
      }

      const checkObjStmt = db.prepare('SELECT handle FROM recall_objects WHERE handle = ?');
      const edgeStmt = db.prepare(
        `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET
           weight = excluded.weight,
           invalid_at = NULL,
           instruction_hint = COALESCE(excluded.instruction_hint, recall_edges.instruction_hint)`,
      );

      for (const e of intents.edgeIntents) {
        const srcOk = checkObjStmt.get(e.srcHandle)                                   ;
        const dstOk = checkObjStmt.get(e.dstHandle)                                   ;
        if (!srcOk?.handle || !dstOk?.handle) continue;
        edgeStmt.run(
          e.srcHandle,
          e.dstHandle,
          e.edgeType,
          e.weight,
          e.validAt || nowIso,
          e.instructionHint ?? null,
        );
        linkedEdges += 1;
      }

      const invStmt = db.prepare(
        `UPDATE recall_edges
         SET invalid_at = ?
         WHERE src_handle = ? AND dst_handle = ? AND edge_type = ? AND invalid_at IS NULL`,
      );
      for (const inv of intents.invalidateEdges ?? []) {
        const res = invStmt.run(nowIso, inv.srcHandle, inv.dstHandle, inv.edgeType);
        invalidatedEdges += Number(res.changes);
      }

      return { updatedMemories, insertedConflicts, linkedEdges, invalidatedEdges };
    });
  }

  getMemoryById(memId        )                                 {
    const row = this.connection
      .prepare('SELECT * FROM memories WHERE mem_id = ?')
      .get(memId)                                       ;
    return row ? { ...row } : null;
  }

  listMemoryConflicts(roleId        , audienceId        )                            {
    const rows = this.connection
      .prepare(
        `SELECT c.*
         FROM memory_conflicts c
         JOIN memories m ON m.mem_id = c.new_mem_id
         WHERE m.role_id = ? AND m.audience_id = ?
         ORDER BY c.created_at DESC`,
      )
      .all(roleId, audienceId)                             ;
    return rows.map((r) => ({ ...r }));
  }

  registerRecallObject(obj              )       {
    this.connection.prepare(
      `INSERT INTO recall_objects(
        handle, object_type, role_id, audience_id, visibility, preview_text, target_table, target_pk, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(handle) DO UPDATE SET
        preview_text = excluded.preview_text`,
    ).run(
      obj.handle,
      obj.objectType,
      obj.roleId,
      obj.audienceId,
      obj.visibility,
      obj.previewText.slice(0, 160),
      obj.targetTable,
      obj.targetPk,
      obj.createdAt,
    );
  }

  linkRecallEdge(params   
                               
                               
                              
                             
                             
                                             
   )       {
    this.connection.prepare(
      `INSERT INTO recall_edges(src_handle, dst_handle, edge_type, weight, valid_at, instruction_hint)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(src_handle, dst_handle, edge_type) DO UPDATE SET
         weight = excluded.weight,
         invalid_at = NULL,
         instruction_hint = COALESCE(excluded.instruction_hint, recall_edges.instruction_hint)`,
    ).run(
      params.srcHandle,
      params.dstHandle,
      params.edgeType,
      params.weight ?? 1.0,
      params.validAt,
      params.instructionHint ?? null,
    );
  }

  getRecallObjectWithAcl(
    handle        ,
    scope   
                              
                                  
                                                                
                                                
     ,
  )   
                                  
                                                    
                                                               
                                                               
           {
    if (scope.allowedVisibilities.length === 0) return null;
    const strictPrivacy = scope.strictPrivacyIsolation !== false;
    const placeholders = scope.allowedVisibilities.map(() => '?').join(',');
    const row = (
      strictPrivacy
        ? this.connection
            .prepare(
              `SELECT * FROM recall_objects
               WHERE handle = ? AND role_id = ? AND audience_id = ? AND visibility IN (${placeholders})`,
            )
            .get(handle, scope.roleId, scope.audienceId, ...scope.allowedVisibilities)
        : this.connection
            .prepare(
              `SELECT * FROM recall_objects
               WHERE handle = ? AND role_id = ? AND visibility IN (${placeholders})`,
            )
            .get(handle, scope.roleId, ...scope.allowedVisibilities)
    )                                       ;
    if (!row) return null;

    const object               = {
      handle: String(row.handle),
      objectType: row.object_type                              ,
      roleId: String(row.role_id),
      audienceId: String(row.audience_id),
      visibility: row.visibility                    ,
      previewText: String(row.preview_text),
      targetTable: String(row.target_table),
      targetPk: String(row.target_pk),
      createdAt: String(row.created_at),
    };

    let detail                                 = null;
    if (object.targetTable === 'memories') {
      const mem = this.connection.prepare(
        `SELECT mem_id, kind, epistemic_kind, title, content, first_person_cue, event_at, ingested_at,
                valid_to, closed_at, status, superseded_by, valence, arousal, importance, confidence,
                half_life_days, validated_count, hit_count, relevancy, essential, source_session_id, source_kind
         FROM memories WHERE mem_id = ?`,
      ).get(object.targetPk)                                       ;
      detail = mem ? { ...mem } : null;
    } else if (object.targetTable === 'episodic_anchors') {
      const anc = this.connection.prepare(
        `SELECT anchor_id, mem_id, session_id, start_seq, end_seq, speaker_person_id, excerpt_sha256, occurred_at
         FROM episodic_anchors WHERE anchor_id = ?`,
      ).get(object.targetPk)                                       ;
      if (anc) {
        detail = {
          ...anc,
          kind: 'turn_slice',
          content:
            `Turn slice provenance: session=${String(anc.session_id)}, seq=${Number(anc.start_seq)}..${Number(anc.end_seq)}, ` +
            `speaker=${anc.speaker_person_id ? String(anc.speaker_person_id) : 'unknown'}, ` +
            `occurred_at=${String(anc.occurred_at)}, sha256=${String(anc.excerpt_sha256).slice(0, 16)}`,
        };
      }
    } else if (object.targetTable === 'persons') {
      const person = this.connection.prepare(
        `SELECT person_id, canonical_name, profile_json, created_at, updated_at
         FROM persons WHERE person_id = ?`,
      ).get(object.targetPk)                                       ;
      if (person) {
        detail = {
          ...person,
          kind: 'person_card',
          content: `Person: ${String(person.canonical_name)} (id=${String(person.person_id)})\nProfile: ${String(person.profile_json)}`,
        };
      }
    } else if (object.targetTable === 'idiographic_user_models') {
      const um = this.connection
        .prepare('SELECT * FROM idiographic_user_models WHERE model_id = ?')
        .get(object.targetPk)                                       ;
      if (um) {
        detail = {
          ...um,
          kind: 'user_model',
          content: `Idiographic User Model v${Number(um.version ?? 1)} [${String(um.status)}]\nPredictionErrorEMA=${Number(um.prediction_error_ema ?? 0).toFixed(4)}\n${String(um.model_json)}`,
        };
      }
    } else if (object.targetTable === 'concept_crystals') {
      const cry = this.connection
        .prepare('SELECT * FROM concept_crystals WHERE crystal_id = ?')
        .get(object.targetPk)                                       ;
      if (cry) {
        detail = {
          ...cry,
          kind: String(cry.kind ?? 'concept_crystal'),
          content: [
            `[${String(cry.kind)} | ${String(cry.status)} | conf=${Number(cry.confidence ?? 0.5).toFixed(2)}] ${String(cry.name)}`,
            `Definition: ${String(cry.definition)}`,
            cry.boundaries ? `Boundaries: ${String(cry.boundaries)}` : '',
            `Counterexamples: ${String(cry.counterexamples_json ?? '[]')}`,
            `DerivationSteps: ${String(cry.derivation_steps_json ?? '[]')}`,
          ]
            .filter(Boolean)
            .join('\n'),
        };
      }
    } else if (object.targetTable === 'rsi_map_elites') {
      const pol = this.connection
        .prepare('SELECT * FROM rsi_map_elites WHERE policy_id = ?')
        .get(object.targetPk)                                       ;
      if (pol) {
        detail = {
          ...pol,
          kind: 'procedural_policy',
          content: `[MAP-Elites ${String(pol.niche_key)} | ${String(pol.target_layer)} | ${String(pol.status)} | qd=${Number(pol.qd_score ?? 0).toFixed(3)}]\n${String(pol.patch_content)}${pol.memory_params_json ? `\nMemoryParams: ${String(pol.memory_params_json)}` : ''}`,
        };
      }
    } else if (object.targetTable === 'executable_skills') {
      const skl = this.connection
        .prepare('SELECT * FROM executable_skills WHERE skill_id = ?')
        .get(object.targetPk)                                       ;
      if (skl) {
        detail = {
          ...skl,
          kind: 'executable_skill',
          content: [
            `[Executable Skill | ${String(skl.status)} | tool=${String(skl.tool_name)} | kind=${String(skl.skill_kind)}] ${String(skl.name)}`,
            `Description: ${String(skl.description)}`,
            `InputSchema: ${String(skl.input_schema_json)}`,
            `OutputSchema: ${String(skl.output_schema_json)}`,
            `CodeSHA256: ${String(skl.code_sha256).slice(0, 16)}`,
          ].join('\n'),
        };
      }
    }

    const outgoingEdges = (
      strictPrivacy
        ? this.connection
            .prepare(
              `SELECT e.dst_handle, e.edge_type, e.weight, e.instruction_hint, o.preview_text, o.object_type
               FROM recall_edges e
               JOIN recall_objects o ON o.handle = e.dst_handle
               WHERE e.src_handle = ? AND e.invalid_at IS NULL
                 AND o.role_id = ? AND o.audience_id = ? AND o.visibility IN (${placeholders})
               ORDER BY e.weight DESC LIMIT 12`,
            )
            .all(handle, scope.roleId, scope.audienceId, ...scope.allowedVisibilities)
        : this.connection
            .prepare(
              `SELECT e.dst_handle, e.edge_type, e.weight, e.instruction_hint, o.preview_text, o.object_type
               FROM recall_edges e
               JOIN recall_objects o ON o.handle = e.dst_handle
               WHERE e.src_handle = ? AND e.invalid_at IS NULL
                 AND o.role_id = ? AND o.visibility IN (${placeholders})
               ORDER BY e.weight DESC LIMIT 12`,
            )
            .all(handle, scope.roleId, ...scope.allowedVisibilities)
    )                             ;

    const incomingEdges = (
      strictPrivacy
        ? this.connection
            .prepare(
              `SELECT e.src_handle, e.edge_type, e.weight, e.instruction_hint, o.preview_text, o.object_type
               FROM recall_edges e
               JOIN recall_objects o ON o.handle = e.src_handle
               WHERE e.dst_handle = ? AND e.invalid_at IS NULL
                 AND o.role_id = ? AND o.audience_id = ? AND o.visibility IN (${placeholders})
               ORDER BY e.weight DESC LIMIT 12`,
            )
            .all(handle, scope.roleId, scope.audienceId, ...scope.allowedVisibilities)
        : this.connection
            .prepare(
              `SELECT e.src_handle, e.edge_type, e.weight, e.instruction_hint, o.preview_text, o.object_type
               FROM recall_edges e
               JOIN recall_objects o ON o.handle = e.src_handle
               WHERE e.dst_handle = ? AND e.invalid_at IS NULL
                 AND o.role_id = ? AND o.visibility IN (${placeholders})
               ORDER BY e.weight DESC LIMIT 12`,
            )
            .all(handle, scope.roleId, ...scope.allowedVisibilities)
    )                             ;

    return { object, detail, outgoingEdges, incomingEdges };
  }

  saveGovernanceSnapshot(theta                         )       {
    this.connection.prepare(
      `INSERT INTO governance_snapshots(
        theta_hash, role_id, audience_kind, port_isolation, tools_hash, entry_tier,
        quota_pool_mode, quota_ceiling_tokens, quota_reset_cron, rate_limit_rpm, rate_limit_tpm,
        retention_mode, model_lineage_json, governance_lineage_json,
        author_effective_at, user_disclosed_at, disclosure_channel, is_silent_undated_shift
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(theta_hash) DO UPDATE SET
        user_disclosed_at = COALESCE(excluded.user_disclosed_at, governance_snapshots.user_disclosed_at),
        disclosure_channel = COALESCE(excluded.disclosure_channel, governance_snapshots.disclosure_channel),
        is_silent_undated_shift = CASE WHEN COALESCE(excluded.user_disclosed_at,
          governance_snapshots.user_disclosed_at) IS NULL THEN 1 ELSE 0 END`,
    ).run(
      theta.thetaHash,
      theta.roleId,
      theta.audienceKind,
      theta.portIsolation,
      theta.toolsHash,
      theta.entryTier,
      theta.quotaPoolMode,
      theta.quotaCeilingTokens,
      theta.quotaResetCron,
      theta.rateLimitRpm,
      theta.rateLimitTpm,
      theta.retentionMode,
      JSON.stringify(theta.modelLineage),
      JSON.stringify(theta.governanceLineage),
      theta.authorEffectiveAt,
      theta.userDisclosedAt,
      theta.disclosureChannel,
      theta.isSilentUndatedShift ? 1 : 0,
    );
  }

  recordChannelObservation(obs                    )       {
    this.connection.prepare(
      `INSERT INTO channel_observations(
        obs_id, session_id, role_id, audience_id, person_id, theta_hash,
        missingness_class, outcome_code, veto_layer, attack_onset_to_cutoff_sec,
        occurred_at, notes_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(obs_id) DO UPDATE SET
        missingness_class = excluded.missingness_class,
        outcome_code = excluded.outcome_code,
        veto_layer = excluded.veto_layer,
        occurred_at = excluded.occurred_at,
        notes_json = excluded.notes_json`,
    ).run(
      obs.obsId,
      obs.sessionId,
      obs.roleId,
      obs.audienceId,
      obs.personId,
      obs.thetaHash,
      obs.missingnessClass,
      obs.outcomeCode,
      obs.vetoLayer,
      obs.attackOnsetToCutoffSec,
      obs.occurredAt,
      obs.notesJson,
    );
  }

  saveLockedL0Revision(rev                   )       {
    this.transaction((db) => {
      const existing = db.prepare(
        'SELECT locked FROM role_l0_revisions WHERE role_id = ? AND rev = ?',
      ).get(rev.roleId, rev.rev)                                   ;
      if (existing && Number(existing.locked) === 1) {
        throw new Error(`L0 revision ${rev.roleId}@v${rev.rev} is locked and immutable`);
      }

      db.prepare(
        `INSERT INTO role_l0_revisions(
          role_id, rev, l0_hash, spec_json, rendered_l0_text, fingerprint_json,
          source_seed_json, compiler_model, locked, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(role_id, rev) DO UPDATE SET
          l0_hash = excluded.l0_hash,
          spec_json = excluded.spec_json,
          rendered_l0_text = excluded.rendered_l0_text,
          fingerprint_json = excluded.fingerprint_json,
          source_seed_json = excluded.source_seed_json,
          compiler_model = excluded.compiler_model,
          locked = excluded.locked`,
      ).run(
        rev.roleId,
        rev.rev,
        rev.l0Hash,
        rev.specJson,
        rev.renderedL0Text,
        rev.fingerprintJson,
        rev.sourceSeedJson,
        rev.compilerModel,
        rev.locked ? 1 : 0,
        rev.createdAt,
      );

      db.prepare(
        'UPDATE roles SET active_l0_rev = ?, updated_at = ? WHERE role_id = ?',
      ).run(rev.rev, rev.createdAt, rev.roleId);
    });
  }

  getL0Revision(roleId        , rev        )                           {
    const row = this.connection.prepare(
      'SELECT * FROM role_l0_revisions WHERE role_id = ? AND rev = ?',
    ).get(roleId, rev)                                       ;
    return row ? this.mapL0Row(row) : null;
  }

  getActiveL0Revision(roleId        )                           {
    const row = this.connection.prepare(
      `SELECT l.* FROM role_l0_revisions l
       JOIN roles r ON r.role_id = l.role_id AND r.active_l0_rev = l.rev
       WHERE l.role_id = ?`,
    ).get(roleId)                                       ;
    if (row) return this.mapL0Row(row);

    const latest = this.connection.prepare(
      'SELECT * FROM role_l0_revisions WHERE role_id = ? ORDER BY rev DESC LIMIT 1',
    ).get(roleId)                                       ;
    return latest ? this.mapL0Row(latest) : null;
  }

          mapL0Row(row                         )                    {
    return {
      roleId: String(row.role_id),
      rev: Number(row.rev),
      l0Hash: String(row.l0_hash),
      specJson: String(row.spec_json),
      renderedL0Text: String(row.rendered_l0_text),
      fingerprintJson: String(row.fingerprint_json),
      sourceSeedJson: String(row.source_seed_json),
      compilerModel: String(row.compiler_model),
      locked: Number(row.locked) === 1,
      createdAt: String(row.created_at),
    };
  }

  upsertEvolvedConstraint(rec                         )       {
    this.connection.prepare(
      `INSERT INTO evolved_constraints(
        constraint_id, role_id, audience_id, person_id, field_type, target_layer,
        status, generation, parent_constraint_id, constraint_text, origin_deficit,
        l0_consistency_score, pareto_vector_json, baseline_vector_json, stale_cycles,
        theta_hash, created_at, activated_at, pruned_at, prune_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(constraint_id) DO UPDATE SET
        status = excluded.status,
        generation = excluded.generation,
        parent_constraint_id = excluded.parent_constraint_id,
        constraint_text = excluded.constraint_text,
        l0_consistency_score = excluded.l0_consistency_score,
        pareto_vector_json = excluded.pareto_vector_json,
        baseline_vector_json = excluded.baseline_vector_json,
        stale_cycles = excluded.stale_cycles,
        theta_hash = excluded.theta_hash,
        activated_at = COALESCE(excluded.activated_at, evolved_constraints.activated_at),
        pruned_at = COALESCE(excluded.pruned_at, evolved_constraints.pruned_at),
        prune_reason = COALESCE(excluded.prune_reason, evolved_constraints.prune_reason)`,
    ).run(
      rec.constraintId,
      rec.roleId,
      rec.audienceId,
      rec.personId,
      rec.fieldType,
      rec.targetLayer,
      rec.status,
      rec.generation,
      rec.parentConstraintId,
      rec.constraintText,
      rec.originDeficit,
      rec.l0ConsistencyScore,
      rec.paretoVectorJson,
      rec.baselineVectorJson,
      rec.staleCycles,
      rec.thetaHash,
      rec.createdAt,
      rec.activatedAt,
      rec.prunedAt,
      rec.pruneReason,
    );
  }

  listEvolvedConstraints(
    roleId        ,
    audienceId        ,
    statuses                                     ,
  )                            {
    let sql = 'SELECT * FROM evolved_constraints WHERE role_id = ? AND audience_id = ?';
    const args            = [roleId, audienceId];
    if (statuses && statuses.length > 0) {
      const ph = statuses.map(() => '?').join(',');
      sql += ` AND status IN (${ph})`;
      args.push(...statuses);
    }
    sql += ' ORDER BY created_at ASC, constraint_id ASC';
    const rows = this.connection.prepare(sql).all(...(args         ))                             ;
    return rows.map((r) => ({
      constraintId: String(r.constraint_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      personId: r.person_id === null ? null : String(r.person_id),
      fieldType: r.field_type                                        ,
      targetLayer: r.target_layer                                          ,
      status: r.status                           ,
      generation: Number(r.generation),
      parentConstraintId: r.parent_constraint_id === null ? null : String(r.parent_constraint_id),
      constraintText: String(r.constraint_text),
      originDeficit: String(r.origin_deficit),
      l0ConsistencyScore: Number(r.l0_consistency_score),
      paretoVectorJson: String(r.pareto_vector_json),
      baselineVectorJson: String(r.baseline_vector_json),
      staleCycles: Number(r.stale_cycles),
      thetaHash: r.theta_hash === null ? null : String(r.theta_hash),
      createdAt: String(r.created_at),
      activatedAt: r.activated_at === null ? null : String(r.activated_at),
      prunedAt: r.pruned_at === null ? null : String(r.pruned_at),
      pruneReason: r.prune_reason === null ? null : String(r.prune_reason),
    }));
  }

  recordEvolutionCycle(cycle                   )       {
    this.connection.prepare(
      `INSERT INTO evolution_cycles(
        cycle_id, role_id, audience_id, mode, input_summary_json,
        proposed_count, promoted_ids_json, pruned_ids_json, rejected_l0_ids_json,
        active_constraints_hash, theta_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cycle_id) DO UPDATE SET
        input_summary_json = excluded.input_summary_json,
        proposed_count = excluded.proposed_count,
        promoted_ids_json = excluded.promoted_ids_json,
        pruned_ids_json = excluded.pruned_ids_json,
        rejected_l0_ids_json = excluded.rejected_l0_ids_json,
        active_constraints_hash = excluded.active_constraints_hash,
        theta_hash = excluded.theta_hash,
        created_at = excluded.created_at`,
    ).run(
      cycle.cycleId,
      cycle.roleId,
      cycle.audienceId,
      cycle.mode,
      cycle.inputSummaryJson,
      cycle.proposedCount,
      cycle.promotedIdsJson,
      cycle.prunedIdsJson,
      cycle.rejectedL0IdsJson,
      cycle.activeConstraintsHash,
      cycle.thetaHash,
      cycle.createdAt,
    );
  }

  listRecentEvolutionCycles(roleId        , audienceId        , limit = 6)                      {
    const rows = this.connection.prepare(
      `SELECT * FROM evolution_cycles
       WHERE role_id = ? AND audience_id = ?
       ORDER BY created_at DESC, cycle_id DESC LIMIT ?`,
    ).all(roleId, audienceId, Math.max(1, limit))                             ;
    return rows.reverse().map((r) => ({
      cycleId: String(r.cycle_id),
      roleId: String(r.role_id),
      audienceId: String(r.audience_id),
      mode: r.mode                 ,
      inputSummaryJson: String(r.input_summary_json),
      proposedCount: Number(r.proposed_count),
      promotedIdsJson: String(r.promoted_ids_json),
      prunedIdsJson: String(r.pruned_ids_json),
      rejectedL0IdsJson: String(r.rejected_l0_ids_json),
      activeConstraintsHash: String(r.active_constraints_hash),
      thetaHash: r.theta_hash === null ? null : String(r.theta_hash),
      createdAt: String(r.created_at),
    }));
  }

  getGroupInterjectionLedger(roleId        , audienceId        )                                    {
    const row = this.connection.prepare(
      'SELECT * FROM group_interjection_ledger WHERE role_id = ? AND audience_id = ?',
    ).get(roleId, audienceId)                                       ;
    if (!row) return null;
    return {
      roleId: String(row.role_id),
      audienceId: String(row.audience_id),
      dayKey: String(row.day_key),
      usedToday: Number(row.used_today),
      weight: Number(row.weight),
      acknowledgedCount: Number(row.acknowledged_count),
      ignoredCount: Number(row.ignored_count),
      refusalCount: Number(row.refusal_count),
      floodTriggerCount: Number(row.flood_trigger_count),
      lastActAt: row.last_act_at === null ? null : String(row.last_act_at),
      recentReplyTimestampsJson: String(row.recent_reply_timestamps_json),
      awaitingJson: row.awaiting_json === null ? null : String(row.awaiting_json),
      updatedAt: String(row.updated_at),
    };
  }

  saveGroupInterjectionLedger(row                            )       {
    this.connection.prepare(
      `INSERT INTO group_interjection_ledger(
        role_id, audience_id, day_key, used_today, weight,
        acknowledged_count, ignored_count, refusal_count, flood_trigger_count,
        last_act_at, recent_reply_timestamps_json, awaiting_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(role_id, audience_id) DO UPDATE SET
        day_key = excluded.day_key,
        used_today = excluded.used_today,
        weight = excluded.weight,
        acknowledged_count = excluded.acknowledged_count,
        ignored_count = excluded.ignored_count,
        refusal_count = excluded.refusal_count,
        flood_trigger_count = excluded.flood_trigger_count,
        last_act_at = excluded.last_act_at,
        recent_reply_timestamps_json = excluded.recent_reply_timestamps_json,
        awaiting_json = excluded.awaiting_json,
        updated_at = excluded.updated_at`,
    ).run(
      row.roleId,
      row.audienceId,
      row.dayKey,
      row.usedToday,
      row.weight,
      row.acknowledgedCount,
      row.ignoredCount,
      row.refusalCount,
      row.floodTriggerCount,
      row.lastActAt,
      row.recentReplyTimestampsJson,
      row.awaitingJson,
      row.updatedAt,
    );
  }

  findActiveMemoryByChecksum(roleId        , audienceId        , checksum        )                {
    const row = this.connection.prepare(
      `SELECT mem_id FROM memories
       WHERE role_id = ? AND audience_id = ? AND checksum = ? AND status IN ('active', 'adopted')
       LIMIT 1`,
    ).get(roleId, audienceId, checksum)                                   ;
    return row?.mem_id ? String(row.mem_id) : null;
  }

  bumpMemoryValidation(memId        , nowIso        )       {
    this.connection.prepare(
      `UPDATE memories
       SET validated_count = validated_count + 1,
           last_hit_at = ?
       WHERE mem_id = ?`,
    ).run(nowIso, memId);
  }
}


//# sourceURL=packages\storage\src\db.ts