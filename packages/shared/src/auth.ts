import { z } from 'zod';

/** 邮箱 + 密码规范化校验 Schema（统一 trim 并转为小写） */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('请输入有效的电子邮箱地址')
  .max(254);

/** 密码最小长度校验 Schema（至少 8 位） */
export const PasswordSchema = z
  .string()
  .min(8, '密码长度至少为 8 位')
  .max(128, '密码长度不能超过 128 位');

/** 当前登录用户的公开脱敏信息 Schema（绝不含 passwordHash） */
export const AuthUserSchema = z.object({
  /** 用户主键（UUID） */
  id: z.string().uuid(),
  /** 用户规范化邮箱地址（小写、已 trim） */
  email: z.string().email(),
  /** 账号创建时间（ISO-8601 UTC 字符串） */
  createdAt: z.string(),
});
/** 当前登录用户的公开脱敏信息 */
export type AuthUser = z.infer<typeof AuthUserSchema>;

/** 用户注册请求入参 Schema */
export const RegisterInputSchema = z.object({
  /** 注册邮箱地址（服务端自动 trim 并转小写） */
  email: EmailSchema,
  /** 注册密码（至少 8 位） */
  password: PasswordSchema,
});
/** 用户注册请求入参 */
export type RegisterInput = z.infer<typeof RegisterInputSchema>;

/** 用户登录请求入参 Schema */
export const LoginInputSchema = z.object({
  /** 登录邮箱地址（服务端自动 trim 并转小写） */
  email: EmailSchema,
  /** 登录密码（非空字符串） */
  password: z.string().min(1, '请输入密码').max(128),
});
/** 用户登录请求入参 */
export type LoginInput = z.infer<typeof LoginInputSchema>;

/** 认证接口统一响应体 Schema（register / login / me） */
export const AuthResponseSchema = z.object({
  /** 当前已认证用户的公开信息 */
  user: AuthUserSchema,
});
/** 认证接口统一响应体 */
export type AuthResponse = z.infer<typeof AuthResponseSchema>;
