import { useEffect, useRef } from 'react';
import type { TabScan } from './scanChannel';

export type BandDestination = '/order-station' | '/merch-station' | '/history';
export type BandRead = Extract<TabScan, { ok: true }>;

interface Handoff {
  target: BandDestination;
  stationId: string;
  branchId: string;
  scan: BandRead;
}

// Only this navigation consumes the scan. Keep the signed band out of URLs and browser storage.
let pending: Handoff | null = null;
export function handoffBand(handoff: Handoff) {
  pending = handoff;
}

export function useBandHandoff(target: BandDestination, stationId: string | undefined, branchId: string,
  locked: boolean, take: (scan: BandRead) => void) {
  const receiver = useRef(take);
  receiver.current = take;
  useEffect(() => {
    const next = pending;
    pending = null;
    if (next?.target === target && next.stationId === stationId && next.branchId === branchId && !locked) {
      receiver.current(next.scan);
    }
  }, [target, stationId, branchId, locked]);
}
