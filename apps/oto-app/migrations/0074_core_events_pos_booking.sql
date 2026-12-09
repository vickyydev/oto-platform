-- BIRTHDAY BOOKING AT THE POS (SCRUM-1200, wave 1): a birthday party booked at
-- a till through the directory API (POST /api/directory/party-bookings).
--
-- Three columns on core_events, all null on every existing event (nothing is
-- backfilled):
--   booking_number        "B-<n>", n from core_event_booking_number_seq: short,
--                         readable, read out to the host; unique per park group
--                         (the sequence is global, the index per tenant);
--   when_deposit_used_up  the host's answer to "When the deposit is used up,
--                         who pays for further orders?": guests_pay or
--                         host_pays. Asked and shown in wave 1, applied to the
--                         party's orders in wave 2;
--   pos_created_by_name   the display name of the POS account that booked it.
--
-- otoapp_v.events is restated exactly as 0045 wrote it, with booking_number
-- and when_deposit_used_up APPENDED after updated_at (CREATE OR REPLACE VIEW
-- only accepts new columns at the end; it keeps the view's grants and the
-- views built on it). The api reads both through to_jsonb(ev), so an api
-- deployed before this migration keeps working. Expand-only.
CREATE SEQUENCE IF NOT EXISTS core_event_booking_number_seq START 1001;
--> statement-breakpoint
ALTER TABLE "core_events" ADD COLUMN IF NOT EXISTS "booking_number" text;
--> statement-breakpoint
-- Postgres names this column check core_events_when_deposit_used_up_check, the
-- name server/db/coreSchema.ts declares.
ALTER TABLE "core_events" ADD COLUMN IF NOT EXISTS "when_deposit_used_up" text
  CHECK ("when_deposit_used_up" IS NULL OR "when_deposit_used_up" IN ('guests_pay', 'host_pays'));
--> statement-breakpoint
ALTER TABLE "core_events" ADD COLUMN IF NOT EXISTS "pos_created_by_name" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_core_events_tenant_booking_number"
  ON "core_events" USING btree ("tenant_id", "booking_number") WHERE "core_events"."booking_number" IS NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE VIEW otoapp_v.events AS
SELECT
  e.id,
  e.tenant_id,
  e.branch_id AS otoapp_branch_id,
  CASE
    WHEN b.core_branch_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN b.core_branch_id::uuid
  END AS branch_id,
  CASE e.event_type
    WHEN 'camp' THEN 'camp'
    WHEN 'birthday' THEN 'party'
    WHEN 'private_event' THEN 'party'
    WHEN 'school_group' THEN 'party'
    ELSE 'event'
  END AS type,
  e.event_type::text AS app_event_type,
  e.title,
  e.status,
  e.is_archived AS archived,
  e.event_date AS start_date,
  CASE WHEN e.event_type = 'camp' THEN e.camp_end_date ELSE e.event_date END AS end_date,
  CASE
    WHEN e.event_type = 'camp' AND jsonb_typeof(e.camp_cancelled_days) = 'array'
      THEN ARRAY(SELECT jsonb_array_elements_text(e.camp_cancelled_days))
    ELSE '{}'::text[]
  END AS cancelled_days,
  e.start_time,
  e.end_time,
  e.location_text AS location,
  e.num_children AS expected_kids,
  e.num_adults AS expected_adults,
  e.entry_price_weekday_thb::bigint * 100 AS entry_price_weekday_satang,
  e.entry_price_weekend_thb::bigint * 100 AS entry_price_weekend_satang,
  e.child_name,
  e.kid_turning_age,
  e.booking_name,
  e.parent_name,
  e.whatsapp_phone_e164 AS parent_phone,
  e.activities,
  e.decoration,
  e.total_value::bigint * 100 AS total_value_satang,
  (CASE
    WHEN d.details_thb IS NOT NULL THEN d.details_thb
    WHEN d.paid_thb IS NOT NULL THEN d.paid_thb
    ELSE e.prepayment_amount
  END)::bigint * 100 AS deposit_satang,
  CASE
    WHEN d.details_thb IS NOT NULL THEN COALESCE(d.details_day, d.paid_day, d.own_day)
    WHEN d.paid_thb IS NOT NULL THEN COALESCE(d.paid_day, d.details_day, d.own_day)
    ELSE e.prepayment_date
  END AS deposit_date,
  e.created_at AT TIME ZONE 'UTC' AS created_at,
  e.updated_at AT TIME ZONE 'UTC' AS updated_at,
  e.booking_number,
  e.when_deposit_used_up
FROM core_events e
JOIN branches b ON b.id = e.branch_id AND b.tenant_id = e.tenant_id
LEFT JOIN beo_event_billing bl ON bl.event_id = e.id
CROSS JOIN LATERAL (
  SELECT
    CASE
      WHEN jsonb_typeof(bl.add_ons) = 'object'
       AND (bl.add_ons -> 'partyDetails' ->> 'prepaymentReceived') ~ '^\s*[0-9]{1,9}(\.[0-9]+)?\s*$'
        THEN NULLIF(round((bl.add_ons -> 'partyDetails' ->> 'prepaymentReceived')::numeric)::integer, 0)
    END AS details_thb,
    CASE
      WHEN jsonb_typeof(bl.add_ons) = 'object'
       AND jsonb_typeof(bl.add_ons -> 'partyDetails' -> 'depositDate') = 'string'
       AND substr(btrim(bl.add_ons -> 'partyDetails' ->> 'depositDate'), 1, 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        THEN substr(btrim(bl.add_ons -> 'partyDetails' ->> 'depositDate'), 1, 10)
    END AS details_day,
    CASE WHEN bl.deposit_paid AND bl.deposit_paid_amount > 0 THEN bl.deposit_paid_amount END AS paid_thb,
    CASE WHEN bl.deposit_paid THEN bl.deposit_paid_at::date::text END AS paid_day,
    CASE
      WHEN substr(btrim(e.prepayment_date), 1, 10) ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        THEN substr(btrim(e.prepayment_date), 1, 10)
    END AS own_day
) d
WHERE b.core_branch_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
