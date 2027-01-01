# 02 — 按用户隔离知识图谱并移除私教/Worker 依赖

Status: open
Blocked by: 01

## 背景

知识图谱目前是全局单例：`concept_nodes`、`learning_evidences`、`concept_edges` 都没有 `user_id`，`/api/memory/*` 也没有 `requireAuth`。私教回合每轮都会读取全图并把薄弱概念注入 prompt；Worker 启动了一个从未有生产者的记忆蒸馏消费者。产品决定把它保留为独立的 Beta 功能，切断核心依赖并补齐用户隔离。

## 要做的事

- **Schema 与迁移**：`concept_nodes` 增加 `user_id`（NOT NULL，外键 `users.id`，级联删除），删除全局 slug 唯一约束，改为 `(user_id, slug)` 唯一；必要时补按用户查询的索引。按仓库规范用 drizzle-kit 生成结构迁移。旧图谱数据无法归属用户，先写一个 `drizzle-kit generate --custom` 数据迁移清空 `concept_nodes`（依赖边与证据随现有外键级联删除），再生成加列/约束的迁移；两个迁移及快照、journal 一并提交。
- **Repository/Service**：`apps/server/src/repositories/memory.repository.ts` 与 `services/memory.service.ts` 的所有图谱操作都接收并强制使用 `userId`：列表、建节点、建边、改节点、按用户自动 seed。边两端必须都属于当前用户；跨用户访问按不存在处理（沿用现有错误语义）。`seedDemoGraphIfEmpty(userId)` 只检查并写入当前用户的图谱。
- **路由鉴权**：`routes/memory.ts` 对所有 `/memory/*` 加 `requireAuth`，从 `currentUser` 取用户 id 传给 service。未登录返回 401。
- **切断私教依赖**：从 `createTutorService` 的参数、`app.ts` 的装配中移除 `memoryRepo`；删除 `tutor.service.ts` 中 `weakConceptSummary` 的预加载与 `[历史薄弱概念参考]` prompt 注入。私教回合不得再读取图谱。
- **移除死 Worker**：删除 `apps/server/src/queue/memory-distill.worker.ts` 及其导出（含 `createMemoryDistillQueue`、`MEMORY_DISTILL_QUEUE_NAME`），删除 `worker.ts` 中的注册与 ledger 参数；`worker.ts` 保留 `createWorkerRuntime` 骨架，更新日志与注释。删除仅依赖该模块的测试（`distillation-and-ledger` 文件在工单 01 处理掉账本断言后若只剩蒸馏内容，则整体删除）。检查引用，确保没有残留导入。
- **测试**：
  - 更新 `apps/server/test/memory.integration.test.ts` 为登录态调用（harness 支持 `authenticate()` 与 cookie），覆盖按用户 seed、DAG 环检测、手动修改、session 关联。
  - 增加至少一条隔离测试：未登录访问返回 401；用户 A 无法读取/修改用户 B 的节点，无法用 B 的节点建边。
  - 检查并更新 `apps/server/test/user-isolation.integration.test.ts`、`tutor-sse.integration.test.ts` 等构造 tutor 依赖的测试，去掉 `memoryRepo` 等已删除参数。
- 不做前端 Beta 标识（工单 03），不改 Token 统计相关（工单 01）。

## 注意

- 图谱所有查询必须带 `userId`，不能先查全表再在内存里过滤用户数据。
- 私有图谱的 slug 唯一性只约束同一用户，不同用户可以使用相同 slug。
- 迁移的 `NOT NULL` 必须在清空旧数据之后才能成功；新用户 seed 仍保留（按用户）。
- 保持现有 API 响应结构（`MemoryGraphResponse` 等）不暴露 `user_id` 也可。

## 验收

- `concept_nodes.user_id` 存在且 NOT NULL；`(user_id, slug)` 唯一；旧迁移在空库与已有共享数据的库上都能自动应用。
- `/api/memory/*` 未登录为 401，两个用户互不可见、互不可改。
- 私教回合不再访问图谱，`tutor.service.ts` 不再出现 `memoryRepo`/`weakConceptSummary`。
- 默认 Worker 不注册任何记忆蒸馏消费者，死代码模块与引用已清理。
- `pnpm -r typecheck` 与受影响 server 集成测试通过。
