/** 注入沙箱 `<head>` 的同源 Design Kit 基础样式（全部基于 `--ct-*` CSS 变量，支持深浅主题无缝切换） */
export const SANDBOX_DESIGN_KIT_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--ct-canvas-bg);
  color: var(--ct-text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", sans-serif;
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}

/* 细滚动条与宿主工作台统一 */
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb {
  background: var(--ct-border-strong);
  border-radius: 999px;
}

/* 裸 HTML 控件默认兜底与 Design Kit 共享基础规则 */
:where(h1, h2, h3, h4) {
  color: var(--ct-text);
  letter-spacing: -0.015em;
  margin-top: 0;
}
:where(p) { color: var(--ct-text-2); }
:where(button), .ct-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--ct-border-strong);
  background: var(--ct-surface-2);
  color: var(--ct-text);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms var(--ct-ease), border-color 150ms var(--ct-ease), color 150ms var(--ct-ease), opacity 150ms var(--ct-ease);
}
:where(button:hover:not(:disabled)), .ct-btn:hover:not(:disabled) {
  background: var(--ct-surface-3);
  border-color: var(--ct-text-3);
}
:where(button:disabled), .ct-btn:disabled { opacity: 0.48; cursor: not-allowed; }
:where(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), select, textarea), .ct-input {
  border-radius: 8px;
  border: 1px solid var(--ct-border-strong);
  background: var(--ct-surface-2);
  color: var(--ct-text);
  font: inherit;
  font-size: 13px;
  padding: 6px 10px;
  outline: none;
  transition: border-color 150ms var(--ct-ease), background-color 150ms var(--ct-ease);
}
:where(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):focus, select:focus, textarea:focus), .ct-input:focus {
  border-color: var(--ct-accent);
}
:where(input[type="range"]) {
  accent-color: var(--ct-accent);
  cursor: pointer;
}
:where(code, pre) {
  font-family: "JetBrains Mono", "SF Mono", Menlo, Monaco, Consolas, monospace;
}
:where(pre), .ct-code {
  margin: 0;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--ct-border);
  background: var(--ct-code-bg);
  color: var(--ct-text);
  font-family: "JetBrains Mono", "SF Mono", Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
  overflow-x: auto;
}
:where(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
:where(th, td) {
  padding: 8px 10px;
  border-bottom: 1px solid var(--ct-border);
  text-align: left;
}
:where(th) {
  background: var(--ct-surface-2);
  color: var(--ct-text-2);
  font-weight: 500;
}

/* WarmTutor Design Kit 内置语义组件类（供课件直接复用） */
.ct-app, .ct-container {
  max-width: 1120px;
  margin: 0 auto;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.ct-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ct-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid var(--ct-border);
  background: var(--ct-surface);
}
.ct-card {
  border-radius: 12px;
  border: 1px solid var(--ct-border);
  background: var(--ct-surface);
  padding: 14px 16px;
}
.ct-card-subtle {
  border-radius: 10px;
  border: 1px solid var(--ct-border);
  background: var(--ct-surface-2);
  padding: 12px;
}
.ct-grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
}
.ct-btn-primary {
  border-color: transparent;
  background: var(--ct-accent);
  color: #ffffff;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.ct-btn-primary:hover:not(:disabled) {
  border-color: transparent;
  background: var(--ct-accent-hover);
}
.ct-btn-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ct-text-2);
}
.ct-btn-ghost:hover:not(:disabled) {
  border-color: transparent;
  background: var(--ct-surface-2);
  color: var(--ct-text);
}
.ct-btn-danger {
  border-color: transparent;
  background: var(--ct-red);
  color: #ffffff;
}
.ct-btn-danger:hover:not(:disabled) {
  border-color: transparent;
  background: var(--ct-red);
  opacity: 0.9;
}
.ct-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid var(--ct-border);
  background: var(--ct-surface-2);
  color: var(--ct-text-2);
  font-size: 11px;
  font-weight: 500;
}
.ct-badge-accent {
  border-color: transparent;
  background: var(--ct-accent-soft);
  color: var(--ct-accent-ink);
}
.ct-badge-teal {
  border-color: transparent;
  background: var(--ct-teal-soft);
  color: var(--ct-teal);
}
.ct-badge-green {
  border-color: transparent;
  background: var(--ct-green-soft);
  color: var(--ct-green);
}
.ct-badge-amber {
  border-color: transparent;
  background: var(--ct-amber-soft);
  color: var(--ct-amber);
}
.ct-badge-red {
  border-color: transparent;
  background: var(--ct-red-soft);
  color: var(--ct-red);
}
.ct-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ct-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--ct-text-2);
}
.ct-input {
  height: 32px;
}
.ct-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--ct-border);
  background: var(--ct-surface-2);
  font-variant-numeric: tabular-nums;
}
`;

/**
 * 尾部样式护栏：强制锁定根画布（`html, body`）背景色与主文字色始终跟随宿主明暗主题，
 * 兜底防止模型在局部 `<style>` 或行内样式中刷成突兀纯黑/纯白底色或刺眼渐变。
 */
export const SANDBOX_TRAILING_GUARDRAIL = `
<style id="warm-tutor-theme-guardrail">
html, body {
  background: var(--ct-canvas-bg) !important;
  background-color: var(--ct-canvas-bg) !important;
  background-image: none !important;
  color: var(--ct-text) !important;
}
</style>`;
