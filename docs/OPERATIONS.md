[PsycheCore](../README.md)　/　[手册](./README.md)　/　部署与运行

# 试装、配置和恢复

## 隔离试装

要求 Node.js 满足 [插件声明](../package.json) 和实际宿主要求。Core 0.11.0 与 IM 0.8.0 已在 DSH 0.4.0-rc.2 和 0.4.1-alpha.1 做过隔离实装。版本范围与实测列表应分开看。以下步骤适用于 Web 配置。

> **升级 DSH 0.4 前**，先核对两个插件安装包的 `engines.dsh`。已发布的 Core 0.10.0 与 IM 0.7.0 在 0.4 上均会被跳过。本版发行包针对 `0.4.0-rc.2` 与 `0.4.1-alpha.1` 单独声明兼容，其他 0.4 版本需重新验证。使用匹配的插件包和独立配置，确认登录后 Core 与 IM 健康接口都可用，IM 显示桥接成功，再验证群聊和私聊预设。不要用版本豁免掩盖不兼容。

使用独立目录可以避免污染默认会话。若同机已有实例占用端口，先停止测试实例或更改测试实例监听端口。目录隔离本身不会阻止网络请求。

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

```sh
npm pack dsh-companion-lab@0.11.0
dsh plugin --profile web add ./dsh-companion-lab-0.11.0.tgz
dsh --profile web
```

需要 QQ 时，启动前再安装 [IM](https://github.com/albumsean441-lang/psyche-dsh-im)。也可用 `dsh plugin --profile web add github:albumsean441-lang/psyche-core` 跟随仓库默认分支。固定发行版更方便复现。

使用 `dsh --profile web --dump-config` 检查合并后的配置，注意其中可能含敏感信息。根级折叠插件由[安装补丁](../cordis.patch.yml)停用。若自定义预设另有折叠器，应核对是否重复处理同一段历史。

## 启用算法进程

使用 Python 3.10 或以上版本，在对应环境中安装 NumPy，然后启动 DSH。

```sh
python -m pip install numpy
```

可用 `COMPANION_PYTHON_BIN` 指定解释器。打开[健康检查](http://127.0.0.1:3789/api/companion/health)，查看 `sidecarReady` 与 `degradationHints`。Python 不可用时，宿主仍可使用 TypeScript 提供的基础功能。

在启动 DSH 的同一环境运行 `python -c "import sys, numpy; print(sys.executable, numpy.__version__)"` 检查解释器。若终端可用但系统服务不可用，核对服务进程的 PATH、解释器路径和文件权限。`sidecarReady` 代表进程可用，单项调用还可能因缺少样本、预算或错误而跳过。

## 两个管理入口

| 在哪里操作 | 能看到什么 | 如何验证 |
| --- | --- | --- |
| DSH Web → 设置 → 陪伴引擎 | 运行观察、候选审核、群聊表达学习和工具授权 | 用宿主登录入口进入。三个专用管理路由挂在 DSH 同源服务上 |
| 默认 `127.0.0.1:3789` | 独立静态控制台、常规业务 API、上下文和实验数据 | 检查 `/api/companion/health` 的 `staticReady`、`dbKind` 和 `authRequired`。独立监听器不提供上述三个专用路由 |

DSH 同源请求先过宿主准入，缺失服务会拒绝请求。独立端口的健康检查可直接访问，业务令牌要另行配置。请保持本机监听。若出现 `forbidden`，先核对当前访问的是哪个入口、登录是否有效、代理是否保留同源信息。不要通过关闭准入或公开管理端口排查。

## 初始配置

下表采用 [Web 配置补丁](../cordis.patch.yml) 的初始值。独立启动时的参数见 [API 启动入口](../packages/api-server/src/cli.ts)。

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

还要区分补丁值与裸运行时默认值。例如 `defaultCompanionLabConfig` 自身关闭 API Server，Web 安装补丁显式打开。`suspended_research` 并非最严格的护栏配置，隔离、工具审批和真实投递权限也各自独立。部署到多人环境时应核对实际生效配置。

### 配置继承与模型

```text
Default (内置基线)
  └─▶ 1. installation   (scope_key = 'global')
        └─▶ 2. role     (scope_key = roleId)
              └─▶ 3. field     (scope_key = `${roleId}:${fieldType}`)
                    └─▶ 4. audience  (scope_key = audienceId)
                          └─▶ 5. session   (scope_key = sessionId)
```

从上往下应用稀疏覆盖。排查“刚修改却没生效”时同时核对 `settings`、`provenance`、目标角色和当前会话，编辑前重新读取版本。填写 `expectedRevision` 能发现并发修改。参考[多角色配置](../packages/core/src/multi-role-config.ts)。

- DSH 的聊天路由和 Core 的辅助任务可以分开选择。小型群聊决策默认复用 DSH，配置独立 HTTP 分类器时要核对数据发送范围。
- 嵌入、重排和决策使用各自的配置。更换嵌入模型后先核对模型标识和维度，避免把旧向量当成新模型的结果。
- IM 的[识图和翻译](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/docs/MULTIMODAL.md)可以分别走 DSH 或自定义接口，TTS 独立配置。工具可调用、页面已登录和模型可用是不同条件。

## 给群聊和私聊分配工具

在 **DSH → 设置 → 陪伴工具权限** 或 **插件管理 → 陪伴引擎 → 工具权限** 打开目录。外部工具由 DSH 挂载，PsycheCore 按群聊、普通私聊、主人私聊分别检查每次调用。这里的设置只作用于 IM。

| 选择 | 保存后的行为 |
| --- | --- |
| 自动 | 放行内置计算、会话记忆、画像和群聊静默。已确认的主人私聊还可调用内置派单和蒸馏技能。外部工具、文件和联网工具仍需逐项授权。 |
| 允许 | 覆盖当前会话类型下的自动判断。工具仍须挂载到对应预设，并通过 DSH 的审批。 |
| 禁止 | 阻止后续调用。工具定义变更或重新挂载后仍然有效。 |

**主人私聊**　当前会话必须使用主人预设，且 IM 中的私聊绑定须与机器人指定的主人 OpenID 或人工确认的主人映射一致。通配符、群名片和自动学习的别名均不足以授权。派单可能把任务和相关记忆片段发给模型，技能执行仍须通过可见性和验证检查，并在服务器 Python 沙箱中运行。可在主人私聊列分别禁止这两项。

例如，给普通私聊开放一个已挂载的查询工具时，只需在该列选「允许」并保存。工具定义变化后，旧授权暂停，刷新目录并重新审核即可。选回「自动」会清除该项人工设置。变更不会撤销已经运行的任务。

**信任边界**　工具名和参数只能帮助判断用途。目录不执行工具，也不拉取 Skill 正文。定义指纹无法识别所有依赖变更，安装第三方插件前仍须审查来源。人工放行的插件可能读写服务器或外发数据。五个内置计算函数只处理传入参数，常规 IM 对话仍使用既有消息、模型和记忆链路。

### IM 工具效果与同用途选择

Core 的陪伴桥接提供只读的 `inspectImTool`。它读取当前代理在 DSH 中实际可见的工具定义，核对会话范围、定义指纹及 Core 权限。无法确定唯一范围、没有当前定义或执行时定义不匹配时不返回可用评估。最终执行仍走 DSH 工具链。对工具的有用评价和费用排序不会更改授权规则。

IM 工作台的「工具学习」按 QQ 绑定记录调用结果、人工评价和估费。只有管理员明确确认用途与参数相同的入口，才会参加群友按用途请求时的自动选择。指定群机器人别名时保持原目标。群内学到的模板仍通过 `psyche_call_group_bot` 受控执行，未审核的战绩指令不参与。完整的配置、计费口径与示例见配套 IM 仓库 `docs/OPERATIONS.md` 的「工具学习与重复调用」。

### 内置工具速查

- **记忆与证据**　`recall_read`、`recall_long_term_memory`、`read_memory_evidence`、`memorize_long_term_memory`、`forget_long_term_memory`
- **角色与会话**　`update_user_profile`、`group_skip`
- **技能与后台任务**　`run_distilled_skill`、`dispatch_task`
- **基础计算**　`psyche_calculate`、`psyche_convert`、`psyche_days`、`psyche_dice`、`psyche_probability`

落地检查可以从一个不联网的计算工具开始。先确认对应预设挂载，再到目标会话类型看自动判断或人工覆盖，最后在隔离会话检查实际调用结果。`dispatch_task` 和 `run_distilled_skill` 的自动例外只适用于通过复核的主人私聊。参阅[工具准入实现](../packages/core/src/tool-access.ts)。

## 分开核对两类主动发言

- **群聊插话**　在 IM 工作台选定群聊，展开「群聊插话规则 → 查看与试调 → 主动插话放行记录」。分别核对放行时的参与分和阈值、建议动作、实际提示、投递结果及可归属的引用反馈。点名回复不占用这组统计。刷新只读取记录。
- **主动联系**　在 Core 的「运行观察与候选审核」选择角色及受众，展开「主动联系审计」。定时维护按观察模式运行。「仅观察」和「标记已阅」均不会入队。研究模式跳过人格审核时不显示分数。节奏拦截发生在生成草稿之前，查看最近检查原因即可。

草稿判定和发件箱分别取该范围最近 100 条，显示最近 12 条判定。发件箱还包括手动测试、后台任务等消息。自动联系只在判定与队列项唯一匹配且收到明确的外部成功回执时计为确认送达。旧版无法区分试运行的记录单列。两组数字不能相除推算发送成功率。排查时不要点击发件箱投递或刷新队列的操作。

## 升级与回退

1. 停止宿主写入，备份 DSH 配置、Core 数据库和 IM 数据目录，保留原版本安装包。若 SQLite 仍有 WAL 文件，请使用一致性备份或将数据库及其配套文件一并保存。
2. 建议先用隔离副本试装。Schema v12 在 v11 群聊放行审计的基础上补建群友互动日汇总表和索引。启动后从新事件累计，旧聊天不会回填。接入 QQ 时同步更新 IM，并检查群聊、工具和模型的现有授权。
3. 重启后用 `/companion` 检查状态，在「运行观察与候选审核」查看对应范围。试运行可用于核对配置，完整投递统计需要真实回执。
4. 如需回退，停止宿主，另存升级后产生的数据，再恢复原版本插件、对应的配置和同一时间点的备份。回退到备份时间点会丢失其后的变更。

**从 0.7.0 升级后的核对点**　`research_candidates`、`observation_state`、`task_spend` 和 `idx_research_scope` 应存在。核对旧角色、记忆总量、群学习范围、工具授权与绑定。用相同发行包再次打开测试副本以验证重复启动。参考[只读 SQL](./DATA_MODEL_AND_MEMORY.md#只读核对)。

如果要卸载，停止宿主后执行 `dsh plugin --profile web remove dsh-companion-lab`，再检查原折叠配置和其他插件状态。单独保管数据目录及备份。

## 历史摘要维护

检查旧摘要可运行 `python scripts/episode-repair.py <数据库路径>`。默认只读。需要合并时暂停写入，追加 `--backup <全新备份路径>`。脚本先备份并检查数据库，再将同权限、同会话及来源区间、相同正文和指纹的重复活动摘要标记为 `merged`。旧句柄和引用保留。需要撤销时追加 `--restore <批次UUID> --backup <另一个全新备份路径>`，仅恢复仍满足条件的该批记录。备份包含私人内容，请保存在受保护目录。

[存储与记忆](./DATA_MODEL_AND_MEMORY.md) · [开发与接口 →](./DEVELOPER_AND_BETA_GUIDE.md)
