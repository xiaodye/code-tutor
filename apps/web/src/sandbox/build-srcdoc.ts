import { TUTOR_BRIDGE_PROTOCOL, TUTOR_BRIDGE_VERSION, type ThemeMode } from '@code-tutor/shared';
import { formatCssVarBlock } from './theme-tokens';

/** 构建安全交互课件沙箱 `srcDoc` 文档所需的输入参数 */
export interface BuildSandboxSrcDocInput {
  /** 单文件交互式课件 HTML 源码 */
  html: string;
  /** 宿主当前明暗主题（dark / light） */
  theme: ThemeMode;
  /** 当前 iframe 实例专属随机通信令牌 */
  channelToken: string;
  /** 宿主离线 vendor 静态资源根路径（如 `http://localhost:4000`） */
  assetBaseUrl: string;
}

/**
 * 安全序列化内联脚本 JSON 字面量，避免 `<` 提前闭合 `<script>` 标签。
 * @param value 待序列化的任意 JSON 值
 * @returns
 */
function escapeInlineScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** 注入沙箱 `<head>` 的同源 Design Kit 基础样式（全部基于 `--ct-*` CSS 变量，支持深浅主题无缝切换） */
const SANDBOX_DESIGN_KIT_CSS = `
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

/* 裸 HTML 控件默认兜底（使用 :where 保持低优先级，不破坏课件局部细化样式） */
:where(h1, h2, h3, h4) {
  color: var(--ct-text);
  letter-spacing: -0.015em;
  margin-top: 0;
}
:where(p) { color: var(--ct-text-2); }
:where(button) {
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
:where(button:hover:not(:disabled)) {
  background: var(--ct-surface-3);
  border-color: var(--ct-text-3);
}
:where(button:disabled) { opacity: 0.48; cursor: not-allowed; }
:where(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), select, textarea) {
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
:where(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):focus, select:focus, textarea:focus) {
  border-color: var(--ct-accent);
}
:where(input[type="range"]) {
  accent-color: var(--ct-accent);
  cursor: pointer;
}
:where(code, pre) {
  font-family: "JetBrains Mono", "SF Mono", Menlo, Monaco, Consolas, monospace;
}
:where(pre) {
  margin: 0;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid var(--ct-border);
  background: var(--ct-code-bg);
  color: var(--ct-text);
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

/* CodeTutor Design Kit 内置语义组件类（供课件直接复用） */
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
.ct-btn {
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
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.ct-btn:hover:not(:disabled) {
  background: var(--ct-surface-3);
}
.ct-btn-primary {
  border-color: transparent;
  background: var(--ct-accent);
  color: #ffffff;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.12);
}
.ct-btn-primary:hover:not(:disabled) {
  background: var(--ct-accent-hover);
}
.ct-btn-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--ct-text-2);
}
.ct-btn-ghost:hover:not(:disabled) {
  background: var(--ct-surface-2);
  color: var(--ct-text);
}
.ct-btn-danger {
  border-color: transparent;
  background: var(--ct-red-soft);
  color: var(--ct-red);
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
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ct-border-strong);
  background: var(--ct-surface-2);
  color: var(--ct-text);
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
.ct-code {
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
`;

/**
 * 尾部样式护栏：强制锁定根画布（`html, body`）背景色与主文字色始终跟随宿主明暗主题，
 * 兜底防止模型在局部 `<style>` 或行内样式中刷成突兀纯黑/纯白底色或刺眼渐变。
 */
const SANDBOX_TRAILING_GUARDRAIL = `
<style id="codetutor-theme-guardrail">
html, body {
  background: var(--ct-canvas-bg) !important;
  background-color: var(--ct-canvas-bg) !important;
  background-image: none !important;
  color: var(--ct-text) !important;
}
</style>`;

/**
 * 构造注入沙箱 `<head>` 顶部的主题变量、Design Kit 样式、离线依赖与 TutorBridge 运行时脚本。
 * @param input 沙箱构建入参
 * @returns
 */
function buildInjectedHead(input: BuildSandboxSrcDocInput): string {
  const base = input.assetBaseUrl.replace(/\/$/, '');
  const protocolJson = escapeInlineScriptJson(TUTOR_BRIDGE_PROTOCOL);
  const versionJson = escapeInlineScriptJson(TUTOR_BRIDGE_VERSION);
  const tokenJson = escapeInlineScriptJson(input.channelToken);
  const initialThemeJson = escapeInlineScriptJson(input.theme);

  return `
<style id="codetutor-sandbox-theme">
${formatCssVarBlock(input.theme)}
${SANDBOX_DESIGN_KIT_CSS}
</style>
<link rel="stylesheet" href="${base}/vendor/katex/katex.min.css" />
<script src="${base}/vendor/katex/katex.min.js"></script>
<script src="${base}/vendor/mermaid/mermaid.min.js"></script>
<script src="${base}/vendor/chartjs/chart.umd.min.js"></script>
<script>
(function () {
  var PROTOCOL = ${protocolJson};
  var VERSION = ${versionJson};
  var TOKEN = ${tokenJson};
  var currentTheme = ${initialThemeJson};
  var themeListeners = [];

  function postToHost(payload) {
    if (!window.parent || window.parent === window) return;
    window.parent.postMessage(
      Object.assign({ protocol: PROTOCOL, version: VERSION, channelToken: TOKEN }, payload),
      '*'
    );
  }

  function applyTheme(nextTheme, cssVars) {
    currentTheme = nextTheme;
    document.documentElement.dataset.theme = nextTheme;
    document.documentElement.style.colorScheme = nextTheme;
    if (cssVars && typeof cssVars === 'object') {
      Object.keys(cssVars).forEach(function (key) {
        document.documentElement.style.setProperty(key, cssVars[key]);
      });
    }
    themeListeners.forEach(function (fn) {
      try { fn(nextTheme); } catch (_) {}
    });
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.protocol !== PROTOCOL || data.version !== VERSION || data.channelToken !== TOKEN) {
      return;
    }
    if (data.type === 'theme_change' && (data.theme === 'dark' || data.theme === 'light')) {
      applyTheme(data.theme, data.cssVars);
    }
  });

  window.addEventListener('error', function (event) {
    postToHost({
      type: 'runtime_error',
      message: String(event.message || 'Unknown sandbox script error'),
      line: typeof event.lineno === 'number' ? event.lineno : undefined,
      col: typeof event.colno === 'number' ? event.colno : undefined,
      stack: event.error && event.error.stack ? String(event.error.stack) : undefined,
      timestamp: Date.now(),
    });
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    var msg = reason instanceof Error ? reason.message : String(reason || 'Unhandled rejection');
    var stack = reason instanceof Error && reason.stack ? String(reason.stack) : undefined;
    postToHost({
      type: 'runtime_error',
      message: msg,
      stack: stack,
      timestamp: Date.now(),
    });
  });

  window.TutorBridge = Object.freeze({
    protocol: PROTOCOL,
    version: VERSION,
    getTheme: function () {
      return currentTheme;
    },
    onThemeChange: function (listener) {
      if (typeof listener !== 'function') return function () {};
      themeListeners.push(listener);
      return function () {
        var idx = themeListeners.indexOf(listener);
        if (idx >= 0) themeListeners.splice(idx, 1);
      };
    },
    syncState: function (snapshot, reason) {
      postToHost({
        type: 'sync_state',
        reason: typeof reason === 'string' ? reason : undefined,
        snapshot: snapshot && typeof snapshot === 'object' ? snapshot : { value: snapshot },
        timestamp: Date.now(),
      });
    },
    emitMilestone: function (kind, summary, snapshot) {
      postToHost({
        type: 'emit_milestone',
        kind: kind,
        summary: String(summary || ''),
        snapshot: snapshot && typeof snapshot === 'object' ? snapshot : undefined,
        timestamp: Date.now(),
      });
    },
    renderMath: function (element, tex, options) {
      if (!window.katex || !element) return false;
      window.katex.render(tex, element, Object.assign({ throwOnError: false }, options || {}));
      return true;
    },
  });

  document.documentElement.dataset.theme = currentTheme;
  window.addEventListener('DOMContentLoaded', function () {
    postToHost({ type: 'bridge_ready' });
  });
})();
</script>`;
}

/**
 * 将尾部主题护栏安全插入文档末尾（优先位于最后一个 `</body>` 或 `</html>` 之前，确保在课件自身样式之后生效）。
 * @param doc 已注入头部脚本的完整 HTML 文档
 * @returns
 */
function appendTrailingGuardrail(doc: string): string {
  const lastBodyClose = doc.search(/<\/body\s*>(?![\s\S]*<\/body\s*>)/i);
  if (lastBodyClose >= 0) {
    return `${doc.slice(0, lastBodyClose)}${SANDBOX_TRAILING_GUARDRAIL}\n${doc.slice(lastBodyClose)}`;
  }
  const lastHtmlClose = doc.search(/<\/html\s*>(?![\s\S]*<\/html\s*>)/i);
  if (lastHtmlClose >= 0) {
    return `${doc.slice(0, lastHtmlClose)}${SANDBOX_TRAILING_GUARDRAIL}\n${doc.slice(lastHtmlClose)}`;
  }
  return `${doc}${SANDBOX_TRAILING_GUARDRAIL}`;
}

/**
 * 构建最终交付安全 `iframe srcDoc` 的完整 HTML 文档：
 * 头部注入宿主主题 CSS 变量、同源 Design Kit 样式、离线渲染库与 TutorBridge 通信桥，
 * 文档尾部追加根画布明暗主题护栏。
 * @param input 课件源码、宿主当前主题、通信令牌与离线资源基址
 * @returns
 */
export function buildSandboxSrcDoc(input: BuildSandboxSrcDocInput): string {
  const injectedHead = buildInjectedHead(input);
  const raw = input.html.trim();

  let assembled: string;
  if (/<head[\s>]/i.test(raw)) {
    assembled = raw.replace(/<head([^>]*)>/i, `<head$1>${injectedHead}`);
  } else if (/<html[\s>]/i.test(raw)) {
    assembled = raw.replace(
      /<html([^>]*)>/i,
      `<html$1 data-theme="${input.theme}"><head>${injectedHead}</head>`,
    );
  } else {
    assembled = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="${input.theme}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${injectedHead}
</head>
<body>
${raw}
</body>
</html>`;
  }

  return appendTrailingGuardrail(assembled);
}
