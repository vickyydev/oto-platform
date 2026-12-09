-- SCRUM-1205 (gate rules from the test day) - 0152: A STAFF EXIT PASS IS A BAND EVENT.
--
-- "Allow exit" at the till writes a band_event of the new kind 'exit_pass'
-- (detail: validUntil, reason, accountId). The platform sends a pass that is
-- still valid, and not followed by an exit, on the band's row in the box's
-- bands scope. Only the kind list of the check widens: no row changes, and
-- run again on a database that has it, it leaves the same constraint.
ALTER TABLE "pos"."band_event" DROP CONSTRAINT "band_event_kind_check";--> statement-breakpoint
ALTER TABLE "pos"."band_event" ADD CONSTRAINT "band_event_kind_check" CHECK ("pos"."band_event"."kind" in ('minted','reprinted','replaced','revoked','scanned','entry','exit','denied','timeout','alarm','exit_pass'));
