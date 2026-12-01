# `psyche-core` (`dsh-companion-lab`) — 后续生态与官方适配插件待办（Out-of-Scope Backlog）

> **边界约定**：`psyche-core` 核心包始终保持 **渠道无关（Zero IM Coupling）** 与 **DSH 核心管线原生挂载**。以下生态与外围能力均作为独立插件或官方适配包按需演进，不侵入 `psyche-core` 内核。

---

## 1. 官方 IM 渠道适配插件（适配各 DSH 插件的统一接入层）

目标：提供与任意 DSH 插件解耦兼容的 IM 适配插件，将外部聊天平台映射为 DSH Session / Scope，并消费 `psyche-core` 的跨会话 Outbox 与分段/节奏元信息。

- [ ] **通用 DSH IM Bridge 插件**：支持 Satori / OneBot v11 (NapCat/LLOneBot) / 微信 / Telegram 等协议，将外部私聊/群聊映射为 `session_bindings` 与 `person_aliases`。
- [ ] **投递与气泡编排消费端**：消费 `OutputOrchestrator` 产出的分段计划（`segments`、`delayMs`）与 `ProactiveOutbox` 待发回执，支持发送中途用户插话触发 `truncateUnconfirmedSegments()` 与回执回写（`DELIVERED` / `INTERRUPTED` / `CHANNEL_GONE`）。
- [ ] **平台原生交互细节**：
  - 引用回复（Quote）与 `@` 位置编排（支持负 ID / 不透明消息 ID、定向群行为 `@` 覆盖）。
  - 撤回沉默（回复发出前触发消息被撤回则中断发送并按权限记录有界撤回摘要）。
  - 合并转发消息树递归解析与长合并转发自适应防抖。
  - 跨窗口递话（白名单群延迟 `@` 触发与私聊代问回执带回）。

---

## 2. 官方多模态理解与表达插件（挂载 DSH 核心管线）

目标：以官方 DSH 插件形态挂载到 `ctx.tools` / `ctx.llm` / `agent/pre-step`，不直接耦合进 `psyche-core`。

- [ ] **语音合成与朗读编排插件（TTS）**：
  - 私聊 / 群聊 × 多语种（中/日/英等）TTS Provider 矩阵与单窗口语种切换。
  - 整段 / 每段 / 首末段朗读模式，以及模型漏标 `<tts>` 时的零历史轻量修复通道。
  - 自主唱歌提示适配与单轮临时换音色指令。
- [ ] **视觉理解与素材插件（Vision / Sticker / Image）**：
  - 表情包素材库管理、情绪意图匹配附图，以及批量 VLM 自动标注补全（人工修改字段防覆盖）。
  - 文生图 / 参考图自拍 / 带图改图（多端点队列：在线 API / ComfyUI / SD WebUI）与群聊权限分级。
  - GIF 动图 3×3 抽帧连续帧理解说明（防九宫格误判）。
- [ ] **文档与网页理解插件**：
  - `.pdf` / `.docx` / `.xlsx` / `.pptx` 附件解析与依赖可用性自检。
  - 私聊链接正文抓取（逐跳 SSRF 内网/回环/云元数据防护）与按需网页检索。

---

## 3. 现实触及与娱乐能力（由 DSH 生态统一托管）

由 DSH 核心或独立功能插件管理，通过标准 DSH Tool / Runtime Context / Coalescing Notice 向 `psyche-core` 投喂只读感知摘要：

- [ ] **桌面识屏（Screen）**：受权范围内的桌面上下文摘要与远端桌面捕获。
- [ ] **现实触及（Reality）**：Android 手机状态/位置网关、运动健康/睡眠上下文（对接 `wakeGraceUntil`）、智能家居（米家等）、摄像头按需单帧观察、气象/预警（如和风天气双认证）。
- [ ] **一起陪伴（Together）**：浏览器共处房间与私聊签发访问凭证。
- [ ] **互动娱乐（Game & Live）**：小游戏对局（五子棋等）与直播间弹幕联动，胜负与互动余韵通过标准事件写入 LivingMemory。

---

## 4. 可视化管理前端（WebUI / Dashboard）

- [ ] **模型路由与 `.volatile()` 热参数面板**：可视化编辑四层继承配置（Installation → Role → Field/Audience → Session）、分任务 LLM 路由（对话 / 后台 / 主动 / 裁判 / 嵌入）及热重载实验参数。
- [ ] **角色状态与生活面板**：展示实时情绪四维曲线、精力/作息节律、今日日程、日记/梦境与主动联系审计日志。
- [ ] **记忆图谱与治理审核台**：浏览 LivingMemory 记忆卡片、Chain-of-Recall 关联边、双时间轴冲突裁决、表达学习样本人工采纳门（`PENDING -> ADOPTED/REJECTED`）及关系称呼锁。
- [ ] **上下文与成本观测页**：接入 `/context` 报告数据，可视化 Frozen L0 前缀稳定性、Provider KV Cache 命中率与单轮延迟/费用拆解。
