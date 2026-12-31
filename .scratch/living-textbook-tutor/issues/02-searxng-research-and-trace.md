# 02: 零额外 Key 自主联网调研（SearXNG 容器 + SSRF 安全网页抓取 + 透明调研轨迹）

**What to build:** 让私教在不要求用户申请任何第三方搜索 API Key 的前提下具备自主联网搜索与网页正文精读能力。通过本地容器编排一键拉起自托管 SearXNG 元搜索引擎（与 PostgreSQL、Redis 并列），配合后端带严格 SSRF 防护与正文清洗的网页抓取服务，使 OpenAI、Anthropic、Gemini、DeepSeek 与本地 Ollama 获得一致的联网调研体验（并支持用户在对话中直接粘贴 URL 供私教研读）。调研过程以可折叠的「调研轨迹」卡片实时流式展示在对话中并持久化，系统设置中的「系统状态」面板同步监控 SearXNG 连通性与延迟，搜索不可用或单页抓取失败时优雅降级不阻断对话。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 本地容器编排配置新增自托管 SearXNG 服务容器并预置开启 JSON 接口的配置文件，单条命令即可与 PostgreSQL、Redis 同步启动，通过环境变量对接后端，无需配置第三方搜索 API Key
- [ ] 后端实现自主联网搜索（`web_search`）与网页正文抓取（`fetch_webpage`）能力并注册为主 Pi Agent 工具：支持关键词去重检索、HTML 清洗提取紧凑 Markdown/纯文本与最大字符截断，并支持识别学习者在消息中直接粘贴的 URL 进行抓取
- [ ] 网页抓取服务实施严格安全防护：仅允许 `http:` / `https:` 协议，DNS 解析后拦截本地回环、链路本地与私有内网网段（防 SSRF），并限制最大重定向次数、单次超时与最大响应字节数
- [ ] SearXNG 未启动、网络超时或单页反爬失败时工具返回结构化软失败而非致命异常，主对话与后续内容生成优雅降级继续执行，并在调研轨迹中透明标记跳过状态
- [ ] 扩展后端健康检查与统一设置弹窗的「系统状态」面板，并列展示 PostgreSQL、Redis 与 SearXNG 的连通状态与延迟，明确区分核心存储故障与搜索调研降级
- [ ] 扩展基于 Redis Stream 的结构化 SSE 协议新增 `research_step` 事件，对话区实时渲染可折叠「调研轨迹」卡片（展示搜索关键词、抓取域名/标题与完成或跳过状态）并持久化到回合记录以便刷新与历史回看
- [ ] 补齐基于最外层本地 HTTP Stub / 可注入 `fetch` 边界的 Vitest 后端集成测试（覆盖 SearXNG 解析、HTML 正文提取、SSRF 拦截、降级与健康检查）及 Playwright 前端端到端测试（覆盖调研轨迹流式展开/折叠与系统状态展示）
