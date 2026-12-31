import {
  HealLabResultSchema,
  InteractiveLabSchema,
  LearningSessionSchema,
  SessionDetailResponseSchema,
  TokenLedgerResponseSchema,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { createIntegrationTestContext } from './harness.js';

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-validation-test',
};

const VALID_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <style>
    .plot { color: #ff6b6b; background: linear-gradient(90deg, #2563eb, #10b981); }
  </style>
</head>
<body>
  <div id="app" class="plot">Validated Interactive Lab Ready</div>
  <script>
    const count = 1 + 2;
    document.getElementById('app').dataset.count = String(count);
  </script>
</body>
</html>`;

const UPDATED_VALID_HTML = `<!DOCTYPE html>
<html>
<body>
  <div id="app">Updated Valid Lab</div>
  <script>console.log('updated ok');</script>
</body>
</html>`;

describe('Issue 04: Lab HTML strict validation, 1x targeted retry, failure guard & regenerate loop', () => {
  const createdSessionIds: string[] = [];

  async function createSession(
    ctx: ReturnType<typeof createIntegrationTestContext>,
    title: string,
  ) {
    const res = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, modelProvider: 'deepseek', modelName: 'deepseek-chat' }),
    });
    const session = LearningSessionSchema.parse(await res.json());
    createdSessionIds.push(session.id);
    return session;
  }

  beforeAll(async () => {
    const initCtx = createIntegrationTestContext([], { defaultAuth: true });
    await ensureSchema(initCtx.database.pool);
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

  it('rejects Chinese chatter + unclosed fence on first attempt, auto-retries once with error list, records ledger, and succeeds', async () => {
    const ctx = createIntegrationTestContext(
      [
        // Tutor requests create_living_textbook with lab placeholder
        {
          matchPurpose: 'tutor',
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-lt-chatter',
              name: 'create_living_textbook',
              arguments: {
                title: '快速排序分区直觉',
                sections: [
                  { sectionId: 'partition', title: '双指针分区', markdown: 'Lomuto 分区。' },
                ],
                lab: {
                  sectionId: 'partition',
                  title: '快排分区步进器',
                  objective: '观察基准元素归位',
                  prompt: 'partition stepper',
                },
              },
            },
            { type: 'done' },
          ],
        },
        // Lab attempt 1: leading Chinese chatter + unclosed fence -> must be rejected
        {
          matchPurpose: 'lab_generate',
          chunks: [
            {
              type: 'text_delta',
              text: '好的，我为你编写了如下交互式课件：\n```html\n<!DOCTYPE html><html><body><div>Broken',
            },
            { type: 'usage', inputTokens: 100, outputTokens: 50 },
            { type: 'done' },
          ],
        },
        // Lab attempt 2 (targeted retry): valid complete HTML with custom visualization colors
        {
          matchPurpose: 'lab_generate',
          chunks: [
            { type: 'text_delta', text: VALID_LAB_HTML },
            { type: 'usage', inputTokens: 120, outputTokens: 80 },
            { type: 'done' },
          ],
        },
        // Tutor follow-up
        {
          matchPurpose: 'tutor',
          chunks: [{ type: 'text_delta', text: '已生成活教材和快排课件。' }, { type: 'done' }],
        },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '中文废话重试测试');
      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '讲讲快排分区', modelConfig: MODEL_CONFIG }),
      });
      expect(turnRes.status).toBe(200);
      await turnRes.text();

      const labCalls = ctx.fakeLlm.requests.filter((r) => r.purpose === 'lab_generate');
      expect(labCalls).toHaveLength(2);
      // Verify the targeted retry prompt passed concrete validation failure reasons back to model
      const retryPrompt = labCalls[1]?.messages.map((m) => m.content).join('\n') ?? '';
      expect(retryPrompt).toContain('未通过 HTML 强校验');
      expect(retryPrompt).toContain('代码围栏');

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      expect(detail.labs[0]?.status).toBe('ready');
      expect(detail.labs[0]?.html).toContain('Validated Interactive Lab Ready');

      // Ledger should have recorded token usage for both attempts
      const ledgerRes = await ctx.app.request('/api/observability/ledger');
      const ledger = TokenLedgerResponseSchema.parse(await ledgerRes.json());
      const labGenScene = ledger.byScene.find((s) => s.scene === 'lab_generate');
      expect(labGenScene?.calls).toBeGreaterThanOrEqual(2);
    } finally {
      await ctx.cleanup();
    }
  });

  it('intercepts stopReason=length truncation and external CDN links, then succeeds on 1x targeted retry', async () => {
    const ctx = createIntegrationTestContext(
      [
        // Direct generate_interactive_lab #1: truncated with stopReason=length -> retry succeeds
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-gen-trunc',
              name: 'generate_interactive_lab',
              arguments: {
                title: '截断拦截测试',
                objective: '测试 length 截断检测',
                prompt: 'truncation test',
              },
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            {
              type: 'text_delta',
              text: '<!DOCTYPE html><html><body><div>Truncated</div><script>const x = 1;</script></body></html>',
            },
            { type: 'done', stopReason: 'length' },
          ],
        },
        {
          chunks: [{ type: 'text_delta', text: VALID_LAB_HTML }, { type: 'done' }],
        },
        { chunks: [{ type: 'text_delta', text: '课件已就绪。' }, { type: 'done' }] },

        // Direct generate_interactive_lab #2: external CDN script & stylesheet -> retry succeeds
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-gen-cdn',
              name: 'generate_interactive_lab',
              arguments: {
                title: '外链拦截测试',
                objective: '测试外链 CDN 拦截',
                prompt: 'cdn test',
              },
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            {
              type: 'text_delta',
              text: '<!DOCTYPE html><html><head><link rel="stylesheet" href="https://cdn.example.com/app.css"><script src="//cdn.jsdelivr.net/npm/chart.js"></script></head><body><div>CDN</div></body></html>',
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [{ type: 'text_delta', text: VALID_LAB_HTML }, { type: 'done' }],
        },
        { chunks: [{ type: 'text_delta', text: '离线课件已就绪。' }, { type: 'done' }] },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '截断与外链拦截测试');

      const res1 = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '测试截断', modelConfig: MODEL_CONFIG }),
      });
      await res1.text();

      const res2 = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '测试外链', modelConfig: MODEL_CONFIG }),
      });
      await res2.text();

      const labCalls = ctx.fakeLlm.requests.filter((r) => r.purpose === 'lab_generate');
      expect(labCalls).toHaveLength(4);
      const lengthRetryPrompt = labCalls[1]?.messages.map((m) => m.content).join('\n') ?? '';
      expect(lengthRetryPrompt).toContain('stopReason=length');
      expect(lengthRetryPrompt).toContain('长度截断定向精简');

      const cdnRetryPrompt = labCalls[3]?.messages.map((m) => m.content).join('\n') ?? '';
      expect(cdnRetryPrompt).toContain('外部 CDN');
      expect(cdnRetryPrompt).not.toContain('长度截断定向精简');

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(2);
      expect(detail.labs.every((lab) => lab.status === 'ready')).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  });

  it('intercepts inline JS SyntaxError, marks failed with empty html when retry also fails, and recovers via POST /api/labs/:id/regenerate', async () => {
    const SYNTAX_ERROR_HTML = `<!DOCTYPE html>
<html>
<body>
  <div id="broken">Has Syntax Error</div>
  <script>
    function broken( { return 42; }
  </script>
</body>
</html>`;

    const ctx = createIntegrationTestContext(
      [
        // Turn 1: create lab via generate_interactive_lab -> attempt 1 & 2 both have SyntaxError -> marked failed with empty html
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-gen-syntax',
              name: 'generate_interactive_lab',
              arguments: {
                title: '语法预检与重生成测试',
                objective: '验证语法错误拦截与重新生成',
                prompt: 'syntax check lab',
              },
            },
            { type: 'done' },
          ],
        },
        { chunks: [{ type: 'text_delta', text: SYNTAX_ERROR_HTML }, { type: 'done' }] },
        { chunks: [{ type: 'text_delta', text: SYNTAX_ERROR_HTML }, { type: 'done' }] },
        {
          chunks: [
            { type: 'text_delta', text: '课件生成失败，可点击重新生成。' },
            { type: 'done' },
          ],
        },
        // Regenerate call: succeeds cleanly on first try
        { chunks: [{ type: 'text_delta', text: VALID_LAB_HTML }, { type: 'done' }] },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '语法错误与重生成测试');
      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '生成一个演示', modelConfig: MODEL_CONFIG }),
      });
      await turnRes.text();

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(detail.labs).toHaveLength(1);
      const failedLab = detail.labs[0]!;
      expect(failedLab.status).toBe('failed');
      expect(failedLab.html).toBe('');
      expect(failedLab.lastError).toContain('JavaScript 语法错误');

      // Calling POST /api/labs/:id/regenerate recovers to ready with valid HTML
      const regenRes = await ctx.app.request(`/api/labs/${failedLab.id}/regenerate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelConfig: MODEL_CONFIG }),
      });
      expect(regenRes.status).toBe(200);
      const regenerated = InteractiveLabSchema.parse(await regenRes.json());
      expect(regenerated.status).toBe('ready');
      expect(regenerated.html).toContain('Validated Interactive Lab Ready');
      expect(regenerated.lastError).toBeNull();
      expect(regenerated.repairCount).toBe(0);
    } finally {
      await ctx.cleanup();
    }
  });

  it('protects in-place iteration and self-healing with the same validator and preserves working HTML on double validation failure', async () => {
    const ctx = createIntegrationTestContext(
      [
        // Turn 1: iterate existing lab -> attempt 1 invalid (unclosed style), attempt 2 invalid (unclosed script) -> must NOT overwrite working HTML
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-iter-fail',
              name: 'update_interactive_lab',
              arguments: {
                instruction: '加一个按钮',
                summary: '尝试加按钮',
              },
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            {
              type: 'text_delta',
              text: '<!DOCTYPE html><html><head><style>body{</head><body>x</body></html>',
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            {
              type: 'text_delta',
              text: '<!DOCTYPE html><html><body><div>x</div><script>const a = 1;</body></html>',
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [
            { type: 'text_delta', text: '增量修改校验未通过，已保留原课件。' },
            { type: 'done' },
          ],
        },

        // Self-healing: attempt 1 has trailing prose, attempt 2 succeeds with clean HTML
        {
          chunks: [
            {
              type: 'text_delta',
              text: `${UPDATED_VALID_HTML}\n以上是修复说明，请查收！`,
            },
            { type: 'done' },
          ],
        },
        {
          chunks: [{ type: 'text_delta', text: UPDATED_VALID_HTML }, { type: 'done' }],
        },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '迭代与自修复强校验测试');
      const inserted = await ctx.database.pool.query<{ id: string }>(
        `INSERT INTO interactive_labs (session_id, title, objective, prompt, html, status)
         VALUES ($1::uuid, '原可用课件', '保护可用源码', 'orig prompt', $2, 'ready')
         RETURNING id`,
        [session.id, VALID_LAB_HTML],
      );
      const labId = inserted.rows[0]!.id;

      // 1. In-place iteration fails validation twice -> original working HTML MUST remain untouched
      const iterRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '加个按钮',
          labId,
          modelConfig: MODEL_CONFIG,
        }),
      });
      await iterRes.text();

      const afterFailedIter = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${labId}`)).json(),
      );
      expect(afterFailedIter.html).toContain('Validated Interactive Lab Ready');
      expect(afterFailedIter.status).toBe('ready');

      // 2. Self-healing rejects trailing prose on 1st call and succeeds on 1x targeted retry
      const healRes = await ctx.app.request(`/api/labs/${labId}/heal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          errorMessage: 'TypeError: x is not a function',
          modelConfig: MODEL_CONFIG,
        }),
      });
      expect(healRes.status).toBe(200);
      const healResult = HealLabResultSchema.parse(await healRes.json());
      expect(healResult.healed).toBe(true);
      expect(healResult.lab.html).toContain('Updated Valid Lab');
      const healCalls = ctx.fakeLlm.requests.filter((r) => r.purpose === 'lab_heal');
      expect(healCalls).toHaveLength(2);
    } finally {
      await ctx.cleanup();
    }
  });

  it('injects complete --ct-* palette, Design Kit classes, visual red lines & Canvas theme redraw spec into all three lab prompts while never rejecting custom CSS colors', async () => {
    const RICH_COLOR_LAB_HTML = `<!DOCTYPE html>
<html>
<head>
  <style>
    body { background: #000000; color: #ffffff; }
    .viz-series-a { color: #ff4757; background: linear-gradient(135deg, #6366f1, #ec4899); }
    .viz-series-b { stroke: #2ed573; }
  </style>
</head>
<body>
  <div class="ct-app">
    <div class="ct-card viz-series-a">Multi-series visualization</div>
  </div>
</body>
</html>`;

    const ctx = createIntegrationTestContext(
      [
        // 1. Generate
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-gen-visual',
              name: 'generate_interactive_lab',
              arguments: {
                title: '视觉提示词契约测试',
                objective: '验证三条链路提示词与兜底不拦截边界',
                prompt: 'canvas chart',
              },
            },
            { type: 'done' },
          ],
        },
        { chunks: [{ type: 'text_delta', text: RICH_COLOR_LAB_HTML }, { type: 'done' }] },
        { chunks: [{ type: 'text_delta', text: '已生成课件。' }, { type: 'done' }] },
        // 2. Iterate
        {
          chunks: [
            {
              type: 'tool_call',
              id: 'tc-iter-visual',
              name: 'update_interactive_lab',
              arguments: {
                instruction: '加图例',
                summary: '补充图例',
              },
            },
            { type: 'done' },
          ],
        },
        { chunks: [{ type: 'text_delta', text: RICH_COLOR_LAB_HTML }, { type: 'done' }] },
        { chunks: [{ type: 'text_delta', text: '已更新课件。' }, { type: 'done' }] },
        // 3. Heal
        { chunks: [{ type: 'text_delta', text: RICH_COLOR_LAB_HTML }, { type: 'done' }] },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '视觉规范与不拦截测试');

      const genRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '做一个可视化课件', modelConfig: MODEL_CONFIG }),
      });
      await genRes.text();

      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      const labId = detail.labs[0]!.id;
      expect(detail.labs[0]?.status).toBe('ready');

      const iterRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '加图例', labId, modelConfig: MODEL_CONFIG }),
      });
      await iterRes.text();

      const healRes = await ctx.app.request(`/api/labs/${labId}/heal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ errorMessage: 'ReferenceError: foo', modelConfig: MODEL_CONFIG }),
      });
      expect(healRes.status).toBe(200);

      // Custom CSS colors & gradients must NEVER trigger validation retries (1 call per chain)
      const genCalls = ctx.fakeLlm.requests.filter((r) => r.purpose === 'lab_generate');
      const iterCalls = ctx.fakeLlm.requests.filter((r) => r.purpose === 'lab_iterate');
      const healCalls = ctx.fakeLlm.requests.filter((r) => r.purpose === 'lab_heal');
      expect(genCalls).toHaveLength(1);
      expect(iterCalls).toHaveLength(1);
      expect(healCalls).toHaveLength(1);

      // All 3 chains must carry full --ct-* semantic tokens, Design Kit classes, visual red lines & Canvas theme redraw spec
      for (const req of [genCalls[0], iterCalls[0], healCalls[0]]) {
        const sp = req?.systemPrompt ?? '';
        expect(sp).toContain('--ct-canvas-bg');
        expect(sp).toContain('--ct-surface-2');
        expect(sp).toContain('--ct-text-3');
        expect(sp).toContain('--ct-accent-soft');
        expect(sp).toContain('--ct-teal');
        expect(sp).toContain('--ct-green');
        expect(sp).toContain('--ct-amber');
        expect(sp).toContain('--ct-red');
        expect(sp).toContain('.ct-card');
        expect(sp).toContain('.ct-toolbar');
        expect(sp).toContain('.ct-btn-primary');
        expect(sp).toContain('.ct-badge');
        expect(sp).toContain('#000');
        expect(sp).toContain('#fff');
        expect(sp).toContain('getComputedStyle');
        expect(sp).toContain('onThemeChange');
      }
    } finally {
      await ctx.cleanup();
    }
  });
});
