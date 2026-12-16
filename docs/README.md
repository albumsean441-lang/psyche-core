# `psyche-core` (`dsh-companion-lab`) 技术文档索引

> **当前版本**：`v0.3.0`（**开发者内部测试阶段 / Developer Internal Beta**）  
> **宿主兼容**：DeepSeek Harness (`@deepseek-ai/dsh`) `0.1.0-rc.5` .. `0.2.x`（已完整适配 **`0.2.2-rc.5`** 与 **`0.2.3-alpha.3`**）  
> **运行底座**：Node.js `>= 24.0.0`（原生 `node:sqlite` + Erasable TypeScript / 纯 ESM）+ 可选 Python `>= 3.10` 只读算法 Sidecar  
> **开源协议**：`AGPL-3.0-only`

本目录面向核心开发者、科研合作者与内测集成工程师，提供与源码逐行对齐的系统架构、数据字典、数学算法、DSH 宿主契约、REST/RPC 协议以及开发者内测操作手册。

---

## 文档导航（Documentation Map）

| 文档 | 核心内容 | 推荐读者 |
| --- | --- | --- |
| [COMPANION_BRIDGE_CONTRACT_V1.md](./COMPANION_BRIDGE_CONTRACT_V1.md) | 与 [Psyche DSH IM](https://github.com/albumsean441-lang/psyche-dsh-im) 共享的入站门控、投递计划、消息回执和 Outbox 接口 | IM 插件开发者、联调人员 |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | 系统设计哲学与四大硬不变量、Monorepo 分层拓扑、单轮端到端生命周期（含 Mermaid 架构图与时序图）、**DeepSeek Harness `0.1.x → 0.2.x`（Session Format v4 / `dsh-llm` / `dsh-tools` / `dsh-system-prompt` / `dsh-app-boot`）完整宿主适配契约**、L0 冻结与 KV Cache 保护机制 | 全体开发者、DSH 插件集成工程师 |
| **[DATA_MODEL_AND_MEMORY.md](./DATA_MODEL_AND_MEMORY.md)** | **SQLite Schema v6 全量数据字典**（全部数据表、视图、FTS5 虚拟表、索引与 v5→v6 迁移）、单源中英双语分词与向量空间安全不变量、**LivingMemory v2**（6 类 `memory_atoms` 衰减曲线、三阶段淘汰、主动强化防回音室、漏跑日衰减、双路四模意图动态检索 + PPR + MMR + 双域槽位、5 大 Agentic 工具、`ProfileManager`、冷缓存 `Extract-Before-Fold`）、**Super-Agent 跨窗协调总线**（`DurableEffectRunner`、`SuperAgentOutbox`、`CrossWindowBridge`、后台高思考工单 `EngineeringTicketManager`、5 层稀疏配置继承） | 存储/后端工程师、记忆系统研究者 |
| **[COGNITIVE_ENGINE_AND_ALGORITHMS.md](./COGNITIVE_ENGINE_AND_ALGORITHMS.md)** | **Living Cognitive Engine v0.3.0**（7 状态前沿 RSI 状态机 + `QUARANTINE` 熔断、TextGrad + MAP-Elites、18 段实证黄金切片 `SHADOW_REPLAY`、上下文 Thompson Sampling、多目标 Wald SPRT 与原子回滚/黑名单、二阶元演化；三阶认知蒸馏 Tier-1/2/3 与 AST+子进程沙箱）、**原创理论引擎**（SCP 4D RLS-VAR(1) 非遍历性、Chronos/Aion 双重时间性与 RwD/RQA、递归观察 K/T1/T2、可定年治理快照 $\Theta_t$ 与 P6 结构性缺失）、**陪伴动力学与双模护栏**（`suspended_research` vs `compliant_guarded`、`RoleLifeEngine`、`ProactiveEngine`、`HarassmentGuard`、`StyleTelemetry` 重任务豁免、四后端 `DecisionGate`）、**公域群聊实证先验与防噪**、**TS ↔ Python JSON-RPC 2.0 全部 15 个方法与优雅降级矩阵** | 科研合作者、算法工程师、评测/实验设计者 |
| **[DEVELOPER_AND_BETA_GUIDE.md](./DEVELOPER_AND_BETA_GUIDE.md)** | 本地开发环境搭建、构建与全量测试矩阵（TypeScript + Python + DSH 0.2.x 契约校验 + 离线沙箱仿真 CLI）、**`packages/api-server` 全量 REST API 规范**（全部 `GET`/`POST`/`PATCH`/`PUT` 端点、鉴权与双语 `degradationHints`）、WebUI 5 面板说明、**开发者内部测试 Runbook**（隔离 `$DSH_HOME` 安装验证、无 Python 降级验证、`/context` 与 `/companion` 排障、脱敏反馈规范、已知内测边界）以及安全/隐私与 AGPL-3.0 威胁模型 | 内测参与者、前端/全栈工程师、QA |

---

## 按角色快速切入（Quick Reading Paths）

1. **如果你是第一次接手或评审整个系统**：
   - 先读 [ARCHITECTURE.md](./ARCHITECTURE.md) 第 1–4 节（核心不变量、模块依赖图与单轮全链路），再看 [DEVELOPER_AND_BETA_GUIDE.md](./DEVELOPER_AND_BETA_GUIDE.md) 第 1–2 节把测试和独立 WebUI 跑起来。
2. **如果你负责 DeepSeek Harness `0.2.x` 集成、IM 适配器或插件部署**：
   - 精读 [ARCHITECTURE.md](./ARCHITECTURE.md) 第 5 节（DSH `0.2.2-rc.5` / `0.2.3-alpha.3` 适配清单）与 [DATA_MODEL_AND_MEMORY.md](./DATA_MODEL_AND_MEMORY.md) 第 4 节（Super-Agent 跨窗总线与 5 层配置继承）。
3. **如果你是科研合作者（关注认知蒸馏、RSI、SCP/Aion/递归观察、实证校准与护栏悬置实验）**：
   - 精读 [COGNITIVE_ENGINE_AND_ALGORITHMS.md](./COGNITIVE_ENGINE_AND_ALGORITHMS.md) 全文与 [DATA_MODEL_AND_MEMORY.md](./DATA_MODEL_AND_MEMORY.md) 第 2–3 节。
4. **如果你要参与内部测试并提交缺陷/调优反馈**：
   - 直接阅读 [DEVELOPER_AND_BETA_GUIDE.md](./DEVELOPER_AND_BETA_GUIDE.md) 第 4–5 节（开发者内测 Runbook 与隐私合规红线）。

---

## 工程与科研硬红线速览（Hard Invariants at a Glance）

- **单写者 SQLite 契约**：TypeScript（Node 24 `node:sqlite` + 嵌套 `SAVEPOINT`）是唯一写者；Python Sidecar 永远以 `mode=ro&immutable=0` 只读方式打开数据库，返回确定性 **Write Intents** 由 TS 原子落盘。
- **冻结前缀与 KV Cache 保护**：L0 人设前缀在会话级锁定（`interpolate: false`），14 个 DSH 工具全部**静态挂载**（含动态技能调度器 `run_distilled_skill`），确保 `l0_hash` 与 `tools_hash` 恒定，不击穿 Provider Prompt KV Cache。
- **三维隐私物理隔离**：严格执行 `role_id × audience_id × visibility_policy` 三维 ACL；仅允许**单向** `public_group → private_dm`（30 分钟内非私密话题连续性），数据库 `CHECK` 约束在存储层杜绝私聊进入公域表；`public_group` 实证校准先验**严禁外推**至 `private_dm`。
- **零摩擦优雅降级**：无 Python 环境（`ENOENT`）、Sidecar 超时/断连、未配置远程 Embedding、缺失 ONNX 权重或 WebUI 端口被占时，**绝不阻塞 DSH 宿主启动或中断对话**，自动切换至内置纯 TypeScript 引擎并输出中英双语诊断提示。
- **离线评测盲测隔离**：`data/local_private/` 目录严格 `.gitignore` 隔离；任何代码与测试严禁读取 `test_heldout_*` 留出测试集（Python 加载器硬抛 `PermissionError`）。
