CREATE TABLE "business_interactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"business_request_id" uuid,
	"action_type" text NOT NULL,
	"summary" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"member_role" text DEFAULT 'owner' NOT NULL,
	"position" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"customer_track" text NOT NULL,
	"company_name" text NOT NULL,
	"inn" text,
	"legal_entity_type" text,
	"website" text,
	"industry" jsonb NOT NULL,
	"business_description" jsonb NOT NULL,
	"business_model" jsonb NOT NULL,
	"activities" jsonb NOT NULL,
	"products_and_services" jsonb NOT NULL,
	"client_categories" jsonb NOT NULL,
	"geography" jsonb NOT NULL,
	"employee_range" text,
	"locations_count" integer,
	"last_deep_search" jsonb DEFAULT 'null'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_profiles_owner_user_id_unique" UNIQUE("owner_user_id")
);
--> statement-breakpoint
CREATE TABLE "business_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"raw_query" text NOT NULL,
	"request_type" text NOT NULL,
	"identified_problem" text,
	"root_causes" text,
	"desired_outcome" text,
	"diagnostic_summary" text,
	"recommended_solution" text,
	"selected_solution" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_systems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"usage_status" text NOT NULL,
	"purpose" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_interactions" ADD CONSTRAINT "business_interactions_business_profile_id_business_profiles_id_fk" FOREIGN KEY ("business_profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_interactions" ADD CONSTRAINT "business_interactions_business_request_id_business_requests_id_fk" FOREIGN KEY ("business_request_id") REFERENCES "public"."business_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_members" ADD CONSTRAINT "business_members_business_profile_id_business_profiles_id_fk" FOREIGN KEY ("business_profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_requests" ADD CONSTRAINT "business_requests_business_profile_id_business_profiles_id_fk" FOREIGN KEY ("business_profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_systems" ADD CONSTRAINT "business_systems_business_profile_id_business_profiles_id_fk" FOREIGN KEY ("business_profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_interactions_profile_idx" ON "business_interactions" USING btree ("business_profile_id");--> statement-breakpoint
CREATE INDEX "business_members_profile_idx" ON "business_members" USING btree ("business_profile_id");--> statement-breakpoint
CREATE INDEX "business_members_user_idx" ON "business_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "business_requests_profile_idx" ON "business_requests" USING btree ("business_profile_id");--> statement-breakpoint
CREATE INDEX "business_systems_profile_idx" ON "business_systems" USING btree ("business_profile_id");