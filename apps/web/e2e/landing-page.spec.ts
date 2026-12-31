import { expect, test } from '@playwright/test';
import { installE2eApiFixture } from './support/api-fixtures';
import { collectBrowserErrors } from './support/browser-errors';

const DEMO_TITLES = [
  'Dijkstra / A* 寻路步进实验',
  'Raft 选主与网络分区模拟器',
  'JS Event Loop 宏微任务调度台',
  '复利增长与 72 法则动态图',
  '简谐振动与阻尼衰减模拟',
  '地球自转、公转与四季成因',
];

const LANDING_TITLE = 'WarmTutor — 面向硬核概念的跨学科学习工作台';

test.describe('公开 SSR 落地页与工作台入口切换', () => {
  test('初始 HTTP 响应包含独立元数据、Hero、6 套示例与 CTA，且不输出工作台壳层', async ({
    request,
  }) => {
    const response = await request.get('/');
    expect(response.status()).toBe(200);
    const html = await response.text();

    expect(html).toContain(`<title>${LANDING_TITLE}</title>`);
    expect(html).toContain('name="description"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('name="twitter:card"');
    expect(html).toContain('summary_large_image');
    expect(html).toContain('rel="icon"');
    expect(html).toContain('href="/favicon.svg"');
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('把硬核概念');
    for (const title of DEMO_TITLES) {
      expect(html).toContain(title);
    }
    expect(html).toContain('href="/app?demo=dijkstra"');
    expect(html).toContain('href="https://github.com/xiaodye/warm-tutor"');
    expect(html).toContain('MIT License');

    // 落地页不输出工作台、认证弹窗等壳层标记
    expect(html).not.toContain('workbench-root');
    expect(html).not.toContain('auth-modal');
    expect(html).not.toContain('sidebar-login-btn');
  });

  test('旧 /?demo= 链接由服务端 307 重定向到 /app 并保留示例标识', async ({ request }) => {
    const response = await request.get('/?demo=raft', { maxRedirects: 0 });
    expect(response.status()).toBe(307);
    expect(response.headers()['location']).toBe('/app?demo=raft');
  });

  test('访客打开落地页不出现工作台壳层，也不自动发起登录/会话/模型/记忆请求', async ({ page }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    const apiRequests: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) apiRequests.push(url.pathname);
    });

    await page.goto('/');

    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('把硬核概念');
    await expect(page.getByTestId('landing-demo-dijkstra')).toHaveAttribute(
      'href',
      '/app?demo=dijkstra',
    );
    await expect(page.getByTestId('workbench-root')).toHaveCount(0);
    await expect(page.getByTestId('auth-modal')).toHaveCount(0);
    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('禁用 JavaScript 时核心内容、示例与 CTA 仍可读，旧链接仍被服务端重定向', async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
    const page = await context.newPage();

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('把硬核概念');
    for (const title of DEMO_TITLES) {
      await expect(page.getByText(title).first()).toBeVisible();
    }
    await expect(page.getByRole('link', { name: '免登录体验示例' }).first()).toHaveAttribute(
      'href',
      '/app?demo=dijkstra',
    );
    await expect(page.getByTestId('landing-live-open-dijkstra')).toHaveAttribute(
      'href',
      '/app?demo=dijkstra',
    );
    await expect(page.getByText('MIT License').first()).toBeVisible();

    await page.goto('/?demo=raft');
    await expect(page).toHaveURL(/\/app\?demo=raft$/);

    await context.close();
  });

  test('落地页内嵌真实交互课件可直接操作，并可切换到其他示例后进入对应 demo 会话', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByTestId('landing-live')).toBeVisible();
    await expect(page.getByTestId('landing-live-open-dijkstra')).toHaveAttribute(
      'href',
      '/app?demo=dijkstra',
    );

    await expect(page.getByTestId('landing-live-iframe')).toBeVisible({ timeout: 15_000 });
    const dijkstraFrame = page.frameLocator('[data-testid="landing-live-iframe"]');
    await dijkstraFrame.locator('#btn-step').click();
    await expect(dijkstraFrame.locator('#m-steps')).toHaveText('1');

    await page.getByTestId('landing-live-tab-compound-interest').click();
    await expect(page.getByTestId('landing-live-open-compound-interest')).toHaveAttribute(
      'href',
      '/app?demo=compound-interest',
    );
    await expect(page.getByTestId('landing-live-iframe')).toHaveAttribute(
      'title',
      '交互课件预览：复利增长与 72 法则动态图',
    );

    const compoundFrame = page.frameLocator('[data-testid="landing-live-iframe"]');
    const before = await compoundFrame.locator('#m-compound').textContent();
    await compoundFrame.locator('#slider-rate').evaluate((element) => {
      const input = element as HTMLInputElement;
      input.value = '12';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect.poll(() => compoundFrame.locator('#m-compound').textContent()).not.toBe(before);

    await page.getByTestId('landing-live-open-compound-interest').click();
    await expect(page).toHaveURL(/\/app\?demo=compound-interest$/);
    await expect(page.getByTestId('workbench-root')).toBeVisible();
  });

  test('无存储偏好时落地页默认深色，主题切换写入共享存储并被工作台延续', async ({ page }) => {
    const { consoleErrors, pageErrors } = collectBrowserErrors(page);
    await installE2eApiFixture(page);
    await page.emulateMedia({ colorScheme: 'light' });

    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('landing-theme-toggle')).toBeEnabled();

    await page.getByTestId('landing-theme-toggle').click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => window.localStorage.getItem('warm-tutor.theme'))).toBe(
      'light',
    );

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.goto('/app');
    await expect(html).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('workbench-root')).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('显式“跟随系统”偏好被落地页尊重并实时跟随系统明暗变化', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.addInitScript(() => {
      window.localStorage.setItem('warm-tutor.theme', 'system');
    });

    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'light');

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveAttribute('data-theme', 'dark');
  });

  test('主 CTA 进入真实内置示例，页头登录入口与登录页示例入口指向正确', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('landing-hero').getByRole('link', { name: '免登录体验示例' }).click();

    await expect(page).toHaveURL(/\/app\?demo=dijkstra$/);
    await expect(page.getByTestId('workbench-root')).toBeVisible();
    await expect(page.getByTestId('session-demo-dijkstra')).toHaveAttribute('data-active', 'true');
    await expect(page.getByTestId('living-textbook-reader')).toBeVisible();

    await page.goto('/');
    await page.getByTestId('landing-header').getByRole('link', { name: '登录 / 注册' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('login-page')).toBeVisible();

    await page.getByRole('link', { name: '先看内置示例' }).click();
    await expect(page).toHaveURL(/\/app\?demo=dijkstra$/);
  });

  test('已登录访客仍看到落地页，并可一键打开工作台', async ({ page }) => {
    await installE2eApiFixture(page);
    await page.goto('/');

    await expect(page.getByTestId('landing-page')).toBeVisible();
    await expect(page.getByTestId('workbench-root')).toHaveCount(0);

    await page.getByTestId('landing-header').getByRole('link', { name: '打开工作台' }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId('workbench-root')).toBeVisible();
  });

  test('未知路由的 404 主操作回到 /app 学习工作台', async ({ page }) => {
    await page.goto('/does-not-exist');
    await expect(page.getByTestId('route-not-found')).toBeVisible();
    await page.getByRole('link', { name: '返回学习工作台' }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId('workbench-root')).toBeVisible();
  });
});
