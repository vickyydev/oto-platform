/**
 * SCRUM-1088 — WHAT MUST LEAVE THE CUSTOMER DISPLAY BEFORE THE TILL LOCKS.
 *
 * A lock pauses every display publisher, and the platform refuses a locked
 * session anything, so a request a page handed the display that must not
 * outlive the lock (`StationDisplayState.endsOnLock`: the photo request, which
 * would open the display's camera with nobody at the till) is taken off it
 * before the platform hears of the lock (`lockNow`, `auth/OperatorContext.tsx`).
 * Each publisher with such a request on its display registers what to do
 * (`useStationDisplay`, `lib/displaySession.ts`): the page's own screen goes
 * to the display once more, or a page that only watches its displays gives
 * the station back. Nothing else changes at a lock: with no such request on
 * any display this answers null and the lock goes on at once, as before.
 */

/** A publisher's farewell: null when it has nothing on the display to take off. */
export type DisplayLockFarewell = () => Promise<void> | null;

const farewells = new Set<DisplayLockFarewell>();

/** The lock waits at most this long for the displays before the platform hears of it. */
export const DISPLAY_LOCK_FAREWELL_MS = 2_000;

/** Register a publisher's farewell; the returned function takes it away again. */
export function registerDisplayLockFarewell(farewell: DisplayLockFarewell): () => void {
  farewells.add(farewell);
  return () => { farewells.delete(farewell); };
}

/** Null when no display holds such a request; else settled once each is done, or after the limit. */
export function displayFarewellsBeforeLock(): Promise<void> | null {
  const running = [...farewells].map((farewell) => farewell()).filter((done): done is Promise<void> => done !== null);
  if (running.length === 0) return null;
  return Promise.race([
    Promise.allSettled(running).then(() => undefined),
    new Promise<void>((resolve) => { setTimeout(resolve, DISPLAY_LOCK_FAREWELL_MS); }),
  ]);
}
