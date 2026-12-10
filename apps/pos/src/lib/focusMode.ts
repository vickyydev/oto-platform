import { useCallback, useSyncExternalStore } from 'react';

/**
 * SCRUM-1213 — FOCUS MODE.
 *
 * The Focus button hides the till's top row and leaves a slim strip: Exit
 * focus, a Tickets | F&B | Shop switch, the attention count, the Customer
 * screen button and Lock. Nothing about selling changes in it.
 *
 * An in-app state, not the browser's full-screen call (that breaks typing on
 * iPad Safari). It lives in module memory, like the customer display switch
 * (`customerDisplayPref.ts`): it is kept across Tickets, F&B and Shop for the
 * session and cleared on lock and sign-out (`auth/OperatorContext.tsx` calls
 * `clearFocusMode`). A page load starts without it.
 */
let on = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The surfaces Focus mode applies to: the three selling screens. */
export const FOCUS_SURFACES = ['tickets', 'fnb', 'merch'] as const;

export function focusModeOn(): boolean {
  return on;
}

export function setFocusMode(next: boolean): void {
  if (on === next) return;
  on = next;
  listeners.forEach((l) => l());
}

/** Lock and sign-out end Focus mode: the next person starts on the full top row. */
export function clearFocusMode(): void {
  setFocusMode(false);
}

/** Whether the strip replaces the top row on this surface. */
export function focusApplies(focus: boolean, surface: string): boolean {
  return focus && (FOCUS_SURFACES as readonly string[]).includes(surface);
}

export function useFocusMode(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(subscribe, focusModeOn);
  const set = useCallback((next: boolean) => setFocusMode(next), []);
  return [value, set];
}
