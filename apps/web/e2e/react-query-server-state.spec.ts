import { expect, test, type Page } from '@playwright/test';
import { expectMermaidRendered } from './support/waits';

interface MockSession {
  id: string;
  title: string;
  activeLabId: string | null;
  modelProvider: 'openai' | null;
  modelName: string | null;
  createdAt: string;
  updatedAt: string;
}

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'alice@example.com',
  createdAt: '2026-12-31T08:00:00.000Z',
};

const CREATED_SESSION_ID = '44444444-4444-4444-8444-444444444444';

async function installSessionApi(page: Page, initialSessions: MockSession[]) {
  const state = {
    sessions: [...initialSessions],
    listRequests: 0,
    createdIds: [] as string[],
  };

  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: USER }),
    });
  });

  await page.route('**/api/model-config', async (route) => {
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

    if (method === 'GET' && url.pathname === '/api/sessions') {
      state.listRequests += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ sessions: state.sessions }),
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/sessions') {
      const body = JSON.parse(req.postData() ?? '{}') as {
        title?: string;
        modelProvider?: 'openai' | null;
        modelName?: string | null;
      };
      const now = new Date().toISOString();
      const created: MockSession = {
        id: CREATED_SESSION_ID,
        title: body.title ?? '新学习会话',
        activeLabId: null,
        modelProvider: body.modelProvider ?? null,
        modelName: body.modelName ?? null,
        createdAt: now,
        updatedAt: now,
      };
      state.sessions = [created, ...state.sessions];
      state.createdIds.push(created.id);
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
      if (method === 'PATCH') {
        const body = JSON.parse(req.postData() ?? '{}') as { title?: string };
        const found = state.sessions.find((s) => s.id === id);
        if (!found) {
          await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
          return;
        }
        found.title = body.title ?? found.title;
        found.updatedAt = new Date().toISOString();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(found),
        });
        return;
      }

      if (method === 'DELETE') {
        state.sessions = state.sessions.filter((s) => s.id !== id);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ deleted: true, id }),
        });
        return;
      }

      if (method === 'GET') {
        const found = state.sessions.find((s) => s.id === id);
        if (!found) {
          await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ session: found, turns: [], labs: [], lesson: null }),
        });
        return;
      }
    }

    await route.continue();
  });

  return state;
}

test('会话列表在新建、重命名、删除后从服务器重新核对', async ({ page }) => {
  const state = await installSessionApi(page, []);

  await page.goto('/app');
  await expect(page.getByTestId('sessions-empty-hint')).toBeVisible();
  await expect.poll(() => state.listRequests).toBe(1);

  // 新建会话成功后重新获取列表
  await page.getByTestId('new-session-btn').click();
  await expect(page).toHaveURL(new RegExp(`/sessions/${CREATED_SESSION_ID}$`));
  await expect.poll(() => state.listRequests).toBe(2);
  await expect(page.getByTestId(`session-item-${CREATED_SESSION_ID}`)).toContainText('新学习会话');

  // 重命名成功后重新获取列表
  await page.getByTestId(`rename-session-btn-${CREATED_SESSION_ID}`).click();
  await page.getByTestId('rename-session-input').fill('重命名后的会话');
  await page.getByTestId('rename-session-input').press('Enter');
  await expect(page.getByTestId(`session-item-${CREATED_SESSION_ID}`)).toContainText(
    '重命名后的会话',
  );
  await expect.poll(() => state.listRequests).toBe(3);

  // 删除成功后重新获取列表并回到空态
  await page.getByTestId(`delete-session-btn-${CREATED_SESSION_ID}`).click();
  await page.getByTestId('confirm-delete-session-btn').click();
  await expect(page).toHaveURL(/\/app$/);
  await expect.poll(() => state.listRequests).toBe(4);
  await expect(page.getByTestId('sessions-empty-hint')).toBeVisible();
});

test('模型配置在有效期内不因设置弹窗重开而重复请求', async ({ page }) => {
  let modelConfigGets = 0;

  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: USER }),
    });
  });

  await page.route('**/api/model-config', async (route) => {
    if (route.request().method() === 'GET') modelConfigGets += 1;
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

  await page.goto('/app?demo=dijkstra');
  await expect(page.getByTestId('sidebar-user-email')).toHaveText(USER.email);
  await expect.poll(() => modelConfigGets).toBe(1);
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');

  for (let i = 0; i < 2; i += 1) {
    await page.getByTestId('open-settings-btn').click();
    await expect(page.getByTestId('settings-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-modal')).toBeHidden();
  }

  await page.waitForTimeout(300);
  expect(modelConfigGets).toBe(1);
});

test('会话列表请求失败时只尝试一次并显示空态', async ({ page }) => {
  let sessionGets = 0;

  await page.route('**/api/auth/me', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: USER }),
    });
  });

  await page.route('**/api/model-config', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ configured: false }),
    });
  });

  await page.route('**/api/sessions**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'GET' && url.pathname === '/api/sessions') {
      sessionGets += 1;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: '会话列表暂不可用' }),
      });
      return;
    }
    await route.continue();
  });

  await page.goto('/app');
  await expect(page.getByTestId('sessions-empty-hint')).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect.poll(() => sessionGets).toBe(1);
  await page.waitForTimeout(1500);
  expect(sessionGets).toBe(1);
});

test('切换账号时不会闪现上一账号的会话与模型配置', async ({ page }) => {
  const USER_A = {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    email: 'a@example.com',
    createdAt: '2026-12-31T08:00:00.000Z',
  };
  const USER_B = {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    email: 'b@example.com',
    createdAt: '2026-12-31T09:00:00.000Z',
  };
  const SESSION_A = '11111111-1111-4111-8111-111111111111';
  const SESSION_B = '22222222-2222-4222-8222-222222222222';

  let current: 'a' | 'b' | null = 'a';
  let sessionGets = 0;
  let modelConfigGets = 0;
  let releaseBData: (() => void) | undefined;
  const bDataGate = new Promise<void>((resolve) => {
    releaseBData = resolve;
  });

  const sessionsByUser = {
    a: [
      {
        id: SESSION_A,
        title: 'A 的私有会话',
        activeLabId: null,
        modelProvider: 'openai',
        modelName: 'gpt-4.1',
        createdAt: '2026-12-31T08:00:00.000Z',
        updatedAt: '2026-12-31T08:30:00.000Z',
      },
    ],
    b: [
      {
        id: SESSION_B,
        title: 'B 的私有会话',
        activeLabId: null,
        modelProvider: 'openai',
        modelName: 'gpt-4.1-mini',
        createdAt: '2026-12-31T09:00:00.000Z',
        updatedAt: '2026-12-31T09:30:00.000Z',
      },
    ],
  };
  const configByUser = {
    a: {
      provider: 'openai',
      model: 'gpt-4.1',
      hasApiKey: true,
      apiKeyLast4: '1111',
      updatedAt: '2026-12-31T08:00:00.000Z',
    },
    b: {
      provider: 'openai',
      model: 'gpt-4.1-mini',
      hasApiKey: true,
      apiKeyLast4: '2222',
      updatedAt: '2026-12-31T09:00:00.000Z',
    },
  };

  await page.route('**/api/auth/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'GET' && url.pathname === '/api/auth/me') {
      if (!current) {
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
        body: JSON.stringify({ user: current === 'a' ? USER_A : USER_B }),
      });
      return;
    }
    if (req.method() === 'POST' && url.pathname === '/api/auth/logout') {
      current = null;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    if (req.method() === 'POST' && url.pathname === '/api/auth/login') {
      const body = JSON.parse(req.postData() ?? '{}') as { email?: string };
      if (body.email !== USER_B.email) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INVALID_CREDENTIALS', message: '邮箱或密码错误' }),
        });
        return;
      }
      current = 'b';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: USER_B }),
      });
      return;
    }
    await route.continue();
  });

  await page.route('**/api/model-config', async (route) => {
    modelConfigGets += 1;
    const owner = current;
    if (!owner) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      return;
    }
    if (owner === 'b') await bDataGate;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ configured: true, config: configByUser[owner] }),
    });
  });

  await page.route('**/api/sessions**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const owner = current;

    if (req.method() === 'GET' && url.pathname === '/api/sessions') {
      sessionGets += 1;
      if (!owner) {
        await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
        return;
      }
      if (owner === 'b') await bDataGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ sessions: sessionsByUser[owner] }),
      });
      return;
    }

    const idMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (idMatch && req.method() === 'GET') {
      if (!owner) {
        await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
        return;
      }
      const found = sessionsByUser[owner].find((s) => s.id === idMatch[1]);
      if (!found) {
        await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ session: found, turns: [], labs: [], lesson: null }),
      });
      return;
    }

    await route.continue();
  });

  await page.goto('/app?demo=dijkstra');
  await expect(page.getByTestId(`session-item-${SESSION_A}`)).toContainText('A 的私有会话');
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');
  await expect(page.getByTestId('sidebar-user-email')).toHaveText(USER_A.email);

  // 退出后上一账号的数据立即消失
  const sessionGetsBeforeLogout = sessionGets;
  const modelConfigGetsBeforeLogout = modelConfigGets;
  await page.getByTestId('sidebar-logout-btn').click();
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
  await expect(page.getByText('A 的私有会话')).toHaveCount(0);
  await page.waitForTimeout(500);
  // 清空缓存不得触发已经失效的私有查询重新请求
  expect(sessionGets).toBe(sessionGetsBeforeLogout);
  expect(modelConfigGets).toBe(modelConfigGetsBeforeLogout);

  // 以账号 B 登录；B 的会话与配置响应被延迟，期间不得出现 A 的数据
  await page.getByTestId('sidebar-login-btn').click();
  await page.getByTestId('auth-modal-email-input').fill(USER_B.email);
  await page.getByTestId('auth-modal-password-input').fill('password123');
  await page.getByTestId('auth-modal-submit-btn').click();
  await expect(page.getByTestId('sidebar-user-email')).toHaveText(USER_B.email);
  await expect(page.getByText('A 的私有会话')).toHaveCount(0);
  await expect(page.getByTestId('sidebar-model-summary')).not.toContainText('openai/gpt-4.1');
  await expect(page.getByTestId(`session-item-${SESSION_B}`)).toHaveCount(0);

  releaseBData?.();

  await expect(page.getByTestId(`session-item-${SESSION_B}`)).toContainText('B 的私有会话');
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1-mini');
  expect(sessionGets).toBeGreaterThanOrEqual(1);
  expect(modelConfigGets).toBeGreaterThanOrEqual(1);

  // 退出后刷新页面，不再请求任何私有资源
  await page.getByTestId('sidebar-logout-btn').click();
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
  const sessionGetsAfterLogout = sessionGets;
  const modelConfigGetsAfterLogout = modelConfigGets;

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
  expect(sessionGets).toBe(sessionGetsAfterLogout);
  expect(modelConfigGets).toBe(modelConfigGetsAfterLogout);
});

test('健康检查 503 且响应体有效时展示降级，手动刷新会重新检测', async ({ page }) => {
  let healthGets = 0;
  let healthMode: 'degraded' | 'ok' | 'invalid' = 'degraded';

  await page.route('**/api/health', async (route) => {
    healthGets += 1;
    if (healthMode === 'degraded') {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'degraded',
          timestamp: '2026-12-31T08:00:00.000Z',
          services: {
            postgres: { ok: false, latencyMs: 0, error: 'PG 暂不可用' },
            redis: { ok: true, latencyMs: 1 },
          },
        }),
      });
      return;
    }
    if (healthMode === 'invalid') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        timestamp: '2026-12-31T08:05:00.000Z',
        services: {
          postgres: { ok: true, latencyMs: 3 },
          redis: { ok: true, latencyMs: 2 },
        },
      }),
    });
  });

  await page.goto('/app');
  await expect(page.getByTestId('settings-health-dot')).toBeVisible();
  await page.getByTestId('open-settings-btn').click();

  await expect(page.getByTestId('settings-panel-status')).toBeVisible();
  await expect(page.getByTestId('health-status-summary')).toContainText('后端核心存储处于降级状态');

  healthMode = 'ok';
  await page.getByTestId('refresh-health-btn').click();
  await expect(page.getByTestId('health-status-summary')).toContainText('PG + Redis 就绪');

  healthMode = 'invalid';
  await page.getByTestId('refresh-health-btn').click();
  await expect(page.getByTestId('health-status-summary')).toContainText('健康检查响应格式异常');
  expect(healthGets).toBe(3);
});

test('列表失效重取不会再次启动断线续传', async ({ page }) => {
  const SESSION_ID = '11111111-1111-4111-8111-111111111111';
  const TURN_ID = '22222222-2222-4222-8222-222222222222';

  const state = await installSessionApi(page, [
    {
      id: SESSION_ID,
      title: '恢复中的会话',
      activeLabId: null,
      modelProvider: 'openai',
      modelName: 'gpt-4.1',
      createdAt: '2026-12-31T08:00:00.000Z',
      updatedAt: '2026-12-31T08:30:00.000Z',
    },
  ]);

  let releaseStream: (() => void) | undefined;
  const streamGate = new Promise<void>((resolve) => {
    releaseStream = resolve;
  });
  let streamRequests = 0;
  await page.route(`**/api/turns/${TURN_ID}/stream`, async (route) => {
    streamRequests += 1;
    await streamGate;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      body: '',
    });
  });

  await page.addInitScript(
    (resume) => {
      window.sessionStorage.setItem('warm-tutor.activeTurnResume', JSON.stringify(resume));
    },
    { turnId: TURN_ID, sessionId: SESSION_ID, lastEventId: null },
  );

  await page.goto('/app');
  await expect(page).toHaveURL(new RegExp(`/sessions/${SESSION_ID}$`));
  await expect.poll(() => streamRequests).toBe(1);

  // 续传流仍挂起时，通过重命名触发会话列表失效重取
  const listRequestsBeforeRename = state.listRequests;
  await page.getByTestId(`rename-session-btn-${SESSION_ID}`).click();
  await page.getByTestId('rename-session-input').fill('恢复中的会话（已改名）');
  await page.getByTestId('rename-session-input').press('Enter');
  await expect.poll(() => state.listRequests).toBe(listRequestsBeforeRename + 1);
  await page.waitForTimeout(300);
  expect(streamRequests).toBe(1);

  releaseStream?.();
  await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toContainText(
    '恢复中的会话（已改名）',
  );
  await expect
    .poll(() => page.evaluate(() => window.sessionStorage.getItem('warm-tutor.activeTurnResume')))
    .toBeNull();
  expect(streamRequests).toBe(1);
});

test('会话重命名与删除失败时不修改缓存且不自动重试', async ({ page }) => {
  const SESSION_ID = '11111111-1111-4111-8111-111111111111';
  const state = await installSessionApi(page, [
    {
      id: SESSION_ID,
      title: '失败的会话',
      activeLabId: null,
      modelProvider: 'openai',
      modelName: 'gpt-4.1',
      createdAt: '2026-12-31T08:00:00.000Z',
      updatedAt: '2026-12-31T08:30:00.000Z',
    },
  ]);

  let renameAttempts = 0;
  let deleteAttempts = 0;
  await page.route(`**/api/sessions/${SESSION_ID}`, async (route) => {
    const method = route.request().method();
    if (method === 'PATCH') {
      renameAttempts += 1;
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'CONFLICT', message: '重命名冲突，请稍后重试' }),
      });
      return;
    }
    if (method === 'DELETE') {
      deleteAttempts += 1;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: '删除被拒绝，请稍后重试' }),
      });
      return;
    }
    await route.fallback();
  });

  await page.goto('/app?demo=dijkstra');
  await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toContainText('失败的会话');
  const listGetsBeforeFailures = state.listRequests;

  // 重命名失败：原标题保留，列表不失效重取
  await page.getByTestId(`rename-session-btn-${SESSION_ID}`).click();
  await page.getByTestId('rename-session-input').fill('不应出现的标题');
  await page.getByTestId('rename-session-input').press('Enter');
  await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toContainText('失败的会话');
  await expect(page.getByTestId(`session-item-${SESSION_ID}`)).not.toContainText('不应出现的标题');

  // 删除失败：弹窗展示服务端消息，会话仍在
  await page.getByTestId(`delete-session-btn-${SESSION_ID}`).click();
  await page.getByTestId('confirm-delete-session-btn').click();
  await expect(page.getByTestId('delete-session-error')).toContainText('删除被拒绝，请稍后重试');
  await expect(page.getByTestId(`session-item-${SESSION_ID}`)).toContainText('失败的会话');

  await page.waitForTimeout(1500);
  expect(renameAttempts).toBe(1);
  expect(deleteAttempts).toBe(1);
  expect(state.listRequests).toBe(listGetsBeforeFailures);
  await page.getByTestId('cancel-delete-session-btn').click();
});

test('保存模型配置失败时显示服务端错误、不回写缓存且不自动重试', async ({ page }) => {
  await installSessionApi(page, []);
  let putAttempts = 0;
  let clearAttempts = 0;
  await page.route('**/api/model-config', async (route) => {
    const method = route.request().method();
    if (method === 'PUT') {
      putAttempts += 1;
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'INVALID_CONFIG', message: '模型配置校验失败，请检查参数' }),
      });
      return;
    }
    if (method === 'DELETE') {
      clearAttempts += 1;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: '清除模型配置失败' }),
      });
      return;
    }
    await route.fallback();
  });

  await page.goto('/app?demo=dijkstra');
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');

  await page.getByTestId('open-settings-btn').click();
  await page.getByTestId('model-name-input').fill('gpt-4.1-mini');
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('settings-error-notice')).toContainText(
    '模型配置校验失败，请检查参数',
  );
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');

  await page.waitForTimeout(1500);
  expect(putAttempts).toBe(1);

  await page.getByTestId('close-settings-btn').click();
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');

  // 清除配置失败时同样不得把「未配置」写进缓存
  await page.getByTestId('open-settings-btn').click();
  await page.getByTestId('switch-to-demo-btn').click();
  await expect(page.getByTestId('settings-modal')).toBeHidden();
  await page.waitForTimeout(1200);
  expect(clearAttempts).toBe(1);
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');
});

test('未登录的只读示例不请求会话与模型配置', async ({ page }) => {
  let sessionRequests = 0;
  let modelConfigRequests = 0;
  await page.route('**/api/sessions**', async (route) => {
    sessionRequests += 1;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ sessions: [] }),
    });
  });
  await page.route('**/api/model-config', async (route) => {
    modelConfigRequests += 1;
    await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
  });

  await page.goto('/app');
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
  await expectMermaidRendered(page);
  await page.waitForTimeout(500);
  expect(sessionRequests).toBe(0);
  expect(modelConfigRequests).toBe(0);
});

test('保存模型配置后列表读取失败仍会尝试新建会话', async ({ page }) => {
  const CREATED_ID = '55555555-5555-4555-8555-555555555555';
  await installSessionApi(page, []);
  let createAttempts = 0;
  await page.route('**/api/sessions', async (route) => {
    const method = route.request().method();
    if (method === 'GET') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: '会话列表暂不可用' }),
      });
      return;
    }
    if (method === 'POST') {
      createAttempts += 1;
      const now = new Date().toISOString();
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: CREATED_ID,
          title: '新学习会话',
          activeLabId: null,
          modelProvider: 'openai',
          modelName: 'gpt-4.1',
          createdAt: now,
          updatedAt: now,
        }),
      });
      return;
    }
    await route.fallback();
  });

  await page.goto('/app?demo=dijkstra');
  await expect(page.getByTestId('sessions-empty-hint')).toBeVisible();
  await expect(page.getByTestId('sidebar-user-email')).toHaveText(USER.email);
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');

  await page.getByTestId('open-settings-btn').click();
  await page.getByTestId('model-name-input').fill('gpt-4.1-mini');
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('settings-modal')).toBeHidden();
  await expect.poll(() => createAttempts).toBe(1);
});
