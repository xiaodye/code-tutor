import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Pool, PoolClient } from 'pg';
import type { DatabaseClient } from './client.js';
import * as schema from './schema.js';

/** 串行化多进程并发迁移的 PostgreSQL advisory lock 键（沿用旧 bootstrap 键以兼容滚动升级） */
const MIGRATION_LOCK_KEY = 72_400_101;

/** 迁移目录绝对路径（按模块相对解析，源码与 dist 运行都指向 apps/server/drizzle） */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../drizzle', import.meta.url));

/**
 * 生成脱敏后的数据库目标描述（协议、用户、主机、端口、库名），用于迁移失败诊断。
 * @param pool PostgreSQL 连接池
 * @returns 不含密码与查询参数的连接目标描述
 */
function describeDatabaseTarget(pool: Pool): string {
  const connectionString = pool.options.connectionString;
  if (!connectionString) return 'postgresql (connection target unavailable)';
  try {
    const url = new URL(connectionString);
    const user = url.username ? `${url.username}@` : '';
    const port = url.port ? `:${url.port}` : '';
    return `${url.protocol}//${user}${url.hostname}${port}${url.pathname}`;
  } catch {
    return 'postgresql (unparseable connection string, redacted)';
  }
}

/**
 * 在专用数据库连接上持有 PostgreSQL advisory lock 后执行全部待应用迁移。
 * 迁移失败时抛出包含迁移目录、脱敏连接目标与底层错误的异常，由启动入口终止进程。
 * @param database 应用数据库客户端
 * @param migrationsFolder 可选迁移目录，默认使用模块相对的 drizzle 目录
 */
export async function runMigrations(
  database: DatabaseClient,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const target = describeDatabaseTarget(database.pool);
  let client: PoolClient | undefined;
  try {
    client = await database.pool.connect();
    // 锁与 migrator 必须在同一会话上，才能让 server/worker/测试进程并发启动时真正串行。
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    try {
      const migrationDatabase = drizzle(client, { schema });
      await migrate(migrationDatabase, { migrationsFolder });
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {
        // 连接异常断开时 PostgreSQL 会自动释放会话级锁。
      });
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `[warm-tutor/db] 数据库迁移失败（目录: ${migrationsFolder}，目标: ${target}）: ${detail}`,
      { cause: error },
    );
  } finally {
    client?.release();
  }
}
