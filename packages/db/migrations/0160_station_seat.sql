-- SCRUM-1247 (one person at a station at a time) - expand-only: one new
-- table. No existing row is written and no existing column changes.
--
--   core.station_seat
--       which session holds each station. Free when it has no row, or when
--       that session is revoked, has expired or no longer stands at the
--       station, so nothing ever has to clear it. Kept off core.station on
--       purpose: a station row that changes moves its settings version and
--       makes every box read its settings again.
--
-- No row is written here: a station is held from the first pick after this
-- migration, so the sessions already standing at a station when it runs keep
-- working until one of them picks again.
--
-- TO REVERSE: DROP TABLE "core"."station_seat"; (nothing else refers to it).
CREATE TABLE "core"."station_seat" (
	"station_id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"since" timestamp with time zone NOT NULL,
	"taken_over_at" timestamp with time zone,
	"taken_over_from_account_id" uuid,
	"taken_over_from_session_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_station_id_station_id_fk" FOREIGN KEY ("station_id") REFERENCES "core"."station"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_session_id_session_id_fk" FOREIGN KEY ("session_id") REFERENCES "core"."session"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "core"."account"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_taken_over_from_account_id_account_id_fk" FOREIGN KEY ("taken_over_from_account_id") REFERENCES "core"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "core"."station_seat" ADD CONSTRAINT "station_seat_taken_over_from_session_id_session_id_fk" FOREIGN KEY ("taken_over_from_session_id") REFERENCES "core"."session"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "station_seat_operator_idx" ON "core"."station_seat" USING btree ("operator_id");--> statement-breakpoint
CREATE INDEX "station_seat_branch_idx" ON "core"."station_seat" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "station_seat_session_idx" ON "core"."station_seat" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "station_seat_account_idx" ON "core"."station_seat" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "station_seat_taken_over_from_account_idx" ON "core"."station_seat" USING btree ("taken_over_from_account_id");--> statement-breakpoint
CREATE INDEX "station_seat_taken_over_from_session_idx" ON "core"."station_seat" USING btree ("taken_over_from_session_id");