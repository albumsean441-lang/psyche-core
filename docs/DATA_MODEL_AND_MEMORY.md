# 数据模型（SQLite Schema v7）、LivingMemory v2 与 Super-Agent 持久化总线

> 对应核心源码：`packages/storage/src/*`、`packages/memory/src/*`、`packages/core/src/superagent-bus.ts`、`packages/core/src/ticket-worker.ts`、`packages/core/src/multi-role-config.ts`、`python/companion_lab/engines/{retrieval,consolidation,sna}.py`

---

## 1. 单写者 SQLite Schema v7 全量数据字典

### 1.1 事务与并发约束

- **引擎**：Node.js 24 原生 `node:sqlite`（`DatabaseSync`），零 C++ 编译依赖。
- **PRAGMA 配置**：
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA busy_timeout = 5000;`
- **单写者与嵌套事务（`CompanionStorage.atomic()`）**：
  - 所有写操作必须经由 `storage.atomic((db) => ...)`。
  - 外层与内层调用统一使用具名 **`SAVEPOINT sp_<depth>`**，允许跨模块组合事务且异常时精准回滚到对应保存点。
- **只读 Sidecar 契约**：Python 侧打开 SQLite 严格使用只读 URI `file:<path>?mode=ro&immutable=0`，并配合 WAL 快照读，杜绝 `SQLITE_BUSY` 写锁冲突。
- **在线平滑升级**：`CompanionStorage.open()` 检查 `schema_meta.schema_version`，已内置 v5 → v6 迁移逻辑（安全补建 LivingMemory v2 增量列、v6 认知引擎全套表及扩展 `recall_objects` / `recall_edges` 类型枚举）。

### 1.2 核心实体关系概览（ER 拓扑）

```mermaid
erDiagram
  roles ||--o{ audiences : owns
  roles ||--o{ session_bindings : locks_l0
  roles ||--o{ role_l0_revisions : compiles
  roles ||--|| role_life_state : shares_across_windows
  audiences ||--o{ session_bindings : scopes
  persons ||--o{ person_aliases : resolves_from
  audiences ||--o{ memories : isolates_3d
  memories ||--o{ memory_atoms : decomposes_into
  memories ||--o{ memory_sources : archives_raw_quotes
  memories ||--o{ memories_vec_chunks : embeds
  memories ||--o{ episodic_anchors : anchors_to_session_seq
  memories ||--o{ memory_conflicts : flags
  recall_objects ||--o{ recall_edges : connects_bitemporal
  roles ||--o{ rsi_state_machine : tracks_7_state
  rsi_state_machine ||--o{ rsi_transitions : audits
  rsi_state_machine ||--o{ rsi_candidates : tests_in_shadow_canary
  roles ||--o{ rsi_map_elites : stores_qd_elites
  roles ||--o{ concept_crystals : distills_tier2
  roles ||--o{ executable_skills : distills_tier3
```

### 1.3 全量表与视图清单（共 39 张表 + 3 张 FTS5 虚表 + 2 个只读视图）

#### 组 A：身份、三维隔离与 DSH Fork 谱系（5 表）

| 表名 | 主键 / 唯一约束 | 核心字段与职责 |
| --- | --- | --- |
| `schema_meta` | `PK(key)` | 记录 `schema_version = 7`、Tokenizer 版本、Embedding 指纹等元信息 |
| `interaction_trajectories` | `PK(role_id, audience_id, person_id, field_type)` | v7 的在线检查点，存储经过字段筛选的 VAR 数值、时间预期、递归观察状态及会话和轮次哈希。删除角色、受众或个人时级联清理。旧 SCP、Aion 和 K 表保留，不猜测历史数据所属的群。 |
| `roles` | `PK(role_id)` | 角色注册表：`display_name`、`active_l0_rev`、`config_json` |
| `persons` | `PK(person_id)`, `UNIQUE(privacy_hash)` | 人物实体主表（跨渠道同一用户的匿名哈希聚合） |
| `person_aliases` | `PK(channel_hint, external_user_id)` | 外部平台 ID → `person_id` 映射，含 `name_collision` 同名冲突标记 |
| `audiences` | `PK(audience_id)` | 受众域边界：`kind`（`private`/`group`/`role_self`/`session_isolated`）、`visibility_policy`（`private_only`/`group_public`/`role_shared`/`session_isolated`）、`default_person_id`、`external_scope` |
| `session_bindings` | `PK(session_id)` | DSH 会话三维绑定与缓存锁：`role_id`、`audience_id`、`lane`（`persona`/`worker`）、`locked_l0_rev`、`l0_hash`、`tools_hash`、`l1_epoch`、`sticky_provider`/`model`、`last_compacted_seq`、`parent_session_id`、`fork_from_seq`、`controller_state_json` |

#### 组 B：统一 LivingMemory v2、Chain-of-Recall 与出处隔离（13 表 + 2 FTS5）

| 表名 | 主键 / 唯一约束 | 核心字段与职责 |
| --- | --- | --- |
| `memories` | `PK(mem_id)` | 活记忆主表：3D ACL 列（`role_id`, `audience_id`, `visibility`）、`kind`（`episode`/`relational_bond`/`semantic_fact`/`life_trace`/`expression_rule`）、`epistemic_kind`（`reality`/`user_claim`/`plan`/`dream`/`fiction`/`inferred`）、双时间轴（`event_at`, `ingested_at`, `valid_to`, `closed_at`）、`status`（`proposed`/`active`/`adopted`/`merged`/`aged`/`retracted`/`deleted`）、`superseded_by`、情绪与衰减字段（`valence`, `arousal`, `importance`, `confidence`, `half_life_days`, `active_access_count`, `relevancy ∈ [0.5, 1.5]`, `essential`）、可恢复归档字段（`archived_at`, `archive_reason`） |
| `memories_fts` *(FTS5)* | `mem_id UNINDEXED` | 单源中英双语分词后的 `tokens` 全文索引 |
| `memories_vec_chunks` | `PK(mem_id, chunk_seq, model_id)` | 稠密向量切片：`model_id`、`dims`、`embedding (BLOB)`、`content_hash`（按 `model_id` 隔离，杜绝跨模型维度混算） |
| `memory_conflicts` | `PK(conflict_id)` | 新旧事实冲突裁决队列：`new_mem_id`、`old_mem_id`、`basis`、`evidence_json`、`pre_verdict`（`supersede_old`/`both_valid`/`needs_review`）、`status`（`pending`/`approved`/`both_valid`/`rejected`） |
| `recall_objects` | `PK(handle)` | 统一图节点目录：`handle` 前缀涵盖 `mem/`、`ep/`、`journal/`、`slice/`、`person/`、`worker/`、`mind/`、`crystal/`、`policy/`、`skill/`；强制携带 3D ACL |
| `recall_edges` | `PK(edge_id)`, `UNIQUE(src_handle, dst_handle, edge_type)` | 双时间轴有向加权图边（`valid_at`, `invalid_at`），14 类边：`derived_from`、`episodic_anchor`、`cooccur`、`semantic`、`supersedes`、`superseded_by`、`refines`、`verifies`、`distilled_from`、`conflicts_with`、`causal`、`involves_person`、`follow_up`、`worker_artifact` |
| `episodic_anchors` | `PK(anchor_id)` | 记忆到 DSH 会话日志区间 `(session_id, start_seq, end_seq)` 与 `excerpt_sha256` 的精确锚点 |
| `interaction_events` | `PK(event_id)` | 互动事件流水（`message`/`mention`/`reply`/`quote`/`reaction`），驱动加权 Louvain 社区发现与 SNA 关系图谱 |
| `memory_atoms` | `PK(atom_id)` | LivingMemory v2 细粒度原子事实表：6 类 `atom_type`（`episodic`/`factual`/`relational`/`preference`/`planned`/`unknown`）、3 类 `decay_type`（`linear`/`exponential`/`step`）、`ttl_days`、`expires_at`、5 态 `status`（`active`/`dormant`/`superseded`/`expired`/`forgotten`）、`reinforcement_count` |
| `memory_atoms_fts` *(FTS5)* | `atom_id UNINDEXED` | 原子事实全文索引 |
| `memory_sources` | `PK(source_id)` | **孤立原始出处库**：保存原始对话消息 `messages_json` 与 `raw_text`，**绝不写入 FTS5 或向量索引**，仅供 `read_memory_evidence` 按需验证，防止原文噪声污染召回 |
| `memory_profiles` | `PK(profile_id)`, `UNIQUE(role_id, audience_id, person_id)` | 版本化用户画像主表（4 分区 `basic` / `preferences` / `status` / `task_preferences` + `pending_json` 待审队列） |
| `memory_profile_history` | `PK(history_id)` | 画像历史版本快照与变更摘要，支持追溯与回滚 |
| `recall_traces` | `PK(trace_id)` | 可解释召回轨迹：记录每次主动/被动检索的 `intent`、`doc_weight`/`graph_weight`、各路由耗时与候选打分拆解 `candidates_json` |
| `decay_scheduler_state` | `PK(state_key)` | 记录 `last_decay_date`（用于漏跑日补偿衰减）及 Embedding Provider 指纹变化 |

#### 组 C：原创理论引擎状态与可定年治理账本（8 表 + 2 视图）

| 表/视图名 | 主键 | 核心职责 |
| --- | --- | --- |
| `scp_person_field_state` | `PK(role_id, person_id, field_type)` | 个体非遍历 `RidgeRLSVAR1` 状态矩阵 `(A, B, W)`、`n_eff`、`d_erg`、`ergodicity_status` |
| `aion_horizon_state` | `PK(role_id, person_id, field_type)` | Chronos/Aion 状态：`retention`、`frozen_protention`、`expected_return_sec`、`pre_gap_valence`、`last_closed_flag` |
| `recursive_obs_state` | `PK(role_id, person_id, audience_id)` | 递归观察状态：`psi_sensitivity`、`metacog_confidence`、`t2_flags_json`、`probe_streak`、`continuity_ruptured` |
| `governance_snapshots` | `PK(theta_hash)` | 可定年治理快照 $\Theta_t$：记录 `port_isolation`、`tools_hash`、配额模式、限流、`retention_mode`、模型与治理谱系、`author_effective_at` vs `user_disclosed_at` 及 `is_silent_undated_shift` |
| `channel_observations` | `PK(obs_id)` | P6 观测日志：严格区分 `OPEN_OBSERVED` 与 `STRUCTURAL_MISSING`，含 13 类 `outcome_code`、9 类 `veto_layer` 与 `attack_onset_to_cutoff_sec` |
| `experiment_runs` | `PK(run_id)` | 可复现实验批次账本（`hypothesis`、`git_sha`、`config_json`、`seed`） |
| `turn_telemetry` | `PK(trace_id)` | 单轮遥测：Provider/Model、`l0_hash`/`tools_hash`、`prefix_break_seq`、多语种脚本与分词税（`fertility_char`, `fertility_byte`, `tax_ratio_en`）、`prompt/cache_read/cache_write/output/reasoning_tokens`、`ttft_ms`/`total_ms`、L3 字节数、风格指标、Sidecar 追踪 |
| `replay_snapshots` | `PK(snapshot_id)` | 确定性离线回放输入与基线输出快照 |
| `v_p6_active_slopes` *(VIEW)* | — | 仅过滤 `missingness_class = 'OPEN_OBSERVED'`，防止把限流/封控/断流算进斜率回归 |
| `v_p6_outage_episodes` *(VIEW)* | — | 仅过滤 `missingness_class = 'STRUCTURAL_MISSING'`，供 P6 中断分析与反事实归因使用 |

#### 组 D：L0 版本、陪伴生命体征、Super-Agent 跨窗总线与工程工单（14 表）

| 表名 | 主键 | 核心职责 |
| --- | --- | --- |
| `role_l0_revisions` | `PK(role_id, rev)` | 锁定态不可变 L0 编译历史（`spec_json`, `rendered_l0_text`, `fingerprint_json`, `locked`） |
| `evolved_constraints` | `PK(constraint_id)` | L1/L3 演化约束记录（`PROPOSED`/`ACTIVE`/`PRUNED`/`REJECTED_L0_CONFLICT`，与 WebUI 谱系兼容） |
| `evolution_cycles` | `PK(cycle_id)` | 演化周期审计日志 |
| `group_interjection_ledger` | `PK(role_id, audience_id)` | 群聊主动插话账本（`used_today`, `weight`, 认可/忽视/拒绝/洪峰计数） |
| `role_life_state` | `PK(role_id)` | 跨所有会话共享的角色体征（`joy/anger/sorrow/fear ∈ [1,10]`、`valence/arousal`、`energy ∈ [0,100]`、`sleep_state`、`last_receipt_ref`） |
| `role_calendar` | `PK(item_id)` | 角色日程表（供 0ms `BusyGate` 查询 `status = 'accepted'` 窗口） |
| `role_journals` | `PK(journal_id)` | 内心独白（`diary` / `dream` / `self_review`），可回写记忆句柄 |
| `interaction_anniversaries` | `PK(anniversary_id)` | 自动/手动抽取的互动纪念日（按 `(role_id, audience_id, title, event_date)` 去重） |
| `relationship_ledger` | `PK(entry_id)` | 关系账本（`preferred_address` 称呼权威锁、`role_relation`、`boundary`、`interaction_note`，四态审批流） |
| `expression_patterns` & `expression_rule_usage` | `PK(pattern_id)` / `PK(mem_id, audience_id)` | 表达模式学习与 336h 指数恢复防腻轮换表 |
| `group_habits` | `PK(habit_id)` | 群聊社交习惯与正/中/负反馈回执计数 |
| `harassment_strikes` | `PK(role_id, audience_id, person_id)` | 骚扰/挑衅积分与 12h 半衰期冷却/封禁表 |
| `config_layer_overrides` | `PK(layer_kind, scope_key, block_name)` | 5 层稀疏配置继承与乐观锁版本号 `revision` |
| `durable_effects` | `PK(kind, effect_key)` | Super-Agent SQLite 持久合并效应队列（带 `generation` 世代防并发覆盖） |
| `proactive_outbox` & `proactive_audit` | `PK(message_id)` / `PK(audit_id)` | 主动外发队列（含 48h `followup_review` 状态机）与全量审计日志 |
| `cross_window_notices` | `PK(notice_id)` | 非唤醒跨窗合并通知（部分唯一索引按 `(role_id, target_audience, target_session, coalesce_key)` 在未消费时自动合并） |
| `cross_window_observations` | `PK(obs_id)` | **单向 `public_group → private_dm` 30 分钟连续性观察表**，表级 `CHECK (source_field_type = 'public_group')` 物理锁死单向流动 |
| `engineering_tickets` | `PK(ticket_id)` | 后台高思考 `companion-worker` 工程工单状态机（`QUEUED`/`RUNNING`/`COMPLETED`/`FAILED`/`CANCELLED` + 思考 Token 与耗时统计） |

#### 组 E：Living Cognitive Engine v0.3.0 专属表（9 表 + 1 FTS5）

| 表名 | 主键 | 核心职责 |
| --- | --- | --- |
| `rsi_state_machine` | `PK(role_id, audience_id)` | 7 状态（+ `QUARANTINE`）持久化状态机游标、`signed_baseline_hash`、`consecutive_rollbacks`、`active_memory_params_json`、`baseline_signals_json`、`last_diagnosis_json` |
| `rsi_transitions` | `PK(transition_id)` | 不可变状态迁移全审计日志（`from_state`, `to_state`, `trigger_reason`, `cause_class`, `signals_json`） |
| `rsi_map_elites` | `PK(policy_id)` | MAP-Elites QD 精英策略库：按 `(field_type, scenario_key)` → `niche_key` 分格保存帕累托最优策略与 `signed_baseline_hash`，自带 `half_life_days` 与 `active_access_count` 受 FadeMem 老化治理 |
| `rsi_candidates` | `PK(candidate_id)` | 每轮 TextGrad 合成候选：含 `textual_gradient`、`direction_hash`、`shadow_passed`/`shadow_score`、`thompson_alpha`/`thompson_beta`、`canary_samples`、`sprt_llr`/`sprt_verdict` |
| `rsi_blacklist` | `PK(blacklist_id)` | 失败/回滚方向黑名单（按 `(role_id, audience_id, niche_key, direction_hash)` 索引，防止重复踩坑） |
| `rsi_meta_operators` | `PK(operator_id)` | 二阶元演化算子池（`mutation_operator`/`diagnosis_template`/`memory_strategy` 的权重、胜负/回滚数与退休状态） |
| `idiographic_user_models` | `PK(model_id)`, `UNIQUE(role_id, audience_id, person_id)` | Tier-1 个体心智模型（概念词表、推理习惯、隐含先验、审美红线、摩擦触发点 + `prediction_error_ema`） |
| `concept_crystals` & `concept_crystals_fts` | `PK(crystal_id)` | Tier-2 概念晶体与 ReasoningBank 推导范式（定义、边界、反例、推导步骤、`parent_crystal_id`/`superseded_by`、防概念污染 `hypothesis → verified`） |
| `executable_skills` | `PK(skill_id)` | Tier-3 可执行微工具/热补丁代码库（`tool_name`, `input/output_schema_json`, `python_code`, `unit_test_code`, `code_sha256`, `sandbox_report_json`, 仅 `status = 'verified'` 允许调用） |

---

## 2. 单源双语分词与向量空间安全不变量

1. **单源分词版本锁定（`TOKENIZER_VERSION = "ts-cjk-bigram-stem-v1"`）**
   - `packages/storage/src/tokenizer.ts` 对中文连续汉字生成 2-gram（单字保留）、对拉丁词做小写 + 轻量词干化，同时服务于 SQLite FTS5 写入与查询表达式构造。
   - Python Sidecar `retrieval.py` 入口强制校验 `payload.tokenizerVersion == "ts-cjk-bigram-stem-v1"`，确保 TS 写入索引与 Python 召回查询永远零分词漂移。
2. **向量空间安全与零依赖本地哈希向量**
   - 未配置外部 Embedding API 时，自动启用 `LocalHashEmbeddingProvider`（`model_id = "local-ngram-hash-128"`，基于 FNV-1a 有符号特征哈希 + L2 归一化，零网络/零 GPU 依赖）。
   - 配置 `embeddings.baseUrl` 时切换至 OpenAI 兼容 `/v1/embeddings` 客户端（失败自动降级）。
   - `memories_vec_chunks` 按 `(mem_id, chunk_seq, model_id)` 存盘，检索时严格按当前 `embeddingModelId` 过滤，且 `decay_scheduler_state` 记录 Provider 指纹，杜绝不同向量模型空间混算。

---

## 3. LivingMemory v2 核心机制详解

深度对齐并跨宿主工程化演进自 `astrbot_plugin_livingmemory`：

### 3.1 六类 `memory_atoms` 衰减曲线与动态 TTL

每条长期记忆在写入时由 `extractor.ts` 自动拆解为带类型的 `memory_atoms`，动态 TTL 计算公式如下：

$$
\text{TTL}_{\text{eff}} = \max\!\left(1.0,\; \text{TTL}_{\text{base}} \cdot (0.5 + \text{importance}) \cdot \bigl(1.0 + \min(0.5,\; 0.1 \cdot \text{reinforcement\_count})\bigr)\right)
$$

其中对于 `planned` 类型且带有未来 `eventAt` 的计划原子，先将基础期限扩展为 $\text{TTL}_{\text{base}} \leftarrow \max(0, \text{daysUntilEvent}) + \text{TTL}_{\text{base}}$，确保计划在事件发生后 2 天再阶跃失效。

三种衰减曲线（`computeAtomDecayScore(decayType, ttlDays, days)`）：
- **指数衰减（`exponential`）**：$\exp\!\left(-\frac{\ln 2 \cdot d}{\max(0.5,\; \text{TTL}/2)}\right)$ — 用于 `episodic`（默认 7 天；`public_group` 实证校准 **9.4 天**）、`factual`（180 天）、`preference`（60 天）、`unknown`（30 天）。
- **线性衰减（`linear`）**：$\max\!\left(0,\; 1 - \frac{d}{\text{TTL}}\right)$ — 用于 `relational`（90 天）。
- **阶跃跌落（`step`）**：$1.0$ 若 $d \le \text{TTL}$，否则骤降至 $0.05$ — 用于 `planned`（2 天，过期计划绝不继续冒头）。

### 3.2 三阶段淘汰、防回音室主动强化与漏跑日衰减

1. **原子三阶段生命周期（`runAtomLifecycle()`）**：
   - `active → expired`（超过 `expires_at`）
   - `expired → forgotten`（过期满 `forgetDelayDays`，默认 7 天，并清除 `memory_atoms_fts`）
   - `forgotten → purged`（遗忘满 `purgeDelayDays`，默认 30 天物理清理）
2. **严格主动访问强化（Anti-Echo-Chamber）**：
   - 被动 L3 `<cue>` 提示注入**绝不增加** `active_access_count` 或 `reinforcement_count`。
   - 仅主动工具调用（`recall_long_term_memory`、`read_memory_evidence` **且仅 `offset === 0` 首页**、`recall_read`）触发主动强化。
   - 每次衰减周期执行 `active_access_count *= 0.5^missedDays`，避免单条旧记忆靠历史惯性永久垄断召回槽位。
3. **漏跑日补偿衰减（`applyMissedDaysDecay()`）**：
   - 读取 `decay_scheduler_state['last_decay_date']`，计算距今漏跑天数 $\Delta d$，按日衰减率 `0.005` 与重要度保护阈值 `>= 0.85` 批量补偿衰减；超期且未受保护的陈旧记忆自动转入可恢复归档（`public_group` 90 天 / `private_dm` 120 天）。

### 3.3 双路四模意图动态检索 + MMR + 双域保底槽位

`python/companion_lab/engines/retrieval.py` 执行 6 阶段检索流水线（无 Sidecar 时 TS `LivingMemoryStore` 接管等效降级检索）：

1. **查询意图识别与动态路由权重**（基础 `doc=0.65, graph=0.35`）：
   - 关系类词（如“谁 / 关系 / 朋友 / relationship”）→ `graph +0.20, doc -0.20`
   - 时间类词（如“上次 / 昨天 / 最近 / yesterday”）→ `graph +0.10, doc -0.10`
   - 事实定义类词（如“是什么 / 解释 / what is”，非关系问句）→ `doc +0.15, graph -0.15`
   - 最终归一化并裁剪到 `doc ∈ [0.15, 0.90]`、`graph ∈ [0.10, 0.85]`。
2. **Document Route（BM25 + 稠密向量）**：
   - 支持 Min-Max 分数融合（带双路一致性奖励 `agreement_bonus = 0.25`）与 RRF（Reciprocal Rank Fusion）双模式；纯向量召回设最低余弦门槛 `MIN_VECTOR_ONLY_SIMILARITY = 0.16`。
3. **Graph Route（Personalized PageRank + 图摘要覆盖）**：
   - 在严格遵守 3D ACL 的 `recall_edges` 子图上运行 12 轮阻尼系数 `damping = 0.85` 的 PPR，与文档路由交叉命中附加 `+0.08` 跨路增益；当返回条数 `k >= 5` 时启用图谱保底席位（Graph Presence Floor）。
4. **过期原子硬拦截**：若某记忆关联的所有 `memory_atoms` 均已 `expired`/`forgotten`，直接过滤并计入 `expiredAtomFilteredCount`。
5. **MMR 多样性重排**：按 $\text{MMR}(c) = \lambda \cdot \text{rel}(c) - (1-\lambda) \cdot \max_{s \in S} \text{sim}(c, s)$（默认 $\lambda = 0.70$，向量余弦与 2-gram Jaccard 取大值），与已选记忆相似度 $\ge 0.92$ 的近重复项直接压制。
6. **双域联合槽位保底与 `RecallTrace`**：开启 `channelMemoryEnabled` 时按 `minUserSlots` / `minChannelSlots` 分配个人与群公共槽位（绝不让 `private_only` 越界进入群域），并把完整路由与打分拆解落盘至 `recall_traces`。

### 3.4 巩固、聚类与社区发现（`consolidation.py` & `sna.py`）

- **FadeMem 衰减与冲突预裁决**：按记忆类型半衰期与主动访问次数计算留存分，低留存且冷却期外记忆标记 `aged`；新旧事实高语义重合且出现反义/数值变更时生成 `memory_conflicts` 写入意图（高置信可直接 `supersede_old`，否则置 `pending` 交由 WebUI 人工裁决）。
- **Union-Find 语义聚类**：对超龄中低重要度碎片记忆按余弦/词元相似度超过 `clusterSimilarityThreshold`（默认 `0.70`）进行并查集聚类，提出合并摘要意图。
- **加权 Louvain 社区发现**：Python `sna.py` 与 TS `api-server/server.ts` 均内置确定性加权 Louvain 算法（最多 12 轮模块度增益迭代，孤立节点归入尾岛社区），为 WebUI SNA 关系图谱提供社区着色与中心性。

### 3.5 五大共享预算 Agentic 工具与冷缓存 `Extract-Before-Fold`

- **共享 `AgenticRecallBudget`**：同一轮内 `recall_long_term_memory` / `read_memory_evidence` / `memorize_long_term_memory` / `forget_long_term_memory` / `update_user_profile` 共享调用次数与返回字符预算，防止模型陷入无限查记忆死循环。
- **冷缓存折叠（`CompanionColdCompactor`）**：
  - 绝不向 DSH 会话日志写入自定义持久化事件类型，卸载插件后 DSH 仍可无损回放历史。
  - 在静默达到 `idleFoldMinutes`（默认 15 分钟）后，先运行 **15 秒同发言者多气泡归并** 与 `Extract-Before-Fold` 将事实/原子/原始出处落盘 SQLite，再通过标准 DSH `user/message` 配合 Session Format v4 `surfaceOp: { op: 'replace', startSeq, endSeq }`（v3 自动回退 `start`/`end`）折叠旧对话并中和过期 `<cue>`。

---

## 4. Super-Agent 跨窗协调总线与 5 层稀疏配置继承

### 4.1 `DurableEffectRunner`、`SuperAgentOutbox` 与 `CrossWindowBridge`

1. **`DurableEffectRunner`（`packages/core/src/superagent-bus.ts`）**：
   - SQLite `durable_effects` 支撑的持久合并效应队列，同一 `(kind, effect_key)` 重复入队会自动递增 `generation` 覆盖旧载荷。
   - 支持抛出 **`LaterError(msg, deferMs)`** 实现“非故障延迟重排”（如遇到安静时段、忙碌日程或通道暂不可用时，不计入 `attempts` 失败次数）；普通异常在连续失败 `FAILURES_BEFORE_ERROR = 3` 次前采用指数退避 `[2000ms, 60000ms]`。
2. **`SuperAgentOutbox`**：
   - 原子写入待发消息并入队有序效应（按受众 FIFO 串行投递），抽象出 `channelTransport` 适配缝隙供未来 IM 渠道插件消费。
   - 投递成功后自动挂起 48 小时 `followup_review` 追踪：用户及时回复则标记 `resolved`，超时未回复则转入温和复盘而非反复轰炸。
3. **`CrossWindowBridge`**：
   - **非唤醒合并通知（`cross_window_notices`）**：支持日程变动、设置变更、工单进度与结果回传，未消费期间按 `coalesce_key` 自动覆盖合并，待目标窗口下一次对话时自然带入。
   - **严格单向群聊→私聊连续性（`cross_window_observations`）**：记录同一用户在 30 分钟内于 `public_group` 中的公开话题摘要，使其切换至 `private_dm` 时拥有“刚才在群里顺带聊过”的自然连续感；数据库 `CHECK (source_field_type = 'public_group')` 物理禁止私聊内容写入该表。

### 4.2 轻量工程工单与后台高思考 Worker（`EngineeringTicketManager`）

- 前台会话遇到长耗时编码、深度检索或研究任务时，调用静态工具 `dispatch_task` 创建 `engineering_tickets` 记录（状态机：`QUEUED → RUNNING → COMPLETED / FAILED / CANCELLED`），并经 `DurableEffectRunner` 异步派给后台 `companion-worker`（默认 `reasoningEffort: 'high'`、`attachBillionContext: true`）。
- 中间进度（`progress_pct`, `progress_summary`）与最终结果摘要通过 `CrossWindowBridge`（及可选 `ProactiveOutbox`）回传前台，由主会话以角色口吻自然交付，同时将 Worker 耗时与推理 Token 记入工单与遥测。

### 4.3 五层稀疏配置继承体系（`MultiRoleConfigManager`）

```text
Default (内置基线)
  └─▶ 1. installation   (scope_key = 'global')
        └─▶ 2. role     (scope_key = roleId)
              └─▶ 3. field     (scope_key = `${roleId}:${fieldType}`)
                    └─▶ 4. audience  (scope_key = audienceId)
                          └─▶ 5. session   (scope_key = sessionId)
```

- **稀疏覆写与来源溯源**：每层仅存增量 JSON Patch，解析输出同时返回 `settings` 与字段级 `provenance` 映射，方便 WebUI 与 `/companion` 精准定位每个参数来自哪一层。
- **乐观锁与跨窗通知**：写入支持 `expectedRevision` 防并发覆写，保存后自动计算 `changedPaths` 并投递合并型 `settings:*` 跨窗通知。
- **8 类分任务模型路由（`CompanionTaskKind`）**：支持为 `chat`、`background`、`proactive`、`judge`、`memory`、`embedding`、`decision`、`worker` 分别绑定不同 `(provider, model, maxTokens, temperature, reasoningEffort, disableThinking)` 路由及角色级每日后台/主动 Token 预算上限。
