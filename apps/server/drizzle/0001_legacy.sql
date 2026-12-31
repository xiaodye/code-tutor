-- 一次性 legacy 迁移：承接旧版 ensureSchema 中已经存在、但无法由结构 diff 表达的历史升级动作。
-- 前置条件：baseline 已执行（旧库中已有的表不会被重建）。
-- 影响范围：仅删除旧版本表/列，补齐历史列，清理 user_id 为空的旧会话/账本行并收紧约束。
-- 不可逆后果：已退役的 lesson_revisions / interactive_lab_versions 表及 version 列、无归属 user_id 的行会被永久删除；
-- 执行前应先备份。对新库或已是当前结构的库，本文件每一段都是无操作。

-- 1. 退役去版本化之前的旧版本表与 version 列（当前结构下无操作）。
DROP TABLE IF EXISTS "interactive_lab_versions";--> statement-breakpoint
DROP TABLE IF EXISTS "lesson_revisions";--> statement-breakpoint
ALTER TABLE "interactive_labs" DROP COLUMN IF EXISTS "version";--> statement-breakpoint
ALTER TABLE "lesson_documents" DROP COLUMN IF EXISTS "version";--> statement-breakpoint

-- 2. 补齐旧库缺失的历史列（当前结构下均为无操作）。
ALTER TABLE "concept_nodes" ADD COLUMN IF NOT EXISTS "source_session_id" uuid;--> statement-breakpoint
ALTER TABLE "concept_nodes" ADD COLUMN IF NOT EXISTS "source_section_id" text;--> statement-breakpoint
ALTER TABLE "learning_sessions" ADD COLUMN IF NOT EXISTS "active_lab_id" uuid;--> statement-breakpoint
ALTER TABLE "learning_turns" ADD COLUMN IF NOT EXISTS "research_steps" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "learning_turns" ADD COLUMN IF NOT EXISTS "change_cards" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "learning_turns" ADD COLUMN IF NOT EXISTS "selection_quote" jsonb;--> statement-breakpoint
ALTER TABLE "interactive_labs" ADD COLUMN IF NOT EXISTS "section_id" text DEFAULT 'lab' NOT NULL;--> statement-breakpoint

-- 3. 为 learning_sessions / token_usage_ledger 施加 user_id 列、无主数据清理、NOT NULL 与级联外键。
--    仅在 user_id 列仍可空时清理一次 user_id IS NULL 的遗留无主数据；当前结构下 NOT NULL 已成立，不会删除任何行。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_sessions' AND column_name = 'user_id'
  ) THEN
    ALTER TABLE "learning_sessions" ADD COLUMN "user_id" uuid;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_sessions'
      AND column_name = 'user_id' AND is_nullable = 'YES'
  ) THEN
    DELETE FROM "learning_sessions" WHERE "user_id" IS NULL;
    ALTER TABLE "learning_sessions" ALTER COLUMN "user_id" SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'learning_sessions_user_id_users_id_fk' AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE "learning_sessions"
      ADD CONSTRAINT "learning_sessions_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'token_usage_ledger' AND column_name = 'user_id'
  ) THEN
    ALTER TABLE "token_usage_ledger" ADD COLUMN "user_id" uuid;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'token_usage_ledger'
      AND column_name = 'user_id' AND is_nullable = 'YES'
  ) THEN
    DELETE FROM "token_usage_ledger" WHERE "user_id" IS NULL;
    ALTER TABLE "token_usage_ledger" ALTER COLUMN "user_id" SET NOT NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'token_usage_ledger_user_id_users_id_fk' AND connamespace = 'public'::regnamespace
  ) THEN
    ALTER TABLE "token_usage_ledger"
      ADD CONSTRAINT "token_usage_ledger_user_id_users_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint

-- 4. 补齐依赖 user_id 列的复合索引（旧库在 baseline 阶段因 user_id 尚不存在而跳过；当前结构下已存在）。
CREATE INDEX IF NOT EXISTS "learning_sessions_user_updated_idx" ON "learning_sessions" USING btree ("user_id","updated_at" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "token_usage_ledger_user_scene_created_idx" ON "token_usage_ledger" USING btree ("user_id","scene","created_at" DESC NULLS FIRST);
