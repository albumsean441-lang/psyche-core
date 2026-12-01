# psyche-core (`dsh-companion-lab`)

> **v0.2.0** · Channel-agnostic **LivingMemory v2 × Super-Agent** cognitive companion runtime, Quasi-RSI prompt evolution laboratory, and live telemetry/governance WebUI console for **DeepSeek Harness (DSH)**.

[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-red.svg)](./LICENSE)
[![Node.js >=24](https://img.shields.io/badge/Node.js-%3E%3D24.0.0-brightgreen.svg)](#requirements)
[![DSH Plugin](https://img.shields.io/badge/DeepSeek%20Harness-Cordis%204%20Plugin-1B4D89.svg)](#quick-install)

---

## 1. 项目定位（Project Overview）

`psyche-core`（包名 `dsh-companion-lab`）是将拟人长期陪伴架构完整重构至 **DeepSeek Harness（DSH）** 核心管线的渠道无关宿主插件与科研平台：

- **LivingMemory v2 × Chain of Recall 活记忆闭环**：TypeScript 单写者 SQLite（`node:sqlite` Schema v5 + 嵌套 `SAVEPOINT` 事务）与只读 Python 计算 Sidecar 分离，深度融合：
  - **6 类细粒度 `memory_atoms` 生命周期与三阶段淘汰**：支持 `episodic` / `planned`（事件后 `step` 骤降）/ `factual` / `relational`（线性衰减）/ `preference` / `unknown` 六种类型化 TTL 与 `active → expired → forgotten → purged` 自动维护；
  - **严格主动强化防回音室 + 漏跑日补偿衰减 + 可恢复归档**：被动 `<cue>` 自动注入绝不抬高 `active_access_count`，仅显式 Agent 记忆工具调用（且分页仅第 0 页）强化并随衰减周期按 `× 0.5^days` 半衰冷却；支持 `archive` / `restore` 无损重建 FTS5 与孤立 `memory_sources` 原始出处库；
  - **双路四模动态意图检索 + MMR 多样性 + 双域保底槽位 + `RecallTrace`**：融合文档路（BM25 + 向量 Min-Max/RRF 与 `agreement_bonus`）× 图谱路（PPR + 邻居拉取 + `k≥5` 图谱保底），依据 `relationship`/`temporal`/`factual` 查询意图动态调权、自动过滤全过期原子、MMR 去重、可选 `minUserSlots`/`minChannelSlots` 频道公有+个人联合召回（严格隔离 `private_only`）并落盘可解释 `RecallTrace`；
  - **5 大 Agentic 主动记忆工具套件 + 结构化版本化用户画像 (`ProfileManager`)**：共享单轮 `AgenticRecallBudget`（4 次 / 20s / 12KB），支持 `recall_long_term_memory`、`read_memory_evidence`、`memorize_long_term_memory`、`forget_long_term_memory`、`update_user_profile`，四分区画像（`basic`/`preferences`/`status`/`task_preferences`）支持置信度与证据门控、待审核队列与追加历史；
  - **语义聚类巩固（Union-Find）+ 纯 Python/TS 加权 Louvain 社区发现** + 原有双时间轴（`event_at` / `ingested_at`）、FadeMem 与 `memory_conflicts` 冲突裁决队列。
- **KV-Cache 友好的 L0–L3 分层提示词与类 RSI 演化**：刚性冻结 L0 前缀保证前缀缓存命中率；L1 `<state-shift>` 与稀疏 L3 `<cue>` 负责动态场域操控；冷边界自动折叠（替换默认 `compaction-basic`）并驱动 Gen-1 → Gen-2 → Gen-3 帕累托约束演化。
- **Super-Agent 跨窗协作与高思考工程派单**：基于 `DurableEffectRunner` + `SuperAgentOutbox` + `CrossWindowBridge`，支持跨会话共享 `RoleLifeState`（作息/精力/四维非对称情绪）、单向群聊→私聊连续性、主动触发与 48h `followup_review`，以及前台 `dispatch_task` → 后台 `companion-worker` 异步高思考工单状态机。
- **四后端前置决策门控（`DecisionGate`）**：在进入高思考主模型前以极小开销（32–64 token / 无思考）完成群聊三级漏斗分流与语义防抖，支持 `dsh_llm`、`http_classifier`、`local_onnx`、`rule_only` 热切换。
- **双轨科研开关（`guardrailMode`）**：原生提供 `.volatile()` 顶层热切换开关，支持在 `suspended_research`（极致拟人科研悬置：仅保留技术穿帮清洗与默认 3D 隐私隔离，情绪/冲突回流状态动力学）与 `compliant_guarded`（常规合规护栏）之间无重启切换。
- **内置轻量 API Server + 实时 WebUI 控制台**：单写者原则，随 Cordis 插件生命周期启停，支持可选 Bearer Token 鉴权，托管 5 面板瑞士网格风格观测与参数配置控制台。

---

## 2. 一键安装与卸载（Quick Install）

### 环境要求（Requirements）

- **Node.js `>= 24.0.0`**（使用内置 `node:sqlite` 与原生 ESM）
- **DeepSeek Harness (`dsh` `>= 0.1.0-rc.5`)** 与 `pnpm`
- **Python `>= 3.10`**（可选，推荐安装 `numpy` 以启用全部 Python Sidecar 演进与重排算法；缺失时自动降级至 TS 内置路径）

### 标准 DSH 插件安装

```bash
# 方式 A：直接从 GitHub 安装到 web profile
dsh plugin --profile web add github:albumsean441-lang/psyche-core

# 方式 B：从本地目录安装
dsh plugin --profile web add /path/to/psyche-core

# 检查合并后的 Cordis 配置树
dsh --profile web --dump-config

# 启动 DSH 宿主（自动挂载 dsh-companion-lab、Python Sidecar 与内置 WebUI API Server）
dsh --profile web
```

### 干净卸载

```bash
dsh plugin --profile web remove dsh-companion-lab
```

卸载后 `dsh` 会自动将其从 `dsh.profile.bundles` 移除，宿主停止时 `ctx.effect` 清理钩子会自动关闭 HTTP 端口、停止 Python Sidecar 并落盘关闭 SQLite 连接。

---

## 3. 启动 WebUI 控制台与 API Server

### 方式一：随 DSH 宿主自动托管（默认开启）

安装并启动 `dsh --profile web` 后，内置 `packages/api-server` 会按 `cordis.patch.yml` 自动监听：

- 控制台与 API 地址：`http://127.0.0.1:3789`
- 可选 Bearer Token 鉴权：启动前设置环境变量 `COMPANION_API_TOKEN=<your-secret>`，除 `/api/companion/health` 外所有 `/api/companion/*` 路由自动强制校验 `Authorization: Bearer <token>`。

### 方式二：独立启动 API Server + WebUI

```bash
npm run start:api -- --db ./companion.sqlite3 --port 3789 --host 127.0.0.1
# 开启鉴权与 Python Sidecar：
npm run start:api -- --db ./companion.sqlite3 --port 3789 --token your-secret-token --sidecar
```

### WebUI 五大实时面板

| 面板 | 覆盖能力 |
| --- | --- |
| **01 · `/context` + $\Theta_t$** | 12 桶上下文预算拆解、L0 前缀稳定性检查、`surfaceOp.replace` 压缩账本、可定年治理快照 $\Theta_t$ 与 P6 结构性缺失矩阵 |
| **02 · Quasi-RSI + L0** | 刚性 L0 锚点与哈希、五维稳态雷达图与场域张力曲线、Gen-1/2/3 变异谱系与手动 Promote/Prune |
| **03 · LivingMemory v2** | 四子视图：三维作用域过滤 + 归档/恢复 + 原始 `memory_sources` 溯源 + FadeMem 曲线 + 冲突裁决；类型化 `memory_atoms` TTL 与一键淘汰/衰减补偿；四分区 `ProfileManager` 待审核审批；可解释双路 `RecallTrace` 追踪 |
| **04 · SNA + `.volatile()` 配置台** | 人–AI–旁观者社交场域拓扑与 Louvain 社区聚类标识（`C0/C1/...`）、全部 `.volatile()` 科研与 LivingMemory v2 检索热参数实时提交与 5 层多角色模型路由配置 |
| **05 · Tickets + DecisionGate** | 后台 `companion-worker` 工程派单队列（新建/冲刷/取消/思考 Token 与耗时）、以及 `turn_telemetry` 前置决策与 Worker 遥测流水 |

> **离线研究模式**：无需启动后端，直接把本地沙盒产出的 `summary.json`、`metrics.jsonl`、`evolution.jsonl`、`transcript.jsonl` 或 DSH 会话 `.jsonl` 拖入 WebUI 即可浏览器本地解析渲染。

---

## 4. 核心配置与 `.volatile()` 热参数参考

在 `$DSH_HOME/cordis.patch.yml` 或 `$DSH_HOME/profiles/<profile>/cordis.patch.yml` 中均可覆盖插件配置；标注为 `.volatile()` 的参数亦可在 WebUI「04 · 参数路由台」或 `PATCH /api/companion/config` 中**免重启热更新**：

| 配置键 | 类型 / 可选值 | 默认值 | `.volatile()` | 说明 |
| --- | --- | --- | --- | --- |
| `dbPath` | `string` | `$DSH_HOME/companion-lab/companion.sqlite3` | 否 | 单写者 SQLite 主库路径（单测无 `DSH_HOME` 时默认 `:memory:`） |
| `roleId` | `string` | `'companion-default'` | 否 | 默认激活角色 ID（支持 5 层稀疏配置继承） |
| `apiServer.enabled` | `boolean` | `true`（`cordis.patch.yml`） | 否 | 是否随插件生命周期启停内置 API Server 与 WebUI |
| `apiServer.host` / `port` | `string` / `number` | `'127.0.0.1'` / `3789` | 否 | API Server 监听地址与端口（支持 `0` 自动分配） |
| `apiServer.authTokenEnv` | `string` | `'COMPANION_API_TOKEN'` | 否 | 从环境变量读取 Bearer Token；为空时不强制鉴权 |
| `experiment.guardrailMode` | `'suspended_research' \| 'compliant_guarded'` | `'suspended_research'` | **是** | 科研悬置模式（仅做技术穿帮清洗，冲突回流情绪动力学）或常规护栏 |
| `experiment.strictPrivacyIsolation` | `boolean` | `true` | **是** | 群聊/私聊三维隐私物理隔离锁（双模式下均默认开启） |
| `experiment.reasoningEffort` | `'off' \| 'low' \| 'medium' \| 'high' \| 'max'` | `'high'` | **是** | 高思考推理档位，配合 `StyleTelemetry` 代码/长分析任务豁免 |
| `experiment.highThinkingMaxTokensFloor` | `number` (`>= 1024`) | `8192` | **是** | 高思考模式下的 `max_tokens` 下限余量，防止思考挤占正文 |
| `experiment.decisionBackend` | `'dsh_llm' \| 'http_classifier' \| 'local_onnx' \| 'rule_only'` | `'dsh_llm'` | **是** | 前置决策门控后端（默认复用 DSH `ctx.llm` 走 `decision` 路由） |
| `experiment.decisionGroupThreshold` | `number` (`0..1`) | `0.55` | **是** | 群聊三级漏斗第二级回复意愿阈值，低于阈值记录 `VOLUNTARY_SILENCE_GROUP_SKIP` |
| `experiment.decisionDebounceThreshold` | `number` (`0..1`) | `0.65` | **是** | 语义防抖发言完整性阈值 |
| `experiment.decisionMaxTokens` | `number` (`32..64`) | `48` | **是** | 决策后端最大输出 Token 硬上限（且强制关闭思考） |
| `experiment.decisionEndpointUrl` | `string` | `''` | **是** | `http_classifier` 后端独立分类器端点 URL |
| `experiment.scpMode` | `'scp_idiographic' \| 'ergodic_pooled' \| 'dyadic_field_blind'` | `'scp_idiographic'` | **是** | 象征资本与场域感知模式 |
| `experiment.temporalMode` | `'chronos_aion_gated' \| 'chronos_only' \| 'ungated_linear_longing'` | `'chronos_aion_gated'` | **是** | 双重时间性（物理时间 + 事件门控）模式 |
| `experiment.transparencyLevel` | `'opaque' \| 'reactive_honest' \| 'proactive_transparent'` | `'reactive_honest'` | **是** | 规则变动与递归观察透明度等级 |
| `experiment.evolutionMode` | `'off' \| 'observe' \| 'auto'` | `'observe'` | **是** | 类 RSI 提示词约束演化模式 |
| `experiment.channelMemoryEnabled` | `boolean` | `false` | **是** | 开启频道公有记忆 + 个人记忆联合召回（严禁泄露 `private_only`） |
| `experiment.minUserSlots` / `minChannelSlots` | `number` (`0..10`) | `1` / `1` | **是** | 联合召回中个人与频道公有记忆的最小保底槽位 |
| `experiment.mmrLambda` | `number` (`0.1..1.0`) | `0.7` | **是** | MMR 最大边际相关性多样性重排系数（越小越强调多样性） |
| `experiment.dynamicRouteWeighting` | `boolean` | `true` | **是** | 按查询意图（`relationship`/`temporal`/`factual`）动态调整文档路/图谱路权重 |
| `experiment.recallTraceEnabled` | `boolean` | `true` | **是** | 将每次被动与主动召回的可解释路由/打分诊断落盘至 `recall_traces` |
| `sidecar.enabled` / `budgetMs` | `boolean` / `number` | `true` / `250` | `budgetMs` | Python 只读计算 Sidecar 开关与毫秒级硬超时预算 |

### 暴露的 DSH 工具与斜杠命令

- **Tools（静态挂载保持 `tools_hash` 稳定）**：`recall_read`、`recall_long_term_memory`、`read_memory_evidence`、`memorize_long_term_memory`、`forget_long_term_memory`、`update_user_profile`、`group_skip`、`dispatch_task`
- **Slash Commands**：`/context`（实时上下文预算透视）、`/companion`（实时生命体征、5 层配置修订、工单队列、决策门控与 WebUI 地址）

---

## 5. 仓库结构、开发构建与验证

```text
├── index.ts                 # Cordis 4 Host Bundle 入口 (name / inject / Config / apply)
├── cordis.patch.yml         # DSH Profile Patch（禁用默认 compaction-basic 并挂载本插件）
├── lib/                     # Node 24 零依赖构建生成的纯 ESM 产物（供 node_modules 加载）
├── scripts/build-host.mjs   # 基于 Node 24 内置 stripTypeScriptTypes 的宿主构建脚本
├── packages/
│   ├── protocol/            # 共享 TypeScript 契约与 REST 路由表
│   ├── storage/             # 单写者 SQLite Schema v5（含 LivingMemory v2 表群）、FTS5/向量表与领域仓储
│   ├── governance/          # Θ_t 可定年治理账本、P6 结构性缺失分类、熔断器
│   ├── prompt/              # L0 编译器、L0-L3 分层、StyleTelemetry/PID、穿帮清洗与节奏切片
│   ├── memory/              # Extract-Before-Fold、向量嵌入、冷折叠、ProfileManager、5 大 Agentic 工具与 Chain of Recall
│   ├── sidecar-client/      # Python Sidecar 进程管理与带熔断降级的 JSON-RPC 客户端
│   ├── core/                # DSH 插件主控、DecisionGate、Ticket Worker、RoleLife、5 层继承
│   ├── api-server/          # 轻量零依赖 HTTP API Server + WebUI 静态托管
│   └── sandbox/             # 影子回放与多智能体群聊/私聊对照实验 CLI
├── python/companion_lab/    # Python 只读计算 Sidecar（检索重排、合并演化、SNA、ONNX 决策）
├── apps/webui/              # React 19 + Vite 6 瑞士网格风格科研治理控制台
└── TODO.md                  # 后续官方外围适配插件待办（IM 渠道适配器、多模态、现实触及等）
```

### 构建与测试命令

```bash
# 1. 构建宿主纯 ESM 产物 (lib/) 与 WebUI 静态产物 (apps/webui/dist/)
npm run build

# 2. 运行全部 TypeScript 单元测试（Node 24 原生执行）
npm run test:ts

# 3. 运行全部 Python Sidecar 单元测试
npm run test:py
```

---

## 6. 开源合规、AGPL-3.0-only 衍生声明与致谢（License & Attributions）

### 开源许可与衍生声明

本项目遵循 **[GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)](./LICENSE)** 开源发布。

本仓库属于在深度研究与架构迁移基础上对上游 AGPL-3.0 项目的**衍生创作与跨宿主重构**。根据 AGPL-3.0 第 13 条（Remote Network Interaction），任何修改本软件并通过网络向用户提供交互服务（包括但不限于部署 `packages/api-server`、WebUI 控制台或面向 IM/Web 终端的对话服务）的衍生版本，均须在 `AGPL-3.0-only` 许可下向交互用户提供对应的完整源代码。

### 核心上游与参考项目致谢

本项目的设计与实现深受以下开源社区项目启发，特此正式署名致谢：

1. **[`lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory`](https://github.com/lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory)**（上游 **AGPL-3.0** 核心记忆体系灵感来源）
   原版 AstrBot 智能长期记忆插件（LivingMemory v2），深度启发了本项目 `v0.2.0` 的核心动态生命周期与检索机制：6 类类型化 `memory_atoms`（`episodic`/`planned`/`factual`/`relational`/`preference`/`unknown`）及其线性/指数/阶跃衰减与三阶段淘汰、严格主动访问强化（被动注入不强化 + 周期半衰冷却防回音室）、漏跑日补偿衰减、可恢复归档、孤立原始出处表 `memory_sources`、双路四模意图动态调权 + 图谱保底 + MMR 多样性重排 + 双域保底槽位 + `RecallTrace`、共享预算的 5 大 Agentic 主动记忆工具套件、四分区版本化 `ProfileManager`、Union-Find 语义聚类巩固以及加权 Louvain 社区发现。
2. **[`menglimi/astrbot_plugin_private_companion`](https://github.com/menglimi/astrbot_plugin_private_companion)**（上游 **AGPL-3.0** 核心陪伴领域灵感来源）
   原版 AstrBot 拟人陪伴插件，启发了本项目的核心陪伴领域抽象：拟人分段与节奏表达、跨会话角色作息/精力/四维情绪状态、主动搭话与 48h `followup_review`、336h 表达模式衰减轮换、群聊社交习惯与关系权限锁等核心机制。
3. **[`dearbld/dsh-living-memory`](https://github.com/dearbld/dsh-living-memory)**（**MIT** 参考来源）
   启发了本项目的双时间轴活记忆结构、FadeMem 半衰期衰减模型、SQLite FTS5 + 稠密向量混合召回及新旧事实冲突裁决设计。
4. **[`deepseek-ai/deepseek-harness`](https://github.com/deepseek-ai/deepseek-harness)**
   提供 Cordis 4 插件宿主框架、`ctx.systemPrompt` / `ctx.llm` / `ctx.tools` / `ctx.commands` 能力接缝、会话事件流模型与原生 `surfaceOp: replace` 表面改写语义。
5. **`dsh-superagent-prototype`**
   启发了本项目的嵌套 `SAVEPOINT` 原子事务（`Store.atomic`）、持久幂等 `DurableEffectRunner`、`SuperAgentOutbox` 投递状态机、合并式 `CrossWindowBridge` 跨窗通知总线与后台 `companion-worker` 派单模式。
6. **[`bowenliang123/dsh-context`](https://github.com/bowenliang123/dsh-context)**
   启发了本项目的 DSH 会话日志实时单遍折叠透视（`context-inspector` / `/context` 分桶统计）、防御性 `.volatile()` Schemastery 配置写法与标准 Cordis Host Bundle 组织规范。
