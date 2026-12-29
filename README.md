<h1 align="center">
  <img src="./docs/media/psychecore.webp" alt="PsycheCore · 普赛珂" width="100%">
</h1>

<p align="center">
  <strong>记得谁说过什么，也知道何时该安静。</strong><br>
  <sub>DeepSeek Harness · 陪伴智能体与 AGI 架构探索</sub>
</p>

<p align="center">
  <a href="./CHANGELOG.md"><img src="./docs/media/release.svg" alt="v0.10.0 · Developer Beta" height="26"></a>
  <a href="./package.json"><img src="./docs/media/runtime.svg" alt="Node.js 24+" height="26"></a>
  <a href="./LICENSE"><img src="./docs/media/license.svg" alt="AGPL-3.0-only" height="26"></a>
</p>

<p align="center">
  <a href="#快速开始">安装</a> · <a href="#一句我回来了">示例</a> · <a href="#运行观察与候选审核">候选审核</a> · <a href="./docs/README.md">手册</a> · <a href="https://github.com/albumsean441-lang/psyche-dsh-im">QQ 接入 ↗</a>
</p>

**PsycheCore（普赛珂）** 是 DeepSeek Harness 的陪伴引擎。它让一个角色在多段会话里保持连续的记忆，在多人聊天中判断谁在和她说话，并跟踪回复有没有送到。你可以查看每次召回的依据，也可以决定哪些学习结果能影响下一次对话。

> **[0.10.0](./CHANGELOG.md) · 谁在回应谁？**　社交互动图可查看角色的已送达回复。搭配 [IM 0.7.0](https://github.com/albumsean441-lang/psyche-dsh-im/releases/tag/v0.7.0)，还能按天查看群友间的 @ 与引用摘要。[了解数据来源](./docs/DATA_MODEL_AND_MEMORY.md)。

## 快速开始

准备好 DSH、满足宿主要求的 **Node.js 24+**。插件在 npm 的名字是 [`dsh-companion-lab`](https://www.npmjs.com/package/dsh-companion-lab)。下面从官方源下载本版安装包，在当前目录执行。

> [!IMPORTANT]
> [Web 安装补丁](./cordis.patch.yml) 会停用根级的 `compaction-basic` 和 `command-compact`，由 Core 接管上下文折叠。初次试用建议先[设置独立的 DSH_HOME](./docs/OPERATIONS.md#隔离试装)。已有数据请先[备份](./docs/OPERATIONS.md#升级与回退)。

```sh
npm pack dsh-companion-lab@0.10.0
dsh plugin --profile web add ./dsh-companion-lab-0.10.0.tgz
dsh --profile web
```

1. 在 DSH 会话输入 `/companion` 查看状态。输入 `/context` 查看当前会话的上下文预算。
2. 在运行宿主的机器打开[本地控制台](http://127.0.0.1:3789) 和[健康检查](http://127.0.0.1:3789/api/companion/health)。远程部署请通过受控隧道访问。
3. 要做个人轨迹、递归观察或蒸馏实验，按[运行指南](./docs/OPERATIONS.md#启用算法进程)配置 Python 与 NumPy。需要 QQ 时，在同一 Web 配置中安装 [Psyche DSH IM](https://github.com/albumsean441-lang/psyche-dsh-im#快速开始)。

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
<summary><strong>再看一次插话</strong>　·　两个人问了不同的问题</summary>

阿澄发了一张星图，接着问「右边那颗是什么？」小夏马上插话「明天会下雨吗？」。

| 环节 | 系统能确认的事实 |
| --- | --- |
| IM 接收 | 同群按到达顺序处理。条件允许时阿澄的图文合成一批，小夏的问题另起一批 |
| Core 判断 | 群聊仍有共同的静默期和插话额度。对话轮次内若出现多个发言人，暂停个人归因 |
| QQ 投递 | 一条回复分成两段，只有第一段送达便被打断，记为中断。完整送达也不能证明对方满意 |

[看 IM 如何选图](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/docs/TRANSPORT.md) · [看 Core 如何结算](./docs/COMPANION_BRIDGE_CONTRACT_V1.md)

</details>

## 群里常说的词

同一个词在不同群里可以有不同意思。成员对释义有分歧时，普赛珂会暂缓采用。说话习惯、表达方式和词义有各自的开关。

| 想让她做什么 | 默认行为 | 操作入口 |
| --- | --- | --- |
| 理解「猫猫车」这样的群内用语 | 本群归纳。每 15 天整理时，最多留下两次询问机会，仍受插话策略限制 | [本群用语学习](./docs/GROUP_LEARNING.md#词义与提问) |
| 学群友庆祝时的语气 | 逐群关闭。开启后需多人反复示范，低频试用，可因负反馈停用 | [群聊表达学习](./docs/GROUP_LEARNING.md#表达方式) |
| 记下「以后回复短一点」 | 习惯默认只观察，节奏只统计 | [习惯与节奏](./docs/GROUP_LEARNING.md#习惯与节奏) |
| 先停一会儿 | 直接 @ 她说「先别插话」，默认 10 分钟 | [静默与插话](./docs/GROUP_LEARNING.md#静默与插话) |

## 运行观察与候选审核

打开 **DSH 设置 → 陪伴引擎 → 常规 → 运行观察与候选审核**，按角色和会话切换。可以核对近 24 小时的回执、查看任务用量、审阅联系草稿和学习候选。

**标记已阅只记录审阅时间。** 主动联系草稿不会因此发出，技能不会因此上架，RSI 策略也不会因此投入使用。候选按 30 天保留期清理，可能包含对话片段。日程属于角色自身，会跨会话生效。

[读懂一次 RSI 回放](./docs/COGNITIVE_ENGINE_AND_ALGORITHMS.md#如何看懂-rsi-离线观察) · [给群聊和私聊分配工具](./docs/OPERATIONS.md#给群聊和私聊分配工具) · [审核接口](./docs/DEVELOPER_AND_BETA_GUIDE.md#候选审核接口)

## 控制台

从一条回复往回查，可以看到哪些记忆进入了上下文、哪些内容占用了预算，也可以逐条裁决相互矛盾的记录。

[![控制台演示，查看上下文分层、缓存命中与压缩账本](./docs/media/context.png)](./docs/media/context.png)

<p align="center"><sub>截图使用内置演示数据。点击图片查看原图。</sub></p>

<details>
<summary><strong>查看记忆裁决和群聊关系图</strong>　·　演示数据</summary>

**活记忆与冲突裁决**　按角色、受众和可见范围筛选记忆，比较新旧记录，核对事实、计划与推断。

[![演示数据下的记忆列表与新旧记忆裁决队列](./docs/media/memory.png)](./docs/media/memory.png)

**社交互动图谱**　在[社交场域](./apps/webui/README.md#社交互动图谱)中，点成员查看一到两步内的关系圈，点连线查依据，拖动时间轴定位发言人。切换到一个 QQ 群可按天查看群友间的提及和引用回复摘要，与角色回复分开统计。下图使用演示数据。

[![社交互动图谱的全图导出示例](./docs/media/social.png)](./docs/media/social.png)

</details>

## 技术文档

| 从一个问题开始 | 阅读路径 |
| --- | --- |
| 一轮对话究竟调用了哪些算法？ | [宿主时序](./docs/ARCHITECTURE.md) → [算法、样本与失效条件](./docs/COGNITIVE_ENGINE_AND_ALGORITHMS.md) |
| 记忆来自哪里，谁能看见？ | [召回与冲突](./docs/DATA_MODEL_AND_MEMORY.md) → [SQLite 字段索引](./docs/SCHEMA.md) |
| 想增加渠道或复现问题？ | [桥接契约](./docs/COMPANION_BRIDGE_CONTRACT_V1.md) → [构建、API 与测试](./docs/DEVELOPER_AND_BETA_GUIDE.md) |

**[浏览完整手册 →](./docs/README.md)**　·　[版本记录](./CHANGELOG.md)　·　[后续方向](./TODO.md)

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
