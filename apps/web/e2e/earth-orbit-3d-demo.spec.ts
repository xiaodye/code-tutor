import { expect, test, type Locator } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

async function setRangeValue(locator: Locator, value: string): Promise<void> {
  await locator.evaluate((element, nextValue) => {
    const input = element as HTMLInputElement;
    input.value = nextValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

async function stubHealth(page: Parameters<typeof installE2eApiFixture>[0]): Promise<void> {
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: '2026-12-31T00:00:00.000Z',
        services: { postgres: { ok: true, latencyMs: 2 }, redis: { ok: true, latencyMs: 1 } },
      }),
    });
  });
}

test.describe('Built-in 3D demo: earth orbit, rotation & seasons', () => {
  test('landing live preview renders the offline 3D Earth lab and reacts to tilt, solstice and view controls', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    const blockedExternalRequests: string[] = [];
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        url.includes('/api/') ||
        (baseURL !== undefined && url.startsWith(baseURL)) ||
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
    await installE2eApiFixture(page, { user: null });
    await stubHealth(page);

    await page.goto('/');
    await expect(page.getByTestId('landing-live-iframe')).toBeVisible({ timeout: 15_000 });
    const tab = page.getByTestId('landing-live-tab-earth-orbit');
    await expect(tab).toBeVisible();
    await tab.click();
    await expect(page.getByTestId('landing-live-open-earth-orbit')).toHaveAttribute(
      'href',
      '/app?demo=earth-orbit',
    );
    await expect(page.getByTestId('landing-live-iframe')).toHaveAttribute(
      'title',
      '交互课件预览：地球自转、公转与四季成因',
    );

    const frame = page.frameLocator('[data-testid="landing-live-iframe"]');
    await expect(frame.locator('body')).toHaveAttribute('data-earth-state', 'ready', {
      timeout: 15_000,
    });
    await expect(frame.locator('#earth-canvas')).toBeVisible();
    await expect(frame.locator('#earth-sun-label')).toContainText('太阳');

    // 暂停公转后参数稳定，便于对比极端倾角与二分二至
    await frame.locator('#btn-toggle-orbit').click();
    await expect(frame.locator('#btn-toggle-orbit')).toContainText('暂停');

    await setRangeValue(frame.locator('#tilt-slider'), '0');
    await expect(frame.locator('#readout-tilt')).toContainText('0.00°');
    await expect(frame.locator('#readout-declination')).toContainText('0.0°');

    await setRangeValue(frame.locator('#tilt-slider'), '23.44');
    await frame.locator('#season-summer').click();
    await expect(frame.locator('#readout-orbit')).toContainText('夏至');
    await expect(frame.locator('#readout-declination')).toContainText('23.4°');
    await expect(frame.locator('#readout-altitude-tropic')).toContainText('90.0°');
    await expect(frame.locator('#readout-daylength')).toContainText('昼长夜短');

    await frame.locator('#season-winter').click();
    await expect(frame.locator('#readout-orbit')).toContainText('冬至');
    await expect(frame.locator('#readout-declination')).toContainText('-23.4°');
    await expect(frame.locator('#readout-daylength')).toContainText('昼短夜长');

    await frame.locator('#view-terminator').click();
    await expect(frame.locator('#readout-view')).toContainText('近地晨昏线');
    await expect(frame.locator('#earth-axis-label')).toBeVisible();
    await expect(frame.locator('#earth-axis-label')).toContainText('23.44°');
    await expect(frame.locator('#earth-tropic-n-label')).toBeVisible();
    await expect(frame.locator('#earth-tropic-n-label')).toContainText('北回归线');
    await expect(frame.locator('#earth-equator-label')).toBeVisible();
    await expect(frame.locator('#earth-equator-label')).toContainText('赤道');

    expect(blockedExternalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('workbench demo loads the living textbook, syncs bridge state, triggers milestones and keeps a restrained dark space viewport in light theme', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    const blockedExternalRequests: string[] = [];
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        url.includes('/api/') ||
        (baseURL !== undefined && url.startsWith(baseURL)) ||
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
    await installE2eApiFixture(page);
    await stubHealth(page);

    await page.goto('/app?demo=earth-orbit');
    await expect(page.getByTestId('session-demo-earth-orbit')).toHaveAttribute(
      'data-active',
      'true',
    );
    await expect(page.getByTestId('lesson-title')).toContainText('地球自转、公转与四季成因');
    await expect(page.getByTestId('lesson-section-rotation-daynight')).toContainText('晨昏线');
    await expect(page.getByTestId('lesson-section-tilt-seasons')).toContainText('黄赤交角');
    await expect(page.getByTestId('lesson-section-solstice-comparison')).toContainText('二分二至');
    await expect(page.getByTestId('lesson-section-distance-myth')).toContainText('日地距离');

    await page.getByTestId('stage-mode-lab').click();
    const iframe = page.getByTestId('sandbox-iframe');
    await expect(iframe).toHaveAttribute('title', '地球自转、公转与四季成因');
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('body')).toHaveAttribute('data-earth-state', 'ready', {
      timeout: 15_000,
    });
    await expect(frame.locator('#earth-canvas')).toBeVisible();
    await expect(frame.locator('#earth-labels')).toBeVisible();
    await expect(frame.locator('#earth-sun-label')).toContainText('太阳');

    // 暂停公转，避免自动公转覆盖后续同步原因
    await frame.locator('#btn-toggle-orbit').click();

    // 这里卡住了 → TutorBridge.emitMilestone → 本地苏格拉底式点拨
    await frame.locator('#btn-stuck').click();
    await expect(page.getByTestId('chat-message-milestone').last()).toContainText('太阳直射点');

    // 关键检查点同样触发里程碑
    await frame.locator('#btn-checkpoint').click();
    await expect(page.getByTestId('chat-message-milestone').last()).toContainText('倾角对比');

    await setRangeValue(frame.locator('#tilt-slider'), '0');
    await expect(frame.locator('#readout-tilt')).toContainText('0.00°');
    await frame.locator('#view-north').click();
    await expect(frame.locator('#readout-view')).toContainText('北极俯视');
    await expect(frame.locator('#earth-axis-label')).toBeVisible();
    await expect(frame.locator('#earth-axis-label')).toContainText('0.00°');

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-status').click();
    await expect(page.getByTestId('bridge-sync-summary')).toContainText('view_mode');
    await expect(page.getByTestId('bridge-sync-summary')).toContainText('同步');
    await page.getByTestId('close-settings-btn').click();

    // 切换浅色主题：外围控件跟随宿主变量，深空视口与空间标注保持可读
    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();

    await expect(frame.locator('body')).toHaveAttribute('data-earth-theme', 'light');
    const lightThemeColors = await frame.locator('#control-panel').evaluate((panel) => {
      const spaceViewport = document.getElementById('space-viewport')!;
      const label = document.getElementById('earth-axis-label')!;
      return {
        panelBackground: getComputedStyle(panel).backgroundColor,
        spaceBackground: getComputedStyle(spaceViewport).backgroundColor,
        labelBackground: getComputedStyle(label).backgroundColor,
        labelColor: getComputedStyle(label).color,
      };
    });
    expect(lightThemeColors.panelBackground).toBe('rgb(255, 255, 255)');
    expect(lightThemeColors.labelBackground).toBe('rgb(255, 255, 255)');
    const spaceRgb = lightThemeColors.spaceBackground.match(/\d+/g)?.slice(0, 3).map(Number);
    expect(spaceRgb).toBeDefined();
    expect((spaceRgb?.[0] ?? 255) + (spaceRgb?.[1] ?? 255) + (spaceRgb?.[2] ?? 255)).toBeLessThan(
      120,
    );

    expect(blockedExternalRequests).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('earth-orbit demo shows an environment fallback card when WebGL is unavailable', async ({
    page,
    baseURL,
  }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await page.addInitScript(() => {
      const originalGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function getContext(
        this: HTMLCanvasElement,
        type: string,
        ...args: unknown[]
      ) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
        return Reflect.apply(originalGetContext, this, [type, ...args]);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });
    await page.route('**/*', async (route) => {
      const url = route.request().url();
      if (
        url.includes('/api/') ||
        (baseURL !== undefined && url.startsWith(baseURL)) ||
        url.startsWith('data:') ||
        url.startsWith('blob:') ||
        url.startsWith('about:')
      ) {
        await route.continue();
        return;
      }
      await route.abort();
    });
    await installE2eApiFixture(page);
    await stubHealth(page);

    await page.goto('/app?demo=earth-orbit');
    await expect(page.getByTestId('lesson-title')).toContainText('地球自转、公转与四季成因');
    await page.getByTestId('stage-mode-lab').click();
    const frame = page.frameLocator('[data-testid="sandbox-iframe"]');
    await expect(frame.locator('body')).toHaveAttribute('data-earth-state', 'fallback');
    await expect(frame.locator('#earth-fallback')).toBeVisible();
    await expect(frame.locator('#earth-fallback')).toContainText('不支持 WebGL');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
