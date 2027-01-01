import { expect, test, type Page } from '@playwright/test';

interface MockSession {
  id: string;
  title: string;
  activeLabId: string | null;
  modelProvider: 'openai' | null;
  modelName: string | null;
  createdAt: string;
  updatedAt: string;
}

const SESSION_A = '11111111-1111-4111-8111-111111111111';
const SESSION_B = '22222222-2222-4222-8222-222222222222';
const SESSION_C = '33333333-3333-4333-8333-333333333333';

async function installRoutingApiStub(page: Page, initialAuthed = true) {
  let authed = initialAuthed;
  let sessions: MockSession[] = [
    {
      id: SESSION_A,
      title: '红黑树旋转原理',
      activeLabId: null,
      modelProvider: 'openai',
      modelName: 'gpt-4.1',
      createdAt: '2026-12-31T10:00:00.000Z',
      updatedAt: '2026-12-31T12:00:00.000Z',
    },
    {
      id: SESSION_B,
      title: 'Raft 选主脑裂',
      activeLabId: null,
      modelProvider: 'openai',
      modelName: 'gpt-4.1',
      createdAt: '2026-12-31T09:00:00.000Z',
      updatedAt: '2026-12-31T11:00:00.000Z',
    },
  ];

  await page.route('**/api/auth/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'GET' && url.pathname === '/api/auth/me') {
      if (!authed) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'UNAUTHORIZED', message: '未登录' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            email: 'router@example.com',
            createdAt: '2026-12-31T08:00:00.000Z',
          },
        }),
      });
      return;
    }
    if (req.method() === 'POST' && url.pathname === '/api/auth/login') {
      authed = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            email: 'router@example.com',
            createdAt: '2026-12-31T08:00:00.000Z',
          },
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.route('**/api/model-config', async (route) => {
    if (!authed) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        config: {
          provider: 'openai',
          model: 'gpt-4.1',
          hasApiKey: true,
          apiKeyLast4: '1234',
          updatedAt: '2026-12-31T08:00:00.000Z',
        },
      }),
    });
  });

  await page.route('**/api/sessions**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (!authed) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      return;
    }

    if (method === 'GET' && url.pathname === '/api/sessions') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ sessions }),
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/sessions') {
      const created: MockSession = {
        id: SESSION_C,
        title: '新学习会话',
        activeLabId: null,
        modelProvider: 'openai',
        modelName: 'gpt-4.1',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      sessions = [created, ...sessions];
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify(created),
      });
      return;
    }

    const idMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (idMatch) {
      const id = idMatch[1];
      if (method === 'GET') {
        const found = sessions.find((s) => s.id === id);
        if (!found) {
          await route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({ code: 'SESSION_NOT_FOUND', message: '未找到学习会话' }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            session: found,
            turns: [
              {
                id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                sessionId: found.id,
                role: 'assistant',
                content: `当前会话内容：${found.title}`,
                thinking: '',
                status: 'completed',
                toolCalls: [],
                researchSteps: [],
                changeCards: [],
                selectionQuote: null,
                labId: null,
                milestoneKind: null,
                snapshot: null,
                createdAt: found.createdAt,
                updatedAt: found.updatedAt,
              },
            ],
            labs: [],
            lesson: null,
          }),
        });
        return;
      }

      if (method === 'DELETE') {
        sessions = sessions.filter((s) => s.id !== id);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ deleted: true, id }),
        });
        return;
      }
    }

    await route.continue();
  });
}

test('authenticated /app redirects to latest session, supports switching/reload/back/forward/new/delete to /app', async ({
  page,
}) => {
  await installRoutingApiStub(page, true);

  // 已登录直访 /app 自动跳转到最近一条会话 A
  await page.goto('/app');
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_A}$`));
  await expect(page.getByText('当前会话内容：红黑树旋转原理')).toBeVisible();

  // 点击会话 B 更新 URL 并支持刷新精准恢复
  await page.getByTestId(`session-item-${SESSION_B}`).locator('button').first().click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_B}$`));
  await expect(page.getByText('当前会话内容：Raft 选主脑裂')).toBeVisible();

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_B}$`));
  await expect(page.getByText('当前会话内容：Raft 选主脑裂')).toBeVisible();

  // 浏览器后退 / 前进切换会话
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_A}$`));
  await expect(page.getByText('当前会话内容：红黑树旋转原理')).toBeVisible();

  await page.goForward();
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_B}$`));

  // 新建会话同步导航至 /sessions/$newId
  await page.getByTestId('new-session-btn').click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_C}$`));

  // 删除当前激活会话后一律回 /app 且不会立刻再跳去其他历史会话
  await page.getByTestId(`delete-session-btn-${SESSION_C}`).click();
  await page.getByTestId('confirm-delete-session-btn').click();
  await expect(page).toHaveURL(/\/app$/);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/\/app$/);
});

test('authenticated /app?demo=raft skips redirect; unauthenticated /sessions/:id keeps deep link and opens auth modal; 404 shows fallback', async ({
  page,
}) => {
  // 1) 已登录显式访问 /app?demo=raft 豁免自动跳转
  await installRoutingApiStub(page, true);
  await page.goto('/app?demo=raft');
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/app\?demo=raft$/);

  // 2) 访问不存在/越权会话展示友好 404 兜底
  await page.goto('/sessions/99999999-9999-4999-8999-999999999999');
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('session-not-found')).toBeVisible();
  await page.getByTestId('session-not-found-home-btn').click();
  await expect(page).toHaveURL(/\/app$/);

  // 3) 未登录直访 /sessions/$sessionId 保留深链，通过站内认证弹框登录后继续加载该会话
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await installRoutingApiStub(page, false);
  await page.goto(`/sessions/${SESSION_B}`);
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_B}$`));
  await expect(page.getByTestId('session-auth-gate')).toBeVisible();

  await page.getByTestId('session-auth-login-btn').click();
  await expect(page.getByTestId('auth-modal')).toBeVisible();
  await page.getByTestId('auth-modal-email-input').fill('router@example.com');
  await page.getByTestId('auth-modal-password-input').fill('password123');
  await page.getByTestId('auth-modal-submit-btn').click();
  await expect(page.getByTestId('auth-modal')).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_B}$`));
  await expect(page.getByTestId('session-auth-gate')).toHaveCount(0);
  await expect(page.getByTestId('chat-panel')).toBeVisible();
});

test('refreshing a session route never marks the default demo active while session detail is loading', async ({
  page,
}) => {
  await installRoutingApiStub(page, true);

  await page.goto('/app');
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_A}$`));
  await page.getByTestId(`session-item-${SESSION_B}`).locator('button').first().click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_B}$`));
  await expect(page.getByText('当前会话内容：Raft 选主脑裂')).toBeVisible();

  let releaseDetail: (() => void) | undefined;
  const detailGate = new Promise<void>((resolve) => {
    releaseDetail = resolve;
  });
  await page.route(`**/api/sessions/${SESSION_B}`, async (route) => {
    await detailGate;
    await route.fallback();
  });

  const detailRequest = page.waitForRequest(
    (request) =>
      request.method() === 'GET' &&
      new URL(request.url()).pathname === `/api/sessions/${SESSION_B}`,
  );

  try {
    await page.reload();
    await detailRequest;
    await expect(page.getByTestId(`session-item-${SESSION_B}`)).toBeVisible();

    // 会话详情尚未返回时，默认 Dijkstra 示例和个人会话都不应被误标为激活
    await expect(page.getByTestId('session-demo-dijkstra')).toHaveAttribute('data-active', 'false');
    await expect(page.getByTestId(`session-item-${SESSION_B}`)).toHaveAttribute(
      'data-active',
      'false',
    );

    releaseDetail?.();
    await expect(page.getByText('当前会话内容：Raft 选主脑裂')).toBeVisible();
    await expect(page.getByTestId('session-demo-dijkstra')).toHaveAttribute('data-active', 'false');
    await expect(page.getByTestId(`session-item-${SESSION_B}`)).toHaveAttribute(
      'data-active',
      'true',
    );
  } finally {
    releaseDetail?.();
  }
});
