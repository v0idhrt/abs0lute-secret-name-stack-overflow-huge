CREATE TABLE "organization_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invited_by_user_id" uuid NOT NULL,
	"phone" text,
	"invite_token" text,
	"role" text NOT NULL,
	"status" text DEFAULT 'invited' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by_user_id" uuid,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"full_name" text NOT NULL,
	"phone" text,
	"role" text DEFAULT 'owner' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"position" text,
	"joined_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"display_name" text NOT NULL,
	"legal_name" text,
	"inn" text,
	"created_by_user_id" uuid NOT NULL,
	"customer_profile_id" uuid,
	"contractor_profile_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_profiles" DROP CONSTRAINT "business_profiles_owner_user_id_unique";--> statement-breakpoint
ALTER TABLE "business_profiles" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "business_requests" ADD COLUMN "source_project_id" uuid;--> statement-breakpoint
ALTER TABLE "business_requests" ADD COLUMN "preselected_contractor_id" text;--> statement-breakpoint
ALTER TABLE "contractor_profiles" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "source_project_id" uuid;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "preselected_contractor_id" text;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "is_fast_track" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "use_previous_context" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "fast_track_title" text;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "substantial_change_detected" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "diagnostic_sessions" ADD COLUMN "substantial_change_reason" text;--> statement-breakpoint
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_members" ADD CONSTRAINT "organization_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_invitations_org_idx" ON "organization_invitations" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_members_org_idx" ON "organization_members" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_members_user_idx" ON "organization_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "organizations_inn_idx" ON "organizations" USING btree ("inn");--> statement-breakpoint
CREATE INDEX "organizations_created_by_idx" ON "organizations" USING btree ("created_by_user_id");--> statement-breakpoint
CREATE INDEX "organizations_customer_profile_idx" ON "organizations" USING btree ("customer_profile_id");--> statement-breakpoint
CREATE INDEX "organizations_contractor_profile_idx" ON "organizations" USING btree ("contractor_profile_id");--> statement-breakpoint
CREATE INDEX "business_profiles_owner_idx" ON "business_profiles" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "business_profiles_org_idx" ON "business_profiles" USING btree ("organization_id");