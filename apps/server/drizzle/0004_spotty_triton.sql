ALTER TABLE "concept_nodes" DROP CONSTRAINT "concept_nodes_slug_key";--> statement-breakpoint
ALTER TABLE "concept_nodes" ADD COLUMN "user_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "concept_nodes" ADD CONSTRAINT "concept_nodes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "concept_nodes_user_slug_unique_idx" ON "concept_nodes" USING btree ("user_id","slug");--> statement-breakpoint
CREATE INDEX "concept_nodes_user_created_idx" ON "concept_nodes" USING btree ("user_id","created_at");