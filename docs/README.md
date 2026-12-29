# PsycheCore 技术手册

[项目首页](../README.md)　·　**Core 0.10.0**　·　[配套 IM 0.7.0](https://github.com/albumsean441-lang/psyche-dsh-im/tree/main/docs)　·　[版本记录](../CHANGELOG.md)

## 按问题查找

| 我想知道 | 从这里开始 | 接着核对 |
| --- | --- | --- |
| 怎样安装、升级、恢复旧版 | [运行指南](./OPERATIONS.md) | [升级与回退](./OPERATIONS.md#升级与回退) |
| 为什么群里没接话，或者替错了人回答 | [群聊设置与试用](./GROUP_LEARNING.md) | [轮次与回执](./COMPANION_BRIDGE_CONTRACT_V1.md#结算与幂等) |
| 算法在哪个环节参与对话 | [宿主时序与后台维护](./ARCHITECTURE.md) | [算法执行路径](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#执行路径速查) |
| 预测误差怎么读，什么时候可以比较个人与群体 | [SCP 个人预测与群体先验](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#scp-个人预测与群体先验) | [可计算条件](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#如何读-d_erg) |
| 生成候选后，模型会自动改掉什么 | [RSI 离线观察](./COGNITIVE_ENGINE_AND_ALGORITHMS.md#如何看懂-rsi-离线观察) | [审核的写入范围](./DEVELOPER_AND_BETA_GUIDE.md#候选审核接口) |
| 旧记忆为何不再出现 | [记忆、衰减和冲突](./DATA_MODEL_AND_MEMORY.md) | [字段与索引](./SCHEMA.md) |
| 想接入新的消息渠道 | [Bridge v1](./COMPANION_BRIDGE_CONTRACT_V1.md) | [IM 端完整时序](https://github.com/albumsean441-lang/psyche-dsh-im/blob/main/docs/TRANSPORT.md) |
| 想调试或贡献代码 | [构建、回放和 API](./DEVELOPER_AND_BETA_GUIDE.md) | [独立 WebUI](../apps/webui/README.md) · [后续方向](../TODO.md) |

**复现实验**　[配对证据与 RSI 评分示例](./RSI_EVALUATION.md) · [离线回放与模拟](./DEVELOPER_AND_BETA_GUIDE.md#离线回放与模拟)

## 沿一条回复查证据

**例子**　群友 A 发图，随后补问。B 紧接着换了话题，助手生成两段回复，中途又被打断。要判断是没收到图片、决策跳过还是投递失败，先找出现差异的第一步。

1. **收到**　IM 时间线有没有目标发言人的事件和附件？若没有，先查连接和渠道事件，暂时不要调模型阈值。
2. **进入**　查看绑定和 `skipReason`。`shouldEnter` 记录是否允许交给助手，不能证明模型已经完成请求。
3. **生成**　在 `turn_telemetry` 核对会话、轮次、用量来源和提示记录。记忆有命中时再查 `recall_traces` 是否进入最终候选。
4. **投递**　查看 IM 的 `deliveryMode`、计划与已发段数。对照 `channel_observations` 的结果和结构性缺失分类。中断可能保留部分外发记录。
5. **归因与学习**　同轮多人归属不明确时只保留群级记录。查研究候选时先选择正确角色和受众。没有通过配对验证的候选不代表收益。

## 三个界面

| 界面 | 负责什么 |
| --- | --- |
| DSH 设置 → 陪伴引擎 | 运行观察与候选、角色范围、群聊表达和工具授权 |
| 本机独立控制台 | 上下文、记忆、冲突、治理、实验和任务。默认仅回环监听 |
| IM 工作台与会话侧栏 | QQ 绑定、时间线、试运行、多模态、社会学习、插话试验和投递 |

本手册跟随仓库源码。对照历史版本时应查看相应标签下的配置、接口和变更记录。测试用观测不能推导出真实群聊的长期收益。
