import {
  InteractiveLabSchema,
  LearningSessionSchema,
  SessionDetailResponseSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import type { FakePiScriptStep } from './fake-pi-stream.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseEnvelopes(raw: string): TutorSseEnvelope[] {
  return raw
    .split('\n\n')
    .filter((b) => b.trim().length > 0)
    .map((block) => block.split('\n').find((line) => line.startsWith('data: ')))
    .filter((line): line is string => Boolean(line))
    .map((line) => JSON.parse(line.slice('data: '.length)) as TutorSseEnvelope);
}

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-iteration-test',
};

const LAB_INITIAL_HTML = `<!DOCTYPE html><html><body><div>Lab HTML initial state</div><script>const v = 1;</script></body></html>`;
const LAB_UPDATED_HTML = `<!DOCTYPE html><html><body><div>Lab HTML updated with inflation slider</div><script>const v = 2;</script></body></html>`;
const LAB_CORRECTED_HTML = `<!DOCTYPE html><html><body><div>Lab HTML corrected with compare switch</div><script>const v = 3;</script></body></html>`;
const SECOND_LAB_HTML = `<!DOCTYPE html><html><body><div>Second Section Quiz Lab</div><script>const v = 4;</script></body></html>`;
const SYNTAX_ERROR_HTML = `<!DOCTYPE html><html><body><div>Invalid update candidate</div><script>function broken( { return 1; }</script></body></html>`;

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
  labId?: string,
) {
  const res = await ctx.app.request(`/api/sessions/${sessionId}/turns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      ...(labId ? { labId } : {}),
      modelConfig: MODEL_CONFIG,
    }),
  });
  expect(res.status).toBe(200);
  return parseSseEnvelopes(await res.text());
}

function toolResultText(
  req: ReturnType<typeof createIntegrationTestContext>['fakeLlm']['requests'][number] | undefined,
  toolName: string,
) {
  return JSON.stringify(
    (req?.context.messages ?? []).filter(
      (message) => message.role === 'toolResult' && message.toolName === toolName,
    ),
  );
}

describe('Cross-turn lab read and in-place iteration through the main agent', () => {
  const script: FakePiScriptStep[] = [
    // Turn 1: textbook, then explicit anchored lab creation
    {
      scene: 'tutor',
      toolCalls: [
        {
          id: 'tc-lt',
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
      scene: 'tutor',
      toolCalls: [
        {
          id: 'tc-lab-1',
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
    { scene: 'tutor', text: '已创建初版活教材和交互式课件。' },
    // Turn 2: ordinary teaching question with no tool
    { scene: 'tutor', text: '实际利率等于名义利率减去预期通胀。' },
    // Turn 3: read by ID, then update in place within the same turn
    {
      scene: 'tutor',
      toolCalls: [{ id: 'tc-read', name: 'read_interactive_lab', arguments: { labId: '' } }],
    },
    {
      scene: 'tutor',
      toolCalls: [
        {
          id: 'tc-update',
          name: 'update_interactive_lab',
          arguments: { labId: '', html: LAB_UPDATED_HTML, summary: '新增通胀率滑块' },
        },
      ],
    },
    { scene: 'tutor', text: '已增加通胀率滑块。' },
    // Turn 4: invalid update then corrected update in the same turn
    {
      scene: 'tutor',
      toolCalls: [
        {
          id: 'tc-update-invalid',
          name: 'update_interactive_lab',
          arguments: { labId: '', html: SYNTAX_ERROR_HTML, summary: '尝试加对比开关' },
        },
      ],
    },
    {
      scene: 'tutor',
      toolCalls: [
        {
          id: 'tc-update-fixed',
          name: 'update_interactive_lab',
          arguments: { labId: '', html: LAB_CORRECTED_HTML, summary: '新增对比开关' },
        },
      ],
    },
    { scene: 'tutor', text: '已修正本次更新并加上对比开关。' },
    // Turn 5: second anchored lab
    {
      scene: 'tutor',
      toolCalls: [
        {
          id: 'tc-lab-2',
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
    { scene: 'tutor', text: '已在自测章节添加第二个交互式课件。' },
    // Turn 6: ordinary teaching turn after iteration
    { scene: 'tutor', text: '继续围绕当前课件参数分析即可。' },
  ];

  const ctx = createIntegrationTestContext(script, { defaultAuth: true });
  let sessionId = '';
  let labId = '';

  beforeAll(async () => {
    await runMigrations(ctx.database);
  });

  afterAll(async () => {
    if (sessionId) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = $1', [sessionId]);
    }
    await ctx.cleanup();
  });

  it('reads saved source on demand, updates in place, returns diagnostics in the same turn, and keeps later history small', async () => {
    const session = await createSession(ctx, '新学习会话');
    sessionId = session.id;

    // Turn 1
    const turn1 = await postTurn(ctx, sessionId, '讲解通胀与实际利率');
    expect(turn1.some((e) => e.payload.type === 'lab_generated')).toBe(true);
    const afterTurn1 = SessionDetailResponseSchema.parse(
      await (await ctx.app.request(`/api/sessions/${sessionId}`)).json(),
    );
    labId = afterTurn1.labs[0]!.id;
    expect(afterTurn1.labs[0]?.sectionId).toBe('real-rate');

    // Patch the pre-scripted tool calls with the actual persisted lab ID
    for (const stepIndex of [4, 5, 7, 8]) {
      const toolCall = script[stepIndex]!.toolCalls![0]!;
      toolCall.arguments.labId = labId;
    }

    // Turn 2: ordinary teaching turn sees lab reference metadata, not the full HTML
    await postTurn(ctx, sessionId, '名义利率和实际利率是什么关系？', labId);
    const turn2Context = JSON.stringify(ctx.fakeLlm.requests.at(-1)?.context.messages ?? []);
    expect(turn2Context).toContain(labId);
    expect(turn2Context).not.toContain('Lab HTML initial state');

    // Simulate 2 prior auto-repairs so we verify in-place update resets repairCount to 0
    await ctx.database.pool.query('UPDATE interactive_labs SET repair_count = 2 WHERE id = $1', [
      labId,
    ]);

    // Turn 3: read then update
    const beforeTurn3 = ctx.fakeLlm.requests.length;
    const turn3 = await postTurn(ctx, sessionId, '给课件增加一个通胀率滑块', labId);
    const turn3Requests = ctx.fakeLlm.requests.slice(beforeTurn3);
    expect(turn3Requests).toHaveLength(3);
    expect(toolResultText(turn3Requests[1], 'read_interactive_lab')).toContain(
      'Lab HTML initial state',
    );
    const updatedToolResult = toolResultText(turn3Requests[2], 'update_interactive_lab');
    expect(updatedToolResult).not.toContain('Lab HTML updated with inflation slider');
    expect(updatedToolResult).toContain(labId);
    expect(turn3.some((e) => e.payload.type === 'lab_updated')).toBe(true);

    const afterTurn3 = InteractiveLabSchema.parse(
      await (await ctx.app.request(`/api/labs/${labId}`)).json(),
    );
    expect(afterTurn3.id).toBe(labId);
    expect(afterTurn3.title).toBe('费雪方程交互器');
    expect(afterTurn3.sectionId).toBe('real-rate');
    expect(afterTurn3.prompt).toContain('nominal rate slider');
    expect(afterTurn3.prompt).toContain('新增通胀率滑块');
    expect(afterTurn3.repairCount).toBe(0);
    expect(afterTurn3.html).toContain('inflation slider');

    // Turn 4: invalid then corrected update in the same turn
    const beforeTurn4 = ctx.fakeLlm.requests.length;
    const turn4 = await postTurn(ctx, sessionId, '再加一个对比开关', labId);
    const turn4Requests = ctx.fakeLlm.requests.slice(beforeTurn4);
    expect(turn4Requests).toHaveLength(3);
    const diagnosticsContext = JSON.stringify(turn4Requests[1]?.context.messages ?? []);
    expect(diagnosticsContext).toContain('Invalid update candidate');
    expect(diagnosticsContext).toContain('JavaScript 语法错误');
    const labUpdatedEvents = turn4.filter((e) => e.payload.type === 'lab_updated');
    expect(labUpdatedEvents).toHaveLength(1);
    if (labUpdatedEvents[0]?.payload.type === 'lab_updated') {
      expect(labUpdatedEvents[0].payload.summary).toBe('新增对比开关');
      expect(labUpdatedEvents[0].payload.lab.html).toContain('compare switch');
    }
    const afterTurn4 = InteractiveLabSchema.parse(
      await (await ctx.app.request(`/api/labs/${labId}`)).json(),
    );
    expect(afterTurn4.html).toContain('compare switch');
    expect(afterTurn4.html).not.toContain('Invalid update candidate');
    expect(afterTurn4.html).not.toContain('inflation slider');

    // Turn 5: second lab anchored in a different section
    const turn5 = await postTurn(ctx, sessionId, '在理解自测章节再加一个交互测验');
    expect(turn5.some((e) => e.payload.type === 'lab_generated')).toBe(true);
    const finalDetail = SessionDetailResponseSchema.parse(
      await (await ctx.app.request(`/api/sessions/${sessionId}`)).json(),
    );
    expect(finalDetail.labs).toHaveLength(2);
    expect(new Set(finalDetail.labs.map((lab) => lab.sectionId))).toEqual(
      new Set(['quiz-check', 'real-rate']),
    );
    const secondLabId = finalDetail.labs.find((lab) => lab.id !== labId)!.id;

    // Turn 6: after iterations, an ordinary teaching turn keeps lab references but no source HTML
    await postTurn(ctx, sessionId, '现在两组利率的差异意味着什么？', labId);
    const finalContext = JSON.stringify(ctx.fakeLlm.requests.at(-1)?.context.messages ?? []);
    expect(finalContext).toContain(labId);
    expect(finalContext).toContain(secondLabId);
    for (const sentinel of [
      'Lab HTML initial state',
      'Lab HTML updated with inflation slider',
      'Lab HTML corrected with compare switch',
      'Second Section Quiz Lab',
      'Invalid update candidate',
    ]) {
      expect(finalContext).not.toContain(sentinel);
    }
  });
});
