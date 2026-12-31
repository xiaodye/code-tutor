import type { AuthUser } from '@code-tutor/shared';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  type AuthService,
} from '../services/auth.service.js';

/** 挂载在 Hono 上下文中的认证变量映射 */
export interface AuthVariables {
  /** 当前请求通过 Cookie 解析出的已登录用户（未登录为 null） */
  currentUser: AuthUser | null;
}

/**
 * 判断当前请求是否处于 HTTPS（含反向代理 `x-forwarded-proto: https`）环境。
 * @param c Hono 请求上下文
 * @returns
 */
export function isSecureRequest(c: Context): boolean {
  const forwardedProto = c.req.header('x-forwarded-proto');
  if (forwardedProto) {
    const firstProto = forwardedProto.split(',')[0]?.trim().toLowerCase();
    if (firstProto === 'https') return true;
  }
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * 将 Session Token 写入 `HttpOnly; SameSite=Lax` Cookie（HTTPS 下自动启用 `Secure`）。
 * @param c Hono 请求上下文
 * @param token 原始 Session Token
 */
export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
    secure: isSecureRequest(c),
  });
}

/**
 * 清除客户端 `ct_session` Cookie。
 * @param c Hono 请求上下文
 */
export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    secure: isSecureRequest(c),
  });
}

/**
 * 创建可选解析登录态中间件：存在有效 Session Cookie 时写入 `currentUser`，否则设为 `null`。
 * @param authService 认证服务实例
 * @returns
 */
export function createResolveAuthMiddleware(
  authService: AuthService,
): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const user = await authService.getUserBySessionToken(token);
    c.set('currentUser', user);
    await next();
  };
}

/**
 * 强制登录态中间件：未登录时统一返回 `401 UNAUTHORIZED`。
 * @param c Hono 请求上下文
 * @param next 下游处理器
 * @returns
 */
export const requireAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (c, next) => {
  const user = c.get('currentUser');
  if (!user) {
    return c.json({ code: 'UNAUTHORIZED', message: '请先登录后再访问此资源' }, 401);
  }
  await next();
};
