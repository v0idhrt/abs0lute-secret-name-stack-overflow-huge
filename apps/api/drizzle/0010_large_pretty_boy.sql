CREATE TABLE "expert_conclusions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"expert_user_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"publication_status" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expert_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"admission_status" text NOT NULL,
	"availability" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expert_questions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"expert_user_id" uuid NOT NULL,
	"status" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expert_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_number" text NOT NULL,
	"session_id" uuid NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"assigned_expert_user_id" uuid,
	"status" text NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expert_requests_request_number_unique" UNIQUE("request_number")
);
--> statement-breakpoint
ALTER TABLE "expert_conclusions" ADD CONSTRAINT "expert_conclusions_request_id_expert_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."expert_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expert_questions" ADD CONSTRAINT "expert_questions_request_id_expert_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."expert_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expert_conclusions_request_idx" ON "expert_conclusions" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "expert_conclusions_expert_idx" ON "expert_conclusions" USING btree ("expert_user_id");--> statement-breakpoint
CREATE INDEX "expert_conclusions_status_idx" ON "expert_conclusions" USING btree ("publication_status");--> statement-breakpoint
CREATE INDEX "expert_questions_request_idx" ON "expert_questions" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "expert_questions_expert_idx" ON "expert_questions" USING btree ("expert_user_id");--> statement-breakpoint
CREATE INDEX "expert_questions_status_idx" ON "expert_questions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "expert_requests_session_idx" ON "expert_requests" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "expert_requests_business_profile_idx" ON "expert_requests" USING btree ("business_profile_id");--> statement-breakpoint
CREATE INDEX "expert_requests_customer_idx" ON "expert_requests" USING btree ("customer_user_id");--> statement-breakpoint
CREATE INDEX "expert_requests_assigned_expert_idx" ON "expert_requests" USING btree ("assigned_expert_user_id");--> statement-breakpoint
CREATE INDEX "expert_requests_status_idx" ON "expert_requests" USING btree ("status");