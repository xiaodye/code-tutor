import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';
import { expectMermaidRendered } from './support/waits';

test.describe('Living textbook stage shell & global memory navigation', () => {
  test.beforeEach(async ({ page }) => {
    await installE2eApiFixture(page);
  });

  test('promotes memory graph to global left nav with due badge and navigates back to linked lesson section', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);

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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');
    // Wait for client hydration (Mermaid renders SVG only on client)
    await expectMermaidRendered(page);
    await page.evaluate(() => {
      (window as unknown as Record<string, boolean>).ctSpaMarker = true;
    });

    // Single-session stage has NO memory tab anymore
    await expect(page.getByTestId('stage-tab-memory')).toHaveCount(0);
    await expect(page.getByTestId('stage-mode-reading')).toHaveAttribute('aria-pressed', 'true');

    // Global left sidebar has Memory Graph nav entry with due review badge
    const navBtn = page.getByTestId('nav-memory-btn');
    await expect(navBtn).toBeVisible();
    await expect(page.getByTestId('nav-memory-badge')).toBeVisible();

    // Works in collapsed 52px rail too
    await page.getByTestId('collapse-sidebar-btn').click();
    await expect(page.getByTestId('sidebar-rail').getByTestId('nav-memory-btn')).toBeVisible();
    await expect(page.getByTestId('sidebar-rail').getByTestId('nav-memory-badge')).toBeVisible();
    await page.getByTestId('sidebar-rail').getByTestId('nav-memory-btn').click();

    await expect(page.getByTestId('memory-graph-root')).toBeVisible();
    await expect(page.getByTestId('concept-node-raft-quorum')).toBeVisible();
    await page.getByTestId('concept-node-raft-quorum').click();
    await expect(page.getByTestId('concept-detail-drawer')).toBeVisible();

    // Clicking review navigates to the linked demo living textbook and highlights target section
    await page.getByTestId('concept-review-lesson-btn').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toContainText('Raft');
    await expect(page.getByTestId('lesson-section-quorum')).toHaveAttribute(
      'data-highlighted',
      'true',
    );
    const spaPreserved = await page.evaluate(
      () => (window as unknown as Record<string, boolean>).ctSpaMarker === true,
    );
    expect(spaPreserved).toBe(true);

    // Compact viewport drawer also contains global Memory Graph entry
    await page.setViewportSize({ width: 640, height: 800 });
    await expect(page.getByTestId('stage-mode-split')).toHaveCount(0);
    await page.getByTestId('compact-open-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar').getByTestId('nav-memory-btn')).toBeVisible();
    await page.getByTestId('session-sidebar').getByTestId('nav-memory-btn').click();
    await expect(page.getByTestId('memory-graph-root')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('renders dual reading/lab stage with zero split-view controls, rich Markdown/KaTeX/Mermaid/citations, and single-iframe lab transitions', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);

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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');
    // Wait for client hydration (Mermaid renders SVG only on client)
    await expectMermaidRendered(page);

    // 1. Reading mode: dual-mode switcher only (活教材 <-> 交互式课件), NO split view & iframe preloaded but hidden
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);
    await expect(page.getByTestId('sandbox-iframe')).toBeHidden();
    await expect(page.getByTestId('stage-mode-reading')).toContainText('活教材');
    await expect(page.getByTestId('stage-mode-lab')).toContainText('交互式课件');
    await expect(page.getByTestId('stage-mode-split')).toHaveCount(0);
    await expect(page.getByTestId('lesson-split-container')).toHaveCount(0);
    await expect(page.getByTestId('lab-card-split-demo-lab-dijkstra')).toHaveCount(0);
    await expect(page.getByTestId('lab-card-open-demo-lab-dijkstra')).toContainText(
      '进入交互式课件',
    );
    await expect(page.getByTestId('lesson-title')).toContainText('Dijkstra');

    // KaTeX, Mermaid, code highlighting & citations render cleanly
    await expect(page.locator('.ct-prose .katex').first()).toBeVisible();
    await expectMermaidRendered(page);
    await expect(page.locator('.ct-prose pre.ct-code-block code')).toBeVisible();
    await expect(page.getByTestId('lesson-citations-list')).toBeVisible();

    // Clicking inline citation [1] highlights source entry #1
    await page.getByTestId('inline-citation-1').first().click();
    await expect(page.getByTestId('lesson-citation-1')).toHaveAttribute('data-highlighted', 'true');

    // TOC drawer opens and jumps to section
    await page.getByTestId('lesson-toc-toggle-btn').click();
    await expect(page.getByTestId('lesson-toc-drawer')).toBeVisible();
    await page.getByTestId('lesson-toc-item-relaxation').click();
    await expect(page.getByTestId('lesson-section-relaxation')).toHaveAttribute(
      'data-highlighted',
      'true',
    );

    // 2. Clicking in-lesson anchor card primary CTA enters interactive lab view directly (no split container)
    await page.getByTestId('lab-card-open-demo-lab-dijkstra').click();
    await expect(page.getByTestId('lesson-split-container')).toHaveCount(0);
    await expect(page.getByTestId('living-textbook-reader')).toBeHidden();
    await expect(page.getByTestId('reading-stage-pane')).toHaveAttribute(
      'data-stage-pane-visible',
      'false',
    );
    const sandboxIframe = page.getByTestId('sandbox-iframe');
    await expect(sandboxIframe).toHaveCount(1);
    await expect(page.getByTestId('back-to-section-btn')).toBeVisible();

    // Advance one Dijkstra step inside iframe so the in-lab state is non-default
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await frame.locator('#btn-step').click();
    await expect(frame.locator('#m-steps')).toHaveText('1');

    // Returning via breadcrumb restores reading mode, keeps iframe mounted but hidden, highlights section
    await page.getByTestId('back-to-section-btn').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(sandboxIframe).toHaveCount(1);
    await expect(sandboxIframe).toBeHidden();
    await expect(page.getByTestId('sandbox-stage-pane')).toHaveAttribute(
      'data-lab-pane-visible',
      'false',
    );
    await expect(page.getByTestId('lesson-section-relaxation')).toHaveAttribute(
      'data-highlighted',
      'true',
    );

    // 3. Top switcher reuses the mounted iframe, preserving in-lab state without reload
    const scrollContainer = page.getByTestId('lesson-scroll-container');
    // 等返回章节触发的平滑滚动结束，避免把滚动动画余量误判为重新挂载
    await page.waitForFunction(
      () => {
        const container = document.querySelector('[data-testid="lesson-scroll-container"]');
        if (!container) return false;
        const marker = window as unknown as { ctScrollSettled?: number };
        if (marker.ctScrollSettled === container.scrollTop) return true;
        marker.ctScrollSettled = container.scrollTop;
        return false;
      },
      null,
      { polling: 100 },
    );
    const scrollTopBeforeModeSwitch = await scrollContainer.evaluate((el) => {
      el.scrollTop = Math.min(80, Math.max(0, el.scrollHeight - el.clientHeight));
      return el.scrollTop;
    });
    expect(scrollTopBeforeModeSwitch).toBeGreaterThan(0);
    await page.getByTestId('stage-mode-lab').click();
    await expect(sandboxIframe).toBeVisible();
    await expect(frame.locator('#m-steps')).toHaveText('1');
    await page.getByTestId('stage-mode-reading').click();
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect
      .poll(async () => scrollContainer.evaluate((el) => el.scrollTop))
      .toBe(scrollTopBeforeModeSwitch);
    await expect(sandboxIframe).toBeHidden();
    await page.getByTestId('stage-mode-lab').click();
    await expect(frame.locator('#m-steps')).toHaveText('1');

    // 4. Switching session (another built-in demo) rebuilds the iframe for the target session
    await page.getByTestId('session-demo-raft').click();
    await expect(page.getByTestId('lesson-title')).toContainText('Raft');
    await expect(sandboxIframe).toHaveCount(1);
    await expect(sandboxIframe).toBeHidden();
    await expect(sandboxIframe).toHaveAttribute('title', 'Raft 选主与网络分区模拟器');
    await page.getByTestId('stage-mode-lab').click();
    await expect(sandboxIframe).toHaveAttribute('title', 'Raft 选主与网络分区模拟器');
    await page.getByTestId('session-demo-dijkstra').click();
    await expect(page.getByTestId('lesson-title')).toContainText('Dijkstra');
    await expect(sandboxIframe).toHaveCount(1);
    await expect(sandboxIframe).toBeHidden();
    await page.getByTestId('stage-mode-lab').click();
    const freshFrame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(freshFrame.locator('#m-steps')).toHaveText('0');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
