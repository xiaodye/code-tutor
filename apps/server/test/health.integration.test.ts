import { HealthResponseSchema } from '@warm-tutor/shared';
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
    expect(res.headers.get('cache-control')).toBe('private, no-store');

    const payload = HealthResponseSchema.parse(await res.json());
    expect(payload.status).toBe('ok');
    expect(payload.services.postgres.ok).toBe(true);
    expect(payload.services.redis.ok).toBe(true);
    expect(payload.services.postgres.latencyMs).toBeGreaterThanOrEqual(0);
    expect(payload.services.redis.latencyMs).toBeGreaterThanOrEqual(0);
  });
});
