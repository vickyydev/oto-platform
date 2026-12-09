CREATE TABLE "pos"."party_guest_sale" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"otoapp_event_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"band_id" uuid NOT NULL,
	"account_id" uuid,
	"station_id" uuid,
	"action_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."party_charge" ADD COLUMN "band_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."party_guest_sale" ADD CONSTRAINT "party_guest_sale_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_guest_sale" ADD CONSTRAINT "party_guest_sale_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_guest_sale" ADD CONSTRAINT "party_guest_sale_sale_id_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "pos"."sale"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_guest_sale" ADD CONSTRAINT "party_guest_sale_band_id_band_id_fk" FOREIGN KEY ("band_id") REFERENCES "pos"."band"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_guest_sale" ADD CONSTRAINT "party_guest_sale_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_guest_sale" ADD CONSTRAINT "party_guest_sale_station_id_station_id_fk" FOREIGN KEY ("station_id") REFERENCES "core"."station"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "party_guest_sale_sale_unique" ON "pos"."party_guest_sale" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "party_guest_sale_operator_idx" ON "pos"."party_guest_sale" USING btree ("operator_id");--> statement-breakpoint
CREATE INDEX "party_guest_sale_branch_idx" ON "pos"."party_guest_sale" USING btree ("branch_id","created_at");--> statement-breakpoint
CREATE INDEX "party_guest_sale_event_idx" ON "pos"."party_guest_sale" USING btree ("otoapp_event_id","created_at");--> statement-breakpoint
CREATE INDEX "party_guest_sale_band_idx" ON "pos"."party_guest_sale" USING btree ("band_id");--> statement-breakpoint
CREATE INDEX "party_guest_sale_account_idx" ON "pos"."party_guest_sale" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "party_guest_sale_station_idx" ON "pos"."party_guest_sale" USING btree ("station_id");--> statement-breakpoint
ALTER TABLE "pos"."party_charge" ADD CONSTRAINT "party_charge_band_id_band_id_fk" FOREIGN KEY ("band_id") REFERENCES "pos"."band"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "party_charge_band_idx" ON "pos"."party_charge" USING btree ("band_id");