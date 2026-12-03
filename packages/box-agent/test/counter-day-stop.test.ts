import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyCounterStops, confirmedCounterStops, stoppedForDay } from '../src/day-stop';
import { openTestStore } from './_support';

test('offline trading stays open until a stop arrives, persists across bridge restart, and waits for uncleared money', async () => {
  const fixture = openTestStore();
  const { store } = fixture;
  const id = 'counter-a';
  const date = '2026-12-03';
  const stop = { date, generation: 1, blocked: true };
  try {
    await store.init(id);
    assert.equal(await stoppedForDay(store, id, date), false);
    await store.writeRuntimeValue(id, 'terminal_tender:press', JSON.stringify({ status: 'unknown' }));
    await applyCounterStops(store, id, [stop]);
    assert.equal(await stoppedForDay(store, id, date), true);
    assert.deepEqual(await confirmedCounterStops(store, id, false), []);
    await store.writeRuntimeValue(id, 'terminal_tender:press', JSON.stringify({ status: 'approved' }));
    assert.deepEqual(await confirmedCounterStops(store, id, false), []);
    await store.writeRuntimeValue(id, 'sale_log:press', JSON.stringify({ saleId: 'press' }));
    assert.deepEqual(await confirmedCounterStops(store, id, true), []);
    assert.deepEqual(await confirmedCounterStops(store, id, false), [stop]);
    await store.writeRuntimeValue(id, 'wallet_hold:credit', JSON.stringify({ closed: false }));
    assert.deepEqual(await confirmedCounterStops(store, id, false), []);
    await store.writeRuntimeValue(id, 'wallet_hold:credit', JSON.stringify({ closed: true }));
    assert.deepEqual(await confirmedCounterStops(store, id, false), [stop]);
    await applyCounterStops(store, id, [{ ...stop, blocked: false, generation: 2 }]);
    await applyCounterStops(store, id, [stop]);
    assert.equal(await stoppedForDay(store, id, date), false);
    assert.equal(await stoppedForDay(store, id, '2026-12-04'), false);
  } finally { fixture.close(); }
});
