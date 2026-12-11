import { heldSalesApi } from '@/api/heldSales';
import { idemKey } from '@/api/client';

export interface StationDisplacement {
  stationId: string;
  name: string;
  since: string;
}

const listeners = new Set<(notice: StationDisplacement) => void>();
export function onDisplacement(listener: (notice: StationDisplacement) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function reportDisplacement(notice: StationDisplacement | undefined) {
  if (notice) for (const receive of listeners) receive(notice);
}

export function displacementMessage(notice: StationDisplacement) {
  const time = new Date(notice.since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `This till was taken over by ${notice.name} at ${time}. Pick another station or ask them.`;
}

let seatGeneration = 0;
export function stationGeneration() { return seatGeneration; }
export function advanceStationGeneration() { seatGeneration++; }

let pendingTakeover: string | null = null;
export function setPendingLeaseTakeover(stationId: string | null) {
  pendingTakeover = stationId;
}
export function needsLeaseTakeover(stationId: string) { return pendingTakeover === stationId; }

type PreserveSale = () => Promise<string>;
let preserve: PreserveSale | null = null;
export function registerSaleAtDisplacement(save: PreserveSale) {
  preserve = save;
  return () => { if (preserve === save) preserve = null; };
}
export function preserveDisplacedSale() { return preserve?.() ?? Promise.resolve(''); }

export async function holdDisplacedTicket(saleId: string, partPaid: boolean): Promise<string> {
  try {
    await heldSalesApi.hold(saleId, { kind: partPaid ? 'part_paid' : 'held', actionId: idemKey(),
      label: 'Till taken over', note: null });
    return 'The sale is in Held sales under Till taken over.';
  } catch {
    return 'Check Held sales and History before taking payment. The hold could not be confirmed.';
  }
}

export function displacedOrder(items: string[], saved: boolean, uncertain: boolean): string {
  if (saved) return 'The order was rung up. Check its current payment in History before continuing.';
  if (uncertain) return 'The order may have reached the platform. Check History before ringing it again.';
  return items.length ? `The order was not rung up. Items to re-enter: ${items.join(', ')}.` : '';
}
