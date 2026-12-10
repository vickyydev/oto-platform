import { useEffect, useState } from 'react';
import type { PartyBookingProgramme } from '@oto/shared';
import { customPartyApi } from './customPartyApi';

export interface CustomPartyProgrammesRead {
  /** Null until read. */
  programmes: PartyBookingProgramme[] | null;
  error: string | null;
}

/**
 * SCRUM-1200 — the OTO App's programmes for a Custom Party, read once. SCRUM-1218
 * — read by the booking itself, so its order review keeps each programme's
 * extra children in step with the kids it changes there; the builder reads
 * them on its own where nothing hands them down (the party page's Change lines).
 */
export function useCustomPartyProgrammes(branchId: string | null, enabled = true): CustomPartyProgrammesRead {
  const [programmes, setProgrammes] = useState<PartyBookingProgramme[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !branchId || programmes) return;
    let live = true;
    customPartyApi
      .programmes(branchId)
      .then((a) => live && setProgrammes(a.programmes))
      .catch((err: unknown) => live && setError(err instanceof Error ? err.message : 'The programmes could not be read.'));
    return () => {
      live = false;
    };
  }, [branchId, programmes, enabled]);
  return { programmes, error };
}
