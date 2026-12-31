import { and, eq, gt } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { userSessions, users } from '../db/schema.js';

/** 数据库用户实体行 */
export type UserRow = typeof users.$inferSelect;
/** 数据库 Session 实体行 */
export type UserSessionRow = typeof userSessions.$inferSelect;

/** 有效 Session 关联的用户视图 */
export interface SessionWithUser {
  /** Session 记录主键（UUID） */
  sessionId: string;
  /** Session 过期时间 */
  expiresAt: Date;
  /** 关联用户行 */
  user: UserRow;
}

/** 认证相关持久化仓储接口 */
export interface AuthRepository {
  /** 按规范化邮箱查询用户 */
  findUserByEmail(email: string): Promise<UserRow | null>;
  /** 按主键查询用户 */
  findUserById(id: string): Promise<UserRow | null>;
  /** 创建新用户记录 */
  createUser(input: { email: string; passwordHash: string }): Promise<UserRow>;
  /** 写入一条新的服务端 Session 记录（仅保存 Token 哈希） */
  createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<UserSessionRow>;
  /** 根据 Token 哈希查询尚未过期的 Session 与所属用户 */
  findValidSessionWithUser(tokenHash: string, now?: Date): Promise<SessionWithUser | null>;
  /** 根据 Token 哈希删除指定 Session（退出登录即刻吊销） */
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
  /** 更新指定 Session 的最近活跃时间 */
  touchSession(sessionId: string, now?: Date): Promise<void>;
}

/**
 * 创建基于 PostgreSQL + Drizzle 的认证持久化仓储。
 * @param database 数据库客户端
 * @returns
 */
export function createAuthRepository(database: DatabaseClient): AuthRepository {
  const { db } = database;

  return {
    async findUserByEmail(email) {
      const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      return row ?? null;
    },

    async findUserById(id) {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      return row ?? null;
    },

    async createUser({ email, passwordHash }) {
      const [row] = await db.insert(users).values({ email, passwordHash }).returning();
      if (!row) {
        throw new Error('Failed to insert user record');
      }
      return row;
    },

    async createSession({ userId, tokenHash, expiresAt }) {
      const [row] = await db
        .insert(userSessions)
        .values({ userId, tokenHash, expiresAt })
        .returning();
      if (!row) {
        throw new Error('Failed to insert user session record');
      }
      return row;
    },

    async findValidSessionWithUser(tokenHash, now = new Date()) {
      const [row] = await db
        .select({
          sessionId: userSessions.id,
          expiresAt: userSessions.expiresAt,
          user: users,
        })
        .from(userSessions)
        .innerJoin(users, eq(userSessions.userId, users.id))
        .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)))
        .limit(1);
      return row ?? null;
    },

    async deleteSessionByTokenHash(tokenHash) {
      await db.delete(userSessions).where(eq(userSessions.tokenHash, tokenHash));
    },

    async touchSession(sessionId, now = new Date()) {
      await db.update(userSessions).set({ lastSeenAt: now }).where(eq(userSessions.id, sessionId));
    },
  };
}
