# 03 — 为知识图谱加 Beta 标识

Status: open
Blocked by: —

## 背景

知识图谱是低优先级、半成品的功能，产品决定保留但明确标记为 Beta，避免用户把它当成与私教/活教材同等成熟的能力。

## 要做的事

- 在知识图谱页面（`apps/web/src/memory/MemoryGraphCanvas.tsx` 及其页面标题/工具栏区域）展示可见的 `Beta` 标记，例如与标题并排的轻量徽标；保持现有视觉风格，使用 Tailwind v4 主题变量简写（如 `border-(--ct-border)`、`text-(--ct-text-3)`）。
- 在左侧导航入口（`apps/web/src/components/SessionSidebar.tsx` 中桌面与移动两处 `nav-memory-btn`）附带可见的 Beta 提示或徽标，并更新 `aria-label` 为“记忆图谱（Beta）”。
- 给标记加稳定测试标识（例如 `data-testid="memory-beta-badge"`），在 `apps/web/e2e/memory-graph.spec.ts` 中增加断言。
- 不改变图谱服务端逻辑、不改变数据隔离（属于 02）。

## 验收

- 桌面与移动布局都能在图谱页面和侧边栏入口看到 Beta 标识，不遮挡现有角标（`nav-memory-badge`）。
- e2e 断言覆盖 Beta 标识。
- `pnpm --filter @warm-tutor/web typecheck` 通过。
