import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { interactiveLabs, users } from '../src/db/schema.js';
import { createIntegrationTestContext } from './harness.js';

describe('Slice 03: User-Scoped Isolation, Migration & Plaintext Key Removal', () => {
  const ctx = createIntegrationTestContext([
    {
      chunks: [
        { type: 'text_delta', text: '这是隔离测试回复' },
        { type: 'usage', inputTokens: 40, outputTokens: 20 },
        { type: 'done' },
      ],
    },
  ]);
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

  it('rejects unauthenticated requests to protected routes with 401', async () => {
    const fakeId = '00000000-0000-4000-8000-000000000001';
    expect((await ctx.app.request('/api/sessions')).status).toBe(401);
    expect((await ctx.app.request('/api/sessions', { method: 'POST' })).status).toBe(401);
    expect((await ctx.app.request(`/api/sessions/${fakeId}`)).status).toBe(401);
    expect((await ctx.app.request(`/api/sessions/${fakeId}`, { method: 'PATCH' })).status).toBe(
      401,
    );
    expect((await ctx.app.request(`/api/sessions/${fakeId}`, { method: 'DELETE' })).status).toBe(
      401,
    );
    expect(
      (await ctx.app.request(`/api/sessions/${fakeId}/turns`, { method: 'POST' })).status,
    ).toBe(401);
    expect((await ctx.app.request(`/api/turns/${fakeId}/stream`)).status).toBe(401);
    expect((await ctx.app.request(`/api/turns/${fakeId}/abort`, { method: 'POST' })).status).toBe(
      401,
    );
    expect((await ctx.app.request(`/api/labs/${fakeId}`)).status).toBe(401);
    expect(
      (await ctx.app.request(`/api/labs/${fakeId}/snapshot`, { method: 'PATCH' })).status,
    ).toBe(401);
    expect((await ctx.app.request(`/api/labs/${fakeId}/heal`, { method: 'POST' })).status).toBe(
      401,
    );
    expect(
      (await ctx.app.request(`/api/labs/${fakeId}/regenerate`, { method: 'POST' })).status,
    ).toBe(401);
    expect((await ctx.app.request('/api/observability/ledger')).status).toBe(401);
  });

  it('isolates sessions, turns, labs, and ledger across users and returns 404 on cross-user access', async () => {
    const suffix = randomUUID();
    const alice = await ctx.authenticate(`alice-${suffix}@example.com`);
    createdUserIds.push(alice.userId);
    const bob = await ctx.authenticate(`bob-${suffix}@example.com`);
    createdUserIds.push(bob.userId);

    // Alice 尚未配置模型时发起对话 -> 400 MODEL_CONFIG_REQUIRED
    const aliceSessionRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ title: 'Alice 私教会话' }),
    });
    expect(aliceSessionRes.status).toBe(201);
    const aliceSession = (await aliceSessionRes.json()) as { id: string };

    const noModelTurnRes = await ctx.app.request(`/api/sessions/${aliceSession.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ message: '你好' }),
    });
    expect(noModelTurnRes.status).toBe(400);
    expect(((await noModelTurnRes.json()) as { code: string }).code).toBe('MODEL_CONFIG_REQUIRED');

    // 创建 Alice 的课件
    const [aliceLab] = await ctx.database.db
      .insert(interactiveLabs)
      .values({
        sessionId: aliceSession.id,
        title: 'Alice 实验',
        objective: '测试隔离',
        prompt: '生成实验',
        html: '<!doctype html><html><body>Alice</body></html>',
        status: 'ready',
      })
      .returning();
    expect(aliceLab).toBeDefined();

    // 配置 Alice 模型并发起不带 modelConfig 的对话（由后端自动解密读取）
    await ctx.configureModel(alice.cookie);
    const turnRes = await ctx.app.request(`/api/sessions/${aliceSession.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ message: '解释一下二分查找' }),
    });
    expect(turnRes.status).toBe(200);
    const turnId = turnRes.headers.get('x-turn-id') ?? '';
    expect(turnId).toBeTruthy();
    await turnRes.text();

    // 验证 Token 账本写入归属 Alice
    const aliceLedgerRes = await ctx.app.request('/api/observability/ledger', {
      headers: { Cookie: alice.cookie },
    });
    expect(aliceLedgerRes.status).toBe(200);
    const aliceLedger = (await aliceLedgerRes.json()) as { totalTokens: number };
    expect(aliceLedger.totalTokens).toBeGreaterThanOrEqual(60);

    // Bob 列表为空，且账本为 0
    const bobListRes = await ctx.app.request('/api/sessions', {
      headers: { Cookie: bob.cookie },
    });
    expect(await bobListRes.json()).toEqual({ sessions: [] });

    const bobLedgerRes = await ctx.app.request('/api/observability/ledger', {
      headers: { Cookie: bob.cookie },
    });
    expect(((await bobLedgerRes.json()) as { totalTokens: number }).totalTokens).toBe(0);

    // Bob 越权访问 Alice 的全部资源统一返回 404
    expect(
      (
        await ctx.app.request(`/api/sessions/${aliceSession.id}`, {
          headers: { Cookie: bob.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/sessions/${aliceSession.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
          body: JSON.stringify({ title: 'hacked' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/sessions/${aliceSession.id}`, {
          method: 'DELETE',
          headers: { Cookie: bob.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/sessions/${aliceSession.id}/turns`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
          body: JSON.stringify({ message: 'steal' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/turns/${turnId}/stream`, {
          headers: { Cookie: bob.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/turns/${turnId}/abort`, {
          method: 'POST',
          headers: { Cookie: bob.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/labs/${aliceLab!.id}`, {
          headers: { Cookie: bob.cookie },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/labs/${aliceLab!.id}/snapshot`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
          body: JSON.stringify({ snapshot: { stage: 'hacked' } }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/labs/${aliceLab!.id}/heal`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
          body: JSON.stringify({ errorMessage: 'boom' }),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ctx.app.request(`/api/labs/${aliceLab!.id}/regenerate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(404);

    // 未配置模型的 Alice 对自己未配置时的 lab 操作返回 400 MODEL_CONFIG_REQUIRED（删除模型后测试）
    await ctx.app.request('/api/model-config', {
      method: 'DELETE',
      headers: { Cookie: alice.cookie },
    });
    const noModelHealRes = await ctx.app.request(`/api/labs/${aliceLab!.id}/heal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({ errorMessage: 'ReferenceError: x is not defined' }),
    });
    expect(noModelHealRes.status).toBe(400);
    expect(((await noModelHealRes.json()) as { code: string }).code).toBe('MODEL_CONFIG_REQUIRED');

    const noModelRegenRes = await ctx.app.request(`/api/labs/${aliceLab!.id}/regenerate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({}),
    });
    expect(noModelRegenRes.status).toBe(400);
    expect(((await noModelRegenRes.json()) as { code: string }).code).toBe('MODEL_CONFIG_REQUIRED');
  });
});
