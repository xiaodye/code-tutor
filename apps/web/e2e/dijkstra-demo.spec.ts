import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';
import { expectMermaidRendered } from './support/waits';

test.describe('No-Key Demo framework & Dijkstra / A* interactive lab', () => {
  test('boots directly into no-key demo mode with model settings entry and full Dijkstra / A* stepping + TutorBridge loop', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    const blockedExternalRequests: string[] = [];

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
    await page.goto('/app');

    // Wait for client hydration on living textbook reading mode, then open immersive lab
    await expectMermaidRendered(page);
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);
    await page.getByTestId('stage-mode-lab').click();
    const iframeEl = page.getByTestId('sandbox-iframe');
    await expect(iframeEl).toBeVisible();
    await expect(iframeEl).toHaveAttribute('title', 'Dijkstra / A* 寻路步进实验');

    // 1. Unified read-only demo session & one-click Settings entry from sidebar footer
    await expect(page.getByTestId('sidebar-model-summary')).toContainText('未配置模型');
    await expect(page.getByTestId('readonly-demo-bar')).toBeVisible();
    await page.getByTestId('sidebar-model-btn').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await expect(page.getByTestId('settings-tab-model')).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: '先看内置示例' }).click();
    await expect(page.getByTestId('settings-modal')).toBeHidden();

    // 2. Dijkstra / A* lab renders inside isolated iframe with offline KaTeX formula
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#grid .cell')).toHaveCount(14 * 9);
    await expect(frame.locator('#formula-box .katex')).toBeVisible();

    // 3. Draw an obstacle wall and step Dijkstra forward
    const wallCell = frame.locator('.cell[data-key="3,4"]');
    await wallCell.click();
    await expect(wallCell).toHaveClass(/wall/);

    await frame.locator('#btn-step').click();
    await frame.locator('#btn-step').click();
    await expect(frame.locator('#m-steps')).toHaveText('2');
    await expect(frame.locator('#m-visited')).toHaveText('2');
    await expect(frame.locator('#pq-list .pq-item')).not.toHaveCount(0);

    // 4. Switch to A* and verify bridge telemetry stays in Settings without spamming chat
    const messagesBefore = await page.locator('[data-testid^="chat-message-"]').count();
    await frame.locator('#algo-astar').click();
    await expect(frame.locator('#algo-astar')).toHaveClass(/active/);
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('bridge-sync-summary')).toContainText('switch_algo_astar');
    await page.getByTestId('close-settings-btn').click();
    expect(await page.locator('[data-testid^="chat-message-"]').count()).toBe(messagesBefore);

    // 5. Clicking "这里卡住了" triggers emitMilestone -> structured Socratic reply in left chat
    await frame.locator('#btn-stuck').click();
    await expect(page.getByTestId('chat-message-milestone').first()).toContainText('边松弛日志');

    // 6. Move start near goal, max out speed, and auto-play to reach goal (lab_complete milestone)
    await frame.locator('#tool-start').click();
    await frame.locator('.cell[data-key="10,4"]').click();
    await expect(frame.locator('.cell[data-key="10,4"]')).toHaveClass(/start/);
    await frame.locator('#speed-slider').fill('10');
    await frame.locator('#btn-play').click();
    await expect(frame.locator('#m-status')).toContainText('长度 2');
    await expect(page.getByTestId('chat-message-milestone').last()).toContainText('实验通关');

    // 7. Theme option syncs cleanly into Dijkstra iframe without overflow or console errors
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('2 次');
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();
    const bgLight = await frame
      .locator('body')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgLight).toBe('rgb(250, 250, 248)');

    expect(blockedExternalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
