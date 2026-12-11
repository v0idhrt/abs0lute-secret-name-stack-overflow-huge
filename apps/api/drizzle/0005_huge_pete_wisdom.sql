CREATE TABLE "diagnostic_rag_cases" (
	"id" text PRIMARY KEY NOT NULL,
	"details" jsonb NOT NULL,
	"embedding" vector(64) NOT NULL
);
