import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';
import { expectMermaidRendered } from './support/waits';

test.describe('Multidisciplinary no-key demos, memory graph lesson jump & per-scene token ledger', () => {
  test('renders 6 multidisciplinary demos offline, jumps from non-CS memory node to lesson section, and displays per-scene ledger breakdown', async ({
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

    await page.route('**/api/observability/ledger', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          totalTokens: 3250,
          totalDurationMs: 4100,
          byScene: [
            {
              scene: 'tutor',
              calls: 2,
              inputTokens: 100,
              outputTokens: 50,
              totalTokens: 150,
              totalDurationMs: 300,
            },
            {
              scene: 'lesson_create',
              calls: 1,
              inputTokens: 400,
              outputTokens: 800,
              totalTokens: 1200,
              totalDurationMs: 1200,
            },
            {
              scene: 'lesson_patch',
              calls: 1,
              inputTokens: 150,
              outputTokens: 200,
              totalTokens: 350,
              totalDurationMs: 500,
            },
            {
              scene: 'lab_generate',
              calls: 1,
              inputTokens: 300,
              outputTokens: 600,
              totalTokens: 900,
              totalDurationMs: 1100,
            },
            {
              scene: 'lab_iterate',
              calls: 1,
              inputTokens: 200,
              outputTokens: 300,
              totalTokens: 500,
              totalDurationMs: 700,
            },
            {
              scene: 'lab_heal',
              calls: 0,
              inputTokens: 0,
              outputTokens: 0,
              totalTokens: 0,
              totalDurationMs: 0,
            },
            {
              scene: 'memory_distill',
              calls: 1,
              inputTokens: 100,
              outputTokens: 50,
              totalTokens: 150,
              totalDurationMs: 300,
            },
          ],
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

    // 2. Open Physics demo in pure reading mode (no iframe), then open interactive simulator
    await demoSection.getByTestId('session-demo-harmonic-motion').click();
    await expect(page.getByTestId('lesson-title')).toContainText('简谐振动');
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);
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

    // 4. Settings -> System Status shows per-scene Token & latency ledger breakdown
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('token-usage-stat')).toContainText('3250 tokens');
    await expect(page.getByTestId('token-ledger-breakdown')).toBeVisible();
    await expect(page.getByTestId('ledger-scene-lesson_create')).toContainText('1200 tok');
    await expect(page.getByTestId('ledger-scene-lab_iterate')).toContainText('500 tok');
    await expect(page.getByTestId('ledger-scene-memory_distill')).toContainText('150 tok');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
