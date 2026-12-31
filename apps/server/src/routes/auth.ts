import { LoginInputSchema, RegisterInputSchema } from '@warm-tutor/shared';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { clearSessionCookie, setSessionCookie, type AuthVariables } from '../middleware/auth.js';
import { AuthError, SESSION_COOKIE_NAME, type AuthService } from '../services/auth.service.js';

/**
 * 创建 `/api/auth/*` 轻量认证路由（注册、登录、退出、当前用户信息）。
 * @param authService 认证服务实例
 * @returns
 */
export function createAuthRoutes(authService: AuthService) {
  const router = new Hono<{ Variables: AuthVariables }>();

  router.post('/auth/register', async (c) => {
    const rawBody = await c.req.json().catch(() => null);
    const parsed = RegisterInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? '注册参数校验失败',
        },
        400,
      );
    }

    try {
      const result = await authService.register(parsed.data);
      setSessionCookie(c, result.sessionToken);
      return c.json({ user: result.user }, 201);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json({ code: err.code, message: err.message }, err.status);
      }
      throw err;
    }
  });

  router.post('/auth/login', async (c) => {
    const rawBody = await c.req.json().catch(() => null);
    const parsed = LoginInputSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message ?? '登录参数校验失败',
        },
        400,
      );
    }

    try {
      const result = await authService.login(parsed.data);
      setSessionCookie(c, result.sessionToken);
      return c.json({ user: result.user }, 200);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json({ code: err.code, message: err.message }, err.status);
      }
      throw err;
    }
  });

  router.post('/auth/logout', async (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    await authService.logout(token);
    clearSessionCookie(c);
    return c.json({ ok: true }, 200);
  });

  router.get('/auth/me', (c) => {
    const user = c.get('currentUser');
    if (!user) {
      return c.json({ code: 'UNAUTHORIZED', message: '未登录' }, 401);
    }
    return c.json({ user }, 200);
  });

  return router;
}
