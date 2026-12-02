ALTER TABLE "pos"."party_payment" ADD COLUMN "kind" text DEFAULT 'payment' NOT NULL;--> statement-breakpoint
ALTER TABLE "pos"."party_payment" ADD COLUMN "write_back_edit_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."party_payment" ADD CONSTRAINT "party_payment_write_back_edit_id_party_edit_id_fk" FOREIGN KEY ("write_back_edit_id") REFERENCES "pos"."party_edit"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "party_payment_write_back_idx" ON "pos"."party_payment" USING btree ("write_back_edit_id");--> statement-breakpoint
ALTER TABLE "pos"."party_payment" ADD CONSTRAINT "party_payment_kind_check" CHECK ("pos"."party_payment"."kind" in ('payment','deposit'));--> statement-breakpoint
ALTER TABLE "pos"."party_payment" ADD CONSTRAINT "party_payment_deposit_check" CHECK ("pos"."party_payment"."kind" <> 'deposit' or ("pos"."party_payment"."additional_bill_id" is null and "pos"."party_payment"."write_back_edit_id" is not null));