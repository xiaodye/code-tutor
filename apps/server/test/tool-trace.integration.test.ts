import {
  LearningSessionSchema,
  SessionDetailResponseSchema,
  TutorSseEnvelopeSchema,
  type TutorSseEnvelope,
} from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseFrames(raw: string): TutorSseEnvelope[] {
  return raw
    .split(/\n\n+/)
    .filter((block) => block.trim().length > 0)
    .flatMap((block) => {
      const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
      return dataLine ? [JSON.parse(dataLine.slice(5).trim()) as TutorSseEnvelope] : [];
    })
    .map((envelope) => TutorSseEnvelopeSchema.parse(envelope));
}

describe('Turn tool trace metadata', () => {
  const ctx = createIntegrationTestContext(
    [
      {
        chunks: [
          {
            type: 'tool_call',
            id: 'tc-missing-lab',
            name: 'update_interactive_lab',
            arguments: {
              instruction: '给当前课件添加速度滑块',
              summary: '添加速度滑块',
            },
          },
          { type: 'done' },
        ],
      },
      {
        chunks: [
          { type: 'text_delta', text: '这次课件修订没有成功，原因已经显示在执行轨迹里。' },
          { type: 'done' },
        ],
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

  it('captures the concrete tool error, failure summary and duration in SSE and persisted history', async () => {
    const createRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '工具失败轨迹',
        modelProvider: 'deepseek',
        modelName: 'deepseek-reasoner',
      }),
    });
    expect(createRes.status).toBe(201);
    const session = LearningSessionSchema.parse(await createRes.json());
    sessionId = session.id;

    const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '把课件里的速度滑块加回来',
        modelConfig: {
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          apiKey: 'sk-test-trace',
        },
      }),
    });
    expect(turnRes.status).toBe(200);

    const events = parseSseFrames(await turnRes.text());
    const failedEvent = events.find(
      (event) => event.payload.type === 'tool_end' && event.payload.toolCallId === 'tc-missing-lab',
    );
    expect(failedEvent?.payload.type).toBe('tool_end');
    if (failedEvent?.payload.type === 'tool_end') {
      expect(failedEvent.payload.isError).toBe(true);
      expect(failedEvent.payload.summary).toBe('工具 update_interactive_lab 执行失败');
      expect(failedEvent.payload.errorMessage).toContain('当前会话尚无可迭代的交互式课件');
      expect(failedEvent.payload.durationMs).toBeGreaterThanOrEqual(0);
    }

    const detailRes = await ctx.app.request(`/api/sessions/${session.id}`);
    expect(detailRes.status).toBe(200);
    const detail = SessionDetailResponseSchema.parse(await detailRes.json());
    const assistantTurn = detail.turns.find((turn) => turn.role === 'assistant');
    const toolCall = assistantTurn?.toolCalls.find(
      (record) => record.toolCallId === 'tc-missing-lab',
    );

    expect(toolCall?.isError).toBe(true);
    expect(toolCall?.summary).toBe('工具 update_interactive_lab 执行失败');
    expect(toolCall?.errorMessage).toContain('当前会话尚无可迭代的交互式课件');
    expect(toolCall?.durationMs).toBeGreaterThanOrEqual(0);
  });
});
