-- SCRUM-1200: a manager's approval asked from the POS (the first: a fourth
-- party at the same time at one branch). The id is minted by the platform, so
-- a retry is a replay; managers are told through ordinary notifications rows of
-- the new type. Expand-only.
ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'approval_request';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "approval_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL REFERENCES "tenants"("id"),
	"branch_id" varchar NOT NULL REFERENCES "branches"("id"),
	"request_type" text NOT NULL,
	"reason" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text,
	"subject_label" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by_name" text NOT NULL,
	"requested_by_account_id" uuid,
	"decided_by_user_id" varchar REFERENCES "users"("id"),
	"decision_note" text,
	"decided_at" timestamp with time zone,
	"used_by_event_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approval_requests_reason_check" CHECK (length(btrim("approval_requests"."reason")) BETWEEN 1 AND 1000),
	CONSTRAINT "approval_requests_status_check" CHECK ("approval_requests"."status" IN ('pending', 'approved', 'refused'))
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_approval_requests_tenant_branch_status" ON "approval_requests" USING btree ("tenant_id","branch_id","status");
