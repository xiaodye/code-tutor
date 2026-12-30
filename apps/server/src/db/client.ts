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
