# 开发者接入指南、REST API 规范与内部测试手册（Internal Beta Runbook）

> **当前阶段**：**开发者内部测试阶段（Developer Internal Beta）**  
> 本手册面向参与 `psyche-core`（`dsh-companion-lab`）联合开发、科研评测与早期 DSH 宿主联调的合作者。公开社区运营与第三方插件生态上架将在内部测试闭环稳定后推进。

---

## 1. 本地开发环境与构建测试矩阵

### 1.1 运行环境前提

| 依赖 | 最低版本 | 必须 / 可选 | 说明 |
| --- | --- | --- | --- |
| **Node.js** | `>= 24.0.0`（推荐 `24.9+` / `24.22.3+` 匹配 DSH `0.2.2` / `0.2.3`） | **必须** | 提供内置 `node:sqlite`、原生 TypeScript 擦除执行与 `stripTypeScriptTypes` ESM 构建 |
| **DeepSeek Harness (`@deepseek-ai/dsh`)** | `0.1.0-rc.5` .. `0.2.x`（推荐 `0.2.2-rc.5` 或 `0.2.3-alpha.3`） | 宿主联调必须 | 独立单测与独立 `psyche-api` 运行无需安装 DSH |
| **Python + `numpy`** | `>= 3.10` | **完全可选** | 启用 Python Sidecar 全部 15 个 RPC 引擎与 Tier-3 AST+子进程沙箱；缺失时自动零报错降级至纯 TS 引擎 |
| `onnxruntime` | 任意兼容版 | 可选 | 仅当 `decisionBackend = 'local_onnx'` 且提供 `.onnx` 权重文件时需要，否则自动回退标定线性模型 |

### 1.2 标准开发命令

在 `dsh-companion-lab/` 目录下执行：

```bash
# 1. 构建宿主纯 ESM 产物 (lib/) + WebUI 静态包 (apps/webui/dist/)
npm --prefix apps/webui ci
npm run build

# 仅构建宿主纯 ESM（Node 24 stripTypeScriptTypes）
npm run build:host

# 仅构建 WebUI 静态包
npm run build:webui

# 2. 运行 TypeScript 全量测试，跨语言用例需要 python 命令和 numpy
npm run test:ts

# 3. 运行全部 Python Sidecar 单元测试（当前 11 模块 / 43 用例）
npm run test:py

# 4. 独立启动 API Server + WebUI（无需 DSH 宿主，便于前端/接口联调）
npm run start:api -- --db ./dev-companion.sqlite3 --host 127.0.0.1 --port 3789

# 5. 离线多轮仿真与 Shadow Replay CLI
npm run sandbox:sim
npm run sandbox:replay

# 6. 生成标准发布/内测压缩包 (.tgz)
npm pack
```

### 1.3 合作者编码规范（必须遵守）

1. **Node 24 Erasable TypeScript 约束（`erasableSyntaxOnly: true`）**：
   - **禁止使用** `enum`、构造函数参数属性（`constructor(private x: number)`）、`namespace` 等非擦除语法；一律使用联合类型 `type Foo = 'a' | 'b'` 与显式类字段。
   - 相对导入一律带 `.ts` 后缀（`scripts/build-host.mjs` 构建到 `lib/` 时会自动重写为 `.js`）。
2. **单写者数据库纪律**：
   - TS 侧任何涉及多表或读后写的 SQL 操作必须包裹在 `storage.atomic((db) => ...)` 中。
   - 任何新增 Schema 变更须同步递增 `SCHEMA_VERSION` 并在 `packages/storage/src/db.ts` 中编写幂等在线迁移逻辑。
   - Python Sidecar 中**绝不允许**打开可写 SQLite 连接。
3. **DSH `0.2.x` 工具 Schema 合规**：
   - 若新增或修改 `ctx.tools.register` 的 `parameters` / `output.schema`，必须严格遵守 DSH `0.2.x` 支持的 JSON Schema 子集（`type`、`oneOf`、`properties`、`required`、`additionalProperties`、`items`、`enum`、`const` 与文档注释字段），且**所有工具必须在插件挂载时静态注册**，严禁在对话中途动态注册/卸载工具导致 `tools_hash` 漂移。
4. **公私域隔离与盲测红线**：
   - 任何对 `public_group` 的统计先验调优都不得写进 `private_dm` 默认路径。
   - 严禁在任何脚本、测试或提交中读取 `data/local_private/cleaned/test_heldout_20.jsonl`，严禁将 `data/local_private/` 或 `data/plugins/` 下任何文件 `git add` 或打入 `.tgz`。

---

## 2. `packages/api-server` 全量 REST API 参考规范

`CompanionApiServer`（`packages/api-server/src/server.ts`）采用 Node.js 原生 `node:http`，零外部框架依赖，默认监听 `127.0.0.1:3789`，同时托管 `apps/webui/dist` 单页应用静态资源（含严格目录越界防护与 SPA 回退）。

### 2.1 鉴权约定

- 通过 DSH 的 `webServer` 挂载时，`/api/companion` 路由要求 DSH 登录。宿主提供已验证的会话后可直接调用。下方的令牌设置适用于独立 HTTP 服务。
- 启动时若配置了 `apiServer.authToken` 或环境变量 `COMPANION_API_TOKEN`（通过 `authTokenEnv`）：
  - **`GET /api/companion/health` 保持免鉴权**（供健康探针与 WebUI 识别 `authRequired: true` 弹出登录条）。
  - 其余全部 `/api/companion/*` 接口均校验请求头 `Authorization: Bearer <token>` 或 `X-Companion-Token: <token>`，失败返回 `401 { error: 'unauthorized' }`。
- 请求体大小默认上限 `4 MiB`（`maxBodyBytes`），超出返回 `413`。

### 2.2 全量端点清单一览（与 `server.ts` 源码逐一对齐）

#### A. 健康检查、总览、角色与冻结 L0

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/health` | 无 | 返回运行态健康快照：`status`, `version`, `uptimeSec`, `sidecarReady`, `sidecarStatus`, `sidecarLastError`, `embeddingModelId`, `authRequired`, `guardrailMode`, `strictPrivacyIsolation`, `decisionBackend`, `reasoningEffort`, `defaultRoleId`, `dbKind`, `staticReady`, **`degradationHints[]`**（中英双语降级建议） |
| `GET /api/companion/overview` | `?roleId=&audienceId=` | 聚合拉取 WebUI 首屏全部数据集（health、roles、l0、memories、factAtoms、profiles、recallTraces、recallEdges、conflicts、evolution、governance、contextReport、snaGraph、tickets、config、cognitiveSummary） |
| `GET /api/companion/roles` | 无 | 列出所有角色及其共享 `role_life_state`（作息、精力、四维情绪与 VA 投影） |
| `GET /api/companion/session-snapshot` | 必填 `?sessionId=` | 查询会话状态、最近的投递计划与回执。缺少会话 ID 时返回 400。 |
| `GET /api/companion/l0` | `?roleId=` | 查询角色当前生效冻结 L0 文本、哈希、编译指纹与最近 12 个 `role_l0_revisions` 版本 |

#### B. LivingMemory v2（活记忆、事实原子、原始出处、画像、冲突与维护）

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/memories` | `?roleId=&audienceId=&kind=&status=&visibility=&epistemicKind=&q=&limit=200` | 多维筛选检索 `memories`（上限 500） |
| `GET /api/companion/memories/:memId/sources` | — | 查询指定记忆隔离保存的原始对话出处 `memory_sources` |
| `POST /api/companion/memories/:memId/archive` | `{ reason?: string }` | 将记忆移入可恢复归档区 |
| `POST /api/companion/memories/:memId/restore` | `{}` | 从归档区无损恢复记忆并重建检索索引 |
| `GET /api/companion/atoms` | `?roleId=&audienceId=&parentMemId=&status=&atomType=&limit=200` | 列出 6 类类型化 `memory_atoms` 及其衰减/过期时间 |
| `POST /api/companion/atoms/maintain` | `{ nowIso?, forgetDelayDays?, purgeDelayDays? }` | 手动触发一次原子三阶段生命周期清理（`active → expired → forgotten → purged`） |
| `GET /api/companion/profiles` | `?roleId=&audienceId=&limit=50` | 列出四分区版本化 `memory_profiles` 与待审 `pending` 队列 |
| `GET /api/companion/profiles/:profileId/history` | `?limit=30` | 查询用户画像历史快照版本 |
| `POST /api/companion/profiles/:profileId/pending/:index/decide` | `{ decision: 'approve' \| 'reject' }` | 审批或驳回画像待定变更项 |
| `PATCH /api/companion/profiles/:profileId` | `{ profile: ProfileDocument, changeSummary?: string }` | 人工编辑画像并自动生成新版本号历史记录 |
| `GET /api/companion/recall-traces` | `?roleId=&audienceId=&limit=50` | 查询双路检索意图、路由权重与打分拆解轨迹 `recall_traces` |
| `GET /api/companion/recall-edges` | `?roleId=&audienceId=&limit=120` | 查询有效 Chain-of-Recall 图边（`invalid_at IS NULL`） |
| `GET /api/companion/conflicts` | `?roleId=&audienceId=&status=&limit=100` | 列出新旧事实冲突裁决队列 |
| `PATCH` / `POST /api/companion/conflicts/:conflictId`（兼容 `/resolve` 后缀） | `{ decision: 'pending' \| 'approved' \| 'both_valid' \| 'rejected', decidedBy?: string }` | 单写者原子事务裁决记忆冲突，按裁决结果自动更新 `memories.status`、`superseded_by` 与 `recall_edges` |
| `POST /api/companion/maintenance/decay` | `{ nowIso?, forceDays?: number }` | 手动触发漏跑日补偿衰减 + 原子生命周期清理 |

#### C. Living Cognitive Engine v0.3.0（7 状态 RSI 与三阶认知蒸馏只读观测）

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/rsi/state` | `?roleId=&audienceId=&limit=60` | 返回完整 7 状态机态势：`{ stateMachines, transitions, candidates, blacklist, metaOperators }` |
| `GET /api/companion/rsi/map-elites` | `?roleId=&audienceId=&status=&limit=80` | 列出 MAP-Elites 按 `(fieldType, scenarioKey)` 分格保存的帕累托精英策略库 |
| `GET /api/companion/cognitive/user-models` | `?roleId=&audienceId=&limit=50` | 列出 Tier-1 个体心智模型（`idiographic_user_models`） |
| `GET /api/companion/cognitive/crystals` | `?roleId=&audienceId=&status=&kind=&limit=80` | 列出 Tier-2 概念晶体与 ReasoningBank（`concept_crystals`，含 `hypothesis` / `verified` / `superseded`） |
| `GET /api/companion/cognitive/skills` | `?roleId=&audienceId=&status=&skillKind=&limit=80` | 列出 Tier-3 蒸馏可执行技能与 AST/沙箱验证报告（`executable_skills`） |
| `GET /api/companion/evolution` | `?roleId=&audienceId=` | 兼容版演化约束与演化周期列表（驱动 WebUI 演化谱系面板） |
| `POST` / `PATCH /api/companion/evolution/:constraintId/status` | `{ status: 'PROPOSED' \| 'ACTIVE' \| 'PRUNED' \| 'REJECTED_L0_CONFLICT', reason?: string }` | 人工切换单条演化约束的启停/剪枝状态 |

#### D. 上下文预算、可定年治理 $\Theta_t$、SNA、工程工单与热配置

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/context` | 无 | 获取最新活跃 DSH 会话（或最近一次上报）的 `/context` 12 桶预算与 L0 漂移报告 |
| `POST /api/companion/context/inspect` | `{ events?: unknown[], jsonl?: string, sessionId?: string }` | 离线提交任意 DSH Session v3/v4 JSONL 日志或事件数组，实时生成 `ContextBudgetReport` |
| `GET /api/companion/governance/snapshots` | `?roleId=&limit=` | 查询可定年治理快照 $\Theta_t$ 历史与 `isSilentUndatedShift` 标记 |
| `GET /api/companion/governance/observations` | `?roleId=&audienceId=` | 返回 P6 `channel_observations`、P6 汇总指标以及 `turn_telemetry` 汇总 |
| `GET /api/companion/experiments` | 无 | 列出 `experiment_runs` 实验批次 |
| `GET /api/companion/sna` | `?roleId=&audienceId=` | 返回社交关系图谱节点、权重边与加权 Louvain 社区编号（Sidecar 不可用时无缝走 TS 内置 Louvain） |
| `GET /api/companion/tickets` | `?roleId=&audienceId=&status=` | 列出后台 `companion-worker` 工程工单 |
| `POST /api/companion/tickets` | `{ title, brief, roleId?, audienceId?, sessionId?, taskKind?, reasoningEffort?, attachBillionContext?, notifyProactively? }` | 通过控制台直接派发后台工程工单（返回 `201`） |
| `POST /api/companion/tickets/flush` | `{}` | 立即驱动一次到期工单执行并返回最新工单列表 |
| `POST /api/companion/tickets/:ticketId/cancel` | `{ reason?: string }` | 取消排队或运行中的工单 |
| `GET /api/companion/config` | `?roleId=&fieldType=&audienceId=&sessionId=` | 获取当前 `.volatile()` 实验参数、5 层合并有效配置及字段来源 `provenance` |
| `PATCH /api/companion/config`（或 `PUT /api/companion/config/experiment`） | `{ experiment?: {...}, layerPatch?, layerKind?, roleId?, scopeKey? }` | **免重启热更新**全部 `.volatile()` 实验开关（`guardrailMode`, `strictPrivacyIsolation`, `reasoningEffort`, `highThinkingMaxTokensFloor`, `decisionBackend`, `decisionGroupThreshold`, `mmrLambda`, `evolutionMode` 等），可选原子叠加配置层覆写 |
| `PATCH` / `PUT /api/companion/config/layers` | `{ layerKind, scopeKey?, roleId?, blockName?, expectedRevision?, patch }` | 原子写入 5 层稀疏继承配置并广播跨窗 `settings:*` 通知 |

---

## 3. WebUI 控制台架构（`apps/webui/`）

`apps/webui` 基于 React 18 + TypeScript + Vite + Tailwind CSS，支持**两种运行模式**：
1. **实时联机模式（Live HTTP API）**：打开 `http://127.0.0.1:3789` 自动连接 `CompanionApiServer`；若开启 `COMPANION_API_TOKEN`，顶部自动弹出连接栏输入 Bearer Token。
2. **离线拖放分析模式（Offline Drag-and-Drop）**：无后端服务时内置示例数据集，并支持将导出的 DSH Session `.jsonl`、遥测 `.json` 或数据库导出文件直接拖入浏览器窗口做纯本地前端分析。

五个核心视图：
- **`01 · /CONTEXT + Θ_t`（`ContextGovernanceView`）**：12 桶上下文预算柱图、Frozen L0 稳定度与 Session v4 `system/message` 审计、$\Theta_t$ 治理快照流、P6 结构性缺失 vs 有效观测对照。
- **`02 · QUASI-RSI + L0`（`EvolutionL0View`）**：不可变 L0 文本与指纹锁定查看、7 状态 RSI / 约束演化谱系与人工启停操作。
- **`03 · LIVING MEMORY`（`LivingMemoryView`）**：活记忆浏览器、6 类 `memory_atoms` 衰减状态、孤立 `memory_sources` 原文核验、可恢复归档开关、四分区 `ProfileManager` 审批以及冲突裁决工作台。
- **`04 · SNA + CONFIG`（`SnaConfigView`）**：加权 Louvain 社交关系图谱、`.volatile()` 实验参数热切换面板（含 `guardrailMode` / `strictPrivacyIsolation` / `reasoningEffort` / `decisionBackend`）与 5 层配置路由编辑。
- **`05 · TICKETS + GATE`（`TicketsView`）**：后台 `companion-worker` 工程工单派单、刷新、取消与耗时/推理 Token 看板，以及前置决策门控阈值调优。

---

## 4. 开发者内部测试手册（Developer Internal Beta Runbook）

本节供参与内部测试的开发者按步骤完成验证与反馈。

### 4.1 在隔离 `$DSH_HOME` 中安装测试（不影响你的日常 DSH 环境）

```bash
# Linux / macOS
export DSH_HOME="$(mktemp -d /tmp/dsh-psyche-beta.XXXXXX)"

# Windows PowerShell
$env:DSH_HOME = Join-Path $env:TEMP ("dsh-psyche-beta-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Path $env:DSH_HOME | Out-Null

# 1. 确认 DSH 版本（建议 0.2.2-rc.5 或 0.2.3-alpha.3）
dsh --version

# 2. 从本地打好的 tgz 或仓库安装插件
dsh plugin --profile web add ./dsh-companion-lab-0.3.0.tgz
# 或：dsh plugin --profile web add github:albumsean441-lang/psyche-core

# 3. 检查合并后的 Cordis 配置（确认 dsh-companion-lab 已挂载且 compaction-basic 已禁用）
dsh --profile web --dump-config

# 4. 启动 DSH 宿主（如需启用 WebUI Token 鉴权，提前设置 COMPANION_API_TOKEN）
dsh --profile web
```

### 4.2 内测重点验收清单（Internal Beta Checklist）

请合作者在联调中重点验证以下 7 项场景：

1. **DSH `0.2.x` 插件管理器与启动自检**：
   - 检查插件管理器是否正确展示 `locale/zh.json` / `locale/en.json` 中的标题、内测说明与 `assets/icon-180.png` 图标，且无 `incompatible-version` 报错。
   - 访问 `GET http://127.0.0.1:3789/api/companion/health`，确认 `status: "ok"`，检查 `sidecarStatus`、`embeddingModelId` 与 `degradationHints`。
2. **基础对话、Frozen L0 与 `/context` 透视**：
   - 进行 3–5 轮日常对话，执行 `/context` 与 `/companion`：
     - 确认 Frozen L0 未发生漂移（`l0PrefixStable = true`），Session v4 `system/message` 解析正常；
     - 确认 KV Cache 命中率随轮次攀升，且 `tools_hash` 保持恒定。
3. **高思考模型与代码任务豁免**：
   - 用支持 reasoning 的模型开启 `reasoningEffort = 'high'` 发送一段写代码/调试需求，确认未出现 `UNSUPPORTED_REASONING_EFFORT` 或思考占满 `max_tokens` 导致的空回复，并检查 `StyleTelemetry` 正确豁免代码回复（不出现“别写太长”的错误风格纠偏）。
4. **双模护栏热切换（`suspended_research` ↔ `compliant_guarded`）**：
   - 在 WebUI `04 · SNA + CONFIG` 或通过 `PATCH /api/companion/config` 在不停机状态下切换 `guardrailMode`，观察 `sanitizer.ts`、`HarassmentGuard`（情绪注入 vs 0ms 冷却）与 L0 行为切换是否即时生效。
5. **LivingMemory v2 主动工具与防回音室**：
   - 引导模型调用 `memorize_long_term_memory` 写入一条事实和一条明天到期的 `planned` 计划，再调用 `recall_long_term_memory` 与 `read_memory_evidence` 核验出处；通过 `POST /api/companion/maintenance/decay` 验证衰减与归档恢复。
6. **零 Python 优雅降级压测**：
   - 将 `sidecar.enabled` 设为 `false`（或在 `sidecar.pythonBin` 故意填写不存在路径），重启 DSH，确认宿主秒级启动不阻塞、对话/记忆/WebUI/SNA 全部正常工作，且 `/companion` 与 `/api/companion/health` 输出清晰双语提示。
7. **干净卸载与端口释放**：
   - 停止 DSH 并执行 `dsh plugin --profile web remove dsh-companion-lab`，确认 `3789` 端口与 Python 子进程完全退出，历史 DSH 会话仍可正常打开回放。

### 4.3 脱敏问题反馈模板（提交 Issue / 内部讨论时）

> **隐私铁律**：切勿直接粘贴包含个人真实聊天记录或 `data/local_private/` 的原始 SQLite 文件。仅提交以下脱敏诊断信息：

- **环境信息**：操作系统、Node.js 版本（`node -v`）、DSH 版本（`dsh --version`）、Python 版本（或“无 Python”）、主模型 Provider/Model。
- **健康快照**：`GET /api/companion/health` 的 JSON 输出（本身不含对话原文与 Token）。
- **命令快照**：脱敏后的 `/context` 与 `/companion` 文本输出。
- **复现步骤与预期/实际行为**：触发配置（特别是 `guardrailMode`、`decisionBackend`、`reasoningEffort`）与相关错误日志片段。

### 4.4 当前内部测试阶段已知边界（Known Scope）

以下外围能力按架构设计**刻意保留在 `psyche-core` 内核之外**（详见 [TODO.md](../TODO.md)），后续通过独立官方 DSH 插件挂载：
- 具体 IM 平台渠道适配器（Satori / OneBot v11 / 微信 / Telegram）与分段投递/撤回监听消费端；
- 多模态插件（TTS 语音朗读编排、表情包库与 VLM 自动标注、文生图、PDF/Docx/网页抓取）；
- 现实触及与互动娱乐（桌面识屏、Android 手机/健康状态网关、智能家居、小游戏与直播弹幕）。

---

## 5. 安全、隐私与开源合规威胁模型

| 威胁面 | 防护控制点 | 实现位置 |
| --- | --- | --- |
| **群聊与私聊记忆串线泄漏** | 所有记忆、原子、出处、图谱对象、晶体、技能均强制带 `(role_id, audience_id, visibility)`；`cross_window_observations` 表级 `CHECK (source_field_type = 'public_group')`；`strictPrivacyIsolation` 独立开关默认开启 | `schema.ts`, `identity-resolver.ts`, `retrieval.py`, `recall-tool.ts` |
| **Tier-3 自动生成代码逃逸 / RCE** | 双层隔离：静态 AST 仅放行 19 个纯数学/容器标准库、禁全部文件/网络/反射/dunder 属性 + 临时空目录 `python -I` 受限环境 + 硬超时；仅 `verified` 技能可被调用 | `python/companion_lab/engines/skill_sandbox.py` |
| **API Server 未授权访问与路径穿越** | 默认仅绑定 `127.0.0.1`；支持 `COMPANION_API_TOKEN` Bearer 鉴权；静态文件严格 `targetPath.startsWith(rootResolved)` 校验 | `packages/api-server/src/server.ts` |
| **Prompt 注入与 Wire 标签穿帮** | `companion-l0-frozen` 关闭 `interpolate: false` + 花括号转义；出站无论何种 `guardrailMode` 均剥离 `</think>` / `<cue>` / `<state-shift>` / DSML 标签；`SHADOW_REPLAY` 硬拦截含 L0 改写或 Wire 标签的候选补丁 | `plugin.ts`, `sanitizer.ts`, `rsi_engine.py` |
| **离线私密语料误入 Git / 发布包** | `.gitignore` 屏蔽 `data/local_private/`、`data/plugins/`、`*.sqlite*`、`*.tgz`；`package.json` `files` 采用严格白名单；`load_golden_replay_trajectories()` 硬拒绝含 `test_heldout` 的路径 | `.gitignore`, `package.json`, `rsi_engine.py` |
| **AGPL-3.0-only 开源合规** | 本项目及衍生网络交互部署须遵循 GNU AGPL v3.0 第 13 条，向远程交互用户提供完整对应源码，并保留上游 `astrbot_plugin_livingmemory` 与 `astrbot_plugin_private_companion` 等署名声明 | `LICENSE`, `README.md` |
