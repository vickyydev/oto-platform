import assert from 'node:assert/strict';
import net from 'node:net';
import { after, describe, test } from 'node:test';

import type { PrintJob } from '@oto/print';
import type { BoxConfigBundle } from '../src/protocol';
import { LIVENESS_DEFAULTS, tsplAdapter, type LivenessCheck } from '../src/printing/adapter';
import { PrinterError, tcpChannel, type ChannelFactory } from '../src/printing/channel';
import { BAND_RETRY_MS, createPrintSubsystem, type PrintRequest } from '../src/printing/queue';
import { STATION_ID } from './_support';

/**
 * SCRUM-1208 — TWO TILLS, ONE NETWORK BAND PRINTER.
 *
 * Both tills print to the same two network band printers, and the 4B-2082A
 * serves one connection at a time: a till that connects while the other
 * till's band is going out hears nothing until that band's session ends. So:
 *  1. before a band, one silence is not a refusal: the question is asked
 *     again (every `waitMs`) for `windowMs` before the band is held;
 *  2. a band held as not answering is tried again after `BAND_RETRY_MS` by
 *     the band timer, for its first few retries, and still stops when its
 *     tries run out, never printing twice;
 *  3. the heartbeat check reports not answering only on the second silent
 *     check in a row.
 * USB-linked and simulated band printers, the receipt, kitchen and bar
 * printers, and a band printer whose row turns the check off keep their
 * behaviour.
 */

const BAND = new TextEncoder().encode('SIZE 50 mm,250 mm\r\nCLS\r\nTEXT 10,10,"3",0,1,1,"ZZ TEST"\r\nPRINT 1,1\r\n');

function countQuestion(bytes: Uint8Array): number {
  let n = 0;
  for (let i = 0; i + 2 < bytes.length; i += 1) {
    if (bytes[i] === 0x7e && bytes[i + 1] === 0x21 && bytes[i + 2] === 0x54) n += 1;
  }
  return n;
}

function countBands(bytes: Uint8Array): number {
  return Buffer.from(bytes).toString('latin1').split('PRINT 1,1').length - 1;
}

/**
 * A printer that serves one TCP session at a time and queues the next
 * (accepts it, reads it only once the first has closed), answering `~!T` at
 * once to the session it serves and never `ESC ! ?`, as the 4B-2082A does
 * when ready on the network.
 */
async function queueingPrinter() {
  let active: net.Socket | null = null;
  const waiting: net.Socket[] = [];
  let printed = 0;
  const serve = (socket: net.Socket): void => {
    active = socket;
    socket.resume();
    socket.on('data', (chunk: Buffer) => {
      const s = chunk.toString('latin1');
      if (s.includes('~!T')) socket.write('4B-2082A\r');
      printed += s.split('PRINT 1,1').length - 1;
    });
    socket.on('close', () => {
      active = null;
      const next = waiting.shift();
      if (next) serve(next);
    });
  };
  const server = net.createServer({ pauseOnConnect: true }, (socket) => {
    socket.on('error', () => {});
    if (active) waiting.push(socket);
    else serve(socket);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    printed: () => printed,
    stop: () => new Promise<void>((ok) => server.close(() => ok())),
  };
}

/**
 * A printer that answers `~!T` (in two pieces, so the tail must be drained)
 * from the Nth question of a connection on, or answers only the first one,
 * late. After the band it answers at once. Records every byte it is sent, and
 * whether each connection was closed.
 */
async function scriptedPrinter(script: { answerFrom?: number; lateFirstMs?: number; never?: boolean }) {
  const received: number[] = [];
  let closed = 0;
  let opened = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    opened += 1;
    sockets.add(socket);
    const mine: number[] = [];
    let asked = 0;
    socket.on('close', () => {
      closed += 1;
      sockets.delete(socket);
    });
    socket.on('error', () => {});
    socket.on('data', (chunk: Buffer) => {
      const before = countQuestion(Uint8Array.from(mine));
      for (const b of chunk) {
        mine.push(b);
        received.push(b);
      }
      const questions = countQuestion(Uint8Array.from(mine)) - before;
      const bandIn = countBands(Uint8Array.from(mine)) > 0;
      for (let q = 0; q < questions; q += 1) {
        asked += 1;
        if (script.never) continue;
        let delay = 0;
        if (!bandIn) {
          if (script.lateFirstMs !== undefined) {
            if (asked !== 1) continue;
            delay = script.lateFirstMs;
          } else if (asked < (script.answerFrom ?? 1)) {
            continue;
          }
        }
        setTimeout(() => {
          if (socket.destroyed) return;
          socket.write('4B-');
          setTimeout(() => {
            if (!socket.destroyed) socket.write('2082\r\n');
          }, 40);
        }, delay);
      }
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    received: () => Uint8Array.from(received),
    opened: () => opened,
    closed: () => closed,
    async stop() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((ok) => server.close(() => ok()));
    },
  };
}

function adapterTo(port: number, liveness: LivenessCheck | null) {
  return tsplAdapter({
    deviceId: 'band-1',
    label: 'Kids band printer',
    target: { host: '127.0.0.1', port },
    open: tcpChannel,
    now: () => new Date('2026-12-10T02:00:00Z'),
    liveness,
  });
}

describe('1. before a band: asked again for a window, not refused on one silence', () => {
  const stops: Array<() => Promise<void>> = [];
  after(async () => {
    for (const stop of stops) await stop();
  });

  test('two tills, one printer that queues the second connection: both bands print, no error (the defaults)', async () => {
    const printer = await queueingPrinter();
    stops.push(printer.stop);
    const DEFAULT: LivenessCheck = { question: 'model', ...LIVENESS_DEFAULTS };
    const a = adapterTo(printer.port, DEFAULT).print({ bytes: BAND });
    await new Promise((r) => setTimeout(r, 100));
    const b = adapterTo(printer.port, DEFAULT).print({ bytes: BAND });
    const [ra, rb] = await Promise.allSettled([a, b]);
    assert.equal(ra.status, 'fulfilled', 'till A printed');
    assert.equal(rb.status, 'fulfilled', `till B printed (${rb.status === 'rejected' ? String((rb.reason as PrinterError).code) : ''})`);
    if (rb.status === 'fulfilled') assert.equal(rb.value.health.lastError, null, 'no error noted on till B');
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(printer.printed(), 2, 'two bands, one each');
  });

  test('a printer that answers on the third ask: the band prints normally, once, with no error', async () => {
    const printer = await scriptedPrinter({ answerFrom: 3 });
    stops.push(printer.stop);
    const result = await adapterTo(printer.port, { question: 'model', waitMs: 200, afterMs: 0, windowMs: 3000 }).print({
      bytes: BAND,
    });
    assert.equal(result.written, 1);
    assert.equal(result.health.lastError, null);
    const sent = printer.received();
    const bandAt = Buffer.from(sent).toString('latin1').indexOf('SIZE');
    assert.equal(countQuestion(sent.subarray(0, bandAt)), 3, 'asked three times before the band');
    assert.equal(countBands(sent), 1, 'the band went once');
    assert.equal(countQuestion(sent.subarray(bandAt)), 1, 'and the question after it, as before');
  });

  test('a printer that answers late (after the wait): the late answer counts, the band prints once', async () => {
    const printer = await scriptedPrinter({ lateFirstMs: 500 });
    stops.push(printer.stop);
    const result = await adapterTo(printer.port, { question: 'model', waitMs: 300, afterMs: 0, windowMs: 3000 }).print({
      bytes: BAND,
    });
    assert.equal(result.written, 1);
    assert.equal(result.health.lastError, null);
    assert.equal(countBands(printer.received()), 1);
  });

  test('a printer that never answers: held after the window, nothing but the question sent, the socket closed', async () => {
    const printer = await scriptedPrinter({ never: true });
    stops.push(printer.stop);
    const startedAt = Date.now();
    await assert.rejects(
      adapterTo(printer.port, { question: 'model', waitMs: 200, afterMs: 0, windowMs: 1000 }).print({ bytes: BAND }),
      (err: unknown) => {
        assert.ok(err instanceof PrinterError);
        assert.equal(err.code, 'PRINTER_NOT_ANSWERING');
        assert.equal(err.retryable, true);
        assert.equal(err.partial, false);
        assert.match(err.message, /is not answering, so the band was not sent/);
        return true;
      },
    );
    assert.ok(Date.now() - startedAt >= 950, 'it waited out the window');
    const sent = printer.received();
    assert.equal(countBands(sent), 0, 'no band');
    assert.ok(countQuestion(sent) >= 3 && countQuestion(sent) <= 6, `asked again about every wait (${countQuestion(sent)})`);
    assert.equal(sent.length, countQuestion(sent) * 5, 'only the question went out: no band, no SHIFT, no FEED');
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(printer.closed(), printer.opened(), 'the connection was closed');
  });

  test('with no window (asked once), one silence still holds the band, as the setting says', async () => {
    const printer = await scriptedPrinter({ answerFrom: 2 });
    stops.push(printer.stop);
    await assert.rejects(adapterTo(printer.port, { question: 'model', waitMs: 200, afterMs: 0 }).print({ bytes: BAND }), {
      code: 'PRINTER_NOT_ANSWERING',
    });
  });
});

// --- the queue ---------------------------------------------------------------

const AT = '2026-12-10T02:00:00.000Z';
const BAND_PRINTER = '018f0000-0000-7000-8000-0000001208c1';
const RECEIPT_PRINTER = '018f0000-0000-7000-8000-0000001208c2';

const KIDS_BAND: PrintJob = {
  kind: 'kids_wristband',
  data: {
    holderName: 'ZZ TEST Child',
    duration: '2 hours · valid until 16:05',
    bandCode: 'T1ABCDEFGHJKMNPQRSTVWXYZ0.ABCDEFGHJKMN',
    shortCode: 'T1-ABCDEF',
  },
};

function bundleWith(bandAddress: string, settings: Record<string, unknown> = {}, transport = 'lan'): BoxConfigBundle {
  return {
    stations: [
      {
        id: STATION_ID,
        name: 'Reception Till 1',
        kind: 'till',
        codePrefix: 'T1',
        devices: [
          { id: BAND_PRINTER, role: 'kids_band', kind: 'band_printer', label: 'Kids band printer', transport, address: bandAddress, model: '4B-2082A', protocol: 'tspl2', settings },
          { id: RECEIPT_PRINTER, role: 'receipt', kind: 'receipt_printer', label: 'Receipt printer', transport: 'lan', address: '192.168.0.102:9100', model: 'Xprinter XP-80', protocol: 'escpos', settings: {} },
        ],
      },
    ],
  } as unknown as BoxConfigBundle;
}

/** Fast checks for the queue tests: one ask of 200 ms, no pause after the band. */
const QUICK = { label: { livenessWaitMs: 200, livenessWindowMs: 200, livenessAfterMs: 0 } };

/** In-memory printers: the band printer answers `~!T` while `alive`; `reachable` false refuses every connection. */
function fakeOpen() {
  const writes: Array<{ host: string; bytes: Uint8Array }> = [];
  const asked: Array<{ host: string; bytes: Uint8Array }> = [];
  const state = { alive: false, reachable: true };
  const open: ChannelFactory = async (target) => {
    if (!state.reachable) throw new PrinterError('PRINTER_UNREACHABLE', 'refused', { retryable: true });
    return {
      async write(bytes) {
        writes.push({ host: target.host, bytes });
      },
      async query(bytes) {
        asked.push({ host: target.host, bytes });
        if (bytes[0] === 0x7e) return state.alive ? new TextEncoder().encode('4B-2082\r\n') : new Uint8Array(0);
        if (bytes[0] === 0x10) return new Uint8Array([0x12]);
        return new Uint8Array(0);
      },
      async close() {},
    };
  };
  return { open, writes, asked, state };
}

function bandRequest(id: string): PrintRequest {
  return { id, kind: 'kids_wristband', job: KIDS_BAND, stationId: STATION_ID, actionId: null, copies: 1 };
}

function bandWrites(printer: ReturnType<typeof fakeOpen>): number {
  return printer.writes.filter((w) => w.host === '192.168.0.104').length;
}

test('2. a band held as not answering is tried again after a few seconds by the band timer, then on the usual rhythm', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
  });

  const held = await printing.submit(bandRequest('job-short-1'));
  assert.equal(held.status, 'queued');
  assert.equal(held.errorCode, 'PRINTER_NOT_ANSWERING');

  clock += 1000;
  assert.equal((await printing.tick('band')).length, 0, 'not before its few seconds');
  clock += BAND_RETRY_MS - 1000;
  assert.equal((await printing.tick('heartbeat')).length, 0, 'the heartbeat leaves it to the band timer');
  assert.equal((await printing.tick('kitchen')).length, 0, 'and so do the kitchen and bar lanes');
  for (let retry = 2; retry <= 4; retry += 1) {
    const [out] = await printing.tick('band');
    assert.equal(out?.attempts, retry, `short retry ${retry - 1}`);
    assert.equal(out?.status, 'queued');
    clock += BAND_RETRY_MS;
  }
  assert.equal((await printing.tick('band')).length, 0, 'after its few short retries, the band timer leaves it');
  clock += 30_000;
  const [slow] = await printing.tick('heartbeat');
  assert.equal(slow?.attempts, 5, 'the heartbeat takes it on the usual rhythm');

  printer.state.alive = true;
  clock += 30_000;
  const [out] = await printing.tick('heartbeat');
  assert.equal(out?.status, 'printed');
  assert.equal(bandWrites(printer), 1);
  clock += 60_000;
  await printing.tick('band');
  await printing.tick('heartbeat');
  assert.equal(bandWrites(printer), 1, 'never sent twice');
});

test('2. the printer answers again within its short retries: the band prints a few seconds later, once', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
  });
  assert.equal((await printing.submit(bandRequest('job-short-2'))).status, 'queued');
  printer.state.alive = true;
  clock += BAND_RETRY_MS;
  const [out] = await printing.tick('band');
  assert.equal(out?.status, 'printed');
  assert.equal(bandWrites(printer), 1);
  assert.equal(printing.health()[BAND_PRINTER]?.lastError, null, 'the alert clears');
  assert.equal(printing.pending().length, 0);
});

test('2. two bands in a row held on one printer: both print once when it answers again', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
  });
  assert.equal((await printing.submit(bandRequest('job-row-1'))).status, 'queued');
  assert.equal((await printing.submit(bandRequest('job-row-2'))).status, 'queued');
  printer.state.alive = true;
  clock += BAND_RETRY_MS;
  const outcomes = await printing.tick('band');
  assert.deepEqual(
    outcomes.map((o) => [o.id, o.status]),
    [
      ['job-row-1', 'printed'],
      ['job-row-2', 'printed'],
    ],
  );
  clock += BAND_RETRY_MS;
  await printing.tick('band');
  await printing.tick();
  assert.equal(bandWrites(printer), 2, 'one band each');
});

test('2. when its tries run out, the band stops with the words it has today, and nothing is written', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
    maxAttempts: 3,
  });
  assert.equal((await printing.submit(bandRequest('job-out'))).status, 'queued');
  clock += BAND_RETRY_MS;
  assert.equal((await printing.tick('band'))[0]?.status, 'queued');
  clock += BAND_RETRY_MS;
  const [last] = await printing.tick('band');
  assert.equal(last?.status, 'failed');
  assert.equal(last?.errorCode, 'PRINTER_NOT_ANSWERING');
  assert.match(last?.errorMessage ?? '', /is not answering, so the band was not sent: check the bands, the cover and the red light/);
  printer.state.alive = true;
  clock += 60_000;
  await printing.tick('band');
  await printing.tick();
  assert.equal(bandWrites(printer), 0, 'not sent again by itself');
});

test('2. a network band printer that refuses the connection is also tried again after a few seconds', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  printer.state.reachable = false;
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
  });
  assert.equal((await printing.submit(bandRequest('job-refused'))).errorCode, 'PRINTER_UNREACHABLE');
  printer.state.reachable = true;
  printer.state.alive = true;
  clock += BAND_RETRY_MS;
  assert.equal((await printing.tick('band'))[0]?.status, 'printed');
  assert.equal(bandWrites(printer), 1);
});

test('2. a USB-linked band printer, one with the check off, and a receipt printer keep the usual rhythm', async () => {
  for (const [address, settings, transport] of [
    ['127.0.0.1:9101', {}, 'lan'],
    ['192.168.0.104:9100', { label: { liveness: false } }, 'lan'],
    ['192.168.0.104:9100', {}, 'simulated'],
  ] as const) {
    let clock = Date.parse(AT);
    const printer = fakeOpen();
    printer.state.reachable = false;
    const printing = createPrintSubsystem({
      bundle: () => bundleWith(address, settings, transport),
      templates: () => [],
      open: printer.open,
      now: () => new Date(clock),
    });
    assert.equal((await printing.submit(bandRequest(`job-${transport}-${address}`))).status, 'queued');
    printer.state.reachable = true;
    clock += BAND_RETRY_MS;
    assert.equal((await printing.tick('band')).length, 0, `${address} ${transport}: not on the band timer`);
    assert.equal((await printing.tick('heartbeat')).length, 0, `${address} ${transport}: and not due before its 30 s`);
    clock += 30_000;
    assert.equal((await printing.tick('heartbeat'))[0]?.status, 'printed');
    assert.equal(
      printer.asked.filter((q) => q.bytes[0] === 0x7e).length,
      0,
      `${address} ${transport}: never asked the question`,
    );
  }

  let clock = Date.parse(AT);
  const printer = fakeOpen();
  printer.state.reachable = false;
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
  });
  const receipt: PrintRequest = {
    id: 'job-receipt',
    kind: 'receipt',
    job: {
      kind: 'receipt',
      data: {
        title: 'Receipt',
        taxInvoiceLines: ['ABBREVIATED TAX INVOICE'],
        receiptNumber: 'T1-000001',
        dateTime: '2026-12-10 09:00',
        lines: [{ qty: 1, name: '2 Hours Play — 1 kid, 1 adult', price: '฿690' }],
        subtotal: '฿690',
        vat: '฿45.14',
        total: '฿690',
        tenders: [{ label: 'Cash', amount: '฿690' }],
        bandCodes: [],
        creditGrants: [],
      } as PrintJob['data'],
    } as PrintJob,
    stationId: STATION_ID,
    actionId: null,
    copies: 1,
  };
  assert.equal((await printing.submit(receipt)).errorCode, 'PRINTER_UNREACHABLE');
  clock += BAND_RETRY_MS;
  assert.equal((await printing.tick('band')).length, 0, 'the receipt is not on the band timer');
});

test('1. a family of bands on a printer that has stopped: only the first waits out the window', async () => {
  const silent = await scriptedPrinter({ never: true });
  try {
    let clock = Date.parse(AT);
    const printing = createPrintSubsystem({
      bundle: () =>
        bundleWith('192.168.0.104:9100', { label: { livenessWaitMs: 200, livenessWindowMs: 1500, livenessAfterMs: 0 } }),
      templates: () => [],
      // The row's network address, served by the silent printer on loopback.
      open: (target) => (target.port === 9100 ? tcpChannel({ host: '127.0.0.1', port: silent.port }) : tcpChannel(target)),
      now: () => new Date(clock),
    });
    const timed = async (id: string): Promise<number> => {
      const startedAt = Date.now();
      const out = await printing.submit(bandRequest(id));
      assert.equal(out.errorCode, 'PRINTER_NOT_ANSWERING');
      return Date.now() - startedAt;
    };
    assert.ok((await timed('job-family-1')) >= 1400, 'the first band waits out the window');
    const asked = countQuestion(silent.received());
    assert.ok((await timed('job-family-2')) < 1000, 'the next is asked once');
    assert.equal(countQuestion(silent.received()) - asked, 1);
    clock += 31_000;
    assert.ok((await timed('job-family-3')) >= 1400, 'after a while, a whole window again');
    assert.equal(countBands(silent.received()), 0, 'no band went out');
  } finally {
    await silent.stop();
  }
});

test('3. the heartbeat check reports a band printer not answering only on the second silence in a row', async () => {
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', QUICK),
    templates: () => [],
    open: printer.open,
    now: () => new Date(AT),
  });

  const first = await printing.probeAll();
  assert.equal(first[BAND_PRINTER]?.lastError, null, 'a first silence with nothing known before raises nothing');
  assert.equal(first[BAND_PRINTER]?.reachability, 'reachable');

  printer.state.alive = true;
  assert.equal((await printing.probeAll())[BAND_PRINTER]?.lastError, null);

  printer.state.alive = false;
  assert.equal((await printing.probeAll())[BAND_PRINTER]?.lastError, null, 'one silence keeps the previous state');
  assert.equal(
    (await printing.probeAll())[BAND_PRINTER]?.lastError,
    'PRINTER_NOT_ANSWERING',
    'a second silence in a row is reported',
  );
  assert.equal((await printing.probeAll())[BAND_PRINTER]?.lastError, 'PRINTER_NOT_ANSWERING', 'and stays reported');

  printer.state.alive = true;
  assert.equal((await printing.probeAll())[BAND_PRINTER]?.lastError, null, 'an answer clears it');
  printer.state.alive = false;
  assert.equal((await printing.probeAll())[BAND_PRINTER]?.lastError, null, 'and the count starts again');

  printer.state.alive = true;
  assert.equal((await printing.submit(bandRequest('job-between'))).status, 'printed');
  printer.state.alive = false;
  assert.equal(
    (await printing.probeAll())[BAND_PRINTER]?.lastError,
    null,
    'a band printed in between counts as an answer',
  );
});
