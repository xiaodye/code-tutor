import { expect, test } from '@playwright/test';

test('model config saves encrypted via API, shows masked last4, preserves key on edit, never writes localStorage, and clears', async ({
  page,
}) => {
  let savedConfig: {
    provider: string;
    model: string;
    baseUrl?: string;
    hasApiKey: boolean;
    apiKeyLast4: string | null;
    updatedAt: string;
  } | null = null;
  let storedPlainKey: string | null = null;
  let isAuthed = true;

  await page.route('**/api/auth/me', async (route) => {
    if (!isAuthed) {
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
          id: '11111111-1111-4111-8111-111111111111',
          email: 'alice@example.com',
          createdAt: new Date().toISOString(),
        },
      }),
    });
  });

  await page.route('**/api/auth/logout', async (route) => {
    isAuthed = false;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true }),
    });
  });

  await page.route('**/api/model-config', async (route) => {
    const req = route.request();
    const method = req.method();
    if (!isAuthed) {
      await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      return;
    }

    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          savedConfig ? { configured: true, config: savedConfig } : { configured: false },
        ),
      });
      return;
    }

    if (method === 'PUT') {
      const body = JSON.parse(req.postData() ?? '{}') as {
        provider: string;
        model: string;
        baseUrl?: string;
        apiKey?: string;
      };
      const sameProvider = savedConfig?.provider === body.provider;
      if (body.apiKey && body.apiKey.trim()) {
        storedPlainKey = body.apiKey.trim();
      } else if (!sameProvider && body.provider !== 'ollama') {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'API_KEY_REQUIRED',
            message: `请填写 ${body.provider} 的 API Key`,
          }),
        });
        return;
      }
      savedConfig = {
        provider: body.provider,
        model: body.model,
        ...(body.baseUrl ? { baseUrl: body.baseUrl } : {}),
        hasApiKey: Boolean(storedPlainKey && (body.apiKey?.trim() || sameProvider)),
        apiKeyLast4:
          storedPlainKey && (body.apiKey?.trim() || sameProvider) ? storedPlainKey.slice(-4) : null,
        updatedAt: new Date().toISOString(),
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ configured: true, config: savedConfig }),
      });
      return;
    }

    if (method === 'DELETE') {
      savedConfig = null;
      storedPlainKey = null;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ deleted: true }),
      });
      return;
    }

    await route.continue();
  });

  await page.goto('/app');
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('alice@example.com');

  // 保存模型配置与 API Key
  await page.getByTestId('open-settings-btn').click();
  await page.getByTestId('api-key-input').fill('sk-secret-key-4321');
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('settings-modal')).toBeHidden();
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1');

  // localStorage 中绝不写入明文 API Key
  const localStorageDump = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(localStorageDump).not.toContain('sk-secret-key-4321');
  expect(localStorageDump).not.toContain('codetutor.modelConfig');

  // 重新打开设置：回显脱敏掩码 ••••4321，且留空 Key 修改模型名可保留原 Key
  await page.getByTestId('open-settings-btn').click();
  await expect(page.getByTestId('api-key-mask-badge')).toContainText('••••4321');
  await expect(page.getByTestId('api-key-input')).toHaveValue('');
  await page.getByTestId('model-name-input').fill('gpt-4.1-mini');
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('sidebar-model-summary')).toContainText('openai/gpt-4.1-mini');
  expect(storedPlainKey).toBe('sk-secret-key-4321');

  // 清除模型配置后回到未配置态
  await page.getByTestId('open-settings-btn').click();
  await page.getByTestId('switch-to-demo-btn').click();
  await expect(page.getByTestId('sidebar-model-summary')).toHaveText('未配置模型');
});
