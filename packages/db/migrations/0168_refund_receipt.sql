-- SCRUM-1209 — a refund prints its own receipt.
--
--   edge.print_job.print_job_subject_check  dropped and added again with
--       'refund' beside the eleven words it held, as 0119 widened it for
--       'prep_slip'. Every existing row still satisfies it. A refund
--       receipt's job names the refund (subject_type 'refund', subject_id
--       the pos.refund id); its kind stays 'receipt', so the counter boxes
--       print it with the receipt template they already have.
--
-- TO REVERSE: delete the rows of edge.print_job with subject_type 'refund',
-- then re-add print_job_subject_check with the list of 0119_prep_slips
-- (ending in 'prep_slip').
ALTER TABLE "edge"."print_job" DROP CONSTRAINT "print_job_subject_check";--> statement-breakpoint
ALTER TABLE "edge"."print_job" ADD CONSTRAINT "print_job_subject_check" CHECK ("edge"."print_job"."subject_type" is null or "edge"."print_job"."subject_type" in ('sale','sale_line','band','voucher','booking','visit','station','wallet','end_of_day','party_slip','prep_slip','refund'));
