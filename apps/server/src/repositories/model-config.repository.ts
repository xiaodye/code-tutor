import { eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client.js';
import { userModelConfigs } from '../db/schema.js';

/** 数据库用户模型配置实体行 */
export type UserModelConfigRow = typeof userModelConfigs.$inferSelect;

/** 写入或更新用户模型配置记录入参 */
export interface UpsertUserModelConfigInput {
  /** 所属用户主键（UUID） */
  userId: string;
  /** 模型提供商标识 */
  provider: string;
  /** 模型名称 */
  model: string;
  /** 可选自定义兼容接口地址 */
  baseUrl: string | null;
  /** AES-256-GCM 加密后的 API Key 密文 */
  apiKeyCiphertext: string | null;
  /** API Key 末尾 4 位掩码 */
  apiKeyLast4: string | null;
}

/** 用户大模型配置持久化仓储接口 */
export interface ModelConfigRepository {
  /** 按用户主键读取模型配置记录 */
  findByUserId(userId: string): Promise<UserModelConfigRow | null>;
  /** 新增或覆盖保存指定用户的当前生效模型配置 */
  upsert(input: UpsertUserModelConfigInput): Promise<UserModelConfigRow>;
  /** 删除指定用户的模型配置记录 */
  deleteByUserId(userId: string): Promise<boolean>;
}

/**
 * 创建基于 PostgreSQL + Drizzle 的用户模型配置仓储。
 * @param database 数据库客户端
 * @returns
 */
export function createModelConfigRepository(database: DatabaseClient): ModelConfigRepository {
  const { db } = database;

  return {
    async findByUserId(userId) {
      const [row] = await db
        .select()
        .from(userModelConfigs)
        .where(eq(userModelConfigs.userId, userId))
        .limit(1);
      return row ?? null;
    },

    async upsert(input) {
      const now = new Date();
      const [row] = await db
        .insert(userModelConfigs)
        .values({
          userId: input.userId,
          provider: input.provider,
          model: input.model,
          baseUrl: input.baseUrl,
          apiKeyCiphertext: input.apiKeyCiphertext,
          apiKeyLast4: input.apiKeyLast4,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: userModelConfigs.userId,
          set: {
            provider: input.provider,
            model: input.model,
            baseUrl: input.baseUrl,
            apiKeyCiphertext: input.apiKeyCiphertext,
            apiKeyLast4: input.apiKeyLast4,
            updatedAt: now,
          },
        })
        .returning();
      if (!row) {
        throw new Error('Failed to upsert user model config');
      }
      return row;
    },

    async deleteByUserId(userId) {
      const deleted = await db
        .delete(userModelConfigs)
        .where(eq(userModelConfigs.userId, userId))
        .returning({ userId: userModelConfigs.userId });
      return deleted.length > 0;
    },
  };
}
