import { expect, test } from '@playwright/test';

test.describe('No-Key Demo expansion: Raft election & JS Event Loop labs', () => {
  test('switches smoothly across all 3 CS demos without state bleed and verifies Raft + Event Loop interactions', async ({
    page,
    baseURL,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const blockedExternalRequests: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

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

    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute(
      'title',
      'Dijkstra / A* 寻路步进实验',
    );

    // 1. Switch to Raft Consensus Simulator via unified session sidebar
    await page.getByTestId('session-demo-raft').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toContainText('Raft');
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute(
      'title',
      'Raft 选主与网络分区模拟器',
    );
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('0 milestones');

    const raftFrame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(raftFrame.locator('#node-cards .node-card')).toHaveCount(5);

    // Toggle heartbeat, adjust timeout, kill Leader S1, partition network, and trigger election
    await raftFrame.locator('#btn-toggle-run').click();
    await expect(raftFrame.locator('#btn-toggle-run')).toHaveText('恢复心跳');

    await raftFrame.locator('#timeout-slider').fill('450');
    await expect(raftFrame.locator('#timeout-val')).toHaveText('450ms');

    await raftFrame.locator('#btn-kill-leader').click();
    await expect(raftFrame.locator('[data-node-card="S1"]')).toHaveClass(/dead/);

    // Revive S1, create partition, and run candidate election in majority partition
    await raftFrame.locator('[data-node-card="S1"]').click();
    await expect(raftFrame.locator('[data-node-card="S1"]')).not.toHaveClass(/dead/);

    await raftFrame.locator('#btn-partition').click();
    await expect(raftFrame.locator('#cluster-pill')).toContainText('网络分区中');

    await raftFrame.locator('#btn-elect').click();
    await expect(raftFrame.locator('#term-pill')).toContainText('Term 2');
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('1 milestones');
    await expect(page.getByTestId('chat-message-milestone')).toContainText('多数派选主');

    // 2. Switch to JS Event Loop Scheduler (no state bleed from Raft)
    await page.getByTestId('session-demo-event-loop').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toContainText('Event Loop');
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute(
      'title',
      'JS Event Loop 宏微任务调度台',
    );
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('0 milestones');

    const elFrame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(elFrame.locator('[data-snippet]')).toHaveCount(3);

    // Step through basic snippet
    await elFrame.locator('#btn-next').click();
    await elFrame.locator('#btn-next').click();
    await expect(elFrame.locator('#step-indicator')).toHaveText('Step 2 / 6');
    await expect(elFrame.locator('#list-macro')).toContainText('T1');

    // Switch to async/await snippet and trigger repeated_mistake milestone via 2 wrong guesses
    await elFrame.locator('[data-snippet="async-await"]').click();
    await expect(elFrame.locator('#step-indicator')).toHaveText('Step 0 / 5');

    await elFrame.locator('[data-choice-index="1"]').click();
    await elFrame.locator('[data-choice-index="2"]').click();
    await expect(elFrame.locator('#wrong-count')).toHaveText('错误次数：2');
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('1 milestones');
    await expect(page.getByTestId('chat-message-milestone')).toContainText('错因诊断');

    // Theme switch syncs cleanly into Event Loop iframe
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();
    const bgLight = await elFrame
      .locator('body')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgLight).toBe('rgb(250, 250, 248)');

    // 3. Switch back to Dijkstra cleanly
    await page.getByTestId('session-demo-dijkstra').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute(
      'title',
      'Dijkstra / A* 寻路步进实验',
    );
    await expect(page.getByTestId('bridge-milestone-count')).toHaveText('0 milestones');

    expect(blockedExternalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
