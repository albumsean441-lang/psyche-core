[PsycheCore](../README.md)　/　[手册](./README.md)　/　记忆与存储

# 从原始证据到一次召回

**Core 0.11.0 · SQLite Schema v12**　[全部表、字段与索引](./SCHEMA.md) · [建表定义](../packages/storage/src/schema.ts) · [启动迁移](../packages/storage/src/db.ts)

## 存储边界

Web 配置默认使用 `$DSH_HOME/companion-lab/companion.sqlite3`，由 TS 宿主管理写入。文件库采用 WAL，启用外键，`busy_timeout` 为 5,000 ms。独立 API 的 `:memory:` 在进程退出后清空。外部 Python 进程无法通过该路径打开同一份内存库。测试依赖文件路径的检索、巩固或审计时应使用临时文件库。

启动时 `CompanionStorage.open` 先执行 DDL，再检查补列和兼容迁移，最后写元数据。`role_life_state`、`durable_effects`、`turn_telemetry` 会补齐附加列。0.7.0 → 0.8.0 继续使用 v10，同时新增 `research_candidates`、`observation_state`、`task_spend` 以及 `idx_research_scope`。仅比较版本号会漏掉结构差异。

v12 新增 `group_peer_days` 与 `group_peer_links`。仅按北京时间保留最近 30 个自然日的互动摘要。启动和写入时清理过期日期，查询也限制日期范围。从同一角色、群和接入机器人生成群内成员代号，保留用于展示的群名与昵称，仍应按私有数据保护。每个有互动的群每天使用 16 KiB 去重位图，极活跃的群可能少计。两张表均不保存逐条消息、引用正文、原始消息 ID、原始成员 ID，也不进入召回、训练或决策。既有 IM 时间线的保存方式不变。

v11 新增 `group_admission_audit`，将群聊放行和主动联系分开。新表从空表开始，不推断旧消息的投递状态。历史研究模式的占位满分只在读取时隐藏，底层原始记录保持不变。

| 数据 | 放在哪里 | 读取时先确认 |
| --- | --- | --- |
| 角色与绑定 | `roles`、`audiences`、`session_bindings` | 本会话的角色和受众，是否是分支、隔离会话或角色自身 |
| 个人归属 | `persons`、`person_aliases`、`owner_person_id` | 渠道身份、冲突标识、可信的原发言人 |
| 记忆正文 | `memories` | 角色、受众、可见性、所有者、状态与时间 |
| 可追溯证据 | `memory_sources`、`memory_atoms`、`memory_profiles` | 原文可能比摘要更敏感，查证据前复核权限 |
| 检索 | `memories_fts`、`memories_vec_chunks`、`recall_objects`、`recall_edges` | 索引命中只是候选，图遍历也要遵守范围 |
| 候选与观测 | `research_candidates`、`observation_state`、`task_spend` | 前两者按角色和受众查询，用量按角色汇总，不能当成该群独占费用 |
| 真实投递 | `channel_observations`、`group_interjection_ledger` | 对照 `turn_telemetry`、计划、中断和完成段数。生成数与送达数允许不同 |

### 身份例子

群甲的 A 说「我不喝咖啡」，B 说「明天我们带两杯」。两人共享群对话，但第一条偏好只属于有证据的 A。A 在群乙出现，即使存在统一人物映射，也要重新判定当前受众和可见范围。查找 A 的偏好时，不能因为 B 最后说话就把第一条改归 B。个人证据来源含糊时宁可不写个人结论。

## 写入与折叠

```mermaid
flowchart LR
    A[带来源的会话事件] --> B[定位新增折叠区间]
    B --> C[剔除系统噪声并核对作者]
    C --> D[正文与来源]
    D --> E[原子和检索索引]
    D --> F[候选冲突]
    B --> G[可见历史替换]
    E --> H[检索与权限过滤]
    H --> J[召回轨迹和提示]
```

1. [折叠器](../packages/memory/src/compactor.ts) 依据会话事件序号、已折叠游标与保留区间选择切片。在替换表面历史前交给抽取回调，避免先丢掉证据。排查重复摘要时先核对 `source_session_id` 与来源区间。
2. [抽取器](../packages/memory/src/extractor.ts) 区分用户话语、引用、工具结果、消息头和系统提醒。带相同模板的不同事件不构成用户立场互相矛盾的证据。来源无法落到具体人时不应把整群内容写进某个人的模型。
3. 保存正文和证据，按内容生成原子、检索句柄、全文词元与适用的向量分块。来源详情与生成提示的用途不同。某条记录有摘要不代表必然有完整来源或可用向量。
4. 单独检查 `memory_conflicts` 的候选。旧事实确有替代关系时需要审查新旧有效期。资料存在分歧但证据不足时保留待决。
5. 成功折叠后，新证据还可能被用于[按成员蒸馏](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#从折叠到蒸馏候选)。正式记忆、研究候选、角色层配置分开持久化。

### 时间与裁决

`event_at` 是内容指向的事件时间，`ingested_at` 是入库时间。`valid_to`、`closed_at`、`superseded_by` 和归档状态分别回答有效期、关闭、替代和是否参与日常召回。补录历史内容时不能按写入先后简单判定新旧事实。

| 裁决 | [API 事务](../packages/api-server/src/server.ts) 中的效果 |
| --- | --- |
| `pending` | 恢复待判标记。不会自动逆转过往已写入的所有记忆和关系 |
| `approved` | 旧记录变为 `aged` 并指向新记录，新记录设为 `active`。两端句柄均存在时建立或恢复 `supersedes` 边 |
| `rejected` | 新记录变为 `retracted`，旧记录恢复 `active` 并清除替代指针 |
| `both_valid` | 允许符合条件、仍是 `proposed` 的记录激活。不能借此复活另行撤回、归档或已被取代的记录 |

例子是「上周住在甲地」和「今天搬到乙地」。两条历史陈述可以分别成立。先检查时间和来源，再决定是否需要替代关系。反复切换裁决不等于还原数据库。生产处理前保留可恢复副本。

## 原子、衰减与强化

[原子实现](../packages/storage/src/living-memory-store.ts) · [初始参数](../packages/protocol/src/empirical-priors.ts) · [校准测试](../packages/core/test/empirical-calibration.test.ts)

| 类型 | 结构默认天数 | 公域群聊先验天数 | 衰减 |
| --- | ---: | ---: | --- |
| `episodic` | 7 | 9.4 | 指数 |
| `planned` | 2 | 2 | 阶跃，未来计划先加入距事件的天数 |
| `factual` | 180 | 180 | 指数 |
| `relational` | 90 | 90 | 线性 |
| `preference` | 60 | 60 | 指数 |
| `unknown` | 30 | 30 | 指数 |

设调整后的基础天数为 `b`，重要性 `i` 限定在 [0,1]，强化次数 `r` 为非负整数。默认计算将 `b × (0.5 + i) × (1 + min(0.5, 0.1r))` 保留两位小数，最短 1 天。显式指定 TTL 时应看实际存储值。例如基础 60 天、重要性 0.5、强化 2 次，得到 72 天。

**衰减分数和可见状态分开看。** 超过 `expires_at` 的活动原子在生命周期维护时转为 `expired`，默认再经过 7 天转为 `forgotten` 并清理相应的全文词元。已遗忘记录默认再经过 30 天才有资格物理清除。后两阶段看 `updated_at`，清理等待至少为遗忘等待的 4 倍。漏跑和后续修改会影响实际时间。

被动提示曝光与主动查证要分开统计。不能把同一条提示反复塞入上下文当作用户肯定，也不能把相同证据的每一页当成一次新确认。参阅[主动记忆工具](../packages/memory/src/agentic-tools.ts)、[句柄查询](../packages/memory/src/recall-tool.ts)和[画像管理](../packages/memory/src/profile-manager.ts)。

## 召回路径

1. **限定范围**　先按角色、受众、可见性和所有者筛选。检查记录当前是否仍有效。`channelMemoryEnabled` 的 Web 初值为 `false`，域保底不能绕过访问规则。
2. **查询准备**　[TS 分词](../packages/storage/src/tokenizer.ts)保证中文与西文走同一份分词约定。请求 Python 时确认 `tokenizerVersion`。检查[嵌入配置](../packages/memory/src/embeddings.ts)的模型标识、维数和分块，不能直接比较不同向量空间。
3. **生成候选**　文档路径使用全文与向量线索，图路径从可见对象和关系补充关联。关系、时间与定义问题可改变路径权重。不要用单一相似分数解释所有结果。
4. **减少重复**　[Python 检索](../python/companion_lab/engines/retrieval.py) 以相关度和已选条目的相似度做最大边际相关性重排。对候选 `c`，比较 `λ × rel(c) − (1 − λ) × max sim(c, 已选项)`。Web 默认 `λ = 0.7`。增大它更偏向相关性，重复内容也可能增多。
5. **注入与追踪**　按预算选择最终提示。`recall_traces` 的 `routes_json`、`candidates_json` 与 `injected_ids_json` 分别表示路由、候选与注入结果。再查 `turn_telemetry` 的提示使用情况。候选命中、提示注入、模型采纳、外部送达要逐项验证。

巩固另走 [consolidation.py](../python/companion_lab/engines/consolidation.py)。将衰减、相似聚类和冲突建议与实际数据库结果对照。缺少 Python 时要看回退提示，不能把降级路径当作相同的检索实验条件。

## 只读核对

先从一致性备份打开只读副本，例如 `sqlite3 -readonly companion-copy.sqlite3`。以下示例只返回结构和聚合计数，无消息原文。SQLite 客户端需支持 FTS5。只在已获授权的副本上查询。

```sql
PRAGMA quick_check;
PRAGMA foreign_key_check;
SELECT value FROM schema_meta WHERE key = 'schema_version';
SELECT type, name FROM sqlite_schema
WHERE name IN ('research_candidates','observation_state','task_spend','idx_research_scope')
ORDER BY type, name;
SELECT status, COUNT(*) AS entries FROM memory_conflicts GROUP BY status;
SELECT kind, COUNT(*) AS entries, COUNT(reviewed_at) AS reviewed
FROM research_candidates GROUP BY kind;
SELECT missingness_class, outcome_code, COUNT(*) AS events
FROM channel_observations
WHERE julianday(occurred_at) >= julianday('now') - 1
GROUP BY missingness_class, outcome_code;
```

完整性检查应返回 `ok`，外键检查应没有行。本版新增的结构查询期望 4 行。其余查询可能为空，例如尚未进入维护、没有冲突或只做过试运行。若缺结构，先确认数据库路径、插件实际版本和启动是否完成，避免在生产库手工改版本号。

[备份与摘要修复](./OPERATIONS.md#历史摘要维护) · [全部字段与索引 →](./SCHEMA.md)
