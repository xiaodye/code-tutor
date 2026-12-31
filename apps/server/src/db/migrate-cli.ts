import { loadEnv } from '../config/env.js';
import { createDatabaseClient } from './client.js';
import { runMigrations } from './migrate.js';

const env = loadEnv();
const database = createDatabaseClient(env.DATABASE_URL);

try {
  await runMigrations(database);
  console.log('[warm-tutor/db] migrations applied');
} catch (error) {
  console.error('[warm-tutor/db] migrations failed:', error);
  process.exitCode = 1;
} finally {
  await database.close();
}
