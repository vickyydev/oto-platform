CREATE TABLE "pos"."fnb_guest_tab" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"reference" serial NOT NULL,
	"label" text,
	"member_id" uuid,
	"admission_sale_id" uuid,
	"opened_by" uuid NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	"left_by" uuid,
	"settlement_sale_id" uuid,
	"written_off_at" timestamp with time zone,
	"written_off_by" uuid,
	"write_off_reason" text
);
--> statement-breakpoint
CREATE TABLE "pos"."fnb_tab_order" (
	"sale_id" uuid PRIMARY KEY NOT NULL,
	"tab_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"band_id" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"added_by" uuid NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" uuid,
	"cancel_reason" text,
	CONSTRAINT "fnb_tab_order_number_positive" CHECK ("pos"."fnb_tab_order"."number" > 0)
);
--> statement-breakpoint
ALTER TABLE "pos"."sale" DROP CONSTRAINT "sale_status_check";--> statement-breakpoint
ALTER TABLE "core"."branch" ADD COLUMN "fnb_guest_tabs_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."sale" ADD COLUMN "fnb_tab_bill" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."sale_line" ADD COLUMN "fnb_tab_source_line_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_member_id_member_id_fk" FOREIGN KEY ("member_id") REFERENCES "crm"."member"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_admission_sale_id_sale_id_fk" FOREIGN KEY ("admission_sale_id") REFERENCES "pos"."sale"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_opened_by_account_id_fk" FOREIGN KEY ("opened_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_left_by_account_id_fk" FOREIGN KEY ("left_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_settlement_sale_id_sale_id_fk" FOREIGN KEY ("settlement_sale_id") REFERENCES "pos"."sale"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_guest_tab" ADD CONSTRAINT "fnb_guest_tab_written_off_by_account_id_fk" FOREIGN KEY ("written_off_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_tab_order" ADD CONSTRAINT "fnb_tab_order_sale_id_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "pos"."sale"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_tab_order" ADD CONSTRAINT "fnb_tab_order_tab_id_fnb_guest_tab_id_fk" FOREIGN KEY ("tab_id") REFERENCES "pos"."fnb_guest_tab"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_tab_order" ADD CONSTRAINT "fnb_tab_order_band_id_band_id_fk" FOREIGN KEY ("band_id") REFERENCES "pos"."band"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_tab_order" ADD CONSTRAINT "fnb_tab_order_added_by_account_id_fk" FOREIGN KEY ("added_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."fnb_tab_order" ADD CONSTRAINT "fnb_tab_order_cancelled_by_account_id_fk" FOREIGN KEY ("cancelled_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fnb_guest_tab_reference" ON "pos"."fnb_guest_tab" USING btree ("branch_id","reference");--> statement-breakpoint
CREATE UNIQUE INDEX "fnb_guest_tab_settlement" ON "pos"."fnb_guest_tab" USING btree ("settlement_sale_id");--> statement-breakpoint
CREATE INDEX "fnb_guest_tab_branch_opened" ON "pos"."fnb_guest_tab" USING btree ("branch_id","opened_at");--> statement-breakpoint
CREATE INDEX "fnb_guest_tab_admission" ON "pos"."fnb_guest_tab" USING btree ("admission_sale_id");--> statement-breakpoint
CREATE INDEX "fnb_guest_tab_member" ON "pos"."fnb_guest_tab" USING btree ("member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fnb_tab_order_number" ON "pos"."fnb_tab_order" USING btree ("tab_id","number");--> statement-breakpoint
ALTER TABLE "pos"."sale_line" ADD CONSTRAINT "sale_line_fnb_tab_source_line_id_sale_line_id_fk" FOREIGN KEY ("fnb_tab_source_line_id") REFERENCES "pos"."sale_line"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale" ADD CONSTRAINT "sale_status_check" CHECK ("pos"."sale"."status" in ('tendering','on_tab','paid','finalised','voided','refunded'));