CREATE TABLE "business_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_profile_id" uuid NOT NULL,
	"business_request_id" uuid,
	"uploaded_by_user_id" uuid NOT NULL,
	"kind" text DEFAULT 'other' NOT NULL,
	"original_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"storage_bucket" text NOT NULL,
	"storage_key" text NOT NULL,
	"extracted_text" text,
	"extracted_char_count" integer DEFAULT 0 NOT NULL,
	"extraction_status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_business_profile_id_business_profiles_id_fk" FOREIGN KEY ("business_profile_id") REFERENCES "public"."business_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_documents" ADD CONSTRAINT "business_documents_business_request_id_business_requests_id_fk" FOREIGN KEY ("business_request_id") REFERENCES "public"."business_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_documents_profile_idx" ON "business_documents" USING btree ("business_profile_id");--> statement-breakpoint
UPDATE "business_profiles" SET "customer_track" = CASE "customer_track" WHEN 'test_1' THEN 'knows_problem' WHEN 'test_2' THEN 'knows_solution' WHEN 'test_3' THEN 'seeks_growth' ELSE "customer_track" END WHERE "customer_track" IN ('test_1', 'test_2', 'test_3');
