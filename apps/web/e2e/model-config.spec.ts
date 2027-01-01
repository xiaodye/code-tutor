import { expect, test } from '@playwright/test';
import { expectSavedModel, openSettingsTab } from './support/settings';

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
      } else if (!sameProvider) {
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
  await expect(page.getByTestId('sidebar-user-email')).toHaveText('alice');

  // 保存模型配置与 API Key
  await openSettingsTab(page, 'model');
  await page.getByTestId('api-key-input').fill('sk-secret-key-4321');
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('settings-modal')).toBeHidden();
  await expectSavedModel(page, 'openai/gpt-4.1');

  // localStorage 中绝不写入明文 API Key
  const localStorageDump = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(localStorageDump).not.toContain('sk-secret-key-4321');
  expect(localStorageDump).not.toContain('modelConfig');

  // 重新打开设置：回显脱敏掩码 ••••4321，且留空 Key 修改模型名可保留原 Key
  await openSettingsTab(page, 'model');
  await expect(page.getByTestId('api-key-mask-badge')).toContainText('••••4321');
  await expect(page.getByTestId('api-key-input')).toHaveValue('');
  await page.getByTestId('model-name-input').fill('gpt-4.1-mini');
  await page.getByTestId('save-model-settings-btn').click();
  await expectSavedModel(page, 'openai/gpt-4.1-mini');
  expect(storedPlainKey).toBe('sk-secret-key-4321');

  // 清除模型配置后回到未配置态
  await openSettingsTab(page, 'model');
  await page.getByTestId('switch-to-demo-btn').click();
  await expect(page.getByTestId('settings-modal')).toBeHidden();
  await expectSavedModel(page, '未配置模型');

  // 设置界面只展示四种受支持 Provider，不再出现 Ollama 或旧 gemini 标识
  await openSettingsTab(page, 'model');
  for (const provider of ['openai', 'anthropic', 'google', 'deepseek']) {
    await expect(page.getByTestId(`provider-btn-${provider}`)).toBeVisible();
  }
  await expect(page.getByTestId('provider-btn-ollama')).toHaveCount(0);
  await expect(page.getByTestId('provider-btn-gemini')).toHaveCount(0);
  const visibleModal = page.getByTestId('settings-modal').filter({ visible: true });
  await expect(visibleModal).not.toContainText('Ollama');
  await expect(visibleModal).not.toContainText('本地模型');
  await page.getByTestId('provider-btn-google').click();
  await expect(page.getByTestId('model-name-input')).toHaveValue('gemini-2.5-pro');
  await expect(page.getByTestId('base-url-input')).not.toHaveAttribute('placeholder', /11434/);

  // Google（Gemini）无 Key 保存被拒绝，填写 Key 与自定义 Base URL 后可保存
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('settings-error-notice')).toContainText(
    '请填写 Google Gemini API Key',
  );
  await expect(page.getByTestId('settings-modal')).toBeVisible();
  await page.getByTestId('api-key-input').fill('sk-google-key-2468');
  await page.getByTestId('base-url-input').fill('https://gateway.example.com/v1');
  await page.getByTestId('save-model-settings-btn').click();
  await expect(page.getByTestId('settings-modal')).toBeHidden();
  await expectSavedModel(page, 'google/gemini-2.5-pro');
  expect(savedConfig).toMatchObject({
    provider: 'google',
    baseUrl: 'https://gateway.example.com/v1',
  });
});
