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

  test('enforces quiet chrome, graphite dual-theme tokens, consistent button radii, and zero Sparkles slop', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();

    // Graphite neutral surface tokens on dark and light themes
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe('rgb(17, 18, 20)');

    // No exposed internal layout codename or raw demo slug in chrome
    await expect(page.getByTestId('stage-panel')).not.toContainText('Split Stage · 40 / 60');
    await expect(page.getByTestId('chat-panel')).not.toContainText('当前主题：dijkstra');

    // No Sparkles icon slop anywhere on main screen or settings modal
    await expect(page.locator('svg.lucide-sparkles')).toHaveCount(0);

    // Control buttons share crisp non-pill radius (<= 10px, not HeroUI 9999px full pill)
    const ctaRadius = await page
      .getByTestId('readonly-demo-cta-btn')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius));
    expect(ctaRadius).toBeGreaterThanOrEqual(6);
    expect(ctaRadius).toBeLessThanOrEqual(10);

    await page.getByTestId('sidebar-model-btn').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await expect(page.locator('svg.lucide-sparkles')).toHaveCount(0);

    const saveModelRadius = await page
      .getByTestId('save-model-settings-btn')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius));
    expect(saveModelRadius).toBeGreaterThanOrEqual(6);
    expect(saveModelRadius).toBeLessThanOrEqual(10);
    await page.getByTestId('close-settings-btn').click();

    // Single-session stage has no source/memory tabs; global memory graph lives in left sidebar
    await expect(page.getByTestId('stage-tab-source')).toHaveCount(0);
    await expect(page.getByTestId('stage-tab-memory')).toHaveCount(0);
    await page.getByTestId('nav-memory-btn').click();
    await expect(page.getByTestId('stage-view-memory')).toBeVisible();
    await expect(page.locator('svg.lucide-sparkles')).toHaveCount(0);

    // Theme option switches to warm-graphite light background
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();
    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightBg).toBe('rgb(247, 247, 245)');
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

  test('keeps FSRS memory graph calm with dark-adapted controls and elevated stat hierarchy', async ({
    page,
  }) => {
    await page.goto('/memory');
    await expect(page.getByTestId('memory-graph-root')).toBeVisible();

    // Static knowledge DAG edges do not loop infinitely by default
    await expect(page.locator('.react-flow__edge.animated')).toHaveCount(0);

    // React Flow controls adapt to dark theme (not default bright white buttons)
    const controlBg = await page
      .locator('.react-flow__controls-button')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(controlBg).not.toBe('rgb(255, 255, 255)');
    expect(controlBg).not.toBe('rgb(254, 254, 254)');

    // Clicking a concept node opens detail drawer with elevated metric figures and crisp control radius
    await page.locator('[data-testid^="concept-node-"]').first().click();
    const drawer = page.getByTestId('concept-detail-drawer');
    await expect(drawer).toBeVisible();

    const statFontSize = await drawer
      .getByTestId('concept-stat-retrievability')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(statFontSize).toBeGreaterThanOrEqual(18);

    const saveOverrideRadius = await drawer
      .getByTestId('save-concept-override')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).borderTopLeftRadius));
    expect(saveOverrideRadius).toBeGreaterThanOrEqual(6);
    expect(saveOverrideRadius).toBeLessThanOrEqual(10);
  });
});
