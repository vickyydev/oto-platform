CREATE TABLE "pos"."food_pickup" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"station_id" uuid NOT NULL,
	"kitchen_scope" uuid NOT NULL,
	"code" text NOT NULL,
	"sale_id" uuid,
	"claimed_by" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"collected_at" timestamp with time zone,
	"collected_by" uuid
);
--> statement-breakpoint
CREATE TABLE "pos"."closed_day_sales_access" (
	"end_of_day_id" uuid PRIMARY KEY NOT NULL,
	"allowed" boolean NOT NULL,
	"reason" text NOT NULL,
	"changed_by" uuid NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."food_pickup" ADD CONSTRAINT "food_pickup_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."food_pickup" ADD CONSTRAINT "food_pickup_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."food_pickup" ADD CONSTRAINT "food_pickup_station_id_station_id_fk" FOREIGN KEY ("station_id") REFERENCES "core"."station"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."food_pickup" ADD CONSTRAINT "food_pickup_sale_id_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "pos"."sale"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."food_pickup" ADD CONSTRAINT "food_pickup_claimed_by_account_id_fk" FOREIGN KEY ("claimed_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."food_pickup" ADD CONSTRAINT "food_pickup_collected_by_account_id_fk" FOREIGN KEY ("collected_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."closed_day_sales_access" ADD CONSTRAINT "closed_day_sales_access_end_of_day_id_end_of_day_id_fk" FOREIGN KEY ("end_of_day_id") REFERENCES "pos"."end_of_day"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."closed_day_sales_access" ADD CONSTRAINT "closed_day_sales_access_changed_by_account_id_fk" FOREIGN KEY ("changed_by") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "food_pickup_sale_unique" ON "pos"."food_pickup" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "food_pickup_waiting_idx" ON "pos"."food_pickup" USING btree ("branch_id","kitchen_scope","code") WHERE "pos"."food_pickup"."collected_at" is null;