import { randomUUID } from 'node:crypto';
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

const MODEL_CONFIG = {
  provider: 'deepseek' as const,
  model: 'deepseek-chat',
  apiKey: 'sk-update-test',
};

const INITIAL_HTML = `<!DOCTYPE html><html><body><div>Saved initial lab v1</div><script>const v = 1;</script></body></html>`;
const VALID_UPDATE_HTML = `<!DOCTYPE html><html><body><div>Saved updated lab v2</div><script>const v = 2;</script></body></html>`;
const INVALID_UPDATE_HTML = `<!DOCTYPE html><html><body><div>Invalid revision candidate</div><script>function broken( { return 1; }</script></body></html>`;
const TRUNCATED_UPDATE_HTML = `<!DOCTYPE html><html><body><div>Truncated revision candidate</div><script>const v = 3;`;
const CROSS_SESSION_HTML = `<!DOCTYPE html><html><body><div>Cross session candidate</div><script>const v = 4;</script></body></html>`;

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
  request:
    | ReturnType<typeof createIntegrationTestContext>['fakeLlm']['requests'][number]
    | undefined,
  toolName: string,
) {
  return JSON.stringify(
    (request?.context.messages ?? []).filter(
      (message) => message.role === 'toolResult' && message.toolName === toolName,
    ),
  );
}

describe('Lab update failure guard and session isolation', () => {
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

  it('keeps the previously saved HTML on invalid and truncated updates and only replaces after a valid retry', async () => {
    const script: FakePiScriptStep[] = [
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-create',
            name: 'create_interactive_lab',
            arguments: {
              title: '更新守卫测试课件',
              objective: '验证失败更新保留旧版',
              html: INITIAL_HTML,
            },
          },
        ],
      },
      { scene: 'tutor', text: '已创建课件。' },
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-invalid-update',
            name: 'update_interactive_lab',
            arguments: { labId: '', html: INVALID_UPDATE_HTML, summary: '非法修订' },
          },
        ],
      },
      { scene: 'tutor', text: '修订校验未通过，原版仍可用。' },
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-truncated-update',
            name: 'update_interactive_lab',
            arguments: { labId: '', html: TRUNCATED_UPDATE_HTML, summary: '截断修订' },
          },
        ],
      },
      { scene: 'tutor', text: '修订候选不完整，原版仍可用。' },
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-valid-update',
            name: 'update_interactive_lab',
            arguments: { labId: '', html: VALID_UPDATE_HTML, summary: '成功修订' },
          },
        ],
      },
      { scene: 'tutor', text: '已更新为可用新版。' },
    ];
    const ctx = createIntegrationTestContext(script, { defaultAuth: true });

    try {
      const session = await createSession(ctx, '更新失败守卫');
      const turn1 = await postTurn(ctx, session.id, '创建一个课件');
      expect(turn1.some((e) => e.payload.type === 'lab_generated')).toBe(true);
      const detail1 = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      const labId = detail1.labs[0]!.id;
      for (const stepIndex of [2, 4, 6]) {
        script[stepIndex]!.toolCalls![0]!.arguments.labId = labId;
      }

      const turn2 = await postTurn(ctx, session.id, '给课件加一个开关', labId);
      expect(turn2.some((e) => e.payload.type === 'lab_updated')).toBe(false);
      expect(turn2.some((e) => e.payload.type === 'tool_end' && e.payload.isError)).toBe(true);
      let saved = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${labId}`)).json(),
      );
      expect(saved.html).toContain('Saved initial lab v1');
      expect(saved.status).toBe('ready');

      const turn3 = await postTurn(ctx, session.id, '再试一次', labId);
      expect(turn3.some((e) => e.payload.type === 'lab_updated')).toBe(false);
      saved = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${labId}`)).json(),
      );
      expect(saved.html).toContain('Saved initial lab v1');

      const turn4 = await postTurn(ctx, session.id, '提交完整新版', labId);
      expect(turn4.some((e) => e.payload.type === 'lab_updated')).toBe(true);
      saved = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${labId}`)).json(),
      );
      expect(saved.id).toBe(labId);
      expect(saved.html).toContain('Saved updated lab v2');
      expect(saved.repairCount).toBe(0);
      // Refresh reads the latest persisted version
      const refreshed = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      expect(refreshed.labs[0]?.html).toContain('Saved updated lab v2');
    } finally {
      await ctx.cleanup();
    }
  });

  it('keeps the previous saved HTML when an update submission is interrupted mid-stream', async () => {
    const script: FakePiScriptStep[] = [
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-create-interrupt',
            name: 'create_interactive_lab',
            arguments: {
              title: '中断修订测试课件',
              objective: '验证提交中断保留旧版',
              html: INITIAL_HTML,
            },
          },
        ],
      },
      { scene: 'tutor', text: '课件已创建。' },
      {
        scene: 'tutor',
        deltaDelayMs: 25,
        toolCalls: [
          {
            id: 'tc-interrupted-update',
            name: 'update_interactive_lab',
            arguments: { labId: '', html: VALID_UPDATE_HTML, summary: '中断修订' },
            argumentChunkSize: 3,
          },
        ],
      },
      { scene: 'tutor', text: '不应完成' },
    ];
    const ctx = createIntegrationTestContext(script, { defaultAuth: true });

    try {
      const session = await createSession(ctx, '提交中断');
      await postTurn(ctx, session.id, '创建一个课件');
      const detail = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${session.id}`)).json(),
      );
      const labId = detail.labs[0]!.id;
      script[2]!.toolCalls![0]!.arguments.labId = labId;

      const beforeInterruptedTurn = ctx.fakeLlm.requests.length;
      const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: '给课件加一个开关',
          labId,
          modelConfig: MODEL_CONFIG,
        }),
      });
      const turnId = turnRes.headers.get('X-Turn-Id')!;
      // Abort while the model is still streaming the tool arguments
      await new Promise((resolve) => setTimeout(resolve, 120));
      const abortRes = await ctx.app.request(`/api/turns/${turnId}/abort`, { method: 'POST' });
      expect(abortRes.status).toBe(200);

      const events = parseSseEnvelopes(await turnRes.text());
      expect(events.some((e) => e.payload.type === 'lab_updated')).toBe(false);
      expect(events.some((e) => e.payload.type === 'turn_aborted')).toBe(true);
      // The interrupted tool call never started a second model request
      expect(ctx.fakeLlm.requests.length).toBe(beforeInterruptedTurn + 1);

      const saved = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${labId}`)).json(),
      );
      expect(saved.html).toContain('Saved initial lab v1');
      expect(saved.html).not.toContain('Saved updated lab v2');
    } finally {
      await ctx.cleanup();
    }
  });

  it('exposes the workbench-selected lab to the main agent for generic edits and milestone turns', async () => {
    const selectedId = randomUUID();
    const otherId = randomUUID();
    const script: FakePiScriptStep[] = [
      {
        scene: 'tutor',
        toolCalls: [
          { id: 'tc-current-read', name: 'read_interactive_lab', arguments: { labId: selectedId } },
        ],
      },
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-current-update',
            name: 'update_interactive_lab',
            arguments: {
              labId: selectedId,
              html: VALID_UPDATE_HTML,
              summary: '给当前实验加开关',
            },
          },
        ],
      },
      { scene: 'tutor', text: '已更新当前选中的课件。' },
      { scene: 'tutor', text: '这是针对当前课件的里程碑引导。' },
    ];
    const ctx = createIntegrationTestContext(script, { defaultAuth: true });

    try {
      const session = await createSession(ctx, '多课件当前目标');
      await ctx.database.pool.query(
        `INSERT INTO interactive_labs (id, session_id, title, section_id, objective, prompt, html, status)
         VALUES
           ($1::uuid, $2::uuid, '当前选中的课件', 'current-section', '当前目标', 'current requirements', $4, 'ready'),
           ($3::uuid, $2::uuid, '另一份课件', 'other-section', '其他目标', 'other requirements', $5, 'ready')`,
        [selectedId, session.id, otherId, INITIAL_HTML, INITIAL_HTML],
      );

      const turn = await postTurn(ctx, session.id, '给这个实验加一个开关', selectedId);
      expect(turn.some((e) => e.payload.type === 'lab_updated')).toBe(true);
      const firstRequest = JSON.stringify(ctx.fakeLlm.requests[0]?.context.messages ?? []);
      expect(firstRequest).toContain(`[当前选中交互课件] labId=${selectedId}`);
      expect(firstRequest).toContain(`labId=${otherId}`);

      const selected = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${selectedId}`)).json(),
      );
      expect(selected.id).toBe(selectedId);
      expect(selected.sectionId).toBe('current-section');
      expect(selected.html).toContain('Saved updated lab v2');
      const other = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${otherId}`)).json(),
      );
      expect(other.html).toContain('Saved initial lab v1');

      const beforeMilestone = ctx.fakeLlm.requests.length;
      const milestoneRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          labId: selectedId,
          milestone: { kind: 'checkpoint', summary: '完成后检查当前课件的开关' },
        }),
      });
      expect(milestoneRes.status).toBe(200);
      await milestoneRes.text();
      const milestoneRequest = JSON.stringify(
        ctx.fakeLlm.requests.slice(beforeMilestone)[0]?.context.messages ?? [],
      );
      expect(milestoneRequest).toContain(`[当前选中交互课件] labId=${selectedId}`);
      expect(milestoneRequest).toContain('[里程碑唤醒事件] kind=checkpoint');
    } finally {
      await ctx.cleanup();
    }
  });

  it('rejects reading and updating a lab from another session without leaking its source or changing it', async () => {
    const script: FakePiScriptStep[] = [
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-create-a',
            name: 'create_interactive_lab',
            arguments: {
              title: '会话 A 的课件',
              objective: '验证跨会话隔离',
              html: INITIAL_HTML,
            },
          },
        ],
      },
      { scene: 'tutor', text: '会话 A 课件已创建。' },
      {
        scene: 'tutor',
        toolCalls: [
          { id: 'tc-cross-read', name: 'read_interactive_lab', arguments: { labId: '' } },
        ],
      },
      {
        scene: 'tutor',
        toolCalls: [
          {
            id: 'tc-cross-update',
            name: 'update_interactive_lab',
            arguments: { labId: '', html: CROSS_SESSION_HTML, summary: '跨会话修订' },
          },
        ],
      },
      { scene: 'tutor', text: '无法访问其他会话的课件。' },
    ];
    const ctx = createIntegrationTestContext(script, { defaultAuth: true });

    try {
      const sessionA = await createSession(ctx, '会话 A');
      const sessionB = await createSession(ctx, '会话 B');
      await postTurn(ctx, sessionA.id, '创建一个课件');
      const detailA = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${sessionA.id}`)).json(),
      );
      const labAId = detailA.labs[0]!.id;
      for (const stepIndex of [2, 3]) {
        script[stepIndex]!.toolCalls![0]!.arguments.labId = labAId;
      }

      const beforeTurnB = ctx.fakeLlm.requests.length;
      const turnB = await postTurn(ctx, sessionB.id, '读取并修改会话 A 的课件');
      const requestsB = ctx.fakeLlm.requests.slice(beforeTurnB);
      expect(requestsB).toHaveLength(3);
      // Read result must not leak session A's HTML
      expect(toolResultText(requestsB[1], 'read_interactive_lab')).not.toContain(
        'Saved initial lab v1',
      );
      expect(toolResultText(requestsB[1], 'read_interactive_lab')).toContain(
        '当前会话中不存在课件',
      );
      expect(toolResultText(requestsB[2], 'update_interactive_lab')).toContain(
        '当前会话中不存在课件',
      );
      expect(turnB.some((e) => e.payload.type === 'lab_updated')).toBe(false);
      expect(turnB.some((e) => e.payload.type === 'lab_generated')).toBe(false);
      expect(turnB.some((e) => e.payload.type === 'tool_end' && e.payload.isError)).toBe(true);

      const savedA = InteractiveLabSchema.parse(
        await (await ctx.app.request(`/api/labs/${labAId}`)).json(),
      );
      expect(savedA.html).toContain('Saved initial lab v1');
      expect(savedA.html).not.toContain('Cross session candidate');
      const detailB = SessionDetailResponseSchema.parse(
        await (await ctx.app.request(`/api/sessions/${sessionB.id}`)).json(),
      );
      expect(detailB.labs).toHaveLength(0);
    } finally {
      await ctx.cleanup();
    }
  });
});
