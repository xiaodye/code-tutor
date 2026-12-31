import type { ThemeMode } from '@warm-tutor/shared';
import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import {
  applyThemeToDocument,
  readSystemTheme,
  resolveThemeMode,
  subscribeSystemTheme,
  THEME_STORAGE_KEY,
  useThemeStore,
  type ThemePreference,
} from './theme-store';

// 服务端渲染阶段使用 useEffect，避免 React 输出 useLayoutEffect 警告；客户端在绘制前同步读写主题
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** 落地页主题解析结果与切换动作 */
export interface LandingThemeState {
  /** 当前落地页实际生效的二态主题 */
  resolved: ThemeMode;
  /** 在深色与浅色之间切换，并写入与工作台共享的主题偏好存储 */
  toggle: () => void;
}

function readStoredThemePreference(): ThemePreference | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : null;
  } catch {
    return null;
  }
}

function resolveLandingTheme(
  preference: ThemePreference | null,
  systemTheme: ThemeMode,
): ThemeMode {
  if (preference === null) return 'dark';
  return resolveThemeMode(preference, systemTheme);
}

/**
 * 公开落地页专用主题 Hook：无存储偏好时默认深色，显式偏好（含 system）与工作台共享并实时生效，
 * 同时监听系统外观与跨标签页存储变化。
 * @returns
 */
export function useLandingTheme(): LandingThemeState {
  // undefined 表示尚未读取本地偏好：首帧固定深色，与 SSG 输出一致，避免水合闪烁
  const [storedPreference, setStoredPreference] = useState<ThemePreference | null | undefined>(
    undefined,
  );
  const systemTheme = useSyncExternalStore<ThemeMode>(
    subscribeSystemTheme,
    readSystemTheme,
    () => 'dark',
  );
  const setThemePreference = useThemeStore((state) => state.setThemePreference);

  useIsomorphicLayoutEffect(() => {
    let active = true;
    const sync = () => {
      if (!active) return;
      const nextPreference = readStoredThemePreference();
      setStoredPreference(nextPreference);
      // 在绘制前应用，覆盖从工作台客户端导航回落地页时可能残留的浅色外观
      applyThemeToDocument(resolveLandingTheme(nextPreference, readSystemTheme()));
    };
    sync();
    void useThemeStore.persist.rehydrate();
    window.addEventListener('storage', sync);
    return () => {
      active = false;
      window.removeEventListener('storage', sync);
    };
  }, []);

  const resolved: ThemeMode =
    storedPreference === undefined ? 'dark' : resolveLandingTheme(storedPreference, systemTheme);

  useEffect(() => {
    // 偏好尚未读取前不写根节点，避免覆盖内联初始化脚本已应用的正确主题
    if (storedPreference === undefined) return;
    applyThemeToDocument(resolved);
  }, [resolved, storedPreference]);

  const toggle = useCallback(() => {
    const next: ThemeMode = resolved === 'dark' ? 'light' : 'dark';
    setThemePreference(next);
    setStoredPreference(next);
    applyThemeToDocument(next);
  }, [resolved, setThemePreference]);

  return { resolved, toggle };
}
