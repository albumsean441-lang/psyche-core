# DSH Companion Lab — Empirical Observation & Management Console

纯前端科研观测及管理控制台（Swiss International Typographic Style），契约与 `packages/protocol/src/*`、`packages/core/src/context-inspector.ts` 及 `runs/*` 沙盒产物严格对齐，无需后端即可直接启动预览。

## 本地运行与构建

```bash
cd apps/webui
npm install
npm run dev     # 启动 Vite 本地开发服务器
npm run build   # TypeScript 严格检查 + 生产构建
npm run preview # 预览生产构建产物
```

## 内置能力

1. **01 · 上下文预算与可定年治理台 (`/context` + $\Theta_t$)**: 12 桶上下文占比条、KV Cache 命中率、L0 Prefix 锁状态、Surface 压缩记录、$\Theta_t$ 治理快照时间线与 P6 `STRUCTURAL_MISSING` 轮次审计矩阵。
2. **02 · 类 RSI 约束演化与刚性 L0 面板**: 刚性 L0 SHA-256 与红线规范、5 维稳态向量雷达与差值、`fieldTension` vs `safety` 轨迹曲线、`Gen-1 -> Gen-2 -> Gen-3` 变异谱系与 L0 冲突否决日志。
3. **03 · LivingMemory v2 与 Chain of Recall 浏览器**: 四子视图覆盖三维作用域过滤、`epistemic_kind`、FadeMem 曲线、可恢复归档、孤立 `memory_sources` 原始溯源与冲突裁决；类型化 `memory_atoms` TTL 与一键淘汰/衰减补偿；四分区结构化 `ProfileManager` 待审核审批；可解释双路 `RecallTrace` 诊断追踪。
4. **04 · SNA 社交场域与参数路由台**: 「人–AI–旁观者」节点权重、Louvain 社区聚类标识（`C0/C1/...`）与象征资本张力拓扑图、全部 `.volatile()` 热参数（含 `guardrailMode`、`strictPrivacyIsolation`、`reasoningEffort`、`DecisionGate`、LivingMemory v2 双路/MMR/双域槽位）与 5 层多通道模型路由实时提交。
5. **05 · 后台工单与决策门控台**: `companion-worker` 异步工程工单队列（派单、冲刷、取消、思考 Token/耗时统计）与 `turn_telemetry` 前置决策/Worker 遥测流水。
6. **双模式运行（Live API + 本地离线）**: 托管于 `packages/api-server` 时自动连接同源实时接口并支持可选 Bearer Token 鉴权；离线状态下支持直接拖入 `runs/*` JSON/JSONL 或 DSH 会话日志实时渲染。
