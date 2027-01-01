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

test('guest can browse built-in demos and register/refresh/logout via sidebar auth modal and account menu', async ({
  page,
}) => {
  await installAuthApiStub(page);
  await page.goto('/app');
  // 课件 iframe 仅客户端挂载；它出现代表水合完成，点击认证按钮才不会落在未绑定事件的 DOM 上
  await expect(page.getByTestId('sandbox-iframe')).toHaveCount(1);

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
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('learner');

  // 刷新页面后仍保持登录态
  await page.reload();
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('learner');

  // 点击用户名展开账号菜单并退出登录
  await expect(page.getByTestId('sidebar-account-menu-btn')).toHaveAttribute(
    'title',
    'learner@example.com',
  );
  await page.getByTestId('sidebar-account-menu-btn').click();
  await expect(page.getByTestId('sidebar-account-menu')).toBeVisible();
  await page.getByTestId('sidebar-logout-btn').click();
  await expect(page.getByTestId('sidebar-account-menu')).toHaveCount(0);
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
});

test('/login route is removed; the workspace auth modal is the only login surface', async ({
  page,
}) => {
  await installAuthApiStub(page);

  await page.goto('/login');
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('route-not-found')).toBeVisible();

  await page.getByRole('link', { name: '返回学习工作台' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByTestId('workbench-root')).toBeVisible();
  await expect(page.getByTestId('sidebar-login-btn')).toBeVisible();
});
