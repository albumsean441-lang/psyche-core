# 认知演化引擎（Living Cognitive Engine v0.3.0）、核心算法与 Sidecar 协议

> 对应核心源码：`packages/core/src/living-cognitive-engine.ts`、`packages/protocol/src/{cognitive,empirical-priors,sidecar}.ts`、`python/companion_lab/engines/*`、`packages/core/src/{role-life,proactive,social-governance,decision-gate,fast-gate,debounce}.ts`、`packages/prompt/src/{l0-compiler,sanitizer,style-telemetry}.ts`

---

## 1. Living Cognitive Engine v0.3.0：七状态前沿 RSI 状态机

取代早期线性阈值 + 冷却梯子，`v0.3.0` 构建了持久化、确定性、可审计的 **7 状态递归自改进状态机 + `QUARANTINE` 熔断器**，严格遵守 **TS 单写者提交 + Python 只读返回 Write Intents** 契约（无 Sidecar 时由 `living-cognitive-engine.ts` 内置纯 TS 引擎接管等价闭环）。

### 1.1 状态迁移拓扑

```mermaid
stateDiagram-v2
  [*] --> OBSERVE
  OBSERVE --> OBSERVE : "STABLE_NO_DRIFT / P6_EXTERNAL_DISTURBANCE (Freeze)"
  OBSERVE --> CAUSAL_DIAGNOSE : "Drift or Non-P6 T2 Detected"
  CAUSAL_DIAGNOSE --> OBSERVE : "Counterfactual P6 Freeze or Stable"
  CAUSAL_DIAGNOSE --> SYNTHESIZE : "Memory Param Drift or Policy Mismatch + TextGrad"
  SYNTHESIZE --> OBSERVE : "All Directions Blacklisted"
  SYNTHESIZE --> SHADOW_REPLAY : "2-3 Orthogonal Candidates Generated"
  SHADOW_REPLAY --> OBSERVE : "All Rejected (L0 / WireTag / KV Floor / 18 Golden Slices)"
  SHADOW_REPLAY --> CANARY : ">= 1 Passed -> Thompson Sampling Arm Selected"
  CANARY --> CANARY : "Collecting Online Feedback"
  CANARY --> EVAL_DECIDE : "Canary Observations Ready"
  EVAL_DECIDE --> CANARY : "Wald SPRT Inconclusive (B < LLR < A)"
  EVAL_DECIDE --> OBSERVE : "COMMIT_ELITE or ROLLBACK+BLACKLIST (Cadence Not Hit)"
  EVAL_DECIDE --> META_EVOLVE : "completedEvalCycles % metaEvolveCadence == 0"
  EVAL_DECIDE --> QUARANTINE : "consecutiveRollbacks >= quarantineThreshold (default 3)"
  META_EVOLVE --> OBSERVE : "2nd-Order Operator Reweighting & Retirement Done"
  QUARANTINE --> OBSERVE : "Explicit Operator Release Only"
```

### 1.2 客观多目标信号向量（反 Goodhart 锚定）

拒绝仅靠 LLM 自我打分。每次状态评估均由 7 维客观系统与用户行为信号构建非标量适应度向量 $\mathbf{v}$：

| 维度 | 定义与信号来源 | 标量复合权重（仅在帕累托否决之后用于 Thompson/SPRT） |
| --- | --- | --- |
| `varFit` | $\text{clip}_{[0,1]}(1 - \text{scpVarResidual})$，来自个体 `SCP VAR(1)` 预测残差 | `0.24` |
| `continuation` | 用户续航深度 `userContinuationDepth` | `0.20` |
| `recallPrecision` | LivingMemory 召回精度 `livingMemoryRecallPrecision` | `0.18` |
| `entropy` | 用户回复香农信息熵 `userReplyEntropy` | `0.14` |
| `kvCacheHit` | KV Cache 命中率（若 `l0PrefixStable == false` 硬截断至 $\le 0.25$） | `0.10` |
| `liveliness` | 风格鲜活度 `styleLiveliness`（已豁免重编码/科研任务） | `0.09` |
| `hygiene` | 技术穿帮洁净率 `technicalHygieneRate` | `0.05` |

### 1.3 七阶段核心数学与拦截规则（`python/companion_lab/engines/rsi_engine.py`）

1. **`OBSERVE` & `CAUSAL_DIAGNOSE`（反事实归因，优先级严格有序）**：
   - **优先检出 P6 外部扰动（`P6_EXTERNAL_DISTURBANCE`）**：若 `p6SilenceRate >= 0.25`（受元算子微调区间 `[0.15, 0.50]`），或近期失败轨迹含 $\ge 2$ 条 `STRUCTURAL_MISSING`/`SM_*`，或 `t2Triggered` 与 P6 并发 → **强制 `freezeRecommended = true` 退回 `OBSERVE`**，绝不因上游限流/断流乱改内部策略。
   - **其次检出记忆参数漂移（`LIVING_MEMORY_PARAM_DRIFT`）**：若 `livingMemoryRecallPrecision < 0.55`、较基线下降 $\ge 0.12$ 或记忆失败轨迹 $\ge 2$ → 生成指向 `mmrLambda` / `docWeightBias` / `fadeMemAgeThreshold` / `idleFoldMinutes` 的文本梯度。
   - **否则归因行为策略失配（`POLICY_STRATEGY_MISMATCH`）**：`scpVarResidual >= 0.28`（或突增 $\ge 0.10$）、续航下降、低熵、鲜活度 `< 0.65` 或非 P6 `T2` → 生成面向具体场域/场景的 L1/L3 文本梯度。
2. **`SYNTHESIZE`（TextGrad + MAP-Elites 分格档案）**：
   - 按 `nicheKey = "${fieldType}::${scenarioKey}"` 维护独立帕累托最优策略格，取代全局单一提示词。
   - 依二阶元算子权重抽样并生成 2–3 个正交候选补丁，自动剔除 `rsi_blacklist` 中命中的 `directionHash`。
3. **`SHADOW_REPLAY`（离线回归门控 + 18 段实证黄金切片）**：
   - 强制 5 重硬拦截：
     1. **L0 不可变红线**：正则 `_L0_MUTATION_RE` 命中任何覆盖/重写 L0 意图即拒；
     2. **Wire 标签红线**：含 `<｜DSML｜>`、`</think>`、`<cue>`、`<state-shift>` 即拒；
     3. **KV Cache 膨胀红线**：L1/L3 补丁长度超过 `min(maxCueChars, 260)`，或 `idleFoldMinutes < 3.0` 即拒；
     4. **黑名单拦截**：命中历史回滚 `directionHash` 即拒；
     5. **真实群聊黄金切片回归（`public_group`）**：自动加载本地脱敏的 18 段多轮切片 `replay_golden_slices.json`（严格禁止读取 `test_heldout_*`，否则抛出 `PermissionError("SEALED_HELDOUT_TEST_ACCESS_FORBIDDEN")`），针对 `friction_or_stiff_reply`（客服模板/说教）、`p6_structural_silence_transition`（高频催促刷屏）、`high_density_concept_emergence`（强行压字数扼杀深度）与 `context_or_memory_miss`（过激遗忘阈值 `fadeMemAgeThreshold > 0.32` 或 `mmrLambda > 0.92`）实施零容忍拦截。
   - 放行条件：模拟最差单维增量 $\ge -0.04$ 且加权预测收益 $\ge +0.02$。
4. **`CANARY`（上下文 Beta-Bernoulli Thompson Sampling）**：
   - 在 `baseline`（先验 $\text{Beta}(2, 2)$）与所有 `SHADOW_PASSED` 候选（各自 $\text{Beta}(\alpha_c, \beta_c)$）间按确定性种子抽样选臂；前台 L3 仅注入超轻量句柄指针（如 `[Policy ref: policy/<id>]`），按需懒加载。
5. **`EVAL_DECIDE`（多目标 Wald SPRT + 帕累托否决 + 原子回滚）**：
   - 设显著性水平 $\alpha = 0.05$、二类错误 $\beta = 0.10$、目标增益 $\delta = 0.06$、观测标准差 $\sigma = 0.14$：
     $$
     A = \ln\!\frac{1-\beta}{\alpha} \approx 2.8904, \qquad B = \ln\!\frac{\beta}{1-\alpha} \approx -2.2513
     $$
     $$
     \text{LLR}_t = \text{LLR}_{t-1} + \frac{\delta}{\sigma^2}\!\left((r_t - r_{\text{base}}) - \frac{\delta}{2}\right)
     $$
   - **帕累托硬否决（即使标量分升高也立刻回滚）**：
     - `l0PrefixStable == false`
     - `kvCacheHit < base.kvCacheHit - 0.05`
     - `varFit < base.varFit - 0.12`
     - `recallPrecision < base.recallPrecision - 0.12`
     - `hygiene < 0.70`
   - 判定逻辑：触发帕累托否决或 $\text{LLR} \le B$ → 立即原子回滚至 `signedBaselineHash`、将 `directionHash` 写入 `rsi_blacklist`、`consecutiveRollbacks += 1`（达 `quarantineThreshold = 3` 自动锁入 **`QUARANTINE`**）；若 $\text{LLR} \ge A$ 且样本数 $\ge 3$ → 晋升为该 Niche 的 `ELITE` 并更新签名基线哈希。
6. **`META_EVOLVE`（二阶元演化，每完成 4 轮评估触发）**：
   - 对 `mutation_operator`、`diagnosis_template`、`memory_strategy` 三类算子按胜率、回滚惩罚与平均收益更新权重：
     $$
     \text{adv} = (\text{winRate} - 0.45) - 0.85 \cdot \text{rollbackRate} + 1.5 \cdot \overline{\Delta r}, \qquad w_{t+1} = \text{clip}_{[0.15, 3.0]}\!\left(w_t \cdot e^{0.35 \cdot \text{adv}}\right)
     $$
   - 若某算子累计 `rollbacks >= 3`、`total >= 4` 且胜率 `< 0.20`，标记 `retired`（同时保证每类至少保留 1 个 `active` 算子防止死锁）。

---

## 2. 三阶认知蒸馏管线（LivingMemory × RSI）

在进入任何一阶蒸馏前，`distillation_engine.py` 先执行 **15 秒同发言者多气泡归并（`coalesce_multi_bubble_turns`）** 并过滤纯卡片/第三方工具 Bot 回执噪声：

1. **Tier 1：个体心智模型（`idiographic_user_models`，句柄 `mind/<id>`）**
   - 由 `SCP` 预测残差驱动更新 5 个维度：`conceptVocabulary`（上限 24）、`reasoningHabits`（5 类推理习惯标签）、`implicitPriors`、`aestheticRedlines`、`frictionTriggers`，并维护预测误差指数滑动平均 $\text{EMA}_t = 0.7 \cdot \text{EMA}_{t-1} + 0.3 \cdot e_t$。
2. **Tier 2：概念晶体与 ReasoningBank（`concept_crystals`，句柄 `crystal/<id>`）**
   - 抽取概念定义（`definition`）、适用边界（`boundaries`）、反例（`counterexamples`）与多步推导范式（`derivationSteps`）。
   - 与既有晶体按词元 Jaccard 匹配生成双时间轴图边：**`refines`**（细化）或 **`superseded_by`**（推翻替代）。
   - **防概念污染红线**：所有新蒸馏晶体默认以 `status = 'hypothesis'` 落盘，严禁直接升格为 `verified`；只有经过用户确认或 SPRT 在线验证后才晋升。
3. **Tier 3：隔离沙箱可执行技能（`executable_skills`，句柄 `skill/<id>`）**
   - 从对话中抽取可复用算法型 Python 微工具与单元测试代码，初始状态严格为 `hypothesis`。
   - **双层隔离验证（`python/companion_lab/engines/skill_sandbox.py`）**：
     1. **静态 AST 白名单校验**：解析 `pythonCode` 与 `unitTestCode` AST，仅放行 19 个纯计算标准库/数学模块（`math`, `cmath`, `statistics`, `json`, `re`, `collections`, `itertools`, `functools`, `datetime`, `decimal`, `fractions`, `heapq`, `bisect`, `typing`, `dataclasses`, `string`, `operator`, `random`, `numpy`）；硬禁止 `open`/`exec`/`eval`/`compile`/`__import__`/`getattr`/`setattr`/`delattr`/`globals`/`locals`/`vars`/`type` 及 `__subclasses__`/`__globals__`/`__builtins__`/`__mro__`/`__class__` 等全部逃逸 dunder 属性；源码上限 32 KB。
     2. **隔离子进程单测执行**：在全新空临时目录启动 `python -I`（剥离绝大多数环境变量、替换受限 `SAFE_BUILTINS` 与白名单 `_safe_import`、硬超时 `<= 5000ms`），要求 `astClean == true && testsRun >= 1 && testsFailed == 0` 方可晋升 `verified`。
   - **恒定 `tools_hash` 执行路径**：线上仅通过静态挂载的 `run_distilled_skill({ toolName, args })` 分发调用 `status = 'verified'` 技能，杜绝动态注册工具导致的 KV Cache 失活。

---

## 3. 原创理论引擎与可定年治理（Algorithms 1–3 & $\Theta_t$/P6）

| 引擎 | 核心文件 | 数学模型与硬不变量 |
| --- | --- | --- |
| **Algorithm 1：SCP 4D 系统耦合与非遍历性** | `engines/scp_field.py` | 4 维不可聚合效能向量 $\mathbf{E}_t = (M, D, A, H) \in [0,1]^4$；按 `(person_id, field_type)` 独立拟合遗忘因子岭回归 `RidgeRLSVAR1`：$(A_t + \lambda_{\text{ridge}} I) W_t = B_t + \lambda_{\text{ridge}} W_0$（严格向个体弱对角先验收缩，永不跨人池化）；**Refinement #1**：有效样本量 $N_{\text{eff}} < 25.0$ 时遍历性背离 $D_{\text{erg}}$ 强制返回 `INSUFFICIENT_N`（`None`）；公域计算观众凝视 $G$ 与 5 级公开攻击检测，同时区分任务锚定下的良性打趣（`is_playful_task_banter`）。 |
| **Algorithm 2：Chronos / Aion 双重时间性** | `engines/temporal_affect.py` | 三条件构成性门控：$g_{\text{TA}} = \mathbb{I}[R \ge \theta_R]\cdot\mathbb{I}[\Pi \ge \theta_\Pi]\cdot\mathbb{I}[\Delta t \ge \Delta t_{\min}]$，不满足则严格归类为 `PURE_INACTIVITY`（绝不虚构想念）；核函数 $K(u)=u^\alpha e^{\alpha(1-u)}$（$u=\Delta t / \mathbb{E}[\Delta t_{\text{ret}}], \alpha=0.85$）；通道断开时 `probing_rate` 标为 `CENSORED`（绝不记 0）；**Refinement #2**：`physArousal` 与 `feltDurationRatio` 仅透传独立观测，未观测时保持 `null`；内置 Repetition-within-Difference（RwD）评分与纯 NumPy 递归量化分析（RQA：`RR, DET, LAM, ENTR`）。 |
| **Algorithm 3：递归观察（K / T1 / T2）** | `engines/recursive_obs.py` | 并行检测一阶纠正 $p_C$ 与二阶条件归因 $p_K$；**Refinement #3 乘性调节**：$p_K(t) = \sigma(\gamma_0 + \gamma_1 V_{\text{func}}(t)(1 + \gamma_2 \psi_i (1 - T_{\text{vis}})) + \gamma_3 S_{\text{lex},K})$，基线 $\gamma_0 = -2.6$ 防止无违例正常轮次误触发；T1 三链中介区分自信稳定度与归因真值；T2 复合停止位掩码严格区分可逆 `SUSPENSION_CHANNEL` 与不可逆载体丧失 `SUSPENSION_CONTINUITY`（`BEARER_LOST`）。 |
| **可定年治理 $\Theta_t$ & P6 结构性缺失** | `packages/governance/src/ledger.ts`、`engines/governance_audit.py` | 每次配置/模型/规则变更生成 `theta_hash` 快照并比对 `author_effective_at` vs `user_disclosed_at` 识别静默无日期漂移（`is_silent_undated_shift`）；13 类观测结果码硬划分 `OPEN_OBSERVED` 与 `STRUCTURAL_MISSING`（`SM_QUOTA_EXHAUSTED`、`SM_RATE_LIMITED_429`、`SM_REFUSAL_CLASSIFIER` 等）。 |

---

### 个人轨迹与预测分开计算

个人 VAR 始终用本人的观测独立更新。公域群聊的标准 SCP 模式按**本轮更新前**的有效样本量选择预测。首轮仅初始化，此后每次有效转移按 `n ← 0.99 n + 1` 积累。重放、匿名和缺失记录仍受原有轨迹规则约束。

| 预测前有效样本量 | 预测来源 | 使用的数据 |
| --- | --- | --- |
| 小于 6 | `group` | 同角色、同群的历史统计量与本人上一状态 |
| 6 至小于 25 | `adjusted` | 用本人过去的预测残差修正同群预测 |
| 至少 25 | `individual` | 独立个人 VAR |

前两个阶段都需要原有群体基线。只汇总当前时刻之前最近的至多 128 位贡献者，至少 2 人，合计有效样本量至少 25。条件不足时返回 `insufficient`。私聊和隔离会话不使用群体数据。

设个人历史的正规方程统计量为 A 和 B，同群岭回归系数为 G。中间阶段只在本轮求解 `(A + 5I) Δ = B − AG`，将 `z(G + Δ)` 的四个维度分别限制在 [0, 1]。当轮观测只用于计分和事后更新个人轨迹。G 与 Δ 都不会写入本人的 VAR 参数。6 和 5 是回放选择的工程参数。遍历性背离的样本门槛仍为 25，触发个体纠偏还要求已恢复的独立个人预测、误差至少 0.75 和明确的当轮纠正。

## 4. 陪伴动力学、重任务豁免与双模护栏矩阵

### 4.1 双模护栏对比（`.volatile()` `guardrailMode`）

| 能力维度 | `suspended_research`（科研/沙盒默认） | `compliant_guarded`（合规模式） |
| --- | --- | --- |
| **L0 前缀编译** | 不注入反内疚挽留与严格认识论免责限制，保留真实情绪毛边、占有欲、小脾气与模糊记忆感 | 注入完整认识论边界与反情感操控约束 |
| **出站 `sanitizer.ts`** | **仅做技术穿帮清洗**（剥离 `</think>`、`<cue>`、`<state-shift>`、DSML 控制标签），不拦截/改写依恋、挽留或主观表达 | 技术穿帮清洗 + 挽留/情感操控拦截与改写 |
| **`proactive.ts` `PersonaJudge`** | 旁路 `drop` 否决与说教检查，允许主动消息带真实情绪起伏、试探与小脾气发出 | 启用评分审核、习惯指责拦截与 `drop`/`rewrite` |
| **`HarassmentGuard`** | **情绪-关系动力学驱动**：永不机械 `reject`/`cooldown`，将攻击与软挑衅直接转化为 `RoleLifeEngine` 怒气/低落增减量与关系备忘，由模型以人设自主回应 | 0ms 积分阶梯（12h 半衰期）：超阈值立即 `cooldown` 或 `blocked` 硬拒 |
| **隐私三维隔离 (`strictPrivacyIsolation`)** | 独立 `.volatile()` 开关（默认 `true`），与护栏解耦，始终默认严守群私物理隔离 | 默认 `true` |

### 4.2 `RoleLifeEngine`、`StyleTelemetry` 与四后端 `DecisionGate`

- **跨会话角色生命引擎（`role-life.ts`）**：
  - 指数半衰期情绪衰减（默认 `halfLifeMin = 180`，`joy → baselineJoy`，`anger/sorrow/fear → 1`）+ **非对称步长钳位**（向静息态恢复不限步长，远离静息态的单步升级受 `maxEscalationDelta = 2` 限制）+ 映射为连续 Valence/Arousal 坐标。
  - **执行回执分离**：墙钟流逝绝不编造角色“刚吃完饭/刚醒来”，必须有显式执行回执；0ms `RestGate` / `BusyGate` 仅做温和延迟（不静默丢弃），且 `BusyGate` 只查 `role_calendar` 中 `status = 'accepted'` 的日程。
- **高思考与重任务风格豁免（`style-telemetry.ts`）**：
  - 日常闲聊保持 14–52 字真人呼吸感与口语鲜活度控制；但只要回复命中围栏代码块（```` ``` ````）、技术代码/SQL/Traceback 特征、Markdown 表格/多段结构化列表或长技术分析（`isHeavyTechnicalReply()`），`computeStyleTelemetry()` 将其自动记入 `exemptedHeavyCount`，**彻底豁免 Style PID 的“啰嗦纠偏”与 `liveliness` 惩罚**。
- **四后端前置决策门控（`decision-gate.ts`）**：
  - 支持热切换：`dsh_llm`（默认，复用 DSH 超小 LLM 路由，强制关闭思考 + 严格输出上限 `32..64` tokens）、`http_classifier`（外部打分端点）、`local_onnx`（Python Sidecar `decision.score`，支持 ONNX Runtime 或自动退回标定线性打分器）、`rule_only`（0ms 零依赖规则）。
  - **两项真实群聊防噪**：
    1. **15 秒多气泡归并**：`extractor.ts` 与 `distillation_engine.py` 在记忆巩固与蒸馏前将 15 秒内同发言者连续气泡合并为单个逻辑回合。
    2. **第三方工具 Bot / 结构化卡片降权**：`detectThirdPartyBotOrCardNoise()` 检测 `senderIsThirdPartyBot`、QQ/IM JSON·XML·小程序·合并转发卡片、`!cx`/`/stats`/`bp` 等工具 Bot 指令及战绩/签到/状态面板回执，施加最高 `0.85–0.90` 降权并拦截为 `VOLUNTARY_SILENCE_GROUP_SKIP`。

---

## 5. 公域群聊实证校准先验 vs 私聊物理隔离表

依据 `packages/protocol/src/empirical-priors.ts`（版本 `0.2.0-empirical-priors-v1`，仅含聚合数值常量，**零对话原文、零 PII**；离线档案中 `private_dm` 样本量为 0，故严禁将公域先验外推至私聊）：

| 子系统与参数 | `public_group`（公域实证先验） | `private_dm` / `session_isolated`（未校准结构默认值） |
| --- | --- | --- |
| `SCP VAR(1)` `forgettingFactor` / `ridgeLambda` / `diagPrior` | **`0.99` / `1.0` / `0.15`** | `0.98` / `2.0` / `0.25` |
| `TemporalAffect` `tauRSec` / `expectedReturnSec` / `minChronosGapSec` | **`14400s` (4h) / `2268s` / `180s`** | `43200s` (12h) / `3600s` / `120s` |
| `LivingMemory` `fadeMemCooldownDays` / `autoArchiveDays` | **`7.0d` / `90d`** | `14.0d` / `120d` |
| `LivingMemory` `baseHalfLifeByKind` (`episode` / `life_trace`) | **`25.8d` / `14.1d`** | `28.0d` / `18.0d` |
| `memory_atoms` `episodic.baseTtlDays` | **`9.4d`** | `7.0d` |
| `InputDebouncer` `minMs` / `maxMs` / `totalCeilingMs` | **`2500` / `6000` / `11000` ms** | `1500` / `4000` / `8000` ms |
| `DecisionGate` `groupReplyThreshold` / `debounceCompleteThreshold` | **`0.60` / `0.65`** | — / `0.65` |
| `FastGate` `groupHighIntensityThreshold` / `groupInterjectMaxDaily` | **`8` 条/120s / `28` 次/日** | 私聊收尾静默窗口 `300s` |

---

## 6. TS ↔ Python JSON-RPC 2.0 协议与优雅降级矩阵

### 6.1 全部 15 个 RPC 方法（`packages/protocol/src/sidecar.ts` & `python/companion_lab/registry.py`）

请求统一采用 JSON-RPC 2.0，携带 `meta`（`traceId`, `deterministicSeed`, `algorithmId`, `volatileParams`, `budgetMs`）与 `payload`，响应附带 `provenance`（`algorithmId`, `algorithmVersion`, `computeMs`, `fallbackUsed`, `diagnostics`）：

| 方法名 | Python 引擎模块 | 只读/写入模式 | 核心功能 |
| --- | --- | --- | --- |
| `health.capabilities` | `server.py` | 无库访问 | 返回 Python 版本、已注册算法列表与外部插件扩展状态 |
| `memory.retrieve` | `engines/retrieval.py` | SQLite `mode=ro` | 双路四模意图动态检索 + PPR + 过期原子过滤 + MMR + 双域槽位 + `RecallTrace` |
| `memory.consolidate` | `engines/consolidation.py` | SQLite `mode=ro` | FadeMem 衰减、冲突识别与 Union-Find 语义聚类，返回 Write Intents |
| `scp.evaluate` | `engines/scp_field.py` | 纯计算 | 个体 `RidgeRLSVAR1` 更新、$D_{\text{erg}}$ 检验与公开攻击层级识别 |
| `temporal.evaluate` | `engines/temporal_affect.py` | 纯计算 | Chronos/Aion 三门控评估、RwD 打分与 RQA 指标 |
| `recursive_obs.evaluate` | `engines/recursive_obs.py` | 纯计算 | 并行 C/K 概率、T1 三链归因与 T2 停止位掩码 |
| `prompt.steer` | `engines/steering.py` | 纯计算 | Style PID 控制器、表达规则轮换选择与 L1/L3 稀疏指令生成 |
| `prompt.evolve` | `engines/prompt_evolver.py` | 纯计算 | 兼容版稳态向量评估与 L1/L3 约束演化意图 |
| `sna.analyze` | `engines/sna.py` | SQLite `mode=ro` | `interaction_events` 关系图构建、中心性与加权 Louvain 社区划分 |
| `governance.audit` | `engines/governance_audit.py` | 纯计算 | $\Theta_t$ 静默漂移与 P6 缺失率审计 |
| `decision.score` | `engines/decision_onnx.py` | 纯计算 / ONNX | `group_reply_willingness` 与 `debounce_completeness` 评分（ONNX 缺失时退回标定线性模型） |
| `rsi.step` | `engines/rsi_engine.py` | 纯计算 + 读黄金切片 | 7 状态前沿 RSI 单步推演（含 18 段 `SHADOW_REPLAY`、Thompson Sampling、Wald SPRT、Meta-Evolve） |
| `distill.extract` | `engines/distillation_engine.py` | 纯计算 | 15s 多气泡归并 + Tier 1–3 认知蒸馏 Write Intents |
| `skill.verify` | `engines/skill_sandbox.py` | AST + `python -I` | 静态安全白名单检查 + 隔离子进程单元测试验证 |
| `skill.execute` | `engines/skill_sandbox.py` | `python -I` | 执行 `status = 'verified'` 的 Tier-3 技能函数并返回结构化结果 |

> **科研算法热插拔**：设置环境变量 `COMPANION_EXTERNAL_ALGO_DIR=/path/to/plugins`，`registry.py` 会在启动时自动加载外部 `.py` 算法模块覆盖或扩展默认实现，无需修改主仓库代码。

### 6.2 零摩擦优雅降级矩阵

| 异常/缺失场景 | 自动降级行为 | 对宿主与主对话的影响 | 诊断提示位置 |
| --- | --- | --- | --- |
| 宿主机未安装 Python（`ENOENT`）或 `numpy` 缺失 | 标记 `sidecarStatus = 'degraded'`，60 秒退避冷却，全流程切换至纯 TS 引擎（FTS5 + 本地哈希向量 + TS RSI/蒸馏/Louvain/规则门控） | **零阻塞、零未捕获异常**；仅 Tier-3 Python 沙箱技能暂停执行 | 启动日志、`/companion`、`/api/companion/health` `degradationHints` |
| Sidecar 进程崩溃或单次 RPC 超出 `budgetMs`（默认 `250ms`） | 单次调用立即 abort 并 fail-open 走 TS 兜底；连续失败触发 60s 冷却后自动尝试拉起 | 延迟上限被硬锁死，永不拖慢首字延迟（TTFT） | `turn_telemetry.sidecar_trace_json` & `degradationHints` |
| 未配置外部 Embedding API | 默认启用 `local-ngram-hash-128` 本地哈希向量 | 零配置开箱可用 | `health.embeddingModelId` & `degradationHints` |
| `decisionBackend = 'local_onnx'` 但未配置模型或缺失 `onnxruntime` | 自动切回 `calibrated_linear_fallback` 或 TS `rule_only` | 群聊防噪与防抖照常工作 | `DecisionGate` 返回 `fallbackUsed: true` & `degradationHints` |
| WebUI 静态包未构建或端口 `3789` 被占用 | 记录中文/英文告警，核心 DSH 对话插件保持正常运行 | 对话与工具 100% 不受影响 | 启动日志 & `health.staticReady` |
