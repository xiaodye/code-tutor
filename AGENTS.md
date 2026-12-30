# CodeTutor — Agent 协作指南

CodeTutor 是一个面向编程与 CS 深度学习的 TypeScript Monorepo（前端：TanStack Start + HeroUI v3 + Tailwind CSS v4；后端：独立 Hono + Pi Agent + Drizzle/PostgreSQL + Redis/BullMQ）。

## Git 与 PR 工作流

所有代码、配置与文档改动必须严格遵守：

1. **先切分支再开发**：每次改动前先从 `main` 创建独立分支（如 `feat/01-tracer-bullet`、`fix/sandbox-theme`）。严禁直接在 `main` 分支提交或推送。
2. **通过 GitHub PR 交付**：推送分支并使用 `gh pr create` 创建指向 `main` 的 Pull Request，写明改动摘要与验证步骤。
3. **人工 Review 后合并**：保持 PR 开启等待用户审查。**严禁自行合并 PR**，除非用户在当前对话中明确指示你执行合并。

## 关键架构不变量

以下规则防止跨工单引入隐蔽回归：

- **直连透传，不写 BFF**：TanStack Start 只负责 UI、路由与 SSR；`/api/*` 与 SSE 直接代理到独立 Hono 后端，严禁通过 TanStack Server Functions 二次中转 SSE 流。
- **浏览器专有组件 Client-Only 隔离**：交互课件 `iframe` 沙箱与 React Flow 画布必须仅在客户端挂载，避免 SSR Hydration 报错。
- **Tailwind v4 样式规则**：全局 CSS 中显式添加 `@source` 扫描 `@heroui`（避免生产构建丢样式），并将 `@xyflow/react/style.css` 放在 `@import "tailwindcss";` 之后按正确 `@layer` 顺序引入。
- **独立课件子调用防上下文污染**：交互 HTML 课件由独立 `pi-ai` 子调用生成，仅把精简元数据回传给主 `pi-agent-core` 对话，严禁将完整 HTML 写入主对话历史。
- **两条最高层测试接缝**：
  - 后端集成测试跑真实 PostgreSQL、Redis 与 BullMQ，仅在最外层 `pi-ai` 模型流边界注入确定性 Fake Stream。
  - 前端 E2E 测试跑真实 DOM、React Flow 与 `iframe srcDoc`，仅在 HTTP/SSE 网络边界拦截响应。

## 按需查阅指针（Context Pointers）

任务进入对应场景时再读取，不预加载：

- **MVP 需求、数据模型、验收标准或测试接缝细节** → `.scratch/code-tutor-mvp/spec.md`
- **架构取舍边界、非目标项或与 DeepTutor 的差异化** → `docs/design-rationale.md`
- **已确认的主界面布局与交互密度（方案 A · 40/60 双栏沉浸）** → Git 分支 `prototype/ui-layout-variants`（`prototype-ui.html`）

## Agent skills

### Issue tracker

需求规格与工单以本地 Markdown 维护在 `.scratch/`。读取、更新或发布工单时，查阅 `docs/agents/issue-tracker.md`。

### Domain docs

单上下文仓库（根目录 `GLOSSARY.md` 与 `docs/adr/`）。界定领域术语或记录架构决策时，查阅 `docs/agents/domain.md`。
