import { QueryClient } from '@tanstack/react-query';

/**
 * 创建应用级查询客户端。
 * 浏览器每次页面加载、服务端每次渲染请求各自创建，禁止模块级单例，避免缓存跨请求或跨账号泄漏。
 * @returns
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // 保持现有「一次失败即降级」的界面时序，不自动重试
        retry: false,
        // 仅会话列表按资源单独开启窗口聚焦刷新，其余资源保持默认关闭
        refetchOnWindowFocus: false,
        // 网络恢复后刷新只读查询
        refetchOnReconnect: true,
        // 离线时仍执行查询函数，由资源自身把失败降级为演示数据或错误文本，而不是一直 pending
        networkMode: 'always',
      },
      mutations: {
        // 写操作失败不做自动重试，避免重复副作用
        retry: false,
        networkMode: 'always',
      },
    },
  });
}
