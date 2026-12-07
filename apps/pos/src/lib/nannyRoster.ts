import { useEffect, useRef, useState } from 'react';
import { checkinApi, type ApiNanny } from '@/api/checkin';
import { ApiError } from '@/api/client';
import { apiBranchIdForSlug } from '@/api/catalogBridge';

const NONE: readonly ApiNanny[] = [];

export function isNannyOnShift(roster: readonly ApiNanny[], nannyId?: string | null): boolean {
  return roster.some(nanny => nanny.id === nannyId && nanny.onShift);
}

/**
 * THE NANNY ROSTER A DROP-OFF LINE PICKS FROM (S2-13, round-1 fix, finding 3).
 *
 * The prototype's `DropOffLineConfig` read `getNannyRoster` itself. The port
 * takes the roster as a prop, so the till can re-read who is on shift when
 * the gate opens — and a screen that passed none (the mobile till) got an
 * empty list and could never pick a nanny, which blocked every nanny sale
 * there.
 *
 * So: a roster passed in is used exactly as given and nothing is asked;
 * without one, the hook reads the platform's (`GET /checkin/config`) for the
 * park on screen, by the PLATFORM's branch id (finding R1), and a till with no
 * platform branch gets an empty roster rather than a request the platform
 * would refuse. An answer that arrives after the screen went away, or after
 * the park changed, is dropped.
 */
export function useNannyRoster(branchSlug: string, provided?: readonly ApiNanny[]): readonly ApiNanny[] {
  const { roster } = useLiveNannyRoster(branchSlug, provided === undefined);
  return provided ?? roster;
}

/** Shared by the counter and handheld, including a form that stays open through a shift edit. */
export function useLiveNannyRoster(branchSlug: string, enabled: boolean) {
  const branchId = enabled ? apiBranchIdForSlug(branchSlug) : null;
  const [answer, setAnswer] = useState<{ branchId: string; rows: ApiNanny[] } | null>(null);
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!branchId) return;
    let live = true;
    let reading = false;
    let pending = false;
    const read = async () => {
      pending = true;
      if (reading) return;
      reading = true;
      try {
        while (live && pending) {
          pending = false;
          const result = await checkinApi.config(branchId);
          if (live) setAnswer({ branchId, rows: result.nannies });
        }
      } catch (error) {
        if (live && error instanceof ApiError && (error.status === 401 || error.status === 403)) setAnswer(null);
      } finally { reading = false; }
    };
    refresh.current = read;
    void read();
    const events = typeof EventSource === 'undefined' ? undefined
      : new EventSource('/api/checkin/nannies/events?branchId=' + encodeURIComponent(branchId));
    if (events) events.onmessage = () => { void read(); };
    if (typeof window !== 'undefined') window.addEventListener('online', read);
    return () => {
      live = false;
      events?.close();
      if (typeof window !== 'undefined') window.removeEventListener('online', read);
      refresh.current = () => {};
    };
  }, [branchId]);
  return { roster: answer && answer.branchId === branchId ? answer.rows : NONE, refreshNannyRoster: () => refresh.current() };
}
