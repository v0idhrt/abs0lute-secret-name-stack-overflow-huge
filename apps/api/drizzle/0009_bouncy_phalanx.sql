CREATE TABLE "matching_candidates" (
	"id" text PRIMARY KEY NOT NULL,
	"matching_run_id" text NOT NULL,
	"contractor_id" text NOT NULL,
	"category" text NOT NULL,
	"rank_position" integer,
	"has_risk_warning_separation" boolean DEFAULT false NOT NULL,
	"mandatory_checks" jsonb NOT NULL,
	"preferred_matches" jsonb NOT NULL,
	"evidence" jsonb NOT NULL,
	"explanations" jsonb NOT NULL,
	"missing_information" jsonb NOT NULL,
	"risk_reference" jsonb NOT NULL,
	"exclusion_reasons" jsonb NOT NULL,
	"source_versions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matching_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"specification_version_id" text NOT NULL,
	"specification_version_number" integer NOT NULL,
	"initiated_by" text NOT NULL,
	"requirements" jsonb NOT NULL,
	"policy_version" text NOT NULL,
	"rotation_key" text NOT NULL,
	"status" text NOT NULL,
	"outcome" text NOT NULL,
	"rejection_summary" jsonb,
	"outdated_reason" text,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "matching_candidates_run_idx" ON "matching_candidates" USING btree ("matching_run_id");--> statement-breakpoint
CREATE UNIQUE INDEX "matching_candidates_run_contractor_uidx" ON "matching_candidates" USING btree ("matching_run_id","contractor_id");--> statement-breakpoint
CREATE INDEX "matching_runs_project_idx" ON "matching_runs" USING btree ("project_id");