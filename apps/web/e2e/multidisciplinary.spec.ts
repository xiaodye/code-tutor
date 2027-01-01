import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';
import { expectMermaidRendered } from './support/waits';

test.describe('Multidisciplinary no-key demos and memory graph lesson jump', () => {
  test('renders 6 multidisciplinary demos offline and jumps from non-CS memory node to lesson section', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);

    await page.route('**/api/memory/graph**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ nodes: [], edges: [] }),
      });
    });

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: 3 },
            redis: { ok: true, latencyMs: 1 },
            searxng: { ok: true, latencyMs: 14 },
          },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');
    await expectMermaidRendered(page);

    // 1. All 6 multidisciplinary demos visible in left sidebar
    const demoSection = page.getByTestId('demo-sessions-section');
    await expect(demoSection.getByTestId('session-demo-dijkstra')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-raft')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-event-loop')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-compound-interest')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-harmonic-motion')).toBeVisible();
    await expect(demoSection.getByTestId('session-demo-earth-orbit')).toBeVisible();

    // 2. Open Physics demo in pure reading mode (hidden preloaded iframe), then open interactive simulator
    await demoSection.getByTestId('session-demo-harmonic-motion').click();
    await expect(page.getByTestId('lesson-title')).toContainText('简谐振动');
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    await expect(page.getByTestId('sandbox-iframe')).toBeHidden();
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    const physicsFrame = page.frameLocator('[data-testid="sandbox-iframe"]');
    // 等待 iframe 内联脚本完成初始化并注册点击监听，避免点击落在脚本执行之前
    await expect(physicsFrame.locator('#m-regime')).toHaveText('欠阻尼振荡');
    await physicsFrame.locator('#btn-critical').click();
    await expect(physicsFrame.locator('#m-regime')).toHaveText('临界阻尼');

    // 3. Global memory graph non-CS weak node jumps directly to Finance living textbook section
    await page.getByTestId('nav-memory-btn').click();
    await expect(page.getByTestId('memory-graph-root')).toBeVisible();
    await expect(page.getByTestId('concept-node-compound-interest-rule-72')).toBeVisible();
    await page.getByTestId('concept-node-compound-interest-rule-72').click();
    await page.getByTestId('concept-review-lesson-btn').click();

    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toContainText('复利增长');
    await expect(page.getByTestId('lesson-section-rule-72')).toHaveAttribute(
      'data-highlighted',
      'true',
    );

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
