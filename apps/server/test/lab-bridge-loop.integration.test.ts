import {
  InteractiveLabSchema,
  LearningSessionSchema,
  SessionDetailResponseSchema,
  TutorSseEnvelopeSchema,
  type TutorSseEnvelope,
} from '@warm-tutor/shared';
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/db/migrate.js';
import { createIntegrationTestContext } from './harness.js';

function parseSseFrames(raw: string): TutorSseEnvelope[] {
  const blocks = raw.split(/\n\n+/).filter((b) => b.trim().length > 0);
  const events: TutorSseEnvelope[] = [];
  for (const block of blocks) {
    const dataLine = block.split('\n').find((line) => line.startsWith('data:'));
    if (!dataLine) continue;
    events.push(TutorSseEnvelopeSchema.parse(JSON.parse(dataLine.slice(5).trim())));
  }
  return events;
}

const UNIQUE_HTML_SENTINEL = 'UNIQUE_LAB_HTML_PAYLOAD_DO_NOT_LEAK_TO_MAIN_CONTEXT';
const GENERATED_LAB_HTML = `<!DOCTYPE html>
<html>
<body>
  <div id="lab-root" data-sentinel="${UNIQUE_HTML_SENTINEL}">Binary Search Lab</div>
  <script>window.TutorBridge?.syncState({ low: 0, high: 7, mid: 3 }, 'init');</script>
</body>
</html>`;

describe('Issue 06: Independent pi-ai interactive lab generation & TutorBridge syncState/milestone loop', () => {
  const createdSessionIds: string[] = [];

  const ctx = createIntegrationTestContext(
    [
      {
        toolCalls: [
          {
            id: 'tc-lab-1',
            name: 'generate_interactive_lab',
            arguments: {
              title: '二分查找边界不变量实验',
              objective: '理解左闭右开区间与死循环根因',
              prompt: '构建可视化数组指针与单步推进按钮',
              unexpectedParam: 'should be ignored by the tool executor',
            },
          },
        ],
      },
      {
        text: `\`\`\`html\n${GENERATED_LAB_HTML}\n\`\`\``,
      },
      {
        text: '我已在右侧生成「二分查找边界不变量实验」，试着调动 mid 指针观察。',
      },
      {
        text: '看到你的画布已经推进到 low=4, high=5, mid=4，检查一下区间是否收敛？',
      },
      {
        text: '你在第 4 步卡壳了：当 low===mid 时若不收缩左边界就会死循环。',
      },
      {
        text: '继续沿着区间收敛的方向分析即可。',
      },
    ],
    { defaultAuth: true },
  );

  beforeAll(async () => {
    await runMigrations(ctx.database);
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
        createdSessionIds,
      ]);
    }
    await ctx.cleanup();
  });

  it('isolates full lab HTML from main Pi Agent context, injects syncState via convertToLlm, and streams proactive milestone guidance', async () => {
    const sessionRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '二分查找交互课件测试' }),
    });
    const session = LearningSessionSchema.parse(await sessionRes.json());
    createdSessionIds.push(session.id);

    const modelConfig = {
      provider: 'anthropic' as const,
      model: 'claude-sonnet-4-5',
      apiKey: 'sk-ant-test',
    };

    // 1. Generate lab via independent pi-ai subcall
    const genRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '帮我做一个二分查找边界条件的交互实验',
        modelConfig,
      }),
    });
    expect(genRes.status).toBe(200);
    const genEvents = parseSseFrames(await genRes.text());

    const labGeneratedEvent = genEvents.find((e) => e.payload.type === 'lab_generated');
    expect(labGeneratedEvent).toBeDefined();
    if (!labGeneratedEvent || labGeneratedEvent.payload.type !== 'lab_generated') {
      throw new Error('Expected lab_generated event');
    }
    const generatedLab = InteractiveLabSchema.parse(labGeneratedEvent.payload.lab);
    expect(generatedLab.html).toContain(UNIQUE_HTML_SENTINEL);

    // Main Pi Agent follow-up MUST NOT contain raw HTML sentinel
    expect(ctx.fakeLlm.requests[1]?.scene).toBe('lab_generate');
    const labSystemPrompt = getCurrentSystemPrompt(ctx.fakeLlm.requests[1]?.context.messages ?? []);
    expect(labSystemPrompt).toContain('伪代码');
    expect(labSystemPrompt).toContain('同步高亮');
    expect(ctx.fakeLlm.requests[2]?.scene).toBe('tutor');
    const serializedMainAfterTool = JSON.stringify(ctx.fakeLlm.requests[2]?.context.messages ?? []);
    expect(serializedMainAfterTool).toContain(generatedLab.id);
    expect(serializedMainAfterTool).not.toContain(UNIQUE_HTML_SENTINEL);

    // 2. Quiet syncState snapshot persistence (zero LLM calls)
    const llmCallsBeforeSync = ctx.fakeLlm.requests.length;
    const syncRes = await ctx.app.request(`/api/labs/${generatedLab.id}/snapshot`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        snapshot: { low: 4, high: 5, mid: 4, step: 3 },
        reason: 'step_forward',
      }),
    });
    expect(syncRes.status).toBe(200);
    expect(ctx.fakeLlm.requests.length).toBe(llmCallsBeforeSync);

    // 3. Next turn automatically injects latest snapshot via convertToLlm
    const qRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '为什么这里 mid 一直不动？',
        modelConfig,
      }),
    });
    expect(qRes.status).toBe(200);
    await qRes.text();
    const injectedMessage = ctx.fakeLlm.requests[3]?.context.messages.at(-1);
    const injectedPrompt =
      injectedMessage?.role === 'user' && typeof injectedMessage.content === 'string'
        ? injectedMessage.content
        : '';
    expect(injectedPrompt).toContain('"low":4');
    expect(injectedPrompt).toContain('"high":5');

    // 4. emitMilestone triggers proactive Socratic streaming turn & persists history
    const milestoneRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        modelConfig,
        labId: generatedLab.id,
        milestone: {
          kind: 'stuck',
          summary: '在第 4 步卡住：low=4, high=5 陷入死循环',
          snapshot: { low: 4, high: 5, iterations: 12 },
        },
      }),
    });
    expect(milestoneRes.status).toBe(200);
    const milestoneEvents = parseSseFrames(await milestoneRes.text());
    expect(milestoneEvents.some((e) => e.payload.type === 'turn_completed')).toBe(true);

    const detail = SessionDetailResponseSchema.parse(
      await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
    );
    expect(detail.labs.some((l) => l.id === generatedLab.id)).toBe(true);
    expect(detail.turns.some((t) => t.role === 'milestone' && t.milestoneKind === 'stuck')).toBe(
      true,
    );

    // 5. Existing domain turns (including milestone) are projected to Pi 1.x messages only at request time
    const followUpRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '基于刚才的里程碑继续分析', modelConfig }),
    });
    expect(followUpRes.status).toBe(200);
    await followUpRes.text();
    const followUpCall = ctx.fakeLlm.requests.at(-1);
    expect(followUpCall?.scene).toBe('tutor');
    const projectedMessages = JSON.stringify(followUpCall?.context.messages ?? []);
    expect(projectedMessages).toContain('交互课件里程碑');
    expect(projectedMessages).toContain('在第 4 步卡住');

    const afterFollowUp = SessionDetailResponseSchema.parse(
      await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
    );
    const milestoneTurn = afterFollowUp.turns.find((turn) => turn.role === 'milestone');
    expect(milestoneTurn).toMatchObject({ role: 'milestone', milestoneKind: 'stuck' });
    expect(milestoneTurn?.content).toContain('交互课件里程碑');
    expect(afterFollowUp.turns.every((turn) => !('stopReason' in turn))).toBe(true);
    expect(afterFollowUp.turns.every((turn) => !('usage' in turn))).toBe(true);
  });
});
