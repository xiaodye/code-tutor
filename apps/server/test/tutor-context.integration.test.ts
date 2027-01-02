import { LearningSessionSchema, SessionDetailResponseSchema } from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

function findLast<T>(items: readonly T[], predicate: (item: T) => boolean): T | undefined {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item !== undefined && predicate(item)) return item;
  }
  return undefined;
}

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-context-test',
};

const FIRST_LAW_BODY = '惯性定律摘要\nFIRST_LAW_BODY_INERTIA';
const SECOND_LAW_BODY = '加速度定律摘要\nSECOND_LAW_BODY_F_EQ_MA';
const THIRD_LAW_BODY = '作用与反作用摘要\nTHIRD_LAW_BODY_ACTION_REACTION';
const USER_MESSAGE =
  '关于 third-law 的作用力我有点困惑，也提到 加速度定律 与 作用与反作用，参考 https://example.com/newton 。';

describe('Tutor dynamic context uses explicit workbench state only', () => {
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    const initCtx = createIntegrationTestContext([], { defaultAuth: true });
    await runMigrations(initCtx.database);
    await initCtx.cleanup();
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      const cleanCtx = createIntegrationTestContext([], { defaultAuth: true });
      await cleanCtx.database.pool.query(
        'DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])',
        [createdSessionIds],
      );
      await cleanCtx.cleanup();
    }
  });

  it('keeps explicit current/quoted sections, outline, snapshot and original URL while ignoring title/ID text matches', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-context-lesson',
              name: 'create_living_textbook',
              arguments: {
                title: '牛顿力学三大定律',
                sections: [
                  {
                    sectionId: 'first-law',
                    title: '惯性定律',
                    markdown: FIRST_LAW_BODY,
                  },
                  {
                    sectionId: 'second-law',
                    title: '加速度定律',
                    markdown: SECOND_LAW_BODY,
                  },
                  {
                    sectionId: 'third-law',
                    title: '作用与反作用',
                    markdown: THIRD_LAW_BODY,
                  },
                ],
              },
            },
          ],
        },
        { scene: 'tutor', text: '教材已保存。' },
        { scene: 'tutor', text: '这是基于当前章节、划词与快照的回答。' },
      ],
      { defaultAuth: true },
    );

    try {
      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '上下文简化验证',
          modelProvider: 'deepseek',
          modelName: 'deepseek-chat',
        }),
      });
      const session = LearningSessionSchema.parse(await sessionRes.json());
      createdSessionIds.push(session.id);

      // Turn 1 saves a multi-section lesson
      const turn1Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '讲解牛顿力学三大定律', modelConfig: MODEL_CONFIG }),
      });
      expect(turn1Res.status).toBe(200);
      await turn1Res.text();

      // Turn 2: current section = second-law, quote from first-law, message mentions third-law title & ID + URL
      const turn2Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: USER_MESSAGE,
          sectionId: 'second-law',
          snapshot: { force: 12, mass: 3 },
          selectionQuote: {
            sectionId: 'first-law',
            sectionTitle: '惯性定律',
            excerpt: 'FIRST_QUOTE_TEXT',
            intent: 'ask',
          },
          modelConfig: MODEL_CONFIG,
        }),
      });
      expect(turn2Res.status).toBe(200);
      await turn2Res.text();

      const turn2Request = ctx.fakeLlm.requests.at(-1);
      expect(turn2Request?.scene).toBe('tutor');
      const contextMessages = turn2Request?.context.messages ?? [];
      const lastUser = findLast(contextMessages, (m) => m.role === 'user');
      const injected =
        lastUser && typeof lastUser.content === 'string'
          ? lastUser.content
          : JSON.stringify(lastUser);

      // Explicit current section and quoted section get full text
      expect(injected).toContain('[当前活教材大纲] 《牛顿力学三大定律》');
      expect(injected).toContain('[按需注入章节全文 · second-law 加速度定律]');
      expect(injected).toContain(SECOND_LAW_BODY);
      expect(injected).toContain('[按需注入章节全文 · first-law 惯性定律]');
      expect(injected).toContain(FIRST_LAW_BODY);
      expect(injected).toContain(
        '[用户划词引用 · 惯性定律 (first-law) · 意图=ask] "FIRST_QUOTE_TEXT"',
      );
      // Snapshot stays available
      expect(injected).toContain('[最新交互课件画布快照 syncState] sectionId=second-law');
      expect(injected).toContain('"force":12');

      // The other section is only in the outline; its body was NOT injected from a text match
      expect(injected).toContain('[third-law] 作用与反作用');
      expect(injected).not.toContain('[按需注入章节全文 · third-law');
      expect(injected).not.toContain(THIRD_LAW_BODY);

      // The learner's original URL is in the original message; no extra copy is injected
      expect(injected).toContain(USER_MESSAGE);
      expect(injected).toContain('https://example.com/newton');
      expect(injected).not.toContain('[用户贴入的参考链接]');

      // Dynamic context is never mixed into the persisted user turn
      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      const persistedUserTurn = findLast(
        detail.turns,
        (turn) => turn.role === 'user' && turn.content.startsWith('关于 third-law'),
      );
      expect(persistedUserTurn?.content).toBe(USER_MESSAGE);
      expect(persistedUserTurn?.content).not.toContain('[当前活教材大纲]');
      expect(persistedUserTurn?.content).not.toContain('[用户划词引用');
    } finally {
      await ctx.cleanup();
    }
  });
});
