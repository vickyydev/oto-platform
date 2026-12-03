CREATE TABLE "pos"."trading_day_stop" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"generation" integer NOT NULL,
	"blocked" boolean NOT NULL,
	"counter_box_ids" uuid[] NOT NULL,
	"changed_by" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pos"."trading_day_stop" ADD CONSTRAINT "trading_day_stop_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."trading_day_stop" ADD CONSTRAINT "trading_day_stop_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."trading_day_stop" ADD CONSTRAINT "trading_day_stop_changed_by_account_id_fk" FOREIGN KEY ("changed_by") REFERENCES "core"."account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trading_day_stop_branch_date" ON "pos"."trading_day_stop" USING btree ("branch_id","business_date");
--> statement-breakpoint
INSERT INTO "pos"."trading_day_stop"
  (id, operator_id, branch_id, business_date, generation, blocked, counter_box_ids, changed_by)
SELECT d.id, d.operator_id, d.branch_id, d.business_date, 1, NOT coalesce(a.allowed, false),
       ARRAY[]::uuid[], coalesce(a.changed_by, d.closed_by_account_id)
FROM "pos"."end_of_day" d
LEFT JOIN "pos"."closed_day_sales_access" a ON a.end_of_day_id = d.id;
