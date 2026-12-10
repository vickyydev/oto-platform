-- SCRUM-1209 and SCRUM-1203 — two words added to two checks; nothing else changes.
--
--   edge.print_job.print_job_subject_check  dropped and added again with
--       'refund_drawer' beside the twelve words 0154 gave it. A cash refund
--       prints a second paper for the drawer, signed by the guest and the
--       member of staff: its job names the same pos.refund row
--       (subject_type 'refund_drawer'). Its kind stays 'receipt', so the
--       counter boxes print it with the receipt template they already have.
--   promo.voucher_redemption.voucher_redemption_reason_check  dropped and
--       added again with 'entry_undone' beside the five reasons: a ฿0 entry
--       undone from History gives back the Golden Ticket it used up, as a
--       'released' row after its 'consumed' one.
--
-- Every existing row still satisfies both.
--
-- TO REVERSE: delete the rows of edge.print_job with subject_type
-- 'refund_drawer' and re-add print_job_subject_check with the list of 0154;
-- voucher_redemption is append-only, so a reversal keeps any 'entry_undone'
-- row and leaves that check as it is.
ALTER TABLE "edge"."print_job" DROP CONSTRAINT "print_job_subject_check";--> statement-breakpoint
ALTER TABLE "promo"."voucher_redemption" DROP CONSTRAINT "voucher_redemption_reason_check";--> statement-breakpoint
ALTER TABLE "edge"."print_job" ADD CONSTRAINT "print_job_subject_check" CHECK ("edge"."print_job"."subject_type" is null or "edge"."print_job"."subject_type" in ('sale','sale_line','band','voucher','booking','visit','station','wallet','end_of_day','party_slip','prep_slip','refund','refund_drawer'));--> statement-breakpoint
ALTER TABLE "promo"."voucher_redemption" ADD CONSTRAINT "voucher_redemption_reason_check" CHECK (("promo"."voucher_redemption"."kind" = 'released') = ("promo"."voucher_redemption"."reason" is not null)
          and ("promo"."voucher_redemption"."reason" is null or "promo"."voucher_redemption"."reason" in ('line_removed','sale_voided','moved','lapsed','sale_closed','entry_undone')));