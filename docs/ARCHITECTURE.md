[PsycheCore](../README.md)　/　[手册](./README.md)　/　系统架构

# 一轮对话怎样经过 PsycheCore

Core 是 DSH 插件，和宿主共用会话及工具系统。一次对话会产生多种记录。`turn_telemetry` 回答“模型做了什么”，`channel_observations` 回答“渠道发生了什么”，`research_candidates` 留下“可以进一步审查什么”。它们没有一一对应的保证。

## 进程与数据流

```mermaid
flowchart TD
    QQ[QQ 或其他渠道] <--> IM[IM 适配器]
    IM <-->|psycheCompanion v1| RT[CompanionLabRuntime]
    IM --> S[DSH 会话]
    S <-->|钩子和工具| RT
    S <--> L[宿主模型]
    RT --> G[身份与群聊门控]
    RT --> M[记忆与上下文]
    RT --> A[观测和空闲维护]
    M --> DB[(SQLite)]
    A --> DB
    G --> DB
    RT <-->|计算请求与结果| PY[可选 Python 进程]
    RT <--> H[DSH 同源设置页]
    RT <--> W[本地 API 与 WebUI]
```

图中的计算、存储和控制台代表职责。TS 存储层管理正常运行中的 SQLite 写入。Python 可以读取受支持的数据库副本或文件库并返回结果，算法意图需经过宿主应用。维护脚本另有备份和停写要求。

| 代码入口 | 关注点 |
| --- | --- |
| [安装补丁](../cordis.patch.yml) · [配置合并](../packages/core/src/config.ts) | 根级折叠器、路径、监听地址、实验参数。裸运行时的初值与 Web 补丁分开核对 |
| [运行时](../packages/core/src/plugin.ts) | `mountCompanionLab` 注册服务、事件和工具。`CompanionLabRuntime` 管理会话、模型和清理函数 |
| [身份](../packages/core/src/identity-resolver.ts) · [轮次](../packages/core/src/turn-accounting.ts) | 将来源、范围和真实轮次对齐，给缺失身份和多人混合留出不归因的分支 |
| [前置规则](../packages/core/src/fast-gate.ts) · [决断](../packages/core/src/decision-gate.ts) | 硬条件与小模型评分。群聊是否进入主模型由两者共同决定 |
| [提示分层](../packages/prompt/src/stratifier.ts) · [折叠](../packages/memory/src/compactor.ts) | 保护稳定前缀、稀疏提示、空闲时提取和替换历史 |
| [存储](../packages/storage/src/db.ts) · [治理](../packages/governance/src/ledger.ts) | 表结构、迁移、范围和观测，记录当前策略快照与缺失原因 |
| [观察](../packages/core/src/research-observer.ts) · [RSI](../packages/core/src/rsi-observer.ts) | 时钟、候选、审计、只读回放与配对验证 |
| [DSH 设置](../packages/dsh-client/src/index.ts) · [独立控制台](../apps/webui/README.md) | 宿主内配置与只在宿主提供的管理路由，独立的业务 API 和前端 |
| [Python 注册表](../python/companion_lab/registry.py) · [协议](../packages/protocol/src/sidecar.ts) | 算法实现选择、能力查询、类型和降级 |

## 运行时顺序

### 1　先限定能使用的身份

DSH 的 `session/created` 和 IM 的 `ensureImScopeBound` 都能使会话获得绑定。`sessionId` 表示一份宿主历史，`roleId` 是角色，`audienceId` 是面向的群或私聊，`personId` 才可能标识实际成员。角色、受众、可见性和个人所有者共同限制记忆读取。

同一群内 A、B 两人可以共享群话题，A 的偏好不因此属于 B。不能从群昵称、模型生成的称呼或纯文本伪造的消息头推导主人权限。明确身份不足时降到群级信息。无可信绑定的会话要检查隔离范围。

### 2　决定是否进入会话

IM 先处理渠道独有的点名限制、合批和引用，再由 `evaluateInboundForIm` 检查群静默、骚扰、强度、额度、插话试验和回答意愿。直接点名和普通插话走不同分支。某些群内观察可在不生成回答时生效，因此“本轮未回答”和“没有任何观测”需要分别检查。

已经通过 IM 的请求不应在宿主里再做同一次普通群聊意愿判断。适配器需提供完整的结构化来源，Core 才能辨认这一分支。没有 IM 的 DSH 会话仍可使用记忆、上下文和工具。

### 3　准备模型输入

`agent/pre-step` 读取当前请求和历史范围，取得宿主选中的模型路由，再调用 `prepareTurnCue`。保留瀑布流上游已有决策，例如 `startsRequestSeries`，避免工具续步时丢失请求系列边界。

- **稳定前缀**　L0 保存角色规范及指纹。编译预览、人工审阅和锁定版本是不同动作。不要把时钟、当轮检索结果、动态工具列表塞进冻结前缀。
- **可变提示**　默认 `l1Transport = user-state-shift`，`cueCleanupMode = cold-boundary`。L3 提示受 `maxCueChars` 等预算限制。有候选不保证实际注入，可从 `l3_emitted`、`l3_skip_reason` 和 `cue_handles_json` 检查。
- **工具与模型**　工具由宿主挂载，调用时复核 IM 场景。辅助决策、嵌入与主模型可能使用不同服务。检查 [DSH 模型桥接](../packages/core/src/dsh-llm-bridge.ts) 时同时看路由来源、思考参数支持和失败回退。

### 4　生成、投递与归因

`agent/turn-stopping` 用本轮事件找回复，`observeTurnParticipants` 会复查发言人，`finalizeDeliveredTurn` 记录生成信息。普通 IM 链路把需要投递确认的效果暂存。若本轮出现多名成员，保留群级观察，阻止把个人效果记给最后一个发言人。

IM 用 `turnNo` 关联生成，用 `planId` 关联回执。完整外部投递才提交匹配的效果。试运行、旧事件、计数不一致和重复回执分别处理。在 DSH 0.2 和 0.3 上，Core 从 `agent/request-error` 的 `failure` 读取故障。DSH 0.4 改用 `agent/request-finish`，仅当 `reason.kind` 为 `error` 才读取 `reason.failure`。Core 等宿主决定是否重试后再记账，跳过重试、取消和正常结束，只保存故障分类与状态码，避免保存上游错误正文。看见模型返回文本不能推断用户看过该回复。详见[逐轮契约](./COMPANION_BRIDGE_CONTRACT_V1.md#结算与幂等)。

## 维护任务何时执行

| 时机 | 入口与工作 | 重要边界 |
| --- | --- | --- |
| 默认每 30 秒 | 定时器处理到期工单、主动队列、进程探活和 `runScheduledIdleMaintenanceTick` | 前一次仍在运行时跳过，不承诺准点。到期队列可能触发真实投送 |
| 维护时钟 | 用语、表达整理，清理超时关联，检查人格预览并运行 `research.clock` | 未确认的生成及关联效果约 10 分钟过期。预览与发送分开 |
| 按角色与受众 | 主动联系预览检查每日上限、相同来源和最小间距 | 已检查的范围有 5 分钟冷却，预览显式以 `observe` 运行，不能按时钟频率推算发送数 |
| 观察到的会话空闲 | 默认 15 分钟。若无更新、仍在重试冷却或会话对象已被替换，则跳过 | 失败记录阶段及错误类别，退避上限 30 分钟。重启后需等待宿主再次提供活跃会话 |
| 实际产生折叠 | 在替换可见历史前抽取证据，符合条件再做按人的蒸馏预览 | 未折叠不产生同一批新样本。详见[记忆写入](./DATA_MODEL_AND_MEMORY.md) |
| 空闲维护后段 | 演化周期、RSI 观察和研究审计 | 审计按范围约一小时限频。模式、进程位置、可用信号和样本量会改变输出 |

**观察模式的边界**　它限制有关候选的应用。普通模型请求、工具调用、已经进入队列的任务、已获准的群内用语提问和表达试用仍有各自的规则。没有真实投递权限要求的离线研究，应使用隔离副本、模拟传输和禁网环境。

## 会话格式与重载

- 历史读取优先兼容 `eventAt(seq)`、`snapshotEvents(fromSeq)` 等宿主接口，测试替身可能提供数组。不要把数组下标当成持久事件序号。核对 Session v4 的 `startSeq`、`endSeq` 和 `surfaceOp: replace`，保留处理前后事件边界。
- 根级补丁覆盖默认折叠器。自定义 Agent Preset 仍可能另设模板、工具和压缩策略。检查实际渲染前缀，避免同轮重复折叠或覆盖角色层。
- 热重载时按实例释放连接探针、主动队列传输、监听、定时器与存储。待处理生成效果在内存中，重启后不能仅凭一条历史正文重建个人反馈。

## 工具和命令

| 工具名 | 所属子系统 | 核心职责与约束 |
| --- | --- | --- |
| `recall_read` | Chain-of-Recall | 按句柄（`mem/`、`ep/`、`mind/`、`crystal/`、`policy/`、`skill/` 等）分页深读详情、出处与邻接边。按角色、受众和可见范围校验 |
| `psyche_calculate` / `psyche_convert` / `psyche_days` | 基础计算 | 双数运算、同维度单位换算、两个公历日期的带符号天数差 |
| `psyche_dice` / `psyche_probability` | 随机与概率 | 1–100 个均匀骰子的点数和，或多次独立试验中至少一次成功的概率 |
| `recall_long_term_memory` | LivingMemory v2 | 主动双路搜索长期记忆（支持 `speaker`、`startTime`、`endTime`、`page`）。命中即触发主动强化。受本轮共享 `AgenticRecallBudget` 约束 |
| `read_memory_evidence` | LivingMemory v2 | 深读记忆下挂载的类型化 `memory_atoms` 与孤立原始对话出处 `memory_sources`。**仅第 0 页（`offset=0`）触发强化** |
| `memorize_long_term_memory` | LivingMemory v2 | 显式写入长期记忆、自动派生类型化 TTL `memory_atoms`、向量化并保存原始出处 |
| `forget_long_term_memory` | LivingMemory v2 | 撤回（`forget`）或可恢复归档（`archive`）过时记忆，同步清理 FTS5 索引与子原子 |
| `update_user_profile` | LivingMemory v2 | 对 `basic` / `preferences` / `status` / `task_preferences` 四分区执行 `set` / `append` / `remove` 版本化更新与证据门控 |
| `run_distilled_skill` | Living Cognitive Engine | 静态分发器仅在隔离 Python 子进程沙箱中执行 `status = 'verified'` 的 Tier-3 蒸馏微工具，避免动态增删工具破坏 KV Cache |
| `group_skip` | 群聊静默 | 请求跳过当前群聊轮次，受直接点名等条件限制 |
| `dispatch_task` | Super-Agent Worker | 将任务交给后台 Worker。调用前核对当前会话权限与数据范围 |

`/context` 用于检查上下文预算和前缀。`/companion` 用于查看角色、会话、运行与降级状态。工具的注册、出现在当前预设中和本次获准执行需要分别确认。[权限与主人私聊](./OPERATIONS.md#给群聊和私聊分配工具)

[下一篇 · 算法与证据 →](./COGNITIVE_ENGINE_AND_ALGORITHMS.md)
