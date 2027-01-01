# 05: 统一 API 输入校验与常见错误响应

**What to build:** API 调用方继续收到熟悉的状态码和错误响应，维护者可以沿一致的校验和业务异常映射规则阅读路由。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 用现有 Hono 校验能力收敛注册、登录、模型配置的手写 JSON 解析，以及会话、回合、课件的重复 UUID 校验。
- [ ] 在 HTTP 边界用 Hono 的全局错误处理映射常见业务异常，保留已有状态码、资源级错误码和响应结构。携带课件结果的错误与流内错误继续按对应契约处理。
- [ ] 保留现有路由分组、CORS、Cookie 和数据库 Session 行为。无效输入与未登录、资源不存在同时出现时，保留现有检查顺序和响应语义。
- [ ] 通过认证、模型配置、会话和课件 HTTP 集成测试覆盖非法 JSON、现有 Content-Type 行为、无效 UUID、未登录和资源不存在。无需全量迁移 handler 写法。
