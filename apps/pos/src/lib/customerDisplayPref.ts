import { useCallback, useSyncExternalStore } from 'react';

// Whether the staff wants the side-by-side customer display shown. This is a
// test-harness/operator preference, NOT sale data — so it lives in module memory
// (no browser storage, per the app's hard rules) and survives navigating between
// staff screens or remounting a screen. It only resets on a full page reload.
// SCRUM-1203 — it starts HIDDEN on every load: the customer's half is drawn on
// the staff screen only after a staff member presses "Show customer display".
// Nothing opens it by itself (a band scan, F&B or Shop, a separate display that
// cannot take the flow or has an error, a payment step).
let showCustomerDisplay = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

type Updater = boolean | ((prev: boolean) => boolean);

// Shared toggle for the customer display across every staff surface. All mounted
// instances stay in sync and the choice persists until toggled again.
export function useCustomerDisplayPref(): [boolean, (value: Updater) => void] {
  const value = useSyncExternalStore(subscribe, () => showCustomerDisplay);
  const set = useCallback((next: Updater) => {
    showCustomerDisplay = typeof next === 'function' ? next(showCustomerDisplay) : next;
    listeners.forEach((l) => l());
  }, []);
  return [value, set];
}

/**
 * SCRUM-1213 — the paired displays that carry the customer screen right now:
 * connected, able to take the flow and with no fault. While there are any, the
 * selling pages draw no customer half (their `inlineDisplay` rule), so the
 * top row's Customer screen button says where the screen is instead of
 * toggling a half that would never appear. Empty when the button toggles.
 */
export function customerScreenOnDisplay(linked: {
  connected: readonly { name: string }[];
  supported: boolean;
  error: string | null;
}): string[] {
  if (!linked.connected.length || !linked.supported || !!linked.error) return [];
  return linked.connected.map((display) => display.name);
}

/** What the Customer screen button says while a paired display carries the screen. */
export function pairedDisplayNotice(names: readonly string[]): string {
  return `The customer screen is on the paired display: ${names.join(', ')}. Nothing is shown here while it is connected. Paired displays are in Settings → Display.`;
}
