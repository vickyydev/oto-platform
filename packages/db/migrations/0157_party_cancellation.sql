-- SCRUM-1200 — a party booking cancelled at the till, and its deposit.
--
--   pos.party_cancellation  one row per party cancelled at a till: the reason,
--       the deposits taken at the POS together, the amount a manager chose to
--       hand back and the rest kept by the park (handed back + kept = deposit),
--       how the money went back slice by slice (`tender_allocation`, a
--       refund's own shape), the till, the trading day End of Day counts it
--       on, who cancelled and who decided (a manager at the till, or a
--       manager's approval from the OTO App: its request id and the manager's
--       name), and the till's edit that set the party cancelled in the app.
--   edge.print_job.print_job_subject_check  dropped and added again with
--       'party_cancel' and 'party_cancel_drawer' beside the words 0156 gave
--       it: the refund receipt of the money handed back and, for cash, its
--       signed drawer copy. Their kind stays 'receipt', so the counter boxes
--       print them with the receipt template they already have.
--
-- Every existing row still satisfies the widened check.
--
-- TO REVERSE: delete the rows of edge.print_job with subject_type
-- 'party_cancel' or 'party_cancel_drawer', re-add print_job_subject_check with
-- the list of 0156, and drop pos.party_cancellation.
CREATE TABLE "pos"."party_cancellation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"otoapp_event_id" uuid NOT NULL,
	"station_id" uuid,
	"business_date" date NOT NULL,
	"reason" text NOT NULL,
	"deposit_satang" bigint DEFAULT 0 NOT NULL,
	"handed_back_satang" bigint DEFAULT 0 NOT NULL,
	"kept_satang" bigint DEFAULT 0 NOT NULL,
	"tender_allocation" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decided_by_account_id" uuid,
	"approval_request_id" uuid,
	"decided_by_name" text,
	"created_by_account_id" uuid NOT NULL,
	"write_back_edit_id" uuid,
	"action_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_cancellation_reason_check" CHECK (length(trim("pos"."party_cancellation"."reason")) > 0),
	CONSTRAINT "party_cancellation_amount_check" CHECK ("pos"."party_cancellation"."handed_back_satang" >= 0 and "pos"."party_cancellation"."kept_satang" >= 0 and "pos"."party_cancellation"."handed_back_satang" + "pos"."party_cancellation"."kept_satang" = "pos"."party_cancellation"."deposit_satang")
);
--> statement-breakpoint
ALTER TABLE "edge"."print_job" DROP CONSTRAINT "print_job_subject_check";--> statement-breakpoint
ALTER TABLE "pos"."party_cancellation" ADD CONSTRAINT "party_cancellation_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_cancellation" ADD CONSTRAINT "party_cancellation_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_cancellation" ADD CONSTRAINT "party_cancellation_station_id_station_id_fk" FOREIGN KEY ("station_id") REFERENCES "core"."station"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_cancellation" ADD CONSTRAINT "party_cancellation_decided_by_account_id_account_id_fk" FOREIGN KEY ("decided_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_cancellation" ADD CONSTRAINT "party_cancellation_created_by_account_id_account_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_cancellation" ADD CONSTRAINT "party_cancellation_write_back_edit_id_party_edit_id_fk" FOREIGN KEY ("write_back_edit_id") REFERENCES "pos"."party_edit"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "party_cancellation_event_key" ON "pos"."party_cancellation" USING btree ("operator_id","otoapp_event_id");--> statement-breakpoint
CREATE INDEX "party_cancellation_branch_day_idx" ON "pos"."party_cancellation" USING btree ("branch_id","business_date");--> statement-breakpoint
CREATE INDEX "party_cancellation_station_idx" ON "pos"."party_cancellation" USING btree ("station_id");--> statement-breakpoint
CREATE INDEX "party_cancellation_decided_by_idx" ON "pos"."party_cancellation" USING btree ("decided_by_account_id");--> statement-breakpoint
CREATE INDEX "party_cancellation_created_by_idx" ON "pos"."party_cancellation" USING btree ("created_by_account_id");--> statement-breakpoint
CREATE INDEX "party_cancellation_write_back_idx" ON "pos"."party_cancellation" USING btree ("write_back_edit_id");--> statement-breakpoint
ALTER TABLE "edge"."print_job" ADD CONSTRAINT "print_job_subject_check" CHECK ("edge"."print_job"."subject_type" is null or "edge"."print_job"."subject_type" in ('sale','sale_line','band','voucher','booking','visit','station','wallet','end_of_day','party_slip','prep_slip','refund','refund_drawer','party_cancel','party_cancel_drawer'));