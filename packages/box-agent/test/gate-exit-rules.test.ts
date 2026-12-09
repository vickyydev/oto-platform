import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GATE_EXIT_GRACE_MINUTES, GATE_EXIT_PASS_MINUTES, mintBandCode, ulidFromUuid } from '@oto/shared';

import {
  GATE_MESSAGES,
  decideGate,
  exitGraceEnded,
  exitPassValid,
  journalReason,
  type BandLookup,
} from '../src/gate/decision';
import { bandCopyFrom, createGateHost, type GateHostDeps } from '../src/gate/host';
import { READER_CHECK_CARD_PATH } from '../src/gate/reader-host';
import type { BoxConfigStation } from '../src/protocol';
import { uuidv7 } from '../src/signing';
import type { QueuedFact } from '../src/store';

/**
 * SCRUM-1205 — the gate rules from the test day: a 15-minute exit grace after
 * the play time ends, its own refusal after it, the exit opening again once the
 * extra time is paid, and the staff "Allow exit" pass (one exit, ten minutes,
 * never the entrance).
 */

const KEY = 'gate-exit-rules-band-key-0123456789ab';
const SERIAL = 'GATE-EXIT-1';
const MIN = 60_000;
const NOW = Date.parse('2026-12-09T10:00:00.000Z');

// --- The decision, pure -----------------------------------------------------------------

function decide(
  direction: 'entry' | 'exit',
  details: Record<string, unknown>,
  now: number,
  opts: { used?: number; inside?: boolean } = {},
) {
  const id = uuidv7();
  const copy = bandCopyFrom([{ id, kind: 'adult', status: 'active', gateAccess: true, ...details }], []);
  return decideGate({
    code: mintBandCode('T1', ulidFromUuid(id), KEY),
    direction,
    key: KEY,
    lookup: copy.lookup,
    inside: () => opts.inside ?? true,
    unknownMeans: 'offline',
    now,
    exitPassUsed: () => opts.used,
  });
}

const iso = (ms: number) => new Date(ms).toISOString();

test('one shared constant: 15 minutes of exit grace, a 10-minute pass', () => {
  assert.equal(GATE_EXIT_GRACE_MINUTES, 15);
  assert.equal(GATE_EXIT_PASS_MINUTES, 10);
  assert.equal(exitGraceEnded(NOW - 15 * MIN, NOW), false);
  assert.equal(exitGraceEnded(NOW - 15 * MIN - 1, NOW), true);
  assert.equal(exitGraceEnded(undefined, NOW), false);
  assert.equal(exitGraceEnded(NOW - 60 * MIN, undefined), false);
  assert.equal(journalReason('OVER_TIME_EXIT'), 'NO_GATE_ACCESS');
});

test('inside the grace the exit opens normally; the entrance stays refused as before', () => {
  const ended = { validUntil: iso(NOW - 10 * MIN) };
  const out = decide('exit', ended, NOW);
  assert.equal(out.open, true);
  assert.equal(out.open && out.exitPassFrom, undefined, 'no pass spent inside the grace');
  const atEdge = decide('exit', { validUntil: iso(NOW - 15 * MIN) }, NOW);
  assert.equal(atEdge.open, true);
  const entry = decide('entry', ended, NOW, { inside: false });
  assert.equal(entry.open, false);
  assert.equal(!entry.open && entry.reason, 'OVER_TIME');
  assert.equal(!entry.open && entry.message, GATE_MESSAGES.OVER_TIME);
});

test('after the grace the exit is refused with its own reason and message', () => {
  const out = decide('exit', { validUntil: iso(NOW - 16 * MIN) }, NOW);
  assert.equal(out.open, false);
  assert.equal(!out.open && out.reason, 'OVER_TIME_EXIT');
  assert.equal(
    !out.open && out.message,
    'Your play time has ended. Please pay for the extra time at the cashier, then scan again.',
  );
});

test('a valid staff pass opens the exit after the grace and is named on the decision', () => {
  const from = NOW - 2 * MIN;
  const out = decide(
    'exit',
    { validUntil: iso(NOW - 90 * MIN), exitPassFrom: iso(from), exitPassUntil: iso(from + 10 * MIN) },
    NOW,
  );
  assert.equal(out.open, true);
  assert.equal(out.open && out.exitPassFrom, from);
});

test('an expired pass, or one this box already let the band out on, is refused', () => {
  const from = NOW - 11 * MIN;
  const expired = decide(
    'exit',
    { validUntil: iso(NOW - 90 * MIN), exitPassFrom: iso(from), exitPassUntil: iso(from + 10 * MIN) },
    NOW,
  );
  assert.equal(!expired.open && expired.reason, 'OVER_TIME_EXIT');
  const fresh = NOW - MIN;
  const used = decide(
    'exit',
    { validUntil: iso(NOW - 90 * MIN), exitPassFrom: iso(fresh), exitPassUntil: iso(fresh + 10 * MIN) },
    NOW,
    { used: fresh },
  );
  assert.equal(!used.open && used.reason, 'OVER_TIME_EXIT');
  // A NEWER pass than the one used opens again.
  const newer = decide(
    'exit',
    { validUntil: iso(NOW - 90 * MIN), exitPassFrom: iso(fresh), exitPassUntil: iso(fresh + 10 * MIN) },
    NOW,
    { used: fresh - 30 * MIN },
  );
  assert.equal(newer.open, true);
});

test('a pass never opens the entrance', () => {
  const from = NOW - MIN;
  const out = decide(
    'entry',
    { validUntil: iso(NOW - 90 * MIN), exitPassFrom: iso(from), exitPassUntil: iso(from + 10 * MIN) },
    NOW,
    { inside: false },
  );
  assert.equal(out.open, false);
  assert.equal(!out.open && out.reason, 'OVER_TIME');
});

test('half a pass is no pass; a band with no known end always leaves', () => {
  assert.equal(exitPassValid(undefined, NOW, undefined), false);
  assert.equal(exitPassValid({ exitPassFrom: NOW }, NOW, undefined), false);
  assert.equal(exitPassValid({ exitPassFrom: NOW, exitPassUntil: NOW + MIN }, undefined, undefined), false);
  // The band copy drops a pass with one unreadable end.
  const id = uuidv7();
  const copy = bandCopyFrom(
    [{ id, kind: 'adult', status: 'active', exitPassFrom: iso(NOW), exitPassUntil: 'not a time' }],
    [],
  );
  const known = copy.lookup(id) as Extract<BandLookup, { state: 'active' }>;
  assert.equal(known.details, undefined);
  // A Full Day pass or an adults-only order: no end known, the exit always opens.
  assert.equal(decide('exit', {}, NOW).open, true);
});

test('missing pass data (an older platform): today plus the grace', () => {
  assert.equal(decide('exit', { validUntil: iso(NOW - 5 * MIN) }, NOW).open, true);
  const refused = decide('exit', { validUntil: iso(NOW - 20 * MIN) }, NOW);
  assert.equal(!refused.open && refused.reason, 'OVER_TIME_EXIT');
  assert.equal(decide('entry', { validUntil: iso(NOW + 5 * MIN) }, NOW, { inside: false }).open, true);
});

// --- On the host: ask again, and one pass for one exit ----------------------------------

function station(): BoxConfigStation {
  return {
    id: uuidv7(),
    name: 'Exit',
    kind: 'gate',
    codePrefix: 'G1',
    capabilities: [],
    configVersion: 1,
    paymentRouting: null,
    offlineWalletCapSatang: null,
    accessScope: 'branch',
    devices: [
      {
        id: uuidv7(),
        role: 'gate',
        kind: 'gate_reader',
        label: 'Gate reader',
        transport: 'lan',
        address: null,
        model: null,
        protocol: null,
        serialNumber: SERIAL,
        terminalId: null,
        merchantId: null,
      },
    ],
  };
}

type Row = Record<string, unknown> & { id: string };

async function rig(over: Partial<GateHostDeps> = {}) {
  const kv = new Map<string, string>();
  const r = {
    journal: [] as QueuedFact[],
    bands: [] as Row[],
    online: { value: true },
    clock: { v: NOW },
    platform: { rows: null as Row[] | null, pulls: 0 },
    host: null as unknown as ReturnType<typeof createGateHost>,
  };
  r.host = createGateHost({
    boxId: uuidv7(),
    stations: [station()],
    now: () => r.clock.v,
    realNow: () => r.clock.v,
    bandKey: () => KEY,
    readCopy: async () => ({ bands: [...r.bands], deny: [] }),
    isOnline: () => r.online.value,
    refreshBands: async () => {
      r.platform.pulls += 1;
      if (!r.platform.rows) return true;
      r.bands.splice(0, r.bands.length, ...r.platform.rows);
      return true;
    },
    journal: async (fact) => void r.journal.push(fact),
    state: { read: async (k) => kv.get(k) ?? null, write: async (k, v) => void kv.set(k, v) },
    mintId: () => uuidv7(),
    relayDriver: null,
    pollIntervalMs: 60_000,
    timezone: 'Asia/Bangkok',
    note: () => undefined,
    ...over,
  });
  await r.host.start();
  return r;
}

async function scan(r: Awaited<ReturnType<typeof rig>>, code: string, readerNo: '0' | '1') {
  const res = await r.host.reader().handle({
    method: 'POST',
    path: READER_CHECK_CARD_PATH,
    body: { card: Buffer.from(code).toString('base64'), type: '1', serial: SERIAL, reader: readerNo },
  });
  return res.body as { code: string; message: string };
}

const kinds = (r: { journal: QueuedFact[] }) => r.journal.map((f) => (f.payload as { kind: string }).kind);

test('after the extra time is paid, the exit opens on the next scan (the ask-again path)', async () => {
  const r = await rig();
  const id = uuidv7();
  const code = mintBandCode('T1', ulidFromUuid(id), KEY);
  const row: Row = { id, kind: 'adult', status: 'active', gateAccess: true, validUntil: iso(NOW + 60 * MIN) };
  r.bands.push(row);
  assert.equal((await scan(r, code, '0')).code, '1');
  r.clock.v += 80 * MIN; // 20 minutes over: past the grace
  const refused = await scan(r, code, '1');
  assert.equal(refused.code, '0');
  assert.ok(refused.message.startsWith(GATE_MESSAGES.OVER_TIME_EXIT), refused.message);
  // The till takes an extra hour: the platform's row now ends an hour later.
  r.platform.rows = [{ ...row, validUntil: iso(NOW + 120 * MIN) }];
  const out = await scan(r, code, '1');
  assert.equal(out.code, '1', out.message);
  assert.deepEqual(kinds(r), ['entry', 'denied', 'exit']);
  await r.host.stop();
});

test('Allow exit at the till: the refused band is asked again, let out once, and the pass is spent', async () => {
  const r = await rig();
  const id = uuidv7();
  const code = mintBandCode('T1', ulidFromUuid(id), KEY);
  const row: Row = { id, kind: 'adult', status: 'active', gateAccess: true, validUntil: iso(NOW + 60 * MIN) };
  r.bands.push(row);
  assert.equal((await scan(r, code, '0')).code, '1');
  r.clock.v += 90 * MIN;
  assert.equal((await scan(r, code, '1')).code, '0');
  // Staff allow the exit: the platform's row carries the pass.
  const from = r.clock.v;
  r.platform.rows = [{ ...row, exitPassFrom: iso(from), exitPassUntil: iso(from + 10 * MIN) }];
  const out = await scan(r, code, '1');
  assert.equal(out.code, '1', out.message);
  // The pass never opens the entrance, and it does not open the exit twice.
  assert.equal((await scan(r, code, '0')).code, '0');
  r.clock.v += MIN;
  assert.equal((await scan(r, code, '1')).code, '0');
  assert.deepEqual(kinds(r), ['entry', 'denied', 'exit', 'denied', 'denied']);
  await r.host.stop();
});
