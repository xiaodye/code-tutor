# 01: 全栈骨架 Tracer Bullet

**What to build:** 用户通过一条本地命令配合容器编排即可同时启动前端应用、独立后端服务、PostgreSQL 与 Redis。打开浏览器即可看到左 40% 对话区、右 60% 三标签舞台（「交互课件」「源码对照」「记忆图谱」）的双栏沉浸式工作台，支持深色与浅色主题即时切换；前端通过代理直连后端健康检查端点实时确认 PostgreSQL 与 Redis 均已就绪；同时确立后端集成测试（真实 PG/Redis + Fake LLM 接缝）与前端浏览器端到端测试两条自动化基线。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Monorepo 结构划分为前端应用（TanStack Start + React + HeroUI v3 + Tailwind CSS v4）、独立后端服务（Hono + Drizzle ORM）与共享契约包（Zod + TypeScript），且无多余 BFF 转发层
- [ ] 根目录容器编排可一键启动 PostgreSQL 与 Redis，后端健康检查端点经开发代理透传后返回数据库与 Redis 的实时连通状态
- [ ] 双栏工作台（左 40% 对话流、右 60% 动态舞台三 Tab）在 SSR 与客户端渲染下均无 Hydration 警告，HeroUI 导航桥接 TanStack Router 实现无整页刷新切换
- [ ] Tailwind CSS v4 正确扫描 HeroUI v3 样式并按正确 CSS 层级顺序加载基础样式，生产构建下界面样式无丢失，明暗主题可一键切换
- [ ] 后端 Vitest 集成测试与前端 Playwright 浏览器端到端测试基线均能独立跑通

## Comments

- **UI 原型定型（2026-12-31）**：在 3 套结构化原型方案（A: 40/60 双栏沉浸 Split Stage / B: 全屏画布 + 浮层私教 / C: 三栏交互笔记本）中，已确认采用 **方案 A（Split Stage）**——紧凑顶栏（免 Key Demo 切换 + 账本入口 + 主题切换）、左 40% 对话流（含底部 `syncState` 静默状态条与源码引用跳转）、右 60% 三标签舞台。完整一次性原型已归档于分支 `prototype/ui-layout-variants`（`prototype-ui.html`），供实现阶段参考交互密度与信息层级。
