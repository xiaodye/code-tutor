# 02: 服务端按用户加密的大模型配置与脱敏接口

**What to build:** 将大模型配置（`provider`、`model`、`baseUrl`、`apiKey`）从浏览器明文 `localStorage` 迁移至服务端按用户加密存储。新增 `user_model_configs` 表（每用户唯一一份当前生效配置），使用 `APP_ENCRYPTION_KEY` 以 AES-256-GCM 加密持久化 API Key，并提供受登录态保护的查询、保存与删除接口。所有响应只回显脱敏字段（`hasApiKey`、`apiKeyLast4`），绝不泄露明文 Key 或密文；编辑配置时若未切换提供商且留空 `apiKey`，自动保留原有加密 Key。前端「设置 → 模型配置」弹窗切换为直连服务端接口，彻底停止在 `localStorage` 持久化明文 Key。

**Blocked by:** 01: 轻量邮箱密码认证与加密密钥基础设施闭环

**Status:** done

- [x] 数据库幂等创建 `user_model_configs` 表（`user_id` 为主键兼级联外键，存 `provider`、`model`、`base_url`、`api_key_ciphertext`、`api_key_last4`、`updated_at`）
- [x] `GET /api/model-config`、`PUT /api/model-config`、`DELETE /api/model-config` 均需登录（未登录返回 `401`），且查询/保存响应绝不包含明文 `apiKey` 或密文
- [x] 同提供商修改模型名或 Base URL 且 `apiKey` 留空时保留原有加密 Key；切换至需要 Key 的新提供商或首次配置时若未填 `apiKey` 返回 `400 API_KEY_REQUIRED`；免 Key 提供商（如本地 Ollama）允许空 Key 保存
- [x] 前端设置弹窗「模型配置」Tab 改为从服务端拉取脱敏状态并回显 `hasApiKey` / 末 4 位掩码，不再读写 `localStorage` 中的 `codetutor.modelConfig`；退出登录时同步清空前端内存中的模型配置态
- [x] 后端集成测试验证库内存储密文无明文 Key、接口永不回传明文 Key、多用户配置互不可见以及留空保留/切换校验规则；前端 E2E 验证保存、掩码回显、编辑保留与清除配置完整流程
