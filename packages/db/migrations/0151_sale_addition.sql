CREATE TABLE "pos"."sale_addition" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"source_sale_id" uuid NOT NULL,
	"added_sale_id" uuid NOT NULL,
	"action_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_account_id" uuid NOT NULL,
	CONSTRAINT "sale_addition_distinct_sales_check" CHECK ("pos"."sale_addition"."source_sale_id" <> "pos"."sale_addition"."added_sale_id")
);
--> statement-breakpoint
ALTER TABLE "pos"."sale_addition" ADD CONSTRAINT "sale_addition_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_addition" ADD CONSTRAINT "sale_addition_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_addition" ADD CONSTRAINT "sale_addition_source_sale_id_sale_id_fk" FOREIGN KEY ("source_sale_id") REFERENCES "pos"."sale"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_addition" ADD CONSTRAINT "sale_addition_added_sale_id_sale_id_fk" FOREIGN KEY ("added_sale_id") REFERENCES "pos"."sale"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."sale_addition" ADD CONSTRAINT "sale_addition_created_by_account_id_account_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sale_addition_added_unique" ON "pos"."sale_addition" USING btree ("added_sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "sale_addition_action_unique" ON "pos"."sale_addition" USING btree ("operator_id","action_id");--> statement-breakpoint
CREATE INDEX "sale_addition_source_idx" ON "pos"."sale_addition" USING btree ("source_sale_id");--> statement-breakpoint
CREATE INDEX "sale_addition_branch_idx" ON "pos"."sale_addition" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "sale_addition_created_by_idx" ON "pos"."sale_addition" USING btree ("created_by_account_id");