import { useSyncExternalStore } from 'react';

/**
 * SCRUM-1213 — THE ORDER PANEL'S FOLD, REMEMBERED ON THIS DEVICE.
 *
 * On an iPad mini the Current Order column takes a third of the screen. Staff
 * may fold it to a 96 px rail (the number of items, the total and Pay) and
 * open it again. The choice belongs to the device, so it is kept in
 * `localStorage`, and one choice serves the Tickets, F&B and Shop columns.
 * A storage that cannot be read (a private window, a test) leaves the panel
 * open; a write that fails keeps the choice for this page until a reload.
 *
 * Folding hides nothing staff must act on: the rail carries Pay with the
 * panel's own handler, disabled state and reason, says when Pay is held, and
 * marks a refusal waiting in the panel (`components/shared/OrderRail.tsx`).
 */

export const ORDER_PANEL_FOLD_KEY = 'oto.pos.orderPanelFolded';

/** What the fold reads and writes: `localStorage`, or a stand-in in a test. */
export interface FoldStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function deviceStorage(): FoldStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export interface OrderPanelFoldStore {
  folded(): boolean;
  setFolded(next: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createOrderPanelFold(storage: () => FoldStorage | null = deviceStorage): OrderPanelFoldStore {
  let current: boolean | null = null;
  const listeners = new Set<() => void>();
  const read = (): boolean => {
    if (current === null) {
      try {
        current = storage()?.getItem(ORDER_PANEL_FOLD_KEY) === 'folded';
      } catch {
        current = false;
      }
    }
    return current;
  };
  return {
    folded: read,
    setFolded(next) {
      if (read() === next) return;
      current = next;
      try {
        storage()?.setItem(ORDER_PANEL_FOLD_KEY, next ? 'folded' : 'open');
      } catch {
        /* Kept for this page until a reload. */
      }
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The device's one fold, shared by the three selling pages. */
export const orderPanelFold = createOrderPanelFold();

/** The column's fold as the order panels take it (their `column` prop). */
export interface OrderColumn {
  folded: boolean;
  onFold: (folded: boolean) => void;
}

export function useOrderPanelFold(store: OrderPanelFoldStore = orderPanelFold): OrderColumn {
  const folded = useSyncExternalStore(store.subscribe, store.folded, () => false);
  return { folded, onFold: store.setFolded };
}

/** The folded column's frame in the three selling pages: the 96 px rail. */
export const ORDER_RAIL_FRAME = 'w-24 min-w-0 shrink-0 bg-sidebar flex flex-col px-2.5 py-3 overflow-hidden';
