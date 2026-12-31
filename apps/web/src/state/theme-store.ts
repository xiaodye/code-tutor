import type { ThemeMode } from '@code-tutor/shared';
import { useCallback, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { persist, type PersistStorage } from 'zustand/middleware';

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

/** 主题偏好持久化字段 */
interface PersistedThemeState {
  /** 用户选择的三态主题偏好 */
  themePreference: ThemePreference;
}

/** 主题偏好 store 暴露的状态与同步动作 */
export interface ThemeStoreState {
  /** 用户选择的三态主题偏好（默认跟随系统） */
  themePreference: ThemePreference;
  /** 更新并持久化三态主题偏好 */
  setThemePreference: (next: ThemePreference) => void;
}

/**
 * 以现有原始字符串格式（light / dark / system）读写主题偏好，兼容历史数据并接入版本迁移入口。
 */
const themeStorage: PersistStorage<PersistedThemeState> = {
  getItem: (name) => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(name);
      if (raw === null) return null;
      return { state: { themePreference: parseThemePreference(raw) }, version: 0 };
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(name, value.state.themePreference);
    } catch {
      // 忽略受限环境的存储写入异常
    }
  },
  removeItem: (name) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // 忽略受限环境的存储删除异常
    }
  },
};

export const useThemeStore = create<ThemeStoreState>()(
  persist(
    (set) => ({
      themePreference: 'system',
      setThemePreference: (next) =>
        set((state) =>
          state.themePreference === next
            ? state
            : { themePreference: parseThemePreference(next) },
        ),
    }),
    {
      name: THEME_STORAGE_KEY,
      version: 1,
      storage: themeStorage,
      partialize: (state) => ({ themePreference: state.themePreference }),
      migrate: (persistedState) => ({
        themePreference: parseThemePreference(
          (persistedState as Partial<PersistedThemeState> | null)?.themePreference,
        ),
      }),
      // 服务端不水合，客户端由 Provider 在挂载后显式水合，保证首个渲染与服务端一致
      skipHydration: true,
    },
  ),
);

/**
 * 读取当前生效的二态主题：偏好为跟随系统时订阅操作系统明暗变化，否则直接使用用户偏好。
 * @returns 最终应用到文档与沙盒的二态主题
 */
export function useResolvedTheme(): ThemeMode {
  const themePreference = useThemeStore((state) => state.themePreference);
  const subscribeActiveSystemTheme = useCallback(
    (listener: () => void) =>
      themePreference === 'system' ? subscribeSystemTheme(listener) : () => {},
    [themePreference],
  );
  const systemTheme = useSyncExternalStore<ThemeMode>(
    subscribeActiveSystemTheme,
    readSystemTheme,
    () => 'dark',
  );
  return resolveThemeMode(themePreference, systemTheme);
}
