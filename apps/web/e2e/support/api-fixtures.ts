import type { Page } from '@playwright/test';

/** E2E 登录用户（与后端认证响应保持同形） */
export interface E2eUser {
  /** 用户主键（UUID） */
  id: string;
  /** 登录邮箱（小写） */
  email: string;
  /** 注册时间（ISO 8601） */
  createdAt: string;
}

/** E2E 模型配置种子：只需声明提供商与模型，脱敏字段由 fixture 补齐 */
export interface E2eModelConfigSeed {
  /** 模型提供商 */
  provider: string;
  /** 模型名称 */
  model: string;
  /** 可选自定义网关地址 */
  baseUrl?: string;
}

/** E2E 统一 API fixture 选项 */
export interface E2eApiFixtureOptions {
  /** 当前登录用户；省略时使用默认用户，传 `null` 表示访客 */
  user?: E2eUser | null;
  /** 初始已配置模型；省略表示未配置 */
  modelConfig?: E2eModelConfigSeed;
  /** 配置更新时间基准（ISO 8601），默认固定值以保证断言稳定 */
  now?: string;
}

/** 脱敏模型配置（与 GET /api/model-config 的 config 字段同形） */
interface E2ePublicModelConfig {
  /** 模型提供商 */
  provider: string;
  /** 模型名称 */
  model: string;
  /** 自定义网关地址（仅显式配置时返回） */
  baseUrl?: string;
  /** 是否已保存 API Key */
  hasApiKey: boolean;
  /** API Key 末四位（未保存时为 null） */
  apiKeyLast4: string | null;
  /** 最近更新时间（ISO 8601） */
  updatedAt: string;
}

/** 默认 E2E 登录用户 */
export const DEFAULT_E2E_USER: E2eUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'learner@example.com',
  createdAt: '2026-12-31T08:00:00.000Z',
};

const DEFAULT_NOW = '2026-12-31T08:00:00.000Z';

function toPublicConfig(
  seed: E2eModelConfigSeed,
  previous: E2ePublicModelConfig | null,
  now: string,
  apiKeyLast4: string | null,
): E2ePublicModelConfig {
  const keepExistingKey = previous?.provider === seed.provider && previous.hasApiKey;
  const last4 = apiKeyLast4 ?? (keepExistingKey ? (previous?.apiKeyLast4 ?? null) : null);
  return {
    provider: seed.provider,
    model: seed.model,
    ...(seed.baseUrl ? { baseUrl: seed.baseUrl } : {}),
    hasApiKey: Boolean(last4),
    apiKeyLast4: last4,
    updatedAt: now,
  };
}

/**
 * 统一安装登录态与模型配置 stub，供需要真实登录态的业务用例复用。
 * 用例后续自行注册的业务接口 route 会覆盖此处的默认实现。
 * @param page Playwright 页面
 * @param options
 * @returns
 */
export async function installE2eApiFixture(
  page: Page,
  options: E2eApiFixtureOptions = {},
): Promise<void> {
  const now = options.now ?? DEFAULT_NOW;
  const user = options.user === undefined ? DEFAULT_E2E_USER : options.user;
  let apiKeyLast4: string | null = options.modelConfig ? '1234' : null;
  let modelConfig: E2ePublicModelConfig | null = options.modelConfig
    ? toPublicConfig(options.modelConfig, null, now, apiKeyLast4)
    : null;

  await page.route('**/api/auth/me', async (route) => {
    if (!user) {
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
      body: JSON.stringify({ user }),
    });
  });

  await page.route('**/api/model-config', async (route) => {
    const request = route.request();
    const method = request.method();

    if (method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          modelConfig ? { configured: true, config: modelConfig } : { configured: false },
        ),
      });
      return;
    }

    if (method === 'PUT') {
      const body = request.postDataJSON() as {
        provider?: string;
        model?: string;
        baseUrl?: string;
        apiKey?: string;
      };
      const provider = body.provider ?? 'openai';
      const model = body.model ?? 'gpt-4.1';
      const apiKey = body.apiKey?.trim() ?? '';
      const isProviderSwitch = !modelConfig || modelConfig.provider !== provider;
      if (!apiKey && isProviderSwitch && provider !== 'ollama') {
        await route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'API_KEY_REQUIRED',
            message: `请填写 ${provider} 的 API Key`,
          }),
        });
        return;
      }
      if (apiKey) apiKeyLast4 = apiKey.slice(-4);
      modelConfig = toPublicConfig(
        { provider, model, ...(body.baseUrl ? { baseUrl: body.baseUrl } : {}) },
        modelConfig,
        now,
        apiKeyLast4,
      );
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ configured: true, config: modelConfig }),
      });
      return;
    }

    if (method === 'DELETE') {
      modelConfig = null;
      apiKeyLast4 = null;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ deleted: true }),
      });
      return;
    }

    await route.fallback();
  });
}
