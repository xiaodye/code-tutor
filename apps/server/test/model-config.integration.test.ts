import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { userModelConfigs, users } from '../src/db/schema.js';
import { SESSION_COOKIE_NAME } from '../src/services/auth.service.js';
import { createIntegrationTestContext } from './harness.js';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return match?.[1] ?? '';
}

async function registerUser(
  ctx: ReturnType<typeof createIntegrationTestContext>,
  email: string,
  password = 'password123',
): Promise<{ userId: string; cookie: string }> {
  const res = await ctx.app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { user: { id: string } };
  return {
    userId: body.user.id,
    cookie: `${SESSION_COOKIE_NAME}=${extractSessionCookie(res)}`,
  };
}

describe('Slice 02: Encrypted User Model Config', () => {
  const ctx = createIntegrationTestContext();
  const createdUserIds: string[] = [];

  async function cleanupCreatedUsers(): Promise<void> {
    if (createdUserIds.length === 0) return;
    await ctx.database.db.delete(users).where(inArray(users.id, createdUserIds));
    createdUserIds.length = 0;
  }

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
  });

  afterEach(async () => {
    await cleanupCreatedUsers();
  });

  afterAll(async () => {
    await cleanupCreatedUsers();
    await ctx.cleanup();
  });

  it('rejects unauthenticated access to /api/model-config with 401', async () => {
    expect((await ctx.app.request('/api/model-config')).status).toBe(401);
    expect(
      (
        await ctx.app.request('/api/model-config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'openai', model: 'gpt-4.1', apiKey: 'sk-test-1234' }),
        })
      ).status,
    ).toBe(401);
    expect((await ctx.app.request('/api/model-config', { method: 'DELETE' })).status).toBe(401);
  });

  it('encrypts apiKey at rest, returns only masked fields, preserves key on same-provider edit, and isolates users', async () => {
    const suffix = randomUUID();
    const alice = await registerUser(ctx, `alice-${suffix}@example.com`);
    createdUserIds.push(alice.userId);
    const bob = await registerUser(ctx, `bob-${suffix}@example.com`);
    createdUserIds.push(bob.userId);

    // 初始未配置
    const emptyRes = await ctx.app.request('/api/model-config', {
      headers: { Cookie: alice.cookie },
    });
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({ configured: false });

    // 首次配置需要 Key 的提供商且缺少 Key -> 400 API_KEY_REQUIRED
    const missingKeyRes = await ctx.app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ provider: 'openai', model: 'gpt-4.1' }),
    });
    expect(missingKeyRes.status).toBe(400);
    const missingKeyBody = (await missingKeyRes.json()) as { code: string };
    expect(missingKeyBody.code).toBe('API_KEY_REQUIRED');

    // 保存 OpenAI 配置与 API Key
    const plainKey = 'sk-proj-super-secret-value-9876';
    const saveRes = await ctx.app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({
        provider: 'openai',
        model: 'gpt-4.1',
        apiKey: plainKey,
      }),
    });
    expect(saveRes.status).toBe(200);
    const saveText = await saveRes.text();
    expect(saveText).not.toContain(plainKey);
    expect(saveText).not.toContain('v1:');
    const saveBody = JSON.parse(saveText) as {
      configured: boolean;
      config: {
        provider: string;
        model: string;
        hasApiKey: boolean;
        apiKeyLast4: string | null;
      };
    };
    expect(saveBody.configured).toBe(true);
    expect(saveBody.config.hasApiKey).toBe(true);
    expect(saveBody.config.apiKeyLast4).toBe('9876');

    // 数据库中只保存密文，不包含明文 Key
    const [dbRow] = await ctx.database.db
      .select()
      .from(userModelConfigs)
      .where(eq(userModelConfigs.userId, alice.userId));
    expect(dbRow).toBeDefined();
    expect(dbRow!.apiKeyCiphertext).toBeTruthy();
    expect(dbRow!.apiKeyCiphertext).not.toContain(plainKey);
    expect(dbRow!.apiKeyCiphertext!.startsWith('v1:')).toBe(true);
    expect(dbRow!.apiKeyLast4).toBe('9876');
    const originalCiphertext = dbRow!.apiKeyCiphertext;

    // 同提供商仅修改模型名并留空 apiKey -> 保留原加密 Key
    const updateRes = await ctx.app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({
        provider: 'openai',
        model: 'gpt-4.1-mini',
        apiKey: '',
      }),
    });
    expect(updateRes.status).toBe(200);
    const [updatedRow] = await ctx.database.db
      .select()
      .from(userModelConfigs)
      .where(eq(userModelConfigs.userId, alice.userId));
    expect(updatedRow!.model).toBe('gpt-4.1-mini');
    expect(updatedRow!.apiKeyCiphertext).toBe(originalCiphertext);
    expect(updatedRow!.apiKeyLast4).toBe('9876');

    // 切换至另一个需要 Key 的提供商但留空 -> 400 API_KEY_REQUIRED
    const switchRes = await ctx.app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({
        provider: 'anthropic',
        model: 'claude-sonnet-4-5',
      }),
    });
    expect(switchRes.status).toBe(400);
    expect(((await switchRes.json()) as { code: string }).code).toBe('API_KEY_REQUIRED');

    // 多用户隔离：Bob 看不到 Alice 的配置
    const bobRes = await ctx.app.request('/api/model-config', {
      headers: { Cookie: bob.cookie },
    });
    expect(bobRes.status).toBe(200);
    expect(await bobRes.json()).toEqual({ configured: false });

    // 本地 Ollama 允许无 Key 保存
    const ollamaRes = await ctx.app.request('/api/model-config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
      body: JSON.stringify({
        provider: 'ollama',
        model: 'qwen2.5-coder:14b',
        baseUrl: 'http://127.0.0.1:11434/v1',
      }),
    });
    expect(ollamaRes.status).toBe(200);
    const ollamaBody = (await ollamaRes.json()) as {
      configured: boolean;
      config: { hasApiKey: boolean; apiKeyLast4: string | null };
    };
    expect(ollamaBody.config.hasApiKey).toBe(false);
    expect(ollamaBody.config.apiKeyLast4).toBeNull();

    // 删除配置后恢复未配置状态
    const delRes = await ctx.app.request('/api/model-config', {
      method: 'DELETE',
      headers: { Cookie: alice.cookie },
    });
    expect(delRes.status).toBe(200);
    const afterDelRes = await ctx.app.request('/api/model-config', {
      headers: { Cookie: alice.cookie },
    });
    expect(await afterDelRes.json()).toEqual({ configured: false });
  });
});
