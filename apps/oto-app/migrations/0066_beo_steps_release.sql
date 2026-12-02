-- SCRUM-1101 (BEO redesign, story I): the release of the new party's steps. Data only, expand
-- only: no table or column changes.
--   R2: every party that exists when the steps are released opens as the record, as it does
--   now. A party made after app migration 0064 and before this release has an empty
--   beo_steps_done_at (0064 stamped only the parties that existed then): it is stamped with
--   this moment, so only a party made from now on opens in Steps.
UPDATE "core_events" SET "beo_steps_done_at" = now() WHERE "beo_steps_done_at" IS NULL;
