-- SCRUM-1246 (a copy of every kitchen and bar slip on the staff's check
-- printer) - expand-only: two CHECK swaps that only WIDEN a list. No row is
-- written and no column changes.
--
--   core.station_device.role   + order_check
--       the check printer a station can carry beside its kitchen and bar
--       printers. A station with none prints exactly what it printed before.
--   edge.print_job.role        + order_check
--       the role a copy records when it was routed to that printer.
--
-- TO REVERSE (the CHECK restores fail while a row uses the widened value -
-- delete the order_check rows of core.station_device and the print_job rows
-- with role = 'order_check' first): re-add the two swapped CHECKs with the
-- lists of 0118_dropoff_band_role.
ALTER TABLE "core"."station_device" DROP CONSTRAINT "station_device_role_check";--> statement-breakpoint
ALTER TABLE "edge"."print_job" DROP CONSTRAINT "print_job_role_check";--> statement-breakpoint
ALTER TABLE "core"."station_device" ADD CONSTRAINT "station_device_role_check" CHECK ("core"."station_device"."role" in ('receipt','kids_band','adult_band','dropoff_band','kitchen','bar','order_check','scanner','card_terminal','qr_terminal','gate','cash_drawer'));--> statement-breakpoint
ALTER TABLE "edge"."print_job" ADD CONSTRAINT "print_job_role_check" CHECK ("edge"."print_job"."role" is null or "edge"."print_job"."role" in ('receipt','kids_band','adult_band','dropoff_band','kitchen','bar','order_check','scanner','card_terminal','qr_terminal','gate','cash_drawer'));