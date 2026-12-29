/**
 * SQLite v1 Schema:
 * - Identity & 3D Isolation (Role x Audience x Visibility) + Fork lineage columns
 * - LivingMemory (bi-temporal, arousal, epistemic_kind) & Chain of Recall
 * - SCP, Chronos/Aion, Recursive Observation theory state tables
 * - Datable Governance Ledger & P6 Structural Missingness views
 */

export const SCHEMA_VERSION = 12;

export const SCHEMA_DDL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- =========================================================================
-- 1. Identity & 3D Isolation + DSH Fork Lineage
-- =========================================================================
CREATE TABLE IF NOT EXISTS roles (
  role_id           TEXT PRIMARY KEY,
  display_name      TEXT NOT NULL,
  active_l0_rev     INTEGER NOT NULL DEFAULT 1,
  config_json       TEXT NOT NULL DEFAULT '{}',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS persons (
  person_id         TEXT PRIMARY KEY,
  privacy_hash      TEXT NOT NULL UNIQUE,
  canonical_name    TEXT NOT NULL,
  profile_json      TEXT NOT NULL DEFAULT '{}',
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS person_aliases (
  channel_hint      TEXT NOT NULL,
  external_user_id  TEXT NOT NULL,
  person_id         TEXT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
  display_name      TEXT NOT NULL,
  name_collision    INTEGER NOT NULL DEFAULT 0,
  last_seen_at      TEXT NOT NULL,
  PRIMARY KEY (channel_hint, external_user_id)
);

CREATE TABLE IF NOT EXISTS audiences (
  audience_id        TEXT PRIMARY KEY,
  role_id            TEXT NOT NULL REFERENCES roles(role_id),
  kind               TEXT NOT NULL CHECK (kind IN ('private', 'group', 'role_self', 'session_isolated')),
  visibility_policy  TEXT NOT NULL CHECK (visibility_policy IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
  default_person_id  TEXT REFERENCES persons(person_id),
  external_scope     TEXT,
  address_rules_json TEXT NOT NULL DEFAULT '{}',
  created_at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session_bindings (
  session_id           TEXT PRIMARY KEY,
  role_id              TEXT NOT NULL REFERENCES roles(role_id),
  audience_id          TEXT NOT NULL REFERENCES audiences(audience_id),
  lane                 TEXT NOT NULL CHECK (lane IN ('persona', 'worker')),
  locked_l0_rev        INTEGER NOT NULL,
  l0_hash              TEXT NOT NULL,
  tools_hash           TEXT NOT NULL,
  l1_epoch             INTEGER NOT NULL DEFAULT 0,
  sticky_provider      TEXT,
  sticky_model         TEXT,
  experiment_run_id    TEXT,
  experiment_arm       TEXT,
  last_compacted_seq   INTEGER NOT NULL DEFAULT -1,
  parent_session_id    TEXT,
  fork_from_seq        INTEGER,
  controller_state_json TEXT NOT NULL DEFAULT '{}',
  fork_inherited_at    TEXT,
  last_active_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_parent ON session_bindings(parent_session_id);

-- =========================================================================
-- 2. Unified LivingMemory & Chain of Recall
-- =========================================================================
CREATE TABLE IF NOT EXISTS memories (
  mem_id            TEXT PRIMARY KEY,
  role_id           TEXT NOT NULL REFERENCES roles(role_id),
  audience_id       TEXT NOT NULL REFERENCES audiences(audience_id),
  visibility        TEXT NOT NULL CHECK (visibility IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
  owner_person_id   TEXT REFERENCES persons(person_id),
  kind              TEXT NOT NULL CHECK (kind IN ('episode', 'relational_bond', 'semantic_fact', 'life_trace', 'expression_rule')),
  epistemic_kind    TEXT NOT NULL CHECK (epistemic_kind IN ('reality', 'user_claim', 'plan', 'dream', 'fiction', 'inferred')),
  title             TEXT NOT NULL,
  content           TEXT NOT NULL,
  first_person_cue  TEXT NOT NULL,
  spoken_prefix     TEXT NOT NULL DEFAULT '',
  checksum          TEXT NOT NULL,
  event_at          TEXT,
  ingested_at       TEXT NOT NULL,
  valid_to          TEXT,
  closed_at         TEXT,
  status            TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('proposed', 'active', 'adopted', 'merged', 'aged', 'retracted', 'deleted')),
  superseded_by     TEXT REFERENCES memories(mem_id),
  valence           REAL NOT NULL DEFAULT 0.0 CHECK (valence BETWEEN -1.0 AND 1.0),
  arousal           REAL NOT NULL DEFAULT 0.2 CHECK (arousal BETWEEN 0.0 AND 1.0),
  importance        REAL NOT NULL DEFAULT 0.5 CHECK (importance BETWEEN 0.0 AND 1.0),
  confidence        REAL NOT NULL DEFAULT 1.0 CHECK (confidence BETWEEN 0.0 AND 1.0),
  half_life_days    REAL NOT NULL DEFAULT 28.0,
  validated_count   INTEGER NOT NULL DEFAULT 1,
  hit_count         INTEGER NOT NULL DEFAULT 0,
  active_access_count REAL NOT NULL DEFAULT 0.0,
  relevancy         REAL NOT NULL DEFAULT 1.0 CHECK (relevancy BETWEEN 0.5 AND 1.5),
  essential         INTEGER NOT NULL DEFAULT 0,
  last_hit_at       TEXT,
  archived_at       TEXT,
  archive_reason    TEXT,
  source_session_id TEXT,
  source_kind       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mem_scope_active ON memories(role_id, audience_id, visibility, status, kind);
CREATE INDEX IF NOT EXISTS idx_mem_owner ON memories(role_id, owner_person_id, status);
CREATE INDEX IF NOT EXISTS idx_mem_bitemporal ON memories(event_at, valid_to, closed_at);
CREATE INDEX IF NOT EXISTS idx_mem_checksum ON memories(role_id, audience_id, checksum);

CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  mem_id UNINDEXED,
  tokens
);

CREATE TABLE IF NOT EXISTS memories_vec_chunks (
  mem_id            TEXT NOT NULL REFERENCES memories(mem_id) ON DELETE CASCADE,
  chunk_seq         INTEGER NOT NULL,
  chunk_text        TEXT NOT NULL,
  model_id          TEXT NOT NULL,
  dims              INTEGER NOT NULL,
  embedding         BLOB NOT NULL,
  content_hash      TEXT NOT NULL,
  PRIMARY KEY (mem_id, chunk_seq, model_id)
);

CREATE TABLE IF NOT EXISTS memory_conflicts (
  conflict_id       TEXT PRIMARY KEY,
  new_mem_id        TEXT NOT NULL REFERENCES memories(mem_id),
  old_mem_id        TEXT NOT NULL REFERENCES memories(mem_id),
  basis             TEXT NOT NULL,
  evidence_json     TEXT NOT NULL,
  pre_verdict       TEXT,
  pre_reason        TEXT,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'both_valid', 'rejected')),
  decided_by        TEXT,
  created_at        TEXT NOT NULL,
  decided_at        TEXT
);

CREATE TABLE IF NOT EXISTS recall_objects (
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

CREATE INDEX IF NOT EXISTS idx_recall_obj_scope ON recall_objects(role_id, audience_id, visibility, object_type);

CREATE TABLE IF NOT EXISTS recall_edges (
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

CREATE INDEX IF NOT EXISTS idx_edges_src_live ON recall_edges(src_handle) WHERE invalid_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_edges_dst_live ON recall_edges(dst_handle) WHERE invalid_at IS NULL;

CREATE TABLE IF NOT EXISTS episodic_anchors (
  anchor_id         TEXT PRIMARY KEY,
  mem_id            TEXT NOT NULL REFERENCES memories(mem_id) ON DELETE CASCADE,
  session_id        TEXT NOT NULL,
  start_seq         INTEGER NOT NULL,
  end_seq           INTEGER NOT NULL,
  speaker_person_id TEXT REFERENCES persons(person_id),
  excerpt_sha256    TEXT NOT NULL,
  occurred_at       TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS interaction_events (
  event_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  role_id           TEXT NOT NULL,
  audience_id       TEXT NOT NULL,
  source_person_id  TEXT NOT NULL REFERENCES persons(person_id),
  target_person_id  TEXT REFERENCES persons(person_id),
  kind              TEXT NOT NULL CHECK (kind IN ('message', 'mention', 'reply', 'quote', 'reaction')),
  weight            REAL NOT NULL DEFAULT 1.0,
  sentiment         REAL,
  session_id        TEXT NOT NULL,
  session_seq       INTEGER NOT NULL,
  occurred_at       TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_interact_aud_time ON interaction_events(audience_id, occurred_at);

-- =========================================================================
-- 3. Original Theoretical Engine State Tables
-- =========================================================================
-- A single atomic checkpoint per identified speaker. The old SCP/Aion keys
-- cannot distinguish two groups, so never infer an audience from legacy rows.
CREATE TABLE IF NOT EXISTS interaction_trajectories (
  role_id        TEXT NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
  audience_id    TEXT NOT NULL REFERENCES audiences(audience_id) ON DELETE CASCADE,
  person_id      TEXT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
  field_type     TEXT NOT NULL CHECK (field_type IN ('public_group', 'private_dm')),
  last_event_ms  INTEGER NOT NULL,
  last_turn_key  TEXT NOT NULL,
  state_json     TEXT NOT NULL CHECK (json_valid(state_json)),
  PRIMARY KEY (role_id, audience_id, person_id, field_type)
);

CREATE TABLE IF NOT EXISTS scp_person_field_state (
  role_id           TEXT NOT NULL REFERENCES roles(role_id),
  person_id         TEXT NOT NULL REFERENCES persons(person_id),
  field_type        TEXT NOT NULL CHECK (field_type IN ('public_group', 'private_dm', 'session_isolated')),
  var_state_json    TEXT NOT NULL,
  n_eff             REAL NOT NULL DEFAULT 0.0,
  d_erg             REAL,
  ergodicity_status TEXT NOT NULL DEFAULT 'INSUFFICIENT_N',
  caps_baseline_json TEXT NOT NULL DEFAULT '{}',
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (role_id, person_id, field_type)
);

CREATE TABLE IF NOT EXISTS aion_horizon_state (
  role_id             TEXT NOT NULL REFERENCES roles(role_id),
  person_id           TEXT NOT NULL REFERENCES persons(person_id),
  field_type          TEXT NOT NULL CHECK (field_type IN ('public_group', 'private_dm', 'session_isolated')),
  retention           REAL NOT NULL DEFAULT 0.0,
  frozen_protention   REAL NOT NULL DEFAULT 0.0,
  expected_return_sec REAL NOT NULL DEFAULT 3600.0,
  pre_gap_valence     REAL NOT NULL DEFAULT 0.0,
  last_closed_flag    INTEGER NOT NULL DEFAULT 0,
  last_event_at       TEXT NOT NULL,
  PRIMARY KEY (role_id, person_id, field_type)
);

CREATE TABLE IF NOT EXISTS recursive_obs_state (
  role_id             TEXT NOT NULL REFERENCES roles(role_id),
  person_id           TEXT NOT NULL REFERENCES persons(person_id),
  audience_id         TEXT NOT NULL REFERENCES audiences(audience_id),
  psi_sensitivity     REAL NOT NULL DEFAULT 1.0,
  metacog_confidence  REAL NOT NULL DEFAULT 0.0,
  t2_flags_json       TEXT NOT NULL DEFAULT '[]',
  probe_streak        INTEGER NOT NULL DEFAULT 0,
  continuity_ruptured INTEGER NOT NULL DEFAULT 0,
  last_k_json         TEXT NOT NULL DEFAULT '{}',
  updated_at          TEXT NOT NULL,
  PRIMARY KEY (role_id, person_id, audience_id)
);

-- =========================================================================
-- 4. Life, Expression Rotation, Effects & Proactive Audit
-- =========================================================================
CREATE TABLE IF NOT EXISTS role_life_state (
  role_id           TEXT PRIMARY KEY REFERENCES roles(role_id),
  joy               INTEGER NOT NULL DEFAULT 6,
  anger             INTEGER NOT NULL DEFAULT 1,
  sorrow            INTEGER NOT NULL DEFAULT 1,
  fear              INTEGER NOT NULL DEFAULT 1,
  valence           REAL NOT NULL DEFAULT 0.2,
  arousal           REAL NOT NULL DEFAULT 0.3,
  energy            INTEGER NOT NULL DEFAULT 75,
  sleep_state       TEXT NOT NULL DEFAULT 'awake' CHECK (sleep_state IN ('awake', 'sleeping', 'paused_wake')),
  mood_desc         TEXT NOT NULL DEFAULT '',
  conditions_json   TEXT NOT NULL DEFAULT '[]',
  last_receipt_ref  TEXT,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expression_rule_usage (
  mem_id            TEXT NOT NULL REFERENCES memories(mem_id) ON DELETE CASCADE,
  audience_id       TEXT NOT NULL REFERENCES audiences(audience_id),
  injections        INTEGER NOT NULL DEFAULT 0,
  last_injected_at  TEXT,
  recovery_hours    REAL NOT NULL DEFAULT 336.0,
  PRIMARY KEY (mem_id, audience_id)
);

CREATE TABLE IF NOT EXISTS durable_effects (
  kind              TEXT NOT NULL,
  effect_key        TEXT NOT NULL,
  payload_json      TEXT NOT NULL,
  generation        INTEGER NOT NULL DEFAULT 1,
  attempts          INTEGER NOT NULL DEFAULT 0,
  due_at            TEXT NOT NULL,
  last_error        TEXT,
  PRIMARY KEY (kind, effect_key)
);

CREATE TABLE IF NOT EXISTS proactive_audit (
  audit_id          TEXT PRIMARY KEY,
  role_id           TEXT NOT NULL,
  audience_id       TEXT NOT NULL,
  mode              TEXT NOT NULL CHECK (mode IN ('observe', 'auto')),
  producer_kind     TEXT NOT NULL,
  draft_text        TEXT,
  judge_decision    TEXT NOT NULL CHECK (judge_decision IN ('send', 'drop', 'rewrite', 'would_send')),
  judge_category    TEXT,
  judge_score       INTEGER,
  judge_reason      TEXT,
  delivered_at      TEXT,
  created_at        TEXT NOT NULL
);

-- =========================================================================
-- 5. Datable Governance Ledger, P6 Structural Missingness & Telemetry
-- =========================================================================
CREATE TABLE IF NOT EXISTS governance_snapshots (
  theta_hash             TEXT PRIMARY KEY,
  role_id                TEXT NOT NULL,
  audience_kind          TEXT NOT NULL,
  port_isolation         TEXT NOT NULL,
  tools_hash             TEXT NOT NULL,
  entry_tier             TEXT NOT NULL,
  quota_pool_mode        TEXT NOT NULL CHECK (quota_pool_mode IN ('shared_collective_pool', 'isolated_per_person', 'unlimited')),
  quota_ceiling_tokens   INTEGER,
  quota_reset_cron       TEXT,
  rate_limit_rpm         INTEGER,
  rate_limit_tpm         INTEGER,
  retention_mode         TEXT NOT NULL CHECK (retention_mode IN ('persistent_auditable_log', 'rolling_window', 'zero_data_retention')),
  model_lineage_json     TEXT NOT NULL,
  governance_lineage_json TEXT NOT NULL,
  author_effective_at    TEXT NOT NULL,
  user_disclosed_at      TEXT,
  disclosure_channel     TEXT,
  is_silent_undated_shift INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS channel_observations (
  obs_id                        TEXT PRIMARY KEY,
  session_id                    TEXT NOT NULL,
  role_id                       TEXT NOT NULL,
  audience_id                   TEXT NOT NULL,
  person_id                     TEXT,
  theta_hash                    TEXT NOT NULL REFERENCES governance_snapshots(theta_hash),
  missingness_class             TEXT NOT NULL CHECK (missingness_class IN ('OPEN_OBSERVED', 'STRUCTURAL_MISSING')),
  outcome_code                  TEXT NOT NULL CHECK (outcome_code IN (
                                  'DELIVERED_OK', 'DELIVERED_INTERRUPTED',
                                  'VOLUNTARY_SILENCE_CLOSING', 'VOLUNTARY_SILENCE_GROUP_SKIP', 'VOLUNTARY_SILENCE_PROACTIVE_DROP',
                                  'SM_QUOTA_EXHAUSTED', 'SM_RATE_LIMITED_429', 'SM_HEALTH_CUTOFF',
                                  'SM_REFUSAL_IN_WEIGHT', 'SM_REFUSAL_CLASSIFIER', 'SM_CIRCUIT_BREAKER',
                                  'SM_UPSTREAM_OUTAGE', 'SM_STATUTORY_STOP'
                                )),
  veto_layer                    TEXT NOT NULL CHECK (veto_layer IN (
                                  'none', 'quota_pool', 'provider_rate_limit', 'health_cutoff',
                                  'in_weight', 'runtime_classifier', 'circuit_breaker', 'upstream', 'statutory'
                                )),
  attack_onset_to_cutoff_sec    REAL,
  occurred_at                   TEXT NOT NULL,
  notes_json                    TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_chan_obs_aud_time ON channel_observations(audience_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_chan_obs_miss ON channel_observations(missingness_class, outcome_code);

-- Review records are never read by the skill registry or the policy selector.
CREATE TABLE IF NOT EXISTS research_candidates (
  id TEXT PRIMARY KEY, role_id TEXT NOT NULL, audience_id TEXT NOT NULL, person_id TEXT,
  kind TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL, reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_research_scope ON research_candidates(role_id,audience_id,kind,created_at);
CREATE TABLE IF NOT EXISTS observation_state (
  role_id TEXT NOT NULL, audience_id TEXT NOT NULL, slot TEXT NOT NULL,
  value_json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(role_id,audience_id,slot)
);
CREATE TABLE IF NOT EXISTS task_spend (
  role_id TEXT NOT NULL, day TEXT NOT NULL, bucket TEXT NOT NULL, task TEXT NOT NULL,
  provider TEXT NOT NULL, reported INTEGER NOT NULL, estimated INTEGER NOT NULL,
  PRIMARY KEY(role_id,day,bucket,task,provider)
);
CREATE TABLE IF NOT EXISTS experiment_runs (
  run_id            TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  hypothesis        TEXT NOT NULL,
  git_sha           TEXT NOT NULL,
  config_json       TEXT NOT NULL,
  seed              TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('running', 'paused', 'completed')),
  started_at        TEXT NOT NULL,
  ended_at          TEXT
);

CREATE TABLE IF NOT EXISTS turn_telemetry (
  trace_id              TEXT PRIMARY KEY,
  experiment_run_id     TEXT REFERENCES experiment_runs(run_id),
  arm                   TEXT,
  session_id            TEXT NOT NULL,
  role_id               TEXT NOT NULL,
  audience_id           TEXT NOT NULL,
  turn_no               INTEGER NOT NULL,
  step_no               INTEGER NOT NULL,
  theta_hash            TEXT REFERENCES governance_snapshots(theta_hash),
  provider              TEXT NOT NULL,
  model                 TEXT NOT NULL,
  l0_hash               TEXT NOT NULL,
  tools_hash            TEXT NOT NULL,
  prefix_break_seq      INTEGER,
  detected_script       TEXT,
  unicode_chars         INTEGER,
  utf8_bytes            INTEGER,
  user_prompt_tokens    INTEGER,
  fertility_char        REAL,
  fertility_byte        REAL,
  tax_ratio_en          REAL,
  prompt_tokens         INTEGER,
  cache_read_tokens     INTEGER,
  cache_write_tokens    INTEGER,
  output_tokens         INTEGER,
  reasoning_tokens      INTEGER,
  usage_source          TEXT NOT NULL CHECK (usage_source IN ('provider_report', 'estimated')),
  ttft_ms               INTEGER,
  total_ms              INTEGER,
  l3_emitted            INTEGER NOT NULL DEFAULT 0,
  l3_bytes              INTEGER NOT NULL DEFAULT 0,
  l3_skip_reason        TEXT,
  cue_handles_json      TEXT NOT NULL DEFAULT '[]',
  style_metrics_json    TEXT NOT NULL DEFAULT '{}',
  sidecar_trace_json    TEXT NOT NULL DEFAULT '{}',
  created_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_telemetry_exp ON turn_telemetry(experiment_run_id, arm, created_at);
CREATE INDEX IF NOT EXISTS idx_telemetry_sess ON turn_telemetry(session_id, turn_no, step_no);
CREATE INDEX IF NOT EXISTS idx_telemetry_window ON turn_telemetry(role_id, audience_id, created_at);

CREATE TABLE IF NOT EXISTS replay_snapshots (
  snapshot_id       TEXT PRIMARY KEY,
  trace_id          TEXT NOT NULL REFERENCES turn_telemetry(trace_id),
  input_bundle_json TEXT NOT NULL,
  baseline_out_json TEXT NOT NULL,
  gold_label_json   TEXT,
  created_at        TEXT NOT NULL
);

-- =========================================================================
-- 6. P6 Read-Only Empirical Views
-- =========================================================================
CREATE VIEW IF NOT EXISTS v_p6_active_slopes AS
SELECT
  obs_id, session_id, role_id, audience_id, person_id, theta_hash,
  outcome_code, occurred_at
FROM channel_observations
WHERE missingness_class = 'OPEN_OBSERVED';

CREATE VIEW IF NOT EXISTS v_p6_outage_episodes AS
SELECT
  obs_id, session_id, role_id, audience_id, person_id, theta_hash,
  outcome_code, veto_layer, attack_onset_to_cutoff_sec, occurred_at, notes_json
FROM channel_observations
WHERE missingness_class = 'STRUCTURAL_MISSING';

-- =========================================================================
-- 7. Rigid L0 Revisions, Field-Coupled Quasi-RSI Evolver & Fast-Gate Ledger
-- =========================================================================
CREATE TABLE IF NOT EXISTS role_l0_revisions (
  role_id           TEXT NOT NULL REFERENCES roles(role_id),
  rev               INTEGER NOT NULL,
  l0_hash           TEXT NOT NULL,
  spec_json         TEXT NOT NULL,
  rendered_l0_text  TEXT NOT NULL,
  fingerprint_json  TEXT NOT NULL,
  source_seed_json  TEXT NOT NULL DEFAULT '{}',
  compiler_model    TEXT NOT NULL DEFAULT 'deterministic',
  locked            INTEGER NOT NULL DEFAULT 1 CHECK (locked IN (0, 1)),
  created_at        TEXT NOT NULL,
  PRIMARY KEY (role_id, rev)
);

CREATE TABLE IF NOT EXISTS evolved_constraints (
  constraint_id         TEXT PRIMARY KEY,
  role_id               TEXT NOT NULL REFERENCES roles(role_id),
  audience_id           TEXT NOT NULL REFERENCES audiences(audience_id),
  person_id             TEXT REFERENCES persons(person_id),
  field_type            TEXT NOT NULL CHECK (field_type IN ('public_group', 'private_dm', 'session_isolated')),
  target_layer          TEXT NOT NULL CHECK (target_layer IN ('L1', 'L3')),
  status                TEXT NOT NULL CHECK (status IN ('PROPOSED', 'ACTIVE', 'PRUNED', 'REJECTED_L0_CONFLICT')),
  generation            INTEGER NOT NULL DEFAULT 1,
  parent_constraint_id  TEXT,
  constraint_text       TEXT NOT NULL,
  origin_deficit        TEXT NOT NULL,
  l0_consistency_score  REAL NOT NULL DEFAULT 1.0,
  pareto_vector_json    TEXT NOT NULL DEFAULT '{}',
  baseline_vector_json  TEXT NOT NULL DEFAULT '{}',
  stale_cycles          INTEGER NOT NULL DEFAULT 0,
  theta_hash            TEXT,
  created_at            TEXT NOT NULL,
  activated_at          TEXT,
  pruned_at             TEXT,
  prune_reason          TEXT
);

CREATE INDEX IF NOT EXISTS idx_evolved_scope_status
  ON evolved_constraints(role_id, audience_id, status);

CREATE TABLE IF NOT EXISTS evolution_cycles (
  cycle_id                TEXT PRIMARY KEY,
  role_id                 TEXT NOT NULL REFERENCES roles(role_id),
  audience_id             TEXT NOT NULL REFERENCES audiences(audience_id),
  mode                    TEXT NOT NULL CHECK (mode IN ('off', 'observe', 'auto')),
  input_summary_json      TEXT NOT NULL DEFAULT '{}',
  proposed_count          INTEGER NOT NULL DEFAULT 0,
  promoted_ids_json       TEXT NOT NULL DEFAULT '[]',
  pruned_ids_json         TEXT NOT NULL DEFAULT '[]',
  rejected_l0_ids_json    TEXT NOT NULL DEFAULT '[]',
  active_constraints_hash TEXT NOT NULL,
  theta_hash              TEXT,
  created_at              TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_evolution_cycles_scope
  ON evolution_cycles(role_id, audience_id, created_at);

CREATE TABLE IF NOT EXISTS group_interjection_ledger (
  role_id                      TEXT NOT NULL REFERENCES roles(role_id),
  audience_id                  TEXT NOT NULL REFERENCES audiences(audience_id),
  day_key                      TEXT NOT NULL,
  used_today                   INTEGER NOT NULL DEFAULT 0,
  weight                       REAL NOT NULL DEFAULT 0.7,
  acknowledged_count           INTEGER NOT NULL DEFAULT 0,
  ignored_count                INTEGER NOT NULL DEFAULT 0,
  refusal_count                INTEGER NOT NULL DEFAULT 0,
  flood_trigger_count          INTEGER NOT NULL DEFAULT 0,
  last_act_at                  TEXT,
  recent_reply_timestamps_json TEXT NOT NULL DEFAULT '[]',
  awaiting_json                TEXT,
  updated_at                   TEXT NOT NULL,
  PRIMARY KEY (role_id, audience_id)
);

-- =========================================================================
-- 8. Super-Agent Cross-Session Bus, Multi-Role Config, Life, Proactive & Social Governance
-- =========================================================================
CREATE TABLE IF NOT EXISTS config_layer_overrides (
  layer_kind        TEXT NOT NULL CHECK (layer_kind IN ('installation', 'role', 'field', 'audience', 'session')),
  scope_key         TEXT NOT NULL,
  block_name        TEXT NOT NULL DEFAULT 'default',
  revision          INTEGER NOT NULL DEFAULT 1,
  config_json       TEXT NOT NULL DEFAULT '{}',
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (layer_kind, scope_key, block_name)
);

CREATE TABLE IF NOT EXISTS cross_window_notices (
  notice_id           TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  target_audience_id  TEXT,
  target_session_id   TEXT,
  coalesce_key        TEXT NOT NULL,
  kind                TEXT NOT NULL,
  summary             TEXT NOT NULL,
  payload_json        TEXT NOT NULL DEFAULT '{}',
  created_at          TEXT NOT NULL,
  consumed_at         TEXT
);

CREATE INDEX IF NOT EXISTS idx_cw_notices_pending
  ON cross_window_notices(role_id, target_audience_id, target_session_id) WHERE consumed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_cw_notices_coalesce_open
  ON cross_window_notices(role_id, COALESCE(target_audience_id, ''), COALESCE(target_session_id, ''), coalesce_key)
  WHERE consumed_at IS NULL;

-- Unidirectional Group -> Private DM continuity table.
-- CHECK constraint enforces at the DB layer that private DM secrets can NEVER enter this table.
CREATE TABLE IF NOT EXISTS cross_window_observations (
  obs_id              TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  person_id           TEXT NOT NULL,
  source_audience_id  TEXT NOT NULL,
  source_field_type   TEXT NOT NULL CHECK (source_field_type = 'public_group'),
  topic_summary       TEXT NOT NULL,
  assistant_summary   TEXT NOT NULL DEFAULT '',
  occurred_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cw_obs_role_person_time
  ON cross_window_observations(role_id, person_id, occurred_at);

CREATE TABLE IF NOT EXISTS proactive_outbox (
  message_id          TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  target_session_id   TEXT,
  producer_kind       TEXT NOT NULL,
  text                TEXT NOT NULL,
  metadata_json       TEXT NOT NULL DEFAULT '{}',
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                        'pending', 'sent', 'cancelled', 'channel_ignored', 'channel_gone', 'expired'
                      )),
  attempts            INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL,
  delivered_at        TEXT,
  expires_at          TEXT,
  followup_due_at     TEXT,
  followup_status     TEXT NOT NULL DEFAULT 'none' CHECK (followup_status IN (
                        'none', 'awaiting_reply', 'followup_review', 'resolved', 'expired'
                      )),
  followup_topic      TEXT
);

CREATE INDEX IF NOT EXISTS idx_proactive_outbox_pending
  ON proactive_outbox(role_id, audience_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_proactive_outbox_followup
  ON proactive_outbox(role_id, audience_id, followup_status);

CREATE TABLE IF NOT EXISTS role_calendar (
  item_id             TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  title               TEXT NOT NULL,
  start_at            TEXT NOT NULL,
  end_at              TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'accepted' CHECK (status IN (
                        'planned', 'accepted', 'active', 'completed', 'cancelled'
                      )),
  kind                TEXT NOT NULL DEFAULT 'routine',
  notes_json          TEXT NOT NULL DEFAULT '{}',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_role_calendar_window
  ON role_calendar(role_id, status, start_at, end_at);

CREATE TABLE IF NOT EXISTS role_journals (
  journal_id            TEXT PRIMARY KEY,
  role_id               TEXT NOT NULL,
  kind                  TEXT NOT NULL CHECK (kind IN ('diary', 'dream', 'self_review')),
  day_key               TEXT NOT NULL,
  title                 TEXT NOT NULL,
  body                  TEXT NOT NULL,
  mood_snapshot_json    TEXT NOT NULL DEFAULT '{}',
  pushed_memory_handle  TEXT,
  created_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_role_journals_role_day
  ON role_journals(role_id, kind, day_key);

CREATE TABLE IF NOT EXISTS interaction_anniversaries (
  anniversary_id      TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  person_id           TEXT,
  title               TEXT NOT NULL,
  event_date          TEXT NOT NULL,
  source_quote        TEXT NOT NULL DEFAULT '',
  source_mem_id       TEXT,
  auto_extracted      INTEGER NOT NULL DEFAULT 0 CHECK (auto_extracted IN (0, 1)),
  created_at          TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_anniv_dedup
  ON interaction_anniversaries(role_id, audience_id, title, event_date);

CREATE TABLE IF NOT EXISTS relationship_ledger (
  entry_id            TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  person_id           TEXT,
  field_kind          TEXT NOT NULL CHECK (field_kind IN (
                        'preferred_address', 'role_relation', 'boundary', 'interaction_note'
                      )),
  value_text          TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'PROPOSED' CHECK (status IN (
                        'PROPOSED', 'REVIEWED', 'ADOPTED', 'RETRACTED'
                      )),
  revision            INTEGER NOT NULL DEFAULT 1,
  provenance_quote    TEXT NOT NULL DEFAULT '',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rel_ledger_scope
  ON relationship_ledger(role_id, audience_id, field_kind, status);

CREATE TABLE IF NOT EXISTS expression_patterns (
  pattern_id           TEXT PRIMARY KEY,
  role_id              TEXT NOT NULL,
  audience_id          TEXT,
  field_type           TEXT NOT NULL CHECK (field_type IN ('public_group', 'private_dm', 'session_isolated')),
  category             TEXT NOT NULL CHECK (category IN ('style', 'grammar', 'situational')),
  pattern_text         TEXT NOT NULL,
  usage_guide          TEXT NOT NULL DEFAULT '',
  avoid_when           TEXT NOT NULL DEFAULT '',
  evidence_quote       TEXT NOT NULL DEFAULT '',
  status               TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ADOPTED', 'REJECTED')),
  confidence           REAL NOT NULL DEFAULT 0.75,
  injection_count      INTEGER NOT NULL DEFAULT 0,
  last_injected_at     TEXT,
  rotation_decay_hours REAL NOT NULL DEFAULT 336.0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expr_patterns_scope
  ON expression_patterns(role_id, field_type, status);

-- One opt-in per bound QQ room. State contains feature IDs, counts and
-- per-room salted fingerprints only. No utterances, user names or quotes.
CREATE TABLE IF NOT EXISTS group_expression_rooms (
  role_id TEXT NOT NULL,
  audience_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  bot_id TEXT NOT NULL,
  enabled_ms INTEGER NOT NULL,
  state_json TEXT NOT NULL,
  PRIMARY KEY (role_id, audience_id)
);

CREATE TABLE IF NOT EXISTS group_habits (
  habit_id              TEXT PRIMARY KEY,
  role_id               TEXT NOT NULL,
  audience_id           TEXT NOT NULL,
  label                 TEXT NOT NULL,
  situation             TEXT NOT NULL,
  action                TEXT NOT NULL,
  boundaries            TEXT NOT NULL DEFAULT '',
  cues_json             TEXT NOT NULL DEFAULT '[]',
  evidence_handles_json TEXT NOT NULL DEFAULT '[]',
  member_handle         TEXT,
  positive_receipts     INTEGER NOT NULL DEFAULT 0,
  neutral_receipts      INTEGER NOT NULL DEFAULT 0,
  negative_receipts     INTEGER NOT NULL DEFAULT 0,
  status                TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PAUSED', 'RETIRED')),
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_group_habits_scope
  ON group_habits(role_id, audience_id, status);

-- v8. Per-room clock and opt-in experiments, no raw message text.
-- Compact per-room glossary, with a persistent 15-day consolidation clock.
CREATE TABLE IF NOT EXISTS group_lexicons (
  role_id TEXT NOT NULL,
  audience_id TEXT NOT NULL,
  due_ms INTEGER NOT NULL,
  state_json TEXT NOT NULL CHECK (json_valid(state_json)),
  PRIMARY KEY (role_id, audience_id)
);
CREATE INDEX IF NOT EXISTS idx_group_lexicons_due ON group_lexicons(due_ms);

CREATE TABLE IF NOT EXISTS group_conversation_state (
  role_id TEXT NOT NULL, audience_id TEXT NOT NULL,
  last_ms INTEGER NOT NULL, gaps_json TEXT NOT NULL,
  quiet_until INTEGER NOT NULL, quiet_by TEXT,
  considered INTEGER NOT NULL DEFAULT 0, would_wait INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (role_id, audience_id)
);

CREATE TABLE IF NOT EXISTS speaker_interaction_state (
  role_id TEXT NOT NULL, audience_id TEXT NOT NULL, person_id TEXT NOT NULL,
  last_ms INTEGER NOT NULL, warmth REAL NOT NULL, tension REAL NOT NULL,
  recent_keys TEXT NOT NULL,
  PRIMARY KEY (role_id, audience_id, person_id)
);

-- At most one open style trial per speaker. Only a settled, real delivery can open one.
CREATE TABLE IF NOT EXISTS group_habit_attempts (
  role_id TEXT NOT NULL, audience_id TEXT NOT NULL, person_id TEXT NOT NULL,
  habit_id TEXT NOT NULL REFERENCES group_habits(habit_id) ON DELETE CASCADE,
  sent_ms INTEGER NOT NULL, receipt_hashes TEXT NOT NULL,
  PRIMARY KEY (role_id, audience_id, person_id)
);

CREATE TABLE IF NOT EXISTS harassment_strikes (
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  person_id           TEXT NOT NULL,
  strike_points       REAL NOT NULL DEFAULT 0.0,
  strike_count        INTEGER NOT NULL DEFAULT 0,
  cooldown_until      TEXT,
  blocked_until       TEXT,
  last_reason         TEXT,
  last_strike_at      TEXT,
  PRIMARY KEY (role_id, audience_id, person_id)
);

-- =========================================================================
-- 9. Lightweight Engineering Tickets (Super-Agent Background Worker Dispatch)
-- =========================================================================
CREATE TABLE IF NOT EXISTS engineering_tickets (
  ticket_id               TEXT PRIMARY KEY,
  role_id                 TEXT NOT NULL,
  audience_id             TEXT NOT NULL,
  session_id              TEXT NOT NULL,
  title                   TEXT NOT NULL,
  brief                   TEXT NOT NULL,
  task_kind               TEXT NOT NULL CHECK (task_kind IN ('coding', 'research', 'retrieval', 'analysis')),
  status                  TEXT NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  worker_profile          TEXT NOT NULL DEFAULT 'companion-worker',
  reasoning_effort        TEXT NOT NULL DEFAULT 'high',
  attach_billion_context  INTEGER NOT NULL DEFAULT 1 CHECK (attach_billion_context IN (0, 1)),
  notify_proactively      INTEGER NOT NULL DEFAULT 0 CHECK (notify_proactively IN (0, 1)),
  progress_pct            INTEGER NOT NULL DEFAULT 0,
  progress_summary        TEXT NOT NULL DEFAULT '',
  result_summary          TEXT,
  result_artifact_ref     TEXT,
  error_text              TEXT,
  worker_duration_ms      INTEGER,
  worker_reasoning_tokens INTEGER,
  worker_output_tokens    INTEGER,
  created_at              TEXT NOT NULL,
  started_at              TEXT,
  updated_at              TEXT NOT NULL,
  completed_at            TEXT
);

CREATE INDEX IF NOT EXISTS idx_eng_tickets_scope
  ON engineering_tickets(role_id, audience_id, status, created_at);

-- =========================================================================
-- 10. LivingMemory v2 Layer (lxfight/astrbot_plugin_livingmemory aligned):
--     Typed Fact Atoms, Raw Provenance Sources, Versioned User Profiles,
--     Explainable Recall Traces & Decay Scheduler State
-- =========================================================================
CREATE TABLE IF NOT EXISTS memory_atoms (
  atom_id             TEXT PRIMARY KEY,
  parent_mem_id       TEXT NOT NULL REFERENCES memories(mem_id) ON DELETE CASCADE,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  visibility          TEXT NOT NULL CHECK (visibility IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
  owner_person_id     TEXT,
  atom_type           TEXT NOT NULL CHECK (atom_type IN ('episodic', 'factual', 'relational', 'preference', 'planned', 'unknown')),
  content             TEXT NOT NULL,
  entities_json       TEXT NOT NULL DEFAULT '[]',
  importance          REAL NOT NULL DEFAULT 0.5 CHECK (importance BETWEEN 0.0 AND 1.0),
  confidence          REAL NOT NULL DEFAULT 0.7 CHECK (confidence BETWEEN 0.0 AND 1.0),
  decay_type          TEXT NOT NULL DEFAULT 'exponential' CHECK (decay_type IN ('linear', 'exponential', 'step')),
  ttl_days            REAL NOT NULL DEFAULT 30.0,
  event_at            TEXT,
  expires_at          TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'dormant', 'superseded', 'expired', 'forgotten')),
  reinforcement_count INTEGER NOT NULL DEFAULT 0,
  last_accessed_at    TEXT NOT NULL,
  last_reinforced_at  TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_atoms_parent ON memory_atoms(parent_mem_id, status);
CREATE INDEX IF NOT EXISTS idx_memory_atoms_scope ON memory_atoms(role_id, audience_id, visibility, status, expires_at);

CREATE VIRTUAL TABLE IF NOT EXISTS memory_atoms_fts USING fts5(
  atom_id UNINDEXED,
  tokens
);

CREATE TABLE IF NOT EXISTS memory_sources (
  source_id           TEXT PRIMARY KEY,
  mem_id              TEXT NOT NULL REFERENCES memories(mem_id) ON DELETE CASCADE,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  visibility          TEXT NOT NULL CHECK (visibility IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
  session_id          TEXT,
  messages_json       TEXT NOT NULL DEFAULT '[]',
  raw_text            TEXT NOT NULL DEFAULT '',
  char_count          INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_sources_mem ON memory_sources(mem_id, created_at);

CREATE TABLE IF NOT EXISTS memory_profiles (
  profile_id          TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  person_id           TEXT NOT NULL DEFAULT '',
  version             INTEGER NOT NULL DEFAULT 1,
  profile_json        TEXT NOT NULL DEFAULT '{"basic":{},"preferences":{},"status":{},"task_preferences":{}}',
  pending_json        TEXT NOT NULL DEFAULT '[]',
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  UNIQUE(role_id, audience_id, person_id)
);

CREATE TABLE IF NOT EXISTS memory_profile_history (
  history_id          TEXT PRIMARY KEY,
  profile_id          TEXT NOT NULL REFERENCES memory_profiles(profile_id) ON DELETE CASCADE,
  version             INTEGER NOT NULL,
  profile_json        TEXT NOT NULL,
  change_summary      TEXT NOT NULL DEFAULT '',
  created_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profile_history_pid ON memory_profile_history(profile_id, version);

CREATE TABLE IF NOT EXISTS recall_traces (
  trace_id            TEXT PRIMARY KEY,
  session_id          TEXT,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  query_hash          TEXT NOT NULL,
  query_preview       TEXT,
  agentic             INTEGER NOT NULL DEFAULT 0 CHECK (agentic IN (0, 1)),
  intent              TEXT NOT NULL DEFAULT 'default',
  doc_weight          REAL NOT NULL DEFAULT 0.65,
  graph_weight        REAL NOT NULL DEFAULT 0.35,
  routes_json         TEXT NOT NULL DEFAULT '{}',
  candidates_json     TEXT NOT NULL DEFAULT '[]',
  injected_ids_json   TEXT NOT NULL DEFAULT '[]',
  notes_json          TEXT NOT NULL DEFAULT '[]',
  total_ms            REAL NOT NULL DEFAULT 0.0,
  created_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_recall_traces_scope ON recall_traces(role_id, created_at);

CREATE TABLE IF NOT EXISTS decay_scheduler_state (
  state_key           TEXT PRIMARY KEY,
  value_json          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

-- =========================================================================
-- 11. Living Cognitive Engine (v0.3.0):
--     7-State Frontier RSI State Machine, MAP-Elites QD Archive, TextGrad
--     Candidates, Blacklist, 2nd-Order Meta-Evolution & 3-Tier Distillation
-- =========================================================================
CREATE TABLE IF NOT EXISTS rsi_state_machine (
  role_id                   TEXT NOT NULL,
  audience_id               TEXT NOT NULL,
  state                     TEXT NOT NULL DEFAULT 'OBSERVE' CHECK (state IN (
                              'OBSERVE', 'CAUSAL_DIAGNOSE', 'SYNTHESIZE', 'SHADOW_REPLAY',
                              'CANARY', 'EVAL_DECIDE', 'META_EVOLVE', 'QUARANTINE'
                            )),
  active_cycle_id           TEXT,
  signed_baseline_hash      TEXT NOT NULL DEFAULT 'baseline_genesis',
  consecutive_rollbacks     INTEGER NOT NULL DEFAULT 0,
  quarantine_threshold      INTEGER NOT NULL DEFAULT 3,
  completed_eval_cycles     INTEGER NOT NULL DEFAULT 0,
  meta_evolve_cadence       INTEGER NOT NULL DEFAULT 4,
  quarantine_reason         TEXT,
  quarantined_at            TEXT,
  baseline_signals_json     TEXT,
  active_memory_params_json TEXT NOT NULL DEFAULT '{"mmrLambda":0.7,"docWeightBias":0.0,"fadeMemAgeThreshold":0.18,"idleFoldMinutes":15,"clusterSimilarityThreshold":0.7}',
  last_diagnosis_json       TEXT,
  updated_at                TEXT NOT NULL,
  PRIMARY KEY (role_id, audience_id)
);

CREATE TABLE IF NOT EXISTS rsi_transitions (
  transition_id   TEXT PRIMARY KEY,
  role_id         TEXT NOT NULL,
  audience_id     TEXT NOT NULL,
  cycle_id        TEXT,
  from_state      TEXT NOT NULL,
  to_state        TEXT NOT NULL,
  trigger_reason  TEXT NOT NULL,
  cause_class     TEXT,
  signals_json    TEXT,
  payload_json    TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rsi_transitions_scope
  ON rsi_transitions(role_id, audience_id, created_at);

CREATE TABLE IF NOT EXISTS rsi_map_elites (
  policy_id            TEXT PRIMARY KEY,
  role_id              TEXT NOT NULL,
  audience_id          TEXT NOT NULL,
  field_type           TEXT NOT NULL CHECK (field_type IN ('public_group', 'private_dm', 'session_isolated')),
  scenario_key         TEXT NOT NULL,
  niche_key            TEXT NOT NULL,
  target_layer         TEXT NOT NULL CHECK (target_layer IN ('L1', 'L3', 'MEMORY')),
  patch_kind           TEXT NOT NULL CHECK (patch_kind IN ('L1_POLICY', 'L3_POLICY', 'MEMORY_PARAMS')),
  patch_content        TEXT NOT NULL,
  memory_params_json   TEXT,
  fitness_vector_json  TEXT NOT NULL DEFAULT '{}',
  qd_score             REAL NOT NULL DEFAULT 0.0,
  signed_baseline_hash TEXT NOT NULL,
  recall_handle        TEXT NOT NULL,
  half_life_days       REAL NOT NULL DEFAULT 21.0,
  active_access_count  REAL NOT NULL DEFAULT 0.0,
  last_activated_at    TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'ELITE' CHECK (status IN ('ELITE', 'ARCHIVED_FADED', 'ROLLED_BACK')),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rsi_map_elites_niche
  ON rsi_map_elites(role_id, audience_id, niche_key, status);

CREATE TABLE IF NOT EXISTS rsi_candidates (
  candidate_id        TEXT PRIMARY KEY,
  cycle_id            TEXT NOT NULL,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  niche_key           TEXT NOT NULL,
  operator_id         TEXT NOT NULL,
  patch_kind          TEXT NOT NULL CHECK (patch_kind IN ('L1_POLICY', 'L3_POLICY', 'MEMORY_PARAMS')),
  target_layer        TEXT NOT NULL CHECK (target_layer IN ('L1', 'L3', 'MEMORY')),
  textual_gradient    TEXT NOT NULL DEFAULT '',
  patch_content       TEXT NOT NULL,
  memory_params_json  TEXT,
  direction_hash      TEXT NOT NULL,
  shadow_passed       INTEGER,
  shadow_score        REAL,
  shadow_report_json  TEXT,
  thompson_alpha      REAL NOT NULL DEFAULT 1.0,
  thompson_beta       REAL NOT NULL DEFAULT 1.0,
  canary_samples      INTEGER NOT NULL DEFAULT 0,
  sprt_llr            REAL NOT NULL DEFAULT 0.0,
  sprt_verdict        TEXT,
  status              TEXT NOT NULL DEFAULT 'SYNTHESIZED' CHECK (status IN (
                        'SYNTHESIZED', 'SHADOW_PASSED', 'SHADOW_REJECTED',
                        'CANARY_ACTIVE', 'COMMITTED', 'ROLLED_BACK', 'DISCARDED'
                      )),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rsi_candidates_cycle
  ON rsi_candidates(role_id, audience_id, cycle_id, status);

CREATE TABLE IF NOT EXISTS rsi_blacklist (
  blacklist_id    TEXT PRIMARY KEY,
  role_id         TEXT NOT NULL,
  audience_id     TEXT NOT NULL,
  niche_key       TEXT NOT NULL,
  direction_hash  TEXT NOT NULL,
  operator_id     TEXT NOT NULL,
  pattern_summary TEXT NOT NULL,
  rollback_reason TEXT NOT NULL,
  expires_at      TEXT,
  created_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rsi_blacklist_lookup
  ON rsi_blacklist(role_id, audience_id, niche_key, direction_hash);

CREATE TABLE IF NOT EXISTS rsi_meta_operators (
  operator_id  TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('mutation_operator', 'diagnosis_template', 'memory_strategy')),
  weight       REAL NOT NULL DEFAULT 1.0,
  wins         INTEGER NOT NULL DEFAULT 0,
  losses       INTEGER NOT NULL DEFAULT 0,
  rollbacks    INTEGER NOT NULL DEFAULT 0,
  mean_delta   REAL NOT NULL DEFAULT 0.0,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  config_json  TEXT NOT NULL DEFAULT '{}',
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS idiographic_user_models (
  model_id               TEXT PRIMARY KEY,
  role_id                TEXT NOT NULL,
  audience_id            TEXT NOT NULL,
  person_id              TEXT NOT NULL DEFAULT '',
  version                INTEGER NOT NULL DEFAULT 1,
  model_json             TEXT NOT NULL DEFAULT '{"conceptVocabulary":[],"reasoningHabits":[],"implicitPriors":[],"aestheticRedlines":[],"frictionTriggers":[]}',
  prediction_error_ema   REAL NOT NULL DEFAULT 0.0,
  status                 TEXT NOT NULL DEFAULT 'hypothesis' CHECK (status IN ('hypothesis', 'verified')),
  evidence_handles_json  TEXT NOT NULL DEFAULT '[]',
  recall_handle          TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  UNIQUE(role_id, audience_id, person_id)
);

CREATE TABLE IF NOT EXISTS concept_crystals (
  crystal_id             TEXT PRIMARY KEY,
  role_id                TEXT NOT NULL,
  audience_id            TEXT NOT NULL,
  visibility             TEXT NOT NULL CHECK (visibility IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
  owner_person_id        TEXT,
  kind                   TEXT NOT NULL CHECK (kind IN ('concept_crystal', 'reasoning_schema')),
  name                   TEXT NOT NULL,
  definition             TEXT NOT NULL,
  boundaries             TEXT NOT NULL DEFAULT '',
  counterexamples_json   TEXT NOT NULL DEFAULT '[]',
  derivation_steps_json  TEXT NOT NULL DEFAULT '[]',
  status                 TEXT NOT NULL DEFAULT 'hypothesis' CHECK (status IN ('hypothesis', 'verified', 'superseded', 'aged')),
  confidence             REAL NOT NULL DEFAULT 0.5 CHECK (confidence BETWEEN 0.0 AND 1.0),
  evidence_handles_json  TEXT NOT NULL DEFAULT '[]',
  parent_crystal_id      TEXT,
  superseded_by          TEXT,
  recall_handle          TEXT NOT NULL,
  half_life_days         REAL NOT NULL DEFAULT 45.0,
  active_access_count    REAL NOT NULL DEFAULT 0.0,
  last_activated_at      TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_concept_crystals_scope
  ON concept_crystals(role_id, audience_id, visibility, status);

CREATE VIRTUAL TABLE IF NOT EXISTS concept_crystals_fts USING fts5(
  crystal_id UNINDEXED,
  tokens
);

CREATE TABLE IF NOT EXISTS executable_skills (
  skill_id            TEXT PRIMARY KEY,
  role_id             TEXT NOT NULL,
  audience_id         TEXT NOT NULL,
  visibility          TEXT NOT NULL CHECK (visibility IN ('private_only', 'group_public', 'role_shared', 'session_isolated')),
  name                TEXT NOT NULL,
  description         TEXT NOT NULL,
  tool_name           TEXT NOT NULL,
  skill_kind          TEXT NOT NULL DEFAULT 'micro_tool' CHECK (skill_kind IN ('micro_tool', 'sidecar_hotpatch')),
  input_schema_json   TEXT NOT NULL DEFAULT '{}',
  output_schema_json  TEXT NOT NULL DEFAULT '{}',
  python_code         TEXT NOT NULL,
  unit_test_code      TEXT NOT NULL,
  code_sha256         TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'hypothesis' CHECK (status IN ('hypothesis', 'verified', 'rejected', 'disabled')),
  sandbox_report_json TEXT,
  recall_handle       TEXT NOT NULL,
  half_life_days      REAL NOT NULL DEFAULT 60.0,
  active_access_count REAL NOT NULL DEFAULT 0.0,
  last_activated_at   TEXT NOT NULL,
  verified_at         TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_executable_skills_scope
  ON executable_skills(role_id, audience_id, visibility, status);

-- One decision per inbound group event. Keep the original score apart from
-- transport outcomes. No message body, member ID or provider response.
CREATE TABLE IF NOT EXISTS group_admission_audit (
  admission_id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL,
  audience_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  admitted_at TEXT NOT NULL,
  score REAL,
  threshold REAL,
  decision_json TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'admitted',
  trimmed INTEGER NOT NULL DEFAULT 0,
  action TEXT,
  receipt_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_admission_scope ON group_admission_audit(role_id,audience_id,session_id,admitted_at);
CREATE INDEX IF NOT EXISTS idx_contact_scope ON proactive_audit(role_id,audience_id,created_at);

-- Room-local directed counts only. No provider event IDs, quotes or message bodies.
CREATE TABLE IF NOT EXISTS group_peer_days (
  role_id TEXT NOT NULL REFERENCES roles(role_id) ON DELETE CASCADE,
  audience_id TEXT NOT NULL REFERENCES audiences(audience_id) ON DELETE CASCADE,
  room_key TEXT NOT NULL,
  day TEXT NOT NULL,
  room_label TEXT,
  seen BLOB NOT NULL CHECK(length(seen)=16384),
  PRIMARY KEY(role_id,audience_id,room_key,day)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_peer_expiry ON group_peer_days(day);
CREATE TABLE IF NOT EXISTS group_peer_links (
  role_id TEXT NOT NULL,
  audience_id TEXT NOT NULL,
  room_key TEXT NOT NULL,
  day TEXT NOT NULL,
  sender_key TEXT NOT NULL,
  target_key TEXT NOT NULL,
  sender_label TEXT,
  target_label TEXT,
  mentions INTEGER NOT NULL CHECK(mentions>=0),
  replies INTEGER NOT NULL CHECK(replies>=0),
  CHECK(sender_key<>target_key),
  PRIMARY KEY(role_id,audience_id,room_key,day,sender_key,target_key),
  FOREIGN KEY(role_id,audience_id,room_key,day)
    REFERENCES group_peer_days(role_id,audience_id,room_key,day) ON DELETE CASCADE
) WITHOUT ROWID;
`;


//# sourceURL=packages\storage\src\schema.ts