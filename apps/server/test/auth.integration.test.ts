import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { runMigrations } from '../src/db/migrate.js';
import { userSessions, users } from '../src/db/schema.js';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hashSessionToken,
  parseEncryptionKey,
  verifyPassword,
} from '../src/security/crypto.js';
import { SESSION_COOKIE_NAME } from '../src/services/auth.service.js';
import { createIntegrationTestContext, TEST_ENCRYPTION_KEY } from './harness.js';

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? '';
  const match = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return match?.[1] ?? '';
}

describe('Slice 01: Auth & Crypto Foundation', () => {
  const ctx = createIntegrationTestContext([], {
    corsOrigins: ['https://tutor.example.com'],
  });
  const createdUserIds: string[] = [];

  async function cleanupCreatedUsers(): Promise<void> {
    if (createdUserIds.length === 0) return;
    await ctx.database.db.delete(users).where(inArray(users.id, createdUserIds));
    createdUserIds.length = 0;
  }

  beforeAll(async () => {
    await runMigrations(ctx.database);
  });

  afterEach(async () => {
    await cleanupCreatedUsers();
  });

  afterAll(async () => {
    await cleanupCreatedUsers();
    await ctx.cleanup();
  });

  it('enforces APP_ENCRYPTION_KEY in all environments and rejects missing or invalid keys', () => {
    expect(() => loadEnv({ APP_ENCRYPTION_KEY: '' })).toThrow(/APP_ENCRYPTION_KEY/i);
    expect(() => loadEnv({})).toThrow(/APP_ENCRYPTION_KEY/i);
    expect(() => loadEnv({ APP_ENCRYPTION_KEY: 'too-short' })).toThrow(/32 bytes/i);

    const parsedHex = parseEncryptionKey(TEST_ENCRYPTION_KEY);
    expect(parsedHex.length).toBe(32);

    const base64Key = parsedHex.toString('base64');
    const parsedBase64 = parseEncryptionKey(base64Key);
    expect(parsedBase64.equals(parsedHex)).toBe(true);
    expect(() => loadEnv({ APP_ENCRYPTION_KEY: base64Key })).not.toThrow();
  });

  it('encrypts/decrypts secrets with AES-256-GCM random IV and hashes passwords with scrypt', async () => {
    const key = parseEncryptionKey(TEST_ENCRYPTION_KEY);
    const plaintext = 'sk-test-secret-value-1234';
    const ct1 = encryptSecret(plaintext, key);
    const ct2 = encryptSecret(plaintext, key);

    expect(ct1).not.toBe(ct2);
    expect(ct1).not.toContain(plaintext);
    expect(ct1.startsWith('v1:')).toBe(true);
    expect(decryptSecret(ct1, key)).toBe(plaintext);
    expect(decryptSecret(ct2, key)).toBe(plaintext);

    const hash = await hashPassword('StrongPass!123');
    expect(hash).not.toContain('StrongPass!123');
    expect(await verifyPassword('StrongPass!123', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!123', hash)).toBe(false);
  });

  it('supports register, email normalization, duplicate 409, weak password 400, login, me, and logout revocation', async () => {
    const localPart = `alice-${randomUUID()}`;
    const normalizedEmail = `${localPart}@example.com`;
    const rawEmail = `  ${localPart.toUpperCase()}@Example.COM  `;

    const weakRes = await ctx.app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rawEmail, password: 'short' }),
    });
    expect(weakRes.status).toBe(400);

    const unauthedMe = await ctx.app.request('/api/auth/me');
    expect(unauthedMe.status).toBe(401);
    expect(unauthedMe.headers.get('cache-control')).toBe('private, no-store');

    const registerRes = await ctx.app.request('/api/auth/register', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ email: rawEmail, password: 'password123' }),
    });
    expect(registerRes.status).toBe(201);

    const setCookieHeader = registerRes.headers.get('set-cookie') ?? '';
    expect(setCookieHeader).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookieHeader).toMatch(/HttpOnly/i);
    expect(setCookieHeader).toMatch(/SameSite=Lax/i);
    expect(setCookieHeader).toMatch(/Secure/i);
    expect(setCookieHeader).toMatch(/Max-Age=2592000/i);

    const registerBody = (await registerRes.json()) as {
      user: { id: string; email: string; passwordHash?: string };
    };
    createdUserIds.push(registerBody.user.id);
    expect(registerBody.user.email).toBe(normalizedEmail);
    expect(registerBody.user.passwordHash).toBeUndefined();

    const sessionToken = extractSessionCookie(registerRes);
    expect(sessionToken.length).toBeGreaterThan(20);

    // 数据库中绝不存储明文密码或原始 Session Token
    const [dbUser] = await ctx.database.db
      .select()
      .from(users)
      .where(eq(users.id, registerBody.user.id));
    expect(dbUser).toBeDefined();
    expect(dbUser!.passwordHash).not.toBe('password123');
    expect(dbUser!.passwordHash.startsWith('scrypt:')).toBe(true);

    const [dbSession] = await ctx.database.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, registerBody.user.id));
    expect(dbSession).toBeDefined();
    expect(dbSession!.tokenHash).not.toBe(sessionToken);
    expect(dbSession!.tokenHash).toBe(hashSessionToken(sessionToken));

    // 大小写/空格重复邮箱返回 409
    const dupRes = await ctx.app.request('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalizedEmail, password: 'anotherpassword' }),
    });
    expect(dupRes.status).toBe(409);

    // 携带 Cookie 访问 /api/auth/me 成功
    const meRes = await ctx.app.request('/api/auth/me', {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    });
    expect(meRes.status).toBe(200);
    expect(meRes.headers.get('cache-control')).toBe('private, no-store');
    const meBody = (await meRes.json()) as { user: { id: string; email: string } };
    expect(meBody.user.email).toBe(normalizedEmail);

    // 错误密码与不存在邮箱均统一返回 401
    const wrongPassRes = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalizedEmail, password: 'wrongpassword' }),
    });
    const missingUserRes = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'wrongpassword' }),
    });
    expect(wrongPassRes.status).toBe(401);
    expect(missingUserRes.status).toBe(401);
    expect(await wrongPassRes.json()).toEqual(await missingUserRes.json());

    // 退出登录立即删除服务端 Session 并使旧 Cookie 失效
    const logoutRes = await ctx.app.request('/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    });
    expect(logoutRes.status).toBe(200);

    const afterLogoutMe = await ctx.app.request('/api/auth/me', {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    });
    expect(afterLogoutMe.status).toBe(401);

    const remainingSessions = await ctx.database.db
      .select()
      .from(userSessions)
      .where(eq(userSessions.userId, registerBody.user.id));
    expect(remainingSessions).toHaveLength(0);

    // 重新登录成功（HTTP 本地请求不强加 Secure）
    const loginRes = await ctx.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: rawEmail, password: 'password123' }),
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get('set-cookie') ?? '').not.toMatch(/;\s*Secure/i);
  });

  it('keeps /api/health anonymous and applies credentials-safe CORS policy', async () => {
    const healthRes = await ctx.app.request('/api/health');
    expect(healthRes.status).toBe(200);

    const allowedCors = await ctx.app.request('/api/health', {
      headers: { Origin: 'https://tutor.example.com' },
    });
    expect(allowedCors.headers.get('access-control-allow-origin')).toBe(
      'https://tutor.example.com',
    );
    expect(allowedCors.headers.get('access-control-allow-credentials')).toBe('true');

    const deniedCors = await ctx.app.request('/api/health', {
      headers: { Origin: 'https://evil.example.net' },
    });
    expect(deniedCors.headers.get('access-control-allow-origin')).toBeNull();

    const preflight = await ctx.app.request('/api/health', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://tutor.example.com',
        'Access-Control-Request-Method': 'GET',
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('cache-control')).toBeNull();
  }, 15_000);
});
