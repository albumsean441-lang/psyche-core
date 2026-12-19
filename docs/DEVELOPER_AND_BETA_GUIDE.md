[PsycheCore](../README.md)　/　[手册](./README.md)　/　开发与接口

# 构建、回放和接口参考

## 从源码构建

在仓库根目录使用满足 [engines](../package.json) 的 Node.js。跨语言测试需要同一终端能找到 `python`，并已安装 NumPy。前端使用独立的 [lockfile](../apps/webui/package-lock.json)。

```sh
npm --prefix apps/webui ci
npm run build
npm run test:ts
cd python
python -m unittest discover -s companion_lab/tests -v
cd ..
npm pack --dry-run
```

| 改动 | 至少检查 | 产物 |
| --- | --- | --- |
| 运行时、记忆、决策和存储 | `npm run build:host`、`npm run test:ts` | `lib/packages/` 与宿主入口 |
| DSH 设置页 | `npm run build:client`，检查登录和缺失能力时的界面 | `lib/client.js` |
| 独立控制台 | `npm run build:webui`，对照 API 和演示模式 | `apps/webui/dist/` |
| Python 引擎 | 在 `python/` 下运行上述 unittest 命令，回到根目录做 TS 与 Python 联调 | 由安装清单收录源码，排除测试与缓存 |

若已将仓库的 `python/` 加入 `PYTHONPATH`，也可以从根目录执行 `npm run test:py`。未设置时请按上面的目录顺序运行，以确保 `companion_lab` 可导入。

`npm run build` 按宿主、客户端、WebUI 的顺序执行。完整构建后再打包，避免单独构建宿主时丢失客户端产物。`npm pack` 以工作树文件为准，先检查包内没有测试库、日志、真实聊天、模型凭证或个人配置。对照两个项目测试时，IM 的 `PSYCHE_CORE_DIR` 指向本仓库根目录。

### 独立运行

```sh
npm run start:api -- --db :memory: --host 127.0.0.1 --port 3789
```

需要 Python 进程时追加 `--sidecar`。使用文件路径可以保留测试记录，禁止让测试实例与运行中的宿主同时写同一个库。独立启动提供常规业务 API 和 WebUI，不能验证 DSH 钩子、预设注入、QQ 连接和宿主专用路由。

### 离线回放与模拟

以下命令使用仓库内[样例事件](../packages/sandbox/fixtures/sample-group-log.jsonl)和模拟模型。输出写到两个独立目录，请选用空目录。CLI 的默认演化选项与 Web 插件不同，示例显式选择 `observe`。

```sh
npm run sandbox:replay -- --input packages/sandbox/fixtures/sample-group-log.jsonl --out runs/demo-replay --evolution-mode observe
npm run sandbox:sim -- --turns 12 --seed 42 --out runs/demo-sim --llm-mode mock --evolution-mode observe
```

解释器不在 PATH 时可传 `--python` 指定路径。复现时一起记录版本、随机种子、作用域、分词和模型配置。群聊日志脱敏仍可能保留原文，禁止把真实导出、映射盐或回放目录提交到仓库。沙盒回放、[RSI 配对评估](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#如何看懂-rsi-离线观察)和真实渠道试验的成功标准不同。

## 两种 HTTP 入口

| 入口 | 准入 | 路由范围 |
| --- | --- | --- |
| DSH 同源 `/api/companion/*` | 宿主验证登录，兼容旧端的 `connection.admit` 或 `requestRejection`。没有可用准入时拒绝 | 含下述三个宿主专用入口及交给通用处理器的路由 |
| 独立监听器，默认 `127.0.0.1:3789` | 健康端点免业务令牌。其余 API 可由 `COMPANION_API_TOKEN` 启用 Bearer 鉴权 | 静态控制台与常规业务 API。独立端口不会继承 DSH 登录态 |

[宿主挂载](../packages/core/src/plugin.ts) · [准入实现](../packages/core/src/route-admission.ts) · [常规处理器](../packages/api-server/src/server.ts) · [独立 CLI](../packages/api-server/src/cli.ts)

同一路径 `/api/companion/health` 在独立监听器可以直接读，在 DSH 页面需要登录。请勿在浏览器地址栏、示例脚本和 Issue 中携带密钥。

## 候选审核接口

以下三个接口仅在 DSH 的挂载路径下提供。在已登录的同源页面可先执行只读检查。此示例只显示计数。

```js
const res = await fetch('/api/companion/review', { cache: 'no-store' })
if (!res.ok) throw new Error(String(res.status))
const data = await res.json()
console.table({ scopes: data.scopes.length, displayed: data.items.length, more: !!data.more })
```

- **GET `/api/companion/review`**　首次返回 `scopes`。选择其中的 `key`，以 `?scope=…&offset=0` 重新查询，不能直接传群号。优先未读，随后按创建时间倒序，每次最多返回 10 条，`more` 表示还有下一页。变更状态可能改变排序，需从首页重新读取。
- **统计口径**　`counts` 统计范围内近 24 小时输出大于零的生成，`outcomes` 按同一时间范围分组列出渠道结果。`costs` 为该角色按日期倒序取至多 12 条任务用量记录。`reported` 与 `estimated` 分开。`stats` 是审计、联系、睡眠和 L0 预览等槽位。
- **POST `/api/companion/review?scope=…`**　需要显式范围、`X-Psyche-Settings: 1` 和 `Content-Type: application/json`。有 `Sec-Fetch-Site` 时必须为 `same-origin`。正文按服务端字符串长度限制在 2,048 内。下表为载荷说明，不要用生产记录试写。

| `action` | 需要的其他字段 | 影响 |
| --- | --- | --- |
| `review` | `id` | 写首次审阅时间，重复标记不重置时间 |
| `delete` | `id` | 删除当前范围内候选，不撤销历史交互 |
| `calendar` | `title`、`start`、`end` | 限 `role_self`，标题至多 64 字符，结束晚于开始。写入已接受的角色日程 |
| `cancel` | `id` | 限 `role_self`，取消对应手动日程 |
| `disclosed` | `id` 为快照指纹 | 限 `role_self`，需对应当前且尚未标记的治理快照。仅在确已披露后记录 |

常见响应包括 400 参数错误、403 写入约束未满足、404 范围或目标不存在、405 方法错误、409 披露状态过期和 413 载荷过长。以 [review-route.ts](../packages/core/src/review-route.ts) 为准。

**另外两个管理入口**

- [`/api/companion/group-expression`](../packages/core/src/expression-route.ts) 支持 GET 与 POST。以 `rooms[].key` 指定群，传 `action`，停用具体表达时附 `id`。写入头约束同上，正文长度上限为 1,024。参阅[表达学习](./GROUP_LEARNING.md#表达方式)。
- [`/api/companion/tool-access`](../packages/core/src/tool-access.ts) 是只读工具目录，只支持 GET。通过 DSH 设置页保存权限，不要向目录 POST。定义变化后检查历史允许项是否需要重审。

## 常规 API 参考

下表中的参数是查询或请求体示意。动态路径段需要编码。写入、维护、冲刷队列或创建工单均可能改变状态，调试时先用副本。注意画像审核使用 `approve/reject`，记忆冲突使用 `approved/rejected`。

### 运行与角色

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/health` | 无 | 返回运行态健康快照，`status`, `version`, `uptimeSec`, `sidecarReady`, `sidecarStatus`, `sidecarLastError`, `embeddingModelId`, `authRequired`, `guardrailMode`, `strictPrivacyIsolation`, `decisionBackend`, `reasoningEffort`, `defaultRoleId`, `dbKind`, `staticReady`, **`degradationHints[]`**（中英双语降级建议） |
| `GET /api/companion/overview` | `?roleId=&audienceId=` | 聚合拉取 WebUI 首屏全部数据集（health、roles、l0、memories、factAtoms、profiles、recallTraces、recallEdges、conflicts、evolution、governance、contextReport、snaGraph、tickets、config、cognitiveSummary） |
| `GET /api/companion/roles` | 无 | 列出所有角色及其共享 `role_life_state`（作息、精力、四维情绪与 VA 投影） |
| `GET /api/companion/session-snapshot` | 必填 `?sessionId=` | 查询会话状态、最近的投递计划与回执。缺少会话 ID 时返回 400。 |
| `GET /api/companion/l0` | `?roleId=` | 查询角色当前生效冻结 L0 文本、哈希、编译指纹与最近 12 个 `role_l0_revisions` 版本 |

### 记忆与证据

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

### 演化与认知记录

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/rsi/state` | `?roleId=&audienceId=&limit=60` | `observations` 为离线回放摘要，持久状态另见 `stateMachines`、`transitions`、`candidates`、`blacklist` 和 `metaOperators` |
| `GET /api/companion/rsi/map-elites` | `?roleId=&audienceId=&status=&limit=80` | 列出 MAP-Elites 按 `(fieldType, scenarioKey)` 分格保存的帕累托精英策略库 |
| `GET /api/companion/cognitive/user-models` | `?roleId=&audienceId=&limit=50` | 列出 Tier-1 个体心智模型（`idiographic_user_models`） |
| `GET /api/companion/cognitive/crystals` | `?roleId=&audienceId=&status=&kind=&limit=80` | 列出 Tier-2 概念晶体与 ReasoningBank（`concept_crystals`，含 `hypothesis` / `verified` / `superseded`） |
| `GET /api/companion/cognitive/skills` | `?roleId=&audienceId=&status=&skillKind=&limit=80` | 列出 Tier-3 蒸馏可执行技能与 AST/沙箱验证报告（`executable_skills`） |
| `GET /api/companion/evolution` | `?roleId=&audienceId=` | 兼容版演化约束与演化周期列表（驱动 WebUI 演化谱系面板） |
| `POST` / `PATCH /api/companion/evolution/:constraintId/status` | `{ status: 'PROPOSED' \| 'ACTIVE' \| 'PRUNED' \| 'REJECTED_L0_CONFLICT', reason?: string }` | 人工切换单条演化约束的启停/剪枝状态 |

### 上下文与管理

| 方法与路径 | 查询参数 / 请求体 | 功能说明 |
| --- | --- | --- |
| `GET /api/companion/context` | 无 | 获取最新活跃 DSH 会话（或最近一次上报）的 `/context` 12 桶预算与 L0 漂移报告 |
| `POST /api/companion/context/inspect` | `{ events?: unknown[], jsonl?: string, sessionId?: string }` | 向当前 API 提交会话 JSONL 或事件数组，生成 `ContextBudgetReport` |
| `GET /api/companion/governance/snapshots` | `?roleId=&limit=` | 查询可定年治理快照 $\Theta_t$ 历史与 `isSilentUndatedShift` 标记 |
| `GET /api/companion/governance/observations` | `?roleId=&audienceId=` | 返回 P6 `channel_observations`、P6 汇总指标以及 `turn_telemetry` 汇总 |
| `GET /api/companion/experiments` | 无 | 列出 `experiment_runs` 实验批次 |
| `GET /api/companion/sna` | `?roleId=&audienceId=` | 返回社交关系节点、加权边和社区编号。服务端有 TypeScript 的加权 Louvain 实现 |
| `GET /api/companion/tickets` | `?roleId=&audienceId=&status=` | 列出后台 `companion-worker` 工程工单 |
| `POST /api/companion/tickets` | `{ title, brief, roleId?, audienceId?, sessionId?, taskKind?, reasoningEffort?, attachBillionContext?, notifyProactively? }` | 通过控制台直接派发后台工程工单（返回 `201`） |
| `POST /api/companion/tickets/flush` | `{}` | 立即驱动一次到期工单执行并返回最新工单列表 |
| `POST /api/companion/tickets/:ticketId/cancel` | `{ reason?: string }` | 取消排队或运行中的工单 |
| `GET /api/companion/config` | `?roleId=&fieldType=&audienceId=&sessionId=` | 获取当前可调整的实验参数、5 层合并有效配置及字段来源 `provenance` |
| `PATCH /api/companion/config` 或 `PUT /api/companion/config/experiment` | 实验参数对象或 `experiment` 字段，按端点检查结构 | 更新支持的运行参数，比较变更前后的有效值与作用范围 |
| `PATCH` / `PUT /api/companion/config/layers` | `{ layerKind, scopeKey?, roleId?, blockName?, expectedRevision?, patch }` | 原子写入 5 层稀疏继承配置并广播跨窗 `settings:*` 通知 |

## 联调验收

| 层级 | 最小验收 | 重点测试 |
| --- | --- | --- |
| 生成和归属 | 无轮次的旧事件、A/B 同轮、更新后旧事件晚到 | [接线](../packages/core/test/wiring.test.ts) · [归属](../packages/core/test/group-memory-ownership.test.ts) |
| 等待与回执 | 纯图、补字、点名、试运行、重复、中断 | [合批](../packages/core/test/im-debounce.test.ts) · [离线回归](../packages/core/test/offline-regressions.test.ts) |
| 预测与蒸馏 | 本轮特征不泄漏、样本不足、只有残差没有纠正 | [SCP](../python/companion_lab/tests/test_scp_evidence.py) · [蒸馏](../python/companion_lab/tests/test_distill_feedback.py) |
| RSI | 未配对、错误窗口、重复样本、配对测量 | [回放](../packages/core/test/rsi-observer.test.ts) |
| Web 与多插件 | 匿名访问被拒、登录后可查、错误范围写入未生效、IM 桥接版本相符 | [IM 开发手册](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/docs/DEVELOPMENT.md) |

报告问题时附安装来源、插件与宿主版本、Node/Python 版本、模拟输入、预期和实际、是否回退及脱敏的结果码。为复现创建最小合成事件，避免上传原始 JSONL、健康响应中的环境信息、配置或数据库。
