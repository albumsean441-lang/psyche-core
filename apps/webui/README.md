[PsycheCore](../../README.md)　/　[手册](../../docs/README.md)　/　独立控制台

# 运行观察与管理控制台

这里是 `apps/webui` 下的独立前端。DSH 设置面板使用 [packages/dsh-client](../../packages/dsh-client/src/index.ts)，QQ 时间线由 [IM 插件](https://github.com/albumsean441-lang/psyche-dsh-im)提供。修改前先确定目标界面。

## 开发与预览

以下命令在 `apps/webui` 执行，开发服务器和构建预览可分开使用。

```sh
npm ci
npm run dev
```

```sh
npm run typecheck
npm run build
npm run preview
```

开发页面可用演示数据查看布局。要核对真正的 SQLite 读写，在仓库根目录完成 `npm run build`，再执行 `npm run start:api -- --db :memory: --host 127.0.0.1 --port 3789`，从该监听器打开静态页面。内存库随进程退出而清空。此方式不启动完整 DSH，也没有真实 QQ 传输。

## 如何确认数据来源

| 入口 | 核对内容 | 代码 |
| --- | --- | --- |
| 实时 API | 请求目标、状态码、认证、所选角色和受众 | [client.ts](./src/api/client.ts) · [server.ts](../../packages/api-server/src/server.ts) |
| 演示 | 页面布局、空态和交互，不能当作线上收益 | [mock-data.ts](./src/api/mock-data.ts) |
| 导入与本地检查 | JSON / JSONL 解析、会话格式和日志敏感字段 | [ingestor.ts](./src/api/ingestor.ts) · [浏览器检查器](./src/api/context-inspector-browser.ts) |
| 数据契约 | 可空字段、状态枚举、观测与持久记录差别 | [protocol.ts](./src/types/protocol.ts) |

## 五类检查

1. **上下文**　核对前缀稳定性、预算、缓存读写和治理快照。区分供应商上报、估算与未观测。
2. **演化**　将 `observations` 的离线回放与状态机、正式候选及约束分开。收益缺失时不要渲染成零增益。
3. **记忆**　比较正文、原子、来源、召回轨迹、画像和冲突。针对[裁决效果](../../docs/DATA_MODEL_AND_MEMORY.md#时间与裁决)逐一验证状态。
4. **社交与配置**　核对角色、场域、受众和会话的覆盖来源。图中没有关系证据时不要由共现推断互动。
5. **任务**　检查工单状态和后台用量。刷新到期任务可能执行实际工作，在测试库中验证。

提交前运行完整构建，并检查 `dist/index.html` 引用的资源确实存在，旧哈希文件没有误保留。常规 API 与 DSH 专用管理接口的区别见[开发指南](../../docs/DEVELOPER_AND_BETA_GUIDE.md)。
