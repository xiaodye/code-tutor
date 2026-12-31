import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import {
  interactiveLabs,
  learningSessions,
  learningTurns,
  tokenUsageLedger,
  userModelConfigs,
  userSessions,
  users,
} from '../src/db/schema.js';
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

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
  });

  beforeEach(async () => {
    await ctx.database.db.delete(tokenUsageLedger);
    await ctx.database.db.delete(interactiveLabs);
    await ctx.database.db.delete(learningTurns);
    await ctx.database.db.delete(learningSessions);
    await ctx.database.db.delete(userModelConfigs);
    await ctx.database.db.delete(userSessions);
    await ctx.database.db.delete(users);
  });

  afterAll(async () => {
    await ctx.database.db.delete(tokenUsageLedger);
    await ctx.database.db.delete(interactiveLabs);
    await ctx.database.db.delete(learningTurns);
    await ctx.database.db.delete(learningSessions);
    await ctx.database.db.delete(userModelConfigs);
    await ctx.database.db.delete(userSessions);
    await ctx.database.db.delete(users);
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
    const alice = await ctx.authenticate('alice@example.com');
    const bob = await ctx.authenticate('bob@example.com');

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

  it('cleans up legacy null user_id rows once and stays idempotent on subsequent restarts', async () => {
    const alice = await ctx.authenticate('migrate-alice@example.com');
    const [ownedSession] = await ctx.database.db
      .insert(learningSessions)
      .values({ userId: alice.userId, title: 'Alice 保留会话' })
      .returning();

    // 模拟旧库：放宽 NOT NULL 并插入无主测试行
    await ctx.database.pool.query(
      'ALTER TABLE learning_sessions ALTER COLUMN user_id DROP NOT NULL',
    );
    await ctx.database.pool.query(
      "INSERT INTO learning_sessions (user_id, title) VALUES (NULL, '遗留无主会话')",
    );
    await ctx.database.pool.query(
      'ALTER TABLE token_usage_ledger ALTER COLUMN user_id DROP NOT NULL',
    );
    await ctx.database.pool.query(
      "INSERT INTO token_usage_ledger (user_id, scene, input_tokens, output_tokens, duration_ms) VALUES (NULL, 'tutor', 10, 10, 100)",
    );

    // 首次升级迁移：清理无主行并收紧 NOT NULL
    await ensureSchema(ctx.database.pool);

    const remainingSessions = await ctx.database.db.select().from(learningSessions);
    expect(remainingSessions.map((s) => s.id)).toEqual([ownedSession!.id]);

    const nullCheck = await ctx.database.pool.query(`
      SELECT table_name, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND column_name = 'user_id'
        AND table_name IN ('learning_sessions', 'token_usage_ledger')
      ORDER BY table_name
    `);
    expect(nullCheck.rows).toEqual([
      { table_name: 'learning_sessions', is_nullable: 'NO' },
      { table_name: 'token_usage_ledger', is_nullable: 'NO' },
    ]);

    // 二次重启完全幂等，绝不误删真实用户数据
    await ensureSchema(ctx.database.pool);
    const [stillThere] = await ctx.database.db
      .select()
      .from(learningSessions)
      .where(eq(learningSessions.id, ownedSession!.id));
    expect(stillThere?.title).toBe('Alice 保留会话');
  });
});
