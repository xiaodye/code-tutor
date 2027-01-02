import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SessionDetailResponseSchema, type TutorSseEnvelope } from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  const blocks = raw.split('\n\n').filter((b) => b.trim().length > 0);
  const events: TutorSseEnvelope[] = [];
  for (const block of blocks) {
    const dataLine = block.split('\n').find((line) => line.startsWith('data: '));
    if (dataLine) {
      events.push(JSON.parse(dataLine.slice('data: '.length)) as TutorSseEnvelope);
    }
  }
  return events;
}

const GENERATED_LAB_HTML = `<!doctype html><html><body><div id="lab-root">Compound Interest Lab v1</div><script>window.TutorBridge?.syncState({rate:0.05},'init');</script></body></html>`;

describe('Living textbook primary flow: research -> saved lesson batches -> anchored lab -> replay & abort', () => {
  let stubServer: Server;
  let stubBaseUrl: string;
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    stubServer = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (url.pathname === '/search') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            results: [
              {
                title: 'Rule of 72 Overview',
                url: `${stubBaseUrl}/rule72`,
                content: 'Doubling time approximation for compound interest.',
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => stubServer.listen(0, '127.0.0.1', resolve));
    const addr = stubServer.address() as AddressInfo;
    stubBaseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => stubServer.close(() => resolve()));
  });

  it('saves living textbook first, then creates anchored lab via explicit main-agent tool call, persists change cards, and replays via Last-Event-ID', async () => {
    const ctx = createIntegrationTestContext(
      [
        // Step 1: agent calls web_search
        {
          toolCalls: [
            {
              id: 'tc-search',
              name: 'web_search',
              arguments: { query: '复利 72 法则' },
            },
          ],
        },
        // Step 2: agent calls create_living_textbook with an anchored core lab
        {
          toolCalls: [
            {
              id: 'tc-lesson',
              name: 'create_living_textbook',
              arguments: {
                title: '复利与 72 法则',
                subtitle: '从指数增长直觉到通胀折现',
                discipline: '金融与经济学',
                sections: [
                  {
                    sectionId: 'exponential-intuition',
                    title: '指数增长的直觉',
                    level: 2,
                    markdown: '本金按年利率 $r$ 复利增长时，终值为 $FV = P(1+r)^t$ [1]。',
                  },
                  {
                    sectionId: 'rule-of-72',
                    title: '72 法则与动态实验',
                    level: 2,
                    markdown: '翻倍时间近似满足 $t \\approx 72 / (100r)$ [1]。',
                  },
                ],
                citations: [
                  {
                    index: 1,
                    title: 'Rule of 72 Overview',
                    url: `${stubBaseUrl}/rule72`,
                    domain: '127.0.0.1',
                  },
                ],
              },
            },
          ],
        },
        // Step 3: after the lesson is saved, the main agent explicitly submits the anchored lab HTML
        {
          toolCalls: [
            {
              id: 'tc-lab',
              name: 'create_interactive_lab',
              arguments: {
                sectionId: 'rule-of-72',
                title: '复利增长交互曲线',
                objective: '拖动年利率滑块对比单利与复利曲线差异',
                prompt: '使用 Chart.js 绘制单利与复利增长曲线，支持调节年利率与年限。',
                html: GENERATED_LAB_HTML,
              },
            },
          ],
        },
        // Step 4: main tutor replies with concise 2-sentence conversational guidance
        {
          text: '我已在右侧为你整理好《复利与 72 法则》活教材，并放好了配套交互曲线。先读第一小节，猜猜年利率 8% 大约几年翻倍？',
          usage: { input: 120, output: 42 },
        },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true, requestTimeoutMs: 2_000 },
      },
    );

    try {
      await runMigrations(ctx.database);

      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '新学习会话',
          modelProvider: 'deepseek',
          modelName: 'deepseek-reasoner',
        }),
      });
      const session = (await sessionRes.json()) as { id: string };
      createdSessionIds.push(session.id);

      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '帮我彻底理解复利与 72 法则',
          modelConfig: {
            provider: 'deepseek',
            model: 'deepseek-reasoner',
            apiKey: 'sk-test-fake',
          },
        }),
      });
      expect(turnRes.status).toBe(200);
      const turnId = turnRes.headers.get('X-Turn-Id')!;
      const events = parseSseEnvelopes(await turnRes.text());
      const types = events.map((e) => e.payload.type);

      // Verify save-based order: research -> lesson updated -> lab ready -> completed (no partial lesson stream)
      expect(types).toContain('research_step');
      expect(types).toContain('lesson_updated');
      expect(types).not.toContain('lesson_stream_delta');
      expect(types).toContain('lab_generated');
      expect(types).toContain('lesson_change_card');
      expect(types).not.toContain('lab_placeholder_created');
      expect(types.indexOf('lesson_updated')).toBeLessThan(types.indexOf('lab_generated'));

      // The successful tool result must not echo full HTML back to the model
      const labResultMessages = (ctx.fakeLlm.requests.at(-1)?.context.messages ?? []).filter(
        (m) => m.role === 'toolResult' && m.toolName === 'create_interactive_lab',
      );
      expect(JSON.stringify(labResultMessages)).not.toContain('Compound Interest Lab v1');
      expect(JSON.stringify(labResultMessages)).toContain('rule-of-72');
      // Only the main tutor loop is used; no independent lab generation subcall
      expect(ctx.fakeLlm.requests.every((r) => r.scene === 'tutor')).toBe(true);

      // Verify Last-Event-ID replay retrieves remaining events cleanly
      const midEvent = events.find((e) => e.payload.type === 'lesson_updated')!;
      const replayRes = await ctx.app.request(`/api/turns/${turnId}/stream`, {
        headers: { 'Last-Event-ID': midEvent.id },
      });
      expect(replayRes.status).toBe(200);
      const replayed = parseSseEnvelopes(await replayRes.text());
      expect(replayed.some((e) => e.payload.type === 'lab_generated')).toBe(true);

      // Verify full persistence via GET /api/sessions/:id
      const detailRes = await ctx.app.request(`/api/sessions/${session.id}`);
      const detail = SessionDetailResponseSchema.parse(await detailRes.json());
      expect(detail.lesson?.title).toBe('复利与 72 法则');
      expect(detail.lesson?.sections).toHaveLength(2);
      expect(detail.lesson?.citations).toHaveLength(1);
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.sectionId).toBe('rule-of-72');
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.labs[0]?.html).toContain('Compound Interest Lab v1');
      const assistantTurn = detail.turns.find((t) => t.role === 'assistant');
      expect(assistantTurn?.changeCards.length).toBe(2);
    } finally {
      if (createdSessionIds.length > 0) {
        await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
          createdSessionIds,
        ]);
      }
      await ctx.cleanup();
    }
  });

  it('publishes a second complete chapter batch only on save while keeping earlier sections and citations', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          toolCalls: [
            {
              id: 'tc-batch-1',
              name: 'create_living_textbook',
              arguments: {
                title: '布朗运动入门',
                discipline: '物理学',
                sections: [
                  {
                    sectionId: 'random-walk',
                    title: '随机游走',
                    markdown: 'FIRST_BATCH_FULL_BODY',
                  },
                ],
                citations: [
                  {
                    index: 1,
                    title: 'Brownian Motion Overview',
                    url: 'https://example.com/brownian',
                    domain: 'example.com',
                  },
                ],
              },
            },
          ],
        },
        { text: '第一批章节已保存，可以开始阅读。' },
        {
          toolCalls: [
            {
              id: 'tc-batch-2',
              name: 'patch_living_textbook',
              arguments: {
                operation: 'insert_section',
                sectionId: 'diffusion',
                afterSectionId: 'random-walk',
                title: '扩散方程',
                markdown: 'SECOND_BATCH_FULL_BODY',
                summary: '追加第二批章节',
              },
            },
          ],
        },
        { text: '第二批章节已保存。' },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true },
      },
    );

    try {
      await runMigrations(ctx.database);
      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '新学习会话', modelProvider: 'deepseek', modelName: 'r1' }),
      });
      const session = (await sessionRes.json()) as { id: string };
      createdSessionIds.push(session.id);

      const turn1Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '先写第一批章节',
          modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
        }),
      });
      const turn1Id = turn1Res.headers.get('X-Turn-Id')!;
      const turn1Events = parseSseEnvelopes(await turn1Res.text());
      expect(turn1Events.map((e) => e.payload.type)).not.toContain('lesson_stream_delta');
      expect(turn1Events.some((e) => e.payload.type === 'lesson_updated')).toBe(true);
      // Replay from an earlier event recovers the saved lesson through the lesson_updated result
      const replayRes = await ctx.app.request(`/api/turns/${turn1Id}/stream`, {
        headers: { 'Last-Event-ID': turn1Events[0]!.id },
      });
      const replayed = parseSseEnvelopes(await replayRes.text());
      const replayedLesson = replayed.find((e) => e.payload.type === 'lesson_updated');
      expect(replayedLesson?.payload.type).toBe('lesson_updated');
      if (replayedLesson?.payload.type === 'lesson_updated') {
        expect(replayedLesson.payload.lesson.sections.map((section) => section.sectionId)).toEqual([
          'random-walk',
        ]);
      }

      const afterTurn1 = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(afterTurn1.lesson?.sections.map((section) => section.sectionId)).toEqual([
        'random-walk',
      ]);
      expect(afterTurn1.lesson?.sections[0]?.markdown).toContain('FIRST_BATCH_FULL_BODY');

      const turn2Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '继续写第二批章节',
          modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
        }),
      });
      const turn2Events = parseSseEnvelopes(await turn2Res.text());
      expect(turn2Events.map((e) => e.payload.type)).not.toContain('lesson_stream_delta');
      expect(turn2Events.some((e) => e.payload.type === 'lesson_updated')).toBe(true);

      const afterTurn2 = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(afterTurn2.lesson?.sections.map((section) => section.sectionId)).toEqual([
        'random-walk',
        'diffusion',
      ]);
      expect(afterTurn2.lesson?.sections[0]?.markdown).toContain('FIRST_BATCH_FULL_BODY');
      expect(afterTurn2.lesson?.sections[1]?.markdown).toContain('SECOND_BATCH_FULL_BODY');
      expect(afterTurn2.lesson?.citations).toHaveLength(1);
      expect(afterTurn2.lesson?.citations[0]?.title).toBe('Brownian Motion Overview');
    } finally {
      await ctx.cleanup();
    }
  });

  it('keeps only saved sections when the second batch is aborted while its tool arguments are still streaming', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          toolCalls: [
            {
              id: 'tc-abort-batch-1',
              name: 'create_living_textbook',
              arguments: {
                title: '可中断分批教材',
                sections: [
                  {
                    sectionId: 'saved-first',
                    title: '已保存的第一批',
                    markdown: 'SAVED_FIRST_BATCH_BODY',
                  },
                ],
              },
            },
          ],
        },
        { text: '第一批章节已保存。' },
        {
          deltaDelayMs: 30,
          toolCalls: [
            {
              id: 'tc-abort-batch-2',
              name: 'patch_living_textbook',
              arguments: {
                operation: 'insert_section',
                sectionId: 'unsaved-second',
                afterSectionId: 'saved-first',
                title: '未保存的第二批',
                markdown: 'UNSAVED_SECOND_BATCH_BODY',
                summary: '第二批尚未完成',
              },
              argumentChunkSize: 3,
            },
          ],
        },
        { text: '第二批不应完成。' },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true },
      },
    );

    try {
      await runMigrations(ctx.database);
      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '新学习会话', modelProvider: 'deepseek', modelName: 'r1' }),
      });
      const session = (await sessionRes.json()) as { id: string };
      createdSessionIds.push(session.id);

      const turn1Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '先写第一批章节',
          modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
        }),
      });
      await turn1Res.text();

      const turn2Res = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '继续写第二批章节',
          modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
        }),
      });
      const turnId = turn2Res.headers.get('X-Turn-Id')!;

      // Wait until the second turn's model stream has started, then abort while arguments are still streaming
      const expectedRequests = ctx.fakeLlm.requests.length + 1;
      const waitDeadline = Date.now() + 2_000;
      while (ctx.fakeLlm.requests.length < expectedRequests && Date.now() < waitDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await new Promise((resolve) => setTimeout(resolve, 60));
      const abortRes = await ctx.app.request(`/api/turns/${turnId}/abort`, { method: 'POST' });
      expect(abortRes.status).toBe(200);
      const events = parseSseEnvelopes(await turn2Res.text());
      expect(events.map((e) => e.payload.type)).not.toContain('lesson_stream_delta');
      expect(events.some((e) => e.payload.type === 'lesson_updated')).toBe(false);
      expect(events.some((e) => e.payload.type === 'turn_aborted')).toBe(true);

      // Saved first batch remains readable and survives a fresh load
      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.lesson?.sections.map((section) => section.sectionId)).toEqual(['saved-first']);
      expect(detail.lesson?.sections[0]?.markdown).toContain('SAVED_FIRST_BATCH_BODY');
      expect(JSON.stringify(detail.lesson)).not.toContain('UNSAVED_SECOND_BATCH_BODY');
      const assistantTurn = detail.turns.find((turn) => turn.id === turnId);
      expect(assistantTurn?.status).toBe('aborted');
    } finally {
      await ctx.cleanup();
    }
  });

  it('preserves already-persisted living textbook when turn is aborted while the model is still replying', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          toolCalls: [
            {
              id: 'tc-lesson-abort',
              name: 'create_living_textbook',
              arguments: {
                title: '可中断活教材示例',
                sections: [
                  {
                    sectionId: 'sec-1',
                    title: '核心概念',
                    markdown: '即使后续回复被中止，这一节也必须完整保留。',
                  },
                ],
              },
            },
          ],
        },
        // Slow follow-up model reply that gets aborted after the lesson was saved
        {
          delayMs: 250,
          text: 'should not finish',
        },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true },
      },
    );

    try {
      await runMigrations(ctx.database);
      const sessionRes = await ctx.app.request('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '新学习会话', modelProvider: 'deepseek', modelName: 'r1' }),
      });
      const session = (await sessionRes.json()) as { id: string };
      createdSessionIds.push(session.id);

      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '生成一篇教材然后我中途停止',
          modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
        }),
      });
      const turnId = turnRes.headers.get('X-Turn-Id')!;

      // Wait briefly until lesson is persisted, then abort
      await new Promise((r) => setTimeout(r, 80));
      const abortRes = await ctx.app.request(`/api/turns/${turnId}/abort`, { method: 'POST' });
      expect(abortRes.status).toBe(200);
      await turnRes.text();

      const detailRes = await ctx.app.request(`/api/sessions/${session.id}`);
      const detail = SessionDetailResponseSchema.parse(await detailRes.json());
      expect(detail.lesson?.title).toBe('可中断活教材示例');
      expect(detail.lesson?.sections[0]?.markdown).toContain('必须完整保留');
      // Aborting mid-turn must persist `aborted`, never `completed`
      const assistantTurn = detail.turns.find((t) => t.id === turnId);
      expect(assistantTurn?.status).toBe('aborted');
    } finally {
      if (createdSessionIds.length > 0) {
        await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
          createdSessionIds,
        ]);
      }
      await ctx.cleanup();
    }
  });
});
