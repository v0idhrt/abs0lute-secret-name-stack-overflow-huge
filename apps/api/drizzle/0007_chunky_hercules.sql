CREATE TABLE "contractor_document_access_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"contractor_id" text NOT NULL,
	"case_id" text NOT NULL,
	"document_id" text NOT NULL,
	"accessed_by_user_id" uuid NOT NULL,
	"accessed_by_name" text NOT NULL,
	"accessed_by_role" text NOT NULL,
	"action" text NOT NULL,
	"accessed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contractor_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" uuid,
	"verification_status" text NOT NULL,
	"details" jsonb NOT NULL,
	"tx_stats" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "contractor_profiles_owner_user_id_unique" UNIQUE("owner_user_id")
);
--> statement-breakpoint
CREATE TABLE "project_deals" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"customer_user_id" uuid NOT NULL,
	"contractor_id" text NOT NULL,
	"contractor_owner_user_id" uuid,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "executor_proposal_inbox" (
	"proposal_id" text PRIMARY KEY NOT NULL,
	"contractor_id" text NOT NULL,
	"details" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace_order_bids" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"contractor_id" text NOT NULL,
	"contractor_owner_user_id" uuid,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_chat_threads" (
	"id" text PRIMARY KEY NOT NULL,
	"session_id" uuid NOT NULL,
	"details" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contractor_document_access_logs" ADD CONSTRAINT "contractor_document_access_logs_contractor_id_contractor_profiles_id_fk" FOREIGN KEY ("contractor_id") REFERENCES "public"."contractor_profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "project_deals_session_idx" ON "project_deals" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "project_deals_customer_idx" ON "project_deals" USING btree ("customer_user_id");--> statement-breakpoint
CREATE INDEX "project_deals_contractor_idx" ON "project_deals" USING btree ("contractor_id");--> statement-breakpoint
CREATE INDEX "executor_proposal_inbox_contractor_idx" ON "executor_proposal_inbox" USING btree ("contractor_id");--> statement-breakpoint
CREATE INDEX "marketplace_order_bids_order_idx" ON "marketplace_order_bids" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "marketplace_order_bids_contractor_idx" ON "marketplace_order_bids" USING btree ("contractor_id");--> statement-breakpoint
CREATE INDEX "marketplace_orders_session_idx" ON "marketplace_orders" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "marketplace_orders_profile_idx" ON "marketplace_orders" USING btree ("business_profile_id");--> statement-breakpoint
CREATE INDEX "order_chat_threads_session_idx" ON "order_chat_threads" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "collaboration_proposals_contractor_idx" ON "collaboration_proposals" USING btree ("contractor_id");