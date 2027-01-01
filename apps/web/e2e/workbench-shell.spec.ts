import { expect, test, type Page } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';
import { openSettingsTab } from './support/settings';
import { expectMermaidRendered } from './support/waits';

async function mockHealthyBackend(page: Page, latency = { pg: 4, redis: 2 }) {
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: '2026-12-31T00:00:00.000Z',
        services: {
          postgres: { ok: true, latencyMs: latency.pg },
          redis: { ok: true, latencyMs: latency.redis },
        },
      }),
    });
  });
}

test.describe('Workbench shell redesign', () => {
  test('keeps General panel copy readable and scroll-free at medium desktop width', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 818, height: 900 });
    await installE2eApiFixture(page);
    await page.goto('/app?demo=dijkstra');
    await expect(page.getByTestId('sidebar-user-email')).toBeVisible();
    await openSettingsTab(page, 'general');

    const lineCounts = await page.locator('[data-testid^="theme-option-"] p').evaluateAll((nodes) =>
      nodes.map((node) => {
        const lineHeight = Number.parseFloat(getComputedStyle(node).lineHeight);
        return Math.round(node.getBoundingClientRect().height / lineHeight);
      }),
    );
    expect(lineCounts).toEqual([1, 1, 1]);

    const introLineCount = await page
      .locator('[data-testid="settings-panel-appearance"] > p')
      .evaluate((node) => {
        const lineHeight = Number.parseFloat(getComputedStyle(node).lineHeight);
        return Math.round(node.getBoundingClientRect().height / lineHeight);
      });
    expect(introLineCount).toBe(1);
    const overflow = await page
      .getByTestId('settings-content-scroll')
      .evaluate((node) => node.scrollHeight - node.clientHeight);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('supports three-state theme (system/light/dark), live OS colorScheme sync, zero-FOUC light reload, and unified settings tabs', async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);
    let refreshed = false;

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: refreshed ? 11 : 4 },
            redis: { ok: true, latencyMs: refreshed ? 7 : 2 },
          },
        }),
      });
    });

    // Start with OS dark color scheme; default theme preference is "system"
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app');

    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expectMermaidRendered(page);
    await page.getByTestId('stage-mode-lab').click();

    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('body')).toBeVisible();
    const darkSandboxBg = await frame
      .locator('body')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(darkSandboxBg).toBe('rgb(19, 20, 23)');

    // System OS switches to light -> both host workbench and sandbox follow live without reload
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html).toHaveAttribute('data-theme', 'light');
    const lightHostBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightHostBg).toBe('rgb(247, 247, 245)');
    await expect
      .poll(() => frame.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(250, 250, 248)');

    // Open unified settings modal from sidebar bottom entry
    await page.getByTestId('open-settings-btn').click();
    const modal = page.getByTestId('settings-modal');
    await expect(modal).toBeVisible();

    // Settings navigation exposes General / Model / Token; General is selected by default
    await expect(modal.getByRole('tab')).toHaveText(['通用', '模型配置', 'Token']);
    await expect(page.getByTestId('settings-tab-general')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('theme-option-system')).toBeVisible();
    const navBox = await modal.getByRole('tablist').boundingBox();
    const generalPanelBox = await page.getByTestId('settings-panel-general').boundingBox();
    expect(navBox?.x).toBeLessThan(generalPanelBox?.x ?? 0);
    const generalModalHeight = (await modal.boundingBox())?.height ?? 0;

    // Model configuration remains available as the second section
    await page.getByTestId('settings-tab-model').click();
    await expect(page.getByTestId('provider-btn-openai')).toBeVisible();

    // Back to General -> verify system is selected, test light, dark, return to system, then lock to light
    await page.getByTestId('settings-tab-general').click();
    await expect(page.getByTestId('theme-option-system')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('theme-resolved-indicator')).toContainText('浅色');

    await page.getByTestId('theme-option-dark').click();
    await expect(page.getByTestId('theme-option-dark')).toHaveAttribute('aria-pressed', 'true');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect
      .poll(() => frame.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgb(19, 20, 23)');

    // Return to system -> immediately resumes following current OS light appearance
    await page.getByTestId('theme-option-system').click();
    await expect(page.getByTestId('theme-option-system')).toHaveAttribute('aria-pressed', 'true');
    await expect(html).toHaveAttribute('data-theme', 'light');

    // Lock explicitly to light before testing anti-FOUC reload under dark OS
    await page.getByTestId('theme-option-light').click();
    await expect(page.getByTestId('theme-option-light')).toHaveAttribute('aria-pressed', 'true');
    await expect(html).toHaveAttribute('data-theme', 'light');

    // General also carries system health diagnostics
    await expect(page.getByTestId('health-postgres-status')).toContainText('4ms');
    await expect(page.getByTestId('health-redis-status')).toContainText('2ms');

    refreshed = true;
    await page.getByTestId('refresh-health-btn').click();
    await expect(page.getByTestId('health-postgres-status')).toContainText('11ms');
    await expect(page.getByTestId('health-redis-status')).toContainText('7ms');

    // Token accounting lives in its own third section
    await page.getByTestId('settings-tab-token').click();
    await expect(page.getByTestId('settings-panel-token')).toBeVisible();
    await expect(page.getByTestId('token-usage-stat')).toContainText('0 tokens');
    const tokenModalHeight = (await modal.boundingBox())?.height ?? 0;
    expect(tokenModalHeight).toBeCloseTo(generalModalHeight, 0);

    await page.getByTestId('close-settings-btn').click();
    await expect(modal).toBeHidden();

    // Verify anti-FOUC: even if OS is dark, reloading with locked "light" NEVER flashes dark
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => {
      const seenThemes: string[] = [];
      (window as unknown as Record<string, string[]>).ctSeenThemes = seenThemes;
      const record = () => {
        const current = document.documentElement?.getAttribute('data-theme');
        if (current) seenThemes.push(current);
      };
      record();
      const observer = new MutationObserver(() => record());
      observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      document.addEventListener('DOMContentLoaded', record);
    });

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expectMermaidRendered(page);

    const seenThemes = await page.evaluate(
      () => (window as unknown as Record<string, string[]>).ctSeenThemes ?? [],
    );
    expect(seenThemes.length).toBeGreaterThan(0);
    expect(seenThemes).not.toContain('dark');
    expect(seenThemes.every((t) => t === 'light')).toBe(true);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('removes global topbar, folds left sidebar in-place into 52px rail with persistence, surfaces degraded health dot, and adapts to compact drawer', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockHealthyBackend(page);
    await page.goto('/app');
    // Wait for client hydration on living textbook reading mode
    await expectMermaidRendered(page);

    // 1. Global topbar is removed; workspace occupies full 100vh height from y=0
    await expect(page.locator('[data-testid="workbench-root"] > header')).toHaveCount(0);
    const workspaceBox = await page.getByTestId('workspace-split-container').boundingBox();
    expect(workspaceBox?.y).toBe(0);
    expect(workspaceBox?.height).toBe(900);

    // 2. Desktop starts with expanded 240px sidebar, brand, one account/settings row, and healthy (no red dot)
    const sidebar = page.getByTestId('session-sidebar');
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toContainText('WarmTutor');
    await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
    await expect(page.getByTestId('open-settings-btn')).toBeVisible();
    await expect(page.getByTestId('sidebar-model-summary')).toHaveCount(0);
    const accountRowBox = await page.getByTestId('sidebar-account-section').boundingBox();
    const settingsButtonBox = await page.getByTestId('open-settings-btn').boundingBox();
    expect(accountRowBox?.height).toBeLessThanOrEqual(48);
    expect(Math.abs((accountRowBox?.y ?? 0) - (settingsButtonBox?.y ?? 0))).toBeLessThan(16);
    await expect(page.getByTestId('settings-health-dot')).toHaveCount(0);
    const expandedBox = await sidebar.boundingBox();
    expect(expandedBox?.width).toBeCloseTo(240, 0);

    // 3. Collapse sidebar -> folds in-place into 52px icon rail keeping expand, new session, and settings
    await page.getByTestId('collapse-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    const rail = page.getByTestId('sidebar-rail');
    await expect(rail).toBeVisible();
    const railBox = await rail.boundingBox();
    expect(railBox?.width).toBeCloseTo(52, 0);
    await expect(rail.getByTestId('expand-sidebar-btn')).toBeVisible();
    await expect(rail.getByTestId('new-session-btn')).toBeVisible();
    await expect(rail.getByTestId('open-settings-btn')).toBeVisible();

    // 4. Reload persists collapsed rail state; expand restores 240px sidebar
    await page.reload();
    await expectMermaidRendered(page);
    await expect(page.getByTestId('sidebar-rail')).toBeVisible();
    await page.getByTestId('expand-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar')).toBeVisible();

    // 5. Degraded backend health lights up red dot on settings entry in both expanded and rail states
    await page.unroute('**/api/health');
    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'degraded',
          timestamp: '2026-12-31T00:00:00.000Z',
          services: {
            postgres: { ok: true, latencyMs: 5 },
            redis: { ok: false, latencyMs: 0, error: 'ECONNREFUSED' },
          },
        }),
      });
    });

    await page.reload();
    await expect(page.getByTestId('settings-health-dot')).toBeVisible();

    // Also visible in collapsed rail
    await page.getByTestId('collapse-sidebar-btn').click();
    await expect(page.getByTestId('sidebar-rail').getByTestId('settings-health-dot')).toBeVisible();

    // Clicking degraded settings button opens General, which contains the health diagnostics
    await page.getByTestId('open-settings-btn').click();
    await expect(page.getByTestId('settings-tab-general')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('health-redis-status')).toContainText('异常');
    await page.getByTestId('close-settings-btn').click();

    // 6. Compact viewport (< 768px): hides 52px rail and resizer; top-left button opens overlay drawer
    await page.setViewportSize({ width: 640, height: 800 });
    await expect(page.getByTestId('sidebar-rail')).toHaveCount(0);
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('split-resizer')).toHaveCount(0);
    await expect(page.getByTestId('compact-open-sidebar-btn')).toBeVisible();

    await page.getByTestId('compact-open-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar')).toBeVisible();
    await expect(page.getByTestId('session-sidebar-backdrop')).toBeVisible();

    // Selecting a demo session closes compact drawer automatically
    await page.getByTestId('session-demo-raft').click();
    await expect(page.getByTestId('session-sidebar')).toHaveCount(0);
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();
    await expect(page.getByTestId('lesson-title')).toContainText('Raft');
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toHaveAttribute(
      'title',
      'Raft 选主与网络分区模拟器',
    );
  });

  test('supports resizable chat/stage split with iframe shield, min-width clamps, persistence, double-click 40/60 reset, and symmetric in-place collapse/expand', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockHealthyBackend(page);
    await page.goto('/app');
    // Wait for client hydration and open lab mode to verify iframe shield during drag
    await expectMermaidRendered(page);
    await page.getByTestId('stage-mode-lab').click();
    await expect(page.getByTestId('sandbox-iframe')).toBeVisible();

    const workspace = page.getByTestId('workspace-split-container');
    const chatPanel = page.getByTestId('chat-panel');
    const stagePanel = page.getByTestId('stage-panel');
    const resizer = page.getByTestId('split-resizer');

    await expect(chatPanel).toBeVisible();
    await expect(stagePanel).toBeVisible();
    await expect(resizer).toBeVisible();
    await expect(page.getByTestId('sandbox-iframe')).toBeVisible();

    const workspaceBox = await workspace.boundingBox();
    expect(workspaceBox).not.toBeNull();
    const wsLeft = workspaceBox!.x;
    const wsWidth = workspaceBox!.width; // 1440 - 240 = 1200

    // Default split is ~40/60
    const initialChatBox = await chatPanel.boundingBox();
    expect(initialChatBox!.width / wsWidth).toBeCloseTo(0.4, 1);

    // 1. Drag across the right-side sandbox iframe (to ~60% width) and release cleanly
    const resizerBox = await resizer.boundingBox();
    const startX = resizerBox!.x + resizerBox!.width / 2;
    const startY = resizerBox!.y + resizerBox!.height / 2;
    const targetX = wsLeft + wsWidth * 0.6;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(targetX, startY, { steps: 10 });
    await page.mouse.up();

    const widenedChatBox = await chatPanel.boundingBox();
    expect(widenedChatBox!.width / wsWidth).toBeCloseTo(0.6, 1);

    // 2. Reload persists dragged ratio
    await page.reload();
    await expectMermaidRendered(page);
    await expect(page.getByTestId('split-resizer')).toBeVisible();
    await expect
      .poll(async () => ((await chatPanel.boundingBox())?.width ?? 0) / wsWidth)
      .toBeCloseTo(0.6, 1);

    // 3. Drag far left past minimum -> clamps cleanly at >= 360px without collapsing chat
    const rBox2 = (await resizer.boundingBox())!;
    await page.mouse.move(rBox2.x + rBox2.width / 2, rBox2.y + rBox2.height / 2);
    await page.mouse.down();
    await page.mouse.move(wsLeft + 40, rBox2.y + rBox2.height / 2, { steps: 8 });
    await page.mouse.up();

    await expect(chatPanel).toBeVisible();
    const minChatBox = (await chatPanel.boundingBox())!;
    expect(minChatBox.width).toBeGreaterThanOrEqual(359);
    expect(minChatBox.width).toBeLessThanOrEqual(365);

    // 4. Drag far right past minimum -> stage clamps cleanly at >= 360px without collapsing stage
    const rBox3 = (await resizer.boundingBox())!;
    await page.mouse.move(rBox3.x + rBox3.width / 2, rBox3.y + rBox3.height / 2);
    await page.mouse.down();
    await page.mouse.move(wsLeft + wsWidth - 40, rBox3.y + rBox3.height / 2, { steps: 8 });
    await page.mouse.up();

    await expect(stagePanel).toBeVisible();
    const minStageBox = (await stagePanel.boundingBox())!;
    expect(minStageBox.width).toBeGreaterThanOrEqual(359);
    expect(minStageBox.width).toBeLessThanOrEqual(365);

    // 5. Double-click resizer resets cleanly to 40/60 default split
    await resizer.dblclick();
    const resetChatBox = (await chatPanel.boundingBox())!;
    expect(resetChatBox.width / wsWidth).toBeCloseTo(0.4, 1);

    // 6. Collapse chat -> stage fills main workspace, stage cannot be collapsed, in-place expand-chat button appears on left
    await page.getByTestId('collapse-chat-btn').click();
    await expect(chatPanel).toHaveCount(0);
    await expect(page.getByTestId('split-resizer')).toHaveCount(0);
    await expect(page.getByTestId('collapse-stage-btn')).toHaveCount(0);
    await expect(page.getByTestId('expand-chat-btn')).toBeVisible();

    // Triggering milestone inside iframe keeps chat collapsed and lights up unread dot on in-place expand button
    await page.getByTestId('stage-mode-lab').click();
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('#btn-stuck')).toBeVisible();
    await frame.locator('#btn-stuck').click();
    await expect(chatPanel).toHaveCount(0);
    await expect(page.getByTestId('expand-chat-btn').getByTestId('chat-unread-dot')).toBeVisible();

    // Clicking in-place expand-chat restores chat, clears unread dot, and shows milestone reply
    await page.getByTestId('expand-chat-btn').click();
    await expect(chatPanel).toBeVisible();
    await expect(page.getByTestId('chat-unread-dot')).toHaveCount(0);
    await expect(page.getByTestId('chat-message-milestone')).toBeVisible();

    // 7. Collapse stage -> chat enters centered solo mode, cannot collapse chat, in-place expand-stage appears on right
    await page.getByTestId('collapse-stage-btn').click();
    await expect(stagePanel).toHaveCount(0);
    await expect(page.getByTestId('collapse-chat-btn')).toHaveCount(0);
    await expect(page.getByTestId('expand-stage-btn')).toBeVisible();
    await expect(chatPanel).toHaveAttribute('data-solo', 'true');

    // Clicking in-place expand-stage brings stage back
    await page.getByTestId('expand-stage-btn').click();
    await expect(stagePanel).toBeVisible();
    await expect(page.getByTestId('split-resizer')).toBeVisible();
  });
});
