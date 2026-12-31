import { useEffect, useState } from 'react';
import { LAYOUT_STORAGE_KEY, useLayoutStore } from './layout-store';
import { THEME_STORAGE_KEY, useThemeStore } from './theme-store';

/**
 * 在客户端挂载后显式水合布局与主题偏好，并监听跨标签页存储变化以同步最新偏好。
 * 在服务端与客户端首个渲染阶段保持默认快照，避免水合不匹配；主题首帧由内联脚本负责。
 * @returns 偏好是否已完成首次水合（服务端固定返回 false）
 */
export function usePreferencesHydration(): boolean {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([
      useLayoutStore.persist.rehydrate(),
      useThemeStore.persist.rehydrate(),
    ]).finally(() => {
      if (active) {
        setHydrated(true);
      }
    });

    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === LAYOUT_STORAGE_KEY) {
        void useLayoutStore.persist.rehydrate();
      }
      if (event.key === null || event.key === THEME_STORAGE_KEY) {
        void useThemeStore.persist.rehydrate();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      active = false;
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return hydrated;
}
