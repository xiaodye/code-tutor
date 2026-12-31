import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SessionDetailResponseSchema, type TutorSseEnvelope } from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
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

describe('Living textbook primary flow: research -> streaming lesson -> async lab -> replay & abort', () => {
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

  it('streams living textbook first, emits lab placeholder, generates lab HTML in isolated subcall, persists change cards, and replays via Last-Event-ID', async () => {
    const ctx = createIntegrationTestContext(
      [
        // Step 1: agent calls web_search
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-search',
              name: 'web_search',
              arguments: { query: '复利 72 法则' },
            },
            { type: 'done' },
          ],
        },
        // Step 2: agent calls create_living_textbook with an anchored core lab
        {
          chunks: [
            {
              type: 'tool_call',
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
                lab: {
                  sectionId: 'rule-of-72',
                  title: '复利增长交互曲线',
                  objective: '拖动年利率滑块对比单利与复利曲线差异',
                  prompt: '使用 Chart.js 绘制单利与复利增长曲线，支持调节年利率与年限。',
                },
              },
            },
            { type: 'done' },
          ],
        },
        // Step 3: isolated pi-ai subcall returns HTML for placeholder lab
        {
          chunks: [{ type: 'text_delta', text: GENERATED_LAB_HTML }, { type: 'done' }],
        },
        // Step 4: main tutor replies with concise 2-sentence conversational guidance
        {
          chunks: [
            {
              type: 'text_delta',
              text: '我已在右侧为你整理好《复利与 72 法则》活教材，并正在准备配套交互曲线。先读第一小节，猜猜年利率 8% 大约几年翻倍？',
            },
            { type: 'usage', inputTokens: 120, outputTokens: 42 },
            { type: 'done' },
          ],
        },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true, requestTimeoutMs: 2_000 },
      },
    );

    try {
      await ensureSchema(ctx.database.pool);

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

      // Verify progressive order: research -> lesson stream -> lesson updated -> placeholder -> lab ready -> completed
      expect(types).toContain('research_step');
      expect(types).toContain('lesson_stream_delta');
      expect(types).toContain('lesson_updated');
      expect(types).toContain('lab_placeholder_created');
      expect(types).toContain('lab_generated');
      expect(types).toContain('lesson_change_card');
      expect(types.indexOf('lesson_updated')).toBeLessThan(
        types.indexOf('lab_placeholder_created'),
      );
      expect(types.indexOf('lab_placeholder_created')).toBeLessThan(types.indexOf('lab_generated'));

      // Verify architectural invariant: full HTML NEVER enters main tutor LLM requests!
      const tutorRequests = ctx.fakeLlm.requests.filter((r) => r.purpose !== 'lab_generate');
      for (const req of tutorRequests) {
        const serialized = JSON.stringify(req.messages);
        expect(serialized).not.toContain('Compound Interest Lab v1');
        expect(serialized).not.toContain('<!doctype html>');
      }

      // Verify Last-Event-ID replay retrieves remaining events cleanly
      const midEvent = events.find((e) => e.payload.type === 'lesson_updated')!;
      const replayRes = await ctx.app.request(`/api/turns/${turnId}/stream`, {
        headers: { 'Last-Event-ID': midEvent.id },
      });
      expect(replayRes.status).toBe(200);
      const replayed = parseSseEnvelopes(await replayRes.text());
      expect(replayed.some((e) => e.payload.type === 'lab_placeholder_created')).toBe(true);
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

  it('pushes lesson_stream_delta during tool-argument streaming (before tool execution) and records per-step ledger scenes', async () => {
    const fullArgs = JSON.stringify({
      title: '布朗运动入门',
      discipline: '物理学',
      sections: [
        { sectionId: 'random-walk', title: '随机游走', markdown: 'AAAA-first-section-body' },
        { sectionId: 'diffusion', title: '扩散方程', markdown: 'BBBB-second-section-body' },
      ],
    });
    // Split args JSON into small fragments to emulate provider streaming
    const fragments: string[] = [];
    for (let i = 0; i < fullArgs.length; i += 12) fragments.push(fullArgs.slice(i, i + 12));

    const ctx = createIntegrationTestContext(
      [
        {
          delayMs: 3,
          chunks: [
            ...fragments.map((argsDelta) => ({
              type: 'tool_call_delta' as const,
              id: 'tc-stream',
              name: 'create_living_textbook',
              argsDelta,
            })),
            { type: 'usage', inputTokens: 300, outputTokens: 700 },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            { type: 'text_delta', text: '先读第一节。' },
            { type: 'usage', inputTokens: 50, outputTokens: 10 },
            { type: 'done' },
          ],
        },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true },
      },
    );

    try {
      await ensureSchema(ctx.database.pool);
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
          message: '讲讲布朗运动',
          modelConfig: { provider: 'deepseek', model: 'r1', apiKey: 'sk-fake' },
        }),
      });
      const turnId = turnRes.headers.get('X-Turn-Id')!;
      const events = parseSseEnvelopes(await turnRes.text());
      const types = events.map((e) => e.payload.type);

      const deltaIdxs = types.flatMap((t, i) => (t === 'lesson_stream_delta' ? [i] : []));
      // Multiple incremental deltas, and the first arrives before the tool even starts executing
      expect(deltaIdxs.length).toBeGreaterThan(3);
      expect(deltaIdxs[0]!).toBeLessThan(types.indexOf('tool_start'));

      // Concatenated markdown deltas per section reconstruct the final text exactly (no duplication)
      const rebuilt = new Map<string, string>();
      for (const e of events) {
        if (e.payload.type !== 'lesson_stream_delta') continue;
        const d = e.payload.delta;
        if (d.sectionId && d.markdownDelta !== undefined) {
          rebuilt.set(d.sectionId, (rebuilt.get(d.sectionId) ?? '') + d.markdownDelta);
        }
      }
      expect(rebuilt.get('random-walk')).toBe('AAAA-first-section-body');
      expect(rebuilt.get('diffusion')).toBe('BBBB-second-section-body');

      // Ledger records every reasoning step with its own scene attribution
      const ledgerRows = await ctx.database.pool.query(
        'SELECT scene, input_tokens, output_tokens FROM token_usage_ledger WHERE turn_id = $1 ORDER BY scene',
        [turnId],
      );
      const byScene = Object.fromEntries(
        ledgerRows.rows.map((r: { scene: string; input_tokens: number; output_tokens: number }) => [
          r.scene,
          r.input_tokens + r.output_tokens,
        ]),
      );
      expect(byScene.lesson_create).toBe(1000);
      expect(byScene.tutor).toBe(60);
    } finally {
      await ctx.cleanup();
    }
  });

  it('preserves already-persisted living textbook when turn is aborted during background lab generation', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-lesson-abort',
              name: 'create_living_textbook',
              arguments: {
                title: '可中断活教材示例',
                sections: [
                  {
                    sectionId: 'sec-1',
                    title: '核心概念',
                    markdown: '即使后续实验生成被中止，这一节也必须完整保留。',
                  },
                ],
                lab: {
                  sectionId: 'sec-1',
                  title: '慢速实验',
                  objective: '验证中断级联',
                  prompt: 'slow lab',
                },
              },
            },
            { type: 'done' },
          ],
        },
        // Slow isolated subcall that gets aborted
        {
          delayMs: 250,
          chunks: [
            { type: 'text_delta', text: '<html><body>too slow</body></html>' },
            { type: 'done' },
          ],
        },
        {
          delayMs: 250,
          chunks: [{ type: 'text_delta', text: 'should not finish' }, { type: 'done' }],
        },
      ],
      {
        defaultAuth: true,
        searxngBaseUrl: stubBaseUrl,
        researchOptions: { allowLoopbackForTests: true },
      },
    );

    try {
      await ensureSchema(ctx.database.pool);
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
      // Aborting while background lab is pending must persist `aborted`, never `completed`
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
