import { expect, test, type Page } from '@playwright/test';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const TURN_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = '2026-12-31T00:00:00.000Z';

function formatSse(events: Array<{ id: string; payload: unknown }>): string {
  return events
    .map(
      (ev) =>
        `id: ${ev.id}\nevent: ${(ev.payload as { type: string }).type}\ndata: ${JSON.stringify({
          id: ev.id,
          turnId: TURN_ID,
          sessionId: SESSION_ID,
          timestamp: NOW,
          payload: ev.payload,
        })}\n\n`,
    )
    .join('');
}

async function mockHealthyHealth(page: Page) {
  await page.route('**/api/health', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: NOW,
        services: {
          postgres: { ok: true, latencyMs: 3 },
          redis: { ok: true, latencyMs: 1 },
        },
      }),
    });
  });
}

async function installAuthenticatedSessionApi(page: Page) {
  const session = {
    id: SESSION_ID,
    title: '流式布局切换会话',
    activeLabId: null,
    modelProvider: 'deepseek',
    modelName: 'deepseek-reasoner',
    createdAt: NOW,
    updatedAt: NOW,
  };

  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: { id: USER_ID, email: 'zustand@example.com', createdAt: NOW },
      }),
    });
  });

  await page.route('**/api/auth/logout', async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.route('**/api/model-config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        config: {
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          hasApiKey: true,
          apiKeyLast4: '1234',
          updatedAt: NOW,
        },
      }),
    });
  });

  await page.route('**/api/sessions', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sessions: [session] }),
    });
  });

  await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ session, turns: [], labs: [], lesson: null }),
    });
  });

  return session;
}

test.describe('Zustand client state', () => {
  test('keeps legacy preference storage formats, sanitizes invalid values, and writes raw theme/layout data', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => {
      window.localStorage.setItem('warm-tutor.theme', 'not-a-theme');
      window.localStorage.setItem(
        'warm-tutor.layoutState',
        JSON.stringify({
          sidebarOpen: false,
          chatOpen: false,
          stageOpen: false,
          chatWidthRatio: 9,
        }),
      );
    });
    await mockHealthyHealth(page);

    await page.goto('/app');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();

    // 非法主题值回退为跟随系统；对话与舞台同时收起被修复为同时展开，侧栏收起态保留
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByTestId('sidebar-rail')).toBeVisible();
    await expect(page.getByTestId('chat-panel')).toBeVisible();
    await expect(page.getByTestId('stage-panel')).toBeVisible();

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await expect(page.getByTestId('theme-option-system')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // 主题仍以原始字符串格式写入，兼容既有用户数据
    expect(await page.evaluate(() => window.localStorage.getItem('warm-tutor.theme'))).toBe(
      'light',
    );
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId('expand-sidebar-btn').click();
    await expect(page.getByTestId('session-sidebar')).toBeVisible();
    const rawLayout = (await page.evaluate(() =>
      JSON.parse(window.localStorage.getItem('warm-tutor.layoutState') ?? 'null'),
    )) as Record<string, unknown>;
    expect(rawLayout).toMatchObject({ sidebarOpen: true, chatOpen: true, stageOpen: true });
    expect(rawLayout).not.toHaveProperty('state');
    expect(rawLayout.chatWidthRatio).toBeCloseTo(0.95, 5);
  });

  test('keeps client state working in memory when browser storage is unavailable', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.addInitScript(() => {
      Storage.prototype.getItem = () => {
        throw new DOMException('storage blocked', 'SecurityError');
      };
      Storage.prototype.setItem = () => {
        throw new DOMException('storage blocked', 'SecurityError');
      };
      Storage.prototype.removeItem = () => {
        throw new DOMException('storage blocked', 'SecurityError');
      };
    });
    await mockHealthyHealth(page);

    await page.goto('/app');
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();

    await page.getByTestId('collapse-sidebar-btn').click();
    await expect(page.getByTestId('sidebar-rail')).toBeVisible();

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('theme-option-light')).toHaveAttribute('aria-pressed', 'true');

    expect(pageErrors).toEqual([]);
  });

  test('syncs theme and layout preference changes across tabs', async ({ context }) => {
    const tabA = await context.newPage();
    const tabB = await context.newPage();
    for (const tab of [tabA, tabB]) {
      await tab.setViewportSize({ width: 1440, height: 900 });
      await mockHealthyHealth(tab);
      await tab.goto('/app');
      await expect(tab.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    }

    await tabA.getByTestId('open-settings-btn').click();
    await tabA.getByTestId('settings-tab-appearance').click();
    await tabA.getByTestId('theme-option-dark').click();
    await expect(tabB.locator('html')).toHaveAttribute('data-theme', 'dark');
    await tabA.getByTestId('close-settings-btn').click();

    await tabA.getByTestId('collapse-sidebar-btn').click();
    await expect(tabB.getByTestId('sidebar-rail')).toBeVisible();
    await tabA.getByTestId('expand-sidebar-btn').click();
    await expect(tabB.getByTestId('session-sidebar')).toBeVisible();
  });

  test('theme and layout interactions do not trigger new API requests', async ({ page }) => {
    const apiPaths: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        apiPaths.push(url.pathname);
      }
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockHealthyHealth(page);

    const healthResponse = page.waitForResponse((response) =>
      response.url().includes('/api/health'),
    );
    const memoryResponse = page.waitForResponse((response) =>
      response.url().includes('/api/memory/graph'),
    );
    await page.goto('/app');
    await Promise.all([healthResponse, memoryResponse]);
    await expect(page.getByTestId('lesson-mermaid-block').locator('svg')).toBeVisible();
    await page.waitForTimeout(200);

    const before = apiPaths.length;

    await page.getByTestId('open-settings-btn').click();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('theme-option-dark').click();
    await page.getByTestId('theme-option-light').click();
    await page.getByTestId('close-settings-btn').click();

    await page.getByTestId('collapse-sidebar-btn').click();
    await page.getByTestId('expand-sidebar-btn').click();
    await page.getByTestId('collapse-chat-btn').click();
    await page.getByTestId('expand-chat-btn').click();
    await page.getByTestId('collapse-stage-btn').click();
    await page.getByTestId('expand-stage-btn').click();

    await page.waitForTimeout(300);
    expect(apiPaths).toHaveLength(before);
  });

  test('does not refetch sessions or model config when chat or settings remount after data becomes stale', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      const realNow = Date.now.bind(Date);
      let offset = 0;
      (window as unknown as { advanceClientClock: (ms: number) => void }).advanceClientClock = (
        ms,
      ) => {
        offset += ms;
      };
      Date.now = () => realNow() + offset;
    });
    await mockHealthyHealth(page);
    await installAuthenticatedSessionApi(page);

    const requestCounts = { sessions: 0, modelConfig: 0 };
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/sessions') requestCounts.sessions += 1;
      if (url.pathname === '/api/model-config') requestCounts.modelConfig += 1;
    });

    await page.goto(`/sessions/${SESSION_ID}`);
    await expect(page.getByTestId('chat-input')).toBeVisible();
    await expect(page.getByTestId('sidebar-model-summary')).toContainText(
      'deepseek/deepseek-reasoner',
    );
    await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toBeVisible();
    const before = { ...requestCounts };

    await page.evaluate(() => {
      (window as unknown as { advanceClientClock: (ms: number) => void }).advanceClientClock(
        6 * 60 * 1000,
      );
    });

    await page.getByTestId('collapse-chat-btn').click();
    await expect(page.getByTestId('chat-panel')).toHaveCount(0);
    await page.getByTestId('expand-chat-btn').click();
    await expect(page.getByTestId('chat-panel')).toBeVisible();

    await page.getByTestId('open-settings-btn').click();
    await expect(page.getByTestId('settings-panel-model')).toBeVisible();
    await page.getByTestId('settings-tab-appearance').click();
    await page.getByTestId('close-settings-btn').click();
    await page.waitForTimeout(300);

    expect(requestCounts).toEqual(before);
  });

  test('keeps streaming and messages intact across layout toggles, then clears runtime state on logout', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockHealthyHealth(page);
    const session = await installAuthenticatedSessionApi(page);

    let detailGets = 0;
    await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
      detailGets += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ session, turns: [], labs: [], lesson: null }),
      });
    });

    let markTurnRequested: (() => void) | null = null;
    const turnRequested = new Promise<void>((resolve) => {
      markTurnRequested = resolve;
    });
    const turnGate = { release: () => {} };
    let turnGets = 0;
    await page.route(`**/api/sessions/${SESSION_ID}/turns`, async (route) => {
      turnGets += 1;
      markTurnRequested?.();
      await new Promise<void>((resolve) => {
        turnGate.release = resolve;
      });
      const sse = formatSse([
        {
          id: '1-1',
          payload: {
            type: 'turn_started',
            turnId: TURN_ID,
            sessionId: SESSION_ID,
            userTurnId: '33333333-3333-4333-8333-333333333333',
          },
        },
        {
          id: '1-2',
          payload: { type: 'text_delta', delta: '流式回复在布局切换后仍然完整。' },
        },
        {
          id: '1-3',
          payload: { type: 'usage', inputTokens: 10, outputTokens: 5 },
        },
        {
          id: '1-4',
          payload: {
            type: 'turn_completed',
            turnId: TURN_ID,
            text: '流式回复在布局切换后仍然完整。',
            thinking: '',
            labId: null,
          },
        },
      ]);
      await route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'X-Turn-Id': TURN_ID,
        },
        body: sse,
      });
    });

    await page.goto(`/sessions/${SESSION_ID}`);
    await expect(page.getByTestId('chat-input')).toBeVisible();
    await expect.poll(() => detailGets).toBe(1);

    await page.getByTestId('chat-input').fill('在流式输出中切换布局');
    await page.getByTestId('chat-send-btn').click();
    await turnRequested;
    await expect(page.getByTestId('chat-messages')).toContainText('在流式输出中切换布局');

    // 流式请求尚未返回时收起对话，再恢复展开并等待回复完成
    await page.getByTestId('collapse-chat-btn').click();
    await expect(page.getByTestId('chat-panel')).toHaveCount(0);
    turnGate.release();
    await expect(page.getByTestId('chat-unread-dot')).toBeVisible();
    await page.getByTestId('expand-chat-btn').click();
    await expect(page.getByTestId('chat-messages')).toContainText('流式回复在布局切换后仍然完整。');

    // 纯界面操作不会重新拉取会话详情或重复发送回合
    expect(detailGets).toBe(1);
    expect(turnGets).toBe(1);

    // 退出登录后运行时状态清空，回到只读示例引导
    await page.getByTestId('sidebar-logout-btn').click();
    await expect(page.getByTestId('login-page')).toBeVisible();
    await page.getByRole('link', { name: '先看内置示例' }).click();
    await expect(page.getByTestId('chat-messages')).toContainText('苏格拉底引导');
    await expect(page.getByTestId('chat-messages')).not.toContainText(
      '流式回复在布局切换后仍然完整。',
    );
  });
});
