import type { HeldSaleKind } from '@oto/shared';

/**
 * SCRUM-1225 — THE PLATFORM'S "THIS SALE IS IN HELD SALES" (`SALE_HELD`).
 *
 * The finalise route refuses money on a sale parked in Held sales (its held
 * gate, `assertSaleNotHeld` in apps/api/src/services/sale.ts): a held sale is
 * taken back to a till first. The refusal names the hold (`details.holdId`,
 * `details.kind`) and, in its sentence, what the sale is held under.
 *
 * Shown as that sentence alone it left reception with nothing to press and no
 * idea where Held sales was. So every money press that can meet it — the cash
 * or other tender, the close after a card or QR, the credit spend — reports it
 * here with the sale it was pressed on (`salesApi.finalise` and
 * `salesApi.spendWallet` in api/sales.ts), and the till's Held sales desk
 * (`useHeldSaleDesk`) answers with a window: resume the sale here and take the
 * payment, or open Held sales.
 */
export const SALE_HELD = 'SALE_HELD';

export interface SaleHeldRefusal {
  /** The sale the money press was refused on. */
  saleId: string;
  holdId: string | null;
  kind: HeldSaleKind | null;
  /** The name or band the sale is held under, read from the platform's sentence. */
  label: string | null;
  /** The platform's sentence, as it came. */
  message: string;
}

const HELD_UNDER = /in Held sales under (.+?) — resume it/;

/**
 * The refusal, when `err` is the platform's `SALE_HELD` for this sale; null for
 * anything else. Read off the error's code (an `ApiError`'s) rather than its
 * class, so a screen whose client is replaced in a test reads it the same.
 */
export function saleHeldRefusalOf(saleId: string, err: unknown): SaleHeldRefusal | null {
  if (typeof err !== 'object' || err === null) return null;
  const { code, message, details } = err as { code?: unknown; message?: unknown; details?: unknown };
  if (code !== SALE_HELD) return null;
  const words = typeof message === 'string' ? message : '';
  const named = (details ?? {}) as { holdId?: unknown; kind?: unknown };
  return {
    saleId,
    holdId: typeof named.holdId === 'string' ? named.holdId : null,
    kind: named.kind === 'held' || named.kind === 'part_paid' ? named.kind : null,
    label: HELD_UNDER.exec(words)?.[1]?.trim() || null,
    message: words,
  };
}

type Listener = (refusal: SaleHeldRefusal) => void;
const listeners = new Set<Listener>();

/** Told by a money press that was refused; a press refused for anything else tells nobody. */
export function reportSaleHeld(saleId: string, err: unknown): void {
  const refusal = saleHeldRefusalOf(saleId, err);
  if (!refusal) return;
  for (const listener of [...listeners]) listener(refusal);
}

/** Listen for a money press refused on a held sale; the answer stops listening. */
export function onSaleHeld(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
