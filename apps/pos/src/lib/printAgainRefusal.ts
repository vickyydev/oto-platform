import { ApiError, NetworkError } from '@/api/client';

/**
 * "PRINT AGAIN" REFUSED, IN PLAIN WORDS. A reprint at a station whose box
 * never registered, a station with no box, or a printout that had no printer
 * to go to is refused by the platform in its own technical words ("This box
 * has never registered — issue a claim code…"). Staff at the counter need to
 * know that nothing was printed and why, so every "Print again" says it this
 * way. Any other refusal keeps the platform's words.
 */
export const NOTHING_PRINTED_BOX_NOT_SET_UP =
  'Nothing was printed: the printer box for this till has not been set up yet, so there is no printer to print on. A manager can set it up in the console.';
export const NOTHING_PRINTED_NO_BOX =
  'Nothing was printed: this till is not connected to a printer box, so there is no printer to print on.';
export const NOTHING_PRINTED_NO_PRINTER =
  'Nothing was printed: there is no printer for this at this till.';
export const NOTHING_PRINTED_OFFLINE =
  'Nothing was printed: no connection to the platform. Press again to try.';

export function printAgainRefusal(err: unknown, fallback = 'Nothing was printed.'): string {
  if (err instanceof NetworkError) return NOTHING_PRINTED_OFFLINE;
  if (err instanceof ApiError) {
    if (err.code === 'BOX_UNCLAIMED') return NOTHING_PRINTED_BOX_NOT_SET_UP;
    if (err.code === 'STATION_HAS_NO_BOX' || err.code === 'BOX_NOT_FOUND') return NOTHING_PRINTED_NO_BOX;
    // A copy of a printout that had no printer to go to names no device.
    if (err.code === 'COMMAND_PAYLOAD_INVALID') return NOTHING_PRINTED_NO_PRINTER;
    return err.message || fallback;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}
