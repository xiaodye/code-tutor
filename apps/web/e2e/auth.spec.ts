import { expect, test, type Page } from '@playwright/test';

interface MockUser {
  id: string;
  email: string;
  createdAt: string;
}

async function installAuthApiStub(page: Page) {
  let currentUser: MockUser | null = null;
  const usersByEmail = new Map<string, { user: MockUser; password: string }>();

  await page.route('**/api/auth/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();

    if (method === 'GET' && url.pathname === '/api/auth/me') {
      if (!currentUser) {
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
        body: JSON.stringify({ user: currentUser }),
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/register') {
      const body = JSON.parse(req.postData() ?? '{}') as { email?: string; password?: string };
      const email = (body.email ?? '').trim().toLowerCase();
      const password = body.password ?? '';
      if (!email || password.length < 8) {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'VALIDATION_ERROR', message: '密码长度至少为 8 位' }),
        });
        return;
      }
      if (usersByEmail.has(email)) {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'EMAIL_ALREADY_EXISTS',
            message: '该邮箱已注册，请直接登录',
          }),
        });
        return;
      }
      const user: MockUser = {
        id: '11111111-1111-4111-8111-111111111111',
        email,
        createdAt: new Date().toISOString(),
      };
      usersByEmail.set(email, { user, password });
      currentUser = user;
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ user }),
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/login') {
      const body = JSON.parse(req.postData() ?? '{}') as { email?: string; password?: string };
      const email = (body.email ?? '').trim().toLowerCase();
      const record = usersByEmail.get(email);
      if (!record || record.password !== body.password) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'INVALID_CREDENTIALS', message: '邮箱或密码错误' }),
        });
        return;
      }
      currentUser = record.user;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: currentUser }),
      });
      return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/logout') {
      currentUser = null;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true }),
      });
      return;
    }

    await route.continue();
  });
}

test('guest can browse built-in demos and register/refresh/logout via sidebar modal', async ({
  page,
}) => {
  await installAuthApiStub(page);
  await page.goto('/');
  await page.waitForLoadState('networkidle');

  // 未登录访客可正常浏览内置只读示例
  await expect(page.getByTestId('session-demo-dijkstra')).toBeVisible();
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();

  // 打开侧边栏认证弹窗并注册
  await page.getByTestId('sidebar-login-btn').click();
  await expect(page.getByTestId('auth-modal')).toBeVisible();
  await page.getByTestId('auth-modal-tab-register').click();
  await page.getByTestId('auth-modal-email-input').fill('Learner@Example.com');
  await page.getByTestId('auth-modal-password-input').fill('password123');
  await page.getByTestId('auth-modal-submit-btn').click();

  await expect(page.getByTestId('auth-modal')).toBeHidden();
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('learner@example.com');

  // 刷新页面后仍保持登录态
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('learner@example.com');

  // 退出登录恢复访客态
  await page.getByTestId('sidebar-logout-btn').click();
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
});

test('standalone /login route supports safe redirect and blocks open redirects', async ({
  page,
}) => {
  await installAuthApiStub(page);

  // 先通过注册建立测试账号，再退出回到 /login
  await page.goto('/login?redirect=https://evil.example.com');
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('login-page')).toBeVisible();
  await page.getByTestId('login-page-tab-register').click();
  await page.getByTestId('login-page-email-input').fill('safe@example.com');
  await page.getByTestId('login-page-password-input').fill('password123');
  await page.getByTestId('login-page-submit-btn').click();

  // 外部 redirect 被拒绝并安全落回 /
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('safe@example.com');

  await page.getByTestId('sidebar-logout-btn').click();
  await page.goto('/login?redirect=/memory');
  await page.waitForLoadState('networkidle');
  await page.getByTestId('login-page-email-input').fill('safe@example.com');
  await page.getByTestId('login-page-password-input').fill('password123');
  await page.getByTestId('login-page-submit-btn').click();

  await expect(page).toHaveURL(/\/memory$/);
});
