import { HealthResponseSchema } from '@code-tutor/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { createIntegrationTestContext } from './harness.js';

describe('GET /api/health (real PostgreSQL + Redis integration)', () => {
  const ctx = createIntegrationTestContext();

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
});
