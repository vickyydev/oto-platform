import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mintBandCode, ulidFromUuid } from '@oto/shared';

import { createGateHost } from '../src/gate/host';
import { READER_CHECK_CARD_PATH } from '../src/gate/reader-host';
import type { BoxConfigStation } from '../src/protocol';
import { uuidv7 } from '../src/signing';
import type { QueuedFact } from '../src/store';

/**
 * SCRUM-1206 — a child who scanned in on their own band and went out with
 * their adults can come back in on that band the same day. The kids band
 * still never opens the exit, and while an adult of its group is inside it
 * is still "Already entered".
 */

const KEY = 'gate-child-out-band-key-0123456789abcd';
const SERIAL = 'GATE-CHILD-1';

function station(): BoxConfigStation {
  return {
    id: uuidv7(),
    name: 'Entrance',
    kind: 'gate',
    codePrefix: 'G1',
    capabilities: [],
    configVersion: 1,
    paymentRouting: null,
    offlineWalletCapSatang: null,
    accessScope: 'branch',
    devices: [{
      id: uuidv7(), role: 'gate', kind: 'gate_reader', label: 'Entrance reader', transport: 'network', address: null,
      model: null, protocol: null, serialNumber: SERIAL, terminalId: null, merchantId: null,
    }],
  };
}

type Row = { id: string; kind: string; status: string; saleId?: string; eventCheckinId?: string; childEntryAllowed?: boolean; gateAccess?: boolean };

async function rig() {
  const journal: QueuedFact[] = [];
  const bands: Row[] = [];
  const kv = new Map<string, string>();
  const clock = { v: Date.now() };
  const host = createGateHost({
    allowChildEntry: true,
    boxId: uuidv7(),
    stations: [station()],
    now: () => clock.v,
    realNow: () => clock.v,
    bandKey: () => KEY,
    readCopy: async () => ({ bands: [...bands], deny: [] }),
    isOnline: () => false,
    journal: async (fact) => void journal.push(fact),
    state: { read: async (k) => kv.get(k) ?? null, write: async (k, v) => void kv.set(k, v) },
    mintId: () => uuidv7(),
    relayDriver: null,
    pollIntervalMs: 60_000,
  });
  await host.start();
  const band = (kind: 'adult' | 'kid', group: { saleId?: string; eventCheckinId?: string }) => {
    const id = uuidv7();
    bands.push({ id, kind, status: 'active', ...group, ...(kind === 'kid' ? { childEntryAllowed: true } : { gateAccess: true }) });
    return mintBandCode('T1', ulidFromUuid(id), KEY);
  };
  const scan = async (code: string, side: 'in' | 'out') => {
    clock.v += 1_000;
    const res = await host.reader().handle({
      method: 'POST',
      path: READER_CHECK_CARD_PATH,
      body: { card: Buffer.from(code).toString('base64'), type: '1', serial: SERIAL, reader: side === 'in' ? '0' : '1' },
    });
    return (res.body as { code: string; message: string }).code;
  };
  return { host, band, scan };
}

test('a child out with their adult comes back in on their own band', async () => {
  const r = await rig();
  const sale = uuidv7();
  const adult = r.band('adult', { saleId: sale });
  const kid = r.band('kid', { saleId: sale });
  try {
    assert.equal(await r.scan(adult, 'in'), '1');
    assert.equal(await r.scan(kid, 'in'), '1');
    // Inside with the adult: the kids band is already in, and never opens the exit.
    assert.equal(await r.scan(kid, 'in'), '0');
    assert.equal(await r.scan(kid, 'out'), '0');
    // The adult leaves; the child goes with them, and comes back on their own scan.
    assert.equal(await r.scan(adult, 'out'), '1');
    assert.equal(await r.scan(kid, 'in'), '1');
    assert.equal(await r.scan(kid, 'in'), '0');
    assert.equal(await r.host.occupancy(), 0);
  } finally {
    await r.host.stop();
  }
});

test('the kids band stays inside while another adult of its group is inside, and an adult of another group frees nothing', async () => {
  const r = await rig();
  const sale = uuidv7();
  const first = r.band('adult', { saleId: sale });
  const second = r.band('adult', { saleId: sale });
  const kid = r.band('kid', { saleId: sale });
  const stranger = r.band('adult', { saleId: uuidv7() });
  try {
    for (const code of [first, second, kid, stranger]) assert.equal(await r.scan(code, 'in'), '1');
    assert.equal(await r.scan(stranger, 'out'), '1');
    assert.equal(await r.scan(kid, 'in'), '0', 'an adult of another sale left');
    assert.equal(await r.scan(first, 'out'), '1');
    assert.equal(await r.scan(kid, 'in'), '0', 'one adult of its sale is still inside');
    assert.equal(await r.scan(second, 'out'), '1');
    assert.equal(await r.scan(kid, 'in'), '1');
  } finally {
    await r.host.stop();
  }
});

test('a party arrival: the parent on the same check-in takes the child out with them', async () => {
  const r = await rig();
  const arrival = uuidv7();
  const parent = r.band('adult', { eventCheckinId: arrival });
  const kid = r.band('kid', { eventCheckinId: arrival });
  try {
    assert.equal(await r.scan(parent, 'in'), '1');
    assert.equal(await r.scan(kid, 'in'), '1');
    assert.equal(await r.scan(parent, 'out'), '1');
    assert.equal(await r.scan(kid, 'in'), '1');
  } finally {
    await r.host.stop();
  }
});
