import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

test.describe('Safe iframe sandbox, offline vendor assets & TutorBridge', () => {
  test('renders KaTeX, Mermaid, Chart.js offline, isolates host DOM, syncs theme live, debounces syncState, and delivers emitMilestone', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    const blockedExternalRequests: string[] = [];

    // Block EVERY external network request to prove 100% offline asset rendering
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (url.includes('/api/health')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            status: 'ok',
            timestamp: '2026-12-31T00:00:00.000Z',
            services: {
              postgres: { ok: true, latencyMs: 3 },
              redis: { ok: true, latencyMs: 1 },
            },
          }),
        });
        return;
      }

      if (
        (baseURL && url.startsWith(baseURL)) ||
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

    // 认证路由最后注册，优先于上面的同源 catch-all，避免访客探测 401 污染控制台断言
    await installE2eApiFixture(page);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/app?demo=diagnostics');

    const iframeEl = page.getByTestId('sandbox-iframe');
    await expect(iframeEl).toBeVisible();
    await expect(iframeEl).toHaveAttribute('sandbox', 'allow-scripts');

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');

    // 1. Strict sandbox isolation: parent DOM & storage access blocked
    await expect(frame.locator('#isolation-badge')).toHaveText('isolation: strict');

    // 2. Offline KaTeX, Mermaid & Chart.js all rendered with zero external requests
    await expect(frame.locator('#katex-output .katex')).toBeVisible();
    await expect(frame.locator('#mermaid-output svg')).toBeVisible();
    const chartWidth = await frame
      .locator('#chart-canvas')
      .evaluate((canvas) => (canvas as HTMLCanvasElement).width);
    expect(chartWidth).toBeGreaterThan(0);
    expect(blockedExternalRequests).toEqual([]);

    // 3. Live theme synchronization without reloading the iframe
    await expect(frame.locator('#theme-badge')).toHaveText('theme: dark');
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();
    await expect(frame.locator('#theme-badge')).toHaveText('theme: light');
    const lightSandboxBg = await frame
      .locator('body')
      .evaluate((body) => getComputedStyle(body).backgroundColor);
    expect(lightSandboxBg).toBe('rgb(250, 250, 248)');

    // 4. Forged/untrusted postMessage from host window is silently dropped
    const initialMessages = await page.locator('[data-testid^="chat-message-"]').count();
    await page.evaluate(() => {
      window.postMessage(
        {
          protocol: 'warm-tutor.bridge',
          version: 1,
          channelToken: 'forged-token-12345',
          type: 'emit_milestone',
          kind: 'stuck',
          summary: 'spoofed message',
          timestamp: Date.now(),
        },
        '*',
      );
    });
    await page.waitForTimeout(100);
    expect(await page.locator('[data-testid^="chat-message-"]').count()).toBe(initialMessages);

    // 5. High-frequency burst of 20 syncState calls coalesces via debounce and never spams chat
    await frame.locator('#btn-burst-sync').click();
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('bridge-sync-summary')).toContainText('同步 1 次');
    await expect(page.getByTestId('bridge-sync-summary')).toContainText('burst_sync_20');
    await page.getByTestId('close-settings-btn').click();
    expect(await page.locator('[data-testid^="chat-message-"]').count()).toBe(initialMessages);

    // 6. emitMilestone delivers structured feedback directly to Socratic chat stream
    await frame.locator('#btn-milestone-stuck').click();
    await expect(page.getByTestId('chat-message-milestone')).toBeVisible();
    await expect(page.getByTestId('chat-message-milestone')).toContainText('卡壳求助');
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('1 次');
    await page.getByTestId('close-settings-btn').click();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
