# 提示词源文件

本目录的 `.md` 文件是提示词的唯一真相源；[index.ts](./index.ts) 只负责读取与展开 `{{片段名}}` 占位符，不包含提示词正文。

## 文件

- `tutor-system.md`：主私教 system prompt
- `lab-generator-system.md`、`lab-healer-system.md`：课件首次生成/重新生成与 Self-Healing 修复（主 Agent 的课件规范已合并进 `tutor-system.md`）
- `lab-teaching-spec.md`：课件共用教学闭环
- `lab-visual-design-spec.md`：课件共用视觉规范
- `quiz-design-rules.md`：主私教与课件共用出题标准

## 占位符

占位符写法为 `{{quiz-design-rules}}`，名称等于同目录下的文件名（不含 `.md`）。片段可以嵌套引用，例如 `lab-generator-system.md` 引用 `lab-teaching-spec`，后者再引用 `quiz-design-rules`。未知片段、循环引用或嵌套过深会在模块加载时抛出错误。

## 修改后验证

```bash
pnpm --filter @warm-tutor/server exec vitest run test/prompt-teaching-contract.test.ts
pnpm --filter @warm-tutor/server typecheck
pnpm --filter @warm-tutor/server build
```

生产构建会把 Markdown 复制到 `dist/agent/prompts/`，运行时从同目录读取。
