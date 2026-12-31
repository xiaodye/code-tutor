import type { Pool } from 'pg';

/** 串行化多进程并发建表的 PostgreSQL advisory lock 键 */
const SCHEMA_BOOTSTRAP_LOCK_KEY = 72_400_101;

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_sessions_user_id_idx
  ON user_sessions (user_id);

CREATE INDEX IF NOT EXISTS user_sessions_expires_at_idx
  ON user_sessions (expires_at);

CREATE TABLE IF NOT EXISTS user_model_configs (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  base_url TEXT,
  api_key_ciphertext TEXT,
  api_key_last4 TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS concept_nodes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '计算机基础',
  mastery TEXT NOT NULL DEFAULT 'amber',
  notes TEXT NOT NULL DEFAULT '',
  fsrs_stability REAL NOT NULL DEFAULT 1,
  fsrs_difficulty REAL NOT NULL DEFAULT 5,
  fsrs_state INTEGER NOT NULL DEFAULT 0,
  fsrs_reps INTEGER NOT NULL DEFAULT 0,
  fsrs_lapses INTEGER NOT NULL DEFAULT 0,
  last_review_at TIMESTAMPTZ,
  next_review_at TIMESTAMPTZ,
  is_demo_seed BOOLEAN NOT NULL DEFAULT FALSE,
  source_session_id UUID,
  source_section_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE concept_nodes ADD COLUMN IF NOT EXISTS source_session_id UUID;
ALTER TABLE concept_nodes ADD COLUMN IF NOT EXISTS source_section_id TEXT;

CREATE TABLE IF NOT EXISTS concept_edges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prerequisite_id UUID NOT NULL REFERENCES concept_nodes(id) ON DELETE CASCADE,
  dependent_id UUID NOT NULL REFERENCES concept_nodes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS concept_edges_pair_unique_idx
  ON concept_edges (prerequisite_id, dependent_id);

CREATE TABLE IF NOT EXISTS learning_evidences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  concept_id UUID NOT NULL REFERENCES concept_nodes(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  verdict TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS learning_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL DEFAULT '新学习会话',
  active_lab_id UUID,
  model_provider TEXT,
  model_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE learning_sessions ADD COLUMN IF NOT EXISTS active_lab_id UUID;

CREATE TABLE IF NOT EXISTS learning_turns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  thinking TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed',
  tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
  research_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  lab_id UUID,
  milestone_kind TEXT,
  snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE learning_turns ADD COLUMN IF NOT EXISTS research_steps JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE learning_turns ADD COLUMN IF NOT EXISTS change_cards JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE learning_turns ADD COLUMN IF NOT EXISTS selection_quote JSONB;

CREATE INDEX IF NOT EXISTS learning_turns_session_created_idx
  ON learning_turns (session_id, created_at);

CREATE TABLE IF NOT EXISTS interactive_labs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  turn_id UUID,
  title TEXT NOT NULL,
  section_id TEXT NOT NULL DEFAULT 'lab',
  objective TEXT NOT NULL DEFAULT '',
  prompt TEXT NOT NULL DEFAULT '',
  html TEXT NOT NULL,
  snapshot JSONB,
  repair_count INTEGER NOT NULL DEFAULT 0,
  max_repairs INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL DEFAULT 'ready',
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE interactive_labs ADD COLUMN IF NOT EXISTS section_id TEXT NOT NULL DEFAULT 'lab';

CREATE INDEX IF NOT EXISTS interactive_labs_session_created_idx
  ON interactive_labs (session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS token_usage_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID,
  turn_id UUID,
  scene TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT 'unknown',
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS token_usage_ledger_scene_created_idx
  ON token_usage_ledger (scene, created_at DESC);

CREATE TABLE IF NOT EXISTS lesson_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL UNIQUE REFERENCES learning_sessions(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subtitle TEXT,
  discipline TEXT,
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'ready',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 幂等清理一版去版本化前遗留的历史版本表与版本号列，保障既有本地/远程库平滑升级
DROP TABLE IF EXISTS interactive_lab_versions;
DROP TABLE IF EXISTS lesson_revisions;
ALTER TABLE interactive_labs DROP COLUMN IF EXISTS version;
ALTER TABLE lesson_documents DROP COLUMN IF EXISTS version;

-- 幂等升级：为 learning_sessions 与 token_usage_ledger 施加 user_id NOT NULL 外键与复合索引。
-- 仅在列可空时一次性清理 user_id IS NULL 的遗留无主测试数据，后续重启完全幂等不误删真实用户数据。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_sessions' AND column_name = 'user_id'
  ) THEN
    ALTER TABLE learning_sessions ADD COLUMN user_id UUID;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_sessions'
      AND column_name = 'user_id' AND is_nullable = 'YES'
  ) THEN
    DELETE FROM learning_sessions WHERE user_id IS NULL;
    ALTER TABLE learning_sessions ALTER COLUMN user_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'learning_sessions_user_id_users_id_fk'
  ) THEN
    ALTER TABLE learning_sessions
      ADD CONSTRAINT learning_sessions_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'token_usage_ledger' AND column_name = 'user_id'
  ) THEN
    ALTER TABLE token_usage_ledger ADD COLUMN user_id UUID;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'token_usage_ledger'
      AND column_name = 'user_id' AND is_nullable = 'YES'
  ) THEN
    DELETE FROM token_usage_ledger WHERE user_id IS NULL;
    ALTER TABLE token_usage_ledger ALTER COLUMN user_id SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'token_usage_ledger_user_id_users_id_fk'
  ) THEN
    ALTER TABLE token_usage_ledger
      ADD CONSTRAINT token_usage_ledger_user_id_users_id_fk
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS learning_sessions_user_updated_idx
  ON learning_sessions (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS token_usage_ledger_user_scene_created_idx
  ON token_usage_ledger (user_id, scene, created_at DESC);
`;

/**
 * 幂等初始化 PostgreSQL 全部业务数据表与索引，确保本地启动与 CI 集成测试零手工迁移阻塞。
 * @param pool PostgreSQL 连接池实例
 */
export async function ensureSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    // server、worker 与测试进程可能同时启动；并发 CREATE TABLE/INDEX 会在全新库上竞争 catalog。
    await client.query('SELECT pg_advisory_lock($1)', [SCHEMA_BOOTSTRAP_LOCK_KEY]);
    try {
      await client.query(BOOTSTRAP_SQL);
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [SCHEMA_BOOTSTRAP_LOCK_KEY]).catch(() => {
        // 连接异常断开时 PostgreSQL 会自动释放会话级锁。
      });
    }
  } finally {
    client.release();
  }
}

/**
 * 兼容旧入口的 Schema 幂等初始化别名。
 * @param pool PostgreSQL 连接池实例
 */
export async function ensureMemorySchema(pool: Pool): Promise<void> {
  await ensureSchema(pool);
}
