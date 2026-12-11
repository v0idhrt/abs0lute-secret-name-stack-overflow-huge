CREATE TABLE "diagnostic_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"business_request_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"kb_version" text DEFAULT 'v1' NOT NULL,
	"request_type" text NOT NULL,
	"raw_query" text NOT NULL,
	"website_url" text,
	"attached_document_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'questioning' NOT NULL,
	"sufficiency_score" double precision DEFAULT 0 NOT NULL,
	"prepopulated_slot_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"classification" jsonb NOT NULL,
	"active_scenarios" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"symptoms" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"facts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"hypotheses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_question" jsonb DEFAULT 'null'::jsonb,
	"problem_proposal" jsonb DEFAULT 'null'::jsonb,
	"result" jsonb DEFAULT 'null'::jsonb,
	"engine_state" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "diagnostic_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"step_number" integer NOT NULL,
	"question" jsonb NOT NULL,
	"answer_display" text NOT NULL,
	"answered_format" text NOT NULL,
	"skipped" boolean DEFAULT false NOT NULL,
	"attached_document_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"raw_answer_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "diagnostic_turns" ADD CONSTRAINT "diagnostic_turns_session_id_diagnostic_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."diagnostic_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "diagnostic_sessions_profile_idx" ON "diagnostic_sessions" USING btree ("business_profile_id");--> statement-breakpoint
CREATE INDEX "diagnostic_sessions_request_idx" ON "diagnostic_sessions" USING btree ("business_request_id");--> statement-breakpoint
CREATE INDEX "diagnostic_turns_session_idx" ON "diagnostic_turns" USING btree ("session_id");