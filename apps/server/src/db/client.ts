import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export interface DatabaseClient {
  pool: Pool;
  db: NodePgDatabase<typeof schema>;
  ping: () => Promise<number>;
  close: () => Promise<void>;
}

export function createDatabaseClient(connectionString: string): DatabaseClient {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 3000,
    max: 10,
  });
  // pg-pool 会在空闲连接被服务端/管理员终止时 emit('error')；未监听会变成未捕获异常。
  pool.on('error', (error) => {
    console.error('[code-tutor/db] Unexpected error on idle PostgreSQL client:', error);
  });

  const db = drizzle(pool, { schema });

  return {
    pool,
    db,
    async ping() {
      const start = performance.now();
      await pool.query('SELECT 1');
      return Math.round(performance.now() - start);
    },
    async close() {
      await pool.end();
    },
  };
}
