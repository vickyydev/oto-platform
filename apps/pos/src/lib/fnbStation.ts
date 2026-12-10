import type { StationProfile } from '@/types';

/**
 * SCRUM-1239 — AN F&B STATION (owner, 11 Dec): a till set up in the Console
 * (Devices → the station → "What it sells") to sell F&B and not Tickets. It
 * opens on F&B and has no Tickets tab; Shop, Events, History, Today and Inbox
 * stay. A till with nothing ticked does everything, as it always has, and so
 * does any till that sells Tickets: the counter tills are unchanged.
 *
 * No new field: the station's own sell list, which already refuses a ticket
 * sale at a till not set up for tickets.
 */
export function isFnbStation(station: Pick<StationProfile, 'capabilities'> | null | undefined): boolean {
  const sells = station?.capabilities ?? [];
  return sells.length > 0 && sells.includes('fnb') && !sells.includes('tickets');
}

/** What a press that needs the Tickets screen says on an F&B station, in place of opening it. */
export const FNB_STATION_NO_TICKETS = 'This is an F&B station, so it has no Tickets screen. Do this at a ticket till.';
