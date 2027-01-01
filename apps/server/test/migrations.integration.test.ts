import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DATABASE_URL } from '../src/config/env.js';
import { createDatabaseClient, type DatabaseClient } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrate.js';

const baseDatabaseUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
const serverRoot = fileURLToPath(new URL('..', import.meta.url));
const bootstrapFixture = readFileSync(
  fileURLToPath(new URL('./fixtures/current-release-bootstrap.sql', import.meta.url)),
  'utf8',
);
const testEncryptionKey = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';

const EXPECTED_TABLES = [
  'concept_edges',
  'concept_nodes',
  'interactive_labs',
  'learning_evidences',
  'learning_sessions',
  'learning_turns',
  'lesson_documents',
  'system_settings',
  'user_model_configs',
  'user_sessions',
  'users',
];

interface TempDatabase {
  name: string;
  url: string;
  admin: Client;
}

function databaseUrlFor(url: string, databaseName: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

async function createTempDatabase(): Promise<TempDatabase> {
  const admin = new Client({ connectionString: databaseUrlFor(baseDatabaseUrl, 'postgres') });
  await admin.connect();
  const name = `warm_tutor_mig_${randomUUID().replaceAll('-', '')}`;
  await admin.query(`CREATE DATABASE "${name}"`);
  return { name, url: databaseUrlFor(baseDatabaseUrl, name), admin };
}

async function dropTempDatabase(temp: TempDatabase): Promise<void> {
  await temp.admin.query(`DROP DATABASE IF EXISTS "${temp.name}" WITH (FORCE)`);
  await temp.admin.end();
}

async function withTempDatabase<T>(
  run: (database: DatabaseClient, url: string) => Promise<T>,
): Promise<T> {
  const temp = await createTempDatabase();
  const database = createDatabaseClient(temp.url);
  try {
    return await run(database, temp.url);
  } finally {
    await Promise.allSettled([database.close()]);
    await dropTempDatabase(temp);
  }
}

interface SchemaColumnsRow {
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
}

interface SchemaIndexesRow {
  tablename: string;
  indexname: string;
  indexdef: string;
}

interface SchemaConstraintsRow {
  table_name: string;
  conname: string;
  contype: string;
  definition: string;
}

interface SchemaSnapshot {
  columns: SchemaColumnsRow[];
  indexes: SchemaIndexesRow[];
  constraints: SchemaConstraintsRow[];
}

async function snapshotSchema(database: DatabaseClient): Promise<SchemaSnapshot> {
  const columns = await database.pool.query<SchemaColumnsRow>(`
    SELECT table_name, column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, column_name
  `);
  const indexes = await database.pool.query<SchemaIndexesRow>(`
    SELECT tablename, indexname, indexdef
    FROM pg_indexes
    WHERE schemaname = 'public'
    ORDER BY tablename, indexname
  `);
  const constraints = await database.pool.query<SchemaConstraintsRow>(`
    SELECT c.relname AS table_name, con.conname, con.contype,
           pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    WHERE con.connamespace = 'public'::regnamespace
    ORDER BY c.relname, con.conname
  `);
  return { columns: columns.rows, indexes: indexes.rows, constraints: constraints.rows };
}

async function migrationRecordCount(database: DatabaseClient): Promise<number> {
  const result = await database.pool.query<{ count: number }>(
    'SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations',
  );
  return result.rows[0]?.count ?? -1;
}

async function listPublicTables(database: DatabaseClient): Promise<string[]> {
  const result = await database.pool.query<{ table_name: string }>(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);
  return result.rows.map((row) => row.table_name);
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for condition');
}

interface SpawnResult {
  code: number | null;
  stdout: string;
  stderr: string;
}

function runProcess(
  args: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs = 20_000,
): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: serverRoot,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Process timed out: ${args.join(' ')}`));
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

describe('Drizzle migrations infrastructure', () => {
  it('initializes an empty database with all tables and idempotent migration records', async () => {
    await withTempDatabase(async (database) => {
      await runMigrations(database);

      expect(await listPublicTables(database)).toEqual(EXPECTED_TABLES);
      expect(await migrationRecordCount(database)).toBe(5);

      // 重复执行不产生新迁移记录，也不改变任何结构。
      const before = await snapshotSchema(database);
      await runMigrations(database);
      expect(await migrationRecordCount(database)).toBe(5);
      expect(await snapshotSchema(database)).toEqual(before);
    });
  });

  it('adopts an existing current-release database without duplicate objects while clearing legacy shared graph data', async () => {
    await withTempDatabase(async (database) => {
      await database.pool.query(bootstrapFixture);
      const userResult = await database.pool.query<{ id: string }>(
        "INSERT INTO users (email, password_hash) VALUES ('existing@example.com', 'hash') RETURNING id",
      );
      const userId = userResult.rows[0]!.id;
      await database.pool.query(
        "INSERT INTO learning_sessions (user_id, title) VALUES ($1, '已有会话')",
        [userId],
      );
      await database.pool.query(
        "INSERT INTO concept_nodes (slug, title) VALUES ('existing-concept', '已有概念')",
      );
      await database.pool.query(`
        INSERT INTO concept_nodes (slug, title) VALUES ('existing-prerequisite', '已有前置概念');
        INSERT INTO concept_edges (prerequisite_id, dependent_id)
          SELECT p.id, d.id FROM concept_nodes p, concept_nodes d
          WHERE p.slug = 'existing-prerequisite' AND d.slug = 'existing-concept';
        INSERT INTO learning_evidences (concept_id, source, verdict, summary)
          SELECT id, '旧证据', 'learning', '旧共享图谱证据'
          FROM concept_nodes WHERE slug = 'existing-concept';
      `);

      await runMigrations(database);

      expect(await migrationRecordCount(database)).toBe(5);
      const sessions = await database.pool.query<{ title: string }>(
        'SELECT title FROM learning_sessions',
      );
      expect(sessions.rows).toEqual([{ title: '已有会话' }]);
      const users = await database.pool.query<{ email: string }>('SELECT email FROM users');
      expect(users.rows).toEqual([{ email: 'existing@example.com' }]);
      // 旧共享图谱无法归属任何用户：节点、证据与依赖边必须被清空，其他业务数据保留。
      const nodes = await database.pool.query<{ slug: string }>('SELECT slug FROM concept_nodes');
      expect(nodes.rows).toEqual([]);
      const evidenceCount = await database.pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM learning_evidences',
      );
      expect(evidenceCount.rows[0]?.count).toBe(0);
      const edgeCount = await database.pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM concept_edges',
      );
      expect(edgeCount.rows[0]?.count).toBe(0);
      const ownershipColumn = await database.pool.query<{ is_nullable: string }>(`
        SELECT is_nullable FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'concept_nodes' AND column_name = 'user_id'
      `);
      expect(ownershipColumn.rows).toEqual([{ is_nullable: 'NO' }]);
      const slugIndex = await database.pool.query<{ indexdef: string }>(`
        SELECT indexdef FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'concept_nodes'
          AND indexname = 'concept_nodes_user_slug_unique_idx'
      `);
      expect(slugIndex.rows[0]?.indexdef).toContain('UNIQUE INDEX');
      expect(slugIndex.rows[0]?.indexdef).toContain('(user_id, slug)');
      const legacySlugConstraint = await database.pool.query<{ count: number }>(`
        SELECT count(*)::int AS count FROM pg_constraint
        WHERE conname = 'concept_nodes_slug_key' AND connamespace = 'public'::regnamespace
      `);
      expect(legacySlugConstraint.rows[0]?.count).toBe(0);

      const adoptedSnapshot = await snapshotSchema(database);
      await withTempDatabase(async (freshDatabase) => {
        await runMigrations(freshDatabase);
        expect(adoptedSnapshot).toEqual(await snapshotSchema(freshDatabase));
      });

      const owner = await database.pool.query<{ id: string }>(
        "SELECT id FROM users WHERE email = 'existing@example.com'",
      );
      await database.pool.query(
        "INSERT INTO concept_nodes (user_id, slug, title) VALUES ($1, 'owned-concept', '有主概念')",
        [owner.rows[0]!.id],
      );
      await runMigrations(database);
      expect(await migrationRecordCount(database)).toBe(5);
      const sessionsAfterRestart = await database.pool.query<{ title: string }>(
        'SELECT title FROM learning_sessions',
      );
      expect(sessionsAfterRestart.rows).toEqual([{ title: '已有会话' }]);
      const nodesAfterRestart = await database.pool.query<{ slug: string }>(
        'SELECT slug FROM concept_nodes',
      );
      expect(nodesAfterRestart.rows).toEqual([{ slug: 'owned-concept' }]);
    });
  });

  it('upgrades a legacy database to the current schema while retiring old tables/columns', async () => {
    await withTempDatabase(async (database) => {
      await database.pool.query(bootstrapFixture);
      await database.pool.query(`
        DROP INDEX IF EXISTS learning_sessions_user_updated_idx;
        ALTER TABLE learning_sessions DROP CONSTRAINT IF EXISTS learning_sessions_user_id_users_id_fk;
        ALTER TABLE learning_sessions DROP COLUMN IF EXISTS user_id;
        ALTER TABLE concept_nodes DROP COLUMN IF EXISTS source_session_id;
        ALTER TABLE concept_nodes DROP COLUMN IF EXISTS source_section_id;
        ALTER TABLE learning_sessions DROP COLUMN IF EXISTS active_lab_id;
        ALTER TABLE learning_turns DROP COLUMN IF EXISTS research_steps;
        ALTER TABLE learning_turns DROP COLUMN IF EXISTS change_cards;
        ALTER TABLE learning_turns DROP COLUMN IF EXISTS selection_quote;
        ALTER TABLE interactive_labs DROP COLUMN IF EXISTS section_id;
        ALTER TABLE interactive_labs ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE lesson_documents ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
        CREATE TABLE lesson_revisions (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
        CREATE TABLE interactive_lab_versions (id UUID PRIMARY KEY DEFAULT gen_random_uuid());

        INSERT INTO users (email, password_hash) VALUES ('legacy@example.com', 'hash');
        INSERT INTO concept_nodes (slug, title) VALUES ('legacy-node', 'Legacy Node');
        INSERT INTO learning_sessions (title) VALUES ('legacy unowned session');
        INSERT INTO learning_turns (session_id, role, content)
          SELECT id, 'user', 'hi' FROM learning_sessions;
        INSERT INTO interactive_labs (session_id, title, html)
          SELECT id, 'lab', '<html></html>' FROM learning_sessions;
        INSERT INTO lesson_documents (session_id, title)
          SELECT id, 'lesson' FROM learning_sessions;
        INSERT INTO lesson_revisions DEFAULT VALUES;
        INSERT INTO interactive_lab_versions DEFAULT VALUES;
      `);

      await runMigrations(database);

      const oldTables = await database.pool.query<{ reg: string | null; legacy: string | null }>(
        "SELECT to_regclass('public.lesson_revisions')::text AS reg, to_regclass('public.interactive_lab_versions')::text AS legacy",
      );
      expect(oldTables.rows).toEqual([{ reg: null, legacy: null }]);
      const versionColumns = await database.pool.query<{ count: number }>(`
        SELECT count(*)::int AS count
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('lesson_documents', 'interactive_labs')
          AND column_name = 'version'
      `);
      expect(versionColumns.rows[0]?.count).toBe(0);
      expect(await listPublicTables(database)).toEqual(EXPECTED_TABLES);

      const addedColumns = await database.pool.query<{ table_name: string; column_name: string }>(`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (table_name, column_name) IN (
            ('concept_nodes', 'source_session_id'),
            ('concept_nodes', 'source_section_id'),
            ('learning_sessions', 'active_lab_id'),
            ('learning_sessions', 'user_id'),
            ('learning_turns', 'research_steps'),
            ('learning_turns', 'change_cards'),
            ('learning_turns', 'selection_quote'),
            ('interactive_labs', 'section_id')
          )
        ORDER BY table_name, column_name
      `);
      expect(addedColumns.rows).toHaveLength(8);

      // user_id 列补齐后，旧库中 user_id 为空的会话按历史语义清理，其余数据保留。
      const sessions = await database.pool.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM learning_sessions',
      );
      expect(sessions.rows[0]?.count).toBe(0);
      const users = await database.pool.query<{ email: string }>('SELECT email FROM users');
      expect(users.rows).toEqual([{ email: 'legacy@example.com' }]);
      const nodes = await database.pool.query<{ slug: string }>('SELECT slug FROM concept_nodes');
      expect(nodes.rows).toEqual([]);
      expect(await migrationRecordCount(database)).toBe(5);

      const upgradedSnapshot = await snapshotSchema(database);
      await withTempDatabase(async (freshDatabase) => {
        await runMigrations(freshDatabase);
        expect(upgradedSnapshot).toEqual(await snapshotSchema(freshDatabase));
      });

      // 后续重复迁移必须保留已归属用户的数据，且 user_id 仍保持非空约束。
      const owner = await database.pool.query<{ id: string }>(
        "SELECT id FROM users WHERE email = 'legacy@example.com'",
      );
      const userId = owner.rows[0]!.id;
      await database.pool.query(
        "INSERT INTO learning_sessions (user_id, title) VALUES ($1, '有主会话')",
        [userId],
      );
      await runMigrations(database);

      const ownedSessions = await database.pool.query<{ title: string }>(
        'SELECT title FROM learning_sessions',
      );
      expect(ownedSessions.rows).toEqual([{ title: '有主会话' }]);
      const nullCheck = await database.pool.query<{ table_name: string; is_nullable: string }>(`
        SELECT table_name, is_nullable
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND column_name = 'user_id'
          AND table_name = 'learning_sessions'
        ORDER BY table_name
      `);
      expect(nullCheck.rows).toEqual([{ table_name: 'learning_sessions', is_nullable: 'NO' }]);
      expect(await migrationRecordCount(database)).toBe(5);
    });
  });

  it('serializes concurrent runners with the same advisory lock and applies migrations once', async () => {
    const temp = await createTempDatabase();
    const first = createDatabaseClient(temp.url);
    const second = createDatabaseClient(temp.url);
    const blocker = new Client({ connectionString: temp.url });
    try {
      await blocker.connect();
      // 迁移锁键与旧 bootstrap 保持一致，用于模拟另一个进程正持有锁。
      await blocker.query('SELECT pg_advisory_lock($1)', [72_400_101]);
      const runs = Promise.all([runMigrations(first), runMigrations(second)]);
      await waitFor(async () => {
        const waiting = await blocker.query<{ count: number }>(`
          SELECT count(*)::int AS count
          FROM pg_locks
          WHERE locktype = 'advisory' AND granted = false AND database = (
            SELECT oid FROM pg_database WHERE datname = current_database()
          )
        `);
        return (waiting.rows[0]?.count ?? 0) >= 2;
      });
      await blocker.query('SELECT pg_advisory_unlock($1)', [72_400_101]);

      await runs;
      expect(await migrationRecordCount(first)).toBe(5);
      expect(await migrationRecordCount(second)).toBe(5);
      expect(await listPublicTables(first)).toEqual(EXPECTED_TABLES);
    } finally {
      await Promise.allSettled([blocker.end(), first.close(), second.close()]);
      await dropTempDatabase(temp);
    }
  });

  it('throws without leaking credentials and leaves the migration journal unchanged when a migration fails', async () => {
    await withTempDatabase(async (database, url) => {
      await database.pool.query('CREATE TABLE "users" ("id" text PRIMARY KEY)');
      let caught: unknown;
      try {
        await runMigrations(database);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      const failure = caught as Error;
      const parsedUrl = new URL(url);
      if (parsedUrl.password) {
        expect(failure.message).not.toContain(`${parsedUrl.username}:${parsedUrl.password}@`);
      }
      expect(failure.message).toMatch(/incompatible|foreign key/i);
      expect(failure.cause).toBeDefined();
      expect(await migrationRecordCount(database)).toBe(0);
    });
  });

  it('refuses to start server and worker when migrations fail', async () => {
    const env = {
      DATABASE_URL: 'postgresql://warm-tutor:warm-tutor@127.0.0.1:1/warm-tutor',
      APP_ENCRYPTION_KEY: testEncryptionKey,
      SERVER_PORT: '39999',
    };
    const server = await runProcess(['--import', 'tsx', 'src/index.ts'], env);
    expect(server.code).not.toBe(0);
    expect(server.stderr).toContain('Database migrations failed; refusing to start');
    expect(server.stdout).not.toContain('listening on');

    const worker = await runProcess(['--import', 'tsx', 'src/worker.ts'], env);
    expect(worker.code).not.toBe(0);
    expect(worker.stderr).toContain('Database migrations failed; refusing to start');
    expect(worker.stdout).not.toContain('worker runtime ready');
  });

  it('runs the same migration folder and runner through the migration CLI', async () => {
    await withTempDatabase(async (database, url) => {
      const result = await runProcess(['--import', 'tsx', 'src/db/migrate-cli.ts'], {
        DATABASE_URL: url,
        APP_ENCRYPTION_KEY: testEncryptionKey,
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('migrations applied');
      expect(await migrationRecordCount(database)).toBe(5);
      expect(await listPublicTables(database)).toEqual(EXPECTED_TABLES);
    });
  });
});
