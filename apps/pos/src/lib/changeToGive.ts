import type { SaleTenderPayload } from '@/api/sales';

/**
 * SCRUM-1232 — THE CHANGE STILL TO HAND BACK, ON THE PAID SCREEN.
 *
 * The payment step shows the change while the cash is being counted
 * (`PaymentTenderPanel`, tendered minus amount); once Confirm closed the sale
 * the completed screen said nothing about it, so a cashier who pressed before
 * counting the change out had no figure left to read. Every settlement the
 * payment stage hands `onComplete` carries what its tender took: for cash, what
 * was handed over (`tenderedSatang`) and what goes back (`changeSatang`).
 *
 * Only the cash parts count. A card, QR or credit part has no change, and a
 * party's deposit (`partyDeposit`) was taken on another day: whatever change it
 * gave was handed back then, so it is left out.
 */
export type ChangeSettlement = Pick<SaleTenderPayload, 'kind' | 'amountSatang' | 'tenderedSatang' | 'changeSatang'> & {
  partyDeposit?: true;
};

/** What the paid screen says: the change to give and the cash it came from, in satang. */
export interface CashChange {
  changeSatang: number;
  receivedSatang: number;
}

/** The change of this sale's cash parts and the cash received; null when there is no change to give. */
export function changeToGive(settlements: readonly ChangeSettlement[]): CashChange | null {
  const cash = settlements.filter((part) => part.kind === 'cash' && !part.partyDeposit);
  const changeOf = (part: ChangeSettlement): number => Math.max(0, part.changeSatang ?? 0);
  const changeSatang = cash.reduce((sum, part) => sum + changeOf(part), 0);
  if (!(changeSatang > 0)) return null;
  const receivedSatang = cash.reduce((sum, part) => sum + (part.tenderedSatang ?? part.amountSatang + changeOf(part)), 0);
  return { changeSatang, receivedSatang };
}
