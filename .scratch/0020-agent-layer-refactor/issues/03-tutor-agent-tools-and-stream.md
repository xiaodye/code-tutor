# 03: 原生工具工厂、上下文层与单一事件流主 Agent 重构

**What to build:** 将原私教业务服务中全部内联的 Agent 核心逻辑彻底迁入 `agent` 子系统：把 7 个私教工具拆分为单工具单文件的原生 Pi `AgentTool` 工厂（不带 `.tool` 后缀、不加自定义包装层、工具内部零 `emit` / SSE 感知），利用 Pi 1.x 原生 `executionMode`、`replay`、`label`、`onUpdate` 与 `details` 承载并发控制、进度与结果摘要；抽离历史回合投影与 `convertToLlm` 动态上下文注入；主对话 Agent 运行时收口活教材流式参数追踪补尾与后台异步课件任务，对外暴露单一 `AsyncGenerator<TutorSsePayload>` 事件流。私教业务服务瘦身至单点 `for await` 循环完成状态归并与唯一一处 SSE 总线发布，同时补齐工具装配与上下文工程的轻量单元测试。

**Blocked by:** 01 (模型适配层与提示词资产收拢)

**Status:** ready-for-agent

- [ ] `agent/tools/` 下 7 个工具均为独立单文件原生 Pi `AgentTool` 工厂（无 `.tool` 后缀，无自定义包装转换层），统一通过 `createTutorTools(ctx)` 按可选依赖（活教材仓储、联网调研服务）条件装配
- [ ] 只读调研工具（`web_search`、`fetch_webpage`）原生声明 `executionMode: 'parallel'` 与 `replay: 'safe'`；其余 5 个写状态工具原生声明 `executionMode: 'sequential'` 与 `replay: 'never'`
- [ ] 工具进行中文案直接内聚在原生 `label` 字段，执行结果摘要与领域产物内聚在返回值 `details`（过程进度走原生 `onUpdate`），彻底消灭分散的全局工具标签表与结果摘要映射表
- [ ] 工具执行上下文仅包含精简纯依赖（会话 ID、回合 ID、模型配置、活跃课件读取器与必要仓储/服务），工具内部无任何 SSE 总线、`emit` 回调、变更卡/调研步骤累加器、活教材流追踪器或后台课件调度器
- [ ] 历史回合投影与 `convertToLlm` 动态上下文注入（画布快照、已挂载实验摘要、里程碑、参考链接、活教材大纲、按需章节全文、划词引用）抽离为独立纯模块，且不污染持久化历史记录
- [ ] 活教材增量流追踪器已迁入 `agent` 子系统并删除服务层旧文件，由主对话 Agent 在流式参数解析与工具结束时统一收口补尾；后台异步课件占位填充任务亦由主对话 Agent 在工具结束时统一拉起并汇入同一事件流
- [ ] 主对话 Agent 对外暴露单一 `AsyncGenerator<TutorSsePayload>`，支持外部 `AbortSignal` 级联取消底层 Agent 与后台课件任务，并准确处理未完成停止原因与中止语义
- [ ] 私教业务服务瘦身为仅负责会话校验、DB 回合读写、活跃中止句柄管理与单一 `for await` 消费循环（全链路唯一一处归并回合落库字段并发布到 SSE 总线）
- [ ] 补齐工具装配（条件挂载、原生 `executionMode`/`replay`/`label`、`onUpdate`/`details` 与紧凑元数据隔离）和动态上下文注入/历史投影的轻量单元测试
- [ ] 全部既有私教 SSE、活教材创建与局部修订、交互课件桥接与迭代、自主联网调研、会话删除中止与多用户隔离集成测试以及 `typecheck`、`build` 全部通过
