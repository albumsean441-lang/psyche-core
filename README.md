# psyche-core (`dsh-companion-lab`)

> **v0.3.4 · 开发者内部测试阶段（Developer Internal Beta）**
> **LivingMemory v2 × Living Cognitive Engine** for **DeepSeek Harness (DSH `0.1.0-rc.5 .. 0.2.x`)** — 面向核心开发者与科研合作者的渠道无关认知陪伴实验运行时，内置七状态递归自改进（RSI）状态机、三阶认知蒸馏管线、Super-Agent 跨窗连续性与 WebUI 观测/治理控制台。

[![Stage: Developer Internal Beta](https://img.shields.io/badge/Stage-Developer%20Internal%20Beta-D97706.svg)](#当前状态开发者内部测试阶段)
[![DSH Compatibility](https://img.shields.io/badge/DeepSeek%20Harness-0.1.0--rc.5%20..%200.2.x-1B4D89.svg)](#环境要求与-dsh-版本兼容)
[![Node.js >=24](https://img.shields.io/badge/Node.js-%3E%3D24.0.0-brightgreen.svg)](#环境要求与-dsh-版本兼容)
[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-red.svg)](./LICENSE)

---

## 当前状态：开发者内部测试阶段

### 0.3.4 群聊冷启动、回访与交付反馈

- SCP 首轮只建立状态。个体预测前有效样本量不足 25 时，尝试用同一角色、同一群最近最多 128 人的历史矩阵拟合共享预测。至少需要两名贡献者和合计 25 个有效样本。条件不足时显示「样本不足」。个人轨迹独立更新，只有成熟个体预测配合明确纠正才参与纠偏提示。
- 群聊会话的普通间隔和用户直接找机器人的间隔分开记录。直接互动以一小时为初始预期，至少积累五次相隔五分钟以上的间隔后，从最近十二次间隔的中位数逐步学习。群中普通发言不会消费个人的续聊预期。以上为保守的工程默认值，尚需真实反馈验证。
- 完整送达且绑定生成记录的主动插话才计入额度。只跟踪最近一次待反馈插话，区分原发言人引用、再次提及、拒绝、连续未接话及到期。旁人的普通发言不计为反馈。控制台分列共享与个人预测误差、回访时间来源及可关联的插话反馈。
- 保持 SQLite v7，按需读取现有轨迹，无需导入历史聊天或重建库。推荐与 IM 0.1.3 搭配使用。

### 0.3.3 交互轨迹与运行证据

- SQLite v7 新增 `interaction_trajectories`。仅按角色、受众、已识别的发言人和场域保存数值状态、有限状态标记与会话及轮次的摘要哈希。保留未知预期和明确结束的区别，不从旧表推断群归属。旧 QQ 身份记录保留，后续官方 QQ 事件统一按 `qq` 解析。
- 回复前用上一轮的时间预期、明确续聊用语、真实投递中断及纠正线索生成短提示。SCP 的连续性、长度和明确反馈是代理指标。没有个体间基线时仍不计算遍历性差异。详见「上下文预算与可定年治理」的「算法运行与提示注入」。
- 演化读取最近 20 轮有输出的记录和对应群的反馈账本。使用本机辅助进程及 `observe` 时，折叠会话可按发言人试算蒸馏，仅记录汇总数量。不会自动发布个人模型、写入或执行技能，也不启动 RSI 自动优化。
- 远程向量缺失时，召回可同时使用本地 128 维索引。每条记忆优先使用配置的主模型，两个模型的向量分开比较。空闲维护仍按已有配置补算远程索引。

### 0.3.2 记忆冲突裁决

- 记忆抽取与摘要只使用对话正文。IM 路由、引用背景、附件标记、系统提醒和模型切换提示不会成为发言人的新事实。
- 普通对话片段仍会参与记忆衰减。冲突检测跳过规则抽取的对话片段，继续检查结构化事实和计划变化。
- 控制台分开显示待裁决与已处理记录。裁决为「无冲突」会关闭对应的冲突关系，并保留因其他原因而归档或撤回的记忆状态。升级不会批量改写已有记忆。

### 0.3.1 运行与维护

- 同一批消息折叠重试会复用摘要。后台维护保留宿主锁和保存方法的绑定，失败时只记录阶段与退避时间。单个算法请求失败时复用 Python 进程，健康检查失败时回收托管进程。
- 群聊中同一角色、同一受众内的不同发言人分别跟踪。匿名发言不继承其他人的历史。跟踪状态保留在内存，重启后重新累积。时间引擎将未知预期标为 `INSUFFICIENT_PRIOR`。回访意向由当前消息中的明确线索估计，仅供下次间隔使用。指标用于实验，不代表真实心理测量。
- 搭配 IM 0.1.1 后，工作台支持限时调整群聊阈值、当日额度和最短间隔。优先级从高到低依次为会话试验、群试验、常规配置。试验不重置当日用量。保持 `observe` 可只看建议。只有在 `auto` 下单独勾选的试验才会根据反馈临时提高阈值，最多提高 0.05。试验期间至少记录五次反馈，且拒绝至少两次或忽略占比达到 80% 才触发。建议来自群级反馈计数。
- 新建治理快照的披露时间默认为空。IM 将回复生成与渠道回执分别记账，试运行和仅本地显示均不扣除 QQ 插话额度。

检查旧摘要可运行 `python scripts/episode-repair.py <数据库路径>`。默认只读。需要合并时暂停写入，追加 `--backup <全新备份路径>`。脚本先备份并检查数据库，再将同权限、同会话及来源区间、相同正文和指纹的重复活动摘要标记为 `merged`。旧句柄和引用保留。需要撤销时追加 `--restore <批次UUID> --backup <另一个全新备份路径>`，仅恢复仍满足条件的该批记录。备份包含私人内容，请保存在受保护目录。

> [!IMPORTANT]
> 本项目目前正处于 **开发者内部测试阶段（Developer Internal Beta）**，主要面向核心开发者、科研合作者与 DSH 插件联调成员开放测试与评审。
> - **当前重点**：验证最新 **DeepSeek Harness `0.2.x`**（`0.2.2-rc.5` / `0.2.3-alpha.3`）宿主兼容性、LivingMemory v2 × 七状态 RSI 长期稳定性、双模护栏实验与零 Python 优雅降级路径。
> - **QQ 联调**可使用 [Psyche DSH IM](https://github.com/albumsean441-lang/psyche-dsh-im)。将两个插件装在同一 DSH 实例中，即可通过 [CompanionBridgeContract v1](./docs/COMPANION_BRIDGE_CONTRACT_V1.md) 连接群聊门控、消息分段、回执和主动消息队列。
> - **内测提示**：建议始终在隔离的临时 `$DSH_HOME` 中安装与联调；配置键、内部 SQLite Schema 及非稳定实验参数在内测期间仍可能按实证反馈迭代调整。

---

## 深度技术文档导航（Technical Documentation）

面向开发者与合作者的完整工程与科研技术文档已整理在 `docs/` 目录（均与源码逐行对齐）：

- **[docs/README.md](./docs/README.md)** — 技术文档总览与按角色快速阅读路径
- **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** — 系统四大硬不变量、Monorepo 拓扑、单轮全链路时序图与 **DeepSeek Harness `0.1.x → 0.2.x`（Session Format v4 / `dsh-llm` / `dsh-tools` / `dsh-system-prompt` / `dsh-app-boot`）完整宿主契约**
- **[docs/DATA_MODEL_AND_MEMORY.md](./docs/DATA_MODEL_AND_MEMORY.md)** — **SQLite Schema v6 全量数据字典**（39 张表 + 3 张 FTS5 + 2 个视图）、单源双语分词与向量安全、**LivingMemory v2** 衰减/双路检索/聚类/冷缓存折叠，以及 **Super-Agent 跨窗协调总线与 5 层配置继承**
- **[docs/COGNITIVE_ENGINE_AND_ALGORITHMS.md](./docs/COGNITIVE_ENGINE_AND_ALGORITHMS.md)** — **Living Cognitive Engine v0.3.0**（7 状态 RSI 状态机、Wald SPRT、Thompson Sampling、18 段实证黄金切片、三阶认知蒸馏与 AST+子进程沙箱）、原创理论引擎（SCP 4D RLS-VAR(1) / Chronos-Aion / 递归观察 K·T1·T2 / $\Theta_t$ 与 P6）、双模护栏与公域实证先验、**TS ↔ Python JSON-RPC 2.0 全部 15 个方法与降级矩阵**
- **[docs/DEVELOPER_AND_BETA_GUIDE.md](./docs/DEVELOPER_AND_BETA_GUIDE.md)** — 本地构建/测试矩阵、**`packages/api-server` 全量 REST API 文档**、WebUI 5 面板说明、**开发者内测 Runbook** 与隐私安全威胁模型

---

## 1. 核心能力概览（v0.3.0）

`psyche-core`（npm 包名 `dsh-companion-lab`）严格遵循 **TypeScript 单写者 SQLite（Node 24 `node:sqlite` Schema v6）+ 可选只读 Python Sidecar（Write-Intent 契约）**：

- **最新版 DeepSeek Harness (`0.2.x`) 原生深度适配**：
  - 完整适配 **`@deepseek-ai/dsh@0.2.2-rc.5`** 与 **`0.2.3-alpha.3`**（`engines.dsh: ">=0.1.0-rc.5 <0.3.0"`），同时兼容 `0.1.0-rc.5`。
  - 支持 **Session Format v4**（`session.eventAt()` / `session.snapshotEvents()`、`surfaceOp: { op: 'replace', startSeq, endSeq }`、`system/message` 分段审计与 `inheritedEventCount`）、`agent/pre-step` 的 `startsRequestSeries` 保留与取消信号处理、`ctx.systemPrompt.section({ interpolate: false })`、`ctx.llm.stream()` 推理档位协商与 `UNSUPPORTED_REASONING_EFFORT` 自动重试、DSH `0.2.x` 工具 JSON Schema 子集校验，以及插件管理器静态多语种元数据（`locale/en.json`、`locale/zh.json`、`icon`）。
- **Living Cognitive Engine（七状态前沿 RSI + 三阶认知蒸馏）**：
  - **七状态持久化 RSI 状态机（+ `QUARANTINE` 熔断）**：`OBSERVE → CAUSAL_DIAGNOSE`（反事实归因，优先隔离 P6 外部扰动，再区分 LivingMemory 参数漂移与 L1/L3 策略失配）→ `SYNTHESIZE`（TextGrad 语义梯度 + MAP-Elites 按场域/场景分格档案库）→ `SHADOW_REPLAY`（离线失败轨迹 + 18 段脱敏实证黄金切片门控）→ `CANARY`（上下文 Thompson Sampling）→ `EVAL_DECIDE`（多目标 Wald SPRT + 帕累托否决 + 原子回滚与方向黑名单）→ `META_EVOLVE`（二阶元演化）。
  - **三阶认知蒸馏**：Tier-1 个体心智模型（`mind/<id>`）→ Tier-2 概念晶体与 ReasoningBank（`crystal/<id>`，带 `refines`/`superseded_by` 图边与 `hypothesis → verified` 防概念污染门控）→ Tier-3 隔离沙箱可执行技能（`skill/<id>`，AST 白名单 + `python -I` 隔离子进程单测通过后经静态工具 `run_distilled_skill` 调度，保持 `tools_hash` 恒定不破坏 KV Cache）。
- **LivingMemory v2 × 实证群聊先验与防噪**：
  - 6 类细粒度 `memory_atoms`（`episodic` / `planned` / `factual` / `relational` / `preference` / `unknown`）动态 TTL 与三阶段淘汰、严格主动访问强化防回音室、漏跑日补偿衰减、可恢复归档与孤立 `memory_sources` 原始出处库。
  - 双路四模意图动态检索（BM25 + 向量 + `recall_edges` PPR）+ MMR 多样性 + 双域槽位保底 + `RecallTrace`，配合 5 大共享预算 Agentic 工具与四分区版本化 `ProfileManager`。
  - 仅在 `public_group` 场域启用脱敏实证先验（`private_dm` 严格保留结构默认值绝不外推）；内置 **15 秒同发言者多气泡归并** 与 **第三方工具 Bot / 结构化卡片显式降权**。
- **Super-Agent 跨窗协作、四后端前置门控与零摩擦降级**：
  - 跨会话共享 `RoleLifeState`（作息/精力/四维非对称情绪）、单向 `public_group → private_dm` 30 分钟连续性、主动消息 Outbox 与 48h `followup_review`、前台 `dispatch_task` → 后台高思考 `companion-worker` 工程工单状态机。
  - 无 Python 环境（`ENOENT`）、Sidecar 超时/断连、未配置外部 Embedding 或缺失 ONNX 权重时，自动静默退回纯 TypeScript 内置引擎，绝不阻塞宿主启动，并在 `/api/companion/health`、`/companion` 与日志中提供中英双语诊断提示。

---

## 2. 开发者内测安装与联调指南（Internal Beta Install）

### 环境要求与 DSH 版本兼容

- **Node.js `>= 24.0.0`**（推荐 `24.9+` / `24.22.3+` 匹配最新版 DSH；内置 `node:sqlite` 与原生 ESM，零 C++ 编译依赖）
- **DeepSeek Harness (`@deepseek-ai/dsh`) `0.1.0-rc.5` .. `0.2.x`**（推荐最新 **`0.2.2-rc.5`** 或 **`0.2.3-alpha.3`**）
- **Python `>= 3.10`**（**完全可选**；安装 `numpy` 启用全部只读 Python Sidecar 算法与 Tier-3 技能沙箱；无 Python 时自动降级至纯 TS 引擎）

### 在隔离 `$DSH_HOME` 中内测安装（推荐）

```bash
# 1. 准备隔离的测试 DSH_HOME（避免影响现有正式配置）
# Linux / macOS:
export DSH_HOME="$(mktemp -d /tmp/dsh-psyche-beta.XXXXXX)"
# Windows PowerShell:
# $env:DSH_HOME = "$env:TEMP\dsh-psyche-beta"

# 2. 源码构建并打包本地内测包（或直接从仓库地址安装）
npm --prefix apps/webui ci
npm run build
npm pack
dsh plugin --profile web add ./dsh-companion-lab-0.3.4.tgz

# 或直接从 GitHub main 分支安装最新内测代码：
# dsh plugin --profile web add github:albumsean441-lang/psyche-core

# 需要 QQ 机器人和会话内 IM 时可额外安装
# dsh plugin --profile web add github:albumsean441-lang/psyche-dsh-im

# 3. 核查合并后的 Cordis 配置树
dsh --profile web --dump-config

# 4. 启动 DSH 宿主（自动挂载插件、可选 Python Sidecar 与 WebUI 控制台）
dsh --profile web
```

默认无需任何额外配置即可直接开始对话（未绑定会话自动按 Tier-3 `session_isolated` 安全隔离运行），内置 WebUI 与治理 API 托管于：

- **WebUI 控制台与 API**：`http://127.0.0.1:3789`
- **健康与降级诊断探针**：`GET http://127.0.0.1:3789/api/companion/health`
- **可选 Bearer Token 鉴权**：启动前设置 `COMPANION_API_TOKEN=<secret>`，所有业务接口自动开启 `Authorization: Bearer <secret>` 校验。

### 独立运行 WebUI / API Server 与干净卸载

```bash
# 独立启动 WebUI + API Server（无需 DSH 宿主，适合前端或接口联调）
npm run start:api -- --db ./companion.sqlite3 --port 3789 --host 127.0.0.1

# 干净卸载插件（宿主退出时自动释放 HTTP 端口、停止 Sidecar 并关闭 SQLite，不影响历史会话回放）
dsh plugin --profile web remove dsh-companion-lab
```

---

## 3. 核心配置、工具与接口速查

标注 `.volatile()` 的实验参数均可在 WebUI 或 `PATCH /api/companion/config` 中**免重启热更新**：

| 配置键 | 默认值 | `.volatile()` | 说明 |
| --- | --- | --- | --- |
| `dbPath` | `$DSH_HOME/companion-lab/companion.sqlite3` | 否 | 单写者 SQLite Schema v6 主库路径 |
| `apiServer.enabled` / `port` | `true` / `3789` | 否 | 随 Cordis 生命周期启停内置 API Server 与 WebUI |
| `sidecar.enabled` / `budgetMs` | `true` / `250` | `budgetMs` | Python 只读 Sidecar 开关与毫秒级超时（失败自动 60s 退避降级至 TS） |
| `experiment.guardrailMode` | `'suspended_research'` | **是** | 科研悬置模式（仅技术穿帮清洗）或 `'compliant_guarded'` 合规护栏 |
| `experiment.strictPrivacyIsolation` | `true` | **是** | 群聊 / 私聊三维隐私物理隔离锁 |
| `experiment.reasoningEffort` / `highThinkingMaxTokensFloor` | `'high'` / `8192` | **是** | 高思考推理档位（自动向 DSH `0.2.x` 协商支持档位）与 `max_tokens` 余量（含代码/分析任务风格豁免） |
| `experiment.decisionBackend` | `'dsh_llm'` | **是** | 前置决策门控后端：`dsh_llm` / `http_classifier` / `local_onnx` / `rule_only` |
| `experiment.decisionGroupThreshold` / `decisionMaxTokens` | `0.6` / `48` | **是** | 群聊实证意愿阈值（含第三方 Bot/卡片降权）与无思考输出上限 |
| `debounce.enabled` | `true`（分场域自适应） | 否 | `public_group` 自动 `2500/6000/11000ms`，`private_dm` 保持 `1500/4000/8000ms` |
| `fastGate.groupHighIntensityThreshold` / `groupInterjectMaxDaily` | `8` / `28` | 否 | 群聊高频收口与每日主动插话实证限额 |
| `experiment.mmrLambda` / `dynamicRouteWeighting` | `0.7` / `true` | **是** | LivingMemory v2 MMR 多样性系数与查询意图动态调权 |

- **9 个静态挂载 DSH 工具（保持 `tools_hash` 恒定保护 KV Cache）**：`recall_read`、`recall_long_term_memory`、`read_memory_evidence`、`memorize_long_term_memory`、`forget_long_term_memory`、`update_user_profile`、`run_distilled_skill`、`group_skip`、`dispatch_task`
- **2 个斜杠命令**：`/context`（12 桶上下文预算、Session v4 `system/message` 漂移与压缩账本透视）、`/companion`（角色体征、RSI/蒸馏统计、后端状态与双语降级提示）
- **主要 v0.3.0 只读观测 API**：`GET /api/companion/health`、`GET /api/companion/overview`、`GET /api/companion/rsi/state`、`GET /api/companion/rsi/map-elites`、`GET /api/companion/cognitive/user-models`、`GET /api/companion/cognitive/crystals`、`GET /api/companion/cognitive/skills`（完整 30+ 端点见 [docs/DEVELOPER_AND_BETA_GUIDE.md](./docs/DEVELOPER_AND_BETA_GUIDE.md)）

---

## 4. 开发构建与全量验证

```bash
# 1. 构建宿主纯 ESM 产物 (lib/) 与 WebUI 静态产物 (apps/webui/dist/)
npm --prefix apps/webui ci
npm run build

# 2. 完整测试需要命令 python 指向已安装 numpy 的 Python 3.10+ 环境
npm run test:ts

# 3. 运行全部 Python Sidecar 单元测试（11 模块 / 43 用例）
npm run test:py
```

内测验证步骤与脱敏问题反馈规范请查阅 [docs/DEVELOPER_AND_BETA_GUIDE.md](./docs/DEVELOPER_AND_BETA_GUIDE.md#4-开发者内部测试手册developer-internal-beta-runbook)。

---

## 5. 开源许可、衍生声明与上游致谢（License & Attributions）

本项目遵循 **[GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)](./LICENSE)** 开源发布。

本仓库属于在深度研究与架构迁移基础上对上游 AGPL-3.0 项目的**衍生创作与跨宿主重构**。根据 AGPL-3.0 第 13 条（Remote Network Interaction），任何修改本软件并通过网络向用户提供交互服务（包括部署 `packages/api-server`、WebUI 控制台或面向 IM/Web 终端的对话服务）的衍生版本，均须在 `AGPL-3.0-only` 许可下向交互用户提供完整对应源代码。

特此向以下核心上游与参考开源项目正式署名致谢：

1. **[`lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory`](https://github.com/lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory)**（上游 **AGPL-3.0** 核心记忆体系灵感来源）— 启发了 6 类类型化 `memory_atoms` 生命周期、严格主动强化防回音室、漏跑日补偿衰减、可恢复归档、`memory_sources` 原始出处库、双路四模意图动态检索 + MMR + `RecallTrace`、5 大 Agentic 工具、`ProfileManager`、Union-Find 聚类巩固与加权 Louvain 社区发现。
2. **[`menglimi/astrbot_plugin_private_companion`](https://github.com/menglimi/astrbot_plugin_private_companion)**（上游 **AGPL-3.0** 核心陪伴领域灵感来源）— 启发了拟人分段与打字节奏、跨会话角色作息/精力/四维非对称情绪、主动搭话与 48h `followup_review`、336h 表达衰减轮换、群聊社交习惯与关系权限锁。
3. **[`dearbld/dsh-living-memory`](https://github.com/dearbld/dsh-living-memory)**（**MIT** 参考来源）— 启发了双时间轴活记忆、FadeMem 半衰期衰减、SQLite FTS5 + 稠密向量混合召回及新旧事实冲突裁决设计。
4. **[`bowenliang123/dsh-context`](https://github.com/bowenliang123/dsh-context)** — 启发了 DSH 会话日志实时分桶透视（`/context`）、防御性 `.volatile()` Schemastery 配置写法与 Cordis Host Bundle 规范。
5. **[`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness)** 与 **`dsh-superagent-prototype`** — 提供了 Cordis 4 插件宿主管线、Session Format v4 `surfaceOp: replace` 折叠语义，以及嵌套 `SAVEPOINT` 事务、`DurableEffectRunner`、`SuperAgentOutbox`、`CrossWindowBridge` 与后台 Worker 派单架构参考。
