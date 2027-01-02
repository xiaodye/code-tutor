# WarmTutor — Agent 协作指南

WarmTutor 是一个面向计算机、数学、物理、金融等硬核概念的 TypeScript Monorepo（前端：TanStack Start + HeroUI v3 + Tailwind CSS v4；后端：独立 Hono + Pi Agent + Drizzle/PostgreSQL + Redis/BullMQ）。

## Git 与 PR 工作流

所有代码、配置与文档改动必须严格遵守：

1. **先切分支再开发**：每次改动前先从 `main` 创建独立分支，严禁直接在 `main` 分支提交或推送。分支名固定为 `<type>/<slug>`：
   - `<type>` 只能是 `feat`（新增或改变产品行为）、`fix`（修复缺陷）、`docs`（规格、工单、README 等纯文档）、`refactor`（不改变行为的重构）、`test`（仅测试）、`chore`（依赖、工具、配置与杂项）。
   - `<slug>` 使用小写英文与连字符（kebab-case），描述本次改动；可带对应的工单号前缀（如 `feat/01-tracer-bullet`）。
   - 一个分支只做一件事；同时涉及多类时，按主要交付物选择唯一的 `<type>`。禁止使用 `spec/`、`wip/`、`tmp/`、`update/` 等自定义前缀。
   - 现有历史分支不追溯改名；新建分支必须按此规则。
2. **未经用户明确允许不得 commit**：只有在用户于当前对话中明确表示可以提交时，才能执行 `git commit`，也不得通过 push 或创建 PR 变相提交。不得以“改动已完成”“检查已通过”或既有交付流程为由自行提交。未获允许时，保留未提交的工作区改动，向用户展示 diff 与验证结果并等待确认；获得提交许可后才可推送分支并创建 PR。
3. **通过 GitHub PR 交付**：推送分支并使用 `gh pr create` 创建指向 `main` 的 Pull Request，写明改动摘要与验证步骤。
4. **人工 Review 后合并**：保持 PR 开启等待用户审查。**严禁自行合并 PR**，除非用户在当前对话中明确指示你执行合并。

## 关键架构不变量

以下规则防止跨工单引入隐蔽回归：

- **直连透传，不写 BFF**：TanStack Start 只负责 UI、路由与 SSR；`/api/*` 与 SSE 直接代理到独立 Hono 后端，严禁通过 TanStack Server Functions 二次中转 SSE 流。
- **浏览器专有组件 Client-Only 隔离**：交互课件 `iframe` 沙箱与 React Flow 画布必须仅在客户端挂载，避免 SSR Hydration 报错。
- **Tailwind v4 样式规则**：全局 CSS 中显式添加 `@source` 扫描 `@heroui`（避免生产构建丢样式），并将 `@xyflow/react/style.css` 放在 `@import "tailwindcss";` 之后按正确 `@layer` 顺序引入。
- **Tailwind v4 主题变量简写**：任意值引用 `--ct-*` 主题变量时，一律使用 v4 的 CSS 变量简写，如 `text-(--ct-text)`、`bg-(--ct-surface)`、`border-(--ct-border)`、`ring-(--ct-accent)`、`outline-(--ct-accent)`、`ease-(--ct-ease)`；禁止旧式 `text-[var(--ct-text)]`、`border-[var(--ct-border)]` 等写法（会触发 `tailwindcss(suggestCanonicalClasses)`）。带透明度修饰时同样保持简写，如 `border-(--ct-border)/30`、`bg-(--ct-surface-2)/70`。
- **主 Agent 工具内课件写入与校验**：交互课件由主 Agent 通过 `create_interactive_lab` / `update_interactive_lab` 提交完整 HTML，工具执行确定性静态校验后才保存；已有源码由 `read_interactive_lab` 按需读取，成功写入后的模型侧结果只返回精简元数据。完整 HTML 仅出现在当前回合的工具交互与按需读取结果中，不进入后续普通教学回合的默认历史重建。
- **数据库结构单一真相与版本化迁移**：数据库结构只能在 `apps/server/src/db/schema.ts` 中修改；变更必须执行 `pnpm --filter @warm-tutor/server db:generate` 生成迁移，并连同 `apps/server/drizzle/` 的 SQL、快照与 journal 一起提交。禁止手写启动 DDL，禁止用 `ensureSchema` 承载升级；server/worker 启动、集成测试与 `db:migrate` 共用 `runMigrations`（Drizzle migrator + PostgreSQL advisory lock），迁移失败即终止启动。数据回填/清理等无法由结构 diff 表达的变更使用 `drizzle-kit generate --custom` 单独审查；禁止用 `drizzle-kit push` 改库。新环境无需手工迁移，启动时会自动应用待执行迁移。
- **数据库迁移命令职责边界**：
  - `db:generate`：修改 `schema.ts` 后生成并审查迁移文件（`drizzle-kit generate`），与 Schema 一起提交，由 CI 漂移检查兜底。
  - `db:migrate`：运行编译后的 `dist/db/migrate-cli.js`，供 CI/运维在启动前显式预执行迁移（生产产物中无 `tsx`）；`db:migrate:dev` 以源码方式执行同一 CLI 入口。
  - 启动自动迁移：server/worker 启动时 `await runMigrations` 应用待执行迁移，新环境零手工迁移即可启动；迁移失败进程直接退出。
- **两条最高层测试接缝**：
  - 后端集成测试跑真实 PostgreSQL、Redis 与 BullMQ，仅在最外层 Pi 1.x 模型流边界注入确定性 Fake Stream。
  - 前端 E2E 测试跑真实 DOM、React Flow 与 `iframe srcDoc`，仅在 HTTP/SSE 网络边界拦截响应。

## 代码注释规范（TSDoc）

提交 PR 前必须自检补齐，并在 `/code-review` 中作为硬性标准核查；注释以中文为主，关键技术术语保留英文，统一使用 TSDoc（`/** ... */`）：

- **类型、Schema 与数据建模逐字段注释**：所有导出的 `interface` / `type`、领域模型、Drizzle 表列定义与 Zod Schema 字段均须逐字段写 TSDoc（作为类型推导的单一真相源）。业务字段交代含义、单位、取值范围或约束；`id` / `createdAt` 等通用字段交代格式或业务归属（如 `/** 概念节点主键（UUID） */`），禁止无信息量的变量名复读。
- **业务函数与自定义 Hooks 写职责说明并保留 `@param` / `@returns` 标签**：所有非 UI 业务函数与自定义 React Hooks（如 `useTutorBridge`、`useSseStream`）须写顶部职责说明，并**始终列出每个参数的 `@param <name>` 与非 `void` 返回值的 `@returns` 标签**；标签后的说明文字按需填写——含义直观时留空（如 `@param id`、`@returns`，禁止复读变量名），仅当存在单位、约束、副作用或空值语义不直观时补写说明。
- **豁免与行内注释**：React UI 组件及其 Props 类型、单行局部 helper、测试文件与测试 Fixture 豁免 TSDoc；行内注释按需仅在逻辑不直观时解释“为什么”。

## 按需查阅指针（Context Pointers）

任务进入对应场景时再读取，不预加载：

- **MVP 需求、数据模型、验收标准或测试接缝细节** → `.scratch/code-tutor-mvp/spec.md`
- **规格目录的先后顺序与最新规格** → 新规格使用递增数字前缀 `NNNN-<slug>`，数字最大者为最新（当前为 `.scratch/0022-lab-runtime-error-reporting/`）；旧规格目录保持原名
- **架构取舍边界、非目标项或与 DeepTutor 的差异化** → `docs/design-rationale.md`
- **品牌命名、标志、颜色与资产使用规范** → `docs/brand.md`
- **已确认的主界面布局与交互密度（方案 A · 40/60 双栏沉浸）** → Git 分支 `prototype/ui-layout-variants`（`prototype-ui.html`）

## Agent skills

### Issue tracker

需求规格与工单以本地 Markdown 维护在 `.scratch/`。读取、更新或发布工单时，查阅 `docs/agents/issue-tracker.md`。新增规格使用下一个数字前缀目录 `.scratch/NNNN-<feature-slug>/`，编号只增不复用；不得调整旧编号，不得重命名旧规格目录，也不另建索引文件。

### Domain docs

单上下文仓库（根目录 `GLOSSARY.md` 与 `docs/adr/`）。界定领域术语或记录架构决策时，查阅 `docs/agents/domain.md`。
