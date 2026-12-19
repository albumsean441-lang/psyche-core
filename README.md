<h1 align="center">
  <img src="./docs/media/psychecore.webp" alt="PsycheCore · 普赛珂" width="100%">
</h1>

<p align="center">
  <strong>记得谁说过什么，也知道何时该安静。</strong>
</p>

<p align="center">
  <a href="./CHANGELOG.md"><img src="./docs/media/release.svg" alt="v0.8.0 · Developer Beta" height="26"></a>
  <a href="./package.json"><img src="./docs/media/runtime.svg" alt="Node.js 24+" height="26"></a>
  <a href="./LICENSE"><img src="./docs/media/license.svg" alt="AGPL-3.0-only" height="26"></a>
</p>

<p align="center">
  <a href="#快速开始"><strong>安装</strong></a> ·
  <a href="#一句我回来了">示例</a> ·
  <a href="#控制台">控制台</a> ·
  <a href="#技术文档">文档</a> ·
  <a href="https://github.com/albumsean441-lang/psyche-dsh-im">QQ 接入</a>
</p>

**PsycheCore** 是面向 DeepSeek Harness（DSH）的陪伴式智能体架构实验。它把长期记忆、群聊决策和反馈学习接入同一场对话。你可以追溯一条记忆的出处，查看它为什么被召回，以及回复是否送达。

**0.8.0** 新增[运行观察与候选审核](#运行观察与候选审核)。配合 **Psyche DSH IM 0.5.0**，群友中途插话时，普赛珂会区分群级记录和个人反馈。主动联系、技能蒸馏和策略演化默认停留在观察阶段。[查看本次更新](./CHANGELOG.md)

## 快速开始

插件包名为 `dsh-companion-lab`。兼容 DSH 0.2 系列，并从 `0.3.0-rc.2` 起适配 0.3.0。使用该候选版时，Node.js 需满足 `^24.22.3 || >=26.13.1`。完整版本范围见 [package.json](./package.json)。

> [!NOTE]
> 当前为开发者内测版。[安装补丁](./cordis.patch.yml)会停用根级的 `compaction-basic` 和 `command-compact`，由 PsycheCore 接管上下文折叠。初次体验建议使用独立的 `DSH_HOME`。

```sh
dsh plugin --profile web add github:albumsean441-lang/psyche-core
dsh --profile web
```

打开 [本地控制台](http://127.0.0.1:3789) 查看运行状态，或在会话中输入 `/companion` 检查已启用的能力。用 `/context` 查看当前对话的上下文预算。

<details>
<summary><strong>接入 QQ 群聊与私聊</strong>　·　Psyche DSH IM</summary>

在同一个 DSH 配置中安装 [Psyche DSH IM](https://github.com/albumsean441-lang/psyche-dsh-im)，推荐搭配 **IM 0.5.0**。重新启动宿主后，在 IM 面板连接机器人。

```sh
dsh plugin --profile web add github:albumsean441-lang/psyche-dsh-im
dsh --profile web
```

IM 处理 QQ 消息、图片、引用与分段投送。Core 决定是否接话、召回哪些记忆，并根据实际回执更新插话额度。两者通过 [Companion Bridge v1](./docs/COMPANION_BRIDGE_CONTRACT_V1.md) 连接。

</details>

<details>
<summary><strong>启用 Python 算法</strong>　·　个人轨迹、时间与递归观察</summary>

使用 Python 3.10 或以上版本，在对应环境中安装 NumPy，然后启动 DSH。

```sh
python -m pip install numpy
```

可用 `COMPANION_PYTHON_BIN` 指定解释器。打开[健康检查](http://127.0.0.1:3789/api/companion/health)，查看 `sidecarReady` 与 `degradationHints`。Python 不可用时，宿主仍可使用 TypeScript 提供的基础功能。

</details>

<details>
<summary><strong>使用隔离环境、检查配置或卸载</strong></summary>

在安装前为当前终端设置单独的工作目录。后续安装和启动命令在同一个终端运行。

**macOS / Linux**

```sh
export DSH_HOME="$(mktemp -d)"
```

**Windows PowerShell**

```powershell
$env:DSH_HOME = Join-Path $env:TEMP ("psyche-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $env:DSH_HOME | Out-Null
```

使用 `dsh --profile web --dump-config` 检查合并后的配置。退出宿主后，可用 `dsh plugin --profile web remove dsh-companion-lab` 卸载插件。请单独保管数据库和备份。

</details>

<details>
<summary><strong>从旧版升级或回退</strong>　·　Core 0.8.0 与 IM 0.5.0</summary>

1. 停止宿主写入，备份 DSH 配置、Core 数据库和 IM 数据目录，保留原版本安装包。若 SQLite 仍有 WAL 文件，请使用一致性备份或将数据库及其配套文件一并保存。
2. 建议先用隔离副本试装。Core 从 0.7.0 升级后仍为 Schema v10，首次启动会补建候选、观察状态及任务用量表。接入 QQ 时同步更新 IM，并检查群聊、工具和模型的现有授权。
3. 重启后用 `/companion` 检查状态，在「运行观察与候选审核」查看对应范围。试运行可用于核对配置，完整投递统计需要真实回执。
4. 如需回退，停止宿主，另存升级后产生的数据，再恢复原版本插件、对应的配置和同一时间点的备份。回退到备份时间点会丢失其后的变更。

</details>

## 一句「我回来了」

<picture>
  <source media="(max-width: 640px)" srcset="./docs/media/return-mobile.svg">
  <img src="./docs/media/return.svg" width="100%" alt="群聊示例。20:10 阿澄说待会回来继续看星图，20:26 小夏说这里下雨了，20:45 阿澄回来想接着聊。">
</picture>

阿澄回来时，群里安静了 **19 分钟**。距离阿澄上次直接找普赛珂，已经过去了 **35 分钟**。

- **分清发言人**　小夏在 20:26 说的话会更新群里的时间记录。阿澄的回访间隔仍从 20:10 算起。
- **接续话题**　阿澄先前说过「待会回来」，这次又说「接着讲」。满足时间条件时，系统会提示模型接续话题。星图的细节仍需从可见的对话或记忆里找到。
- **核对结果**　控制台分别记录时间条件是否满足、续聊提示是否进入上下文，以及回复有没有送达。

<details>
<summary><strong>这段虚构对话背后的算法</strong>　·　回访预期与个人预测</summary>

回访时间和对话预测各有一套历史记录。

- **回访预期**　每位发言人初始的预期间隔为一小时。两次直接互动至少相隔五分钟才算一次有效间隔。积累五次后，系统就会根据最近最多十二次有效间隔的中位数调整预期。群里的普通发言不会消耗这份预期。
- **SCP 预测**　首轮只建立状态。个人有效样本量低于 6 时，使用同一角色在同群的共享预测。达到 6 后，先用本人过去的偏差修正群体预测。达到 25 后，使用独立个人预测。前两个阶段都要求群内至少两位贡献者、合计有效样本量达到 25，否则显示「样本不足」。个人轨迹从第一轮起独立积累。误差衡量对话特征与预测的偏离，无法单独说明发言人是否满意。
- **预测核验**　用上一轮的反馈极性预测当前轮。6 到 25 之间还会额外记录平滑加权的误差，供离线比较。计算个人与群体的差异 `D_erg` 时排除本人，其他成员的有效观测不足或协方差不稳定时保留缺失原因。

实现见[交互轨迹](./packages/core/src/interaction-observations.ts)与 [SCP 引擎](./python/companion_lab/engines/scp_field.py)。

</details>

<details>
<summary><strong>让普赛珂先安静一会，或告诉她你的偏好</strong></summary>

在群里直接 @ 普赛珂说「先别插话」，默认暂停 10 分钟。发起人可以直接 @ 她说「恢复聊天」。各群独立计时。

她也能识别「以后回复简短一点」这样的明确偏好。默认只记候选，观察记录不会生成长期习惯提示。群聊节奏也只做统计，输入 `/companion` 可查看当前群的观察次数。详见 [0.4.0 更新说明](./CHANGELOG.md)。

</details>

## 群里常说的词

群友说「猫猫车」时，普赛珂会先从本群的释义、简称和上下文中找规律。两位不同成员给出一致的解释后，下次聊到这个词，模型就能参考这层意思。出现分歧时，暂时搁置有争议的解释。词义只在原角色和原群生效，不能改变权限或人格。

在 DSH 的 PsycheCore 设置中选择「本群用语学习」或直接配置 `fastGate.groupGlossaryMode`。

| 模式 | 行为 |
| --- | --- |
| `ask`（默认） | 每 15 天合并清理。每轮最多为两个低置信度的词提供提问机会，间隔至少一小时 |
| `observe` | 仅在本地整理，不向群里提问，也不把释义加入回复 |
| `off` | 暂停收集、整理和使用，保留已有数据 |

只有 IM 0.2.0 及以上确认允许插话、同步启用且处于真实投递模式时，才可能主动询问。候选词需要至少两人用过、出现至少三次，并再次出现在对话中。静默、冷却、插话额度和决策模型仍有效。清理任务本身不会向 QQ 发消息。习惯和节奏仍默认只观察。

同源接口在新版 DSH 使用宿主已认证的访问者。旧版通过 `connection.admit` 或 `connection.requestRejection` 核验请求。宿主未提供准入服务时返回 503。独立的本地 API 仍使用原有认证配置。

## 运行观察与候选审核

打开 **DSH 设置 → 陪伴引擎 → 常规 → 运行观察与候选审核**，点击「查看」，按角色和会话范围切换。

| 想确认什么 | 在哪里看 |
| --- | --- |
| 回复是否送达，用了多少 token | 查看近 24 小时的生成和回执统计，展开角色任务用量。供应商上报与估算分开记录 |
| 系统准备联系谁、学到了什么 | 展开主动联系、关系约定、个人模型、概念、技能或 RSI 候选，可标记已阅或删除 |
| 哪些设置会跨会话生效 | 切到角色自身范围 `role_self` 查看治理快照和角色日程。日程对该角色的所有会话生效 |

**标记已阅只记录审阅时间。** 不会发送消息、注册技能或切换策略。候选可能包含对话片段，按 30 天保留期清理。请限制管理界面的访问权限，并避免在角色公共日程填写个人信息。群内用语提问、表达试用和工具权限仍由各自的开关控制。

## 控制台

从一条回复往回查，可以看到哪些记忆进入了上下文、哪些内容占用了预算，也可以逐条裁决相互矛盾的记录。

[![控制台演示，查看上下文分层、缓存命中与压缩账本](./docs/media/context.png)](./docs/media/context.png)

<p align="center"><sub>截图使用内置演示数据。点击图片查看原图。</sub></p>

<details>
<summary><strong>查看记忆裁决和群聊关系图</strong>　·　另两张截图</summary>

**活记忆与冲突裁决**　按角色、受众和可见范围筛选记忆，比较新旧记录，核对事实、计划与推断。

[![演示数据下的记忆列表与新旧记忆裁决队列](./docs/media/memory.png)](./docs/media/memory.png)

**社交场域与运行参数**　对照群聊关系图与成员互动指标，观察不同发言人的参与情况。

[![演示数据下的群聊互动拓扑与成员指标](./docs/media/social.png)](./docs/media/social.png)

</details>

## 技术文档

TypeScript 负责写入 SQLite。可选的 Python 辅助进程执行算法计算，返回结果或写入建议。当前数据库为 **Schema v10**，部分设计文档仍描述早期版本，版本差异见[更新记录](./CHANGELOG.md)。

| 想了解什么 | 从哪里读起 |
| --- | --- |
| 一条消息如何经过宿主、决策、召回与回复 | [系统架构与时序图](./docs/ARCHITECTURE.md) |
| 记忆如何保留来源、衰减、合并和撤回 | [数据模型与 LivingMemory](./docs/DATA_MODEL_AND_MEMORY.md) · [当前表结构](./packages/storage/src/schema.ts) |
| 何时使用群内共享预测，何时切换到个人模型 | [SCP 算法](./python/companion_lab/engines/scp_field.py) · [轨迹与回访间隔](./packages/core/src/interaction-observations.ts) |
| 时间、递归观察与策略演化如何参与实验 | [认知引擎与算法](./docs/COGNITIVE_ENGINE_AND_ALGORITHMS.md) · [提示生成](./python/companion_lab/engines/steering.py) |
| 怎么接入其他消息渠道，区分生成和送达 | [桥接契约](./docs/COMPANION_BRIDGE_CONTRACT_V1.md) · [插话反馈](./packages/core/src/fast-gate.ts) |
| 怎样构建、调试和检查 API | [开发者指南](./docs/DEVELOPER_AND_BETA_GUIDE.md) · [全部文档](./docs/README.md) |

<details>
<summary><strong>研究功能与默认运行方式</strong>　·　记忆、递归观察与策略演化</summary>

- **LivingMemory v2**　全文索引和向量检索为召回提供候选。Python [检索引擎](./python/companion_lab/engines/retrieval.py)用最大边际相关性（MMR）来减少重复，让相近的记忆给其他线索留出上下文空间。
- **递归观察**　当对话里出现「你怎么又忘了」这样的话，[观察模块](./python/companion_lab/engines/recursive_obs.py)会结合延迟、投递中断等信号，估计用户是否在追问系统的行为。
- **策略演化**　[认知引擎](./packages/core/src/living-cognitive-engine.ts)包含递归自改进（RSI）与三阶段蒸馏。默认的 `observe` 模式下，折叠会话时可以按发言人[试算蒸馏](./packages/core/src/plugin.ts)，保留摘要和待审候选。单次高预测误差不会作为用户不满的证据。

</details>

### 如何看懂 RSI 离线观察

在 `observe` 模式下，IM 会话空闲后，打开演化监控台的最近周期，或在对应会话查看 `/companion`。完整统计也可从已认证的 `/api/companion/rsi/state` 的 `observations` 字段读取。

1. [观察器](./packages/core/src/rsi-observer.ts) 按角色和受众匹配生成记录与完整送达回执，剔除中断、重复、无法对应和多人归属不清的记录。最近最多取 12 轮，至少 6 轮才开始诊断。若有更早的独立窗口，可用于比较基线。
2. 最新三分之一留给回放。诊断使用其余轮次的预测误差、参与深度和文本多样性等信号。指标样本少于 3 次则标记为缺失，缺少标注时不推断记忆召回精度。模拟器需要完整输入，缺失位置在模拟时使用中性参考值。
3. 检出偏移且至少有 2 轮可用留出样本时生成候选。观察器在独立内存库中运行，默认复用相同窗口的结果，不重新调用模型。留出统计描述原有策略的表现，缺少对照时，候选显示为待验证，预计增益留空。
4. 本地开发者可通过 `observeRsi` 的 `evaluateOffline` 回调提供同一留出样本在原策略和候选策略下的独立测量。评估会核对作用域、窗口、完整候选和留出点，至少需要 3 对有效结果。通过离线评估也不会自动在线上试用。

### 让角色学习一个群的说话方式

在 **DSH 设置 → 陪伴引擎 → 常规 → 群聊表达学习** 选择已经绑定 Core 的 QQ 群，点「开启本群学习」。操作立即生效。默认关闭，仅从开启后的新消息学习。可以暂停、停用某个表达，或关闭并清除该群的学习记录。

比如不同群友常在分享好消息时用叠词开场，角色也可以在下次庆祝时试试这种节奏，用自己的话接下去。系统从有限的句式、停顿、转折和语气词中归纳本群的情境偏好，不训练模型权重。表达学习表保存分类、计数和按群加盐的摘要，不存群友原话。IM 时间线、记忆和会话仍按原有规则保留。

| 环节 | 生效条件 |
| --- | --- |
| 观察 | 已同步的真实 QQ 群新消息，包括无需接话的消息。排除标记为机器人的消息、模拟、试运行、附件和敏感内容 |
| 采纳 | 同一情境和形式在 30 天内至少有 3 位成员、5 次示范、4 种不同说法，跨度至少 10 分钟 |
| 试用 | 每 12 次合适的回复机会最多一次，每群至少间隔 6 小时，同一表达至少间隔 24 小时。仅在原有回复决策通过后加入一条可选提示 |
| 反馈 | 回复确实呈现该形式且完整投递后，10 分钟内引用并说“别这么说”等明确负反馈会停用它。原对话成员也可在 90 秒内直接提及角色反馈，期间不能有其他已送达回复 |

表达不会跨群调用，也不改写角色设定。习惯、节奏、黑话和 RSI 各自沿用原开关。需要同时安装 [Psyche DSH IM](https://github.com/albumsean441-lang/psyche-dsh-im)，建议搭配 0.5.0。

### 给群聊和私聊分配工具

在 **DSH → 设置 → 陪伴工具权限** 或 **插件管理 → 陪伴引擎 → 工具权限** 打开目录。外部工具由 DSH 挂载，PsycheCore 按群聊、普通私聊、主人私聊分别检查每次调用。这里的设置只作用于 IM。

| 选择 | 保存后的行为 |
| --- | --- |
| 自动 | 放行内置计算、会话记忆、画像和群聊静默。已确认的主人私聊还可调用内置派单和蒸馏技能。外部工具、文件和联网工具仍需逐项授权。 |
| 允许 | 覆盖当前会话类型下的自动判断。工具仍须挂载到对应预设，并通过 DSH 的审批。 |
| 禁止 | 阻止后续调用。工具定义变更或重新挂载后仍然有效。 |

**主人私聊**　当前会话必须使用主人预设，且 IM 中的私聊绑定须与机器人指定的主人 OpenID 或人工确认的主人映射一致。通配符、群名片和自动学习的别名均不足以授权。派单可能把任务和相关记忆片段发给模型，技能执行仍须通过可见性和验证检查，并在服务器 Python 沙箱中运行。可在主人私聊列分别禁止这两项。

例如，给普通私聊开放一个已挂载的查询工具时，只需在该列选「允许」并保存。工具定义变化后，旧授权暂停，刷新目录并重新审核即可。选回「自动」会清除该项人工设置。变更不会撤销已经运行的任务。

**信任边界**　工具名和参数只能帮助判断用途。目录不执行工具，也不拉取 Skill 正文。定义指纹无法识别所有依赖变更，安装第三方插件前仍须审查来源。人工放行的插件可能读写服务器或外发数据。五个内置计算函数只处理传入参数，常规 IM 对话仍使用既有消息、模型和记忆链路。

<details>
<summary><strong>配置与工具速查</strong></summary>

下表采用 [Web 配置补丁](./cordis.patch.yml) 的初始值。独立启动时的参数见 [API 启动入口](./packages/api-server/src/cli.ts)。

| 配置项 | 初始值 |
| --- | --- |
| `dbPath` | `$DSH_HOME/companion-lab/companion.sqlite3` |
| `apiServer.enabled` · `apiServer.host` · `apiServer.port` | `true` · `127.0.0.1` · `3789` |
| `sidecar.enabled` · `sidecar.budgetMs` | `true` · `250` |
| `experiment.guardrailMode` · `experiment.strictPrivacyIsolation` | `suspended_research` · `true` |
| `experiment.evolutionMode` | `observe`，默认只观察 |
| `experiment.decisionBackend` · `experiment.decisionGroupThreshold` | `dsh_llm` · `0.6` |
| `fastGate.groupHighIntensityThreshold` · `fastGate.groupInterjectMaxDaily` | 120 秒内 8 次回复 · 每日 28 次主动插话 |
| `fastGate.groupQuietSeconds` | `600`，可设为 30 至 3600 秒 |
| `fastGate.groupHabitMode` | `observe` 只记录候选，`off` 关闭，`apply` 应用已确认的偏好 |
| `experiment.mmrLambda` · `experiment.dynamicRouteWeighting` | `0.7` · `true` |

如需为独立监听的业务接口启用 Bearer 鉴权，在启动前设置 `COMPANION_API_TOKEN`。健康检查端点保持公开。请勿将令牌、数据库或聊天记录附在公开 Issue 中。

- **记忆与证据**　`recall_read`、`recall_long_term_memory`、`read_memory_evidence`、`memorize_long_term_memory`、`forget_long_term_memory`
- **角色与会话**　`update_user_profile`、`group_skip`
- **技能与后台任务**　`run_distilled_skill`、`dispatch_task`
- **基础计算**　`psyche_calculate`、`psyche_convert`、`psyche_days`、`psyche_dice`、`psyche_probability`

</details>

<details>
<summary><strong>从源码构建、测试或单独运行控制台</strong></summary>

在仓库根目录执行。完整测试需要 Python 与 NumPy。

```sh
npm --prefix apps/webui ci
npm run build
npm run test:ts
npm run test:py
```

使用 `npm pack` 打包当前版本，再运行 `dsh plugin --profile web add ./dsh-companion-lab-0.8.0.tgz` 安装。

只想看控制台时，可跳过 DSH，使用内存数据库单独启动。退出进程后本次数据会清空。

```sh
npm run start:api -- --db :memory: --host 127.0.0.1 --port 3789
```

需要 Python 辅助进程时追加 `--sidecar`。如需持久化，将 `:memory:` 换成独立测试库的路径，避免与运行中的宿主同时写入同一个文件。

</details>

<details>
<summary><strong>维护历史摘要</strong>　·　检查重复、备份与撤销</summary>

检查旧摘要可运行 `python scripts/episode-repair.py <数据库路径>`。默认只读。需要合并时暂停写入，追加 `--backup <全新备份路径>`。脚本先备份并检查数据库，再将同权限、同会话及来源区间、相同正文和指纹的重复活动摘要标记为 `merged`。旧句柄和引用保留。需要撤销时追加 `--restore <批次UUID> --backup <另一个全新备份路径>`，仅恢复仍满足条件的该批记录。备份包含私人内容，请保存在受保护目录。

</details>

## 许可与致谢

PsycheCore 是对上游 AGPL 项目的跨宿主重构，采用 [GNU AGPL-3.0-only](./LICENSE)。修改后通过网络提供交互服务时，请遵循许可证第 13 条，向远程交互用户提供获取对应源代码的途径。

感谢以下项目为普赛珂提供设计与实现参考。

- [astrbot_plugin_livingmemory](https://github.com/lxfight-s-Astrbot-Plugins/astrbot_plugin_livingmemory)（AGPL-3.0）提供了记忆生命周期、来源追踪、聚类与召回设计的基础。
- [astrbot_plugin_private_companion](https://github.com/menglimi/astrbot_plugin_private_companion)（AGPL-3.0）启发了角色作息、分段回复、主动搭话与关系边界。
- [dsh-living-memory](https://github.com/dearbld/dsh-living-memory)（MIT）提供了双时间轴、混合检索与记忆冲突裁决的参考。
- [dsh-context](https://github.com/bowenliang123/dsh-context) 启发了上下文预算展示、动态配置和 Cordis 插件封装。
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 与 `dsh-superagent-prototype` 提供了宿主、会话折叠与跨窗口任务协调的参考。

<p align="center">
  <a href="./CHANGELOG.md">更新记录</a> ·
  <a href="https://github.com/albumsean441-lang/psyche-core/issues">反馈问题</a> ·
  <a href="#快速开始">回到安装指南 ↑</a>
</p>
