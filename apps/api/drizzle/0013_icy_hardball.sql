CREATE TABLE "matching_case_embeddings" (
	"case_id" text PRIMARY KEY NOT NULL,
	"contractor_id" text NOT NULL,
	"embedding_model" text NOT NULL,
	"embedding" vector(384) NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "matching_candidates" ADD COLUMN "core_matcher_analytics" jsonb;--> statement-breakpoint
CREATE INDEX "matching_case_embeddings_contractor_idx" ON "matching_case_embeddings" USING btree ("contractor_id");