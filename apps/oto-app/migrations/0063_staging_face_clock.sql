CREATE TABLE "face_clock_attempts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"device_id" varchar NOT NULL,
	"branch_id" varchar NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"offer_event_id" varchar,
	"employee_id" varchar,
	"aws_session" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state" text NOT NULL,
	"result" jsonb,
	CONSTRAINT "face_clock_attempts_offer_event_id_unique" UNIQUE("offer_event_id")
);
--> statement-breakpoint
CREATE TABLE "face_clock_enrollments" (
	"employee_id" varchar PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"identity" uuid NOT NULL,
	"face_id" text,
	"state" text NOT NULL,
	"consent_version" integer NOT NULL,
	"consent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "face_clock_enrollments_identity_unique" UNIQUE("identity")
);
--> statement-breakpoint
CREATE TABLE "face_clock_spend" (
	"month" date PRIMARY KEY NOT NULL,
	"reserved_micros" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "face_clock_enrollments" ADD CONSTRAINT "face_clock_enrollments_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "face_clock_enrollments" ADD CONSTRAINT "face_clock_enrollments_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE no action ON UPDATE no action;