-- SCRUM-1089 (an Inbox conversation seated on a person rings their OTO App
-- bell; owner, 30 Nov 2026) - expand-only: one new table and one unique key
-- on an existing table. Nothing existing is rewritten or dropped, and a
-- release that does not know them never reads them.
--
--   inbox.assignment_notice                 new table
--       one row per person seat that owes a bell (or was decided not to, as
--       `skipped` with its reason): queued in the seat's own transaction and
--       sent after the commit, the hand-over notices' outbox pattern. Keyed
--       by the assignment, so a replayed request, retry or job writes
--       nothing twice; the row's id is the OTO App notification's id. No
--       guest text, name or number: `target` is the OTO App user id. Empty
--       until the first person seat after this release.
--   inbox.assignment  assignment_tenant_key  UNIQUE (operator_id, id)
--       the key the new table's composite foreign key lands on (every inbox
--       table's tenant fence). `id` is already the primary key, so every
--       existing row satisfies it; building it reads the table once under a
--       short lock. Added before the foreign key that needs it.
CREATE TABLE "inbox"."assignment_notice" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"slot" text NOT NULL,
	"source" text NOT NULL,
	"by_account_id" uuid,
	"reason" text NOT NULL,
	"promoted" boolean DEFAULT false NOT NULL,
	"target" text,
	"state" text DEFAULT 'pending' NOT NULL,
	"error_code" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assignment_notice_slot_check" CHECK ("inbox"."assignment_notice"."slot" in ('primary','support')),
	CONSTRAINT "assignment_notice_source_check" CHECK ("inbox"."assignment_notice"."source" in ('person','host','move','routing','assistant','deposit')),
	CONSTRAINT "assignment_notice_reason_check" CHECK ("inbox"."assignment_notice"."reason" in ('auto','manual','divert','move','reopen')),
	CONSTRAINT "assignment_notice_state_check" CHECK ("inbox"."assignment_notice"."state" in ('pending','sent','failed','skipped')),
	CONSTRAINT "assignment_notice_error_check" CHECK ("inbox"."assignment_notice"."error_code" is null or "inbox"."assignment_notice"."error_code" ~ '^[A-Z][A-Z0-9_]{0,47}$'),
	CONSTRAINT "assignment_notice_target_check" CHECK ("inbox"."assignment_notice"."target" is null or char_length("inbox"."assignment_notice"."target") <= 80),
	CONSTRAINT "assignment_notice_pending_target_check" CHECK ("inbox"."assignment_notice"."state" <> 'pending' or "inbox"."assignment_notice"."target" is not null),
	CONSTRAINT "assignment_notice_sent_check" CHECK ("inbox"."assignment_notice"."state" <> 'sent' or "inbox"."assignment_notice"."sent_at" is not null),
	CONSTRAINT "assignment_notice_attempts_check" CHECK ("inbox"."assignment_notice"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "inbox"."assignment" ADD CONSTRAINT "assignment_tenant_key" UNIQUE("operator_id","id");--> statement-breakpoint
ALTER TABLE "inbox"."assignment_notice" ADD CONSTRAINT "assignment_notice_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox"."assignment_notice" ADD CONSTRAINT "assignment_notice_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox"."assignment_notice" ADD CONSTRAINT "assignment_notice_by_account_id_account_id_fk" FOREIGN KEY ("by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox"."assignment_notice" ADD CONSTRAINT "assignment_notice_conversation_fk" FOREIGN KEY ("operator_id","conversation_id") REFERENCES "inbox"."conversation"("operator_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inbox"."assignment_notice" ADD CONSTRAINT "assignment_notice_assignment_fk" FOREIGN KEY ("operator_id","assignment_id") REFERENCES "inbox"."assignment"("operator_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assignment_notice_once" ON "inbox"."assignment_notice" USING btree ("operator_id","assignment_id");--> statement-breakpoint
CREATE INDEX "assignment_notice_conversation_idx" ON "inbox"."assignment_notice" USING btree ("operator_id","conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "assignment_notice_account_idx" ON "inbox"."assignment_notice" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "assignment_notice_by_account_idx" ON "inbox"."assignment_notice" USING btree ("by_account_id");--> statement-breakpoint
CREATE INDEX "assignment_notice_pending_idx" ON "inbox"."assignment_notice" USING btree ("created_at") WHERE state = 'pending';
