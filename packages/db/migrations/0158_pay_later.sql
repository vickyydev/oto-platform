-- SCRUM-1223 — Pay later on extra drop-off time, settled at pick-up.
--
--   pos.sale_extension  six nullable columns, nothing else changes:
--     pay_later_at, pay_later_by_account_id, pay_later_by_name — the time was
--       applied before its charge was paid (a child in Drop-Off or Nanny care);
--       who gave it and when, shown at pick-up. The charge stays open.
--     not_collected_at, not_collected_by_account_id, not_collected_reason — a
--       manager marked the amount "not collected" at End of Day, with a reason.
--   Indexes on the two account columns.
--
-- Every existing row reads as before (all six null).
--
-- TO REVERSE: drop the two indexes, the two foreign keys and the six columns.
ALTER TABLE "pos"."sale_extension" ADD COLUMN "pay_later_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD COLUMN "pay_later_by_account_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD COLUMN "pay_later_by_name" text;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD COLUMN "not_collected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD COLUMN "not_collected_by_account_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD COLUMN "not_collected_reason" text;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD CONSTRAINT "sale_extension_pay_later_by_account_id_account_id_fk" FOREIGN KEY ("pay_later_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_extension" ADD CONSTRAINT "sale_extension_not_collected_by_account_id_account_id_fk" FOREIGN KEY ("not_collected_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_extension_pay_later_by_idx" ON "pos"."sale_extension" USING btree ("pay_later_by_account_id");--> statement-breakpoint
CREATE INDEX "sale_extension_not_collected_by_idx" ON "pos"."sale_extension" USING btree ("not_collected_by_account_id");