import {
  InteractiveLabSchema,
  SessionDetailResponseSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim().length > 0)
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => Boolean(line))
    .map((line) => JSON.parse(line.slice('data: '.length)) as TutorSseEnvelope);
}

const LAB_INITIAL_HTML = '<!doctype html><html><body><div>Lab HTML initial</div></body></html>';
const LAB_UPDATED_HTML =
  '<!doctype html><html><body><div>Lab HTML updated with inflation slider</div></body></html>';
const SECOND_LAB_HTML =
  '<!doctype html><html><body><div>Second Section Quiz Lab</div></body></html>';

describe('Interactive lab in-place iteration and multi-section labs', () => {
  const ctx = createIntegrationTestContext(
    [
      // Turn 1: create textbook + first core lab
      {
        toolCalls: [
          {
            id: 'tc-create-lt',
            name: 'create_living_textbook',
            arguments: {
              title: '宏观通胀与利率',
              discipline: '经济学',
              sections: [
                { sectionId: 'real-rate', title: '名义利率与实际利率', markdown: '费雪方程式。' },
                { sectionId: 'quiz-check', title: '理解自测', markdown: '检验学习成果。' },
              ],
            },
          },
        ],
      },
      {
        toolCalls: [
          {
            id: 'tc-create-lab',
            name: 'create_interactive_lab',
            arguments: {
              sectionId: 'real-rate',
              title: '费雪方程交互器',
              objective: '观察名义利率变化',
              prompt: 'nominal rate slider',
              html: LAB_INITIAL_HTML,
            },
          },
        ],
      },
      { text: '已创建初版活教材和交互式课件。' },

      // Turn 2: iterate lab in-place (isolated subcall)
      {
        toolCalls: [
          {
            id: 'tc-iterate',
            name: 'update_interactive_lab',
            arguments: {
              instruction: '增加通胀率滑块',
              summary: '新增通胀率滑块与实际利率计算',
            },
          },
        ],
      },
      { text: LAB_UPDATED_HTML },
      { text: '已为交互式课件加上通胀率滑块。' },

      // Turn 3: add second lab anchored in another section
      {
        toolCalls: [
          {
            id: 'tc-second-lab',
            name: 'create_interactive_lab',
            arguments: {
              sectionId: 'quiz-check',
              title: '随堂测验小课件',
              objective: '巩固费雪效应计算',
              prompt: 'interactive quiz',
              html: SECOND_LAB_HTML,
            },
          },
        ],
      },
      {
        text: '已在自测章节添加第二个交互式课件。',
      },
    ],
    { defaultAuth: true },
  );

  let sessionId = '';

  beforeAll(async () => {
    await runMigrations(ctx.database);
  });

  afterAll(async () => {
    if (sessionId) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1', [sessionId]);
    }
    await ctx.cleanup();
  });

  it('updates lab in-place without leaking HTML, resets repair count, and supports multi-section labs', async () => {
    const session = (await (
      await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '新学习会话', modelProvider: 'deepseek', modelName: 'r1' }),
      })
    ).json()) as { id: string };
    sessionId = session.id;

    // Turn 1
    const turn1 = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '讲解通胀与实际利率',
        modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
      }),
    });
    await turn1.text();

    const afterTurn1 = SessionDetailResponseSchema.parse(
      await (await ctx.app.request(`/api/sessions/${sessionId}`)).json(),
    );
    const labId = afterTurn1.labs[0]!.id;

    // Simulate 2 prior auto-repairs so we verify in-place update resets repairCount to 0!
    await ctx.database.pool.query('UPDATE interactive_labs SET repair_count = 2 WHERE id = $1', [
      labId,
    ]);

    // Turn 2: iterate lab in-place
    const turn2 = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '给课件增加一个通胀率滑块',
        labId,
        sectionId: 'real-rate',
        modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
      }),
    });
    const turn2Events = parseSseEnvelopes(await turn2.text());
    expect(turn2Events.some((e) => e.payload.type === 'lab_updated')).toBe(true);

    // Later teaching turns must not rebuild full lab HTML into the default history
    const lastTutorReq = ctx.fakeLlm.requests.filter((r) => r.scene === 'tutor').at(-1);
    const lastTutorText = JSON.stringify(lastTutorReq?.context.messages ?? []);
    expect(lastTutorText).not.toContain('Lab HTML initial');
    expect(lastTutorText).not.toContain('Lab HTML updated with inflation slider');
    expect(lastTutorText).not.toContain('Second Section Quiz Lab');
    expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_generate')).toHaveLength(0);

    // Verify in-place update overwrote HTML & reset repairCount
    const labAfterIter = InteractiveLabSchema.parse(
      await (await ctx.app.request(`/api/labs/${labId}`)).json(),
    );
    expect(labAfterIter.repairCount).toBe(0);
    expect(labAfterIter.html).toContain('inflation slider');

    // Turn 3: create second lab anchored in quiz-check section
    const turn3 = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '在理解自测章节再加一个交互测验',
        modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
      }),
    });
    await turn3.text();

    const finalDetail = SessionDetailResponseSchema.parse(
      await (await ctx.app.request(`/api/sessions/${sessionId}`)).json(),
    );
    expect(finalDetail.labs).toHaveLength(2);
    expect(new Set(finalDetail.labs.map((l) => l.sectionId))).toEqual(
      new Set(['quiz-check', 'real-rate']),
    );
  });
});
