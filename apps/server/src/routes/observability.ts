import { Hono } from 'hono';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import type { LedgerService } from '../services/ledger.service.js';

/**
 * 创建可观测性与细粒度 Token 账本查询路由组（强制登录且仅统计当前用户）。
 * @param ledgerService Token 账本服务实例
 * @returns
 */
export function createObservabilityRoutes(ledgerService: LedgerService) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use('/observability/ledger', requireAuth);

  router.get('/observability/ledger', async (c) => {
    const user = c.get('currentUser')!;
    const summary = await ledgerService.getSummary(user.id);
    return c.json(summary, 200);
  });

  return router;
}
