import { TUTOR_BRIDGE_PROTOCOL, TUTOR_BRIDGE_VERSION, type ThemeMode } from '@code-tutor/shared';
import { formatCssVarBlock } from './theme-tokens';

export interface BuildSandboxSrcDocInput {
  html: string;
  theme: ThemeMode;
  channelToken: string;
  assetBaseUrl: string;
}

function escapeInlineScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function buildInjectedHead(input: BuildSandboxSrcDocInput): string {
  const base = input.assetBaseUrl.replace(/\/$/, '');
  const protocolJson = escapeInlineScriptJson(TUTOR_BRIDGE_PROTOCOL);
  const versionJson = escapeInlineScriptJson(TUTOR_BRIDGE_VERSION);
  const tokenJson = escapeInlineScriptJson(input.channelToken);
  const initialThemeJson = escapeInlineScriptJson(input.theme);

  return `
<style id="codetutor-sandbox-theme">
${formatCssVarBlock(input.theme)}
*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--ct-canvas-bg);
  color: var(--ct-text);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", "PingFang SC", sans-serif;
  -webkit-font-smoothing: antialiased;
}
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

export function buildSandboxSrcDoc(input: BuildSandboxSrcDocInput): string {
  const injectedHead = buildInjectedHead(input);
  const raw = input.html.trim();

  if (/<head[\s>]/i.test(raw)) {
    return raw.replace(/<head([^>]*)>/i, `<head$1>${injectedHead}`);
  }

  if (/<html[\s>]/i.test(raw)) {
    return raw.replace(
      /<html([^>]*)>/i,
      `<html$1 data-theme="${input.theme}"><head>${injectedHead}</head>`,
    );
  }

  return `<!DOCTYPE html>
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
