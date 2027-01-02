import {
  LearningSessionSchema,
  SessionDetailResponseSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-create-test',
};

const VALID_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8" /><style>.plot { color: #ff6b6b; }</style></head>
<body>
  <div id="app" class="plot">Validated Main-Agent Lab Ready</div>
  <script>const count = 1 + 2; document.getElementById('app').dataset.count = String(count);</script>
</body>
</html>`;

const SYNTAX_ERROR_HTML = `<!DOCTYPE html>
<html>
<body>
  <div id="broken">Syntax Error Candidate</div>
  <script>function broken( { return 42; }</script>
</body>
</html>`;

const TRUNCATED_HTML = `<!DOCTYPE html><html><body><div id="truncated">Truncated Candidate</div><script>const x = 1;`;

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim().length > 0)
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => Boolean(line))
    .map((line) => JSON.parse(line.slice('data: '.length)) as TutorSseEnvelope);
}

const createdSessionIds: string[] = [];

async function createSession(ctx: ReturnType<typeof createIntegrationTestContext>, title: string) {
  const res = await ctx.app.request('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, modelProvider: 'deepseek', modelName: 'deepseek-chat' }),
  });
  const session = LearningSessionSchema.parse(await res.json());
  createdSessionIds.push(session.id);
  return session;
}

async function postTurn(
  ctx: ReturnType<typeof createIntegrationTestContext>,
  sessionId: string,
  message: string,
) {
  const res = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, modelConfig: MODEL_CONFIG }),
  });
  expect(res.status).toBe(200);
  return parseSseEnvelopes(await res.text());
}

describe('Main agent direct interactive lab creation', () => {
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

  it('shows the rejected candidate and diagnostics in the same turn, then persists only the corrected retry', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-invalid',
              name: 'create_interactive_lab',
              arguments: {
                title: '边界可视化',
                objective: '观察 mid 指针',
                html: SYNTAX_ERROR_HTML,
              },
            },
          ],
        },
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-valid',
              name: 'create_interactive_lab',
              arguments: {
                title: '边界可视化',
                objective: '观察 mid 指针',
                html: VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '已创建边界可视化课件。' },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '主 Agent 创建重试');
      const events = await postTurn(ctx, session.id, '创建一个边界可视化实验');

      const generated = events.filter((e) => e.payload.type === 'lab_generated');
      expect(generated).toHaveLength(1);
      if (generated[0]?.payload.type !== 'lab_generated') throw new Error('missing lab');
      expect(generated[0].payload.lab.status).toBe('ready');
      expect(generated[0].payload.lab.html).toContain('Validated Main-Agent Lab Ready');
      expect(events.filter((e) => e.payload.type === 'tool_end')).toHaveLength(2);
      const failedToolEnd = events.find((e) => e.payload.type === 'tool_end' && e.payload.isError);
      expect(failedToolEnd).toBeTruthy();

      const tutorCalls = ctx.fakeLlm.requests.filter((r) => r.scene === 'tutor');
      expect(tutorCalls).toHaveLength(3);
      expect(ctx.fakeLlm.requests.filter((r) => r.scene !== 'tutor')).toHaveLength(0);
      // 第二次请求属于同一主 Agent 回合，能看到刚提交的候选 HTML 与诊断
      const retryContext = JSON.stringify(tutorCalls[1]?.context.messages ?? []);
      expect(retryContext).toContain('Syntax Error Candidate');
      expect(retryContext).toContain('JavaScript 语法错误');
      // 成功路径的工具结果不重复返回完整 HTML
      const successfulToolResult = (tutorCalls[2]?.context.messages ?? []).filter(
        (m) => m.role === 'toolResult' && !m.isError,
      );
      expect(successfulToolResult.length).toBeGreaterThan(0);
      expect(JSON.stringify(successfulToolResult)).not.toContain('Validated Main-Agent Lab Ready');

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.labs[0]?.sectionId).toBe('lab');
      expect(detail.labs[0]?.html).toContain('Validated Main-Agent Lab Ready');
    } finally {
      await ctx.cleanup();
    }
  });

  it('publishes no lab event and explains failure when the candidate is truncated and never corrected', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-truncated',
              name: 'create_interactive_lab',
              arguments: {
                title: '截断候选',
                objective: '验证截断失败',
                html: TRUNCATED_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '候选 HTML 不完整，未发布课件。请允许我重新生成完整候选。' },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '截断候选');
      const events = await postTurn(ctx, session.id, '做一个实验');

      expect(events.some((e) => e.payload.type === 'lab_generated')).toBe(false);
      const completed = events.find((e) => e.payload.type === 'turn_completed');
      expect(completed).toBeTruthy();
      if (completed?.payload.type === 'turn_completed') {
        expect(completed.payload.text).toContain('未发布课件');
      }
      const secondContext = JSON.stringify(ctx.fakeLlm.requests[1]?.context.messages ?? []);
      expect(secondContext).toContain('截断候选');

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(0);
    } finally {
      await ctx.cleanup();
    }
  });

  it('updates only the textbook on a textbook-only turn, then shows the chapter lab entry after an explicit create call', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-lesson',
              name: 'create_living_textbook',
              arguments: {
                title: '快速排序分区直觉',
                sections: [
                  { sectionId: 'partition', title: '双指针分区', markdown: 'Lomuto 分区。' },
                ],
              },
            },
          ],
        },
        { scene: 'tutor', text: '先读这一节。' },
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-lab',
              name: 'create_interactive_lab',
              arguments: {
                sectionId: 'partition',
                title: '分区步进器',
                objective: '观察基准元素归位',
                html: VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '已在章节中加上实验入口。' },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '教材与课件独立事件');
      const turn1 = await postTurn(ctx, session.id, '讲解快排分区');
      expect(turn1.some((e) => e.payload.type === 'lesson_updated')).toBe(true);
      expect(turn1.some((e) => e.payload.type === 'lab_generated')).toBe(false);

      let detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(0);

      const turn2 = await postTurn(ctx, session.id, '给这一节加个实验');
      expect(turn2.some((e) => e.payload.type === 'lab_generated')).toBe(true);
      expect(turn2.some((e) => e.payload.type === 'lesson_updated')).toBe(false);

      detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.sectionId).toBe('partition');
      expect(detail.labs[0]?.status).toBe('ready');
    } finally {
      await ctx.cleanup();
    }
  });

  it('rejects missing or other-session anchors without creating a lab, and accepts the saved section afterwards', async () => {
    const ctx = createIntegrationTestContext(
      [
        // Session A turn 1: save textbook only
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-lesson-a',
              name: 'create_living_textbook',
              arguments: {
                title: '会话 A 教材',
                sections: [{ sectionId: 'only-a', title: '唯一章节', markdown: '内容' }],
              },
            },
          ],
        },
        { scene: 'tutor', text: '教材已保存。' },
        // Session A turn 2: anchor does not exist
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-missing-anchor',
              name: 'create_interactive_lab',
              arguments: {
                sectionId: 'missing-section',
                title: '无效锚点课件',
                objective: '应失败',
                html: VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '目标章节不存在，未创建课件。' },
        // Session B turn 1: section only exists in session A
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-cross-anchor',
              name: 'create_interactive_lab',
              arguments: {
                sectionId: 'only-a',
                title: '跨会话锚点课件',
                objective: '应失败',
                html: VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '该章节不属于当前会话，未创建课件。' },
        // Session A turn 3: valid anchor
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-valid-anchor',
              name: 'create_interactive_lab',
              arguments: {
                sectionId: 'only-a',
                title: '合法锚点课件',
                objective: '应成功',
                html: VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '课件已创建。' },
      ],
      { defaultAuth: true },
    );

    try {
      const sessionA = await createSession(ctx, '会话 A');
      const sessionB = await createSession(ctx, '会话 B');

      await postTurn(ctx, sessionA.id, '写教材');
      const failedA = await postTurn(ctx, sessionA.id, '挂到不存在的章节');
      expect(failedA.some((e) => e.payload.type === 'lab_generated')).toBe(false);

      const failedB = await postTurn(ctx, sessionB.id, '挂到会话 A 的章节');
      expect(failedB.some((e) => e.payload.type === 'lab_generated')).toBe(false);
      const detailB = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${sessionB.id}`)).json(),
      );
      expect(detailB.labs).toHaveLength(0);

      const okA = await postTurn(ctx, sessionA.id, '挂到已保存章节');
      expect(okA.some((e) => e.payload.type === 'lab_generated')).toBe(true);
      const detailA = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${sessionA.id}`)).json(),
      );
      expect(detailA.labs).toHaveLength(1);
      expect(detailA.labs[0]?.sectionId).toBe('only-a');
    } finally {
      await ctx.cleanup();
    }
  });

  it('creates independent labs without an anchor and restores them after refresh', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-independent',
              name: 'create_interactive_lab',
              arguments: {
                title: '独立实验',
                objective: '自由探索',
                html: VALID_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '已创建独立课件。' },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '独立课件');
      const events = await postTurn(ctx, session.id, '给我一个独立实验');
      expect(events.some((e) => e.payload.type === 'lab_generated')).toBe(true);
      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.sectionId).toBe('lab');
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.session.activeLabId).toBe(detail.labs[0]?.id);
    } finally {
      await ctx.cleanup();
    }
  });

  it('accepts custom CSS colors and gradients on the main-agent creation path', async () => {
    const richHtml = `<!DOCTYPE html>
<html>
<head>
  <style>
    body { background: #000000; color: #ffffff; }
    .viz-series-a { color: #ff4757; background: linear-gradient(135deg, #6366f1, #ec4899); }
    .viz-series-b { stroke: #2ed573; }
  </style>
</head>
<body>
  <div class="ct-app"><div class="ct-card viz-series-a">Multi-series visualization</div></div>
</body>
</html>`;
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-create-gradient',
              name: 'create_interactive_lab',
              arguments: {
                title: '自定义配色课件',
                objective: '验证校验不拦截颜色与渐变',
                html: richHtml,
              },
            },
          ],
        },
        { scene: 'tutor', text: '已创建自定义配色课件。' },
      ],
      { defaultAuth: true },
    );
    try {
      const session = await createSession(ctx, '自定义配色课件');
      const events = await postTurn(ctx, session.id, '创建一个自定义配色的课件');
      expect(events.some((e) => e.payload.type === 'lab_generated')).toBe(true);
      expect(events.some((e) => e.payload.type === 'tool_end' && e.payload.isError)).toBe(false);
      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.labs[0]?.html).toContain('linear-gradient(135deg, #6366f1, #ec4899)');
    } finally {
      await ctx.cleanup();
    }
  });
});
