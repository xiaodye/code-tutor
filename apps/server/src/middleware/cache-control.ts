import type { MiddlewareHandler } from 'hono';

/**
 * 为 API 响应设置默认的私有禁用缓存策略。
 * 仅当下游路由未显式声明 Cache-Control 时补默认值，保留 SSE 的 no-cache, no-transform
 * 等路由级策略；跳过 CORS 预检请求，避免干扰浏览器对预检结果的缓存。
 * @param c Hono 请求上下文
 * @param next 下游处理器
 * @returns
 */
export const noStoreApiResponses: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.req.method !== 'OPTIONS' && !c.res.headers.has('Cache-Control')) {
    c.header('Cache-Control', 'private, no-store');
  }
};
