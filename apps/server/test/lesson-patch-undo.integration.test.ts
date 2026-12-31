import { SessionDetailResponseSchema, type TutorSseEnvelope } from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim().length > 0)
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => Boolean(line))
    .map((line) => JSON.parse(line.slice('data: '.length)) as TutorSseEnvelope);
}

describe('Living textbook partial patch, on-demand context injection, and de-versioning cleanup', () => {
  const ctx = createIntegrationTestContext(
    [
      // Turn 1: create lesson with 2 sections
      {
        chunks: [
          {
            type: 'tool_call',
            id: 'tc-create',
            name: 'create_living_textbook',
            arguments: {
              title: '牛顿力学三大定律',
              discipline: '物理学',
              sections: [
                {
                  sectionId: 'first-law',
                  title: '惯性定律',
                  markdown: '不受外力时物体保持静止或匀速直线运动状态。UNTOUCHED_MARKER',
                },
                {
                  sectionId: 'second-law',
                  title: '加速度定律',
                  markdown: '合外力满足 $F = ma$。',
                },
              ],
              citations: [
                {
                  index: 1,
                  title: 'Principia Summary',
                  url: 'https://example.com/principia',
                  domain: 'example.com',
                },
              ],
            },
          },
          { type: 'done' },
        ],
      },
      {
        chunks: [{ type: 'text_delta', text: '已生成初版力学活教材。' }, { type: 'done' }],
      },
      // Turn 2: patch only second-law in-place and merge citation #2
      {
        chunks: [
          {
            type: 'tool_call',
            id: 'tc-patch',
            name: 'patch_living_textbook',
            arguments: {
              operation: 'append_to_section',
              sectionId: 'second-law',
              markdown: '反例提示：变质量系统（如火箭）需使用动量变化率 $F = dp/dt$ [2]。',
              citations: [
                {
                  index: 2,
                  title: 'Variable Mass Systems',
                  url: 'https://example.com/rocket',
                  domain: 'example.com',
                },
              ],
              summary: '为「加速度定律」补充变质量火箭反例',
            },
          },
          { type: 'done' },
        ],
      },
      {
        chunks: [{ type: 'text_delta', text: '已在第二节补充变质量反例。' }, { type: 'done' }],
      },
    ],
    { defaultAuth: true },
  );

  let sessionId = '';

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
  });

  afterAll(async () => {
    if (sessionId) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1', [sessionId]);
    }
    await ctx.cleanup();
  });

  it('injects outline only for unquoted sections, patches targeted section in-place, and returns 404 on retired lesson version routes', async () => {
    const createSessionRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新学习会话', modelProvider: 'deepseek', modelName: 'r1' }),
    });
    const session = (await createSessionRes.json()) as { id: string };
    sessionId = session.id;

    // Turn 1: create lesson
    const turn1Res = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '讲解牛顿力学三大定律',
        modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
      }),
    });
    expect(turn1Res.status).toBe(200);
    await turn1Res.text();

    // Turn 2: quote second-law -> convertToLlm injects full text for second-law ONLY
    const turn2Res = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '这段在火箭发射时还成立吗？',
        selectionQuote: {
          sectionId: 'second-law',
          sectionTitle: '加速度定律',
          excerpt: '合外力满足 F = ma',
          intent: 'ask',
        },
        modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
      }),
    });
    expect(turn2Res.status).toBe(200);
    const turn2Events = parseSseEnvelopes(await turn2Res.text());
    expect(turn2Events.some((e) => e.payload.type === 'lesson_updated')).toBe(true);
    expect(turn2Events.some((e) => e.payload.type === 'lesson_change_card')).toBe(true);

    // Check context governance in convertToLlm (no version suffix)
    const turn2Req = ctx.fakeLlm.requests[2];
    const injectedText = turn2Req?.messages.map((m) => m.content).join('\n') ?? '';
    expect(injectedText).toContain('[当前活教材大纲]');
    expect(injectedText).toContain('[按需注入章节全文 · second-law 加速度定律]');
    expect(injectedText).not.toContain('[按需注入章节全文 · first-law');
    expect(injectedText).toContain('合外力满足 F = ma');

    // Verify in-place partial patch preserved first-law untouched and merged citation #2
    const rawDetail = (await (
      await ctx.app.request(`/api/sessions/${sessionId}`)
    ).json()) as Record<string, unknown>;
    expect('lessonRevisions' in rawDetail).toBe(false);
    const afterPatch = SessionDetailResponseSchema.parse(rawDetail);
    expect(afterPatch.lesson?.sections[0]?.markdown).toContain('UNTOUCHED_MARKER');
    expect(afterPatch.lesson?.sections[1]?.markdown).toContain('变质量系统');
    expect(afterPatch.lesson?.citations).toHaveLength(2);
    expect('version' in (afterPatch.lesson ?? {})).toBe(false);

    // Retired lesson revision & restore routes must return 404
    const revisionsRes = await ctx.app.request(`/api/sessions/${sessionId}/lesson/revisions`);
    expect(revisionsRes.status).toBe(404);

    const restoreRes = await ctx.app.request(`/api/sessions/${sessionId}/lesson/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(restoreRes.status).toBe(404);
  });

  it('idempotently drops legacy revision/version tables and version columns during ensureSchema', async () => {
    // Simulate a legacy database upgraded from the pre-deversioning release
    await ctx.database.pool.query(`
      ALTER TABLE lesson_documents ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE interactive_labs ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
      CREATE TABLE IF NOT EXISTS lesson_revisions (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
      CREATE TABLE IF NOT EXISTS interactive_lab_versions (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
    `);

    await ensureSchema(ctx.database.pool);

    const tablesRes = await ctx.database.pool.query<{ table_name: string }>(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('lesson_revisions', 'interactive_lab_versions')
    `);
    expect(tablesRes.rows).toHaveLength(0);

    const colsRes = await ctx.database.pool.query<{ table_name: string; column_name: string }>(`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('lesson_documents', 'interactive_labs')
        AND column_name = 'version'
    `);
    expect(colsRes.rows).toHaveLength(0);
  });
});
