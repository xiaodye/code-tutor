# 01: 升级 TypeScript 7.1.2

**What to build:** 把 CodeTutor 工作区内的 TypeScript 统一升级到 7.1.2，并保持现有类型检查、服务端与共享包构建、Drizzle 迁移漂移检查、集成测试和前端 E2E 全部通过。升级只改变编译器版本与 lockfile，不改变应用运行时行为，也不混入 React Compiler 或其他依赖升级。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 根工作区、前端、服务端与共享包的 TypeScript 声明统一为 7.1.2，lockfile 解析结果一致，不存在仍指向 5.x 或 6.x 的 TypeScript 安装
- [ ] 现有 `pnpm check`、`pnpm build`、`pnpm test` 与前端 `pnpm test:e2e` 全部通过
- [ ] Drizzle 的迁移漂移检查仍然通过，`db:generate` 不产生未预期的迁移差异
- [ ] 服务端与共享包仍能编译出可运行的构建产物
- [ ] 不修改严格模式、模块解析策略、目标运行时等 TypeScript 配置语义
- [ ] 不删除或改写任何手工 `useMemo`、`useCallback`、`React.memo`
- [ ] 不顺手升级 React、Vite、TanStack、HeroUI 或其他无关依赖，也不替换现有工具链
- [ ] 若出现类型错误，只做必要的类型兼容修正，并在 PR 中说明；不改变应用运行时行为
