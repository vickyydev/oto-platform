-- The earlier staging release already created this column. Preserve its saved assignments.
ALTER TABLE "beo_party_host_assignments" ADD COLUMN IF NOT EXISTS "supporting_hosts" jsonb;
