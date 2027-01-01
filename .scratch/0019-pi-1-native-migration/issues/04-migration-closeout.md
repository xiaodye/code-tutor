# 04: 迁移收口：文档、依赖审计与真实 Provider 冒烟

**What to build:** 仓库达到可发布的迁移完成状态：当前文档准确说明新的 Pi 运行库、Node 要求和受支持 Provider；依赖清单没有旧 Pi scope、兼容入口、TypeBox 或未使用的运行时包；完整静态检查与测试通过；维护者用真实 API Key 对四种受支持 Provider 分别完成文本流与工具调用冒烟验证并留下结果。

**Blocked by:** 02: Pi 1.x 原生运行时迁移：移除旧 scope 与兼容入口；03: 工具 schema 迁到 Pi 原生 schema，移除 TypeBox

**Status:** blocked

- [x] 当前 README 与架构说明反映 `@earendil-works` 1.x 运行库、Pi 1.x 原生模型运行时和 Node `>=22.19.0` 要求
- [x] 当前产品文档不再把 Ollama 描述为受支持选项，不再出现旧 `gemini → google` 名称映射、旧 Pi scope 或兼容入口说明
- [x] 依赖审计确认没有 `@mariozechner/*`、Pi 兼容入口、TypeBox 或未使用的 Pi marketplace 包；锁文件反映最终依赖
- [x] 仓库级 lint、格式检查、类型检查与测试全部通过
- [ ] 使用真实 API Key 对 OpenAI、Anthropic、Google（Gemini）、DeepSeek 四种 Provider 各完成一次文本流与至少一次工具调用冒烟验证，结果记录在交付说明中
- [x] 确认没有新增数据库迁移、没有改写历史会话为 Pi 消息格式，已有会话仍可加载并继续对话

## Comments

- 2027-01-02: 文档、依赖审计、全量静态检查、shared/server 测试与 Playwright E2E 已完成；真实 Provider 冒烟待具备凭据的维护者补做。当前环境未配置 `OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY` 与 `DEEPSEEK_API_KEY`，因此尚未记录四家 Provider 的文本流与工具调用结果。
- 2027-01-02: 使用本地 `.env` 中的 DeepSeek 真实 Key 完成 DeepSeek 冒烟。配置为 `MODEL_PROVIDER=deepseek`、`MODEL_ID=deepseek-v4-flash`、`BASE_URL=https://api.deepseek.com`；该模型未收录于 Pi 1.12 目录，按产品回退元数据（`openai-completions`）解析且 `catalogHit=false`。文本流请求真实成功：`stopReason=stop`，输出 `PI1_TEXT_OK`，usage 为 input=25 / output=4 / total=29。Pi 1.x Agent 工具调用冒烟真实成功：模型调用本地 `echo_probe` 工具，工具执行 `isError=false`，参数 `pi-1-smoke` 正确回传，最终助手 `stopReason=stop`。剩余 OpenAI、Anthropic、Google（Gemini）仍需各自真实 API Key 后补做。
