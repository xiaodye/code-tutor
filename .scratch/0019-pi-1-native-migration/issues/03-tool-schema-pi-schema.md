# 03: 工具 schema 迁到 Pi 原生 schema，移除 TypeBox

**What to build:** 私教、交互课件、活教材与联网研究工具的参数定义全部使用 Pi 1.x 原生的 schema 构建能力，参数校验由 Pi Agent 统一执行。用户可见的工具调用、模型参数、执行结果和行为保持不变；项目不再需要 TypeBox，也不保留旧包对 TypeBox 的再导出或项目自建的参数校验层。

**Blocked by:** 02: Pi 1.x 原生运行时迁移：移除旧 scope 与兼容入口

**Status:** ready-for-agent

- [ ] 所有工具参数定义改用 `@earendil-works/pi-schema`，不再从 TypeBox 定义工具 schema
- [ ] 项目依赖与锁文件中不再包含 TypeBox；不保留 TypeBox 的再导出或兼容别名
- [ ] 工具参数仍由 Pi Agent 运行时统一校验与转换，不新增业务侧参数校验、类型转换或第二套 schema 解释器
- [ ] 工具名称、参数含义、必填与可选字段、模型可见描述、执行结果和精简上下文回传语义保持不变
- [ ] 工具参数 schema 生成与运行时校验在本票迁移后继续工作；私教、交互课件、活教材与联网研究相关集成测试全部通过
- [ ] 不新增测试接缝，不改变模型流注入边界，不引入额外的 schema 库或运行时依赖
