# 04 — 同步文档与现状

Status: done
Blocked by: 01, 02, 03

## 背景

README、架构文档仍把 Token 账本与异步记忆蒸馏描述为正式能力，并把“记忆图谱未按用户隔离”“蒸馏未接入主流程”列为已知问题。实现完成后需要让文档与代码一致。

## 要做的事

- `README.md`：删除 Token 账本相关描述；把知识图谱标为 Beta（说明它独立于私教回合）；删除“异步记忆蒸馏…每轮教学后通过 BullMQ 交给独立 Worker 消费”等已不成立的能力描述；保留图谱截图但注明 Beta；环境变量说明中移除“Token 账本”。
- `docs/architecture.md`：
  - 数据表清单移除 `token_usage_ledger`，API 清单移除 `GET /api/observability/ledger`；
  - 记忆相关 API 注明需要登录且按用户隔离；
  - Worker 说明改为只保留运行时骨架，不再注册 memory-distill 消费者；
  - “已知问题/现状”中删除或改写已解决的蒸馏未接入、图谱未按用户隔离两条；补充图谱是隔离的 Beta 模块，与私教 prompt 无耦合。
- `docs/design-rationale.md`：移除或改写“Token 账本”作为当前能力的表述（如涉及历史取舍，可保留为历史背景并标注已移除）。
- 不要修改 `.scratch` 下的历史 spec 与 issue，也无需更新本 spec 的工单状态（由集成负责人收尾）。

## 验收

- `rg -n "token_usage_ledger|Token 账本|observability/ledger|异步记忆蒸馏" README.md docs` 不再出现对现有能力的肯定描述（历史背景除外，需明确标注已移除）。
- 文档与最终实现一致；只改文档。
