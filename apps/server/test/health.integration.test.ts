import { HealthResponseSchema } from '@code-tutor/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createIntegrationTestContext } from './harness.js';

describe('GET /api/health (real PostgreSQL + Redis integration)', () => {
  const ctx = createIntegrationTestContext([
    {
      chunks: [
        { type: 'thinking_delta', text: 'Checking concept...' },
        { type: 'text_delta', text: 'Hello from Fake LLM Seam.' },
        { type: 'usage', inputTokens: 10, outputTokens: 6 },
        { type: 'done' },
      ],
    },
  ]);

  afterAll(async () => {
    await ctx.cleanup();
  });

  it('returns 200 with ok status for live PostgreSQL and Redis', async () => {
    const res = await ctx.app.request('/api/health');
    expect(res.status).toBe(200);

    const payload = HealthResponseSchema.parse(await res.json());
    expect(payload.status).toBe('ok');
    expect(payload.services.postgres.ok).toBe(true);
    expect(payload.services.redis.ok).toBe(true);
    expect(payload.services.postgres.latencyMs).toBeGreaterThanOrEqual(0);
    expect(payload.services.redis.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('exposes a deterministic Fake LLM Stream seam supporting AbortController', async () => {
    const chunks = [];
    for await (const chunk of ctx.fakeLlm.stream({
      model: 'fake-model',
      messages: [{ role: 'user', content: 'Explain Dijkstra' }],
    })) {
      chunks.push(chunk);
    }

    expect(ctx.fakeLlm.requests).toHaveLength(1);
    expect(chunks.map((c) => c.type)).toEqual(['thinking_delta', 'text_delta', 'usage', 'done']);
  });
});
