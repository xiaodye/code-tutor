import type { Pool } from 'pg';

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
ALTER TABLE learning_sessions ADD COLUMN IF NOT EXISTS active_workspace_id UUID;

CREATE TABLE IF NOT EXISTS learning_turns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  thinking TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed',
  tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
  lab_id UUID,
  milestone_kind TEXT,
  snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS learning_turns_session_created_idx
  ON learning_turns (session_id, created_at);

CREATE TABLE IF NOT EXISTS interactive_labs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES learning_sessions(id) ON DELETE CASCADE,
  turn_id UUID,
  title TEXT NOT NULL,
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

CREATE INDEX IF NOT EXISTS interactive_labs_session_created_idx
  ON interactive_labs (session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS source_workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID REFERENCES learning_sessions(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  root_path TEXT,
  repo_url TEXT,
  branch TEXT,
  status TEXT NOT NULL DEFAULT 'ready',
  error_message TEXT,
  job_id TEXT,
  file_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`;

/**
 * 幂等初始化 PostgreSQL 全部业务数据表与索引，确保本地启动与 CI 集成测试零手工迁移阻塞。
 * @param pool PostgreSQL 连接池实例
 */
export async function ensureSchema(pool: Pool): Promise<void> {
  await pool.query(BOOTSTRAP_SQL);
}

/**
 * 兼容旧入口的 Schema 幂等初始化别名。
 * @param pool PostgreSQL 连接池实例
 */
export async function ensureMemorySchema(pool: Pool): Promise<void> {
  await ensureSchema(pool);
}
