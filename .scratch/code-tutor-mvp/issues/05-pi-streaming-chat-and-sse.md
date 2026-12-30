# 05: Pi 私教流式对话引擎（多模型配置 + PG 持久化 + Redis Stream 中断/重放）

**What to build:** 用户可以在设置面板配置任意主流模型提供商（OpenAI、Anthropic、Gemini、DeepSeek 或本地 Ollama）与 API Key，并立即与基于 Pi 框架的苏格拉底式 AI 私教开展实时流式对话。会话与回合记录持久化在 PostgreSQL 中支持新建与切换历史会话；所有流式事件经由 Redis Stream 缓冲，支持随时点击“停止”优雅中断生成，并在页面刷新或网络重连时通过 `Last-Event-ID` 无缝补发漏收事件。

**Blocked by:** 01: 全栈骨架 Tracer Bullet

**Status:** ready-for-agent

- [ ] PostgreSQL 建立会话与回合消息表并支持创建、列表查询、切换及历史加载
- [ ] 前端设置面板支持选择模型提供商（OpenAI/Anthropic/Gemini/DeepSeek/Ollama）、配置模型名与 API Key，并正确从免 Key 演示模式切换至实时私教模式
- [ ] 后端通过单个 Pi Agent 实例驱动苏格拉底式诊断引导，经标准结构化 SSE 事件流实时推送思考进度、工具状态与文本增量，且 SSE 直接透传无二次中转
- [ ] 用户点击“停止”按钮时，后端通过中止信号立即终止模型流式调用并将该回合持久化为中止状态
- [ ] 回合 SSE 事件写入带过期时间的 Redis Stream；客户端刷新或断线重连携带 `Last-Event-ID` 时，后端从对应偏移量补发遗漏事件直到流结束
- [ ] 后端 Vitest 集成测试（真实 PG + 真实 Redis + Fake LLM Stream）完整覆盖多轮持久化对话、优雅中断与断线重放行为
