import type { Page } from '@playwright/test';

/**
 * 在浏览器网络边界拦截全部外部请求，只放行同源、API 代理与内联协议，
 * 返回被阻断的外部 URL 列表供用例断言零外链。
 * @param page Playwright 页面
 * @param baseURL 当前测试站点源
 * @returns
 */
export async function installOfflineNetworkGuard(
  page: Page,
  baseURL: string | undefined,
): Promise<string[]> {
  const blockedExternalRequests: string[] = [];
  await page.route('**/*', async (route) => {
    const url = route.request().url();
    if (
      url.includes('/api/') ||
      (baseURL !== undefined && url.startsWith(baseURL)) ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('about:')
    ) {
      await route.continue();
      return;
    }
    blockedExternalRequests.push(url);
    await route.abort();
  });
  return blockedExternalRequests;
}

/**
 * 为 `/api/health` 提供确定性健康响应，避免测试依赖真实后端探活。
 * @param page Playwright 页面
 * @returns
 */
export async function stubHealthEndpoint(page: Page): Promise<void> {
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: '2026-12-31T00:00:00.000Z',
        services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
      }),
    });
  });
}
