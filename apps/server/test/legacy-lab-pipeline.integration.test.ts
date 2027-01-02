import {
  HealLabResultSchema,
  InteractiveLabSchema,
  LearningSessionSchema,
} from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-legacy-test',
};

const VALID_LAB_HTML = `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8" /><style>.plot { color: #ff6b6b; }</style></head>
<body>
  <div id="app" class="plot">Validated Interactive Lab Ready</div>
  <script>const count = 1 + 2; document.getElementById('app').dataset.count = String(count);</script>
</body>
</html>`;

const UPDATED_VALID_HTML = `<!DOCTYPE html>
<html>
<body>
  <div id="app">Updated Valid Lab</div>
  <script>console.log('updated ok');</script>
</body>
</html>`;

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

async function insertLab(
  ctx: ReturnType<typeof createIntegrationTestContext>,
  sessionId: string,
  input: { html: string; status?: string; lastError?: string | null },
) {
  const inserted = await ctx.database.pool.query<{ id: string }>(
    `INSERT INTO interactive_labs (session_id, title, objective, prompt, html, status, last_error)
     VALUES ($1::uuid, '原可用课件', '保护可用源码', 'orig prompt', $2, $3, $4)
     RETURNING id`,
    [sessionId, input.html, input.status ?? 'ready', input.lastError ?? null],
  );
  return inserted.rows[0]!.id;
}

describe('Legacy lab iteration, self-healing and regenerate pipelines still active after ticket 01', () => {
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

  it('recovers a historically failed lab through POST /api/labs/:id/regenerate', async () => {
    const ctx = createIntegrationTestContext([{ scene: 'lab_generate', text: VALID_LAB_HTML }], {
      defaultAuth: true,
    });

    try {
      const session = await createSession(ctx, '历史失败课件重生成');
      const labId = await insertLab(ctx, session.id, {
        html: '',
        status: 'failed',
        lastError: 'JavaScript 语法错误',
      });

      const regenRes = await ctx.app.request(`/api/labs/${labId}/regenerate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(regenRes.status).toBe(200);
      const regenerated = InteractiveLabSchema.parse(await regenRes.json());
      expect(regenerated.status).toBe('ready');
      expect(regenerated.html).toContain('Validated Interactive Lab Ready');
      expect(regenerated.lastError).toBeNull();
      expect(regenerated.repairCount).toBe(0);
      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_generate')).toHaveLength(1);
    } finally {
      await ctx.cleanup();
    }
  });

  it('keeps working HTML when in-place iteration fails validation twice and heals with a targeted retry', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-iter-fail',
              name: 'update_interactive_lab',
              arguments: { instruction: '加一个按钮', summary: '尝试加按钮' },
            },
          ],
        },
        {
          scene: 'lab_iterate',
          text: '<!DOCTYPE html><html><head><style>body{</head><body>x</body></html>',
        },
        {
          scene: 'lab_iterate',
          text: '<!DOCTYPE html><html><body><div>x</div><script>const a = 1;</body></html>',
        },
        { scene: 'tutor', text: '增量修改校验未通过，已保留原课件。' },
        { scene: 'lab_heal', text: `${UPDATED_VALID_HTML}\n以上是修复说明，请查收！` },
        { scene: 'lab_heal', text: UPDATED_VALID_HTML },
      ],
      { defaultAuth: true },
    );

    try {
      const session = await createSession(ctx, '迭代与自修复强校验测试');
      const labId = await insertLab(ctx, session.id, { html: VALID_LAB_HTML });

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
      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_iterate')).toHaveLength(2);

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
      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_heal')).toHaveLength(2);
    } finally {
      await ctx.cleanup();
    }
  });

  it('never rejects custom CSS colors or gradients across main-agent create, legacy iteration and healing', async () => {
    const ctx = createIntegrationTestContext(
      [
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-create-visual',
              name: 'create_interactive_lab',
              arguments: {
                title: '视觉规范与不拦截测试',
                objective: '验证校验兜底不拦截边界',
                html: RICH_COLOR_LAB_HTML,
              },
            },
          ],
        },
        { scene: 'tutor', text: '已生成课件。' },
        {
          scene: 'tutor',
          toolCalls: [
            {
              id: 'tc-iter-visual',
              name: 'update_interactive_lab',
              arguments: { instruction: '加图例', summary: '补充图例' },
            },
          ],
        },
        { scene: 'lab_iterate', text: RICH_COLOR_LAB_HTML },
        { scene: 'tutor', text: '已更新课件。' },
        { scene: 'lab_heal', text: RICH_COLOR_LAB_HTML },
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
      const detail = await (await ctx.app.request(`/api/sessions/${session.id}`)).json();
      const labId = (detail as { labs: Array<{ id: string }> }).labs[0]!.id;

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

      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_generate')).toHaveLength(0);
      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_iterate')).toHaveLength(1);
      expect(ctx.fakeLlm.requests.filter((r) => r.scene === 'lab_heal')).toHaveLength(1);
    } finally {
      await ctx.cleanup();
    }
  });
});
