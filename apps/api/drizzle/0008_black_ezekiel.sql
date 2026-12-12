CREATE TABLE "collaboration_negotiations" (
	"thread_id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"contractor_id" text NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"details" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "collaboration_status_history" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"thread_id" text,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "commercial_proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"proposal_group_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"thread_id" text NOT NULL,
	"contractor_id" text NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "collaboration_negotiations_session_idx" ON "collaboration_negotiations" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "collaboration_status_history_session_idx" ON "collaboration_status_history" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "collaboration_status_history_thread_idx" ON "collaboration_status_history" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "commercial_proposals_session_idx" ON "commercial_proposals" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "commercial_proposals_thread_idx" ON "commercial_proposals" USING btree ("thread_id");