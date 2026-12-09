-- SCRUM-1200 (Custom Party at the POS, CUSTOM_PARTY_CONTRACT.md D1.4): where a
-- Custom Party's line came from, so the till can read and change its own lines.
-- Every column is nullable and null on every other party. Expand-only.
ALTER TABLE "beo_package_snapshots" ADD COLUMN IF NOT EXISTS "custom_party" jsonb;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "pos_line_id" uuid;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "line_category" text;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "source_kind" text;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "source_ref" text;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "price_basis" text;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "catalogue_unit_price" integer;--> statement-breakpoint
ALTER TABLE "beo_package_snapshot_items" ADD COLUMN IF NOT EXISTS "price_set_by_name" text;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "beo_package_snapshot_items" ADD CONSTRAINT "beo_package_snapshot_items_price_basis_check"
    CHECK ("price_basis" IS NULL OR "price_basis" IN ('catalogue', 'agreed', 'free'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "beo_package_snapshot_items" ADD CONSTRAINT "beo_package_snapshot_items_catalogue_unit_price_check"
    CHECK ("catalogue_unit_price" IS NULL OR "catalogue_unit_price" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
ALTER TABLE "beo_entertainment_selections" ADD COLUMN IF NOT EXISTS "pos_line_id" uuid;--> statement-breakpoint
ALTER TABLE "beo_entertainment_selections" ADD COLUMN IF NOT EXISTS "price_basis" text;--> statement-breakpoint
ALTER TABLE "beo_entertainment_selections" ADD COLUMN IF NOT EXISTS "catalogue_unit_price" integer;--> statement-breakpoint
ALTER TABLE "beo_entertainment_selections" ADD COLUMN IF NOT EXISTS "price_set_by_name" text;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "beo_entertainment_selections" ADD CONSTRAINT "beo_entertainment_selections_price_basis_check"
    CHECK ("price_basis" IS NULL OR "price_basis" IN ('catalogue', 'agreed', 'free'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "beo_entertainment_selections" ADD CONSTRAINT "beo_entertainment_selections_catalogue_unit_price_check"
    CHECK ("catalogue_unit_price" IS NULL OR "catalogue_unit_price" >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_beo_snapshot_items_pos_line" ON "beo_package_snapshot_items" USING btree ("snapshot_id","pos_line_id") WHERE "pos_line_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uq_beo_entertainment_selections_pos_line" ON "beo_entertainment_selections" USING btree ("event_id","pos_line_id") WHERE "pos_line_id" IS NOT NULL;
