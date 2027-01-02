<p align="center">
  <img src="docs/brand/warmtutor-banner.png" alt="WarmTutor — 面向硬核概念的跨学科学习工作台" width="100%" />
</p>

# WarmTutor

> 面向硬核概念的跨学科学习工作台：用苏格拉底式私教与双向交互课件把「追问 → 动手推演」连成学习闭环，并以独立的 Beta 记忆图谱扩展复习能力。

[在线体验](https://tutor.x-pages.cc.cd) · [设计说明](docs/design-rationale.md) · [品牌规范](docs/brand.md) · [部署文档](docs/deploy-mac-mini.md) · [MIT License](LICENSE)

WarmTutor 围绕**计算机、数学、物理、金融**等需要推演与实验的硬核概念展开学习。它不是只给答案的聊天框，也不是覆盖所有学科课程的通用平台：私教会结合你正在操作的课件继续追问，交互课件会把你的操作状态回流给私教，并在沙箱报错时把可复制的诊断显示在课件旁。另有一个独立的 Beta 记忆图谱（知识图谱），用前置依赖、证据链与 FSRS 记录和安排复习；它不从私教回合自动收集内容，私教也不会读取它。

**在线体验**：访问 [https://tutor.x-pages.cc.cd](https://tutor.x-pages.cc.cd)，`/` 是公开落地页（可在页面内直接试用内置交互课件），`/app` 是学习工作台。

## 核心能力

- **苏格拉底式私教**：主对话 Agent 结合活教材内容与交互课件的实时状态发起追问；遇到卡住、完成实验、重复出错等里程碑时给出针对性点拨，而不是一次性抛出整段讲解。
- **双向交互课件与运行时诊断**：课件运行在隔离沙箱中，通过 `window.TutorBridge` 把拖拽、调参、步进等操作状态回流给私教；沙箱异常会被捕获并显示在课件旁，学习者可复制标题、错误消息、行列号与堆栈，再自行粘贴到私教对话描述复现步骤与预期结果。课件由主 Agent 通过工具提交完整 HTML 并在工具内校验；完整 HTML 不进入后续普通教学回合的默认历史。
- **知识图谱（Beta，独立模块）**：服务端图谱需要登录并按用户隔离（所有 `/api/memory/*` 接口未登录返回 401），与私教回合无耦合——私教 prompt 不读取图谱，教学回合也不会自动写入图谱。每个用户首次读取时获得一份演示种子；图谱维护带前置依赖的概念节点、掌握度与证据链，用 `ts-fsrs` 计算复习时间，节点可查看证据链并手动修正掌握度。

核心学习按 **诊断 → 实验** 流转：先用问题与既有掌握度暴露缺口，再在可单步推演、可调参的交互课件里动手验证。独立的 Beta 记忆图谱另外提供 FSRS 复习与证据链查看，但目前不会从私教回合自动沉淀内容。

## 内置示例

当前内置 6 套免登录、免 API Key 的只读示例：

| 示例                         | 学科主题                           | 体验内容                                                                |
| ---------------------------- | ---------------------------------- | ----------------------------------------------------------------------- |
| Dijkstra / A* 寻路步进实验   | 计算机科学 · 图论与最短路算法      | 对比 Dijkstra 与曼哈顿启发式 A* 的扩展前沿、优先队列排序与边松弛过程    |
| Raft 选主与网络分区模拟器    | 计算机科学 · 分布式共识系统        | 击杀 Leader、制造网络分区、调节选举超时，观察 Term 与多数派投票流转     |
| JS Event Loop 宏微任务调度台 | 计算机科学 · JavaScript 运行时底层 | 单步推演 Call Stack、Microtask Queue 与 Macrotask Queue，并预测输出顺序 |
| 复利增长与 72 法则动态图     | 金融与经济学                       | 调整年化利率、通胀率与投资年限，对比名义复利、实际复利与单利基线        |
| 简谐振动与阻尼衰减模拟       | 物理                               | 调节刚度、质量与阻尼系数，对比欠阻尼、临界阻尼与过阻尼衰减曲线          |
| 地球自转、公转与四季成因     | 天文学与地球科学                   | 在 3D 太阳-地球系统中调节地轴倾角与公转日期，对比太阳直射点与二分二至   |

> **能力边界**：免 API Key 仅限内置示例。内置示例使用本地引导回复，不调用真实模型；真实 AI 教学需要注册并登录账号，在设置中配置模型提供商、模型名称与 API Key。当前支持 OpenAI、Anthropic、Google（Gemini）与 DeepSeek 四种 Provider，均要求填写 API Key；每种 Provider 都可选填自定义 Base URL，用于自建代理或兼容网关。OpenAI Provider 走 Pi 1.x 官方 Responses API（`/v1/responses`），自定义兼容网关需支持该协议；Anthropic、Google 与 DeepSeek 分别使用 Pi 官方对应的 Provider 协议。模型 API Key 会在服务端用 `APP_ENCRYPTION_KEY` 做 AES-256-GCM 加密后落库，接口只返回脱敏配置。

## 界面预览

以下截图来自真实应用的内置示例访客模式，不包含个人会话、账号或密钥信息。记忆图谱是独立 Beta 模块：服务端图谱需要登录并按用户隔离，访客模式的图谱截图展示的是浏览器本地的免 Key 演示种子，不代表服务端用户图谱。

_*学习工作台 · Dijkstra / A* 内置示例_*

![学习工作台：Dijkstra / A* 内置示例](docs/screenshots/workbench-dijkstra.png)

**双向交互课件 · Dijkstra 单步推演**

![交互课件：Dijkstra 单步推演网格](docs/screenshots/demo-dijkstra-lab.png)

**记忆图谱（Beta）· FSRS 掌握度与前置依赖**

![记忆图谱（Beta）：FSRS 掌握度与前置依赖](docs/screenshots/memory-graph.png)

**记忆图谱节点（Beta）· 证据链与手动修正**

![记忆图谱节点详情（Beta）：证据链与手动修正](docs/screenshots/memory-graph-detail.png)

**跨学科示例 · 复利增长与 72 法则**

![跨学科示例：复利增长与 72 法则交互课件](docs/screenshots/demo-compound-interest.png)

**跨学科示例 · 简谐振动与阻尼衰减**

![跨学科示例：简谐振动与阻尼衰减交互课件](docs/screenshots/demo-harmonic-motion.png)

## 快速开始

### 前置条件

- **Node.js 22.19+**（根包 `engines` 要求 `>=22.19.0`，Pi 1.x 的最低运行时要求）
- **pnpm 11.23**（根包 `packageManager` 固定为 `pnpm@11.23.0`）
- **Docker 与 Docker Compose**（启动本地 PostgreSQL、Redis 与 SearXNG）

### 本地启动

```bash
git clone https://github.com/xiaodye/warm-tutor.git
cd warm-tutor

# 1. 安装依赖
pnpm install

# 2. 准备环境变量：APP_ENCRYPTION_KEY 必填
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
# 将输出填入 .env 的 APP_ENCRYPTION_KEY

# 3. 启动基础设施（PostgreSQL、Redis、SearXNG）
pnpm dev:infra

# 4. 同时启动 Hono API、BullMQ Worker 运行时与前端（监听 4000）
pnpm dev
```

也可以用 `pnpm dev:all` 一步完成「启动基础设施 + 启动全栈开发服务」。

启动后访问：

- 公开落地页：<http://localhost:4000/>
- 学习工作台：<http://localhost:4000/app>
- 直达内置示例：<http://localhost:4000/app?demo=dijkstra>

开发前端会把 `/api/*` 代理到独立 Hono 后端（默认 `http://127.0.0.1:3001`），SSE 流式对话直接透传，不经过 TanStack Server Functions。服务端启动时会自动应用待执行的 Drizzle 迁移；新环境无需手工建表。

## 环境变量与本地端口

### 必需与常用环境变量

模板见 [`.env.example`](.env.example)。

| 变量                 | 默认值                                                         | 说明                                                                                                                                                                                                                                                        |
| -------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `APP_ENCRYPTION_KEY` | 无（**必填**）                                                 | 32 字节对称加密主密钥（64 位 hex 或标准 base64），用于 AES-256-GCM 加密存储用户的大模型 API Key。生成方式：`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`。生产环境一旦启用请勿随意更换，否则已落库的旧 API Key 将无法解密 |
| `DATABASE_URL`       | `postgresql://warm-tutor:warm-tutor@127.0.0.1:5433/warm-tutor` | PostgreSQL 连接串，保存用户、会话、活教材、按用户隔离的知识图谱与课件等数据                                                                                                                                                                                 |
| `REDIS_URL`          | `redis://127.0.0.1:6380`                                       | Redis 连接串，用于 SSE Stream 断线重放与 BullMQ Worker 运行时                                                                                                                                                                                               |
| `SEARXNG_BASE_URL`   | `http://127.0.0.1:8888`                                        | 自托管 SearXNG 基础地址，用于学习过程中的联网调研，无需第三方搜索 API Key                                                                                                                                                                                   |
| `SERVER_PORT`        | `3001`                                                         | Hono API 监听端口                                                                                                                                                                                                                                           |
| `SERVER_HOST`        | `127.0.0.1`                                                    | Hono API 绑定地址                                                                                                                                                                                                                                           |
| `API_PROXY_TARGET`   | `http://127.0.0.1:3001`                                        | 前端开发服务器 `/api` 代理目标                                                                                                                                                                                                                              |
| `CORS_ORIGINS`       | 无                                                             | 可选，额外放行的 CORS Origin（英文逗号分隔）                                                                                                                                                                                                                |

### 本地端口

| 服务           | 本地地址 / 端口              | 说明                                                      |
| -------------- | ---------------------------- | --------------------------------------------------------- |
| 前端开发服务器 | `http://localhost:4000`      | 根脚本 `pnpm dev` 启动，`/` 是公开落地页，`/app` 是工作台 |
| Hono API       | `http://127.0.0.1:3001`      | 独立后端，`/api/*` 与 SSE                                 |
| PostgreSQL     | `127.0.0.1:5433` → 容器 5432 | Docker Compose 默认端口映射                               |
| Redis          | `127.0.0.1:6380` → 容器 6379 | Docker Compose 默认端口映射                               |
| SearXNG        | `127.0.0.1:8888` → 容器 8080 | 自托管元搜索                                              |

## 架构概览

```text
浏览器
  ├─ /                     公开 SSR 落地页（TanStack Start）
  ├─ /app                  学习工作台（访客内置示例 / 登录后个人会话）
  ├─ /memory /sessions/:id
  └─ /api/* 与 SSE 直接透传（开发代理 / 生产 nginx）
        └─ Hono API（独立进程，默认 3001）
             ├─ PostgreSQL（Drizzle ORM；启动/worker 共用 runMigrations）
             │    └─ 含按用户隔离的 Beta 知识图谱
             ├─ Redis Stream + BullMQ
             │    ├─ SSE 事件缓冲、Last-Event-ID 断线重放、AbortController 中断
             │    └─ BullMQ Worker 运行时骨架（当前无后台消费者）
             ├─ Pi 1.x 原生模型运行时（@earendil-works/pi-ai Models / pi-agent-core）
             │    ├─ 主对话 Agent：苏格拉底式教学引导
             │    └─ 主 Agent 工具内课件写入与校验；读到完整源码仅限当前回合
             └─ SearXNG：自托管联网调研
```

### 项目结构

```text
apps/web           TanStack Start SSR 前端（落地页、工作台、Beta 记忆图谱、认证弹窗）
apps/server        独立 Hono API 与 BullMQ Worker 运行时（Agent、SSE、鉴权、Beta 知识图谱）
packages/shared    Zod 共享契约、领域类型与常量（前后端单一真相源）
apps/server/drizzle  Drizzle 生成并版本化的 SQL 迁移与快照
docs/              设计说明、品牌规范与部署文档
deploy/            生产网关（nginx）配置
infra/             本地 SearXNG 配置
scripts/           部署与运维脚本
```

### 主要技术栈与边界

- **前端**：TanStack Start（SSR + Nitro 产物）、TanStack Router、TanStack Query（服务端状态）、Zustand（本地 UI 与运行时状态）、HeroUI v3、Tailwind CSS v4、React Flow（Beta 记忆图谱）、Mermaid / KaTeX / highlight.js / Chart.js（活教材与交互课件）。
- **后端**：Hono、`@earendil-works/pi-agent-core`、`@earendil-works/pi-ai` 与 `@earendil-works/pi-schema`（Pi 1.x 原生模型运行时，仅注册 OpenAI、Anthropic、Google、DeepSeek 四个 Provider）、Drizzle ORM、PostgreSQL、`ioredis`、BullMQ、`ts-fsrs`。
- **共享契约**：请求 / 响应 Zod Schema 与领域类型放在 `packages/shared`，前端与后端共用，避免接口口径漂移。
- **认证与密钥保护**：邮箱 + 密码注册登录，基于 Cookie 会话；所有业务资源按用户隔离（知识图谱同样按 `concept_nodes.user_id` 隔离，所有 `/api/memory/*` 需要登录）；模型 API Key 使用 AES-256-GCM 加密落库，接口只返回脱敏信息。
- **SSE 流式对话**：独立 Hono 后端输出结构化 SSE，后端事件经 Redis Stream 缓冲，支持 `Last-Event-ID` 断线续传与中断；前端直接连接 SSE，不通过 TanStack Server Functions 二次中转。
- **知识图谱（Beta，独立模块）**：所有图谱 API 需要登录且只能读写当前用户自己的图谱；概念节点按 `user_id` 归属，证据与依赖边随节点继承所有权。它不参与私教回合，私教 prompt 不读取图谱，也没有教学结束后自动写入图谱的后台任务。图谱使用 PostgreSQL 递归 DAG 做写入前环检测，并实时计算 FSRS 可提取性。
- **部署形态**：`pnpm build` 产出前端 Nitro SSR 产物、共享包与后端编译产物；生产使用 Docker Compose 的 `deploy` profile 运行 `server`、`worker`、`web` 与 nginx `gateway`，由 Cloudflare Tunnel 暴露公网入口。详见 [部署文档](docs/deploy-mac-mini.md)。

## 常用命令

| 命令                                                               | 作用                                                                                    |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `pnpm dev`                                                         | 同时启动 Hono API、BullMQ Worker 运行时与前端（4000 端口）                              |
| `pnpm dev:infra`                                                   | 用 Docker Compose 启动 PostgreSQL、Redis 与 SearXNG                                     |
| `pnpm dev:all`                                                     | 先启动基础设施，再启动全栈开发服务                                                      |
| `pnpm build`                                                       | 依次构建 `shared`、`server`、`web`（含 Nitro SSR 产物）                                 |
| `pnpm typecheck`                                                   | 递归执行各包 TypeScript 类型检查                                                        |
| `pnpm lint`                                                        | oxlint 检查                                                                             |
| `pnpm format` / `pnpm format:check`                                | oxfmt 格式化 / 校验格式                                                                 |
| `pnpm check`                                                       | `lint` + `format:check` + `typecheck`                                                   |
| `pnpm test`                                                        | 运行 shared 测试与 server 集成测试（真实 PostgreSQL + Redis + BullMQ）                  |
| `pnpm test:e2e`                                                    | 运行 Playwright 浏览器 E2E（本地按需执行）                                              |
| `pnpm --filter @warm-tutor/server db:generate`                     | 修改 `schema.ts` 后生成并审查 Drizzle 迁移                                              |
| `pnpm --filter @warm-tutor/server db:migrate`                      | 运行编译产物中的迁移 CLI（生产 / CI 预执行）                                            |
| `pnpm --filter @warm-tutor/server db:migrate:dev`                  | 以源码方式执行同一迁移 CLI                                                              |
| `pnpm --filter @warm-tutor/server db:check`                        | 检查迁移目录与 Schema 是否漂移                                                          |
| `SMOKE_ALLOW_REAL_DB=1 pnpm --filter @warm-tutor/server smoke:lab` | 真实模型课件试跑（会迁移数据库、创建/删除临时用户并产生计费调用，仅用于可丢弃的本地库） |

VS Code 中保存文件时会由 oxc 扩展按 `.oxfmtrc.json` 自动格式化（单引号），与 `pnpm format` 保持一致。仓库已通过 [.vscode/settings.json](.vscode/settings.json) 将默认格式化器固定为 oxc，并在 [.vscode/extensions.json](.vscode/extensions.json) 中推荐安装该扩展；如果保存后出现双引号，请检查用户配置（包括正在使用的 VS Code Profile）是否存在把对应语言指向 Prettier 的语言级设置（语言级用户设置会覆盖全局工作区设置）。

## 测试说明

- **后端集成测试**：`pnpm test` 运行 `packages/shared` 与 `apps/server` 的 Vitest 用例，覆盖真实 PostgreSQL、Redis 与 BullMQ（含 Worker 运行时的队列连接与死信任务）；只在最外层 Pi 1.x 模型流边界注入确定性的 Fake Stream，不 mock 数据库、Redis 或 BullMQ。本地执行前请先 `pnpm dev:infra`，并在 `.env` 中提供 `DATABASE_URL`、`REDIS_URL` 与 `APP_ENCRYPTION_KEY`（测试 harness 在缺少时会使用固定测试密钥）。
- **前端 E2E**：`pnpm test:e2e` 使用真实 DOM、React Flow 与 `iframe srcDoc`，只在 HTTP/SSE 网络边界拦截响应；E2E 自带 API 桩 [apps/web/e2e/stub-api.mjs](apps/web/e2e/stub-api.mjs)，不需要启动真实后端。本地需要 Chrome，或先执行 `pnpm --filter @warm-tutor/web exec playwright install chromium`。
- **真实模型课件试跑**：`smoke:lab` 会在目标数据库执行迁移、注册并清理临时用户、写入真实 API Key 并产生计费模型调用，因此必须显式设置 `SMOKE_ALLOW_REAL_DB=1` 且只指向可丢弃的开发/测试数据库；结果记录在规格 `0022` 的工单 07 评论中。
- **CI 覆盖**：见 [`.github/workflows/ci.yml`](.github/workflows/ci.yml)。
  - `check-and-build`：Drizzle 迁移漂移检查、oxlint、oxfmt 格式校验、`pnpm build`（含路由树生成）与 `pnpm typecheck`。
  - `server-integration`：启动 PostgreSQL 17 与 Redis 7 服务容器后执行 `pnpm test`。
  - `deploy`：仅在 `main` 分支 push 或手动触发时，由 GitHub Actions 经 Tailscale 登录 Mac Mini 执行部署脚本。
  - **Playwright E2E 不进入 CI/CD**，在本地按需运行。

## 部署

- **生产体验**：[https://tutor.x-pages.cc.cd](https://tutor.x-pages.cc.cd)。`/` 是公开落地页，`/app` 是学习工作台。
- **部署入口**：[docs/deploy-mac-mini.md](docs/deploy-mac-mini.md) 描述了 GitHub Actions + Tailscale + Cloudflare Tunnel、Docker Compose `deploy` profile、环境变量以及手动重发 / 验收步骤。
- 部署流程只在 `main` 合并后由 CI 自动执行，贡献者 PR 阶段不需要、也不应自行触发生产部署。

## 贡献

欢迎提交 Issue 与 Pull Request。参与开发前请先阅读 [AGENTS.md](AGENTS.md)，其中说明了本仓库的分支、PR 与架构不变量。建议流程：

1. 从 `main` 切出独立分支（例如 `feat/your-feature`），不要直接在 `main` 提交。
2. 完成改动后运行 `pnpm check`；涉及共享逻辑或后端时运行 `pnpm test`；涉及前端交互或路由时按需运行定向 Playwright 用例。
3. 若修改数据库结构，请只修改 `apps/server/src/db/schema.ts` 并执行 `pnpm --filter @warm-tutor/server db:generate`，连同生成的 SQL、快照与 journal 一起提交。
4. 推送分支并通过 GitHub Pull Request 描述改动摘要与验证步骤，等待审查后合并。

当前产品定位与架构取舍见 [docs/design-rationale.md](docs/design-rationale.md)。历史 MVP 规格保留为阶段快照，不代表当前口径。

## 许可证

本项目以 [MIT License](LICENSE) 开源。

Copyright (c) 2027 xiaodye
