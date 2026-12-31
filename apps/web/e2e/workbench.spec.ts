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

    // Explicit dark OS preference to verify graphite dark baseline before toggling to light
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');

    // Dual-column layout renders cleanly on living textbook reading mode
    await expect(page.getByTestId('chat-panel')).toBeVisible();
    await expect(page.getByTestId('stage-panel')).toBeVisible();
    await expect(page.getByTestId('stage-view-lab')).toBeVisible();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(0);
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();

    // Real-time health indicator inside Unified Settings -> System Status reflects backend PG + Redis status
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('health-status-summary')).toContainText('PG + Redis 就绪');
    await page.getByTestId('close-settings-btn').click();

    // SPA navigation via HeroUI Tabs bridged to TanStack Router (no full reload)
    await page.evaluate(() => {
      (window as unknown as Record<string, boolean>).ctSpaMarker = true;
    });

    // Single-session stage only exposes dual living textbook modes (reading <-> lab, no split/memory/source)
    await expect(page.getByTestId('stage-mode-reading')).toBeVisible();
    await expect(page.getByTestId('stage-mode-reading')).toContainText('活教材');
    await expect(page.getByTestId('stage-mode-lab')).toBeVisible();
    await expect(page.getByTestId('stage-mode-lab')).toContainText('交互式课件');
    await expect(page.getByTestId('stage-mode-split')).toHaveCount(0);
    await expect(page.getByTestId('stage-tab-memory')).toHaveCount(0);
    await expect(page.getByTestId('stage-tab-source')).toHaveCount(0);

    // Global Memory Graph navigation lives in left sidebar
    await page.getByTestId('nav-memory-btn').click();
    await expect(page).toHaveURL(/\/memory$/);
    await expect(page.getByTestId('stage-view-memory')).toBeVisible();

    await page.getByTestId('back-to-lesson-btn').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('stage-view-lab')).toBeVisible();

    const spaPreserved = await page.evaluate(
      () => (window as unknown as Record<string, boolean>).ctSpaMarker === true,
    );
    expect(spaPreserved).toBe(true);

    // Dark / Light theme switch via Unified Settings updates root document class, data-theme, and computed CSS styles
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe('rgb(17, 18, 20)');

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();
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
