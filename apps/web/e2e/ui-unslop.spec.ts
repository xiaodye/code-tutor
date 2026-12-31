import { expect, test } from '@playwright/test';

test.describe('UI Unslop visual craft and layout invariants', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 1440, height: 900 });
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
          },
        }),
      });
    });
  });

  test('keeps internal layout codenames out of chrome and memory navigation in the global sidebar', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();

    // No exposed internal layout codename or raw demo slug in chrome
    await expect(page.getByTestId('stage-panel')).not.toContainText('Split Stage · 40 / 60');
    await expect(page.getByTestId('chat-panel')).not.toContainText('当前主题：dijkstra');

    // Single-session stage has no source/memory tabs; global memory graph lives in left sidebar
    await expect(page.getByTestId('stage-tab-source')).toHaveCount(0);
    await expect(page.getByTestId('stage-tab-memory')).toHaveCount(0);
    await page.getByTestId('nav-memory-btn').click();
    await expect(page.getByTestId('stage-view-memory')).toBeVisible();
  });

  test('renders Event Loop code pane without horizontal clipping at desktop viewport', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    await page.getByTestId('session-demo-event-loop').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute('title', /Event Loop/);

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('.code-box')).toBeVisible();

    const overflow = await frame.locator('.code-box').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 2);
  });

  test('opens the FSRS memory graph detail drawer without animating static DAG edges', async ({
    page,
  }) => {
    await page.goto('/memory');
    await expect(page.getByTestId('memory-graph-root')).toBeVisible();

    // Static knowledge DAG edges do not loop infinitely by default
    await expect(page.locator('.react-flow__edge.animated')).toHaveCount(0);

    // Clicking a concept node opens the detail drawer
    await page.locator('[data-testid^="concept-node-"]').first().click();
    const drawer = page.getByTestId('concept-detail-drawer');
    await expect(drawer).toBeVisible();
  });
});
