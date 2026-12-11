ALTER TABLE "core"."branch"
  ADD COLUMN IF NOT EXISTS "legal_name" text,
  ADD COLUMN IF NOT EXISTS "tax_branch_number" text,
  ADD COLUMN IF NOT EXISTS "tax_id" text;
