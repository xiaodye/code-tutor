import {
  HealLabResultSchema,
  InteractiveLabSchema,
  LearningSessionSchema,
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
    events.push(TutorSseEnvelopeSchema.parse(JSON.parse(dataLine.slice(5).trim())));
  }
  return events;
}

const HEALED_LAB_HTML = `<!DOCTYPE html>
<html>
<body>
  <div id="lab-root">Fixed Interactive Lab v2</div>
</body>
</html>`;

describe('Issue 07: Sandbox Self-Healing, SSE hot-replace, 2x circuit breaker & timeout degradation', () => {
  const createdSessionIds: string[] = [];

  const ctx = createIntegrationTestContext(
    [
      // Attempt #1: succeeds with valid fixed HTML
      {
        text: HEALED_LAB_HTML,
      },
      // Attempt #2 (initial + 1 targeted retry): both return invalid short payload -> fails and hits 2x circuit breaker
      {
        text: 'err',
      },
      {
        text: 'err',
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

  it('heals runtime error on attempt #1 via SSE, trips circuit breaker at 2 attempts, and blocks 3rd auto-heal without calling LLM', async () => {
    const session = LearningSessionSchema.parse(
      await (
        await ctx.app.request('/api/sessions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Self-Healing 集成测试' }),
        })
      ).json(),
    );
    createdSessionIds.push(session.id);

    const inserted = await ctx.database.pool.query<{ id: string }>(
      `INSERT INTO interactive_labs (session_id, title, objective, prompt, html, max_repairs)
       VALUES ($1::uuid, 'Broken Lab', 'Verify self-healing', 'Build grid lab', '<script>brokenFn()</script>', 2)
       RETURNING id`,
      [session.id],
    );
    const labId = inserted.rows[0]!.id;

    const modelConfig = {
      provider: 'openai' as const,
      model: 'gpt-4.1',
      apiKey: 'sk-heal-test',
    };

    // 1st auto-heal via SSE succeeds and updates PG HTML
    const heal1Res = await ctx.app.request(`/api/labs/${labId}/heal`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        errorMessage: 'ReferenceError: brokenFn is not defined',
        line: 1,
        col: 9,
        stack: 'ReferenceError: brokenFn is not defined\n    at about:srcdoc:1:9',
        modelConfig,
      }),
    });
    expect(heal1Res.status).toBe(200);
    const heal1Events = parseSseFrames(await heal1Res.text());
    expect(heal1Events.some((e) => e.payload.type === 'lab_healed')).toBe(true);
    expect(ctx.fakeLlm.requests[0]?.scene).toBe('lab_heal');

    const afterHeal1 = InteractiveLabSchema.parse(
      await (await ctx.app.request(`/api/labs/${labId}`)).json(),
    );
    expect(afterHeal1.html).toContain('Fixed Interactive Lab v2');
    expect(afterHeal1.repairCount).toBe(1);
    expect(afterHeal1.status).toBe('ready');

    // 2nd auto-heal fails -> hits maxRepairs = 2 -> circuitBroken = true
    const heal2Res = await ctx.app.request(`/api/labs/${labId}/heal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        errorMessage: 'TypeError: Cannot read properties of null',
        modelConfig,
      }),
    });
    expect(heal2Res.status).toBe(409);
    const heal2 = HealLabResultSchema.parse(await heal2Res.json());
    expect(heal2.healed).toBe(false);
    expect(heal2.circuitBroken).toBe(true);
    expect(heal2.attempt).toBe(2);

    // 3rd auto-heal is immediately blocked without calling LLM
    const llmCallsBeforeBreaker = ctx.fakeLlm.requests.length;
    const heal3Res = await ctx.app.request(`/api/labs/${labId}/heal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        errorMessage: 'TypeError: still broken',
        modelConfig,
      }),
    });
    expect(heal3Res.status).toBe(409);
    const heal3 = HealLabResultSchema.parse(await heal3Res.json());
    expect(heal3.circuitBroken).toBe(true);
    expect(ctx.fakeLlm.requests.length).toBe(llmCallsBeforeBreaker);
  });

  it('cancels repair when the client cancels its SSE response body', async () => {
    const cancelCtx = createIntegrationTestContext([{ delayMs: 1000, text: HEALED_LAB_HTML }], {
      defaultAuth: true,
    });
    try {
      const created = await cancelCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '修复断线测试' }),
      });
      const session = LearningSessionSchema.parse(await created.json());
      createdSessionIds.push(session.id);
      const html = '<div>existing html</div>';
      const {
        rows: [lab],
      } = await cancelCtx.database.pool.query<{ id: string }>(
        "INSERT INTO interactive_labs (session_id, title, objective, prompt, html) VALUES ($1, 'Lab', 'Test', 'Prompt', $2) RETURNING id",
        [session.id, html],
      );
      const url = '/api/labs/' + lab!.id;
      const response = await cancelCtx.app.request(url + '/heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ errorMessage: 'runtime error' }),
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
      expect(response.headers.get('cache-control')).toBe('no-cache, no-transform');
      expect(response.headers.get('connection')).toBe('keep-alive');
      expect(response.headers.get('x-accel-buffering')).toBe('no');
      const reader = response.body!.getReader();
      const first = new TextDecoder().decode((await reader.read()).value);
      expect(parseSseFrames(first)[0]).toMatchObject({
        sessionId: session.id,
        payload: { status: 'healing' },
      });
      await expect.poll(() => cancelCtx.fakeLlm.requests.length).toBe(1);
      await reader.cancel();
      await expect
        .poll(async () => {
          const current = await cancelCtx.app.request(url);
          return InteractiveLabSchema.parse(await current.json());
        })
        .toMatchObject({ status: 'failed', html, repairCount: 1 });
      expect(cancelCtx.fakeLlm.requests[0]?.options?.signal?.aborted).toBe(true);
    } finally {
      await cancelCtx.cleanup();
    }
  });

  it('emits exactly one structured terminal error when the lab disappears during SSE repair', async () => {
    const repairCtx = createIntegrationTestContext([{ delayMs: 150, text: HEALED_LAB_HTML }], {
      defaultAuth: true,
    });
    try {
      const created = await repairCtx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '修复终态错误测试' }),
      });
      const session = LearningSessionSchema.parse(await created.json());
      createdSessionIds.push(session.id);
      const {
        rows: [lab],
      } = await repairCtx.database.pool.query<{ id: string }>(
        "INSERT INTO interactive_labs (session_id, title, objective, prompt, html) VALUES ($1, 'Lab', 'Test', 'Prompt', '<div>original</div>') RETURNING id",
        [session.id],
      );
      const res = await repairCtx.app.request('/api/labs/' + lab!.id + '/heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ errorMessage: 'runtime error' }),
      });
      expect(res.status).toBe(200);
      await expect.poll(() => repairCtx.fakeLlm.requests.length).toBe(1);
      await repairCtx.database.pool.query('DELETE FROM interactive_labs WHERE id = $1', [lab!.id]);
      const events = parseSseFrames(await res.text());
      expect(events.map(({ payload }) => payload.type)).toEqual(['lab_healing_status', 'error']);
      expect(events[1]).toMatchObject({
        turnId: lab!.id,
        sessionId: session.id,
        payload: { code: 'LAB_HEAL_ERROR' },
      });
    } finally {
      await repairCtx.cleanup();
    }
  });

  it('enforces per-attempt timeout so hanging repair subcalls degrade cleanly', async () => {
    const timeoutCtx = createIntegrationTestContext(
      [
        {
          delayMs: 300,
          text: HEALED_LAB_HTML,
        },
      ],
      { defaultAuth: true, healTimeoutMs: 50 },
    );

    let sessionId: string | null = null;
    try {
      const session = LearningSessionSchema.parse(
        await (
          await timeoutCtx.app.request('/api/sessions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: '自修复超时测试' }),
          })
        ).json(),
      );
      sessionId = session.id;

      const inserted = await timeoutCtx.database.pool.query<{ id: string }>(
        `INSERT INTO interactive_labs (session_id, title, objective, prompt, html)
         VALUES ($1::uuid, 'Timeout Lab', 'Test timeout', 'Prompt', '<div>broken</div>')
         RETURNING id`,
        [session.id],
      );
      const labId = inserted.rows[0]!.id;

      const res = await timeoutCtx.app.request(`/api/labs/${labId}/heal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          errorMessage: 'RangeError: Maximum call stack size exceeded',
          modelConfig: {
            provider: 'openai',
            model: 'gpt-4.1',
            apiKey: 'sk-timeout-test',
          },
        }),
      });
      const result = HealLabResultSchema.parse(await res.json());
      expect(result.healed).toBe(false);
      expect(result.error).toContain('超时');
      expect(result.lab.status).toBe('failed');
    } finally {
      if (sessionId) {
        await timeoutCtx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1::uuid', [
          sessionId,
        ]);
      }
      await timeoutCtx.cleanup();
    }
  });
});
