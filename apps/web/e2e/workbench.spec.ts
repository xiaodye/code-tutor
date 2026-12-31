import { expect, test } from '@playwright/test';

test.describe('Workbench tracer bullet (Split Stage 40/60)', () => {
  test('renders dual-column workbench with zero hydration warnings, SPA tab navigation, theme toggle, and health probe', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    // Outermost frontend E2E seam: deterministic HTTP interception for /api/health
    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: 4 },
            redis: { ok: true, latencyMs: 2 },
          },
        }),
      });
    });

    await page.goto('/');

    // Dual-column layout renders cleanly
    await expect(page.getByTestId('chat-panel')).toBeVisible();
    await expect(page.getByTestId('stage-panel')).toBeVisible();
    await expect(page.getByTestId('stage-view-lab')).toBeVisible();

    // Real-time health indicator reflects backend PG + Redis status
    await expect(page.getByTestId('health-badge')).toContainText('PG + Redis 就绪');

    // SPA navigation via HeroUI Tabs bridged to TanStack Router (no full reload)
    await page.evaluate(() => {
      (window as unknown as Record<string, boolean>).ctSpaMarker = true;
    });

    // Dual-stage tabs: only lab and memory exist (no source tab)
    await expect(page.getByTestId('stage-tab-lab')).toBeVisible();
    await expect(page.getByTestId('stage-tab-memory')).toBeVisible();
    await expect(page.getByTestId('stage-tab-source')).toHaveCount(0);

    await page.getByTestId('stage-tab-memory').click();
    await expect(page).toHaveURL(/\/memory$/);
    await expect(page.getByTestId('stage-view-memory')).toBeVisible();

    await page.getByTestId('stage-tab-lab').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('stage-view-lab')).toBeVisible();

    const spaPreserved = await page.evaluate(
      () => (window as unknown as Record<string, boolean>).ctSpaMarker === true,
    );
    expect(spaPreserved).toBe(true);

    // Dark / Light theme toggle updates root document class, data-theme, and computed CSS styles
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe('rgb(17, 18, 20)');

    await page.getByTestId('theme-toggle').click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expect(html).toHaveClass(/light/);
    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightBg).toBe('rgb(247, 247, 245)');

    // Zero runtime or React hydration errors on valid routes
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('renders root 404 fallback cleanly when visiting retired /source route', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: 4 },
            redis: { ok: true, latencyMs: 2 },
          },
        }),
      });
    });

    const response = await page.goto('/source');
    expect(response?.status()).toBe(404);
    await expect(page.getByTestId('route-not-found')).toBeVisible();
    await expect(page.getByTestId('stage-view-source')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
