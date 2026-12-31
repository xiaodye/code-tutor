import type { AuthUser, LoginInput, RegisterInput } from '@warm-tutor/shared';
import type { AuthRepository, UserRow } from '../repositories/auth.repository.js';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from '../security/crypto.js';

/** Session 默认有效期（30 天，秒） */
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;
/** Session  Cookie 名称 */
export const SESSION_COOKIE_NAME = 'ct_session';

/** 认证业务领域错误 */
export class AuthError extends Error {
  /** HTTP 状态码 */
  readonly status: 401 | 409;
  /** 机器可读错误码 */
  readonly code: 'INVALID_CREDENTIALS' | 'EMAIL_ALREADY_EXISTS';

  constructor(
    status: 401 | 409,
    code: 'INVALID_CREDENTIALS' | 'EMAIL_ALREADY_EXISTS',
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

/** 认证成功后的内部返回结果（包含需写入 HttpOnly Cookie 的原始 Token） */
export interface AuthSessionResult {
  /** 对外公开的脱敏用户信息 */
  user: AuthUser;
  /** 密码学安全的原始 Session Token（仅用于 Set-Cookie） */
  sessionToken: string;
  /** Session 过期时间 */
  expiresAt: Date;
}

/** 轻量邮箱 + 密码认证服务接口 */
export interface AuthService {
  /** 注册新用户并自动创建 30 天服务端 Session */
  register(input: RegisterInput): Promise<AuthSessionResult>;
  /** 校验邮箱密码并创建 30 天服务端 Session（失败不泄露账号是否存在） */
  login(input: LoginInput): Promise<AuthSessionResult>;
  /** 注销指定原始 Token 对应的服务端 Session */
  logout(sessionToken: string | undefined): Promise<void>;
  /** 根据原始 Session Token 解析当前有效用户 */
  getUserBySessionToken(sessionToken: string | undefined): Promise<AuthUser | null>;
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: unknown; cause?: { code?: unknown } };
  return candidate.code === '23505' || candidate.cause?.code === '23505';
}

/**
 * 创建轻量邮箱 + 密码认证业务服务。
 * @param authRepo 认证持久化仓储
 * @returns
 */
export function createAuthService(authRepo: AuthRepository): AuthService {
  async function issueSession(user: UserRow): Promise<AuthSessionResult> {
    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
    await authRepo.createSession({ userId: user.id, tokenHash, expiresAt });
    return {
      user: toAuthUser(user),
      sessionToken,
      expiresAt,
    };
  }

  return {
    async register(input) {
      const email = input.email.trim().toLowerCase();
      const existing = await authRepo.findUserByEmail(email);
      if (existing) {
        throw new AuthError(409, 'EMAIL_ALREADY_EXISTS', '该邮箱已注册，请直接登录');
      }

      const passwordHash = await hashPassword(input.password);
      let created: UserRow;
      try {
        created = await authRepo.createUser({ email, passwordHash });
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new AuthError(409, 'EMAIL_ALREADY_EXISTS', '该邮箱已注册，请直接登录');
        }
        throw err;
      }

      return issueSession(created);
    },

    async login(input) {
      const email = input.email.trim().toLowerCase();
      const user = await authRepo.findUserByEmail(email);
      if (!user) {
        throw new AuthError(401, 'INVALID_CREDENTIALS', '邮箱或密码错误');
      }

      const valid = await verifyPassword(input.password, user.passwordHash);
      if (!valid) {
        throw new AuthError(401, 'INVALID_CREDENTIALS', '邮箱或密码错误');
      }

      return issueSession(user);
    },

    async logout(sessionToken) {
      if (!sessionToken) return;
      const tokenHash = hashSessionToken(sessionToken);
      await authRepo.deleteSessionByTokenHash(tokenHash);
    },

    async getUserBySessionToken(sessionToken) {
      if (!sessionToken) return null;
      const tokenHash = hashSessionToken(sessionToken);
      const found = await authRepo.findValidSessionWithUser(tokenHash);
      if (!found) return null;
      return toAuthUser(found.user);
    },
  };
}
