# WarmTutor 架构说明

> 面向想快速理解仓库的开发者与评审者。本文以当前仓库代码为准；README 或设计文档中先于实现的部分，统一列在[当前实现边界](#8-当前实现边界)一节。
>
> 最后整理：2027-01-02

## 目录

- [1. 全局视角](#1-全局视角)
- [2. 目录与进程职责](#2-目录与进程职责)
- [3. 数据模型](#3-数据模型)
- [4. 核心后端接口](#4-核心后端接口)
- [5. Agent 业务流程](#5-agent-业务流程)
- [6. 前端与交互课件沙箱](#6-前端与交互课件沙箱)
- [7. 学习闭环](#7-学习闭环)
- [8. 当前实现边界](#8-当前实现边界)
- [9. 代码索引](#9-代码索引)

## 1. 全局视角

WarmTutor 是一个面向计算机、数学、物理、金融等硬核概念的 TypeScript Monorepo。它把三件事连在一起：

- **苏格拉底式私教**：主对话 Agent 结合教材与交互课件的实时状态继续追问，不读取知识图谱。
- **双向交互课件**：课件运行在隔离的 `iframe` 沙箱中，操作状态可以回流，运行时错误在课件旁展示为可复制诊断。
- **可审查知识图谱（Beta，独立模块）**：概念节点保存前置依赖、证据链与 FSRS 记忆参数；图谱按用户隔离，不参与私教回合。

可以把运行时分四个角色：

> **主 Agent 负责教学对话与课件读写（工具内校验），PostgreSQL 保存可恢复状态，Redis 承载事件流与队列，TanStack Start 负责页面与路由。**

![WarmTutor 系统架构](architecture/01-system-architecture.svg)

[SVG 源文件](architecture/01-system-architecture.svg)

几个贯穿全局的设计取舍：

- **浏览器直连 Hono**：TanStack Start 只做 UI、路由和 SSR，`/api/*` 与 SSE 直接透传到独立 Hono 进程，不写 BFF，也不通过 TanStack Server Function 二次中转流式响应。
- **主 Agent 工具内课件写入与校验**：创建与更新课件由主 Agent 提交完整单文件 HTML，经确定性静态校验后保存；成功结果只向模型返回 `labId`、标题、目标、状态等精简元数据，已有源码按需读取。完整 HTML 只出现在当前回合的工具交互中，不进入后续普通教学回合的默认历史重建。
- **数据库是可恢复状态的唯一来源**：任务、教材、课件、画布快照与历史修复计数都写入 PostgreSQL；Redis 里的 SSE 流只是有 TTL 的事件缓冲。
- **共享协议是前后端接口约定的唯一来源**：请求、响应、SSE 事件、TutorBridge 消息都定义在 `packages/shared`，前后端共用。
- **数据库结构只有一个修改入口**：所有表定义位于 `schema.ts`，迁移经 `db:generate` 生成并随代码提交。

## 2. 目录与进程职责

| 位置 | 职责 |
| :--- | :--- |
| [`apps/web`](../apps/web) | TanStack Start SSR、TanStack Router、工作台、记忆图谱、客户端 `iframe` 沙箱 |
| [`apps/server`](../apps/server) | 独立 Hono API、Pi Agent 子系统、SSE、业务服务、Drizzle 仓储；另有 BullMQ Worker 运行时入口（当前仅骨架） |
| [`packages/shared`](../packages/shared) | Zod 请求/响应接口约定、领域类型、领域常量、SSE 与 TutorBridge 协议 |
| [`apps/server/drizzle`](../apps/server/drizzle) | 版本化迁移 SQL、Drizzle 快照与 journal |
| [`deploy`](../deploy)、[`infra`](../infra)、[`scripts`](../scripts) | 生产 nginx / Docker、SearXNG 配置、部署与运维脚本 |

三个主要进程：

| 进程 | 入口 | 作用 |
| :--- | :--- | :--- |
| Web | Vite / TanStack Start | SSR 首屏与浏览器内工作台；开发时把 `/api` 代理到 Hono |
| API | [`index.ts`](../apps/server/src/index.ts) | Hono HTTP 服务、Pi Agent 回合、SSE 流、领域读写 |
| Worker | [`worker.ts`](../apps/server/src/worker.ts) | 仅保留 BullMQ 运行时骨架（死信队列连接与优雅停机），当前不注册任何后台消费者 |

开发时根脚本会同时启动 server、worker 和 web。前端代理配置见 [`vite.config.ts`](../apps/web/vite.config.ts)；服务端启动与 `worker` 启动都会先执行迁移，迁移失败即终止。

开发、CI 与构建运行时要求 Node 版本 `>=22.19.0`（Pi 1.x 的最低要求）；容器默认使用 `node:22-alpine`，CI 固定使用 Node 22.19.0。

### 关键不变量

1. **不写 BFF**：SSE 流必须直接连通 Hono 和浏览器。
2. **浏览器专有组件只在客户端挂载**：`iframe` 沙箱、React Flow、Mermaid 等避免在 SSR 阶段渲染。
3. **主 Agent 工具内课件写入与校验**：完整 HTML 只出现在当前回合的工具交互与按需读取结果中，不进入后续普通教学回合的默认历史重建。
4. **数据库结构只改 [`schema.ts`](../apps/server/src/db/schema.ts)**：变更必须伴随生成迁移，禁止启动时手写 DDL。
5. **权限隔离依赖用户归属与登录校验**：会话、回合、课件查询按 `userId` 校验；知识图谱由 `concept_nodes.user_id` 归属，`/api/memory/*` 统一挂载 `requireAuth`，跨用户访问按不存在处理。接口层仍需各自挂载鉴权中间件。

## 3. 数据模型

共 11 张表，集中定义在 [`schema.ts`](../apps/server/src/db/schema.ts)，分为四组：

| 分组 | 表 | 作用 |
| :--- | :--- | :--- |
| 用户与鉴权 | `users`、`user_sessions`、`user_model_configs` | 账号、30 天登录 Session、每用户一份模型配置 |
| 学习会话主链 | `learning_sessions`、`learning_turns`、`interactive_labs`、`lesson_documents` | 会话、对话回合、交互课件、活教材 |
| 记忆图谱（Beta） | `concept_nodes`、`concept_edges`、`learning_evidences` | 每用户独立的概念节点、前置依赖 DAG、学习证据链 |
| 系统配置 | `system_settings` | 系统键值配置 |

![WarmTutor 数据库 ER 模型](architecture/03-data-model.svg)

[SVG 源文件](architecture/03-data-model.svg)

### 建模取向

**关系型表结构，加上 JSONB 承载 AI 输出。**

会话、回合、课件、活教材是稳定的关系骨架；教材章节、引用、工具调用、调研轨迹、画布快照、证据载荷等易随模型输出演进的内容放入 JSONB：

- `lesson_documents.sections` / `citations`：有序章节与引用清单。
- `learning_turns.tool_calls` / `research_steps` / `change_cards` / `snapshot`：可审查的执行轨迹。
- `interactive_labs.html` / `snapshot`：完整单文件源码与最近画布状态。
- `learning_evidences.payload`：证据关联的会话、章节等结构化上下文。

### 主链关系

- 一个用户有多个会话；一个会话有多个回合、多个交互课件，但只有一份活教材。
- 一个课件记录归属会话，保留生成它的回合、完整 HTML、状态与历史自动修复计数（兼容字段）。
- 一个回合可以关联一个课件，并保存当时的画布快照与选中的教材段落。
- 概念节点之间通过 `concept_edges` 形成有向无环图；节点与 `learning_evidences` 是一对多。
- 概念节点属于用户，`(user_id, slug)` 在同一用户内唯一；每个用户首次读取图谱时按用户自动写入演示种子，互不影响。证据与依赖边通过概念节点继承所有权，所有读取和写入都带当前用户过滤。
- 历史共享图谱数据没有可归属的用户：迁移 `0003` 先清空概念节点（证据与依赖边随级联删除），迁移 `0004` 为 `concept_nodes` 增加 `user_id` 与 `(user_id, slug)` 唯一约束。

### 真实外键与逻辑关联

数据库中的外键主要约束 `user_id`、`session_id`、`concept_id` 等归属关系。以下三个字段属于**应用层逻辑互指**，不是 PostgreSQL 外键：

- `learning_sessions.active_lab_id` → `interactive_labs.id`
- `learning_turns.lab_id` → `interactive_labs.id`
- `interactive_labs.turn_id` → `learning_turns.id`

这能降低写入时的循环依赖，但也意味着跨表一致性依赖 service / repository 维护，数据库不会自动帮忙检查。

### FSRS 与 DAG

- 手动修改掌握度时，会调用 `ts-fsrs` 重新计算 stability、difficulty、state、reps、lapses 与下次复习时间。
- 读取图谱时，实时计算每个节点的 `retrievability` 百分比。
- 写前置依赖边前，使用 PostgreSQL `WITH RECURSIVE` 检测自环与传递环，见 [`memory.repository.ts:490`](../apps/server/src/repositories/memory.repository.ts#L490)。

## 4. 核心后端接口

接口全部挂在 `/api` 下，由 [`app.ts`](../apps/server/src/app.ts) 统一组装。

| 分组 | 核心接口 | 说明 |
| :--- | :--- | :--- |
| 鉴权 | `POST /api/auth/register`、`login`、`logout`；`GET /api/auth/me` | Cookie Session；Token 在服务端只存 SHA-256 |
| 模型配置 | `GET` / `PUT` / `DELETE /api/model-config` | 每个用户一份；仅支持 OpenAI、Anthropic、Google、DeepSeek 四种 Provider，首次配置或切换 Provider 均要求 API Key；API Key 用 AES-256-GCM 加密存储，接口只回传脱敏信息 |
| 会话 | `GET` / `POST /api/sessions`；`GET` / `PATCH` / `DELETE /api/sessions/:id` | 会话列表、详情、标题/当前课件更新、删除 |
| 对话 | `POST /api/sessions/:id/turns`；`GET /api/turns/:turnId/stream`；`POST /api/turns/:turnId/abort` | 发起回合返回 SSE；支持断线重连与中断 |
| 课件 | `GET /api/labs/:id`；`PATCH /api/labs/:id/snapshot`；`POST /api/labs/:id/regenerate`；`POST /api/labs/:id/heal` | 读取、静默同步快照；旧 regenerate/self-healing 路由已无前端调用方，待 07 清理 |
| 记忆（Beta） | `GET /api/memory/graph`；`POST /api/memory/nodes`、`edges`；`PATCH /api/memory/nodes/:id` | 独立模块；全部需要登录且只操作当前用户图谱；图谱读取、节点/边写入、掌握度/备注手动修正 |
| 健康检查 | `GET /api/health` | PostgreSQL/Redis 健康检查（无需登录） |

### SSE 约定

`POST /api/sessions/:id/turns` 的响应是 `text/event-stream`，响应头包含 `X-Turn-Id`。后续断线重连使用：

```http
GET /api/turns/:turnId/stream
Last-Event-ID: <redis-stream-id>
```

事件名对应 `TutorSsePayload.type`，覆盖：

- 生命周期：`turn_started`、`turn_completed`、`turn_aborted`、`error`
- 文本流：`thinking_delta`、`text_delta`
- 工具与调研：`tool_start`、`tool_end`、`research_step`
- 活教材：`lesson_stream_delta`、`lesson_updated`、`lesson_change_card`
- 课件：`lab_generated`、`lab_updated`、`lab_healing_status`、`lab_healed`

路由实现见 [`routes/sessions.ts`](../apps/server/src/routes/sessions.ts) 和 [`routes/labs.ts`](../apps/server/src/routes/labs.ts)。`/heal` 在客户端带 `Accept: text/event-stream` 时返回 SSE，否则返回普通 JSON。

### 两个容易忽略的点

- **活教材没有独立 CRUD 接口**。它由主 Agent 调用 `create_living_textbook` / `patch_living_textbook` 写入；前端通过会话详情和 SSE 获取。
- **流式事件可重放，但数据库才是最终数据来源**。Redis Stream 有 1 小时 TTL；回合正文、工具调用和模型状态最终都会回写 `learning_turns`。

## 5. Agent 业务流程

### 有 workflow，但不是 workflow 引擎

WarmTutor 没有引入独立的 workflow 配置或持久化图状态机。它分为两层：

- **外层**是确定性的回合管线：鉴权、创建记录、启动 Agent、收尾、持久化、发布 SSE。
- **内层**是模型驱动的工具循环：由 LLM 决定下一步调用什么工具，直到给出最终回答。

![WarmTutor Agent 工作流](architecture/02-agent-workflow.svg)

[SVG 源文件](architecture/02-agent-workflow.svg)

### 外层：回合管线

1. 校验会话归属和当前用户的模型配置。
2. 写入一条 `user` 或 `milestone` 回合，再写入一条 `assistant` 且 `status=streaming` 的回合。
3. 创建活跃回合句柄，HTTP 路由立即挂接 SSE。
4. [`tutor.service.ts`](../apps/server/src/services/tutor.service.ts) 通过单一 `for await` 循环消费 [`runTutorAgent`](../apps/server/src/agent/tutor-agent.ts) 对外暴露的 `AsyncGenerator<TutorSsePayload>`，在全链路唯一一处完成状态归并与写入 Redis Stream。
5. 收尾时主 Agent 等待同一回合启动的后台课件任务，再产出 `turn_completed` / `turn_aborted` / `error`；`tutor.service.ts` 同步将最终正文、思考、工具调用、调研步骤、变更卡和课件 ID 写入 `learning_turns` 并释放活跃句柄。

中断由 `POST /api/turns/:turnId/abort` 触发，会取消底层 Agent 与独立子调用，并把已生成内容以 `aborted` 状态保存。

### 内层：Pi Agent 子系统与工具循环

服务端全部 AI 编排资产收拢在 [`apps/server/src/agent/`](../apps/server/src/agent/index.ts) 子系统内，采用「三子目录（`model/`、`prompts/`、`tools/`）+ 顶层编排」的扁平分层，并通过 [`agent/index.ts`](../apps/server/src/agent/index.ts) 统一暴露对外门面。`agent/` 子系统保持严格单向依赖，内部零反向导入 Redis SSE 总线、HTTP 路由或数据库底层客户端。

主 Agent 是单个 `@earendil-works/pi-agent-core` 的 `Agent`，在 [`agent/tutor-agent.ts`](../apps/server/src/agent/tutor-agent.ts) 中装配原生 `AgentTool` 并在唯一一处订阅 `AgentEvent`，统一收口活教材增量流追踪器（[`agent/lesson-stream-tracker.ts`](../apps/server/src/agent/lesson-stream-tracker.ts)）的补尾与后台异步课件任务，对外仅暴露单一 `AsyncGenerator<TutorSsePayload>`。

模型调用统一经由 [`agent/model/runtime.ts`](../apps/server/src/agent/model/runtime.ts) 内的进程级 `@earendil-works/pi-ai` `Models` 集合：只注册 OpenAI、Anthropic、Google、DeepSeek 四个 Provider，模型目录、Provider 协议、鉴权解析与流式调度由 Pi 负责；同模块提供 `resolvePiModel`（内置目录命中时复用元数据，目录外使用产品回退元数据，并保留有效的 DeepSeek 别名语义）、`resolvePiApiKey` 与未完成停止原因判定 `isIncompletePiStopReason`。每个模型请求都显式注入当前用户解密后的 API Key，不解析服务器环境变量作为用户 Key。所有系统提示词 Markdown 与模板展开逻辑集中于 [`agent/prompts/`](../apps/server/src/agent/prompts/index.ts)（构建时同步复制至 `dist/agent/prompts/`）。

会话历史仍以 WarmTutor 的领域回合保存在 PostgreSQL；用户、里程碑与助手正文回合只在发起模型请求时经 [`agent/context.ts`](../apps/server/src/agent/context.ts) 投影为 Pi 1.x 消息，Pi 的 API、Provider、模型名称、Usage 与停止原因不会写入会话表。

可用工具按单工具单文件拆分为原生 Pi `AgentTool` 工厂（位于 `agent/tools/`），参数使用 `@earendil-works/pi-schema` 定义，由 Pi Agent 运行时统一校验与转换。工具内部零传输层感知，进行中展示文案内聚在原生 `label`，执行摘要与领域产物内聚在返回值 `details`（过程进度走原生 `onUpdate`）：

| 类别 | 工具 | 执行与重放声明 | 作用 |
| :--- | :--- | :--- | :--- |
| 活教材 | `create_living_textbook`、`patch_living_textbook` | `sequential` / `never` | 首轮生成完整多章节教材；按 `sectionId` 局部修改 |
| 交互课件 | `create_interactive_lab`、`read_interactive_lab`、`update_interactive_lab` | 写工具 `sequential` / `never`；读工具 `parallel` / `safe` | 主 Agent 提交完整 HTML 创建或原地更新（工具内静态校验）；按 ID 读取当前会话已保存源码 |
| 调研 | `web_search`、`fetch_webpage` | `parallel` / `safe` | 通过 SearXNG 检索，抓取并清洗公网网页正文 |

工具条件装配见 [`agent/tools/index.ts`](../apps/server/src/agent/tools/index.ts)，主对话事件循环见 [`agent/tutor-agent.ts`](../apps/server/src/agent/tutor-agent.ts)。

### 动态上下文注入

每次发送给模型前，`convertToLlm` 会剥离 `toolResult.details` 中的领域大对象（防止完整 HTML 或活教材正文污染主对话上下文），并把以下上下文临时附加到最后一条用户消息副本前：

- 最新课件画布快照、当前会话已挂载的课件摘要；
- 里程碑事件；
- 当前教材大纲；工作台明确提供的当前章节或划词引用章节注入对应正文（不扫描用户文本中的章节名或 ID）；
- 划词引用的原文、章节坐标与意图。

用户消息中的标题、ID 与 URL 原样交给模型，不再重复抽取或拼接链接；需要研读网页时由模型调用 `web_search` / `fetch_webpage`。

这些内容只存在于当次 LLM 请求里，不会污染持久化的回合正文。私教回合不读取知识图谱，这些上下文也不包含图谱节点；图谱是独立的 Beta 模块。实现见 [`agent/context.ts:94`](../apps/server/src/agent/context.ts#L94)。

### 课件读写与校验

创建和更新课件由主 Agent 通过工具完成。`create_interactive_lab` 与 `update_interactive_lab` 接收完整单文件 HTML，调用同一个确定性校验器 [`lab-html-validator.ts`](../apps/server/src/agent/lab-html-validator.ts)，通过后才写入 PostgreSQL 并发布 `lab_generated` / `lab_updated`；失败时把诊断作为工具错误返回给主 Agent，由同一轮修正后重提，未通过的候选不落库，修订失败保留已保存版本。

跨轮修改时，主 Agent 先调用 `read_interactive_lab` 按 ID 读取当前会话内已保存的源码与元数据；读取与写入都校验会话归属。完整 HTML 只在当前回合的工具交互中出现，后续普通教学回合只带精简课件元数据。

```text
主 Agent 提交完整 HTML（创建 / 更新工具）
  → 确定性 HTML 静态校验
  → 通过：写入 PostgreSQL，发布 lab_generated / lab_updated
  → 失败：工具返回诊断且不写入，主 Agent 同一轮修正后重提
```

校验包括：完整 HTML 结构、`<style>` / `<script>` 成对闭合、内联脚本语法预检、禁止外部 CDN 与内联 ESM 外链。

工作台「重新生成」已转为显式的主 Agent 对话重做请求，由主 Agent 读取保存的教学要求并调用更新工具原地重做；旧 `POST /api/labs/:id/regenerate` 与 self-healing 路由已无前端调用方，待 07 清理。

### SSE 与持久化

- SSE 事件写入 Redis Stream，支持同进程实时广播与 `Last-Event-ID` 重放。
- 浏览器断开连接不会取消 Agent；重新连接可继续消费事件。
- Agent 回合结束后，正文、thinking、工具调用、调研步骤、变更卡和课件 ID 都落到 PostgreSQL。
- `getSessionDetail` 返回会话、历史回合与课件，作为刷新页面后的恢复依据。

## 6. 前端与交互课件沙箱

### 前端状态分层

- **TanStack Start / Router**：SSR 首屏、文件路由、工作台与记忆图谱页面。
- **TanStack Query**：会话列表、模型配置等服务器状态。
- **Zustand**：消息、舞台模式、当前课件、运行时诊断与桥接观测快照等本地运行时状态。
- **WorkbenchProvider**：网络请求、SSE 消费、用户动作编排与会话现场复位。
- **内置 Demo**：6 套免登录、免 API Key 的示例由本地 HTML 与本地引导回复运行，不调用真实模型。

浏览器专有组件只在客户端挂载，防止 SSR hydration 报错。

### 沙箱的四层边界

1. **Client-Only 挂载**：`SandboxFrame` 在服务端渲染占位，在浏览器里才创建 `iframe`。
2. **用 `srcDoc` 装载单文件 HTML**：`buildSandboxSrcDoc` 会在 `<head>` 注入样式、离线库和桥接脚本，在末尾追加根画布主题保护样式。实现见 [`build-srcdoc.ts:221`](../apps/web/src/sandbox/build-srcdoc.ts#L221)。
3. **用 `sandbox="allow-scripts"` 做源隔离**：不授予 `allow-same-origin`，`iframe` 是不透明源，课件不能读取父页面 DOM、Cookie、localStorage。
4. **用 `postMessage` 通信**：消息带协议标识、版本和当前 `iframe` 实例专属的随机 `channelToken`；宿主同时校验 `event.source`、协议、版本和 token，见 [`SandboxFrame.tsx:95`](../apps/web/src/sandbox/SandboxFrame.tsx#L95)。

![沙箱时序图](architecture/04-sandbox-runtime.svg)

[SVG 源文件](architecture/04-sandbox-runtime.svg)

### 注入内容

`srcDoc` 的注入内容包括：

- 宿主当前的 `--ct-*` 主题变量与 Design Kit 基础样式；
- KaTeX、Mermaid、Chart.js；
- 只有检测到课件脚本或内联事件处理器引用 `THREE` 时，才条件注入 Three.js；
- `window.TutorBridge` 及主题、错误、通信监听；
- 文档末尾的主题保护样式，强制根画布跟随宿主明暗主题。

### TutorBridge 双通道

| 通道 | 课件 API | 宿主行为 |
| :--- | :--- | :--- |
| 静默状态 | `syncState(snapshot, reason)` | 250ms 防抖，更新状态并 `PATCH /labs/:id/snapshot`，不触发 LLM |
| 主动里程碑 | `emitMilestone(kind, summary, snapshot)` | 实时个人会话中创建带 milestone 的回合，触发私教点拨 |
| 运行时错误 | 注入的 `error` / `unhandledrejection` 监听 | 记录并展示当前课件的运行时诊断（不自动发起对话或修复） |
| 主题 | `onThemeChange(listener)` | 宿主通过 `theme_change` 消息推送，热切换不重载 `iframe` |

`syncState` 的高频调用只保存状态，不发送对话消息；下一次用户提问时，前端会把最新快照放进请求，后端也会在请求没有快照时回退到数据库中的课件快照。`emitMilestone` 才会真正唤醒主 Agent，见 [`workbench-provider.tsx:1104`](../apps/web/src/state/workbench-provider.tsx#L1104)。

### 运行时报错与对话修复入口

1. `iframe` 通过 `window` 的 `error` 与 `unhandledrejection` 捕获异常，向宿主发送 `runtime_error`。
2. 宿主按课件与当前渲染版本记录最近一次诊断，在课件旁以纯文本展示标题、可选中的错误消息、可用的行列号，堆栈默认折叠。异常出现、展开堆栈与复制都不会发起模型回合、自动修复请求或课件写入。
3. 学习者可一键复制标题、消息、行列号与堆栈，或手动选中文本，再粘贴到私教对话并补充复现步骤和预期结果。只有学习者发送消息后才进入主 Agent 的 HTTP/SSE 对话回合，由主 Agent 读取并更新课件。
4. 新版课件通过 `lab_updated` 事件到达后替换 `iframe` 并清除旧版诊断；切换课件时显示与该课件、该渲染版本对应的诊断。

旧的 `POST /api/labs/:id/heal` 与相关子调用链已无前端调用方，待 07 清理。核心实现见 [`workbench-provider.tsx`](../apps/web/src/state/workbench-provider.tsx)、[`LearningStage.tsx`](../apps/web/src/components/LearningStage.tsx) 与 [`runtime-diagnostic.ts`](../apps/web/src/sandbox/runtime-diagnostic.ts)。

### 主题与 CSS 变量

- `srcDoc` 最初以当前主题生成。
- 之后宿主只通过 `postMessage` 发送 `theme_change` 和整套 CSS 变量，不重建 `iframe`。
- 课件通过 `TutorBridge.onThemeChange` 重新读取 CSS 变量，并重绘 Canvas / Chart.js。
- 只有课件 HTML 本身变化时，才用新的 `updatedAt` 改变 `iframe` 的 `key` 并重建。

### 安全边界

`allow-scripts` 解决的是**同源访问隔离**，不是网络隔离。静态校验禁止外部 `<script>`、`<link>` 与内联 ESM import，但当前没有 CSP 或出网白名单；课件代码仍然可以通过图片、beacon 或 `fetch` 发起网络请求。如果威胁模型包含“模型生成恶意 HTML”，这是下一步需要加固的部分。

## 7. 学习闭环

产品闭环是：

```text
诊断 → 实验 → 记忆 → 复习
```

当前代码中的对应关系：

- **诊断与实验**：主 Agent 生成活教材与交互课件；课件通过 `syncState` 回流操作状态，通过 `emitMilestone` 主动触发点拨；错误在课件旁显示为可复制诊断，由学习者决定何时通过对话请求修复。
- **记忆读取与修正（Beta）**：React Flow 展示概念图谱、掌握度、FSRS 可提取性和证据链；用户可手动修改掌握度或备注，后端同一事务写入证据并更新 FSRS。该模块与私教回合无耦合，图谱 API 需要登录并按用户隔离。
- **图谱与教学解耦**：私教回合不读取图谱，prompt 不注入概念或薄弱项；教学回合结束后也不会自动写入图谱。图谱是独立的 Beta 模块，不是主教学链路的必经步骤。
- **复习调度**：到期或薄弱的节点会计入左侧图谱入口的角标；用户可从节点回跳来源教材，或开启针对性复习会话。手动掌握度修改会更新 `next_review_at`。

知识图谱的自动化仍有明确边界：教学回合不会自动写入图谱证据，也不会把图谱注入 prompt；沿前置依赖递归回溯根因尚未实现。详见下一节。

## 8. 当前实现边界

以下判断基于当前代码，不代表 README 或设计文档描述的目标态。

1. **知识图谱是独立 Beta 模块，与私教回合解耦。** `concept_nodes` 按 `user_id` 隔离，`/api/memory/*` 统一挂载 `requireAuth`；私教回合不读取图谱，prompt 不注入图谱内容，教学结束也没有自动写入图谱的后台任务。界面入口与图谱页均有静态 Beta 标记。
2. **“沿前置依赖回溯薄弱根因”尚未实现。** 现有 `WITH RECURSIVE` 查询只用于写入前置边前的环检测；复习入口来自前端对到期/薄弱节点的计数，以及围绕单个节点手动开启的新会话。
3. **沙箱是渲染隔离，不是出网隔离。** `allow-scripts` 能阻止访问父页面，但目前没有 CSP 或网络白名单，不能把它当成完整的恶意代码执行沙箱。

## 9. 代码索引

| 主题 | 入口 |
| :--- | :--- |
| 数据库结构 | [`schema.ts`](../apps/server/src/db/schema.ts) |
| Hono 组装与依赖注入 | [`app.ts`](../apps/server/src/app.ts) |
| Agent 子系统对外门面 | [`agent/index.ts`](../apps/server/src/agent/index.ts) |
| 主对话 Agent 与单一事件流 | [`agent/tutor-agent.ts`](../apps/server/src/agent/tutor-agent.ts) |
| 历史投影与动态上下文注入 | [`agent/context.ts`](../apps/server/src/agent/context.ts) |
| 原生 Pi 工具装配与单工具工厂 | [`agent/tools/index.ts`](../apps/server/src/agent/tools/index.ts) |
| 活教材流式增量追踪 | [`agent/lesson-stream-tracker.ts`](../apps/server/src/agent/lesson-stream-tracker.ts) |
| 旧课件生成/修复独立子管线（待 07 清理） | [`agent/lab-subagent.ts`](../apps/server/src/agent/lab-subagent.ts) |
| HTML 强校验 | [`agent/lab-html-validator.ts`](../apps/server/src/agent/lab-html-validator.ts) |
| Pi 1.x 模型运行时与配置适配 | [`agent/model/runtime.ts`](../apps/server/src/agent/model/runtime.ts) |
| 独立 Pi 1.x 子调用基座 | [`agent/model/subcall.ts`](../apps/server/src/agent/model/subcall.ts) |
| 提示词资产与模板展开 | [`agent/prompts/index.ts`](../apps/server/src/agent/prompts/index.ts) |
| 私教回合生命周期与 SSE 归并 | [`tutor.service.ts`](../apps/server/src/services/tutor.service.ts) |
| 课件持久化、状态机与自愈熔断 | [`lab.service.ts`](../apps/server/src/services/lab.service.ts) |
| SSE 事件总线 | [`sse-bus.ts`](../apps/server/src/redis/sse-bus.ts) |
| 记忆图谱仓储与 DAG | [`memory.repository.ts`](../apps/server/src/repositories/memory.repository.ts) |
| 工作台状态与网络编排 | [`workbench-provider.tsx`](../apps/web/src/state/workbench-provider.tsx) |
| 沙箱组件 | [`SandboxFrame.tsx`](../apps/web/src/sandbox/SandboxFrame.tsx) |
| `srcDoc` 注入 | [`build-srcdoc.ts`](../apps/web/src/sandbox/build-srcdoc.ts) |
| BullMQ Worker 运行时入口 | [`worker.ts`](../apps/server/src/worker.ts) |

相关文档：[README](../README.md)、[设计哲学与核心差异化](design-rationale.md)、[部署说明](deploy-mac-mini.md)。
