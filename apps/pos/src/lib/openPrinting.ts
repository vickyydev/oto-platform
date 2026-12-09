/**
 * SCRUM-1208 — open the till's Printing panel from anywhere on the screen: the
 * printer banner, the header's printer button. The panel itself is mounted
 * once, in the station header, and listens for this.
 */
export const OPEN_PRINTING_EVENT = 'oto:open-printing';

export function openPrinting(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(OPEN_PRINTING_EVENT));
}
