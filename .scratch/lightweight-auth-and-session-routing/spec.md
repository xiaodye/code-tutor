# 轻量用户认证、大模型 Key 加密存储与会话路由规格说明书

Status: done

## Problem Statement

当前 CodeTutor 处于无用户体系、无鉴权、无会话路由的全局单租户形态，存在三个直接影响安全性、多用户隔离与日常使用体验的问题：

1. **缺乏登录与用户体系，会话与账本数据全局混用**：所有学习会话、对话回合、活教材、交互式课件与 Token 观测账本都没有用户归属标识，任何人访问服务都会看到并修改同一套全局会话与用量记录，无法支持多人或私有公网部署。
2. **大模型 API Key 以明文存放与传输**：模型配置（包含真实 `apiKey`）目前明文存储在浏览器 `localStorage` 中，且每次发起对话、课件自修复与重新生成都会在请求体里明文发给后端，既暴露于 XSS 风险，也缺乏服务端加密落库与脱敏回显机制。
3. **前端路由缺少会话 ID**：应用只有 `/` 与 `/memory` 两条路由，新建或切换会话仅更新前端内存状态而不更新 URL，导致无法通过链接直达指定会话、刷新页面难以精准回到当前会话，也无法用浏览器前进/后退在会话间切换。

## Solution

在不引入重型第三方认证平台的前提下，构建一套轻量、安全、与现有同源代理架构天然契合的闭环方案，并**保持记忆图谱模块完全解耦不动**：

1. **轻量邮箱 + 密码认证与服务端 Session Cookie**：开放邮箱加密码注册（无邮箱验证），密码使用 Node 内置 `crypto.scrypt` 随机加盐哈希；服务端在 PostgreSQL 维护 `user_sessions`（仅保存随机 Token 的 SHA-256 哈希），通过 `HttpOnly; SameSite=Lax` Cookie 维持 30 天登录态，退出登录即删除记录立即失效。未登录访客仍可浏览内置只读示例（Dijkstra / Raft / Event Loop）。
2. **服务端按用户 AES-256-GCM 加密存储模型配置**：新增 `user_model_configs` 表（每用户一份当前生效配置），使用环境变量 `APP_ENCRYPTION_KEY`（所有环境启动强制校验、缺失即 Fail-Fast）以 AES-256-GCM 加密落库 API Key；前端彻底停止持久化明文 Key，仅展示脱敏信息（`hasApiKey` / `apiKeyLast4`）；对话、自修复与重生成接口改为后端直接解密当前用户的配置调用模型。
3. **核心学习数据严格按 `user_id NOT NULL` 隔离**：升级迁移时对尚无归属的遗留测试数据做一次性清理，并为会话（级联回合、活教材、交互式课件）与 Token 账本加上 `user_id NOT NULL` 约束；所有受保护接口未登录返回 `401`、越权访问他人资源统一返回 `404`（防止 ID 探测）。记忆图谱模块本次完全保持原状、彻底解耦。
4. **会话路由 `/sessions/$sessionId` 双向同步**：新增路径参数路由 `/sessions/$sessionId`，实现新建、切换、刷新、浏览器前进/后退与 URL 完全同步；根路径 `/` 按登录态与是否有会话智能定位；删除当前会话一律回到 `/`；未登录直访会话路由跳转 `/login`。

## User Stories

### 注册、登录、登出与访客体验

1. 作为未登录访客，我希望可以直接在 `/`（及 `/?demo=...`）体验只读内置示例（Dijkstra / Raft / Event Loop），以便在不创建账号的情况下先了解 CodeTutor 的交互效果。
2. 作为新用户，我希望通过邮箱加密码（至少 8 位）快速完成注册并自动登录，不需要等待邮箱验证，以便立即开始个人学习。
3. 作为已注册用户，我希望系统将邮箱统一 `trim` 并转小写后做唯一校验，避免大小写或首尾空格造成重复账号或登录失败。
4. 作为用户，我希望我的密码以随机盐 `scrypt` 哈希存储、比较使用恒定时间算法，避免明文密码泄露或时序攻击。
5. 作为已登录用户，我希望登录状态通过 `HttpOnly; SameSite=Lax` Cookie（有效期 30 天，HTTPS / 反代 HTTPS 下自动开启 `Secure`）保持，刷新页面后依然保持登录，且前端 JS 无法直接读取会话凭证。
6. 作为已登录用户，我希望点击退出登录后服务端立即销毁当前 Session 记录并清除 Cookie，使旧凭证即刻失效，且前端清理个人会话与模型配置内存状态。
7. 作为用户，我希望在左侧栏底部账号区通过弹窗完成登录/注册，也可以直接访问独立的 `/login` 路由完成登录或注册，以便在不同入口都能顺畅进入系统。

### 大模型 API Key 加密存储与脱敏使用

8. 作为已登录用户，我希望填写的大模型 API Key 仅通过 HTTPS/同源请求提交给服务端，由服务端使用 `APP_ENCRYPTION_KEY` 通过 AES-256-GCM（独立随机 IV 与 authTag）加密后存储在 PostgreSQL 中，而不是明文留在浏览器 `localStorage`。
9. 作为已登录用户，我希望重新打开「模型配置」弹窗时，界面只展示是否已配置 Key 以及末 4 位掩码（例如 `••••1234`），任何查询接口都绝不向前端回传明文 API Key。
10. 作为已登录用户，我希望在保持同一模型提供商的情况下只修改模型名称或 Base URL 并留空 API Key 时，系统自动保留我已保存的加密 Key，无需每次重新输入。
11. 作为已登录用户，当我切换到一个需要 API Key 的其他模型提供商时，我希望系统要求我填入对应提供商的新 Key，避免错用旧提供商的密钥。
12. 作为已登录用户，我希望清除模型配置后，服务端立即删除我的配置记录，之后发起实时私教请求时得到明确的「未配置模型」提示而不是静默失败。
13. 作为运维/开发者，我希望后端在**所有环境**（开发、测试、生产）启动时都强制校验 `APP_ENCRYPTION_KEY`（32 字节 hex 或 base64），缺失或格式非法直接报错退出，避免出现无密钥启动或重启后密文无法解密的问题。
14. 作为已登录用户，我希望发起私教对话、触发沙箱 Self-Healing 自修复或点击「重新生成」交互式课件时，前端不再需要在请求体里发送明文 API Key，而是由后端自动读取并解密我自己的配置。

### 多用户数据隔离与越权防护

15. 作为已登录用户，我希望我只能看到自己创建的个人学习会话、对话回合、活教材与交互式课件，完全看不到其他用户的任何记录。
16. 作为已登录用户，当我尝试通过直接修改 URL 或调用接口访问、更新、删除、修复、重生成或中断其他用户的会话/回合/课件时，我希望后端拒绝操作并返回 `404`（避免暴露他人资源是否存在）。
17. 作为未登录访客，当我直接调用受保护的会话、回合、课件、模型配置或账本接口时，我希望后端统一返回 `401` 未认证错误。
18. 作为已登录用户，我希望设置弹窗中的「系统状态 → Token 账本」只统计我自己的模型调用 Token 与耗时，不混入其他用户的用量。
19. 作为项目维护者，我希望升级数据库时只清理尚无归属（`user_id IS NULL`）的遗留无主测试数据一次，然后收紧 `user_id NOT NULL` 外键约束；之后的正常重启完全幂等，绝不误删任何真实用户数据。
20. 作为项目维护者，我希望本次改动完全不触碰记忆图谱模块（表结构、接口、异步蒸馏 Worker 与 `/memory` 页面），确保变更范围克制、低风险、可独立交付。

### 会话 URL 路由与导航定位

21. 作为已登录用户，我希望新建或点击左侧历史会话时，浏览器地址栏同步更新为 `/sessions/<sessionId>`，以便我一眼确认当前所在会话并可直接复制链接分享或收藏。
22. 作为已登录用户，我希望在 `/sessions/<sessionId>` 页面刷新后直接恢复并加载该会话的对话流、活教材与交互式课件，而不是跳回列表第一条。
23. 作为已登录用户，我希望使用浏览器的前进/后退按钮可以在切换过的会话之间自然跳转并同步加载内容。
24. 作为已登录用户，当我首次打开根路径 `/`（且未显式携带 `?demo=...`）时，如果我已有历史会话，希望自动跳转到最近一条 `/sessions/<sessionId>`；如果没有历史会话，则停留在 `/` 展示空态与新建引导。
25. 作为已登录用户，当我显式点击左侧「内置示例」时，我希望 URL 切换为 `/?demo=<demoId>`（或保持 `/` 示例态），不会误触发向个人会话的重定向。
26. 作为已登录用户，当我删除当前正在浏览的 `/sessions/<sessionId>` 会话时，我希望页面一律跳转回 `/`，并且不会立刻又被重定向到另一条历史会话。
27. 作为未登录访客，当我直接访问 `/sessions/<sessionId>` 时，我希望被引导至 `/login`（可携带回跳目标），登录成功后能够继续访问或按默认策略落位。

## Implementation Decisions

### 1. 环境变量与加密基础能力

- **强制主密钥校验**：后端环境变量校验新增必填 `APP_ENCRYPTION_KEY`，接受 32 字节（64 位 hex 或标准 base64）密钥；**开发、测试、生产所有环境**缺失或长度非法均直接 Fail-Fast 启动失败。同步在环境变量示例文件、Compose 编排配置及后端测试 harness 中补齐说明与测试用固定密钥。
- **对称加密模块**：基于 Node 内置 `crypto` 提供 `encryptSecret` / `decryptSecret`（`aes-256-gcm`，每次加密生成随机 12 字节 IV，序列化格式包含版本号、IV、authTag 与密文，方便未来密钥轮换或格式升级），并派生 `last4` 掩码供脱敏展示。
- **密码哈希模块**：基于 Node 内置 `crypto.scrypt`（随机 16 字节 salt）与 `crypto.timingSafeEqual` 封装密码哈希与校验。

### 2. 数据库 Schema 与一次性安全迁移

新增两张表，并给两张既有业务表增加 `user_id` 外键列：

- **`users`**：`id` (UUID PK)、`email` (TEXT UNIQUE NOT NULL，统一存小写 trim 值)、`password_hash` (TEXT NOT NULL)、`created_at`、`updated_at`。
- **`user_sessions`**：`id` (UUID PK)、`user_id` (UUID FK -> `users.id` ON DELETE CASCADE NOT NULL)、`token_hash` (TEXT UNIQUE NOT NULL，存 32 字节随机 token 的 SHA-256 hex)、`expires_at` (TIMESTAMPTZ NOT NULL)、`created_at`、`last_seen_at`。
- **`user_model_configs`**：`user_id` (UUID PK & FK -> `users.id` ON DELETE CASCADE)、`provider` (TEXT NOT NULL)、`model` (TEXT NOT NULL)、`base_url` (TEXT NULL)、`api_key_ciphertext` (TEXT NULL)、`api_key_last4` (TEXT NULL)、`updated_at`。（每用户一份当前生效配置；本地 Ollama 等免 Key 提供商允许密文与 `last4` 为空。）
- **`learning_sessions` 与 `token_usage_ledger` 扩列与约束**：
  - 幂等检测：若列 `user_id` 不存在或仍可空且存在 `user_id IS NULL` 的遗留无主记录，则先清理遗留无主记录（`learning_sessions` 级联清理其回合、课件、活教材；`token_usage_ledger` 清理无主行），再将 `user_id` 设为 `NOT NULL` 并建立指向 `users.id` 的外键与索引。
  - `learning_sessions` 上建立 `(user_id, updated_at DESC)` 索引；`token_usage_ledger` 上建立 `(user_id, scene, created_at DESC)` 索引。
  - **不动** `concept_nodes`、`concept_edges`、`learning_evidences` 与 `system_settings`。

### 3. 认证中间件、Cookie 与 CORS 契约

- **Cookie 约定**：Cookie 名称（如 `ct_session`），属性 `HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`；当请求协议为 `https` 或反向代理头 `x-forwarded-proto` 为 `https` 时自动附加 `Secure` 属性（兼容本地 HTTP 与线上 HTTPS）。
- **认证接口**：
  - `POST /api/auth/register`：校验邮箱与密码（≥ 8 位），创建用户 + 写入 Session + 设置 Cookie，返回 `201 { user }`；邮箱已存在返回 `409 EMAIL_ALREADY_EXISTS`。
  - `POST /api/auth/login`：校验邮箱密码（失败统一返回 `401 INVALID_CREDENTIALS`，不区分账号是否存在），创建 Session + 设置 Cookie，返回 `200 { user }`。
  - `POST /api/auth/logout`：删除当前 `user_sessions` 记录（若存在）并清除 Cookie，返回 `200 { ok: true }`。
  - `GET /api/auth/me`：未登录返回 `401 UNAUTHORIZED`（或由前端按 401 识别为访客态，避免额外报错噪声），已登录返回 `200 { user: { id, email, createdAt } }`。
- **鉴权中间件**：按 Cookie 中的 token 哈希查询未过期 `user_sessions` 并关联 `users`，写入 Hono 上下文 `currentUser`。`/api/health` 保持匿名可访问（供容器健康检查与状态指示灯使用）。
- **CORS 策略**：将 `/api/*` 的 `origin: '*'` 调整为支持 `credentials: true` 的安全策略（同源代理无需通配；显式回显同源或配置的受控 Origin）。

### 4. 模型配置契约与调用链路收敛

- **模型配置接口（均需登录，未登录 `401`）**：
  - `GET /api/model-config`：返回 `{ configured: false }` 或 `{ configured: true, config: { provider, model, baseUrl, hasApiKey, apiKeyLast4, updatedAt } }`（永不返回明文 Key 或密文）。
  - `PUT /api/model-config`：接受 `{ provider, model, baseUrl?, apiKey? }`。若 `provider` 与当前已存记录一致且 `apiKey` 为空/未传，则保留既有 `api_key_ciphertext` 与 `api_key_last4`；若 `provider` 发生变化或首次配置，且目标提供商需要 Key，则必须提供非空 `apiKey`，否则返回 `400 API_KEY_REQUIRED`。保存时加密写入 `user_model_configs` 并返回脱敏视图。
  - `DELETE /api/model-config`：删除当前用户的配置记录，返回 `200 { deleted: true }`。
- **解除前端明文透传**：
  - `POST /api/sessions/:id/turns`、`POST /api/labs/:id/heal`、`POST /api/labs/:id/regenerate` 将请求体中的 `modelConfig` 改为不再需要（共享 Schema 可彻底移除或降级忽略，以直接移除为准确保安全收敛）；后端内部通过当前 `currentUser.id` 读取并解密 `user_model_configs` 传给 `pi-ai` / 课件服务。
  - 若当前用户尚未保存配置，返回 `400 MODEL_CONFIG_REQUIRED`，前端收到后引导打开「设置 → 模型配置」。
- **前端存储清理**：移除 `localStorage` 中 `codetutor.modelConfig` 的全部读写；退出登录时清空内存中的会话列表、当前会话内容与脱敏模型配置状态。

### 5. 数据隔离与归属校验边界

- **仓储与服务签名收敛**：`sessionRepo` 所有查询/更新/删除/详情方法与 `ledgerService` 写入/汇总方法均显式接收 `userId`，在 SQL `WHERE` 子句层面对 `user_id` 强过滤。
- **统一越权语义**：
  - `/api/sessions` 列表只返回当前用户会话；新建会话自动绑定 `currentUser.id`。
  - `/api/sessions/:id`（GET/PATCH/DELETE）、`/api/sessions/:id/turns`、`/api/turns/:turnId/stream`、`/api/turns/:turnId/abort`、`/api/labs/:id`、`/api/labs/:id/snapshot`、`/api/labs/:id/heal`、`/api/labs/:id/regenerate` 均按 `currentUser.id` 验证资源归属，不存在或属于他人一律返回 `404`。
  - `/api/observability/ledger` 仅聚合当前用户的 `token_usage_ledger` 记录；`tutorService`、`labService` 调用 `ledgerService.record` 时始终透传当前会话所属的 `userId`。
  - 内存态 SSE 中断控制与断线重放（`readActiveTurnResume`）也需校验当前回合所属用户，防止跨用户订阅。

### 6. 前端认证 UI 与 `/sessions/$sessionId` 路由

- **认证交互形态**：
  - 左侧栏底部（设置按钮旁/上方）新增轻量账号区域：未登录显示「登录 / 注册」按钮弹出认证 Modal（支持登录/注册 Tab 切换）；已登录显示邮箱摘要与退出登录菜单/按钮。
  - 新增独立 `/login` 路由（复用同一个认证表单组件，支持 `?redirect=` 安全站内相对路径回跳）。
- **会话路由设计**：
  - 新增 `/sessions/$sessionId` 路由，与主学习舞台共享同一舞台组件。
  - 路由与工作台状态双向同步：切换/新建会话调用路由导航进入 `/sessions/$sessionId`；直接访问、刷新或前进/后退到 `/sessions/$sessionId` 时驱动加载对应会话详情（如返回 `404` 显示友好空态/未找到提示）。
  - 根路径 `/` 规则：
    - 未登录：展示默认内置示例（支持 `?demo=<id>`）。
    - 已登录且带 `?demo=<id>`：展示对应内置示例，不重定向。
    - 已登录且无 `?demo=`：首次进入 `/` 时若存在历史会话且并非刚从「删除当前会话」跳转回来，则自动导航至最新一条 `/sessions/$sessionId`；若无历史会话则停留在 `/` 展示空态与新建引导。
  - 删除当前正在浏览的 `/sessions/$sessionId` 时：携带一次性抑制自动重定向标志跳回 `/`，确保停留在 `/` 而不会立刻跳去另一条会话。
  - 未登录直访 `/sessions/$sessionId` 时：重定向至 `/login?redirect=/sessions/<sessionId>`（仅允许站内 `/sessions/` 等安全相对路径，防止开放重定向）。
  - 收到 `lab_generated` SSE 事件时：仅在当前不在该会话舞台时跳转回对应 `/sessions/$sessionId`（不再硬编码跳回 `/`）。
  - 保持 `/memory` 路由与原有记忆图谱代码零修改。

### 7. 关键共享形状示意（供各切片对齐）

```ts
/** 当前登录用户的公开脱敏信息 */
interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
}

/** 服务端返回的脱敏模型配置视图（绝不含明文 apiKey） */
interface PublicModelConfig {
  provider: ModelProvider;
  model: string;
  baseUrl?: string;
  hasApiKey: boolean;
  apiKeyLast4: string | null;
  updatedAt: string;
}
```

## Testing Decisions

### 测试接缝策略（沿用项目两条最高层测试接缝，不新增冗余接缝）

1. **后端系统边界接缝（Vitest 集成测试）**：
   - 运行真实 Hono 应用 + 真实 PostgreSQL + 真实 Redis，仅在最外层 `pi-ai` 模型流边界注入确定性 Fake Stream。
   - 测试 harness 注入测试专用的 32 字节 `APP_ENCRYPTION_KEY`，并补充认证助手（注册/登录获取 Cookie）。
2. **前端浏览器边界接缝（Playwright E2E 测试）**：
   - 运行真实浏览器 DOM 与真实 `iframe srcDoc` 沙箱，仅在 HTTP/SSE 网络边界拦截响应。
   - 更新网络 stub 以支持认证接口、脱敏模型配置与 `/sessions/$sessionId` 路由测试。

### 验证重点（只断言外部行为，不耦合内部实现）

- **加密与认证**：`APP_ENCRYPTION_KEY` 缺失或非法时启动校验失败；注册/登录/重复邮箱/弱密码/退出吊销/刷新保持态/Cookie `HttpOnly` 与 `SameSite=Lax` 属性；数据库 `users.password_hash` 不含明文密码、`user_sessions.token_hash` 不含原始 token。
- **密钥加密与脱敏**：数据库 `user_model_configs.api_key_ciphertext` 不含明文 API Key；`GET /api/model-config` 响应不含明文 Key 且正确返回 `hasApiKey` / `apiKeyLast4`；同提供商留空 Key 保留原配置；切换提供商缺少 Key 返回 `400`；前端 `localStorage` 不再写入 API Key。
- **多用户隔离与迁移**：用户 A/B 双账号互不可见彼此的会话、回合、课件与 Token 账本；未登录访问受保护接口返回 `401`；越权访问他人资源统一返回 `404`；未配置模型调用对话/修复/重生成返回 `400 MODEL_CONFIG_REQUIRED`；升级迁移在存在遗留无主数据时清理并加上 `NOT NULL`，重启二次运行幂等不丢新用户数据。
- **前端路由定位**：切换/新建会话更新 URL 为 `/sessions/$sessionId`；刷新与前进/后退准确恢复会话；未登录访问 `/` 可体验只读示例，直访 `/sessions/$sessionId` 跳转 `/login`；已登录直访 `/` 自动跳最近会话（带 `?demo=` 时除外）；删除当前会话一律回 `/`。

### 测试先例（Prior Art）

- 沿用现有后端集成测试 harness（真实 PG + Redis + Fake LLM Stream）与既有 Playwright E2E 套件风格，在需要登录态的既有测试中通过统一认证 helper/stub 获取登录态，保证 CI 全绿。

## Out of Scope

1. **记忆图谱模块改造**：本次**完全不修改** `concept_nodes` / `concept_edges` / `learning_evidences`、`memory-distill.worker.ts`、`/api/memory/*` 以及 `/memory` 前端页面，待后续单独迭代解耦处理。
2. **邮箱验证、找回密码 / 重置密码邮件流与第三方 OAuth 登录**（如 GitHub / Google 登录）。
3. **每用户按提供商保存多套独立 API Key 或团队/组织级协作共享会话**。
4. **图形验证码、复杂 RBAC 权限体系或独立风控网关**。

## Further Notes

- **存量部署升级**：远程 Mac Mini（`docker-compose.yml`）上线前必须在部署环境中配置固定的 32 字节 `APP_ENCRYPTION_KEY`，并注意一旦确定不要随意更换（更换会导致已加密落库的旧 API Key 无法解密，需用户重新录入）。
- **分支与交付**：须按仓库约定从 `main` 切出独立分支（确认与当前未合并分支的关系），完成各切片并通过 GitHub PR 交付，人工 Review 后合并。
