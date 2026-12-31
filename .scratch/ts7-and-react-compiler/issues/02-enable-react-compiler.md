# 02: 接入 Oxc React Compiler 并保留手工记忆化

**What to build:** 在 CodeTutor 前端开发与生产构建中启用由 `@vitejs/plugin-react` 提供的 Oxc 原生 React Compiler，并打开可恢复诊断报告。接入后前端仍应正常生成 SSR 与 Nitro 生产产物，现有用户流程不回归；当前已知会让编译器跳过优化的组件与 Hook 允许暂时存在，但必须在构建输出中可见，并在 PR 中记录。本轮不删除任何手工 `useMemo`、`useCallback` 或 `React.memo`。

**Blocked by:** 01: 升级 TypeScript 7.1.2

**Status:** ready-for-agent

- [ ] 前端显式声明与 `@vitejs/plugin-react` 兼容的 `oxc-transform-react` peer 依赖，并更新 lockfile
- [ ] 前端 Vite 构建启用 React Compiler 与可恢复诊断报告；开发与生产构建使用一致配置
- [ ] 不引入 `babel-plugin-react-compiler`、`@babel/core` 或 Babel 预设链
- [ ] 不开启实验性的 React Compiler SSR 转换，保持默认客户端编译路径
- [ ] 生产构建成功，TanStack Start 的 SSR 与 Nitro 产物仍能正常生成
- [ ] 从构建日志或产物确认 React Compiler 已实际运行并生成运行时缓存，而不只是配置了开关
- [ ] 构建输出能显式看到当前 12 条可恢复诊断（认证上下文、工作台上下文、记忆图谱 Hook、设置弹窗、Mermaid 渲染块），且这些已知 bailout 在 PR 中列出
- [ ] 现有前端 Playwright E2E 全部通过
- [ ] 所有手工 `useMemo`、`useCallback`、`React.memo` 均未删除或替换
- [ ] 不新增测试框架、不新增 CI job，也不顺手升级其他依赖
