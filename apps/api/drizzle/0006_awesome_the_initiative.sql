CREATE TABLE "collaboration_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"business_request_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"contractor_id" text NOT NULL,
	"contractor_name" text NOT NULL,
	"contractor_headline" text NOT NULL,
	"contractor_verification_status" text NOT NULL,
	"status" text DEFAULT 'sent' NOT NULL,
	"approved_tz_snapshot" jsonb NOT NULL,
	"customer_note" text,
	"desired_timeline" text NOT NULL,
	"desired_timeline_label" text NOT NULL,
	"budget_label" text NOT NULL,
	"defined_budget_rub" integer,
	"cover_letter" text,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matching_contractors" (
	"id" text PRIMARY KEY NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
CREATE INDEX "collaboration_proposals_session_idx" ON "collaboration_proposals" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "collaboration_proposals_profile_idx" ON "collaboration_proposals" USING btree ("business_profile_id");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_phone_unique" UNIQUE("phone");