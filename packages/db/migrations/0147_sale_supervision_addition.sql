CREATE TABLE "pos"."sale_supervision_addition" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"source_sale_id" uuid NOT NULL,
	"charge_sale_id" uuid NOT NULL,
	"band_id" uuid NOT NULL,
	"checkin_id" uuid NOT NULL,
	"registration_id" uuid NOT NULL,
	"action_id" text NOT NULL,
	"service" text NOT NULL,
	"hours" integer NOT NULL,
	"fee_satang" bigint NOT NULL,
	"food_satang" bigint DEFAULT 0 NOT NULL,
	"amount_satang" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_account_id" uuid NOT NULL,
	"created_by_name" text,
	"applied_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	CONSTRAINT "sale_supervision_addition_status_check" CHECK ("pos"."sale_supervision_addition"."status" in ('pending','applied','voided')),
	CONSTRAINT "sale_supervision_addition_service_check" CHECK ("pos"."sale_supervision_addition"."service" in ('drop_off','nanny')),
	CONSTRAINT "sale_supervision_addition_money_check" CHECK ("pos"."sale_supervision_addition"."fee_satang" >= 0 and "pos"."sale_supervision_addition"."food_satang" >= 0 and "pos"."sale_supervision_addition"."amount_satang" > 0 and "pos"."sale_supervision_addition"."hours" > 0),
	CONSTRAINT "sale_supervision_addition_distinct_sales_check" CHECK ("pos"."sale_supervision_addition"."source_sale_id" <> "pos"."sale_supervision_addition"."charge_sale_id")
);
--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_source_sale_id_sale_id_fk" FOREIGN KEY ("source_sale_id") REFERENCES "pos"."sale"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_charge_sale_id_sale_id_fk" FOREIGN KEY ("charge_sale_id") REFERENCES "pos"."sale"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_band_id_band_id_fk" FOREIGN KEY ("band_id") REFERENCES "pos"."band"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_checkin_id_checkin_id_fk" FOREIGN KEY ("checkin_id") REFERENCES "pos"."checkin"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_registration_id_registration_id_fk" FOREIGN KEY ("registration_id") REFERENCES "crm"."registration"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_supervision_addition" ADD CONSTRAINT "sale_supervision_addition_created_by_account_id_account_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sale_supervision_addition_action_unique" ON "pos"."sale_supervision_addition" USING btree ("operator_id","action_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_supervision_addition_charge_unique" ON "pos"."sale_supervision_addition" USING btree ("charge_sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_supervision_addition_checkin_unique" ON "pos"."sale_supervision_addition" USING btree ("checkin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_supervision_addition_band_pending_unique" ON "pos"."sale_supervision_addition" USING btree ("band_id") WHERE "pos"."sale_supervision_addition"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "sale_supervision_addition_source_idx" ON "pos"."sale_supervision_addition" USING btree ("source_sale_id");--> statement-breakpoint
CREATE INDEX "sale_supervision_addition_band_idx" ON "pos"."sale_supervision_addition" USING btree ("band_id");--> statement-breakpoint
CREATE INDEX "sale_supervision_addition_branch_idx" ON "pos"."sale_supervision_addition" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "sale_supervision_addition_registration_idx" ON "pos"."sale_supervision_addition" USING btree ("registration_id");--> statement-breakpoint
CREATE INDEX "sale_supervision_addition_created_by_idx" ON "pos"."sale_supervision_addition" USING btree ("created_by_account_id");