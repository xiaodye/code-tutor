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
`;

/**
 * 幂等初始化 PostgreSQL 知识图谱相关数据表与索引，确保本地启动与 CI 集成测试零手工迁移阻塞。
 */
export async function ensureMemorySchema(pool: Pool): Promise<void> {
  await pool.query(BOOTSTRAP_SQL);
}
