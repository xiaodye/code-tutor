import { validateLegacyJson } from '../middleware/request-validation.js';
import { SaveModelConfigInputSchema } from '@warm-tutor/shared';
import { Hono } from 'hono';
import { requireAuth, type AuthVariables } from '../middleware/auth.js';
import type { ModelConfigService } from '../services/model-config.service.js';

/**
 * 创建 `/api/model-config` 加密模型配置路由（全部接口强制登录，永不回传明文 Key 或密文）。
 * @param modelConfigService 模型配置业务服务
 * @returns
 */
export function createModelConfigRoutes(modelConfigService: ModelConfigService) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.use('/model-config', requireAuth);

  router.get('/model-config', async (c) => {
    const user = c.get('currentUser')!;
    const result = await modelConfigService.getPublicConfig(user.id);
    return c.json(result, 200);
  });

  router.put(
    '/model-config',
    validateLegacyJson(SaveModelConfigInputSchema, '模型配置参数校验失败'),
    async (c) => {
      const user = c.get('currentUser')!;
      const config = await modelConfigService.saveConfig(user.id, c.req.valid('json'));
      return c.json({ configured: true, config }, 200);
    },
  );

  router.delete('/model-config', async (c) => {
    const user = c.get('currentUser')!;
    const deleted = await modelConfigService.deleteConfig(user.id);
    return c.json({ deleted }, 200);
  });

  return router;
}
