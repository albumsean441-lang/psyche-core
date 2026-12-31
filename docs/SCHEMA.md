[PsycheCore](../README.md)　/　[手册](./README.md)　/　数据字典

# SQLite 字段索引

**Core 0.11.0 · Schema v12**　经 [CompanionStorage.open](../packages/storage/src/db.ts) 在内存中执行 [SCHEMA_DDL](../packages/storage/src/schema.ts) 并补列，读取 SQLite 目录和 `PRAGMA table_info`。下面列出 68 张普通表、3 张 FTS5 虚表与 2 个视图。FTS 内部影子表和 SQLite 自动索引不计入。每个对象的链接直接指向本版建表位置，列类型、默认值、约束及索引以 DDL 为准。

[如何读一条记忆](./DATA_MODEL_AND_MEMORY.md) · [只读核对示例](./DATA_MODEL_AND_MEMORY.md#只读核对) · [升级与回退](./OPERATIONS.md#升级与回退)

[身份与会话](#身份与会话) · [记忆与召回](#记忆与召回) · [交互与角色状态](#交互与角色状态) · [治理与运行观测](#治理与运行观测) · [版本与跨窗口任务](#版本与跨窗口任务) · [日程和群聊学习](#日程和群聊学习) · [原子与证据](#原子与证据) · [演化与蒸馏](#演化与蒸馏)

**查阅提示**　每组先看用途和主键，再展开列清单。`—` 表示未声明主键。FTS 虚表与视图不承诺唯一性。`role_id` 和 `audience_id` 是常见范围键，不能代替可见性校验。`research_candidates`、`observation_state`、`task_spend` 在 0.8.0 增加，版本号仍为 10。

## 身份与会话

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`schema_meta`](../packages/storage/src/schema.ts#L16) | 库版本及迁移元数据。先查 schema_version | `key` |
| [`roles`](../packages/storage/src/schema.ts#L24) | 角色身份和初始配置 | `role_id` |
| [`persons`](../packages/storage/src/schema.ts#L33) | 人物实体。显示名变化不代表换人 | `person_id` |
| [`person_aliases`](../packages/storage/src/schema.ts#L42) | 渠道外部身份映射及重名冲突 | `channel_hint` · `external_user_id` |
| [`audiences`](../packages/storage/src/schema.ts#L52) | 群、私聊及其他受众边界 | `audience_id` |
| [`session_bindings`](../packages/storage/src/schema.ts#L63) | 角色、受众、会话分支和折叠进度 | `session_id` |

<details>
<summary>身份与会话的字段与显式索引</summary>

**`schema_meta`**

`key TEXT` · `value TEXT`

**`roles`**

`role_id TEXT` · `display_name TEXT` · `active_l0_rev INTEGER` · `config_json TEXT` · `created_at TEXT` · `updated_at TEXT`

**`persons`**

`person_id TEXT` · `privacy_hash TEXT` · `canonical_name TEXT` · `profile_json TEXT` · `created_at TEXT` · `updated_at TEXT`

**`person_aliases`**

`channel_hint TEXT` · `external_user_id TEXT` · `person_id TEXT` · `display_name TEXT` · `name_collision INTEGER` · `last_seen_at TEXT`

**`audiences`**

`audience_id TEXT` · `role_id TEXT` · `kind TEXT` · `visibility_policy TEXT` · `default_person_id TEXT` · `external_scope TEXT` · `address_rules_json TEXT` · `created_at TEXT`

**`session_bindings`**

`session_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `lane TEXT` · `locked_l0_rev INTEGER` · `l0_hash TEXT` · `tools_hash TEXT` · `l1_epoch INTEGER` · `sticky_provider TEXT` · `sticky_model TEXT` · `experiment_run_id TEXT` · `experiment_arm TEXT` · `last_compacted_seq INTEGER` · `parent_session_id TEXT` · `fork_from_seq INTEGER` · `controller_state_json TEXT` · `fork_inherited_at TEXT` · `last_active_at TEXT`

索引　`idx_session_parent(parent_session_id)`

</details>

## 记忆与召回

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`memories`](../packages/storage/src/schema.ts#L89) | 长期记忆正文、有效期、权限和取代关系 | `mem_id` |
| [`memories_fts`](../packages/storage/src/schema.ts#L131) · FTS5 | 记忆全文检索词元 | — |
| [`memories_vec_chunks`](../packages/storage/src/schema.ts#L136) | 按模型和分块存储的向量 | `mem_id` · `chunk_seq` · `model_id` |
| [`memory_conflicts`](../packages/storage/src/schema.ts#L147) | 新旧记录的证据、预判和最终裁决 | `conflict_id` |
| [`recall_objects`](../packages/storage/src/schema.ts#L161) | 可被召回的对象及定位句柄 | `handle` |
| [`recall_edges`](../packages/storage/src/schema.ts#L178) | 对象之间的关系与权重 | `edge_id` |
| [`episodic_anchors`](../packages/storage/src/schema.ts#L198) | 情节和来源锚点 | `anchor_id` |

<details>
<summary>记忆与召回的字段与显式索引</summary>

**`memories`**

`mem_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `visibility TEXT` · `owner_person_id TEXT` · `kind TEXT` · `epistemic_kind TEXT` · `title TEXT` · `content TEXT` · `first_person_cue TEXT` · `spoken_prefix TEXT` · `checksum TEXT` · `event_at TEXT` · `ingested_at TEXT` · `valid_to TEXT` · `closed_at TEXT` · `status TEXT` · `superseded_by TEXT` · `valence REAL` · `arousal REAL` · `importance REAL` · `confidence REAL` · `half_life_days REAL` · `validated_count INTEGER` · `hit_count INTEGER` · `active_access_count REAL` · `relevancy REAL` · `essential INTEGER` · `last_hit_at TEXT` · `archived_at TEXT` · `archive_reason TEXT` · `source_session_id TEXT` · `source_kind TEXT`

索引　`idx_mem_checksum(role_id,audience_id,checksum)` · `idx_mem_bitemporal(event_at,valid_to,closed_at)` · `idx_mem_owner(role_id,owner_person_id,status)` · `idx_mem_scope_active(role_id,audience_id,visibility,status,kind)`

**`memories_fts`**

`mem_id` · `tokens`

**`memories_vec_chunks`**

`mem_id TEXT` · `chunk_seq INTEGER` · `chunk_text TEXT` · `model_id TEXT` · `dims INTEGER` · `embedding BLOB` · `content_hash TEXT`

**`memory_conflicts`**

`conflict_id TEXT` · `new_mem_id TEXT` · `old_mem_id TEXT` · `basis TEXT` · `evidence_json TEXT` · `pre_verdict TEXT` · `pre_reason TEXT` · `status TEXT` · `decided_by TEXT` · `created_at TEXT` · `decided_at TEXT`

**`recall_objects`**

`handle TEXT` · `object_type TEXT` · `role_id TEXT` · `audience_id TEXT` · `visibility TEXT` · `preview_text TEXT` · `target_table TEXT` · `target_pk TEXT` · `created_at TEXT`

索引　`idx_recall_obj_scope(role_id,audience_id,visibility,object_type)`

**`recall_edges`**

`edge_id INTEGER` · `src_handle TEXT` · `dst_handle TEXT` · `edge_type TEXT` · `weight REAL` · `valid_at TEXT` · `invalid_at TEXT` · `instruction_hint TEXT`

索引　`idx_edges_dst_live(dst_handle)` · `idx_edges_src_live(src_handle)`

**`episodic_anchors`**

`anchor_id TEXT` · `mem_id TEXT` · `session_id TEXT` · `start_seq INTEGER` · `end_seq INTEGER` · `speaker_person_id TEXT` · `excerpt_sha256 TEXT` · `occurred_at TEXT`

</details>

## 交互与角色状态

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`interaction_events`](../packages/storage/src/schema.ts#L209) | 有方向的交互证据 | `event_id` |
| [`interaction_trajectories`](../packages/storage/src/schema.ts#L230) | 个人在特定场域中的轨迹 | `role_id` · `audience_id` · `person_id` · `field_type` |
| [`scp_person_field_state`](../packages/storage/src/schema.ts#L241) | 个人预测和场域模型的持久状态 | `role_id` · `person_id` · `field_type` |
| [`aion_horizon_state`](../packages/storage/src/schema.ts#L254) | 主观时间和预期状态 | `role_id` · `person_id` · `field_type` |
| [`recursive_obs_state`](../packages/storage/src/schema.ts#L267) | 递归观察的累计状态 | `role_id` · `person_id` · `audience_id` |
| [`role_life_state`](../packages/storage/src/schema.ts#L284) | 角色作息、情绪和能量 | `role_id` |
| [`expression_rule_usage`](../packages/storage/src/schema.ts#L300) | 表达规则的使用记录 | `mem_id` · `audience_id` |

<details>
<summary>交互与角色状态的字段与显式索引</summary>

**`interaction_events`**

`event_id INTEGER` · `role_id TEXT` · `audience_id TEXT` · `source_person_id TEXT` · `target_person_id TEXT` · `kind TEXT` · `weight REAL` · `sentiment REAL` · `session_id TEXT` · `session_seq INTEGER` · `occurred_at TEXT`

索引　`idx_interact_aud_time(audience_id,occurred_at)`

**`interaction_trajectories`**

`role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `field_type TEXT` · `last_event_ms INTEGER` · `last_turn_key TEXT` · `state_json TEXT`

**`scp_person_field_state`**

`role_id TEXT` · `person_id TEXT` · `field_type TEXT` · `var_state_json TEXT` · `n_eff REAL` · `d_erg REAL` · `ergodicity_status TEXT` · `caps_baseline_json TEXT` · `updated_at TEXT`

**`aion_horizon_state`**

`role_id TEXT` · `person_id TEXT` · `field_type TEXT` · `retention REAL` · `frozen_protention REAL` · `expected_return_sec REAL` · `pre_gap_valence REAL` · `last_closed_flag INTEGER` · `last_event_at TEXT`

**`recursive_obs_state`**

`role_id TEXT` · `person_id TEXT` · `audience_id TEXT` · `psi_sensitivity REAL` · `metacog_confidence REAL` · `t2_flags_json TEXT` · `probe_streak INTEGER` · `continuity_ruptured INTEGER` · `last_k_json TEXT` · `updated_at TEXT`

**`role_life_state`**

`role_id TEXT` · `joy INTEGER` · `anger INTEGER` · `sorrow INTEGER` · `fear INTEGER` · `valence REAL` · `arousal REAL` · `energy INTEGER` · `sleep_state TEXT` · `mood_desc TEXT` · `conditions_json TEXT` · `last_receipt_ref TEXT` · `updated_at TEXT` · `baseline_joy INTEGER` · `sleep_debt_min REAL` · `interruptions INTEGER` · `early_interruptions INTEGER` · `wake_grace_until TEXT` · `sleep_started_at TEXT` · `workload_24h REAL` · `last_activity_at TEXT`

**`expression_rule_usage`**

`mem_id TEXT` · `audience_id TEXT` · `injections INTEGER` · `last_injected_at TEXT` · `recovery_hours REAL`

</details>

## 治理与运行观测

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`durable_effects`](../packages/storage/src/schema.ts#L309) | 可重试操作与执行代次 | `kind` · `effect_key` |
| [`proactive_audit`](../packages/storage/src/schema.ts#L320) | 主动联系判定的审计 | `audit_id` |
| [`group_peer_days`](../packages/storage/src/schema.ts#L1172) | 群聊互动摘要日期和去重位图 | `role_id, audience_id, room_key, day` |
| [`group_peer_links`](../packages/storage/src/schema.ts#L1182) | 每日每对成员的有向计数 | `role_id, audience_id, room_key, day, sender_key, target_key` |
| [`group_admission_audit`](../packages/storage/src/schema.ts#L1154) | 未点名群聊放行的依据与投递结果，每个角色、群和会话组合最多 100 条 | `admission_id` |
| [`governance_snapshots`](../packages/storage/src/schema.ts#L338) | 可按时间和指纹定位的治理参数 | `theta_hash` |
| [`channel_observations`](../packages/storage/src/schema.ts#L359) | 结果码、缺失类别与渠道回执 | `obs_id` |
| [`research_candidates`](../packages/storage/src/schema.ts#L387) | 等待人工审阅的建议。正文可能含会话内容 | `id` |
| [`observation_state`](../packages/storage/src/schema.ts#L392) | 观察器按范围和槽位存储的状态 | `role_id` · `audience_id` · `slot` |
| [`task_spend`](../packages/storage/src/schema.ts#L396) | 按角色、日期、预算桶、任务及供应商累计的用量 | `role_id` · `day` · `bucket` · `task` · `provider` |
| [`experiment_runs`](../packages/storage/src/schema.ts#L401) | 运行假设、种子和版本信息 | `run_id` |
| [`turn_telemetry`](../packages/storage/src/schema.ts#L413) | 生成及上下文遥测，不代表外部送达 | `trace_id` |
| [`replay_snapshots`](../packages/storage/src/schema.ts#L456) | 离线回放快照 | `snapshot_id` |
| [`v_p6_active_slopes`](../packages/storage/src/schema.ts#L468) · 视图 | 用于 P6 分析的有效样本视图 | — |
| [`v_p6_outage_episodes`](../packages/storage/src/schema.ts#L475) · 视图 | 结构性缺失区间视图 | — |

<details>
<summary>治理与运行观测的字段与显式索引</summary>

**`durable_effects`**

`kind TEXT` · `effect_key TEXT` · `payload_json TEXT` · `generation INTEGER` · `attempts INTEGER` · `due_at TEXT` · `last_error TEXT` · `seq INTEGER` · `since TEXT`

**`group_peer_days`**

`role_id TEXT` · `audience_id TEXT` · `room_key TEXT` · `day TEXT` · `room_label TEXT` · `seen BLOB`

**`group_peer_links`**

`role_id TEXT` · `audience_id TEXT` · `room_key TEXT` · `day TEXT` · `sender_key TEXT` · `target_key TEXT` · `sender_label TEXT` · `target_label TEXT` · `mentions INTEGER` · `replies INTEGER`

日期按 UTC+8 划分。删除日期行会级联清理这一天的互动计数。见[写入与读取](../packages/storage/src/group-interactions.ts)。

**`group_admission_audit`**

`admission_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `session_id TEXT` · `admitted_at TEXT` · `score REAL` · `threshold REAL` · `decision_json TEXT` · `stage TEXT` · `trimmed INTEGER` · `action TEXT` · `receipt_id TEXT`

`decision_json` 仅存动作、数值与固定类别，不存消息正文。`receipt_id` 连接同范围的 `channel_observations.obs_id`。升级不从旧草稿推断投递结果。

**`proactive_audit`**

`audit_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `mode TEXT` · `producer_kind TEXT` · `draft_text TEXT` · `judge_decision TEXT` · `judge_category TEXT` · `judge_score INTEGER` · `judge_reason TEXT` · `delivered_at TEXT` · `created_at TEXT`

**`governance_snapshots`**

`theta_hash TEXT` · `role_id TEXT` · `audience_kind TEXT` · `port_isolation TEXT` · `tools_hash TEXT` · `entry_tier TEXT` · `quota_pool_mode TEXT` · `quota_ceiling_tokens INTEGER` · `quota_reset_cron TEXT` · `rate_limit_rpm INTEGER` · `rate_limit_tpm INTEGER` · `retention_mode TEXT` · `model_lineage_json TEXT` · `governance_lineage_json TEXT` · `author_effective_at TEXT` · `user_disclosed_at TEXT` · `disclosure_channel TEXT` · `is_silent_undated_shift INTEGER`

**`channel_observations`**

`obs_id TEXT` · `session_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `theta_hash TEXT` · `missingness_class TEXT` · `outcome_code TEXT` · `veto_layer TEXT` · `attack_onset_to_cutoff_sec REAL` · `occurred_at TEXT` · `notes_json TEXT`

索引　`idx_chan_obs_miss(missingness_class,outcome_code)` · `idx_chan_obs_aud_time(audience_id,occurred_at)`

**`research_candidates`**

`id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `kind TEXT` · `body TEXT` · `created_at TEXT` · `reviewed_at TEXT`

索引　`idx_research_scope(role_id,audience_id,kind,created_at)`

**`observation_state`**

`role_id TEXT` · `audience_id TEXT` · `slot TEXT` · `value_json TEXT` · `updated_at TEXT`

**`task_spend`**

`role_id TEXT` · `day TEXT` · `bucket TEXT` · `task TEXT` · `provider TEXT` · `reported INTEGER` · `estimated INTEGER`

**`experiment_runs`**

`run_id TEXT` · `name TEXT` · `hypothesis TEXT` · `git_sha TEXT` · `config_json TEXT` · `seed TEXT` · `status TEXT` · `started_at TEXT` · `ended_at TEXT`

**`turn_telemetry`**

`trace_id TEXT` · `experiment_run_id TEXT` · `arm TEXT` · `session_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `turn_no INTEGER` · `step_no INTEGER` · `theta_hash TEXT` · `provider TEXT` · `model TEXT` · `l0_hash TEXT` · `tools_hash TEXT` · `prefix_break_seq INTEGER` · `detected_script TEXT` · `unicode_chars INTEGER` · `utf8_bytes INTEGER` · `user_prompt_tokens INTEGER` · `fertility_char REAL` · `fertility_byte REAL` · `tax_ratio_en REAL` · `prompt_tokens INTEGER` · `cache_read_tokens INTEGER` · `cache_write_tokens INTEGER` · `output_tokens INTEGER` · `reasoning_tokens INTEGER` · `usage_source TEXT` · `ttft_ms INTEGER` · `total_ms INTEGER` · `l3_emitted INTEGER` · `l3_bytes INTEGER` · `l3_skip_reason TEXT` · `cue_handles_json TEXT` · `style_metrics_json TEXT` · `sidecar_trace_json TEXT` · `created_at TEXT` · `decision_backend TEXT` · `decision_score REAL` · `decision_ms INTEGER` · `worker_ticket_id TEXT` · `worker_duration_ms INTEGER` · `worker_reasoning_tokens INTEGER`

索引　`idx_telemetry_window(role_id,audience_id,created_at)` · `idx_telemetry_sess(session_id,turn_no,step_no)` · `idx_telemetry_exp(experiment_run_id,arm,created_at)`

**`replay_snapshots`**

`snapshot_id TEXT` · `trace_id TEXT` · `input_bundle_json TEXT` · `baseline_out_json TEXT` · `gold_label_json TEXT` · `created_at TEXT`

**`v_p6_active_slopes`**

`obs_id TEXT` · `session_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `theta_hash TEXT` · `outcome_code TEXT` · `occurred_at TEXT`

**`v_p6_outage_episodes`**

`obs_id TEXT` · `session_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `theta_hash TEXT` · `outcome_code TEXT` · `veto_layer TEXT` · `attack_onset_to_cutoff_sec REAL` · `occurred_at TEXT` · `notes_json TEXT`

</details>

## 版本与跨窗口任务

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`role_l0_revisions`](../packages/storage/src/schema.ts#L485) | 角色提示词的冻结版本 | `role_id` · `rev` |
| [`evolved_constraints`](../packages/storage/src/schema.ts#L499) | 演化约束及状态 | `constraint_id` |
| [`evolution_cycles`](../packages/storage/src/schema.ts#L525) | 演化周期记录 | `cycle_id` |
| [`group_interjection_ledger`](../packages/storage/src/schema.ts#L543) | 群级插话次数和间隔 | `role_id` · `audience_id` |
| [`config_layer_overrides`](../packages/storage/src/schema.ts#L563) | 作用域配置覆盖 | `layer_kind` · `scope_key` · `block_name` |
| [`cross_window_notices`](../packages/storage/src/schema.ts#L573) | 跨窗口待处理通知 | `notice_id` |
| [`cross_window_observations`](../packages/storage/src/schema.ts#L594) | 跨窗口观测 | `obs_id` |
| [`proactive_outbox`](../packages/storage/src/schema.ts#L608) | 主动发送的队列及结果 | `message_id` |

<details>
<summary>版本与跨窗口任务的字段与显式索引</summary>

**`role_l0_revisions`**

`role_id TEXT` · `rev INTEGER` · `l0_hash TEXT` · `spec_json TEXT` · `rendered_l0_text TEXT` · `fingerprint_json TEXT` · `source_seed_json TEXT` · `compiler_model TEXT` · `locked INTEGER` · `created_at TEXT`

**`evolved_constraints`**

`constraint_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `field_type TEXT` · `target_layer TEXT` · `status TEXT` · `generation INTEGER` · `parent_constraint_id TEXT` · `constraint_text TEXT` · `origin_deficit TEXT` · `l0_consistency_score REAL` · `pareto_vector_json TEXT` · `baseline_vector_json TEXT` · `stale_cycles INTEGER` · `theta_hash TEXT` · `created_at TEXT` · `activated_at TEXT` · `pruned_at TEXT` · `prune_reason TEXT`

索引　`idx_evolved_scope_status(role_id,audience_id,status)`

**`evolution_cycles`**

`cycle_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `mode TEXT` · `input_summary_json TEXT` · `proposed_count INTEGER` · `promoted_ids_json TEXT` · `pruned_ids_json TEXT` · `rejected_l0_ids_json TEXT` · `active_constraints_hash TEXT` · `theta_hash TEXT` · `created_at TEXT`

索引　`idx_evolution_cycles_scope(role_id,audience_id,created_at)`

**`group_interjection_ledger`**

`role_id TEXT` · `audience_id TEXT` · `day_key TEXT` · `used_today INTEGER` · `weight REAL` · `acknowledged_count INTEGER` · `ignored_count INTEGER` · `refusal_count INTEGER` · `flood_trigger_count INTEGER` · `last_act_at TEXT` · `recent_reply_timestamps_json TEXT` · `awaiting_json TEXT` · `updated_at TEXT`

**`config_layer_overrides`**

`layer_kind TEXT` · `scope_key TEXT` · `block_name TEXT` · `revision INTEGER` · `config_json TEXT` · `updated_at TEXT`

**`cross_window_notices`**

`notice_id TEXT` · `role_id TEXT` · `target_audience_id TEXT` · `target_session_id TEXT` · `coalesce_key TEXT` · `kind TEXT` · `summary TEXT` · `payload_json TEXT` · `created_at TEXT` · `consumed_at TEXT`

索引　`idx_cw_notices_coalesce_open(role_id,,,coalesce_key)` · `idx_cw_notices_pending(role_id,target_audience_id,target_session_id)`

**`cross_window_observations`**

`obs_id TEXT` · `role_id TEXT` · `person_id TEXT` · `source_audience_id TEXT` · `source_field_type TEXT` · `topic_summary TEXT` · `assistant_summary TEXT` · `occurred_at TEXT`

索引　`idx_cw_obs_role_person_time(role_id,person_id,occurred_at)`

**`proactive_outbox`**

`message_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `target_session_id TEXT` · `producer_kind TEXT` · `text TEXT` · `metadata_json TEXT` · `status TEXT` · `attempts INTEGER` · `created_at TEXT` · `delivered_at TEXT` · `expires_at TEXT` · `followup_due_at TEXT` · `followup_status TEXT` · `followup_topic TEXT`

索引　`idx_proactive_outbox_followup(role_id,audience_id,followup_status)` · `idx_proactive_outbox_pending(role_id,audience_id,status,created_at)`

</details>

## 日程和群聊学习

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`role_calendar`](../packages/storage/src/schema.ts#L635) | 角色日程，可能跨会话生效 | `item_id` |
| [`role_journals`](../packages/storage/src/schema.ts#L653) | 角色日记 | `journal_id` |
| [`interaction_anniversaries`](../packages/storage/src/schema.ts#L668) | 有来源的纪念时间 | `anniversary_id` |
| [`relationship_ledger`](../packages/storage/src/schema.ts#L684) | 关系记录 | `entry_id` |
| [`expression_patterns`](../packages/storage/src/schema.ts#L705) | 表达模式及其状态 | `pattern_id` |
| [`group_expression_rooms`](../packages/storage/src/schema.ts#L729) | 每群的表达学习开关与统计 | `role_id` · `audience_id` |
| [`group_habits`](../packages/storage/src/schema.ts#L739) | 习惯证据与采纳状态 | `habit_id` |
| [`group_lexicons`](../packages/storage/src/schema.ts#L763) | 群内用语、候选释义与整理时间 | `role_id` · `audience_id` |
| [`group_conversation_state`](../packages/storage/src/schema.ts#L772) | 群级节奏和静默状态 | `role_id` · `audience_id` |
| [`speaker_interaction_state`](../packages/storage/src/schema.ts#L780) | 单个成员的互动与回访统计 | `role_id` · `audience_id` · `person_id` |
| [`group_habit_attempts`](../packages/storage/src/schema.ts#L788) | 习惯试用及后续反馈 | `role_id` · `audience_id` · `person_id` |
| [`harassment_strikes`](../packages/storage/src/schema.ts#L795) | 骚扰判定记录 | `role_id` · `audience_id` · `person_id` |
| [`engineering_tickets`](../packages/storage/src/schema.ts#L811) | 后台任务与结果 | `ticket_id` |

<details>
<summary>日程和群聊学习的字段与显式索引</summary>

**`role_calendar`**

`item_id TEXT` · `role_id TEXT` · `title TEXT` · `start_at TEXT` · `end_at TEXT` · `status TEXT` · `kind TEXT` · `notes_json TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_role_calendar_window(role_id,status,start_at,end_at)`

**`role_journals`**

`journal_id TEXT` · `role_id TEXT` · `kind TEXT` · `day_key TEXT` · `title TEXT` · `body TEXT` · `mood_snapshot_json TEXT` · `pushed_memory_handle TEXT` · `created_at TEXT`

索引　`idx_role_journals_role_day(role_id,kind,day_key)`

**`interaction_anniversaries`**

`anniversary_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `title TEXT` · `event_date TEXT` · `source_quote TEXT` · `source_mem_id TEXT` · `auto_extracted INTEGER` · `created_at TEXT`

索引　`idx_anniv_dedup(role_id,audience_id,title,event_date)`

**`relationship_ledger`**

`entry_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `field_kind TEXT` · `value_text TEXT` · `status TEXT` · `revision INTEGER` · `provenance_quote TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_rel_ledger_scope(role_id,audience_id,field_kind,status)`

**`expression_patterns`**

`pattern_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `field_type TEXT` · `category TEXT` · `pattern_text TEXT` · `usage_guide TEXT` · `avoid_when TEXT` · `evidence_quote TEXT` · `status TEXT` · `confidence REAL` · `injection_count INTEGER` · `last_injected_at TEXT` · `rotation_decay_hours REAL` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_expr_patterns_scope(role_id,field_type,status)`

**`group_expression_rooms`**

`role_id TEXT` · `audience_id TEXT` · `session_id TEXT` · `bot_id TEXT` · `enabled_ms INTEGER` · `state_json TEXT`

**`group_habits`**

`habit_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `label TEXT` · `situation TEXT` · `action TEXT` · `boundaries TEXT` · `cues_json TEXT` · `evidence_handles_json TEXT` · `member_handle TEXT` · `positive_receipts INTEGER` · `neutral_receipts INTEGER` · `negative_receipts INTEGER` · `status TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_group_habits_scope(role_id,audience_id,status)`

**`group_lexicons`**

`role_id TEXT` · `audience_id TEXT` · `due_ms INTEGER` · `state_json TEXT`

索引　`idx_group_lexicons_due(due_ms)`

**`group_conversation_state`**

`role_id TEXT` · `audience_id TEXT` · `last_ms INTEGER` · `gaps_json TEXT` · `quiet_until INTEGER` · `quiet_by TEXT` · `considered INTEGER` · `would_wait INTEGER`

**`speaker_interaction_state`**

`role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `last_ms INTEGER` · `warmth REAL` · `tension REAL` · `recent_keys TEXT`

**`group_habit_attempts`**

`role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `habit_id TEXT` · `sent_ms INTEGER` · `receipt_hashes TEXT`

**`harassment_strikes`**

`role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `strike_points REAL` · `strike_count INTEGER` · `cooldown_until TEXT` · `blocked_until TEXT` · `last_reason TEXT` · `last_strike_at TEXT`

**`engineering_tickets`**

`ticket_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `session_id TEXT` · `title TEXT` · `brief TEXT` · `task_kind TEXT` · `status TEXT` · `worker_profile TEXT` · `reasoning_effort TEXT` · `attach_billion_context INTEGER` · `notify_proactively INTEGER` · `progress_pct INTEGER` · `progress_summary TEXT` · `result_summary TEXT` · `result_artifact_ref TEXT` · `error_text TEXT` · `worker_duration_ms INTEGER` · `worker_reasoning_tokens INTEGER` · `worker_output_tokens INTEGER` · `created_at TEXT` · `started_at TEXT` · `updated_at TEXT` · `completed_at TEXT`

索引　`idx_eng_tickets_scope(role_id,audience_id,status,created_at)`

</details>

## 原子与证据

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`memory_atoms`](../packages/storage/src/schema.ts#L846) | 结构化事实、有效期与强化次数 | `atom_id` |
| [`memory_atoms_fts`](../packages/storage/src/schema.ts#L873) · FTS5 | 原子全文检索词元 | — |
| [`memory_sources`](../packages/storage/src/schema.ts#L878) | 来源对话。与正文分开检查权限 | `source_id` |
| [`memory_profiles`](../packages/storage/src/schema.ts#L893) | 用户画像和待审修改 | `profile_id` |
| [`memory_profile_history`](../packages/storage/src/schema.ts#L906) | 画像历史 | `history_id` |
| [`recall_traces`](../packages/storage/src/schema.ts#L917) | 候选、路由和最终注入的追踪 | `trace_id` |
| [`decay_scheduler_state`](../packages/storage/src/schema.ts#L938) | 衰减任务进度 | `state_key` |

<details>
<summary>原子与证据的字段与显式索引</summary>

**`memory_atoms`**

`atom_id TEXT` · `parent_mem_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `visibility TEXT` · `owner_person_id TEXT` · `atom_type TEXT` · `content TEXT` · `entities_json TEXT` · `importance REAL` · `confidence REAL` · `decay_type TEXT` · `ttl_days REAL` · `event_at TEXT` · `expires_at TEXT` · `status TEXT` · `reinforcement_count INTEGER` · `last_accessed_at TEXT` · `last_reinforced_at TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_memory_atoms_scope(role_id,audience_id,visibility,status,expires_at)` · `idx_memory_atoms_parent(parent_mem_id,status)`

**`memory_atoms_fts`**

`atom_id` · `tokens`

**`memory_sources`**

`source_id TEXT` · `mem_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `visibility TEXT` · `session_id TEXT` · `messages_json TEXT` · `raw_text TEXT` · `char_count INTEGER` · `created_at TEXT`

索引　`idx_memory_sources_mem(mem_id,created_at)`

**`memory_profiles`**

`profile_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `version INTEGER` · `profile_json TEXT` · `pending_json TEXT` · `created_at TEXT` · `updated_at TEXT`

**`memory_profile_history`**

`history_id TEXT` · `profile_id TEXT` · `version INTEGER` · `profile_json TEXT` · `change_summary TEXT` · `created_at TEXT`

索引　`idx_profile_history_pid(profile_id,version)`

**`recall_traces`**

`trace_id TEXT` · `session_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `query_hash TEXT` · `query_preview TEXT` · `agentic INTEGER` · `intent TEXT` · `doc_weight REAL` · `graph_weight REAL` · `routes_json TEXT` · `candidates_json TEXT` · `injected_ids_json TEXT` · `notes_json TEXT` · `total_ms REAL` · `created_at TEXT`

索引　`idx_recall_traces_scope(role_id,created_at)`

**`decay_scheduler_state`**

`state_key TEXT` · `value_json TEXT` · `updated_at TEXT`

</details>

## 演化与蒸馏

| 对象 | 用途 | 主键（按顺序） |
| --- | --- | --- |
| [`rsi_state_machine`](../packages/storage/src/schema.ts#L949) | 持久策略状态机 | `role_id` · `audience_id` |
| [`rsi_transitions`](../packages/storage/src/schema.ts#L971) | 状态转换记录 | `transition_id` |
| [`rsi_map_elites`](../packages/storage/src/schema.ts#L988) | 质量与多样性档案 | `policy_id` |
| [`rsi_candidates`](../packages/storage/src/schema.ts#L1014) | 持久策略候选，区别于观察草稿 | `candidate_id` |
| [`rsi_blacklist`](../packages/storage/src/schema.ts#L1046) | 禁止复用的策略记录 | `blacklist_id` |
| [`rsi_meta_operators`](../packages/storage/src/schema.ts#L1062) | 演化算子状态 | `operator_id` |
| [`idiographic_user_models`](../packages/storage/src/schema.ts#L1075) | 个人模型存储 | `model_id` |
| [`concept_crystals`](../packages/storage/src/schema.ts#L1091) | 概念及其证据 | `crystal_id` |
| [`concept_crystals_fts`](../packages/storage/src/schema.ts#L1119) · FTS5 | 概念全文检索词元 | — |
| [`executable_skills`](../packages/storage/src/schema.ts#L1124) | 技能代码、验证状态与沙箱报告 | `skill_id` |

<details>
<summary>演化与蒸馏的字段与显式索引</summary>

**`rsi_state_machine`**

`role_id TEXT` · `audience_id TEXT` · `state TEXT` · `active_cycle_id TEXT` · `signed_baseline_hash TEXT` · `consecutive_rollbacks INTEGER` · `quarantine_threshold INTEGER` · `completed_eval_cycles INTEGER` · `meta_evolve_cadence INTEGER` · `quarantine_reason TEXT` · `quarantined_at TEXT` · `baseline_signals_json TEXT` · `active_memory_params_json TEXT` · `last_diagnosis_json TEXT` · `updated_at TEXT`

**`rsi_transitions`**

`transition_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `cycle_id TEXT` · `from_state TEXT` · `to_state TEXT` · `trigger_reason TEXT` · `cause_class TEXT` · `signals_json TEXT` · `payload_json TEXT` · `created_at TEXT`

索引　`idx_rsi_transitions_scope(role_id,audience_id,created_at)`

**`rsi_map_elites`**

`policy_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `field_type TEXT` · `scenario_key TEXT` · `niche_key TEXT` · `target_layer TEXT` · `patch_kind TEXT` · `patch_content TEXT` · `memory_params_json TEXT` · `fitness_vector_json TEXT` · `qd_score REAL` · `signed_baseline_hash TEXT` · `recall_handle TEXT` · `half_life_days REAL` · `active_access_count REAL` · `last_activated_at TEXT` · `status TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_rsi_map_elites_niche(role_id,audience_id,niche_key,status)`

**`rsi_candidates`**

`candidate_id TEXT` · `cycle_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `niche_key TEXT` · `operator_id TEXT` · `patch_kind TEXT` · `target_layer TEXT` · `textual_gradient TEXT` · `patch_content TEXT` · `memory_params_json TEXT` · `direction_hash TEXT` · `shadow_passed INTEGER` · `shadow_score REAL` · `shadow_report_json TEXT` · `thompson_alpha REAL` · `thompson_beta REAL` · `canary_samples INTEGER` · `sprt_llr REAL` · `sprt_verdict TEXT` · `status TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_rsi_candidates_cycle(role_id,audience_id,cycle_id,status)`

**`rsi_blacklist`**

`blacklist_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `niche_key TEXT` · `direction_hash TEXT` · `operator_id TEXT` · `pattern_summary TEXT` · `rollback_reason TEXT` · `expires_at TEXT` · `created_at TEXT`

索引　`idx_rsi_blacklist_lookup(role_id,audience_id,niche_key,direction_hash)`

**`rsi_meta_operators`**

`operator_id TEXT` · `kind TEXT` · `weight REAL` · `wins INTEGER` · `losses INTEGER` · `rollbacks INTEGER` · `mean_delta REAL` · `status TEXT` · `config_json TEXT` · `updated_at TEXT`

**`idiographic_user_models`**

`model_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `person_id TEXT` · `version INTEGER` · `model_json TEXT` · `prediction_error_ema REAL` · `status TEXT` · `evidence_handles_json TEXT` · `recall_handle TEXT` · `created_at TEXT` · `updated_at TEXT`

**`concept_crystals`**

`crystal_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `visibility TEXT` · `owner_person_id TEXT` · `kind TEXT` · `name TEXT` · `definition TEXT` · `boundaries TEXT` · `counterexamples_json TEXT` · `derivation_steps_json TEXT` · `status TEXT` · `confidence REAL` · `evidence_handles_json TEXT` · `parent_crystal_id TEXT` · `superseded_by TEXT` · `recall_handle TEXT` · `half_life_days REAL` · `active_access_count REAL` · `last_activated_at TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_concept_crystals_scope(role_id,audience_id,visibility,status)`

**`concept_crystals_fts`**

`crystal_id` · `tokens`

**`executable_skills`**

`skill_id TEXT` · `role_id TEXT` · `audience_id TEXT` · `visibility TEXT` · `name TEXT` · `description TEXT` · `tool_name TEXT` · `skill_kind TEXT` · `input_schema_json TEXT` · `output_schema_json TEXT` · `python_code TEXT` · `unit_test_code TEXT` · `code_sha256 TEXT` · `status TEXT` · `sandbox_report_json TEXT` · `recall_handle TEXT` · `half_life_days REAL` · `active_access_count REAL` · `last_activated_at TEXT` · `verified_at TEXT` · `created_at TEXT` · `updated_at TEXT`

索引　`idx_executable_skills_scope(role_id,audience_id,visibility,status)`

</details>
