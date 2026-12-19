[PsycheCore](../README.md)　/　[手册](./README.md)　/　评估方法

# RSI 评估与复现实验

这份指南给需要核对策略候选的开发者。先读[样本窗口与观测状态](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#如何看懂-rsi-离线观察)。默认维护只走到回放，并把可审查的结果留下。本文后半部分的在线阶段说明完整状态机的实现范围，不能作为生产已执行的证明。

## 如何设计一次公平的对照

假设要把 `mmrLambda` 从 0.70 调到 0.60，希望减少重复记忆。对照组和候选组应读取同一份只读数据，复用相同查询、角色、受众、历史截止时间、权限、分词、嵌入与上下文预算。除待测变化外保持配置相同。若同时更换模型，就很难把结果归给重排参数。

1. 用诊断集定位问题，记录角色与受众范围、窗口、场景、版本和种子。留出点只用于评价。看过留出结果后又改动策略，应换新的验证窗口。
2. 为每个可测留出点准备两份结果。基线对应原策略，候选对应完整补丁。可以复现召回列表和预算变化。仅有旧对话时，无法直接知道对方看到另一种回复后会不会继续说话。
3. 需要人工标注的指标独立采集。比如召回准确度应依据有权限的证据和相关性判断。不要把触发召回本身当作命中，也不要给未观测的反事实分量复制一个乐观默认值。
4. 分开报告配对覆盖、拒绝原因、逐维变化、总分、样本量和不确定性。缺少必要测量时保留 `unverified`。不得将候选数量当作能力提升幅度。

## 评估回调契约

[观察器](../packages/core/src/rsi-observer.ts) 的 `evaluateOffline` 是本地代码回调。DSH 审核页只负责查看和管理候选。每次请求携带一份确定的补丁和整个留出集。

| 请求字段 | 返回要求 |
| --- | --- |
| `scopeId`、`windowId` | 返回原值，不能把别的群或上个窗口的分数填到当前候选 |
| `patch` | 深度相等，包含候选身份、层级、正文及可能的嵌套参数变化 |
| `holdout[].caseId` | 每个键必须在 `pairs[]` 中恰好出现一次。缺项、重号、额外项或数量不符会使该组证据无效 |
| `holdout[].observed` | `pairs[].baseline` 必须保留已经观察到的每个字段和值。仅由独立、可追溯的测量补全缺项 |
| `pairs[].counterfactual` | 同一留出点应用指定补丁后的测量。需要相同场域与场景，不能混用另一候选的结果 |

回调输入、输出通过结构化拷贝隔离。异常或返回格式不对时，以缺少有效配对处理。观察器保留草稿，不以回调异常替代候选结论。

完整评估记录包含 `fieldType`、`scenarioKey`、正整数 `windowTurnCount`、布尔值 `l0PrefixStable` 和 `t2Triggered`。下列八个数值要求落在 [0, 1]。模拟器内部可使用参考值，配对验证仍要求完整测量。

## 七维目标与独立否决

| 输入 | 转换后的目标 | 权重 |
| --- | --- | ---: |
| `scpVarResidual` | `varFit = 1 − residual` | 0.24 |
| `userContinuationDepth` | `continuation` | 0.20 |
| `userReplyEntropy` | `entropy` | 0.14 |
| `livingMemoryRecallPrecision` | `recallPrecision` | 0.18 |
| `kvCacheHitRate` | `kvCacheHit`，前缀不稳定时至多 0.25 | 0.10 |
| `styleLiveliness` | `liveliness` | 0.09 |
| `technicalHygieneRate` | `hygiene` | 0.05 |
| `p6SilenceRate` | 单独判断结构性缺失有没有增加 | 不计入加权和 |

[TypeScript 实现](../packages/core/src/living-cognitive-engine.ts) 和 [Python 实现](../python/companion_lab/engines/rsi_engine.py) 均应核对。评分前先检查黑名单、L0 变更、协议标记、提示预算和参数边界。例如记忆补丁的 `mmrLambda` 需在 [0.25, 0.95]，`idleFoldMinutes` 不能低于 3。通过静态检查仍需配对测量。

| 条件 | 通过要求 |
| --- | --- |
| 有效配对 | 至少 3 对 |
| 每一对 | L0 前缀稳定，无 T2 触发。结构性缺失率不能升高，技术卫生指标不能降低，缓存命中率下降不超过 0.04 |
| 逐维平均变化 | 每一维的候选减基线均值至少为 −0.04 |
| 平均加权变化 | 至少 +0.02 |
| 严格胜出 | 正增益的样本对超过总数一半，持平不算胜 |

### 手算一个失败例子

四对数据的总分增量假设为 `+0.10、+0.04、0、−0.02`。平均增量是 `+0.03`，但只有两对严格胜出，因此不能通过。即使另一个候选有三对胜出，只要某一对 P6 缺失率上升，仍然触发否决。以上数字仅为计算示例。

`blocked` 表示被约束拦截，`unverified` 表示没有足够有效配对，`paired` 表示存在可计算的对照。最后一种仍可能 `passed=false`。先看 `evidence`，再看增量，可以避免将内部占位数值解释成实测结果。

## 完整状态机与观察器边界

```mermaid
flowchart TD
    A[OBSERVE] --> B[CAUSAL_DIAGNOSE]
    B -->|外部扰动或稳定| A
    B --> C[SYNTHESIZE]
    C --> D[SHADOW_REPLAY]
    D -->|未通过或证据不足| A
    D -.完整状态机才继续.-> E[CANARY]
    E --> F[EVAL_DECIDE]
    F -->|证据仍不充分| E
    F -->|保留或回滚| A
    F --> G[META_EVOLVE]
    G --> A
    F -->|连续回滚| H[QUARANTINE]
```

常规维护观察器最多执行前四步。完整引擎还实现候选分配、顺序检验、回滚与算子调整。以下是 Python 参考实现的实验参数，不是对真实收益或统计显著性的承诺。

- **诊断**　先检查结构性扰动，再区分记忆参数漂移和行为策略问题。场域与场景决定比较范围。黑名单针对具体候选方向，不能用另一场景记录直接替代当前测量。
- **试验分配**　完整引擎使用 Thompson 抽样在基线和通过配对验证的候选中分配试验。抽样值不提供实际效果证据。
- **顺序检验**　目标变化 `δ = 0.06`，标准差参数 `σ = 0.14`，每次用 `δ / σ² × (候选收益 − 基线收益 − δ/2)` 累积对数似然比。默认上界 `ln(0.90/0.05) ≈ 2.890`，下界 `ln(0.10/0.95) ≈ −2.251`。达到上界还要满足最小样本数，未决可继续收集。
- **回滚与隔离**　顺序检验与硬性否决并行。参考实现还检查前缀稳定性、缓存、预测拟合、召回和技术卫生。多次连续回滚可进入隔离，周期到达时可重新评估算子。回放门槛与此处判定逻辑不可混为一组阈值。

## 最小回归集

从 Core 根目录执行。无需真实机器人或生产对话。

```sh
node --test packages/core/test/rsi-observer.test.ts packages/core/test/offline-regressions.test.ts
cd python
python -m unittest discover -s companion_lab/tests -p "test_living_cognitive_v3.py" -v
cd ..
```

记录有效用例数，避免把零用例当作通过。复现时说明测量来自真实交互、独立标注、模拟还是缺失。重要入口还包括 [RSI 总览](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#如何看懂-rsi-离线观察) 和[候选审核](./DEVELOPER_AND_BETA_GUIDE.md#候选审核接口)。
