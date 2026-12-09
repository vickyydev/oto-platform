CREATE TABLE "pos"."party_booking_link" (
	"code" text PRIMARY KEY NOT NULL,
	"operator_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"otoapp_event_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_by_account_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "party_booking_link_code_check" CHECK ("pos"."party_booking_link"."code" ~ '^[2-9A-HJKMNP-Z]{6,8}$')
);
--> statement-breakpoint
ALTER TABLE "pos"."party_booking_link" ADD CONSTRAINT "party_booking_link_operator_id_operator_id_fk" FOREIGN KEY ("operator_id") REFERENCES "core"."operator"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_booking_link" ADD CONSTRAINT "party_booking_link_branch_id_branch_id_fk" FOREIGN KEY ("branch_id") REFERENCES "core"."branch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pos"."party_booking_link" ADD CONSTRAINT "party_booking_link_created_by_account_id_account_id_fk" FOREIGN KEY ("created_by_account_id") REFERENCES "core"."account"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "party_booking_link_event_key" ON "pos"."party_booking_link" USING btree ("operator_id","otoapp_event_id");--> statement-breakpoint
CREATE INDEX "party_booking_link_branch_idx" ON "pos"."party_booking_link" USING btree ("branch_id");--> statement-breakpoint
CREATE INDEX "party_booking_link_creator_idx" ON "pos"."party_booking_link" USING btree ("created_by_account_id");