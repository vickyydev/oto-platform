import { bandDiscardLine, type BandDiscardView } from '@oto/shared';

/**
 * SCRUM-1200 — what a band's row says beside its code once it is no longer
 * live: discarded (who, when, why), stopped by a refund, or replaced. Null for
 * a live band. `fmt` formats the discard's time as the screen shows times.
 */
export function bandStateLine(
  band: { status: string; discarded?: BandDiscardView | null },
  fmt: (iso: string) => string,
): string | null {
  if (band.discarded) return bandDiscardLine(band.discarded, fmt(band.discarded.at));
  if (band.status === 'revoked') return 'No longer valid: stopped by a refund';
  if (band.status === 'replaced') return 'No longer valid: replaced by a new band';
  return null;
}

/** A time of day as the till shows it: "14:05". */
export const bandTimeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
