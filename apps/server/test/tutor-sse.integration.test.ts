import {
  LearningSessionSchema,
  SessionDetailResponseSchema,
  TutorSseEnvelopeSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseFrames(raw: string): TutorSseEnvelope[] {
  const blocks = raw.split(/\n\n+/).filter((b) => b.trim().length > 0);
  const events: TutorSseEnvelope[] = [];
  for (const block of blocks) {
    const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
    if (!dataLine) continue;
    const json = dataLine.slice(5).trim();
    events.push(TutorSseEnvelopeSchema.parse(JSON.parse(json)));
  }
  return events;
}

describe('Issue 05: Pi streaming chat engine, PG session persistence, graceful abort & Redis Stream replay', () => {
  const createdSessionIds: string[] = [];

  const ctx = createIntegrationTestContext(
    [
      {
        thinking: '先评估学习者对非负权边贪心性质的理解。',
        text: '我们先从一个小问题切入：为什么 Dijkstra 出队时最短路不会再被缩短？',
        usage: { input: 120, output: 45 },
      },
      {
        text: '不错！正是因为边权非负，绕路不可能更短。',
        usage: { input: 180, output: 32 },
      },
    ],
    { defaultAuth: true },
  );

  beforeAll(async () => {
    await runMigrations(ctx.database);
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
        createdSessionIds,
      ]);
    }
    await ctx.cleanup();
  });

  it('persists multi-turn sessions in PostgreSQL, streams structured SSE events, and replays missed events via Last-Event-ID', async () => {
    // 1. Create a new session
    const createRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Dijkstra 深入对话',
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
      }),
    });
    expect(createRes.status).toBe(201);
    const session = LearningSessionSchema.parse(await createRes.json());
    createdSessionIds.push(session.id);

    // 2. Verify session appears in session list
    const listRes = await ctx.app.request('/api/sessions');
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { sessions: Array<{ id: string }> };
    expect(listJson.sessions.some((s) => s.id === session.id)).toBe(true);

    // 3. Turn 1: stream structured SSE directly
    const turn1Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '为什么 Dijkstra 不能处理负权边？',
        modelConfig: {
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          apiKey: 'sk-test-key',
        },
      }),
    });
    expect(turn1Res.status).toBe(200);
    expect(turn1Res.headers.get('content-type')).toContain('text/event-stream');
    expect(turn1Res.headers.get('cache-control')).toBe('no-cache, no-transform');
    const turnId = turn1Res.headers.get('x-turn-id');
    if (!turnId) throw new Error('Missing X-Turn-Id response header');

    const turn1Events = parseSseFrames(await turn1Res.text());
    const types = turn1Events.map((e) => e.payload.type);
    expect(types).toContain('turn_started');
    expect(types).toContain('thinking_delta');
    expect(types).toContain('text_delta');
    expect(types).toContain('turn_completed');

    // 4. Replay from Redis Stream using Last-Event-ID of the 2nd event (should receive ONLY subsequent events)
    const cursorEvent = turn1Events[1];
    expect(cursorEvent).toBeDefined();
    const replayRes = await ctx.app.request(`/api/turns/${turnId.toUpperCase()}/stream`, {
      headers: { 'Last-Event-ID': cursorEvent!.id },
    });
    expect(replayRes.status).toBe(200);
    const replayedEvents = parseSseFrames(await replayRes.text());
    expect(replayedEvents.length).toBe(turn1Events.length - 2);
    expect(replayedEvents.map((e) => e.id)).toEqual(turn1Events.slice(2).map((e) => e.id));
    expect(replayedEvents.at(-1)?.payload.type).toBe('turn_completed');

    // 5. Turn 2: verifies multi-turn history hydration in PostgreSQL
    const turn2Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '因为剩下的边权都是非负的，所以不可能通过未访问节点绕出更短路径。',
        modelConfig: {
          provider: 'google',
          model: 'gemini-2.5-pro',
          apiKey: 'sk-google-test-key',
        },
      }),
    });
    expect(turn2Res.status).toBe(200);
    const turn2Events = parseSseFrames(await turn2Res.text());
    expect(turn2Events.at(-1)?.payload.type).toBe('turn_completed');

    // Verify second LLM call received turn 1 user + assistant history
    expect(ctx.fakeLlm.requests.length).toBe(2);
    expect(ctx.fakeLlm.requests[1]?.context.messages.length).toBeGreaterThanOrEqual(3);

    // 6. Reload session detail from PG
    const detailRes = await ctx.app.request(`/api/sessions/${session.id}`);
    expect(detailRes.status).toBe(200);
    const detail = SessionDetailResponseSchema.parse(await detailRes.json());
    expect(detail.turns.length).toBe(4);
    expect(detail.turns[1]?.status).toBe('completed');
    expect(detail.turns[1]?.thinking).toContain('非负权边');
    expect(detail.turns[3]?.content).toContain('边权非负');
  });

  it('aborts an in-flight turn immediately via POST /api/turns/:turnId/abort and persists aborted state', async () => {
    const firstSegment = '第一段已经流出的内容。';
    const slowCtx = createIntegrationTestContext(
      [
        {
          text: `${firstSegment}第二段不应该完整流出。第三段绝不应该流出。第四段绝不应该流出。`,
          textChunkSize: firstSegment.length,
          deltaDelayMs: 80,
        },
      ],
      { defaultAuth: true },
    );

    let abortSessionId: string | null = null;
    try {
      const createRes = await slowCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '中止测试会话' }),
      });
      const session = LearningSessionSchema.parse(await createRes.json());
      abortSessionId = session.id;

      const streamRes = await slowCtx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '请详细展开 Raft 论文全部证明',
          modelConfig: {
            provider: 'openai',
            model: 'gpt-4.1',
            apiKey: 'sk-test-abort',
          },
        }),
      });
      expect(streamRes.status).toBe(200);
      const turnId = streamRes.headers.get('x-turn-id')!;
      expect(turnId).toBeTruthy();

      // Wait just enough for the first chunk, then send explicit abort
      await new Promise((r) => setTimeout(r, 110));
      const abortRes = await slowCtx.app.request(`/api/turns/${turnId.toUpperCase()}/abort`, {
        method: 'POST',
      });
      expect(abortRes.status).toBe(200);
      expect(await abortRes.json()).toEqual({ aborted: true, status: 'aborting' });

      const events = parseSseFrames(await streamRes.text());
      expect(events.some((e) => e.payload.type === 'turn_aborted')).toBe(true);
      expect(events.some((e) => e.payload.type === 'turn_completed')).toBe(false);

      // Verify PG persisted status = 'aborted' and kept partial text
      const detailRes = await slowCtx.app.request(`/api/sessions/${session.id}`);
      const detail = SessionDetailResponseSchema.parse(await detailRes.json());
      const assistantTurn = detail.turns.find((t) => t.id === turnId);
      expect(assistantTurn?.status).toBe('aborted');
      expect(assistantTurn?.content).toContain('第一段已经流出的内容');
      expect(assistantTurn?.content).not.toContain('第四段绝不应该流出');
    } finally {
      if (abortSessionId) {
        await slowCtx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1::uuid', [
          abortSessionId,
        ]);
      }
      await slowCtx.cleanup();
    }
  });

  it('reports a terminal save error when the assistant turn disappears before the model finishes', async () => {
    const missingTurnCtx = createIntegrationTestContext([{ text: '未保存的回答', delayMs: 350 }], {
      defaultAuth: true,
    });
    try {
      const session = await missingTurnCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '回合终态写入测试' }),
      });
      const { id } = LearningSessionSchema.parse(await session.json());
      createdSessionIds.push(id);
      const response = await missingTurnCtx.app.request('/api/sessions/' + id + '/turns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '开始回答' }),
      });
      const turnId = response.headers.get('x-turn-id');
      expect(turnId).toBeTruthy();
      await missingTurnCtx.database.pool.query('DELETE FROM learning_turns WHERE id = $1', [
        turnId,
      ]);
      const events = parseSseFrames(await response.text());
      expect(events.some(({ payload }) => payload.type === 'turn_completed')).toBe(false);
      expect(events.at(-1)?.payload).toMatchObject({
        type: 'error',
        code: 'TURN_PERSISTENCE_ERROR',
      });
    } finally {
      await missingTurnCtx.cleanup();
    }
  });

  it('maps a native model error event to a persisted error turn and SSE error payload', async () => {
    const errorCtx = createIntegrationTestContext([{ error: '上游模型连接失败' }], {
      defaultAuth: true,
    });
    let errorSessionId: string | null = null;
    try {
      await runMigrations(errorCtx.database);
      const createRes = await errorCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '模型错误事件测试会话' }),
      });
      const session = LearningSessionSchema.parse(await createRes.json());
      errorSessionId = session.id;

      const streamRes = await errorCtx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '触发模型流式错误',
          modelConfig: {
            provider: 'openai',
            model: 'gpt-4.1',
            apiKey: 'sk-test-model-error',
          },
        }),
      });
      expect(streamRes.status).toBe(200);
      const turnId = streamRes.headers.get('x-turn-id')!;
      const events = parseSseFrames(await streamRes.text());
      const errorEvent = events.find((event) => event.payload.type === 'error');
      expect(errorEvent?.payload).toMatchObject({
        type: 'error',
        code: 'MODEL_STREAM_ERROR',
        message: '上游模型连接失败',
      });
      expect(events.some((event) => event.payload.type === 'turn_completed')).toBe(false);

      const detail = SessionDetailResponseSchema.parse(
        await (await errorCtx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.turns.find((turn) => turn.id === turnId)?.status).toBe('error');
    } finally {
      if (errorSessionId) {
        await errorCtx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1::uuid', [
          errorSessionId,
        ]);
      }
      await errorCtx.cleanup();
    }
  });

  it('persists an error instead of a completed turn for unfinished length and deferred stop reasons', async () => {
    const unfinishedCtx = createIntegrationTestContext(
      [
        { text: '被长度上限截断的部分回答', stopReason: 'length' },
        { text: '尚未完成的延迟回答', stopReason: 'deferred' },
      ],
      { defaultAuth: true },
    );
    let unfinishedSessionId: string | null = null;
    try {
      await runMigrations(unfinishedCtx.database);
      const createRes = await unfinishedCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '未完成结束原因测试会话' }),
      });
      const session = LearningSessionSchema.parse(await createRes.json());
      unfinishedSessionId = session.id;

      for (const [message, stopReason] of [
        ['触发 length 结束原因', 'length'],
        ['触发 deferred 结束原因', 'deferred'],
      ] as const) {
        const streamRes = await unfinishedCtx.app.request(`/api/sessions/${session.id}/turns`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message,
            modelConfig: {
              provider: 'openai',
              model: 'gpt-4.1',
              apiKey: 'sk-test-unfinished-reason',
            },
          }),
        });
        expect(streamRes.status).toBe(200);
        const turnId = streamRes.headers.get('x-turn-id')!;
        const events = parseSseFrames(await streamRes.text());
        const errorEvent = events.find((event) => event.payload.type === 'error');
        expect(errorEvent?.payload).toMatchObject({
          type: 'error',
          code: 'MODEL_STREAM_ERROR',
        });
        if (errorEvent?.payload.type === 'error') {
          expect(errorEvent.payload.message).toContain(`stopReason=${stopReason}`);
        }
        expect(events.some((event) => event.payload.type === 'turn_completed')).toBe(false);

        const detail = SessionDetailResponseSchema.parse(
          await (await unfinishedCtx.app.request(`/api/sessions/${session.id}`)).json(),
        );
        expect(detail.turns.find((turn) => turn.id === turnId)?.status).toBe('error');
      }
    } finally {
      if (unfinishedSessionId) {
        await unfinishedCtx.database.pool.query(
          'DELETE FROM learning_sessions WHERE id = $1::uuid',
          [unfinishedSessionId],
        );
      }
      await unfinishedCtx.cleanup();
    }
  });
});
