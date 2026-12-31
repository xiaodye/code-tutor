# 03: 会话/课件/活教材/账本用户隔离与明文 Key 链路收敛

**What to build:** 完成核心学习数据的严格多租户隔离与大模型调用链路脱敏收敛。升级迁移时仅在存在无主旧数据（`user_id IS NULL`）时执行一次清理，随后为 `learning_sessions`（级联 `learning_turns`、`interactive_labs`、`lesson_documents`）与 `token_usage_ledger` 加上 `user_id NOT NULL` 外键约束；之后重启完全幂等不误删用户数据。所有会话、回合、课件、自修复、重新生成与账本接口均强制校验登录态（未登录 `401`）与资源归属（非本人资源统一返回 `404`）。对话、自修复与重生成接口不再接收前端明文 `modelConfig`，改为后端按当前用户解密读取 `user_model_configs`（未配置返回 `400 MODEL_CONFIG_REQUIRED`）。**记忆图谱模块本次完全不动、彻底解耦。**

**Blocked by:** 01: 轻量邮箱密码认证与加密密钥基础设施闭环, 02: 服务端按用户加密的大模型配置与脱敏接口

**Status:** done

- [x] 启动幂等迁移检测到无主遗留记录时执行一次性清理并为 `learning_sessions` 与 `token_usage_ledger` 施加 `user_id NOT NULL` 外键与复合索引；二次重启幂等保留所有已归属用户的数据
- [x] `/api/sessions/*`、`/api/turns/*`、`/api/labs/*` 与 `/api/observability/ledger` 全部要求登录（未登录 `401`），并对非当前用户拥有的会话/回合/课件统一返回 `404`（含 GET/PATCH/DELETE/SSE 重放/abort/heal/regenerate）
- [x] `POST /api/sessions/:id/turns`、`POST /api/labs/:id/heal`、`POST /api/labs/:id/regenerate` 不再依赖前端传入明文 `modelConfig`，由后端按当前用户解密读取已存配置；未配置时返回 `400 MODEL_CONFIG_REQUIRED`，前端收到后引导打开「设置 → 模型配置」
- [x] Token 账本写入始终归属当前会话的 `userId`，查询接口仅聚合当前用户数据
- [x] 记忆图谱模块（`concept_nodes` / `concept_edges` / `learning_evidences`、异步蒸馏 Worker、`/api/memory/*` 与 `/memory` 页面）保持零修改，彻底解耦
- [x] 同步更新现有后端集成测试 harness 与受影响的既有测试，新增双账号 A/B 隔离、越权 `404`、未登录 `401`、未配模型 `400`、遗留数据一次性清理及账本按用户统计回归测试，并确保前端请求体不再携带明文 `apiKey`
