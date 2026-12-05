-- The isolated HR production release applies this before pending platform releases.
-- A later upgrade to the full journal encounters this same migration a second time.
DO $leave_balance$
BEGIN
  IF to_regclass('leave_balance_requests') IS NOT NULL AND EXISTS (
    SELECT 1 FROM __drizzle_migrations WHERE created_at = 1795684386289
  ) THEN
    RETURN;
  END IF;
CREATE TABLE "leave_balance_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" varchar NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"balance_year" integer NOT NULL,
	"original_balance" real NOT NULL,
	"requested_balance" real NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_by" varchar NOT NULL,
	"decided_by" varchar,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"decided_at" timestamp
);

ALTER TABLE "leave_balance_requests" ADD CONSTRAINT "leave_balance_requests_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "leave_balance_requests" ADD CONSTRAINT "leave_balance_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "leave_balance_requests" ADD CONSTRAINT "leave_balance_requests_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "leave_types"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "leave_balance_requests" ADD CONSTRAINT "leave_balance_requests_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "leave_balance_requests" ADD CONSTRAINT "leave_balance_requests_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE no action ON UPDATE no action;
CREATE UNIQUE INDEX "one_pending_leave_balance_request" ON "leave_balance_requests" USING btree ("employee_id","leave_type_id","balance_year") WHERE "leave_balance_requests"."status" = 'pending';
CREATE INDEX "leave_balance_requests_employee" ON "leave_balance_requests" USING btree ("tenant_id","employee_id");

END
$leave_balance$;
