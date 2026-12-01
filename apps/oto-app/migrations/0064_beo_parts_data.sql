-- SCRUM-1093 (BEO redesign, story A): the BEO's new data. Expand only: new columns with
-- defaults and one new table; nothing is renamed or dropped, so the release before this
-- one runs on it unchanged.
--   M1 an activity run by an outside company (D28);
--   M2 when a party's new-party steps were finished: every party that exists now is
--      stamped with this moment, so it keeps opening as it does; one made later starts empty;
--   M3 words added to a row of the timeline the BEO makes itself (D23);
--   M4 the add-on whose name is typed on each party, "Other extra (type its price)" (D10).
CREATE TABLE "beo_timeline_step_words" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"source_key" text NOT NULL,
	"words" text NOT NULL,
	"updated_by_user_id" varchar,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "beo_timeline_step_words_event_source_key" UNIQUE("event_id","source_key")
);
--> statement-breakpoint
ALTER TABLE "beo_entertainment_items" ADD COLUMN "outside_company" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "core_events" ADD COLUMN "beo_steps_done_at" timestamp with time zone;--> statement-breakpoint
UPDATE "core_events" SET "beo_steps_done_at" = now() WHERE "beo_steps_done_at" IS NULL;--> statement-breakpoint
ALTER TABLE "package_line_item_templates" ADD COLUMN "name_typed_per_party" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "beo_timeline_step_words" ADD CONSTRAINT "beo_timeline_step_words_event_id_core_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "core_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "beo_timeline_step_words" ADD CONSTRAINT "beo_timeline_step_words_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_beo_timeline_step_words_updated_by" ON "beo_timeline_step_words" USING btree ("updated_by_user_id");
