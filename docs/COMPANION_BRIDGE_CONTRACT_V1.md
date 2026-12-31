[PsycheCore](../README.md)　/　[手册](./README.md)　/　渠道适配

# Companion Bridge v1

**Core 0.11.0 × IM 0.8.0**　[接口定义](../packages/protocol/src/im-bridge.ts) · [Core 实现](../packages/core/src/plugin.ts) · [IM 消费端](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/src/hub/session-hub.ts)

`psycheCompanion` 是同一个 DSH 进程中的服务。它传递结构化意图、计划与结果。网络连接、附件下载、渠道限额和实际投送由适配器管理。`contractVersion === 1` 表示契约主版本，`pluginVersion` 表示 Core 版本。同为 v1 的旧插件未必具备所有可选方法。

## 工具权限和静默状态

IM 0.8.0 通过 `inspectImTool?(agent, name, captured)` 核对实际会话、注册的工具定义、指纹和授权。返回值只适用于当前注册对象和会话，不能在其他群复用。无法核实身份时不参与同用途选择。实际调用仍经过 DSH 的工具检查。

战绩图发送前，IM 通过 `isTurnSilent?(sessionId, turn)` 读取当前轮次的静默状态。它保留静默标记，回合结束时仍由 `consumeSilence` 结算。缺少只读接口时跳过群内战绩图。

## 群友互动摘要

`recordGroupInteraction?(event)` 只接收已绑定的 QQ 官方群聊事件。IM 在传输层确认明确提及或唯一引用后，把会话、群、机器人、消息标识、时间、发言人和最多 16 个目标交给 Core 校验。同一目标同时出现时引用优先。消息编号仅用于更新当天去重位图。结构中没有聊天正文或媒体。旧版 Core 缺少这个方法时，IM 跳过统计。

Core 以现有绑定核对角色、受众、机器人和群，不为统计创建身份。写入失败不影响静默规则或回复。受鉴权保护的 `GET /api/companion/overview` 在 `snaGraph.peerRooms` 中返回按群分开的摘要，沿用当前角色和受众筛选。角色的确认回复图保持原有统计口径。

## 接入步骤

1. 在同一 Web 配置下加载两端。Core 在 `createBridgeService` 后发布服务并在退出时解除自身引用。适配器优先从宿主获取，按能力检测可选方法，重载后重新取引用。
2. 建立绑定，保留真实的 `sessionId`、机器人、聊天目标、渠道、成员和消息标识。`ensureImScopeBound` 将来源映射到角色和受众。群 ID 只能定位群。缺少成员身份时避免补造个人。
3. 在合批前可调用 `debounceDelay`。参数含 `group`、`parts`、`elapsedMs`、`lastHasImage`、`directMentioned`。它返回下一步建议等待毫秒数，计时和封批归 IM。
4. 调用 `evaluateInbound({ sessionId, envelope, recentTurns, nowIso })`。若 `shouldEnter` 为假，保留 `skipReason` 后停止本次普通生成。不能把一次拒绝解释成服务断线。
5. 宿主开始生成后记录真实轮次。结束事件首先检查是否过时，调用可选的 `consumeSilence(sessionId, turn)`。命中时结束该轮。否则用未经二次拼装的文本请求 `planOutbound`。
6. 按计划投递并调用 `settleDelivery`。传回原 `planId`、目标会话、实际完成段数、结果与模式。成功、中断和失败都应有结局。收到旧轮事件时绝不能拿当前轮的计划去补齐。

## 从入站到回执

```mermaid
sequenceDiagram
    participant I as IM
    participant C as Core
    participant D as DSH
    participant Q as QQ
    I->>C: evaluateInbound(sessionId, envelope)
    C-->>I: shouldEnter, scope, skipReason
    alt 拒绝进入
        I->>I: 时间线记录原因
    else 允许进入
        I->>D: 带来源的用户消息
        D->>C: pre-step / turn-stopping
        D-->>I: 本轮正文与 turnNo
        I->>C: consumeSilence(sessionId, turnNo)
        alt 本轮静默
            I->>I: 结束本轮
        else 需要回复
            I->>C: planOutbound(rawText, turnNo, capabilities)
            C-->>I: planId, segments
            loop 还有未投递的段
                I->>Q: 在真实投递模式按预算发送
                Q-->>I: 渠道 ID 或错误
            end
            I->>C: settleDelivery(planId, deliveryMode, counts, outcomeCode)
        end
    end
```

### 输入信封

| 字段 | 传递规则 |
| --- | --- |
| `platform`、`botId`、`chatId`、`conversationType` | 私聊传 `direct`，群聊传 `group`。同一成员跨群出现也要保留原受众 |
| `senderId`、`senderName`、`conversationTitle` | 名片与标题只辅助展示。个人归因依赖可信来源，不能从用户输入的消息头自行授予身份 |
| `messageId`、`replyToMessageId`、`replyToText` | 保留渠道 ID 的字符串语义。引用不明时不要改指到另一条相似消息 |
| `text`、`attachments`、`receivedAtIso` | 保留原始文字与到达时刻。附件类型和元数据见 `InboundMediaAttachment`。对话模型是否拿到图，还取决于 IM 的附件选择和 DSH 的处理 |
| `directMentioned`、`isOwner`、`isThirdPartyBot` | 从可信的事件和绑定解析。提及不是身份验证 |
| `canAskGroupTerm` | 只有允许插话、同步开启、真实发送的官方 QQ 群才应声明。尚需满足词库条件和门控 |

`InboundGateEvaluation` 中的 `harassmentVerdict`、`willingnessScore`、`decisionBackend` 和 `skipReason` 用于解释判断。前置短路时分数可能为 `null`。`debouncePolicy` 描述策略，不能替代入站阶段已执行的计时。

### 计划与轮次

`planOutbound` 接收 `sessionId`、`rawText`，建议始终提供 `turnNo` 和当前 `capabilities`。`hasExecutionReceipt` 只有存在实际执行证据时才应为真。`planId` 是结算标识，`turnNo` 是请求参数，不能假定返回计划中也含该字段。

Core 通过会话和轮次找待结算的生成记录，检查时间方向、不到 10 分钟的关联窗口以及去除两端空白后正文的摘要。旧端没有提供轮次时，只在该会话恰好有一份待处理记录时尝试匹配。未找到对应生成时，能生成分段计划也不代表可对个人结算。

Core 规划文本、延迟、渠道预算，并返回 `originalSegmentCount` 和 `cappedByChannelBudget`。IM 可进一步处理表情、语音和失败回退。回执中的 `totalCount` 应对应实际采用的投递方案。协议默认能力示例为私聊 4 段、群聊 5 段，被动窗口分别为 60 分钟与 5 分钟。这些是代码内置初值，实际应取适配器能力、当前窗口余额与渠道响应。

### 结算与幂等

以下是示意数据，`planId` 实际必须来自该会话本次计划。

```json
{
  "sessionId": "demo-session",
  "planId": "plan-example",
  "deliveryMode": "external",
  "deliveredCount": 1,
  "totalCount": 2,
  "interrupted": true,
  "outcomeCode": "DELIVERED_INTERRUPTED",
  "providerMessageIds": ["first-bubble"]
}
```

| 情况 | `settleImDeliveryReceipt` 的处理 |
| --- | --- |
| 会话与待处理计划不符、结算时间早于对应生成 | 拒绝错误关联 |
| 同一 `sessionId + planId` 再次上报 | 查询进程内已结算集合及 `channel_observations` 确定性标识，避免重复处理。省略计划 ID 无法得到相同保障 |
| 声称 `DELIVERED_OK` 但已中断、计数非正整数或不完整 | 规范化为 `DELIVERED_INTERRUPTED` |
| `dry_run` 或 `local` | 提供界面事件后返回，不记录为真实渠道反馈。试运行和随后真实发送应使用不同计划 |
| `external` 且完整 | 仍须匹配对应范围和待处理记录。身份明确时才能把个人反馈交给后续观察 |
| 同轮多人、归属不清 | 保留群级活动和用量，抑制个人效果。群里最后发言的人不会自动接收整轮反馈 |

`SM_QUOTA_EXHAUSTED`、`SM_RATE_LIMITED_429` 与 `SM_UPSTREAM_OUTAGE` 描述渠道失败。不要把它们当成群友不满意。完整送达也只说明渠道层处理完成，不能据此推断已读或赞同。

## 服务方法与释放

| 方法 | 适用场景 |
| --- | --- |
| `getSessionSnapshot`、`listSessions` | 为会话面板和列表读取当前状态，按需刷新 |
| `subscribeEvents` | 订阅实时变化，退出面板或重载时调用返回的释放函数 |
| `registerImConnectionProbe?` | 提供适配器连接情况，卸载时解除探针 |
| `manageGroupTrial?` | 在有权限的会话内预览或应用局部试验，不支持时隐藏入口 |
| `noteSessionReset?` | 会话重置时通知 Core，防止旧轮次继续影响新会话 |
| `setOutboxTransport` | 安装主动投送回调并保留解绑函数。原返回值为 `sent`、`waiting`、`channel_ignored` 或 `channel_gone`。支持 `supportsOutboxDryRun` 的 Core 接受 `dry_run`。新版 IM 注册时传 `{reportsDryRun:true}`，只有已区分试运行的 `sent` 才能确认外发 |
| `enqueueProactiveTest`、`flushOutbox`、`withdrawOutbox` | 均可能改变队列。入队与刷新可导致真实投送，撤回限未发送项。观察草稿存放在独立候选表中 |

## 联调验收

同时查看 IM 健康响应里的 `bridgeConnected`、`bridgeVersion` 和 Core 的 `imTransportConnected`。前者说明同进程服务存在，后者反映适配器探针。再用模拟传输测试同一计划重复回执、旧轮晚到、两段中断、匿名作者和试运行。不要把反复调用真实入队接口当作探活。

[Core 接线测试](../packages/core/test/wiring.test.ts) · [IM 联调测试](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/test/session-hub.integration.ts) · [IM 时间线与结果码](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/docs/TRANSPORT.md#逐轮回执)
