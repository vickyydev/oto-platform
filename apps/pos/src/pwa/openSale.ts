import { useSyncExternalStore } from 'react';

/**
 * Whether this till is holding a sale somebody is in the middle of.
 *
 * ONE READER, TODAY. The service-worker update gate
 * (`src/pwa/ServiceWorkerUpdater.tsx`), which must not swap the code under a
 * cart. It is a registry rather than a boolean because more than one surface
 * sells — the till, the order station, the merch station — and each has to be
 * able to say so without knowing about the others.
 *
 * WHAT IT IS NOT. Not persistence: nothing here survives a reload, and nothing
 * here is written to disk. A cart lives in the component that owns it, and the
 * ticket till retains that component during a same-session lock. This flag
 * only prevents a shell update from discarding it; it cannot restore a cart.
 */

const openSurfaces = new Set<string>();
const listeners = new Set<() => void>();
let snapshot = false;
/**
 * SCRUM-878 — WHAT A STAFF SESSION'S END WOULD LOSE, AND SINCE WHEN.
 *
 * Narrower than "open" above. A shell update must not swap away a finished
 * sale's result still on screen or a phone number only typed, so those count
 * as open; but neither is a sale in progress. A session that ends keeps the
 * screen for the next sign-in on this till, and offers it to a different
 * person, only when there is something to lose: a cart line, a member or a
 * tier chosen, a sale rung up and not yet paid. Each selling surface says so
 * beside its "open" (`setSaleAtStake`); a customer display never does.
 *
 * The moment is when the surface first had something at stake: the next
 * person to sign in at that till is told who started the sale and when.
 * Memory only, like the rest of this file.
 */
const atStakeSince = new Map<string, number>();

function publish(): void {
  const next = openSurfaces.size > 0;
  if (next === snapshot) return;
  snapshot = next;
  for (const listener of listeners) listener();
}

/**
 * Say whether `surface` is holding an unfinished sale. Idempotent, so it can be
 * driven straight from a render effect.
 */
export function setSaleOpen(surface: string, isOpen: boolean): void {
  const had = openSurfaces.has(surface);
  if (isOpen) openSurfaces.add(surface);
  else openSurfaces.delete(surface);
  publish();
  if (had !== isOpen) tellWork();
}

export function getSaleOpen(): boolean {
  return snapshot;
}

/**
 * WHAT A RELOAD WOULD REALLY LOSE, apart from `surface` (a screen that failed
 * to load asks this before it offers Reload). Narrower than "open": a selling
 * surface's sale with something at stake (`setSaleAtStake`: a cart line, a
 * member or tier chosen, a sale rung up and unpaid), or a booking being built.
 * A connected customer display, a finished sale still on screen or a number
 * only typed never holds a reload back here.
 */
const BOOKING_SURFACES: ReadonlySet<string> = new Set(['birthday-booking']);

export function workAtStakeOtherThan(surface: string): boolean {
  for (const at of atStakeSince.keys()) if (at !== surface) return true;
  for (const open of openSurfaces) if (open !== surface && BOOKING_SURFACES.has(open)) return true;
  return false;
}

const workListeners = new Set<() => void>();

function tellWork(): void {
  for (const listener of workListeners) listener();
}

/** Told whenever a surface's open or at-stake mark changes, so a held Reload enables itself. */
export function subscribeSaleWork(listener: () => void): () => void {
  workListeners.add(listener);
  return () => {
    workListeners.delete(listener);
  };
}

export function useWorkAtStakeOtherThan(surface: string): boolean {
  const read = () => workAtStakeOtherThan(surface);
  return useSyncExternalStore(subscribeSaleWork, read, read);
}

/**
 * SCRUM-878 — say whether `surface` holds a sale with something to lose (see
 * `atStakeSince`). Idempotent, so it can be driven straight from an effect.
 */
export function setSaleAtStake(surface: string, atStake: boolean): void {
  const had = atStakeSince.has(surface);
  if (!atStake) atStakeSince.delete(surface);
  else if (!had) atStakeSince.set(surface, Date.now());
  if (had !== atStake) tellWork();
}

/**
 * SCRUM-878 — when the oldest sale a selling surface has at stake was
 * started, or null when none has one.
 */
export function saleOpenSince(): number | null {
  let since: number | null = null;
  for (const at of atStakeSince.values()) {
    if (since === null || at < since) since = at;
  }
  return since;
}

/**
 * SCRUM-964 — WHICH SALE A SELLING SURFACE HAS RUNG UP AND NOT YET CLOSED, by
 * surface: what makes a kept sale "rung up" (a QR or card payment may be
 * waiting on the customer display, so another person is offered Continue
 * only). Every selling surface says it from its own sale writer — the counter
 * till, the F&B and shop counters, the phone's till and F&B — so the mark is
 * the sale on screen now: gone when that sale is finished, voided, thrown away
 * or replaced, and never carried through a reload, because nothing here is.
 */
const rungUp = new Map<string, string>();

/** SCRUM-964 — say which sale `surface` has rung up and not closed, or null. Idempotent. */
export function setSaleRungUp(surface: string, saleId: string | null): void {
  if (saleId) rungUp.set(surface, saleId);
  else rungUp.delete(surface);
}

/** SCRUM-964 — the sale a surface with a sale at stake has rung up, and which surface, or null when none has. */
export function saleRungUp(): { surface: string; saleId: string } | null {
  for (const [surface, saleId] of rungUp) {
    if (atStakeSince.has(surface)) return { surface, saleId };
  }
  return null;
}

/**
 * SCRUM-964 — the sale a writer state names while it is rung up and not
 * closed: being written, committed (Pay pressed, money may be waiting), being
 * finalised, or failed at the money press with the sale still open. The
 * counter till's own rule for "rung up" (`rungUpUnpaid`, `pages/Till.tsx`).
 */
export function rungUpSaleOf(state: { kind: string; saleId?: string; stage?: string }): string | null {
  const open = state.kind === 'writing' || state.kind === 'committed' || state.kind === 'finalising'
    || (state.kind === 'failed' && state.stage === 'finalise');
  return open && state.saleId ? state.saleId : null;
}

export function subscribeSaleOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSaleOpen(): boolean {
  return useSyncExternalStore(subscribeSaleOpen, getSaleOpen, getSaleOpen);
}

/** Keep shared mobile navigation on the payment's park, station and staff. */
const paymentSurfaces = new Set<string>();
const paymentListeners = new Set<() => void>();

export function setPaymentContextLocked(surface: string, locked: boolean): void {
  const before = paymentSurfaces.size > 0;
  if (locked) paymentSurfaces.add(surface);
  else paymentSurfaces.delete(surface);
  if (before !== (paymentSurfaces.size > 0)) {
    for (const listener of paymentListeners) listener();
  }
}

export function getPaymentContextLocked(): boolean {
  return paymentSurfaces.size > 0;
}

export function subscribePaymentContextLocked(listener: () => void): () => void {
  paymentListeners.add(listener);
  return () => { paymentListeners.delete(listener); };
}

export function usePaymentContextLocked(): boolean {
  return useSyncExternalStore(subscribePaymentContextLocked, getPaymentContextLocked, getPaymentContextLocked);
}
