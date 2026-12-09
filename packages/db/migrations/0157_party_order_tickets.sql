ALTER TABLE "pos"."prep_slip_print" DROP CONSTRAINT "prep_slip_print_source_check";--> statement-breakpoint
ALTER TABLE "pos"."prep_slip_print" DROP CONSTRAINT "prep_slip_print_variant_check";--> statement-breakpoint
ALTER TABLE "pos"."prep_slip_print" ADD COLUMN "party_charge_id" uuid;--> statement-breakpoint
ALTER TABLE "pos"."prep_slip_print" ADD CONSTRAINT "prep_slip_print_party_charge_id_party_charge_id_fk" FOREIGN KEY ("party_charge_id") REFERENCES "pos"."party_charge"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prep_slip_print_party_charge_idx" ON "pos"."prep_slip_print" USING btree ("party_charge_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prep_slip_print_party_charge_unique" ON "pos"."prep_slip_print" USING btree ("party_charge_id","station") WHERE party_charge_id is not null;--> statement-breakpoint
ALTER TABLE "pos"."prep_slip_print" ADD CONSTRAINT "prep_slip_print_party_order_check" CHECK (("pos"."prep_slip_print"."source" = 'party_order') = ("pos"."prep_slip_print"."party_charge_id" is not null and "pos"."prep_slip_print"."variant" = 'order'));--> statement-breakpoint
ALTER TABLE "pos"."prep_slip_print" ADD CONSTRAINT "prep_slip_print_source_check" CHECK ("pos"."prep_slip_print"."source" in ('refund','party','party_order'));--> statement-breakpoint
ALTER TABLE "pos"."prep_slip_print" ADD CONSTRAINT "prep_slip_print_variant_check" CHECK ("pos"."prep_slip_print"."variant" in ('void','updated','order'));