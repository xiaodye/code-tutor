import { zValidator } from '@hono/zod-validator';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';

/**
 * 校验旧接口的 JSON 请求体，保持无 Content-Type 或声明其他媒体类型时仍解析 JSON 的行为。
 * @param schema 请求体 Schema
 * @param fallbackMessage Schema 无错误详情时的响应消息
 * @returns
 */
export function validateLegacyJson<T extends z.ZodObject>(schema: T, fallbackMessage: string) {
  return createMiddleware<{}, string, { out: { json: z.output<T> } }>(async (c, next) => {
    const result = schema.safeParse(await c.req.json().catch(() => null));
    if (!result.success) {
      return c.json(
        { code: 'VALIDATION_ERROR', message: result.error.issues[0]?.message ?? fallbackMessage },
        400,
      );
    }
    c.req.addValidatedData('json', result.data);
    await next();
  });
}

/**
 * 校验资源路径中的 UUID，并保留该资源的错误码与消息。
 * @param key 路径参数名称
 * @param code 资源级错误码
 * @param label 资源中文名称
 * @returns
 */
function validateUuidParam<K extends string>(key: K, code: string, label: string) {
  const schema = z.object({ [key]: z.uuid() } as Record<K, z.ZodUUID>);
  return zValidator('param', schema, (result, c) => {
    if (!result.success) return c.json({ code, message: label + ' ID 必须为合法 UUID。' }, 400);
  });
}

/** 校验会话路径中的 id。 */
export const validateSessionId = validateUuidParam('id', 'INVALID_SESSION_ID', '会话');
/** 校验课件路径中的 id。 */
export const validateLabId = validateUuidParam('id', 'INVALID_LAB_ID', '课件');
/** 校验回合路径中的 turnId。 */
export const validateTurnId = validateUuidParam('turnId', 'INVALID_TURN_ID', '回合');
