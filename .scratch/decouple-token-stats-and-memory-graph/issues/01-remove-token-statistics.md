# 01 — 删除 Token 统计全链路

Status: done
Blocked by: —

## 背景

Token 统计由账本表、账本服务、`GET /api/observability/ledger`、私教/课件/Lab 子调用里的手写埋点、SSE `usage` 事件以及前端设置页展示组成。其中还包含 `memory_distill` 的估算假数据。该功能优先级低、已半成品，产品决定整体移除。

## 要做的事

按 spec 的“Token 统计”决策删除，不保留兼容层：

1. **数据库**：从 `apps/server/src/db/schema.ts` 删除 `tokenUsageLedger`，用 `pnpm --filter @warm-tutor/server db:generate` 生成迁移，连 SQL、快照、journal 一起提交。
2. **shared**：删除 `LlmUsageSceneSchema`/`LlmUsageScene`、`TokenLedgerSceneSummarySchema`/类型、`TokenLedgerResponseSchema`/类型（`packages/shared/src/core.ts`），以及 `packages/shared/src/chat.ts` 中的 `usage` 事件分支。检查所有导出使用方。
3. **server**：删除 `services/ledger.service.ts`、`routes/observability.ts`；清理 `app.ts` 的实例化、依赖注入与路由注册；移除 tutor/lab/记忆蒸馏 worker 中的 `ledgerService` 参数与写入（`tutor.service.ts`、`lab.service.ts`、`queue/memory-distill.worker.ts`、`worker.ts`）；删除 `inferAssistantStepScene` 与 assistant `message_end` 中的 usage 记录/SSE 发布。
4. **web**：删除 `SettingsModal.tsx` 的账本请求、`token-usage-stat` 面板与 `LEDGER_SCENE_LABELS`；删除 `workbench-store` 中 `totalTokens`/`setTotalTokens` 及 `workbench-provider.tsx` 的 `usage` 分支；清理未使用导入。
5. **测试**：更新所有断言 token 统计的 server/e2e 测试与 route stub（至少包括 `test/distillation-and-ledger.integration.test.ts`、`test/user-isolation.integration.test.ts`、`e2e/workbench-shell.spec.ts`、`e2e/pi-streaming-chat.spec.ts`、`e2e/multidisciplinary-and-ledger.spec.ts`）。保留与 token 统计无关的断言，例如记忆蒸馏、多学科流程。
6. 完成后全仓搜索确认无残留引用：`token_usage_ledger`、`tokenUsageLedger`、`ledgerService`、`LedgerService`、`observability/ledger`、`token-usage-stat`、`token-ledger-breakdown`、`totalTokens`、`LlmUsageScene`、`TokenLedger`、SSE `usage` 事件。

## 不要做

- 不要改图谱的用户隔离、鉴权或 Beta 标识（属于 02 / 03）。
- 不要删除模型 provider 内部的 usage 字段，也不要引入替代统计。
- 不要顺手重构 SettingsModal 其它面板。

## 验收

- `token_usage_ledger` 表通过迁移被删除，schema 与迁移一致。
- 设置页不再展示 Token 面板，前端不再累计/显示 token。
- `/api/observability/ledger` 不再注册（请求应为 404）。
- `pnpm -r typecheck` 通过；受影响的 server 测试通过；e2e 文件中不再有 token 统计断言。
- 报告改动文件、运行的验证命令与结果；若 e2e 无法运行，说明原因。
