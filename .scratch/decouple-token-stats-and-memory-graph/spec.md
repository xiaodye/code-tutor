# Spec: 退役 Token 统计，隔离知识图谱并标记 Beta

Status: implemented
Branch: feat/decouple-token-stats-and-memory-graph

## 目标

1. 彻底删除 Token 统计功能：不再有账本表、统计 API、SSE usage 上报、前端用量状态与设置页展示。
2. 把知识图谱从核心学习链路中隔离出来，作为独立的 Beta 功能保留：
   - 脱离私教对话 prompt，私教回合不再读取图谱。
   - 按登录用户隔离数据，所有图谱 API 必须登录且只能访问自己的图谱。
   - 不再在生产 Worker 中启动从未接入生产者的记忆蒸馏消费者。
   - 在界面入口与图谱页面明确标注 Beta。
3. 同步更新 README 与架构文档，避免继续描述已删除的 Token 账本或未接入的蒸馏链路。

## 非目标

- 不重新设计知识图谱产品、FSRS 算法或证据链模型。
- 不实现新的 token 统计或替代性可观测性方案。
- 不删除学习会话、回合、活教材、交互课件等核心数据。
- 不清理历史 `.scratch` 下的旧 spec（属于历史记录）。
- 不自动合并 PR；交付后等待人工 Review。

## 决策

- **Token 统计不做兼容保留**：历史账本数据随表删除，不做导出或迁移；`usage` SSE 事件只服务于前端用量显示，一并删除。模型 provider 内部的 usage 字段不在此范围内。
- **现有共享知识图谱数据无归属，迁移时清空**：`concept_nodes` 没有 `user_id`，旧数据无法归属到任何用户；在加 `NOT NULL user_id` 前用独立 custom migration 清空概念节点（证据与依赖边随级联删除）。新用户首次访问图谱时按用户自动写入演示种子，互不影响。
- **图谱所有权落在概念节点上**：`concept_nodes.user_id` 外键级联删除，slug 唯一约束改为 `(user_id, slug)`。证据与依赖边通过概念节点继承所有权，服务端所有读写都带当前用户过滤；跨用户访问按不存在处理。
- **私教 prompt 注入直接删除**：不给图谱注入加开关，`createTutorService` 不再依赖 `memoryRepo`。
- **记忆蒸馏 Worker 视为死代码删除**：`createMemoryDistillQueue` 在生产中没有任何生产者，worker 空转且会写入无用户归属的数据。删除该模块与其测试；`worker.ts` 保留运行时骨架，但不再注册图谱消费者。
- **Beta 标识是 UI 层的静态标记**：图谱页面标题区与左侧入口都需要可见的 Beta 标记，不放宽服务端权限。

## 验收标准

- 除历史迁移 SQL、升级 fixture 与 Pi provider 内部 Usage 字段（`usage.*`，含 `totalTokens`）这些明确例外外，全仓源码与测试中不再引用 `token_usage_ledger`、`TokenLedgerResponse`、`observability/ledger`、`totalTokens`、`token-usage-stat`。
- 数据库迁移后 `token_usage_ledger` 表不存在。
- 未登录访问 `/api/memory/*` 返回 401；用户 A 无法读取、修改或向用户 B 的图谱建边/建节点。
- 私教回合的依赖与上下文中没有图谱读取；`tutor.service.ts` 不再出现 `memoryRepo` 或 `weakConceptSummary`。
- 默认 Worker 不再注册 `memory-distill` 消费者；相关队列模块删除。
- 图谱页面与侧边栏入口有可见的 `Beta` 标记。
- `pnpm -r typecheck` 通过；受影响的 server 集成测试与 e2e 断言通过。
- README 与 `docs/architecture.md` 不再宣称已删除或未接入的能力。

## 工单

| 编号 | 标题 | 文件 | 阻塞于 |
| --- | --- | --- | --- |
| 01 | 删除 Token 统计全链路 | [01-remove-token-statistics.md](issues/01-remove-token-statistics.md) | — |
| 02 | 按用户隔离知识图谱并移除私教/Worker 依赖 | [02-isolate-memory-graph.md](issues/02-isolate-memory-graph.md) | 01 |
| 03 | 为知识图谱加 Beta 标识 | [03-beta-badge.md](issues/03-beta-badge.md) | — |
| 04 | 同步文档与现状 | [04-sync-docs.md](issues/04-sync-docs.md) | 01, 02, 03 |

## 验证环境

- PostgreSQL 与 Redis 由 `docker compose` 提供（本机应已在运行）。
- server 集成测试：`pnpm --filter @warm-tutor/server test`
- 类型检查：`pnpm -r typecheck`
- e2e：涉及测试位于 `apps/web/e2e/`；需要前后端可运行时执行。
