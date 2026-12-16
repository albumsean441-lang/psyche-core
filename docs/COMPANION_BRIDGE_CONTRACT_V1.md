# CompanionBridgeContract v1 — `psyche-core` × `dsh-companion-im` 联合契约规范

接口定义见 [packages/protocol/src/im-bridge.ts](../packages/protocol/src/im-bridge.ts)。Core 与 [Psyche DSH IM](https://github.com/albumsean441-lang/psyche-dsh-im) 运行在同一个 DSH 进程中。当前版本提供 QQ 消息接入、会话内 IM 和 Outbox 投递。表情语义选择、语音合成编排和扩展热重载仍处于接口设计阶段。

---

## 1. 职责切分红线

| 领域 | `psyche-core` (`dsh-companion-lab`) 负责 | `dsh-companion-im` 负责 |
| --- | --- | --- |
| **渠道传输与鉴权** | 接收统一消息结构 | `ImTransport` 抽象、腾讯官方 QQ SDK（`@tencent-connect/qqbot-nodejs` WebSocket + `@tencent-connect/qqbot-connector` 扫码） |
| **入站防抖与前置门控** | 提供 3D Scope 绑定、`HarassmentGuard`、`FastGate`、`DecisionGate`、`InputDebouncer` 策略 | 收集外部入站事件、附件预下载、执行防抖窗口合并、在唤醒 DSH 主模型**之前**调用 `bridge.evaluateInbound()`（静默直接丢弃，零 `TURN_BLOCKED`、零主模型消耗） |
| **会话与安全隔离** | 维持 Frozen L0 + 14 个静态工具 + LivingMemory v2 + RSI | 驱动 DSH `workspaceRegistry` + `sessionController` + 专用安全 Preset（`companion-owner-private` vs `companion-social` 零本机工具） |
| **出站分段与媒体编解码** | 产出配额感知的 `RichDeliveryPlan`（`OutboundSegment[]` + 对数打字节奏 + 清洗）；Phase 2 产出 `sticker`/`voice` 意图 | 按 `ChannelCapabilities` 执行逐气泡发送、递增 `msg_seq`、SILK 语音转码（`silk-wasm`）、分片传图、失败文本兜底、打断截断并回传 `settleDelivery()` |
| **主动搭话 Outbox（③）** | `RoleLifeEngine` + `ProactiveEngine` + `SuperAgentOutbox`（效果键统一为 `proactive_reply`） | 通过 `bridge.setOutboxTransport()` 挂载真实投递器：被动窗口内优先带 `msg_id`，超窗走主动 API，结算 `sent / waiting / channel_ignored / channel_gone` |
| **前端 IM 与观测台** | 同源挂载 `/api/companion/*` 只读与治理 API（复用 `ctx.webServer`） | DSH 会话窗口内槽位耦合（Header / TurnTail / InputDock / `sidebar.right.pane.tab` 拟真 IM 气泡窗 / 左侧扫码与三栏总台）+ `/api/companion-im/*` + SSE 实时流 |
| **热重载模块扩展（④）** | **严守 Frozen L0 + 恒定 `tools_hash`**：LLM 能力扩展走静态分发工具 + L3 上下文槽位 | 渠道入站/出站改写、命令、媒体脚本、前端扩展卡片支持热重载隔离 |

---

## 2. 进程内 Cordis 服务：`ctx.provide('psycheCompanion', service)`

`dsh-companion-lab` 在挂载完成时注册 `psycheCompanion` 服务。同一进程中也可通过 `globalThis[Symbol.for('psyche.companion.bridge.v1')]` 获取接口。调用方先检查 `contractVersion === 1`。

- `contractVersion: 1`
- `ensureImScopeBound(sessionId, envelope, nowIso?)`
- `evaluateInbound({ sessionId, envelope, recentTurns?, nowIso? }) -> Promise<InboundGateEvaluation>`
- `planOutbound({ sessionId, rawText, exitIntentActive?, hasExecutionReceipt?, capabilities?, nowIso? }) -> RichDeliveryPlan`
- `settleDelivery(report: DeliveryReceiptReport) -> void`
- `setOutboxTransport(transport: BridgeOutboxTransport | null) -> () => void`
- `flushOutbox() -> Promise<number>`
- `enqueueProactiveTest({ roleId?, audienceId, targetSessionId?, text, producerKind? }) -> ProactiveOutboxEnvelope`
- `withdrawOutbox(messageId) -> boolean`
- `getSessionSnapshot(sessionId, nowIso?) -> SessionCompanionSnapshot`
- `subscribeEvents(listener) -> () => void`
- `listSessions()`

### 联调检查

登录 DSH Web 后，访问同源的 `GET /api/companion-im/health`，检查 `bridgeConnected` 是否为 `true`。再用 `GET /api/companion/session-snapshot?sessionId=<会话ID>` 核对最后一次投递计划和回执。IM 侧通过 `GET /api/companion-im/events` 接收 SSE 事件。

离线测试可在 Core 根目录执行 `node --test packages/core/test/companion-bridge-v1.test.ts`。在 IM 仓库执行 `npm run test:integration` 会使用 Core 的构建产物和模拟 QQ 传输验证跨仓库流程，详见 [IM 联调说明](https://github.com/albumsean441-lang/psyche-dsh-im#联调测试)。

---

## 3. 多模态分段与渠道配额协商（面向 Phase 2 ①②）

IM 适配层在调用 `planOutbound()` 时必须传入 `capabilities: Partial<ChannelCapabilities>`：
- **腾讯官方 QQ 默认上限**：私聊 `maxPassiveBubblesPrivate = 4`（60 分钟有效），群聊 `maxPassiveBubblesGroup = 5`（5 分钟有效）。
- 当 `psyche-core` 规划的气泡数超过通道上限时，`planOutbound()` 自动将末尾气泡合并压紧至配额以内并标记 `cappedByChannelBudget = true`，**绝不静默截断丢字**。
- Phase 2 中 `psyche-core` 新增的表情包匹配与 TTS 编排只需往 `RichDeliveryPlan.segments` 填入 `{ kind: 'sticker', tag, localPath? }` 或 `{ kind: 'voice', text, localPath?, audioBase64? }`，`dsh-companion-im` 的 QQ 传输层与前端 IM 气泡组件均已按该联合类型就位。

---

## 4. 热重载扩展红线（面向 Phase 2 ④）

所有实现 `CompanionExtensionHookContract` 的扩展模块必须声明 `immutableL0: true` 与 `constantToolsHash: true`：
- 允许通过 `onInbound`、`onOutboundPlan` 改写消息与气泡计划；
- 允许通过 `provideL3Context` 在每轮稀疏注入 L3 提示（受 `maxCueChars` 预算管控）；
- **禁止**在模块热重载时动态增删 DSH 全局工具定义或修改冻结 L0 前缀。
