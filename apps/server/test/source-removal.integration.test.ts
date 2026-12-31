import { LearningSessionSchema } from '@code-tutor/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureSchema } from '../src/db/bootstrap.js';
import { createWorkerRuntime } from '../src/queue/worker-runtime.js';
import { createIntegrationTestContext } from './harness.js';

describe('Retired source stage removal & agent tool contraction', () => {
  const ctx = createIntegrationTestContext(
    [
      {
        chunks: [
          { type: 'text_delta', text: '让我们从松弛操作的不变量开始思考。' },
          { type: 'usage', inputTokens: 15, outputTokens: 12 },
          { type: 'done' },
        ],
      },
    ],
    { defaultAuth: true },
  );
  const cleanupSessionIds: string[] = [];

  beforeAll(async () => {
    await ensureSchema(ctx.database.pool);
  });

  afterAll(async () => {
    if (cleanupSessionIds.length > 0) {
      await ctx.database.pool.query('DELETE FROM learning_sessions WHERE id = ANY($1::uuid[])', [
        cleanupSessionIds,
      ]);
    }
    await ctx.cleanup();
  });

  it('returns 404 for retired /api/sources/* routes', async () => {
    const listRes = await ctx.app.request('/api/sources/workspaces');
    expect(listRes.status).toBe(404);

    const localRes = await ctx.app.request('/api/sources/local', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rootPath: '/tmp' }),
    });
    expect(localRes.status).toBe(404);

    const githubRes = await ctx.app.request('/api/sources/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoUrl: 'https://github.com/octocat/Hello-World' }),
    });
    expect(githubRes.status).toBe(404);
  });

  it('exposes only generate_interactive_lab to Pi Agent without source navigation tools or prompts', async () => {
    const createRes = await ctx.app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '纯概念教学测试会话',
        modelProvider: 'openai',
        modelName: 'gpt-4.1',
      }),
    });
    expect(createRes.status).toBe(201);
    const session = LearningSessionSchema.parse(await createRes.json());
    cleanupSessionIds.push(session.id);

    expect('activeWorkspaceId' in session).toBe(false);

    const turnRes = await ctx.app.request(`/api/sessions/${session.id}/turns`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '为什么 Dijkstra 不能处理负权边？',
        modelConfig: {
          provider: 'openai',
          model: 'gpt-4.1',
          apiKey: 'sk-test-no-source-tools',
        },
      }),
    });
    expect(turnRes.status).toBe(200);
    await turnRes.text();

    const firstReq = ctx.fakeLlm.requests[0];
    expect(firstReq).toBeDefined();
    expect(firstReq?.toolNames).toContain('generate_interactive_lab');
    expect(firstReq?.toolNames).not.toContain('list_source_tree');
    expect(firstReq?.toolNames).not.toContain('read_source_file');
    expect(firstReq?.toolNames).not.toContain('search_source_code');
    expect(firstReq?.systemPrompt).not.toContain('list_source_tree');
    expect(firstReq?.systemPrompt).not.toContain('[path:startLine-endLine]');
  });

  it('initializes and cleanly closes the retained BullMQ worker runtime skeleton', async () => {
    const runtime = createWorkerRuntime({
      redisUrl: ctx.redisUrl,
      deadLetterQueueName: `codetutor-dlq-test-${Date.now()}`,
    });
    await expect(runtime.waitUntilReady()).resolves.toBeUndefined();
    await expect(runtime.close()).resolves.toBeUndefined();
  });
});
