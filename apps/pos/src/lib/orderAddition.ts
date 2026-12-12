import { useEffect, useMemo, useRef } from 'react';
import { linkSaleAddition, type ApiSaleDetail, type SaleAdditionsRead } from '@/api/history';
import type { SaleWriteState } from '@/lib/saleWriter';
import type { Correction } from '@/lib/correctedOrder';
import type { CustomerTier, Member, Wristband } from '@/types';
import { satangText } from '@/lib/bahtText';

/**
 * SCRUM-1204 — "EDIT ORDER" ON A PAID SALE.
 *
 * A paid sale is frozen. "Add to this order" opens the right selling screen
 * with an EMPTY cart and the original's customer, member and rate carried over
 * (the "Start corrected order" hand-over, `lib/correctedOrder.ts`); the sale
 * written there is paid the ordinary way, so its wristbands are only the
 * people it adds, and once it is paid it is recorded as added to the original
 * (`POST /sales/:id/additions`). "Replace an item" is the existing item refund
 * followed by the same hand-over; "Remove an item" is the item refund alone.
 */

/** The paid order a new sale is added to. */
export interface OrderAdditionTarget {
  originalHasAdult?: boolean;
  sourceSaleId: string;
  receiptNumber: string | null;
}

/** Where the addition is rung up: tickets and services at the till, food and drinks at the food station, shop items at the shop. */
export type AddDestination = 'till' | 'fnb' | 'shop';

export const ADD_DESTINATIONS: readonly { id: AddDestination; label: string; note: string; path: string }[] = [
  { id: 'till', label: 'Tickets and services', note: 'More people, tickets, socks, add-ons', path: '/' },
  { id: 'fnb', label: 'Food and drinks', note: 'Opens the food station', path: '/order-station' },
  { id: 'shop', label: 'Shop items', note: 'Opens the shop', path: '/merch-station' },
];

/**
 * The order a new sale is added to. A sale that was itself added belongs to
 * its original, so an addition to it is added to the original.
 */
export function additionTargetOf(detail: Pick<ApiSaleDetail, 'sale'>, read: SaleAdditionsRead | null): OrderAdditionTarget {
  const adult = read?.originalHasAdult ? { originalHasAdult: true } : {};
  if (read?.addedTo) return { ...adult, sourceSaleId: read.addedTo.saleId, receiptNumber: read.addedTo.receiptNumber };
  return { ...adult, sourceSaleId: detail.sale.id, receiptNumber: detail.sale.receiptNumber ?? null };
}

/**
 * The hand-over for "Add to this order": an empty cart at the chosen screen,
 * carrying the original's customer and rate. The member is read by the caller
 * (as "Start corrected order" does) and passed in.
 *
 * SCRUM-1222 — and the bracelet the order was found by, read again by the
 * caller as the counters read a scan (`scanBand`): the food station and the
 * shop open past their scan step, so without it the added sale never saw the
 * bracelet's credit and offered no way to pay with it. With it, the credit is
 * offered exactly as on a sale started by scanning that bracelet there.
 */
export function additionHandoff(
  detail: Pick<ApiSaleDetail, 'sale' | 'takeaway' | 'noServe' | 'pickupCode'>,
  destination: AddDestination,
  target: OrderAdditionTarget,
  member?: Member | null,
  wristband?: Wristband | null,
): Correction {
  const branchId = detail.sale.branchId;
  const notice = `Adding to order ${target.receiptNumber ?? ''}`.trim() + '. Choose what to add, then take payment as usual.';
  if (destination === 'shop') {
    // The order's customer goes with it, as the window says: no wristband to scan, no guest.
    const customer = detail.sale.memberId
      ? { memberId: detail.sale.memberId, name: member?.nickname || null, phone: member?.phone || null }
      : null;
    return { kind: 'shop', ...(branchId ? { branchId } : {}), addTo: target, ...(customer ? { customer } : {}), ...(wristband ? { wristband } : {}) };
  }
  if (destination === 'fnb') {
    return { kind: 'fnb', ...(detail.pickupCode && { pickupCode: detail.pickupCode }),
      ...(detail.takeaway && { takeaway: true }), ...(detail.noServe && { noServe: true }), ...(branchId ? { branchId } : {}), lines: [], notice, addTo: target, ...(wristband ? { wristband } : {}) };
  }
  return {
    kind: 'ticket',
    ...(branchId ? { branchId } : {}),
    tier: detail.sale.customerTier as CustomerTier,
    lines: [],
    ...(detail.sale.memberId ? { memberId: detail.sale.memberId } : {}),
    ...(member ? { member, customerPhone: member.phone, customerNickname: member.nickname } : {}),
    notice,
    addTo: target,
  };
}

/**
 * SCRUM-1222 — the bracelet whose credit an addition at the food station or
 * the shop is offered: the one staff scanned to find the order, else the one
 * the order itself was rung on (a food order on one child's band). None for
 * the ticket till, which takes no credit on any sale.
 */
export function additionBandOf(
  destination: AddDestination,
  scannedBand: string | null | undefined,
  detail: Pick<ApiSaleDetail, 'correctionBandShortCode'>,
): string | null {
  if (destination === 'till') return null;
  return scannedBand?.trim() || detail.correctionBandShortCode?.trim() || null;
}

/** The link's action id: one per added sale, so a retry replays rather than writing twice. */
export const additionActionId = (addedSaleId: string): string => `sale-addition:${addedSaleId}`;

const PEOPLE_KINDS = new Set(['kids', 'adults_paid', 'adults_free']);

/**
 * What one row of "Remove an item" says under its price: a line of several
 * people is refunded whole, everyone on it (the refund takes no part of such a
 * line); a shop line of several units asks how many in the refund, which it
 * already can. Anything else is its price alone.
 */
export function removeItemNote(
  item: { id: string; amountSatang: number; units?: { sold: number; returned: number } },
  detail: Pick<ApiSaleDetail, 'lines'> | null,
): string {
  const price = `฿${satangText(item.amountSatang)}`;
  if (item.units) {
    const left = item.units.sold - item.units.returned;
    return left > 1 ? `${price} · ${left} left: choose how many in the refund` : price;
  }
  const people = (detail?.lines ?? [])
    .filter((line) => line.cartLineId === item.id && PEOPLE_KINDS.has(line.kind))
    .reduce((sum, line) => sum + line.quantity, 0);
  return people > 1 ? `${price} · the whole line is refunded, all ${people} people on it` : price;
}

/**
 * The items added to this order later, each on its own sale: listed with the
 * order's own so staff see everything on it, and refunded from that sale.
 */
export function addedItemRows(read: SaleAdditionsRead | null): { key: string; title: string; note: string }[] {
  return (read?.added ?? [])
    .filter((sale) => sale.status !== 'refunded')
    .flatMap((sale) => sale.items.map((item, i) => ({
      key: `${sale.saleId}:${i}`,
      title: `${item.quantity} × ${item.label}`,
      note: `Added on its own sale${sale.receiptNumber ? ` ${sale.receiptNumber}` : ''}: refund it from that sale in History.`,
    })));
}

/** Record a paid sale as added to its order. */
export async function linkAddedSale(target: OrderAdditionTarget, addedSaleId: string): Promise<void> {
  await linkSaleAddition(target.sourceSaleId, { actionId: additionActionId(addedSaleId), addedSaleId });
}

type ToastFn = (input: { title: string; description?: string; variant?: 'destructive'; duration?: number }) => unknown;

/**
 * A selling screen's side of the hand-over: armed with the order when the
 * screen opens for "Add to this order", it links the next sale this screen
 * finishes (`written`: paid and numbered) and disarms. Cancelling the cart
 * disarms it (`clear`), so the next customer's sale is never linked.
 */
export function useAddedSaleLink(
  state: SaleWriteState,
  toast: ToastFn,
  /**
   * SCRUM-1205 — told the order whenever it is armed and when it disarms, so
   * the screen can name it on the cart it sends (`addToSaleId`): an order
   * takes one discount, the sales added to it included.
   */
  onTarget?: (target: OrderAdditionTarget | null) => void,
) {
  /** The order, and the sale already on this screen when it was armed: that one is never linked. */
  const armed = useRef<{ target: OrderAdditionTarget; onScreen: string | null } | null>(null);
  const onScreen = useRef<string | null>(null);
  const told = useRef(onTarget);
  told.current = onTarget;
  onScreen.current = state.kind === 'idle' ? null : state.saleId;
  useEffect(() => {
    if (!armed.current || state.kind !== 'written' || state.saleId === armed.current.onScreen) return;
    const { target } = armed.current;
    armed.current = null;
    told.current?.(null);
    const order = target.receiptNumber ?? 'the original order';
    linkAddedSale(target, state.saleId).then(
      () => toast({ title: `Added to order ${order}` }),
      (err: unknown) => toast({
        title: 'Paid, but not added to the order',
        description: `${err instanceof Error ? err.message : 'The platform did not answer.'} The sale stands on its own; note it against ${order}.`,
        variant: 'destructive',
        duration: 20000,
      }),
    );
  }, [state, toast]);
  return useMemo(() => ({
    arm: (target: OrderAdditionTarget | undefined | null) => {
      armed.current = target ? { target, onScreen: onScreen.current } : null;
      told.current?.(target ?? null);
    },
    clear: () => {
      armed.current = null;
      told.current?.(null);
    },
    current: () => armed.current?.target ?? null,
  }), []);
}
