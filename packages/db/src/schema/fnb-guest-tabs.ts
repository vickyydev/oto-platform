import { sql } from 'drizzle-orm';
import { check, index, integer, serial, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { idPk, pos } from './helpers';
import { account, branch, operator } from './tenancy';
import { member } from './members';
import { band, sale } from './sales';

/** One numbered bill at one park. A walk-in needs only the reference. */
export const fnbGuestTab = pos.table('fnb_guest_tab', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id),
  branchId: uuid('branch_id').notNull().references(() => branch.id),
  reference: serial('reference').notNull(),
  label: text('label'),
  memberId: uuid('member_id').references(() => member.id),
  admissionSaleId: uuid('admission_sale_id').references(() => sale.id),
  openedBy: uuid('opened_by').notNull().references(() => account.id),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  leftAt: timestamp('left_at', { withTimezone: true }),
  leftBy: uuid('left_by').references(() => account.id),
  settlementSaleId: uuid('settlement_sale_id').references(() => sale.id),
  writtenOffAt: timestamp('written_off_at', { withTimezone: true }),
  writtenOffBy: uuid('written_off_by').references(() => account.id),
  writeOffReason: text('write_off_reason'),
}, t => [
  uniqueIndex('fnb_guest_tab_reference').on(t.branchId, t.reference),
  uniqueIndex('fnb_guest_tab_settlement').on(t.settlementSaleId),
  index('fnb_guest_tab_branch_opened').on(t.branchId, t.openedAt),
  index('fnb_guest_tab_admission').on(t.admissionSaleId),
  index('fnb_guest_tab_member').on(t.memberId),
]);

/** The original sale retains the quote, lines, stock movements, prep slips and cashier. */
export const fnbTabOrder = pos.table('fnb_tab_order', {
  saleId: uuid('sale_id').primaryKey().references(() => sale.id),
  tabId: uuid('tab_id').notNull().references(() => fnbGuestTab.id),
  number: integer('number').notNull(),
  bandId: uuid('band_id').references(() => band.id),
  addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  addedBy: uuid('added_by').notNull().references(() => account.id),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  cancelledBy: uuid('cancelled_by').references(() => account.id),
  cancelReason: text('cancel_reason'),
}, t => [
  uniqueIndex('fnb_tab_order_number').on(t.tabId, t.number),
  check('fnb_tab_order_number_positive', sql`${t.number} > 0`),
]);
