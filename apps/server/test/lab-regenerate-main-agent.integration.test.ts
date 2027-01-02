import {
  InteractiveLabSchema,
  LearningSessionSchema,
  SessionDetailResponseSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-regenerate-test',
};

const TARGET_LAB_ID = '88882222-2222-4222-8222-222222222222';
const OTHER_LAB_ID = '88883333-3333-4333-8333-333333333333';

const READY_REDO_HTML = `<!DOCTYPE html><html><body><div>Redone quicksort lab v2</div><script>const step = 1;</script></body></html>`;
const OTHER_LAB_HTML = `<!DOCTYPE html><html><body><div>Untouched other lab</div><script>const other = 1;</script></body></html>`;

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim().length > 0)
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => Boolean(line))
    .map((line) => JSON.parse(line.slice('data: '.length)) as TutorSseEnvelope);
}

describe('Workbench regenerate request goes through the main agent tool loop', () => {
  beforeAll(async () => {
    const initCtx = createIntegrationTestContext([], { defaultAuth: true });
    await runMigrations(initCtx.database);
    await initCtx.cleanup();
  });

  it('reads saved requirements, updates only the referenced lab in place, and leaves the other lab untouched', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-regenerate-read',
              name: 'read_interactive_lab',
              arguments: { labId: TARGET_LAB_ID },
            },
          ],
        },
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-regenerate-update',
              name: 'update_interactive_lab',
              arguments: {
                labId: TARGET_LAB_ID,
                html: READY_REDO_HTML,
                summary: '重做快排分区交互演示',
              },
            },
          ],
        },
        {
          scene: 'tutor',
          text: '已按保存的教学目标重做课件。',
        },
      ],
      { defaultAuth: true },
    );

    let sessionId = '';
    await ctx.database.pool.query('DELETE FROM interactive_labs WHERE id = ANY($1::uuid[])', [
      [TARGET_LAB_ID, OTHER_LAB_ID],
    ]);
    try {
      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '重做走主 Agent',
          modelProvider: 'deepseek',
          modelName: 'deepseek-chat',
        }),
      });
      const session = LearningSessionSchema.parse(await sessionRes.json());
      sessionId = session.id;

      await ctx.database.pool.query(
        `INSERT INTO interactive_labs
           (id, session_id, title, section_id, objective, prompt, html, status, last_error)
         VALUES
           ($1::uuid, $2::uuid, '快排分区交互演示', 'partition', '观察基准元素归位过程', 'quicksort partition stepper', '', 'failed', '历史校验失败'),
           ($3::uuid, $2::uuid, '另一份课件', 'other-section', '另一份目标', 'other lab requirements', $4, 'ready', NULL)`,
        [TARGET_LAB_ID, sessionId, OTHER_LAB_ID, OTHER_LAB_HTML],
      );

      const turnRes = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: [
            '请重新生成交互课件「快排分区交互演示」并原地更新它。',
            `目标课件 ID：${TARGET_LAB_ID}`,
            '这是明确的重做请求：先按目标课件 ID 读取当前课件与已保存的教学要求，然后调用 update_interactive_lab 原地更新同一课件，不要创建重复课件。',
          ].join('\n'),
          labId: TARGET_LAB_ID,
          sectionId: 'partition',
          modelConfig: MODEL_CONFIG,
        }),
      });
      expect(turnRes.status).toBe(200);
      const events = parseSseEnvelopes(await turnRes.text());

      // Every model call is the main tutor loop; no independent generation subcall
      expect(ctx.fakeLlm.requests.every((r) => r.scene === 'tutor')).toBe(true);
      expect(ctx.fakeLlm.requests).toHaveLength(3);
      expect(ctx.fakeLlm.requests.some((r) => r.scene === 'lab_generate')).toBe(false);

      // The redo request references the target lab and carries the redo intent
      const firstRequest = JSON.stringify(ctx.fakeLlm.requests[0]?.context.messages ?? []);
      expect(firstRequest).toContain(TARGET_LAB_ID);
      expect(firstRequest).toContain('重新生成');
      // The model can read saved teaching requirements by lab ID
      const readToolResult = JSON.stringify(
        (ctx.fakeLlm.requests[1]?.context.messages ?? []).filter(
          (m) => m.role === 'toolResult' && m.toolName === 'read_interactive_lab',
        ),
      );
      expect(readToolResult).toContain('观察基准元素归位过程');
      expect(readToolResult).toContain('quicksort partition stepper');

      const updatedEvents = events.filter((e) => e.payload.type === 'lab_updated');
      expect(updatedEvents).toHaveLength(1);
      if (updatedEvents[0]?.payload.type === 'lab_updated') {
        expect(updatedEvents[0].payload.lab.id).toBe(TARGET_LAB_ID);
        expect(updatedEvents[0].payload.lab.html).toContain('Redone quicksort lab v2');
      }

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${sessionId}`)).json(),
      );
      expect(detail.labs).toHaveLength(2);

      const target = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${TARGET_LAB_ID}`)).json(),
      );
      expect(target.id).toBe(TARGET_LAB_ID);
      expect(target.sectionId).toBe('partition');
      expect(target.title).toBe('快排分区交互演示');
      expect(target.status).toBe('ready');
      expect(target.lastError).toBeNull();
      expect(target.html).toContain('Redone quicksort lab v2');

      const other = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${OTHER_LAB_ID}`)).json(),
      );
      expect(other.html).toContain('Untouched other lab');
      expect(other.status).toBe('ready');
    } finally {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1', [sessionId]);
      await ctx.cleanup();
    }
  });

  it('returns diagnostics to the main agent when the redo candidate fails validation and keeps the saved lab', async () => {
    const INVALID_HTML = `<!DOCTYPE html><html><body><div>Broken redo</div><script>function broken( { return 1; }</script></body></html>`;
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-regenerate-invalid',
              name: 'update_interactive_lab',
              arguments: { labId: TARGET_LAB_ID, html: INVALID_HTML, summary: '非法重做' },
            },
          ],
        },
        {
          scene: 'tutor',
          text: '重做候选未通过校验，已保留原课件。',
        },
      ],
      { defaultAuth: true },
    );

    let sessionId = '';
    await ctx.database.pool.query('DELETE FROM interactive_labs WHERE id = ANY($1::uuid[])', [
      [TARGET_LAB_ID, OTHER_LAB_ID],
    ]);
    try {
      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '重做校验失败',
          modelProvider: 'deepseek',
          modelName: 'deepseek-chat',
        }),
      });
      const session = LearningSessionSchema.parse(await sessionRes.json());
      sessionId = session.id;
      await ctx.database.pool.query(
        `INSERT INTO interactive_labs (id, session_id, title, section_id, objective, prompt, html, status)
         VALUES ($1::uuid, $2::uuid, '快排分区交互演示', 'partition', '观察基准元素归位过程', 'quicksort partition stepper', '', 'failed')`,
        [TARGET_LAB_ID, sessionId],
      );

      const turnRes = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `重新生成交互课件「快排分区交互演示」并原地更新。目标课件 ID：${TARGET_LAB_ID}`,
          labId: TARGET_LAB_ID,
          modelConfig: MODEL_CONFIG,
        }),
      });
      expect(turnRes.status).toBe(200);
      const events = parseSseEnvelopes(await turnRes.text());

      expect(events.some((e) => e.payload.type === 'lab_updated')).toBe(false);
      expect(events.some((e) => e.payload.type === 'lab_generated')).toBe(false);
      expect(ctx.fakeLlm.requests.some((r) => r.scene === 'lab_generate')).toBe(false);
      const diagnostics = JSON.stringify(
        (ctx.fakeLlm.requests[1]?.context.messages ?? []).filter((m) => m.role === 'toolResult'),
      );
      expect(diagnostics).toContain('JavaScript 语法错误');

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${sessionId}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.id).toBe(TARGET_LAB_ID);
      expect(detail.labs[0]?.html).toBe('');
      expect(detail.labs[0]?.status).toBe('failed');
    } finally {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1', [sessionId]);
      await ctx.cleanup();
    }
  });
});
