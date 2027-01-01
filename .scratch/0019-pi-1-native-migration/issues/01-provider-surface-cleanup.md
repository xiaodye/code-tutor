# 01: Provider 支持面收口：移除 Ollama、统一 Google Provider 标识

**What to build:** 设置界面、共享模型配置契约、服务端接口和模型配置适配路径只面向 OpenAI、Anthropic、Google、DeepSeek 四种 Provider。用户不再看到 Ollama 选项、本地模型文案或无 Key 保存分支；旧的 `gemini` Provider 值也不再生效，Google 模型通过 `google` 标识配置和调用。保存配置、切换 Provider、自定义 Base URL、同 Provider 保留旧 Key 和非法值拒绝都保持清晰一致。当前没有使用 Ollama 或旧 `gemini` 标识的存量用户，因此不新增数据迁移。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 设置界面只展示 OpenAI、Anthropic、Google、DeepSeek 四种 Provider，不再出现 Ollama 选项、本地模型说明、本地端口占位地址或“可留空 Key”文案
- [ ] 共享模型配置契约中的 Provider 枚举只保留 `openai`、`anthropic`、`google`、`deepseek`；`ollama` 与 `gemini` 作为非法值被接口校验拒绝
- [ ] 所有受支持 Provider 在首次配置或切换到新 Provider 时都必须填写 API Key；同一 Provider 下修改模型名或 Base URL 且留空 Key 时仍保留原加密 Key
- [ ] 自定义 Base URL 对所有受支持 Provider 仍为可选能力，保存、读取与脱敏展示行为不退化
- [ ] 服务端模型配置适配直接使用 Google Provider 标识，不再存在 `gemini → google` 的名称映射；同时删除 Ollama 的 Provider 默认值、免 Key 占位逻辑和本地模型分支
- [ ] Google（Gemini）模型仍可通过 `google` Provider 正常解析与调用，OpenAI、Anthropic、DeepSeek 的现有配置行为不变
- [ ] 浏览器端模型配置测试与后端模型配置集成测试更新为四种 Provider，并覆盖旧值拒绝、无 Key 拒绝、同 Provider 保留 Key 和多用户隔离
- [ ] 不新增数据库迁移文件，不执行数据清理或 Provider 值转换；部署前由维护者确认目标环境没有残留的 `ollama` 或 `gemini` 记录
