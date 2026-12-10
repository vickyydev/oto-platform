import { z } from 'zod';

/**
 * SCRUM-1223 — Pay later on extra drop-off time, settled at pick-up. What is
 * owed: each Pay later still unpaid, who gave it and when. Read at pick-up,
 * on the release window and on End of Day ("Owed, Pay later").
 */
export const PayLaterOwedItemSchema = z.object({
  extensionId: z.string().uuid(),
  sourceSaleId: z.string().uuid(),
  chargeSaleId: z.string().uuid(),
  label: z.string(),
  amountSatang: z.number().int(),
  addedAt: z.string(),
  addedByName: z.string().nullable(),
  businessDate: z.string(),
  /** The admission's receipt number, where End of Day names it. */
  receiptNumber: z.string().nullable(),
});
export type PayLaterOwedItem = z.infer<typeof PayLaterOwedItemSchema>;

export const PayLaterOwedSchema = z.object({
  totalSatang: z.number().int(),
  items: z.array(PayLaterOwedItemSchema),
});
export type PayLaterOwed = z.infer<typeof PayLaterOwedSchema>;

/** A manager releases a child with money owed: the reason is required. */
export const PayLaterOverrideSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

/** End of Day: a manager marks a Pay later amount not collected. */
export const PayLaterNotCollectedSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict();

/** "added as Pay later by … at …", in the branch's clock. */
export function payLaterAddedLine(item: Pick<PayLaterOwedItem, 'addedAt' | 'addedByName'>, timezone: string): string {
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(item.addedAt));
  return `added as Pay later by ${item.addedByName ?? 'recorded staff'} at ${at}`;
}
