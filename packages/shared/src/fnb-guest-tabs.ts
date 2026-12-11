import { z } from 'zod';

const id = z.string().uuid();
const amount = z.number().int().nonnegative();
export const FnbTabOrderBody = z.object({
  saleId: id,
  tabId: id,
  create: z.boolean(),
  label: z.string().trim().max(80).optional(),
  band: z.string().trim().max(160).optional(),
  pickupCode: z.string().trim().regex(/^[A-Za-z0-9-]{1,12}$/).optional(),
});
export const FnbTabSearch = z.object({
  search: z.string().trim().max(160).optional(),
  band: z.string().trim().max(160).optional(),
  admissionSaleId: id.optional(),
  draftSaleId: id.optional(),
  saleId: id.optional(),
});
export const FnbTabSummary = z.object({
  id, reference: z.number().int(), label: z.string().nullable(), openedAt: z.string(),
  state: z.enum(['open', 'collecting', 'settled', 'written_off', 'cancelled']),
  leftAt: z.string().nullable(), departureSource: z.enum(['staff', 'exit_gate']).nullable(),
  settlementSaleId: id.nullable(), receipt: z.string().nullable(),
  totalSatang: amount, balanceSatang: amount, orderCount: z.number().int(),
});
export const FnbTabOrderView = z.object({
  saleId: id, number: z.number().int(), addedAt: z.string(), cancelledAt: z.string().nullable(),
  cashier: z.string().nullable(), station: z.string(), amountSatang: amount, pickupCode: z.string().nullable(),
  items: z.array(z.object({ label: z.string(), quantity: z.number().int(), amountSatang: amount })),
  slips: z.array(z.object({ id, kind: z.enum(['kitchen_ticket', 'bar_ticket']), status: z.string(), variant: z.string() })),
});
export const FnbTabDetail = z.object({ tab: FnbTabSummary, orders: z.array(FnbTabOrderView) });
export const FnbTabList = z.object({ enabled: z.boolean(), tabs: z.array(FnbTabSummary) });
export const FnbTabsAtClose = z.array(FnbTabSummary.pick({ reference: true, balanceSatang: true, leftAt: true, departureSource: true }));
export const FnbTabReason = z.object({ reason: z.string().trim().min(1).max(240) });
export type FnbTabOrderInput = z.infer<typeof FnbTabOrderBody>;
export type FnbTabLookup = z.infer<typeof FnbTabSearch>;
export type FnbTabRead = z.infer<typeof FnbTabDetail>;
export type FnbTabRow = z.infer<typeof FnbTabSummary>;
