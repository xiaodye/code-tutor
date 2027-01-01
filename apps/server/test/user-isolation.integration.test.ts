import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { interactiveLabs, users } from '../src/db/schema.js';
import { createIntegrationTestContext } from './harness.js';
import {
  expectCrossUserMemoryIsolation,
  expectMemoryGraphRequiresAuth,
} from './memory-isolation-helpers.js';

describe('Slice 03: User-Scoped Isolation, Migration & Plaintext Key Removal', () => {
  const foreignLabIds = [randomUUID(), randomUUID()];
  const ctx = createIntegrationTestContext([
    {
      toolCalls: foreignLabIds.map((labId, index) => ({
        id: 'foreign-lab-' + index,
        name: 'update_interactive_lab',
        arguments: { labId, instruction: '修改实验', summary: '测试会话归属' },
      })),
    },
    {
      text: '这是隔离测试回复',
      usage: { input: 40, output: 20 },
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
    await expectMemoryGraphRequiresAuth(ctx, fakeId);
  });

  it('preserves JSON media type, validation order and resource error contracts', async () => {
    const email = 'contract-' + randomUUID() + '@example.com';
    const credentials = JSON.stringify({ email, password: 'password123' });
    for (const endpoint of ['register', 'login']) {
      const malformed = await ctx.app.request('/api/auth/' + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{',
      });
      expect(malformed.status).toBe(400);
      expect(await malformed.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      const res = await ctx.app.request('/api/auth/' + endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: credentials,
      });
      expect(res.status).toBe(endpoint === 'register' ? 201 : 200);
      if (endpoint === 'register')
        createdUserIds.push(((await res.json()) as { user: { id: string } }).user.id);
    }
    const { cookie } = await ctx.authenticate(email);
    const malformedConfig = {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    };
    expect((await ctx.app.request('/api/model-config', malformedConfig)).status).toBe(401);
    const model = await ctx.app.request('/api/model-config', {
      ...malformedConfig,
      headers: { ...malformedConfig.headers, Cookie: cookie },
    });
    expect(model.status).toBe(400);
    expect(await model.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    const saved = await ctx.app.request('/api/model-config', {
      method: 'PUT',
      headers: { Cookie: cookie },
      body: new TextEncoder().encode(
        JSON.stringify({ provider: 'openai', model: 'gpt-4.1', apiKey: 'test-key' }),
      ),
    });
    expect(saved.status).toBe(200);

    for (const [pathname, code] of [
      ['sessions/bad-id', 'INVALID_SESSION_ID'],
      ['turns/bad-id/stream', 'INVALID_TURN_ID'],
      ['labs/bad-id', 'INVALID_LAB_ID'],
    ]) {
      expect((await ctx.app.request('/api/' + pathname)).status).toBe(401);
      const res = await ctx.app.request('/api/' + pathname, { headers: { Cookie: cookie } });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code });
    }
    const missing = await ctx.app.request('/api/labs/' + randomUUID(), {
      headers: { Cookie: cookie },
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'LAB_NOT_FOUND' });
    const turn = await ctx.app.request('/api/sessions/bad-id/turns', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: '{',
    });
    expect(turn.status).toBe(400);
    expect(await turn.text()).toBe('Malformed JSON in request body');
  });

  it('rejects turn labs outside the session before checking model configuration', async () => {
    const alice = await ctx.authenticate(`turn-alice-${randomUUID()}@example.com`);
    const bob = await ctx.authenticate(`turn-bob-${randomUUID()}@example.com`);
    createdUserIds.push(alice.userId, bob.userId);
    const headers = { 'Content-Type': 'application/json', Cookie: alice.cookie };
    const createSession = async (cookie: string) => {
      const response = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { ...headers, Cookie: cookie },
        body: JSON.stringify({ title: '课件隔离测试' }),
      });
      return ((await response.json()) as { id: string }).id;
    };
    const sessionId = await createSession(alice.cookie);
    const otherSessionId = await createSession(alice.cookie);
    const bobSessionId = await createSession(bob.cookie);
    const labs = await ctx.database.db
      .insert(interactiveLabs)
      .values(
        [sessionId, otherSessionId, bobSessionId].map((id, index) => ({
          id: foreignLabIds[index - 1],
          sessionId: id,
          title: '现有课件',
          objective: '测试隔离',
          prompt: '生成实验',
          html: '<!doctype html><html><body>原始课件</body></html>',
          snapshot: { stage: 'original' },
        })),
      )
      .returning();
    const startTurn = (labId: string) =>
      ctx.app.request(`/api/sessions/${sessionId}/turns`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message: '解释当前课件', labId, snapshot: { stage: 'changed' } }),
      });

    const missing = await startTurn(randomUUID());
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: 'LAB_NOT_FOUND' });
    const ownLab = await startTurn(labs[0]!.id);
    expect(ownLab.status).toBe(400);
    expect(await ownLab.json()).toMatchObject({ code: 'MODEL_CONFIG_REQUIRED' });

    await ctx.configureModel(alice.cookie);
    for (const [lab, cookie] of [
      [labs[1]!, alice.cookie],
      [labs[2]!, bob.cookie],
    ] as const) {
      const response = await startTurn(lab.id);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'LAB_NOT_FOUND' });
      const foreign = await ctx.app.request(`/api/labs/${lab.id}`, { headers: { Cookie: cookie } });
      expect(await foreign.json()).toMatchObject({
        snapshot: { stage: 'original' },
        html: lab.html,
      });
    }
    const accepted = await startTurn(labs[0]!.id);
    expect(accepted.status).toBe(200);
    const stream = await accepted.text();
    expect(stream).toContain('turn_completed');
    expect(stream.match(/"isError":true/g)).toHaveLength(2);
    expect(stream).not.toContain('event: lab_updated');
    expect(ctx.fakeLlm.requests.some(({ scene }) => scene === 'lab_iterate')).toBe(false);
  });

  it('isolates sessions, turns, labs, and the memory graph across users and returns 404 on cross-user access', async () => {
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

    // Alice 创建一个私有概念节点，作为下面跨用户图谱访问的目标。
    const aliceNodeRes = await ctx.app.request('/api/memory/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: alice.cookie },
      body: JSON.stringify({
        slug: `alice-isolation-${suffix}`,
        title: 'Alice 私有概念',
        category: '隔离测试',
        mastery: 'red',
      }),
    });
    expect(aliceNodeRes.status).toBe(201);
    const aliceNode = (await aliceNodeRes.json()) as { id: string };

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

    // Bob 列表为空
    const bobListRes = await ctx.app.request('/api/sessions', {
      headers: { Cookie: bob.cookie },
    });
    expect(await bobListRes.json()).toEqual({ sessions: [] });

    // Bob 拥有自己的概念节点，但读取不到 Alice 的节点，也无法修改或用 Alice 的节点建边。
    const bobNodeRes = await ctx.app.request('/api/memory/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: bob.cookie },
      body: JSON.stringify({
        slug: `bob-isolation-${suffix}`,
        title: 'Bob 私有概念',
        category: '隔离测试',
        mastery: 'amber',
      }),
    });
    expect(bobNodeRes.status).toBe(201);
    const bobNode = (await bobNodeRes.json()) as { id: string };
    await expectCrossUserMemoryIsolation(ctx, {
      alice,
      bob,
      aliceNodeId: aliceNode.id,
      bobNodeId: bobNode.id,
      aliceMastery: 'red',
      aliceNotes: '',
    });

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
