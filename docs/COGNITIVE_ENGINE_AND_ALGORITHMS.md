[PsycheCore](../README.md)　/　[手册](./README.md)　/　算法与证据

# 算法在什么时候生效

本章按 **Core 0.8.0** 的调用顺序阅读。判断一个算法有没有运行，要核对输入资格、入口、输出和消费方。注册了 RPC 方法只能说明可调用。一次调用成功也未必让模型看到提示，更不能直接证明用户收到或喜欢回复。

## 执行路径速查

| 能力 | 何时计算 | 结果去向与限制 |
| --- | --- | --- |
| 群聊门控 | IM 有新输入，前置规则允许继续 | 是否启动助手。显式点名与普通插话分开处理 |
| 个人轨迹与 SCP | 有可归属的互动和适用的场域配置 | 个人状态、预测来源、残差与可选提示。群体先验仅用于规定场景 |
| Chronos / Aion | 能区分个人回访和群活动，且有时间信号 | 续聊提示、时间观测和审计。沉默本身不能证明期待 |
| 递归观察 | 当前输入出现纠正、追问依据或连续性线索 | 对本次回答的提示、停止条件与观测。输出是估计 |
| 记忆检索 | 当轮有可用查询及可见候选，或显式调用工具 | 召回轨迹、提示或工具结果。被动曝光不直接强化 |
| 角色反馈与表达 | 生成后等待匹配的投递事件 | 试运行不算真实投递。个人反馈还要求说话人明确 |
| 蒸馏预览 | 空闲折叠有新增、可归属的样本 | `model`、`concept`、`skill` 等候选。不会因已阅而注册技能 |
| RSI 观察 | 非隔离 IM 范围，演化未关闭，进入维护后段 | `observations`、待验证候选和回放摘要。默认不进入线上试验 |
| 关系、人格、联系与日程 | 各自的证据、时钟或管理员操作 | 关系和联系预览保留为候选。手动写入角色日程会真实更改日程 |
| SNA、时间序列与 P6 | 维护审计、样本充足且依赖可用 | 观测槽位的摘要。群成员共同出现不能证明二人之间有边 |

## 从输入到回答

[DecisionGate](../packages/core/src/decision-gate.ts) 支持 `dsh_llm`、`openai_chat`、`ollama`、`http_classifier`、`local_onnx`、`rule_only`。Web 补丁默认 `dsh_llm`，群聊分数阈值 0.6，小模型 token 目标上限 48。外部后端失败时按配置尝试 DSH，无法取得有效分数时可回退到规则。决策时要区分实际后端、回退、拒绝原因和缺失分数。

规则判断参考近期有效对话、是否明确点名、是否为机器人或卡片、是否像对上一条的追问。已确认回答对象是辅助信号。换人后的短句不应只因形式类似追问就得到上一位成员的待遇。高强度、冷却、静默和额度仍可以阻止发言。调低阈值无法让尚未收到的群消息出现在上下文。

### 四维观测

[turnSignals](../packages/core/src/observed-feedback.ts) 把可观察的语言线索编码成四维输入。每一维回答不同问题，保留原分量比汇总为一个“满意度”更容易定位误差。

| 分量 | 计算或取值 | 缺失处理 |
| --- | --- | --- |
| `maintenance` | `exp(-elapsed / max(60, expected))` | 无间隔时输入 0.5，并记录 `gapObserved=false` |
| `engagementDepth` | 以去空白的字符数 `u` 计算 `min(1, log(1+u)/log(121))` | 只近似文本长度，不能推断情感投入 |
| `criterionAlignment` | 明确纠正为 0，明确确认为 1，其余为 0.5 | 无明确反馈时 `alignmentObserved=false`，不能把填充值当实测 |
| `adverseHostility` | 摩擦或敌意线索触发时为 1 | 任务玩笑、一般纠正和敌意应分开解释 |

## SCP 个人预测与群体先验

个人 VAR 始终用本人的观测独立更新。公域群聊的标准 SCP 模式按**本轮更新前**的有效样本量选择预测。首轮仅初始化，此后每次有效转移按 `n ← 0.99 n + 1` 积累。重放、匿名和缺失记录仍受原有轨迹规则约束。

| 预测前有效样本量 | 预测来源 | 使用的数据 |
| --- | --- | --- |
| 小于 6 | `group` | 同角色、同群的历史统计量与本人上一状态 |
| 6 至小于 25 | `adjusted` | 用本人过去的预测残差修正同群预测 |
| 至少 25 | `individual` | 独立个人 VAR |

前两个阶段都需要原有群体基线。只汇总当前时刻之前最近的至多 128 位贡献者，至少 2 人，合计有效样本量至少 25。条件不足时返回 `insufficient`。私聊和隔离会话不使用群体数据。

设个人历史的正规方程统计量为 A 和 B，同群岭回归系数为 G。中间阶段只在本轮求解 `(A + 5I) Δ = B − AG`，将 `z(G + Δ)` 的四个维度分别限制在 [0, 1]。当轮观测只用于计分和事后更新个人轨迹。G 与 Δ 都不会写入本人的 VAR 参数。6 和 5 是回放选择的工程参数。遍历性背离的样本门槛仍为 25，触发个体纠偏还要求已恢复的独立个人预测、误差至少 0.75 和明确的当轮纠正。

**为什么不用本轮极性？** 若把当前纠正同时放进预测输入和对齐目标，模型可以直接读出答案，离线误差会异常低。现在用上一次状态恢复极性。首次观测用 0，上一轮敌意分量大于 0.5 时取 −1，否则由上一轮的对齐分量映射回 [−1, 1]。旧状态缺少 `lagged_polarity` 标志时，清理受影响的统计列并重新拟合，保留历史有效样本量。

- `priorNEff` 决定本次预测来源。`nEff` 是纳入本次观测后的值。若之前为 5.9，更新后约 6.84，本轮仍按低于 6 的分支计分。
- `predictionError` 是主路径误差。`individualError`、`groupError`、`adjustedError` 便于比较来源。中间阶段的 `smoothError` 只用于旁路比较。它不选择回复，也不写回个人参数。
- 6 和 25 使用带遗忘的转移权重。二十五条消息不能直接视为二十五次有效转移。没有历史基线时保留缺失值，不能填零后参与均值。

### 如何读 D_erg

`D_erg` 衡量模型中的个体与群体差异。它的可计算条件独立于预测是否有数值。标准分支先检查更新后的个人有效量，再检查排除本人后的同伴数与协方差。四个维度至少需要 5 位有效同伴，最多接受 128 位。人数足够仍需矩阵有效且满秩。

| `ergodicityStatus` | 下一步 |
| --- | --- |
| `INSUFFICIENT_N` | 等待更多个人有效转移 |
| `NO_BETWEEN_BASELINE` | 核对场域和是否有可用群体基线 |
| `INSUFFICIENT_BETWEEN_PEERS` | 查看排除本人后的有效同伴，不用群成员总数代替 |
| `INVALID_BETWEEN_BASELINE`、`INSUFFICIENT_BETWEEN_RANK` | 检查矩阵形状、有限性与 `betweenRank`。同一方向大量重复不能提供独立维度 |
| `POOLED_ASSUMED` | 汇总对照模式的设定值，不可解读成实测没有个体差异 |

[Python 计算](../python/companion_lab/engines/scp_field.py) · [TS 证据测试](../packages/core/test/scp-evidence.test.ts) · [Python 回归](../python/companion_lab/tests/test_scp_evidence.py)

## 时间、纠正与治理

**Chronos / Aion**　分开处理自然流逝的时间、实际回访与之前表达的续聊预期。令 `u` 为实际间隔除以预期间隔，时间核 `K(u) = u^α exp(α(1−u))` 在 `u = 1` 处达到峰值。仍需关系、预期与最短间隔门槛。没有相应信号时可输出 `PURE_INACTIVITY`。断线时的探询频率标为删失，不能把断线时间当作零次主动行为。没有独立观察时，生理唤醒和主观时长比保持缺失。参阅[时间引擎](../python/companion_lab/engines/temporal_affect.py)。

**递归观察**　“时间错了”直接纠正某条事实。“你为什么总把他的话算到我头上”还质疑系统的判断方式。实现分别估计纠正与条件归因，结合功能违例、可见程度和语言线索。T1 用于追踪归因路径，T2 记录中止条件。渠道不可达和连续性丧失不能互换。概率与稳定性不证明归因正确。参阅[递归观察](../python/companion_lab/engines/recursive_obs.py)。

**治理与 P6**　`theta_hash` 关联策略快照，`author_effective_at` 与 `user_disclosed_at` 分别记录生效和披露。`channel_observations` 将可观测结果与 `STRUCTURAL_MISSING` 分开。限流、配额和上游故障不能纳入个人负反馈。核对 [ledger.ts](../packages/governance/src/ledger.ts)、[治理审计](../python/companion_lab/engines/governance_audit.py) 和两个 P6 视图。

**研究审计**　[ResearchObserver.audit](../packages/core/src/research-observer.ts) 对同一范围设一小时冷却。可归属的群成员回复构造“成员 → 智能体”的交互，标识经摘要处理。时间审计需要至少 8 个可用向量或 3 份草稿，并满足功能配置。文件库才能按路径做数据库审计。没有足够输入时，面板上缺少某一项是允许的。

## 从折叠到蒸馏候选

1. `runIdleMaintenance` 在折叠前检查本次切片最后至多 80 个节点。自动预览只采纳来源为 `companion-im`、消息头和来源身份一致、受众匹配、非第三方机器人且可映射到人物的用户消息。丢弃命令与空白，每条正文最多截取 800 个字符单元。
2. 只有实际折叠、演化未关闭、没有配置远端 Sidecar URL 且没有显式传入另一批 `distillTurns` 时，才走这条自动预览路径。按成员分开，至少 2 条，取至多 4 人，每人最后 12 条。来源句柄按角色、受众和所有者复核。
3. 最近一次有效预测残差需可归属、完整投递并满足时间边界。高误差只能说明预测不准。缺少明确纠正时，不应生成“用户不满”的结论。
4. `previewOnly` 下变化的个人模型、概念与技能进入待审候选。核对 `research_candidates` 的 `kind`。正式模型、概念和可执行技能各有独立表和校验。已验证技能工具仍受作用域与工具授权控制。

[蒸馏实现](../python/companion_lab/engines/distillation_engine.py) · [反馈测试](../python/companion_lab/tests/test_distill_feedback.py) · [技能执行边界](../python/companion_lab/engines/skill_sandbox.py)

## 如何看懂 RSI 离线观察

在 `observe` 模式下，IM 会话空闲后，打开演化监控台的最近周期，或在对应会话查看 `/companion`。完整统计也可从已认证的 `/api/companion/rsi/state` 的 `observations` 字段读取。

1. [观察器](../packages/core/src/rsi-observer.ts) 按角色和受众匹配生成记录与完整送达回执，剔除中断、重复、无法对应和多人归属不清的记录。最近最多取 12 轮，至少 6 轮才开始诊断。若有更早的独立窗口，可用于比较基线。
2. 最新三分之一留给回放。诊断使用其余轮次的预测误差、参与深度和文本多样性等信号。指标样本少于 3 次则标记为缺失，缺少标注时不推断记忆召回精度。模拟器需要完整输入，缺失位置在模拟时使用中性参考值。
3. 检出偏移且至少有 2 轮可用留出样本时生成候选。观察器在独立内存库中运行，默认复用相同窗口的结果，不重新调用模型。留出统计描述原有策略的表现，缺少对照时，候选显示为待验证，预计增益留空。
4. 本地开发者可通过 `observeRsi` 的 `evaluateOffline` 回调提供同一留出样本在原策略和候选策略下的独立测量。评估会核对作用域、窗口、完整候选和留出点，至少需要 3 对有效结果。通过离线评估也不会自动在线上试用。

### 一个完整窗口的例子

有 12 条合格记录时，较早 8 条用于诊断，最近 4 条留出。若其中 1 条没有可测指标，则最多 3 条可回放。若只有 2 条能回放，可能生成候选，却仍达不到 3 对配对证据的条件。`heldOut`、`replayedTurns`、`pairedCandidates` 和 `passed` 分别数留出的轮次、可回放的轮次、有配对证据的候选、通过验证的候选。

| 状态 | 如何解读 |
| --- | --- |
| `insufficient` | 合格轮数、指标覆盖或可用留出点不足，先看 `coverage` |
| `observed` | 已观察，未必出现漂移或需要修改 |
| `frozen` | 诊断建议冻结，先排查外部故障与缺失 |
| `replayed` | 回放阶段已执行。检查 `unverified`、`blocked`、`pairedCandidates` 和 `passed` |
| `failed` | 观察异常。不可将失败当作收益为零，也不要重复计入上一窗口 |

### 离线评估与完整状态机

生产观察器在临时内存状态机内最多推进 `OBSERVE → CAUSAL_DIAGNOSE → SYNTHESIZE → SHADOW_REPLAY`。阶段允许提前返回，关闭黄金切片替代证据。独立的[状态机实现](../python/companion_lab/engines/rsi_engine.py)还包含线上试验、评估、回滚和算子调整逻辑。默认观察器到回放为止。`prompt.evolve` 的约束演化周期另行记录，不能据此判断 RSI 已在线部署。

通过 `evaluateOffline` 注入评估时，使用回调收到的 `scopeId`、`windowId`、完整 `patch` 以及每个 `caseId`。保留原观测值作为基线，另行提供候选在相同样本上的测量。缺项、重复、跨范围或基线不符均不能作为有效配对。记录评估器版本、样本过滤规则、预算与随机种子。仅有旧回答或算子名称不能推出候选的反事实收益。

[配对字段、评分权重与手算示例](./RSI_EVALUATION.md) · [观察器](../packages/core/src/rsi-observer.ts) · [回放回归](../packages/core/test/rsi-observer.test.ts) · [运行时接线](../packages/core/test/wiring.test.ts)

## Python 接口速查

宿主通过 [Sidecar 协议](../packages/protocol/src/sidecar.ts) 与 [JSON-RPC 服务](../python/companion_lab/server.py) 通信。先用 `health.capabilities` 看当前注册内容，再看当次请求的 `traceId`、`algorithmId`、预算与回退信息。进程在线不代表以下每条路径都已触发。

| 方法 | 用途 | 常见限制 |
| --- | --- | --- |
| `memory.retrieve`、`memory.consolidate` | 召回排序、巩固建议 | 文件库、分词版本和权限范围。失败时检查降级提示 |
| `scp.evaluate`、`temporal.evaluate`、`recursive_obs.evaluate` | 个人预测、时间和纠正观测 | 资格、历史状态和输入有效性分别判断 |
| `prompt.steer`、`prompt.evolve` | 当前提示与维护周期约束 | 受模式与预算限制，候选不能替换锁定的 L0 |
| `sna.analyze`、`governance.audit` | 交互图与结构性缺失审计 | 只有存在相应证据时才有可解释结果 |
| `decision.score` | 本地决策后端 | 不是所有后端都调用 Python |
| `rsi.step`、`distill.extract` | 状态机单步与分层蒸馏 | 注意区分显式实验、默认观察和只读预览 |
| `skill.verify`、`skill.execute` | 技能检查与执行 | 审验和实际执行是两个入口。只执行已授权、可见且通过验证的技能 |

外部研究算法由 [registry.py](../python/companion_lab/registry.py) 加载。注册外部实现相当于在服务端运行其代码，需在受控环境验证依赖和数据边界。不要把不可信文件夹作为插件目录。
