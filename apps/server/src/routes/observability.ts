import { Hono } from 'hono';
import type { LedgerService } from '../services/ledger.service.js';

/**
 * 创建可观测性与细粒度 Token 账本查询路由组。
 * @param ledgerService Token 账本服务实例
 * @returns
 */
export function createObservabilityRoutes(ledgerService: LedgerService) {
  const router = new Hono();

  router.get('/observability/ledger', async (c) => {
    const summary = await ledgerService.getSummary();
    return c.json(summary, 200);
  });

  return router;
}
