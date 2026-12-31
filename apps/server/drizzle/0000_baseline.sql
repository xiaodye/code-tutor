CREATE TABLE IF NOT EXISTS "concept_edges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"prerequisite_id" uuid NOT NULL,
	"dependent_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "concept_nodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"category" text DEFAULT '计算机基础' NOT NULL,
	"mastery" text DEFAULT 'amber' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"fsrs_stability" real DEFAULT 1 NOT NULL,
	"fsrs_difficulty" real DEFAULT 5 NOT NULL,
	"fsrs_state" integer DEFAULT 0 NOT NULL,
	"fsrs_reps" integer DEFAULT 0 NOT NULL,
	"fsrs_lapses" integer DEFAULT 0 NOT NULL,
	"last_review_at" timestamp with time zone,
	"next_review_at" timestamp with time zone,
	"is_demo_seed" boolean DEFAULT false NOT NULL,
	"source_session_id" uuid,
	"source_section_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "concept_nodes_slug_key" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "interactive_labs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"turn_id" uuid,
	"title" text NOT NULL,
	"section_id" text DEFAULT 'lab' NOT NULL,
	"objective" text DEFAULT '' NOT NULL,
	"prompt" text DEFAULT '' NOT NULL,
	"html" text NOT NULL,
	"snapshot" jsonb,
	"repair_count" integer DEFAULT 0 NOT NULL,
	"max_repairs" integer DEFAULT 2 NOT NULL,
	"status" text DEFAULT 'ready' NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "learning_evidences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"concept_id" uuid NOT NULL,
	"source" text NOT NULL,
	"verdict" text NOT NULL,
	"summary" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "learning_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text DEFAULT '新学习会话' NOT NULL,
	"active_lab_id" uuid,
	"model_provider" text,
	"model_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "learning_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"thinking" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"tool_calls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"research_steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"change_cards" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"selection_quote" jsonb,
	"lab_id" uuid,
	"milestone_kind" text,
	"snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "lesson_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"title" text NOT NULL,
	"subtitle" text,
	"discipline" text,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"citations" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'ready' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_documents_session_id_key" UNIQUE("session_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "token_usage_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"turn_id" uuid,
	"scene" text NOT NULL,
	"model" text DEFAULT 'unknown' NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"duration_ms" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_model_configs" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"base_url" text,
	"api_key_ciphertext" text,
	"api_key_last4" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_token_hash_key" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_key" UNIQUE("email")
);
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'concept_edges' AND column_name = 'prerequisite_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'concept_edges_prerequisite_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "concept_edges" ADD CONSTRAINT "concept_edges_prerequisite_id_fkey" FOREIGN KEY ("prerequisite_id") REFERENCES "public"."concept_nodes"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'concept_edges' AND column_name = 'dependent_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'concept_edges_dependent_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "concept_edges" ADD CONSTRAINT "concept_edges_dependent_id_fkey" FOREIGN KEY ("dependent_id") REFERENCES "public"."concept_nodes"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'interactive_labs' AND column_name = 'session_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'interactive_labs_session_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "interactive_labs" ADD CONSTRAINT "interactive_labs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."learning_sessions"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_evidences' AND column_name = 'concept_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'learning_evidences_concept_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "learning_evidences" ADD CONSTRAINT "learning_evidences_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "public"."concept_nodes"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_sessions' AND column_name = 'user_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'learning_sessions_user_id_users_id_fk' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "learning_sessions" ADD CONSTRAINT "learning_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_turns' AND column_name = 'session_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'learning_turns_session_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "learning_turns" ADD CONSTRAINT "learning_turns_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."learning_sessions"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'lesson_documents' AND column_name = 'session_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'lesson_documents_session_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "lesson_documents" ADD CONSTRAINT "lesson_documents_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."learning_sessions"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'token_usage_ledger' AND column_name = 'user_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'token_usage_ledger_user_id_users_id_fk' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "token_usage_ledger" ADD CONSTRAINT "token_usage_ledger_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_model_configs' AND column_name = 'user_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'user_model_configs_user_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "user_model_configs" ADD CONSTRAINT "user_model_configs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_sessions' AND column_name = 'user_id'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'user_sessions_user_id_fkey' AND connamespace = 'public'::regnamespace
    ) THEN
      ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
    END IF;
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "concept_edges_pair_unique_idx" ON "concept_edges" USING btree ("prerequisite_id","dependent_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "interactive_labs_session_created_idx" ON "interactive_labs" USING btree ("session_id","created_at" DESC NULLS FIRST);--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'learning_sessions' AND column_name = 'user_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS "learning_sessions_user_updated_idx" ON "learning_sessions" USING btree ("user_id","updated_at" DESC NULLS FIRST);
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "learning_turns_session_created_idx" ON "learning_turns" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "token_usage_ledger_scene_created_idx" ON "token_usage_ledger" USING btree ("scene","created_at" DESC NULLS FIRST);--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'token_usage_ledger' AND column_name = 'user_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS "token_usage_ledger_user_scene_created_idx" ON "token_usage_ledger" USING btree ("user_id","scene","created_at" DESC NULLS FIRST);
  END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_sessions_user_id_idx" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_sessions_expires_at_idx" ON "user_sessions" USING btree ("expires_at");
