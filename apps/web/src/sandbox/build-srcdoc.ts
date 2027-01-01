import { TUTOR_BRIDGE_PROTOCOL, TUTOR_BRIDGE_VERSION, type ThemeMode } from '@warm-tutor/shared';
import { SANDBOX_DESIGN_KIT_CSS, SANDBOX_TRAILING_GUARDRAIL } from './design-kit';
import { formatCssVarBlock } from './theme-tokens';
import { VENDOR_REVISIONS } from './vendor-manifest';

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
 * 判断课件是否在内联脚本或内联事件处理器中执行 THREE 全局标识符引用。
 * 仅出现在正文文案或 HTML 注释中的 `THREE` 不会触发 3D 运行库加载。
 * @param html 单文件交互式课件 HTML 源码
 * @returns
 */
function referencesThreeRuntime(html: string): boolean {
  const scriptBlockRe = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const match of html.matchAll(scriptBlockRe)) {
    if (/\bTHREE\b/.test(match[1] ?? '')) return true;
  }
  const inlineHandlerRe = /\bon[a-z]+\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  for (const match of html.matchAll(inlineHandlerRe)) {
    if (/\bTHREE\b/.test(match[1] ?? match[2] ?? '')) return true;
  }
  return false;
}

/**
 * 安全序列化内联脚本 JSON 字面量，避免 `<` 提前闭合 `<script>` 标签。
 * @param value
 * @returns
 */
function escapeInlineScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * 构造注入沙箱 `<head>` 顶部的主题变量、Design Kit 样式、离线依赖与 TutorBridge 运行时脚本。
 * @param input
 * @returns
 */
function buildInjectedHead(input: BuildSandboxSrcDocInput): string {
  const base = input.assetBaseUrl.replace(/\/$/, '');
  const katexAssetBase = `${base}/vendor/katex/${VENDOR_REVISIONS.katex}`;
  const mermaidAssetBase = `${base}/vendor/mermaid/${VENDOR_REVISIONS.mermaid}`;
  const chartAssetBase = `${base}/vendor/chartjs/${VENDOR_REVISIONS.chartjs}`;
  const threeAssetBase = `${base}/vendor/three/${VENDOR_REVISIONS.three}`;
  const protocolJson = escapeInlineScriptJson(TUTOR_BRIDGE_PROTOCOL);
  const versionJson = escapeInlineScriptJson(TUTOR_BRIDGE_VERSION);
  const tokenJson = escapeInlineScriptJson(input.channelToken);
  const initialThemeJson = escapeInlineScriptJson(input.theme);
  const threeScript = referencesThreeRuntime(input.html)
    ? `<script src="${threeAssetBase}/three.min.js"></script>`
    : '';

  return `
<style id="warm-tutor-sandbox-theme">
${formatCssVarBlock(input.theme)}
${SANDBOX_DESIGN_KIT_CSS}
</style>
<link rel="stylesheet" href="${katexAssetBase}/katex.min.css" />
<script src="${katexAssetBase}/katex.min.js"></script>
<script src="${mermaidAssetBase}/mermaid.min.js"></script>
<script src="${chartAssetBase}/chart.umd.min.js"></script>
${threeScript}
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
    supportsWebGL: function () {
      try {
        var canvas = document.createElement('canvas');
        var gl =
          canvas.getContext('webgl2') ||
          canvas.getContext('webgl') ||
          canvas.getContext('experimental-webgl');
        if (!gl) return false;
        var loseContext = gl.getExtension ? gl.getExtension('WEBGL_lose_context') : null;
        if (loseContext && typeof loseContext.loseContext === 'function') {
          loseContext.loseContext();
        }
        return true;
      } catch (_) {
        return false;
      }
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
 * @param input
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
