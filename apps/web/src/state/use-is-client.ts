import { useSyncExternalStore } from 'react';

const noopSubscribe = () => () => {};

/**
 * 判断当前是否处于浏览器客户端环境（基于 `useSyncExternalStore`），
 * 避免依赖浏览器 DOM 的组件（如 `iframe` 沙箱、React Flow 与 Mermaid）在 SSR 阶段挂载引发 Hydration 报错。
 * @returns 客户端返回 `true`，服务端 SSR 阶段返回 `false`
 */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
