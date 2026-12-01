-- SCRUM-1109 (a clearer band) - 0143: THE ADULT BAND PRINTS A NAME.
--
-- The owner, at the park on 1 December 2026, after the first real bands
-- printed: "we should have customer name or some reference for Adults and
-- kids bands". The prototype's seed had the adult band's "Holder name" off,
-- and every park's adult band template was seeded from it, so the adult band
-- printed no name at all. This turns it on: the family's name, or the receipt
-- number on a walk-in's band.
--
-- Only live adult band templates whose holderName is off (or missing, which
-- reads as off) move. The version is bumped as an edit bumps it, which moves
-- the config bundle's hash, so every box pulls the template at its next
-- heartbeat; the toggle stays editable in the Console afterwards. No other
-- field, template type or archived row is touched.
--
-- TO REVERSE (one park at a time is the Console's toggle; all at once):
-- UPDATE "pos"."print_template" SET "fields" = jsonb_set("fields", '{holderName}', 'false'::jsonb),
--   "version" = "version" + 1, "updated_at" = now()
--   WHERE "type" = 'adult_wristband' AND "archived_at" IS NULL;
UPDATE "pos"."print_template"
SET "fields" = jsonb_set(coalesce("fields", '{}'::jsonb), '{holderName}', 'true'::jsonb, true),
    "version" = "version" + 1,
    "updated_at" = now()
WHERE "type" = 'adult_wristband'
  AND "archived_at" IS NULL
  AND coalesce("fields" ->> 'holderName', 'false') <> 'true';
