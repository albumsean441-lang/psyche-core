# 系统总体架构与 DeepSeek Harness `0.2.x` 宿主集成规范

> 本文档对应仓库：`psyche-core`（npm 包名 `dsh-companion-lab`，`v0.3.0` 开发者内部测试版）  
> 源码根目录：`dsh-companion-lab/`

---

## 1. 设计哲学与四大架构硬不变量

`psyche-core` 是一个**渠道无关（Channel-Agnostic）**、面向 **DeepSeek Harness（DSH）** 核心管线的认知陪伴与长期记忆实验运行时。它的架构设计围绕四个不可妥协的工程与科研红线展开：

1. **TypeScript 单写者 SQLite + 只读 Python Sidecar（Write-Intent 分离）**
   - TypeScript 控制面（Node.js 24 原生 `node:sqlite`，WAL 模式 + `busy_timeout = 5000` + 嵌套 `SAVEPOINT` 事务）拥有**唯一写权限**。
   - Python 算法 Sidecar（标准库 `ThreadingHTTPServer` + `numpy`，JSON-RPC 2.0）**永远只读**（SQLite URI `mode=ro`），绝不直接写库；所有复杂计算（双路检索打分、记忆巩固与冲突识别、七状态 RSI 推演、三阶认知蒸馏）仅返回确定性 **Write Intents**，由 TS 校验并原子落盘。
   - 任何单次 RPC 超出 `budgetMs`（默认 `250ms`）或子进程缺失/异常时，立即 fail-open 退回内置纯 TypeScript 实现，并进入 60s 退避冷却，**永不阻塞主对话或导致 SQLite 锁竞争**。
2. **冻结 L0 前缀与恒定 `tools_hash`（Prompt KV Cache 物理护栏）**
   - 角色核心身份编译为不可变 **L0 前缀**（`role_l0_revisions`），通过 `ctx.systemPrompt.section({ name: 'companion-l0-frozen', interpolate: false })` 锚定在 System Prompt 头部，并用 `session_bindings.l0_hash` 锁定；绝不将动态时间、实时情绪或本轮回忆拼入 L0。
   - 全部 14 个 DSH 工具（含用于执行 Tier-3 蒸馏技能的 `run_distilled_skill` 静态分发器）在插件挂载时**一次性静态注册**，保证请求体内的 `tools_hash` 在跨轮与技能演化过程中严格不变。
   - 动态信息严格分层：低频状态跃迁走 **L1**（`<state-shift>` 稀疏通知），单轮按需回忆与策略提示走 **L3**（`<cue>` 极简稀疏提示，受 `maxCueChars <= 400` 约束），并在冷缓存边界（`idleFoldMinutes >= 15`）经原生 DSH `surfaceOp: replace` 折叠并归档原始对话，防止历史上下文膨胀击穿缓存。
3. **三维隐私物理隔离与单向连续性（`role_id × audience_id × visibility_policy`）**
   - 所有记忆（`memories`）、事实原子（`memory_atoms`）、出处原文（`memory_sources`）、图谱对象（`recall_objects` / `recall_edges`）、概念晶体（`concept_crystals`）与技能（`executable_skills`）均强制绑定 `(role_id, audience_id, visibility)` 三元组。
   - 未绑定会话按 Tier-3 `session_isolated` 隔离启动，零跨会话污染。
   - 跨窗连续性仅允许**单向** `public_group → private_dm`（30 分钟窗口），由 `cross_window_observations` 表的 SQLite `CHECK (source_field_type = 'public_group')` 约束在物理存储层强制拦截反向泄漏。
4. **双模护栏与真实科研可观测性（`suspended_research` vs `compliant_guarded`）**
   - 通过 `.volatile()` 热参数 `guardrailMode` 一键切换：
     - `suspended_research`（科研/沙盒默认）：悬置面向大众产品的礼貌对齐、反依恋/反内疚挽留说教与机械封禁，**仅保留技术穿帮清洗**（剥离 `</think>`、`<cue>`、`<state-shift>`、DSML  wire 标签），并将挑衅冲突转入 `RoleLifeEngine` 情绪动力学。
     - `compliant_guarded`：启用完整 L0 认识论边界、出站挽留拦截、`PersonaJudge` 审核及 0ms `HarassmentGuard` 阶梯冷却/封禁。
   - 配套完整可定年治理快照（`governance_snapshots` / $\Theta_t$）、P6 结构性缺失视图（区分主动沉默与配额/风控/断流缺失）及 `turn_telemetry`（记录 KV Cache 命中率、多语种分词税、推理 Token 与延迟）。

---

## 2. 总体系统架构图

```mermaid
flowchart TB
  subgraph DSH["DeepSeek Harness Host (0.1.0-rc.5 .. 0.2.x / Cordis 4)"]
    direction LR
    SP["ctx.systemPrompt\nFrozen L0 (interpolate:false)"]
    TL["ctx.tools\n9 Static Tools (const tools_hash)"]
    CMD["ctx.commands\n/context & /companion"]
    EVT["Lifecycle Hooks\nsession/created | agent/pre-step | agent/turn-stopping"]
    LLM["ctx.llm\nDshLlmBridge (effort negotiation & retry)"]
    SESS["DSH Session Format v4\nsnapshotEvents() / eventAt() / surfaceOp:replace"]
  end

  subgraph TS["psyche-core TypeScript Control Plane (Single Writer, Node 24)"]
    RT["CompanionLabRuntime (packages/core)"]
    subgraph Gates["Inbound Funnel & Behavioral Dynamics"]
      DEB["InputDebouncer\n(Field-Scoped Burst Merge)"]
      FG["MinimalFastGate\n(0ms Flood/Budget/Closing)"]
      DG["DecisionGate\n(dsh_llm / http / onnx / rule + Bot/Card Penalty)"]
      HG["HarassmentGuard\n(Compliant Ladder vs Research Affect)"]
      RL["RoleLifeEngine & ProactiveEngine\n(Circadian / 4-Axis Affect / Rest & Busy Gates)"]
    end
    subgraph Core["Memory, Cognitive & Super-Agent Engines"]
      LM["LivingMemory v2\n(Extractor / 6-Type Atoms / ProfileManager / ColdCompactor)"]
      LCE["LivingCognitiveEngine v0.3.0\n(7-State RSI + 3-Tier Distillation Orchestrator)"]
      BUS["Super-Agent Bus\n(DurableEffectRunner / Outbox / CrossWindow / Tickets)"]
      CFG["MultiRoleConfigManager\n(5-Layer Sparse Inheritance + Routing)"]
      GOV["GovernanceLedger & CircuitBreaker\n(Theta_t / P6 / TurnTelemetry)"]
    end
    DB[("SQLite Schema v6\n(WAL + SAVEPOINT)\n39 Tables + 2 Views + 3 FTS5")]
    API["CompanionApiServer\n(packages/api-server)\nHTTP REST + Bearer Auth + SPA Static"]
  end

  subgraph PY["Optional Python Read-Only Sidecar (JSON-RPC 2.0, 250ms budget)"]
    SRV["companion_lab/server.py\n(Auth + Timeout + Plugin Registry)"]
    E_MEM["retrieval.py & consolidation.py\n(Dual-Route PPR+MMR / FadeMem / Union-Find)"]
    E_RSI["rsi_engine.py & distillation_engine.py\n(7-State RSI / SPRT / 18 Golden Slices / Tier 1-3)"]
    E_THEORY["scp_field.py / temporal_affect.py / recursive_obs.py\n(RLS-VAR(1) / Chronos-Aion / K-T1-T2)"]
    E_AUX["steering.py / sna.py / decision_onnx.py / skill_sandbox.py\n(Style PID / Louvain / ONNX / AST+Subprocess Sandbox)"]
  end

  subgraph UI["WebUI Console (apps/webui)"]
    WEB["React + Vite + Tailwind\n5 Operational & Research Panels + Offline JSON Mode"]
  end

  DSH <--> RT
  RT --> Gates
  RT --> Core
  Core --> DB
  API --> RT
  WEB <-->|"/api/companion/*"| API
  RT <-->|"JSON-RPC 2.0 (fail-open -> TS)"| SRV
  SRV --> E_MEM
  SRV --> E_RSI
  SRV --> E_THEORY
  SRV --> E_AUX
  E_MEM -.->|"SQLite mode=ro"| DB
  E_AUX -.->|"SQLite mode=ro"| DB
```

---

## 3. Monorepo 包结构与依赖拓扑

`dsh-companion-lab` 采用极简零运行时依赖设计（TS 侧仅使用 Node 24 内置模块 `node:sqlite`、`node:http`、`node:crypto`、`node:child_process`、`node:fs`、`node:path`、`node:url`），支持原生 `node --test` 运行源码与构建纯 ESM 产物到 `lib/`。

```text
dsh-companion-lab/
├── index.ts                          # 顶层插件导出入口 (name, inject, Config, apply, mountCompanionLab)
├── package.json                      # DSH Host Bundle Manifest (engines.dsh, icon, locale, exports, files)
├── cordis.patch.yml                  # Cordis 4 自动挂载补丁（接管冷折叠并默认启用 WebUI/Sidecar）
├── locale/
│   ├── en.json                       # DSH 0.2.x 插件管理器英文元数据 (meta.title, meta.description)
│   └── zh.json                       # DSH 0.2.x 插件管理器中文元数据
├── assets/
│   └── icon-180.png                  # 插件市场与插件管理器图标 (<= 256 KiB)
├── scripts/
│   └── build-host.mjs                # 基于 Node 24 stripTypeScriptTypes 的纯 ESM 编译器 -> lib/
├── packages/
│   ├── protocol/src/                 # 纯类型契约与实证先验常量（零业务逻辑，无循环依赖）
│   │   ├── identity.ts               #   Role / Person / Audience / VisibilityPolicy / FieldType
│   │   ├── memory.ts                 #   MemoryAtom / MemoryFactAtom / RecallCard / Profile / RecallTrace
│   │   ├── prompt.ts                 #   L0 Spec & Fingerprint / StyleTelemetry / VolatileExperimentConfig
│   │   ├── governance.ts             #   GovernanceSnapshotTheta / ChannelObservation / P6 Outcome Codes
│   │   ├── cognitive.ts              #   7-State RSI / MAP-Elites / SPRT / 3-Tier Distillation / Sandbox
│   │   ├── sidecar.ts                #   全部 15 个 JSON-RPC 2.0 方法请求/响应契约
│   │   ├── empirical-priors.ts       #   public_group 实证先验 vs private_dm 结构默认值（物理隔离）
│   │   └── api.ts                    #   前后端共享的 REST API 响应类型
│   ├── storage/src/                  # 单写者 SQLite Schema v6 存储层
│   │   ├── schema.ts                 #   SCHEMA_VERSION = 7 DDL（全部表、索引、FTS5、P6 视图）
│   │   ├── db.ts                     #   CompanionStorage（WAL、嵌套 SAVEPOINT、v5->v6 在线迁移）
│   │   ├── tokenizer.ts              #   单源中英双语分词器 (ts-cjk-bigram-stem-v1) 与 FTS5 表达式构造
│   │   ├── living-memory-store.ts    #   LivingMemoryStore（6 类 atom TTL、三阶段清理、漏跑日衰减、归档、RecallTrace）
│   │   ├── companion-records.ts      #   CompanionRecordsStore（角色生活、日程、日记、Outbox、跨窗、习惯、工单、配置层）
│   │   └── cognitive-store.ts        #   CognitiveStore（RSI 状态机、迁移日志、MAP-Elites、黑名单、元算子、Tier 1-3 表）
│   ├── governance/src/               # 治理账本与熔断器
│   │   ├── ledger.ts                 #   GovernanceLedger（Theta_t 哈希快照、Silent Shift 标记、P6 记录、TurnTelemetry）
│   │   └── circuit-breaker.ts        #   ProviderCircuitBreaker（上游故障熔断与退避恢复）
│   ├── prompt/src/                   # 提示词分层编译、清洗、节奏编排与风格遥测
│   │   ├── l0-compiler.ts            #   确定性 / LLM 辅助 L0 编译与指纹锁定
│   │   ├── stratifier.ts             #   Frozen L0 / L1 <state-shift> / L3 SparseCueEmitter（零冗余注入）
│   │   ├── sanitizer.ts              #   双模出站清洗器（技术穿帮清洗 + 合规挽留拦截）
│   │   ├── orchestrator.ts           #   拟人多气泡分段、对数打字节奏与中途插话截断
│   │   └── style-telemetry.ts        #   StyleTelemetry 与代码/列表/长科研回复豁免规则
│   ├── memory/src/                   # 记忆提取、嵌入、档案、工具与冷缓存折叠
│   │   ├── embeddings.ts             #   LocalHashEmbeddingProvider (128d) + OpenAiCompatibleEmbeddingProvider
│   │   ├── extractor.ts              #   15s 多气泡归并 + 规则/LLM 双路径事实与原子提取
│   │   ├── profile-manager.ts        #   四分区版本化 ProfileManager + Pending 审核队列 + 历史回滚
│   │   ├── recall-tool.ts            #   `recall_read` 句柄解析与 3D ACL 校验
│   │   ├── agentic-tools.ts          #   5 大 LivingMemory v2 Agentic 工具 + 共享 AgenticRecallBudget
│   │   └── compactor.ts              #   DSH Session v4/v3 事件读取适配 + Extract-Before-Fold + `surfaceOp: replace`
│   ├── sidecar-client/src/           # Python Sidecar 进程管理与 JSON-RPC 客户端
│   │   └── client.ts                 #   SidecarProcessManager（自动探测 Python、60s 退避）+ SidecarClient（硬超时）
│   ├── core/src/                     # 主运行时编排与 DSH 宿主适配层
│   │   ├── plugin.ts                 #   CompanionLabRuntime + mountCompanionLab() + apply()
│   │   ├── config.ts                 #   Schemastery .volatile() 配置 Schema + Standard Schema v1 降级
│   │   ├── dsh-llm-bridge.ts         #   DSH `ctx.llm.stream()` 桥接（思考预算、effort 协商、自动重试）
│   │   ├── context-inspector.ts      #   `/context` 12 桶预算与 Session v4 `system/message` 漂移审计
│   │   ├── identity-resolver.ts      #   3D Scope 解析器与未绑定会话 Tier-3 自动隔离
│   │   ├── multi-role-config.ts      #   5 层稀疏继承（Installation->Role->Field->Audience->Session）与分任务路由
│   │   ├── superagent-bus.ts         #   DurableEffectRunner / SuperAgentOutbox / CrossWindowBridge
│   │   ├── ticket-worker.ts          #   EngineeringTicketManager（QUEUED->RUNNING->COMPLETED/FAILED/CANCELLED）
│   │   ├── living-cognitive-engine.ts#   7-State RSI 与 3-Tier 蒸馏 TS 编排器（含完整纯 TS 降级实现）
│   │   ├── debounce.ts               #   自适应防抖合并器（public_group 2500/6000/11000ms vs private_dm 1500/4000/8000ms）
│   │   ├── fast-gate.ts              #   0ms 快速门控（高频收口、每日限额、私聊收尾窗口）
│   │   ├── decision-gate.ts          #   4 后端前置决策门控 + 第三方 Bot / 结构化卡片降权
│   │   ├── role-life.ts              #   跨会话作息/精力/4D 非对称情绪/0ms Rest&Busy 门控/日记与纪念日
│   │   ├── proactive.ts              #   ContactRhythm + PersonaJudge + 48h followup_review
│   │   └── social-governance.ts      #   HarassmentGuard / 336h 表达轮换 / 称呼锁 / 群社交习惯 / `group_skip`
│   ├── api-server/src/               # 轻量零依赖 HTTP API Server + WebUI 静态托管
│   │   ├── server.ts                 #   CompanionApiServer（全部 `/api/companion/*` 路由 + SPA 回退）
│   │   └── cli.ts                    #   独立运行入口 `psyche-api`
│   └── sandbox/src/                  # 离线多轮仿真、日志脱敏清洗与 Shadow Replay CLI
├── python/companion_lab/             # 可选只读 Python 科研算法 Sidecar
│   ├── server.py                     #   ThreadingHTTPServer JSON-RPC 2.0 服务端
│   ├── registry.py                   #   15 个方法分发 + `COMPANION_EXTERNAL_ALGO_DIR` 插件钩子
│   ├── empirical_priors.py           #   与 TS 同步的公域实证先验表
│   └── engines/                      #   12 个独立算法模块（详见 COGNITIVE_ENGINE_AND_ALGORITHMS.md）
├── apps/webui/                       # React 18 + Vite + Tailwind 可视化管理与观测控制台
└── docs/                             # 本技术文档目录
```

包间依赖严格单向无环：
`protocol` → `storage` → `{ governance, prompt, memory, sidecar-client }` → `core` → `{ api-server, sandbox }` → `index.ts`。

---

## 4. 端到端单轮对话与后台维护生命周期

下面的时序图展示了真实消息穿过 DSH 宿主与 `psyche-core` 时的完整执行路径：

```mermaid
sequenceDiagram
  autonumber
  participant U as User / IM Adapter
  participant DSH as DeepSeek Harness Host
  participant RT as CompanionLabRuntime (TS)
  participant Gate as FastGate / DecisionGate / Harassment
  participant PY as Python Sidecar (Read-Only, 250ms)
  participant DB as SQLite Schema v6 (Single Writer)
  participant LLM as Main LLM (High Thinking)

  U->>DSH: Inbound user message(s)
  DSH->>RT: agent/pre-step (turn, step=1, modelSelection, signal)
  RT->>DB: Resolve 3D Scope (role_id, audience_id, visibility) & Multi-Role Config
  RT->>Gate: Evaluate HarassmentGuard + FastGate + DecisionGate (Group / Bot-Card Penalty)
  alt Blocked / Cooldown (compliant_guarded) OR Group Skip
    Gate-->>RT: reject / VOLUNTARY_SILENCE_GROUP_SKIP
    RT-->>DSH: return { kind: 'reject' }
  else Pass to Main LLM
    RT->>DB: Update RoleLifeEngine (circadian + affect decay/shift) & drain CrossWindow notices
    RT->>PY: Parallel RPC (within 250ms): memory.retrieve + scp.evaluate + temporal.evaluate + recursive_obs.evaluate + prompt.steer
    alt Sidecar ready & within budget
      PY-->>RT: RecallCards + RecallTrace + SCP/Aion/K state + Steering directives
    else Sidecar disabled / timeout / ENOENT
      RT->>RT: Pure-TS fallback (FTS5 + local hash vec + TS rules)
    end
    RT->>DB: Persist SCP/Aion/RecObs/RecallTrace + select MAP-Elites / Canary pointer (LCE)
    RT-->>DSH: return { ...decision, kind: 'enter', messages: [...msgs, L1_shift?, L3_cue?] }
    DSH->>LLM: Stream request with Frozen L0 + 9 Static Tools + Messages
    opt Model invokes tools (recall_long_term_memory / read_memory_evidence / run_distilled_skill / dispatch_task ...)
      LLM->>RT: Tool execute() with shared AgenticRecallBudget & 3D ACL
      RT->>DB: Active-only reinforcement / sandbox exec / ticket enqueue
      RT-->>LLM: Structured JSON output
    end
    LLM-->>DSH: Assistant reply streamed
    DSH->>RT: agent/turn-stopping (agent, turn)
    RT->>RT: readDshSessionEvents() -> finalizeDeliveredTurn() (StyleTelemetry + Sanitizer Audit + RoleLife + Outbox/Followup)
    RT->>DB: Commit turn_telemetry + update Aion horizon + record public_group observation (if public_group)
  end

  Note over RT,DB: Idle Cold-Cache Boundary (>= idleFoldMinutes) or Maintenance Hook
  RT->>RT: Extract-Before-Fold (15s multi-bubble coalesce -> extract memories & 6-type atoms)
  RT->>DB: Persist memories, memory_atoms, memory_sources, vectors, recall_edges
  RT->>DSH: session.append('user/message', ..., { surfaceOp: { op: 'replace', startSeq, endSeq } })
  RT->>PY: memory.consolidate + rsi.step (7-state) + distill.extract (Tier 1-3) + skill.verify
  PY-->>RT: Deterministic Write Intents
  RT->>DB: CompanionStorage.atomic() commit + missed-days decay + atom 3-stage purge
```

---

## 5. DeepSeek Harness `0.1.0-rc.5 → 0.2.x` 宿主集成契约详解

`psyche-core` 已针对最新公开发布的 **`@deepseek-ai/dsh@0.2.2-rc.5`**（`latest` / `next`）与 **`@deepseek-ai/dsh@0.2.3-alpha.3`**（`alpha`）完成全量适配，同时保持对 `0.1.0-rc.5` 的向后兼容。以下是开发与维护 DSH 集成代码时必须遵守的 10 项精确契约：

### 5.1 版本兼容门禁与包元数据（`dsh-app-boot`）

| 契约项 | DSH `0.1.x` 旧约定 | DSH `0.2.x` 新规范 | `psyche-core` 实现位置 |
| --- | --- | --- | --- |
| 运行时版本声明 | 依赖 `peerDependencies.@deepseek-ai/dsh-*` | **`engines.dsh` 优先校验**（`semver.satisfies(runtime, range, { includePrerelease: true })`）；缺失时逐个强校验所有 `@deepseek-ai/dsh*` peer | `package.json`：`engines.dsh: ">=0.1.0-rc.5 <0.3.0"`，可选 peer 放宽至 `>=0.1.0-rc.5 <0.3.0` |
| 插件管理器展示信息 | 无强制多语种文件 | 启动前静态读取 `./locale/en.json` 及同级语种 JSON（`meta.title`、`meta.description`），不执行插件 JS | 新增 `locale/en.json`、`locale/zh.json`，加入 `exports["./locale/*.json"]` 与 `files` |
| 插件图标 | 仅 `assets/` | 支持顶层 `package.json.icon` 或 `exports["./icon"]`（须位于包内且 `<= 256 KiB`） | `package.json`: `"icon": "./assets/icon-180.png"`, `exports["./icon"]` |
| 默认包列表 | `dsh.bundle.patch` | 新增 `dsh.bundle.listedByDefault: true` | `package.json` `dsh.bundle` |

### 5.2 Session Format v4 兼容（`dsh-session`）

DSH `0.2.x` 将会话存储升级至 `SESSION_FORMAT_VERSION = 4`，引入了三处重大破坏性变更：

1. **移除 `session.events` 公共数组属性**：
   - DSH `0.2.x` 的 `Session` 实例仅暴露 `session.seq`、`session.eventAt(seq)` 与 `session.snapshotEvents(fromSeq?, toSeqExclusive?)`。
   - **适配方案**：`packages/memory/src/compactor.ts` 提供统一桥接函数 `readDshSessionEventAt()` 与 `readDshSessionEvents()`，自动优先调用 `eventAt()` / `snapshotEvents()`，并在缺失时回退读取旧版 `session.events[]`。全仓库（`plugin.ts`、`compactor.ts`、`api-server/server.ts`）统一通过该桥接读取会话事件。
2. **`SurfaceOp` 的 `replace` 字段更名**：
   - 旧版：`{ op: 'replace', start: number, end: number }`
   - DSH `0.2.x` Session Format v4：**`{ op: 'replace', startSeq: number, endSeq: number }`**
   - **适配方案**：`adaptDshSessionForCompactor()` 检测 `session.header?.version >= 4` 或存在 `eventAt` / `snapshotEvents` 方法时自动输出 `{ op: 'replace', startSeq, endSeq }`，否则输出旧版 `{ op: 'replace', start, end }`。
3. **移除 `SessionHeader.seedLength` 并退役 `EpochHeader.system`**：
   - Fork 继承事件数现直接位于顶层属性 `session.inheritedEventCount`（`SessionHeader` 校验器会显式拒绝旧字段 `seedLength`）；`onSessionCreated()` 按 `session.inheritedEventCount ?? session.header?.seedLength` 读取。
   - System Prompt 不再写入 `request/header.header.system`，而是作为 `system/message` 表面事件记录，携带 `source: { kind: 'system-prompt', reset?, complete?, sections?: [{ name, state: 'active' | 'retired', order, contentIndex, noticeIndex? }] }`。
   - **适配方案**：`packages/core/src/context-inspector.ts` 的 `inspectSessionEvents()` 完整解析 Session v4 `system/message` 增量 section 列表、退休（`retired`）段、`reset` 标记以及 `companion-l0-frozen` 前缀稳定性与漂移计数，同时继续兼容 v3 的 `request/header.header.system`。

### 5.3 `agent/pre-step` 瀑布流、路由捕获与 `startsRequestSeries` 保活（`dsh-agent`）

- DSH `0.2.x` 在 `agent/pre-step` 中传入 `payload.signal`（取消信号）与 `payload.modelSelection`，并且上游 `decision` 对象包含关键标记字段 **`startsRequestSeries`**。
- **适配方案**（`packages/core/src/plugin.ts`）：
  1. 入口先检查 `if (payload?.signal?.aborted) return next()`，避免已中止请求仍触发副作用或 LLM 决策调用。
  2. 模型路由按优先级回退捕获：`payload.modelSelection` → `agent.model?.current?.()` → `agent.session.requestHeader?.()?.config` → `agent.options`。
  3. 注入 L1 `<state-shift>` / L3 `<cue>` 时，**强制展开 `...decision`**：
     ```ts
     return {
       ...decision,
       kind: 'enter',
       messages: [...(decision.messages ?? []), ...appended],
     };
     ```
     确保 `startsRequestSeries` 及 DSH 后续新增的决策元数据不被覆盖丢失。

### 5.4 `ctx.systemPrompt`、`ctx.commands` 与 `ctx.tools` 严格契约

- **`ctx.systemPrompt.section`**：挂载 L0 时显式传入 `interpolate: false`（DSH `0.2.x` 原生支持禁止模板插值，叠加 `escapeTemplateBraces()` 双保险），并通过 `ctx.systemPrompt.getSectionOrder?.('DEPLOYMENT_PERSONA_PREFIX') + 10` 动态定位在部署人设前缀之后。
- **`ctx.commands.register`**：为 `/context` 与 `/companion` 提供稳定 `definitionId`（`'dsh-companion-lab:context'`、`'dsh-companion-lab:companion'`），便于 DSH `0.2.x` 命令路由与冲突去重。
- **`ctx.tools.register` JSON Schema 严格子集**：DSH `0.2.x` 的 `assertToolDefinition` / `assertSupportedJsonSchema` 会严格校验每个工具的 `parameters` 与 `output.schema`（仅允许 `type`、`oneOf`、`properties`、`required`、`additionalProperties`、`items`、`enum`、`const` 及文档标注字段）。本插件全部 14 个静态工具均已通过 `0.2.2-rc.5` 和 `0.3.0-rc.2` 实装验证。

### 5.5 `ctx.llm.stream()` 的 `reasoningEffort` 协商与防崩溃机制（`dsh-llm`）

- **DSH `0.2.x` 致命陷阱**：`dsh-llm` 的 `resolveCallWithInfo()` 判断 `requested !== undefined` 后去模型支持的 `efforts` 列表中查找匹配项。若插件在关闭思考时误传 `reasoningEffort: null`，因为 `null !== undefined`，会直接抛出 **`UNSUPPORTED_REASONING_EFFORT`** 异常！
- **适配方案**（`packages/core/src/dsh-llm-bridge.ts`）：
  1. 关闭思考或未指定档位时**完全省略 `reasoningEffort` 键**（`undefined`），绝不传 `null`。
  2. 当宿主提供 `ctx.llm.resolveModelInfo(provider, model, signal)` 时，预先协商模型支持的 `efforts` 列表（例如把关闭映射为支持的 `'none'`/`'off'`/`'disabled'`，把不支持的 `'max'` 降级为 `'high'` 或模型默认档位）。
  3. 监听流末尾 `{ type: 'finish', reason: { kind: 'error', failure } }` 块；若仍遇到 `UNSUPPORTED_REASONING_EFFORT`，自动剥离 `reasoningEffort` 后执行一次无报错降级重试；若遇到高思考耗尽输出预算（`max-tokens` 且正文为空），自动倍增至 `retryMaxTokens`（最高 `24576`）重试一次。

### 5.6 DSH `0.2.x` Web Profile 与 Agent Preset 作用域说明

- 在 DSH `0.2.x` 的 `dsh-web-app` 中，宿主预置了多套 Agent Preset（`preset-standard`、`preset-cordis`、`preset-ptc`、`preset-minimal`），各 Preset 内部可挂载隔离的 `compaction` 子组。
- `cordis.patch.yml` 在根节点禁用 `compaction-basic` / `command-compact` 并插入 `dsh-companion-lab` 后，宿主根级注册的 System Prompt、14 个静态工具、命令与事件监听会**自动继承至所有 Preset**。若需要在特定 Web Preset 中进一步关闭其内部自动压缩，只需在 `$DSH_HOME/profiles/web/cordis.patch.yml` 中按需覆写该 Preset 行即可。

---

## 6. 静态挂载的 14 个 DSH 工具与 2 个斜杠命令

Core 在 `mountCompanionLab()` 一次注册下列工具。外部工具只通过 DSH 挂载。设置页从已认证的同源 `GET /api/companion/tool-access` 读取预设目录，写入沿用 DSH 配置表单和修订号。每次执行时通过 `ctx.tools.guard` 检查实际 IM 绑定与 `toolAccess` 规则，旧宿主回退到 `tools/pre-execute`。工具可见性与执行授权分开，禁止调用不会从模型的工具列表里移除定义。

| 工具名 | 所属子系统 | 核心职责与约束 |
| --- | --- | --- |
| `recall_read` | Chain-of-Recall | 按句柄（`mem/`、`ep/`、`mind/`、`crystal/`、`policy/`、`skill/` 等）分页深读详情、出处与邻接边；严格执行 3D Scope ACL |
| `psyche_calculate` / `psyche_convert` / `psyche_days` | 基础计算 | 双数运算、同维度单位换算、两个公历日期的带符号天数差 |
| `psyche_dice` / `psyche_probability` | 随机与概率 | 1–100 个均匀骰子的点数和，或多次独立试验中至少一次成功的概率 |
| `recall_long_term_memory` | LivingMemory v2 | 主动双路搜索长期记忆（支持 `speaker`、`startTime`、`endTime`、`page`）；命中即触发主动强化；受本轮共享 `AgenticRecallBudget` 约束 |
| `read_memory_evidence` | LivingMemory v2 | 深读记忆下挂载的类型化 `memory_atoms` 与孤立原始对话出处 `memory_sources`；**仅第 0 页（`offset=0`）触发强化** |
| `memorize_long_term_memory` | LivingMemory v2 | 显式写入长期记忆、自动派生类型化 TTL `memory_atoms`、向量化并保存原始出处 |
| `forget_long_term_memory` | LivingMemory v2 | 撤回（`forget`）或可恢复归档（`archive`）过时记忆，同步清理 FTS5 索引与子原子 |
| `update_user_profile` | LivingMemory v2 | 对 `basic` / `preferences` / `status` / `task_preferences` 四分区执行 `set` / `append` / `remove` 版本化更新与证据门控 |
| `run_distilled_skill` | Living Cognitive Engine | 静态分发器：在隔离 Python 子进程沙箱中执行 `status = 'verified'` 的 Tier-3 蒸馏微工具，避免动态增删工具破坏 KV Cache |
| `group_skip` | 群聊社交治理 | 群聊中由模型自主选择安静旁听（返回 `VOLUNTARY_SILENCE_GROUP_SKIP`）；若本轮被直接 `@` 则硬拒绝 |
| `dispatch_task` | Super-Agent Worker | 将长耗时编码/检索/深度分析任务派发至后台高思考 `companion-worker`（默认挂 `billion-context`），进度与结果通过 `CrossWindowBridge` 回传前台 |

斜杠命令：
- `/context`（`definitionId: 'dsh-companion-lab:context'`）：实时输出 12 桶上下文 Token/字节预算、Frozen L0 漂移检查与 `surfaceOp: replace` 折叠账本。
- `/companion`（`definitionId: 'dsh-companion-lab:companion'`）：实时输出角色 `RoleLifeState`（作息、精力、四维情绪）、5 层配置继承来源、Outbox 待发队列、关系称呼锁、Living Cognitive Engine 状态、当前后端与中英双语降级提示。
