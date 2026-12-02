import { useEffect, useMemo, useState } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { TILL_BILLING_LIVE_MS, depositRequestKey, tillBillingQueryOptions } from "../beo-till-billing";
import type { TillBillingReading } from "@shared/tillBilling";
import type { PartyDepositReading } from "@shared/partyDeposit";
import type { ActivityRead, BeoRead, RecordReads } from "./recordModel";
import { beoActivitiesKey, beoRecordReadKey, eventStatusesKey } from "./RecordContext";

/**
 * SCRUM-1094 (B1, B7): what the record reads, in one place, so the record over the Events
 * calendar and the same parts on the read-only Party Details page read a party one way: the BEO
 * as `GET /api/events/:eventId/beo` answers it (story A's shape), the POS's money and the deposit
 * request live (afresh on opening, when the window comes back, once a minute: beo-till-billing.tsx),
 * the activities, the park's event statuses, and the clock (so "Saved 15:42" turns into
 * "Saved 22 Nov, 15:42" past midnight). The money, the request and the activities are read only
 * for a party this person may open.
 */

/** Why the BEO could not be read: 404 for a party that is not this person's (403 reads the same). */
export class BeoReadError extends Error {
  constructor(readonly status: number) {
    super(status === 404 ? "This party is not available to you" : "The BEO could not be read");
  }
}

export interface RecordReadsState {
  beoRead: UseQueryResult<BeoRead & Record<string, unknown>, BeoReadError>;
  /** Everything `recordModel` takes, once the BEO is read; null before. */
  reads: RecordReads | null;
  /** The activities were read, or could not be (so a Programme mark is counted before the record picks its first part). */
  activitiesSettled: boolean;
}

export interface RecordReadsOptions {
  /**
   * The BEO is read afresh when the window comes back (true, the default). False while today's
   * side-sheet editor is open over the record: that editor reads the BEO under the same key and
   * fills its whole form again from every new read (beo-event-editor.tsx), so a read taken under it
   * when the window comes back wiped what was typed and not saved once the party had changed
   * elsewhere. The editor's own Save still reads the BEO again (an invalidation reads it whatever
   * its staleness), and the record reads it afresh when the sheet closes.
   */
  live?: boolean;
}

export function useRecordReads(eventId: string, { live = true }: RecordReadsOptions = {}): RecordReadsState {
  const beoRead = useQuery<BeoRead & Record<string, unknown>, BeoReadError>({
    queryKey: beoRecordReadKey(eventId),
    queryFn: async () => {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/beo`, { credentials: "include" });
      if (!res.ok) throw new BeoReadError(res.status === 403 ? 404 : res.status);
      return res.json();
    },
    staleTime: live ? 0 : Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: live,
    retry: false,
  });
  const readable = beoRead.isSuccess;
  const till = useQuery<TillBillingReading>({ ...tillBillingQueryOptions(eventId), enabled: readable });
  const deposit = useQuery<PartyDepositReading>({
    queryKey: depositRequestKey(eventId),
    enabled: readable,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: TILL_BILLING_LIVE_MS,
  });
  const activities = useQuery<ActivityRead[]>({ queryKey: beoActivitiesKey(eventId), enabled: readable, staleTime: 0, refetchOnMount: "always", retry: false });
  const statuses = useQuery<{ value: string; name: string }[]>({ queryKey: eventStatusesKey, enabled: readable, retry: false });

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const beo = beoRead.data ?? null;
  const reads: RecordReads | null = useMemo(
    () =>
      beo
        ? {
            beo,
            till: till.data ?? null,
            deposit: deposit.data ?? null,
            statuses: statuses.data ?? null,
            activities: Array.isArray(activities.data) ? activities.data : null,
            now,
          }
        : null,
    [beo, till.data, deposit.data, statuses.data, activities.data, now],
  );
  return { beoRead, reads, activitiesSettled: activities.isFetched || activities.isError };
}
