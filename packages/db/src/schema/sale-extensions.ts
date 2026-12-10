import { sql } from 'drizzle-orm';
import { bigint, check, index, integer, jsonb, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { idPk, pos, timestamps } from './helpers';
import { account, branch, operator } from './tenancy';
import { band, sale } from './sales';
import { checkin, registration } from './checkin';

export type ExtensionSelection = { mode: 'bands'; bandIds: string[] } | { mode: 'count'; braceletCount: number };

/** Extra play is paid on its own sale; the original admission stays frozen. */
export const saleExtension = pos.table('sale_extension', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
  branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
  sourceSaleId: uuid('source_sale_id').notNull().references(() => sale.id, { onDelete: 'restrict' }),
  chargeSaleId: uuid('charge_sale_id').notNull().references(() => sale.id, { onDelete: 'restrict' }),
  actionId: text('action_id').notNull(),
  optionId: text('option_id').notNull(),
  label: text('label').notNull(),
  minutesAdded: integer('minutes_added').notNull(),
  braceletCount: integer('bracelet_count').notNull(),
  amountSatang: bigint('amount_satang', { mode: 'number' }).notNull(),
  selection: jsonb('selection').$type<ExtensionSelection>().notNull(),
  status: text('status').$type<'pending' | 'applied' | 'voided'>().notNull().default('pending'),
  ...timestamps,
  createdByAccountId: uuid('created_by_account_id').notNull().references(() => account.id, { onDelete: 'restrict' }),
  createdByName: text('created_by_name'),
  appliedAt: timestamp('applied_at', { withTimezone: true, mode: 'date' }),
  voidedAt: timestamp('voided_at', { withTimezone: true, mode: 'date' }),
  /**
   * SCRUM-1223 — PAY LATER: the time was applied before its charge was paid,
   * for a child in Drop-Off or Nanny care; the charge stays open and is paid
   * at pick-up. Who gave it and when, shown at pick-up.
   */
  payLaterAt: timestamp('pay_later_at', { withTimezone: true, mode: 'date' }),
  payLaterByAccountId: uuid('pay_later_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
  payLaterByName: text('pay_later_by_name'),
  /** SCRUM-1223 — a manager marked a Pay later amount "not collected" at End of Day, with a reason. */
  notCollectedAt: timestamp('not_collected_at', { withTimezone: true, mode: 'date' }),
  notCollectedByAccountId: uuid('not_collected_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
  notCollectedReason: text('not_collected_reason'),
}, (t) => [
  index('sale_extension_pay_later_by_idx').on(t.payLaterByAccountId),
  index('sale_extension_not_collected_by_idx').on(t.notCollectedByAccountId),
  uniqueIndex('sale_extension_action_unique').on(t.operatorId, t.actionId),
  uniqueIndex('sale_extension_charge_unique').on(t.chargeSaleId),
  uniqueIndex('sale_extension_pending_unique').on(t.sourceSaleId).where(sql`${t.status} = 'pending'`),
  index('sale_extension_source_idx').on(t.sourceSaleId),
  index('sale_extension_branch_idx').on(t.branchId),
  index('sale_extension_created_by_idx').on(t.createdByAccountId),
  check('sale_extension_status_check', sql`${t.status} in ('pending','applied','voided')`),
  check('sale_extension_positive_check', sql`${t.minutesAdded} > 0 and ${t.braceletCount} > 0 and ${t.amountSatang} > 0`),
  check('sale_extension_distinct_sales_check', sql`${t.sourceSaleId} <> ${t.chargeSaleId}`),
]);

/**
 * SCRUM-1204 — DROP-OFF OR NANNY ADDED TO A VISIT ALREADY INSIDE. The service
 * fee (and any prepaid food) is paid on its own charge sale, as Add time is;
 * the admission stays frozen. The stay (`pos.checkin`, id = `checkin_id`) is
 * tied to the child's EXISTING band when the charge is finalised, and ended
 * when the charge is voided or refunded.
 */
export const saleSupervisionAddition = pos.table('sale_supervision_addition', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
  branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
  sourceSaleId: uuid('source_sale_id').notNull().references(() => sale.id, { onDelete: 'restrict' }),
  chargeSaleId: uuid('charge_sale_id').notNull().references(() => sale.id, { onDelete: 'restrict' }),
  bandId: uuid('band_id').notNull().references(() => band.id, { onDelete: 'restrict' }),
  checkinId: uuid('checkin_id').notNull().references(() => checkin.id, { onDelete: 'restrict' }),
  registrationId: uuid('registration_id').notNull().references(() => registration.id, { onDelete: 'restrict' }),
  actionId: text('action_id').notNull(),
  service: text('service').$type<'drop_off' | 'nanny'>().notNull(),
  hours: integer('hours').notNull(),
  feeSatang: bigint('fee_satang', { mode: 'number' }).notNull(),
  foodSatang: bigint('food_satang', { mode: 'number' }).notNull().default(0),
  amountSatang: bigint('amount_satang', { mode: 'number' }).notNull(),
  status: text('status').$type<'pending' | 'applied' | 'voided'>().notNull().default('pending'),
  ...timestamps,
  createdByAccountId: uuid('created_by_account_id').notNull().references(() => account.id, { onDelete: 'restrict' }),
  createdByName: text('created_by_name'),
  appliedAt: timestamp('applied_at', { withTimezone: true, mode: 'date' }),
  voidedAt: timestamp('voided_at', { withTimezone: true, mode: 'date' }),
}, (t) => [
  uniqueIndex('sale_supervision_addition_action_unique').on(t.operatorId, t.actionId),
  uniqueIndex('sale_supervision_addition_charge_unique').on(t.chargeSaleId),
  uniqueIndex('sale_supervision_addition_checkin_unique').on(t.checkinId),
  uniqueIndex('sale_supervision_addition_band_pending_unique').on(t.bandId).where(sql`${t.status} = 'pending'`),
  index('sale_supervision_addition_source_idx').on(t.sourceSaleId),
  index('sale_supervision_addition_band_idx').on(t.bandId),
  index('sale_supervision_addition_branch_idx').on(t.branchId),
  index('sale_supervision_addition_registration_idx').on(t.registrationId),
  index('sale_supervision_addition_created_by_idx').on(t.createdByAccountId),
  check('sale_supervision_addition_status_check', sql`${t.status} in ('pending','applied','voided')`),
  check('sale_supervision_addition_service_check', sql`${t.service} in ('drop_off','nanny')`),
  check('sale_supervision_addition_money_check', sql`${t.feeSatang} >= 0 and ${t.foodSatang} >= 0 and ${t.amountSatang} > 0 and ${t.hours} > 0`),
  check('sale_supervision_addition_distinct_sales_check', sql`${t.sourceSaleId} <> ${t.chargeSaleId}`),
]);

/** Selected-band paid minutes, retained after refund; no inferred gate expiry. */
export const saleExtensionBand = pos.table('sale_extension_band', {
  id: idPk(),
  extensionId: uuid('extension_id').notNull().references(() => saleExtension.id, { onDelete: 'restrict' }),
  bandId: uuid('band_id').notNull().references(() => band.id, { onDelete: 'restrict' }),
  minutesAdded: integer('minutes_added').notNull(),
  appliedAt: timestamp('applied_at', { withTimezone: true, mode: 'date' }),
  revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
  ...timestamps,
}, (t) => [
  uniqueIndex('sale_extension_band_unique').on(t.extensionId, t.bandId),
  index('sale_extension_band_band_idx').on(t.bandId),
  check('sale_extension_band_minutes_check', sql`${t.minutesAdded} > 0`),
]);

/**
 * SCRUM-1204 — A SALE ADDED TO A PAID ORDER ("Edit order" → Add to this
 * order, or the second half of Replace an item). The added sale is an
 * ordinary sale of its own, paid the ordinary way; this row only says which
 * order it belongs to. The source sale stays frozen. One added sale belongs
 * to one order (`added_sale_id` unique).
 */
export const saleAddition = pos.table('sale_addition', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id, { onDelete: 'restrict' }),
  branchId: uuid('branch_id').notNull().references(() => branch.id, { onDelete: 'restrict' }),
  sourceSaleId: uuid('source_sale_id').notNull().references(() => sale.id, { onDelete: 'restrict' }),
  addedSaleId: uuid('added_sale_id').notNull().references(() => sale.id, { onDelete: 'restrict' }),
  actionId: text('action_id').notNull(),
  ...timestamps,
  createdByAccountId: uuid('created_by_account_id').notNull().references(() => account.id, { onDelete: 'restrict' }),
}, (t) => [
  uniqueIndex('sale_addition_added_unique').on(t.addedSaleId),
  uniqueIndex('sale_addition_action_unique').on(t.operatorId, t.actionId),
  index('sale_addition_source_idx').on(t.sourceSaleId),
  index('sale_addition_branch_idx').on(t.branchId),
  index('sale_addition_created_by_idx').on(t.createdByAccountId),
  check('sale_addition_distinct_sales_check', sql`${t.sourceSaleId} <> ${t.addedSaleId}`),
]);
