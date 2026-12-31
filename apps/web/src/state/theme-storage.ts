import type { ThemeMode } from '@code-tutor/shared';

/** 用户外观主题偏好（支持跟随操作系统、浅色或深色） */
export type ThemePreference = 'system' | ThemeMode;

/** 主题偏好在 localStorage 中的持久化存储键（兼容历史 dark / light 值） */
export const THEME_STORAGE_KEY = 'codetutor.theme';

/** 操作系统深色外观媒体查询表达式 */
export const DARK_COLOR_SCHEME_QUERY = '(prefers-color-scheme: dark)';

/**
 * 注入到文档 <head> 顶部的同步初始化脚本。
 * 在浏览器首次绘制前读取本地偏好或系统配色并直接写入 html 根属性，彻底消除浅色模式刷新时的 FOUC 深色闪烁。
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=window.localStorage.getItem('${THEME_STORAGE_KEY}');var m=(p==='light'||p==='dark')?p:(window.matchMedia&&window.matchMedia('${DARK_COLOR_SCHEME_QUERY}').matches?'dark':'light');var r=document.documentElement;r.classList.remove('dark','light');r.classList.add(m);r.dataset.theme=m;r.style.colorScheme=m;}catch(e){var r2=document.documentElement;r2.classList.add('dark');r2.dataset.theme='dark';r2.style.colorScheme='dark';}})();`;

const themePreferenceListeners = new Set<() => void>();

/**
 * 校验并解析本地存储中的主题偏好值；缺失或非法时默认回退为跟随系统（system）。
 * @param raw 原始存储字符串
 * @returns
 */
export function parseThemePreference(raw: string | null | undefined): ThemePreference {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

/**
 * 从 localStorage 读取当前用户的三态主题偏好。
 * @returns
 */
export function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    return parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

/**
 * 将用户的三态主题偏好持久化写入 localStorage 并通知所有订阅者。
 * @param next
 */
export function writeStoredThemePreference(next: ThemePreference): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // 忽略受限环境的存储写入异常
    }
  }
  for (const listener of themePreferenceListeners) {
    listener();
  }
}

/**
 * 订阅本地主题偏好变化（同时监听当前标签页更新与跨标签页 storage 事件）。
 * @param listener
 * @returns 取消订阅清理函数
 */
export function subscribeThemePreference(listener: () => void): () => void {
  themePreferenceListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      themePreferenceListeners.delete(listener);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    themePreferenceListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/**
 * 读取当前操作系统的实时明暗外观（不可用时安全回退为 dark）。
 * @returns
 */
export function readSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  return window.matchMedia(DARK_COLOR_SCHEME_QUERY).matches ? 'dark' : 'light';
}

/**
 * 订阅操作系统明暗外观切换事件（prefers-color-scheme: dark）。
 * @param listener
 * @returns 取消订阅清理函数
 */
export function subscribeSystemTheme(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mql = window.matchMedia(DARK_COLOR_SCHEME_QUERY);
  const onChange = () => listener();
  mql.addEventListener('change', onChange);
  return () => {
    mql.removeEventListener('change', onChange);
  };
}

/**
 * 将用户三态偏好结合操作系统实时外观解析为最终二态生效主题。
 * @param preference
 * @param systemTheme
 * @returns
 */
export function resolveThemeMode(preference: ThemePreference, systemTheme: ThemeMode): ThemeMode {
  return preference === 'system' ? systemTheme : preference;
}

/**
 * 将实际生效的二态主题同步应用到文档根节点（class、data-theme 与 color-scheme）。
 * @param mode
 */
export function applyThemeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const opposite: ThemeMode = mode === 'dark' ? 'light' : 'dark';
  if (
    root.dataset.theme === mode &&
    root.classList.contains(mode) &&
    !root.classList.contains(opposite) &&
    root.style.colorScheme === mode
  ) {
    return;
  }
  root.classList.remove('dark', 'light');
  root.classList.add(mode);
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
}
