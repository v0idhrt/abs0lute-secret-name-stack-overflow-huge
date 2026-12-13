ALTER TABLE "collaboration_proposals" ADD COLUMN "status_history" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "matching_candidates" ADD COLUMN "base_rank" integer;