CREATE TABLE "partner_cases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"case_number" text NOT NULL,
	"diagnostic_session_id" uuid,
	"business_request_id" uuid,
	"customer_user_id" uuid,
	"partner_id" uuid,
	"stage" text NOT NULL,
	"interaction_model" text,
	"keeps_case_in_ecosystem" boolean DEFAULT true NOT NULL,
	"customer_consent_status" text DEFAULT 'not_requested' NOT NULL,
	"assigned_curator_user_id" uuid,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_cases_case_number_unique" UNIQUE("case_number")
);
--> statement-breakpoint
CREATE TABLE "partner_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"organization_name" text,
	"acquisition_mechanism" text NOT NULL,
	"source_case_id" uuid,
	"verification_status" text NOT NULL,
	"availability" text NOT NULL,
	"entry_fee_free" boolean DEFAULT true NOT NULL,
	"cases_transferred_count" integer DEFAULT 0 NOT NULL,
	"completed_cases_count" integer DEFAULT 0 NOT NULL,
	"returned_to_platform_count" integer DEFAULT 0 NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "partner_cases" ADD CONSTRAINT "partner_cases_partner_id_partner_profiles_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partner_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "partner_cases_session_idx" ON "partner_cases" USING btree ("diagnostic_session_id");--> statement-breakpoint
CREATE INDEX "partner_cases_customer_idx" ON "partner_cases" USING btree ("customer_user_id");--> statement-breakpoint
CREATE INDEX "partner_cases_partner_idx" ON "partner_cases" USING btree ("partner_id");--> statement-breakpoint
CREATE INDEX "partner_cases_stage_idx" ON "partner_cases" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "partner_cases_consent_idx" ON "partner_cases" USING btree ("customer_consent_status");--> statement-breakpoint
CREATE INDEX "partner_profiles_status_idx" ON "partner_profiles" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "partner_profiles_availability_idx" ON "partner_profiles" USING btree ("availability");--> statement-breakpoint
CREATE INDEX "partner_profiles_acquisition_idx" ON "partner_profiles" USING btree ("acquisition_mechanism");