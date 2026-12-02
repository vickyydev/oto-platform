import { useQuery } from "@tanstack/react-query";
import { recordViewOn, type BeoRecordViewAnswer } from "@shared/beoRecordView";

/**
 * SCRUM-1094 (B7): whether a park's parties open as the BEO record
 * (shared/beoRecordView.ts). Read once a minute at most; a read that fails
 * (an older server without the route, a network fault) is "off everywhere",
 * so the side sheet keeps opening exactly as today.
 */
export const beoRecordViewKey = ["/api/beo/record-view"] as const;

export interface BeoRecordViewReading {
  /** The read has answered (or failed): a caller waiting on it may decide now. Never before a person is signed in. */
  ready: boolean;
  /** The parks whose parties open as the record. */
  parks: readonly string[];
  /** Whether a party of this park opens as the record. */
  on: (branchId: string | null | undefined) => boolean;
  /** Whether any park of the reader's park group opens as the record. */
  anyOn: boolean;
}

export function useBeoRecordView(enabled = true): BeoRecordViewReading {
  const read = useQuery<BeoRecordViewAnswer>({
    queryKey: beoRecordViewKey,
    enabled,
    staleTime: 60_000,
    retry: false,
  });
  const parks = read.data?.parks ?? [];
  return {
    ready: enabled && (read.isSuccess || read.isError),
    parks,
    on: (branchId) => recordViewOn(parks, branchId),
    anyOn: parks.length > 0,
  };
}
