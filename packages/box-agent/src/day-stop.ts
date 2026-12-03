import type { BoxStore } from './store';
import type { CounterDayStop } from './protocol';

const KEY = 'counter_day_stops';
const tail = new Map<string, Promise<unknown>>();

async function stored(store: BoxStore, boxId: string): Promise<CounterDayStop[]> {
  const raw = await store.readRuntimeValue(boxId, KEY);
  return raw ? JSON.parse(raw) as CounterDayStop[] : [];
}

/** A delayed heartbeat cannot undo a newer stop or the manager's later release. */
export async function applyCounterStops(store: BoxStore, boxId: string, incoming: CounterDayStop[]) {
  if (!store.features().boothRuntime) return;
  const prior = tail.get(boxId) ?? Promise.resolve();
  const work = prior.catch(() => undefined).then(async () => {
    const previous = await stored(store, boxId);
    const current = new Map(previous.map(s => [s.date, s]));
    for (const stop of incoming) {
      if (stop.generation > (current.get(stop.date)?.generation ?? 0)) current.set(stop.date, stop);
    }
    const next = [...current.values()].sort((a,b) => b.date.localeCompare(a.date));
    if (JSON.stringify(next) !== JSON.stringify(previous)) await store.writeRuntimeValue(boxId, KEY, JSON.stringify(next));
  });
  tail.set(boxId, work);
  try { await work; } finally { if (tail.get(boxId) === work) tail.delete(boxId); }
}

export async function stoppedForDay(store: BoxStore, boxId: string, date: string) {
  if (!store.features().boothRuntime) return false;
  return (await stored(store, boxId)).some(s => s.date === date && s.blocked);
}

export async function confirmedCounterStops(store: BoxStore, boxId: string, inFlight: boolean) {
  if (!store.features().boothRuntime || inFlight) return [];
  const stops = (await stored(store, boxId)).filter(s => s.blocked).slice(0, 40);
  if (!stops.length || (await store.depth(boxId)).queued) return [];
  const holds = await store.unfiledPaymentHolds(boxId);
  if (holds.some(h => h.reversalPending || (h.closed !== true && !['declined','cancelled','not_found'].includes(h.status ?? '')))) return [];
  return stops;
}
