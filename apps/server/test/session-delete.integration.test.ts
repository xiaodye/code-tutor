import {
  LearningSessionSchema,
  TutorSseEnvelopeSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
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

describe('DELETE /api/sessions/:id integration', () => {
  const ctx = createIntegrationTestContext();
  const cleanupSessionIds: string[] = [];
  const cleanupWorkspaceIds: string[] = [];

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
  });

  afterAll(async () => {
    if (cleanupWorkspaceIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM source_workspaces WHERE id = ANY($1::uuid[])', [
        cleanupWorkspaceIds,
      ]);
    }
    if (cleanupSessionIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
        cleanupSessionIds,
      ]);
    }
    await ctx.cleanup();
  });

  it('rejects malformed UUID with 400 and non-existent session UUID with 404', async () => {
    const invalidRes = await ctx.app.request('/api/sessions/not-a-uuid', {
      method: 'DELETE',
    });
    expect(invalidRes.status).toBe(400);
    const invalidJson = (await invalidRes.json()) as { code: string };
    expect(invalidJson.code).toBe('INVALID_SESSION_ID');

    const missingRes = await ctx.app.request(
      '/api/sessions/99999999-9999-4999-8999-999999999999',
      { method: 'DELETE' },
    );
    expect(missingRes.status).toBe(404);
    const missingJson = (await missingRes.json()) as { code: string };
    expect(missingJson.code).toBe('SESSION_NOT_FOUND');
  });

  it('deletes session, cascades turns and labs, and nullifies source_workspaces.session_id while preserving workspace', async () => {
    const createRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '待级联删除的学习会话',
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
      }),
    });
    expect(createRes.status).toBe(201);
    const session = LearningSessionSchema.parse(await createRes.json());
    cleanupSessionIds.push(session.id);

    // Seed a turn, an interactive lab, and a linked source workspace for this session
    await ctx.database.pool.query(
      `INSERT INTO learning_turns (session_id, role, content, status)
       VALUES ($1::uuid, 'user', '测试消息', 'completed')`,
      [session.id],
    );
    await ctx.database.pool.query(
      `INSERT INTO interactive_labs (session_id, title, objective, prompt, html)
       VALUES ($1::uuid, '测试课件', '验证级联删除', 'prompt', '<html></html>')`,
      [session.id],
    );
    const wsRes = await ctx.database.pool.query<{ id: string }>(
      `INSERT INTO source_workspaces (session_id, name, kind, status)
       VALUES ($1::uuid, '保留的源码工作区', 'local', 'ready')
       RETURNING id`,
      [session.id],
    );
    const workspaceId = wsRes.rows[0]!.id;
    cleanupWorkspaceIds.push(workspaceId);

    // Delete session via HTTP API
    const deleteRes = await ctx.app.request(`/api/sessions/${session.id}`, {
      method: 'DELETE',
    });
    expect(deleteRes.status).toBe(200);
    const deletedBody = (await deleteRes.json()) as { deleted: boolean; id: string };
    expect(deletedBody).toEqual({ deleted: true, id: session.id });

    // Session detail should now return 404
    const detailRes = await ctx.app.request(`/api/sessions/${session.id}`);
    expect(detailRes.status).toBe(404);

    // Turns and interactive labs cascaded cleanly
    const turnsCount = await ctx.database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM learning_turns WHERE session_id = $1::uuid',
      [session.id],
    );
    const labsCount = await ctx.database.pool.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM interactive_labs WHERE session_id = $1::uuid',
      [session.id],
    );
    expect(turnsCount.rows[0]?.count).toBe('0');
    expect(labsCount.rows[0]?.count).toBe('0');

    // Linked source workspace survives with session_id = null
    const wsRow = await ctx.database.pool.query<{ id: string; session_id: string | null }>(
      'SELECT id, session_id FROM source_workspaces WHERE id = $1::uuid',
      [workspaceId],
    );
    expect(wsRow.rows.length).toBe(1);
    expect(wsRow.rows[0]?.session_id).toBeNull();
  });

  it('gracefully aborts an actively streaming turn before deleting the session', async () => {
    const slowCtx = createIntegrationTestContext([
      {
        delayMs: 80,
        chunks: [
          { type: 'text_delta', text: '第一段输出。' },
          { type: 'text_delta', text: '第二段输出。' },
          { type: 'text_delta', text: '第三段不应完整输出。' },
          { type: 'text_delta', text: '第四段绝不应输出。' },
          { type: 'done' },
        ],
      },
    ]);

    let sessionId: string | null = null;
    try {
      const createRes = await slowCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '流式删除测试会话' }),
      });
      const session = LearningSessionSchema.parse(await createRes.json());
      sessionId = session.id;

      const streamRes = await slowCtx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '请详细解释分布式共识状态机',
          modelConfig: {
            provider: 'openai',
            model: 'gpt-4.1',
            apiKey: 'sk-test-delete-abort',
          },
        }),
      });
      expect(streamRes.status).toBe(200);

      // Allow the first chunk to start flowing, then delete the session mid-stream
      await new Promise((r) => setTimeout(r, 110));
      const deleteRes = await slowCtx.app.request(`/api/sessions/${session.id}`, {
        method: 'DELETE',
      });
      expect(deleteRes.status).toBe(200);
      sessionId = null;

      const events = parseSseFrames(await streamRes.text());
      expect(events.some((e) => e.payload.type === 'turn_aborted')).toBe(true);
      expect(events.some((e) => e.payload.type === 'turn_completed')).toBe(false);

      // Session is gone
      const detailRes = await slowCtx.app.request(`/api/sessions/${session.id}`);
      expect(detailRes.status).toBe(404);
    } finally {
      if (sessionId) {
        await slowCtx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1::uuid', [
          sessionId,
        ]);
      }
      await slowCtx.cleanup();
    }
  });
});
