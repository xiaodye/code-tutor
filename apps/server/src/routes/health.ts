import { Hono } from 'hono';
import type { createHealthService } from '../services/health.service.js';

export function createHealthRoutes(healthService: ReturnType<typeof createHealthService>) {
  const router = new Hono();

  router.get('/health', async (c) => {
    const result = await healthService.check();
    const httpStatus = result.status === 'ok' ? 200 : 503;
    return c.json(result, httpStatus);
  });

  return router;
}
