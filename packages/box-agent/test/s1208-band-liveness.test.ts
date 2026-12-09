import assert from 'node:assert/strict';
import net from 'node:net';
import { after, describe, test } from 'node:test';

import type { PrintJob } from '@oto/print';
import type { BoxConfigBundle } from '../src/protocol';
import {
  LIVENESS_DEFAULTS,
  TSPL_MODEL_QUESTION,
  livenessFor,
  tsplAdapter,
  type LivenessCheck,
} from '../src/printing/adapter';
import { PrinterError, tcpChannel, type ChannelFactory } from '../src/printing/channel';
import { createPrintSubsystem, type PrintRequest } from '../src/printing/queue';
import { STATION_ID } from './_support';

/**
 * SCRUM-1208 — A NETWORK BAND PRINTER IS ASKED A QUESTION IT ANSWERS.
 *
 * The 4B-2082A on the printer network answers neither `ESC ! ?` nor `ESC ! S`
 * in a fault, and not `ESC ! ?` when ready either; it answers its model
 * question `~!T` at once when it is reading commands. So before a band the box
 * asks `~!T`: an answer sends the band, silence holds it
 * (`PRINTER_NOT_ANSWERING`, retryable, nothing written). After the band it
 * asks again: silence marks the job with the same reason, `partial`, so
 * nothing sends it again by itself. A band printer behind the USB link on
 * 127.0.0.1 and every ESC/POS printer are left exactly as they were.
 */

const ESC_STATUS = Uint8Array.from([0x1b, 0x21, 0x3f]);
const BAND = new TextEncoder().encode('SIZE 50 mm,250 mm\r\nCLS\r\nTEXT 10,10,"3",0,1,1,"ZZ TEST"\r\nPRINT 1,1\r\n');
const FAST: LivenessCheck = { question: 'model', waitMs: 300, afterMs: 50 };

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function countQuestion(bytes: Uint8Array): number {
  let n = 0;
  for (let i = 0; i + 2 < bytes.length; i += 1) {
    if (bytes[i] === 0x7e && bytes[i + 1] === 0x21 && bytes[i + 2] === 0x54) n += 1;
  }
  return n;
}

type Mode = 'alive' | 'silent' | 'before-only';

/**
 * A fake 4B-2082A on loopback: answers `~!T` as the units did on 9 Dec (in two
 * pieces, so the tail must be drained, never read as a status byte), never
 * answers `ESC ! ?`, and records every byte it is sent.
 */
async function fakeBandPrinter(mode: Mode) {
  const received: number[] = [];
  let answered = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('data', (chunk: Buffer) => {
      const before = countQuestion(Uint8Array.from(received));
      for (const b of chunk) received.push(b);
      const asked = countQuestion(Uint8Array.from(received)) - before;
      for (let q = 0; q < asked; q += 1) {
        const answer = mode === 'alive' || (mode === 'before-only' && answered === 0);
        if (!answer) continue;
        answered += 1;
        socket.write('4B-');
        setTimeout(() => {
          if (!socket.destroyed) socket.write('2082\r\n');
        }, 40);
      }
    });
    socket.on('error', () => {});
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as net.AddressInfo).port;
  return {
    port,
    received: () => Uint8Array.from(received),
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

describe('the adapter with a fake network band printer', () => {
  const stops: Array<() => Promise<void>> = [];
  after(async () => {
    for (const stop of stops) await stop();
  });

  test('(a) it answers the question: the band is sent, and the question is asked again after it', async () => {
    const printer = await fakeBandPrinter('alive');
    stops.push(printer.stop);
    const result = await adapterTo(printer.port, FAST).print({ bytes: BAND });
    assert.equal(result.written, 1);
    assert.equal(result.health.lastError, null);
    // The exact bytes: question, status, the band, the poll after it, the question again.
    assert.deepEqual(
      printer.received(),
      concat(TSPL_MODEL_QUESTION, ESC_STATUS, BAND, ESC_STATUS, TSPL_MODEL_QUESTION),
      'the tail of the model answer was drained, never read as a status byte',
    );
  });

  test('(b) it takes the connection and never answers: the band is held, nothing written, retryable', async () => {
    const printer = await fakeBandPrinter('silent');
    stops.push(printer.stop);
    await assert.rejects(adapterTo(printer.port, FAST).print({ bytes: BAND }), (err: unknown) => {
      assert.ok(err instanceof PrinterError);
      assert.equal(err.code, 'PRINTER_NOT_ANSWERING');
      assert.equal(err.retryable, true);
      assert.equal(err.partial, false);
      return true;
    });
    assert.deepEqual(printer.received(), TSPL_MODEL_QUESTION, 'only the question went out: no band, no SHIFT, no FEED');
  });

  test('(c) it answers before and not after: the job is marked, partial, and not sent again by itself', async () => {
    const printer = await fakeBandPrinter('before-only');
    stops.push(printer.stop);
    await assert.rejects(adapterTo(printer.port, FAST).print({ bytes: BAND }), (err: unknown) => {
      assert.ok(err instanceof PrinterError);
      assert.equal(err.code, 'PRINTER_NOT_ANSWERING');
      assert.equal(err.partial, true);
      assert.equal(err.retryable, false);
      return true;
    });
    assert.equal(countQuestion(printer.received()), 2);
  });

  test('(d) it refuses the connection: unreachable, as before', async () => {
    const printer = await fakeBandPrinter('silent');
    const port = printer.port;
    await printer.stop();
    await assert.rejects(adapterTo(port, FAST).print({ bytes: BAND }), (err: unknown) => {
      assert.ok(err instanceof PrinterError);
      assert.equal(err.code, 'PRINTER_UNREACHABLE');
      return true;
    });
  });

  test('the heartbeat probe names a silent printer not answering, and a live one with no fault', async () => {
    const silent = await fakeBandPrinter('silent');
    stops.push(silent.stop);
    const quiet = await adapterTo(silent.port, FAST).probe();
    assert.equal(quiet.reachability, 'reachable');
    assert.equal(quiet.lastError, 'PRINTER_NOT_ANSWERING');

    const alive = await fakeBandPrinter('alive');
    stops.push(alive.stop);
    const ok = await adapterTo(alive.port, FAST).probe();
    assert.equal(ok.lastError, null);
  });

  test('without the question (the USB link on 127.0.0.1), the band goes exactly as before', async () => {
    const printer = await fakeBandPrinter('silent');
    stops.push(printer.stop);
    const result = await adapterTo(printer.port, null).print({ bytes: BAND });
    assert.equal(result.written, 1);
    assert.deepEqual(printer.received(), concat(ESC_STATUS, BAND, ESC_STATUS));
  });
});

test('who is asked: network band printers by default, never the USB link or a simulated one, the row decides', () => {
  const net = { host: '192.168.0.104', port: 9100 };
  const usb = { host: '127.0.0.1', port: 9101 };
  assert.deepEqual(livenessFor(net, undefined, 'lan'), { question: 'model', ...LIVENESS_DEFAULTS });
  assert.equal(livenessFor(usb, undefined, 'lan'), null);
  assert.equal(livenessFor({ host: 'localhost', port: 9101 }, {}, 'usb'), null);
  assert.equal(livenessFor(net, undefined, 'simulated'), null);
  assert.equal(livenessFor(net, { liveness: false }, 'lan'), null);
  assert.deepEqual(livenessFor(usb, { liveness: true, livenessQuestion: 'status', livenessWaitMs: 900, livenessAfterMs: 0 }), {
    question: 'status',
    waitMs: 900,
    afterMs: 0,
    windowMs: 10_000,
  });
  assert.deepEqual(livenessFor(net, { livenessWindowMs: 4000 }, 'lan')?.windowMs, 4000);
  assert.deepEqual(LIVENESS_DEFAULTS, { waitMs: 1500, afterMs: 2000, windowMs: 10_000 });
});

// --- the queue ---------------------------------------------------------------

const AT = '2026-12-10T02:00:00.000Z';
const BAND_PRINTER = '018f0000-0000-7000-8000-0000001208b1';
const RECEIPT_PRINTER = '018f0000-0000-7000-8000-0000001208b2';

const KIDS_BAND: PrintJob = {
  kind: 'kids_wristband',
  data: { holderName: 'ZZ TEST Child', duration: '2 hours · valid until 16:05', bandCode: 'T1ABCDEFGHJKMNPQRSTVWXYZ0.ABCDEFGHJKMN', shortCode: 'T1-ABCDEF' },
};

function bundleWith(bandAddress: string, settings: Record<string, unknown> = {}): BoxConfigBundle {
  return {
    stations: [
      {
        id: STATION_ID,
        name: 'Reception Till 1',
        kind: 'till',
        codePrefix: 'T1',
        devices: [
          { id: BAND_PRINTER, role: 'kids_band', kind: 'band_printer', label: 'Kids band printer', transport: 'lan', address: bandAddress, model: '4B-2082A', protocol: 'tspl2', settings },
          { id: RECEIPT_PRINTER, role: 'receipt', kind: 'receipt_printer', label: 'Receipt printer', transport: 'lan', address: '192.168.0.102:9100', model: 'Xprinter XP-80', protocol: 'escpos', settings: {} },
        ],
      },
    ],
  } as unknown as BoxConfigBundle;
}

/** In-memory printers: every write and query recorded by host; the band printer answers `~!T` while `alive`. */
function fakeOpen() {
  const writes: Array<{ host: string; bytes: Uint8Array }> = [];
  const asked: Array<{ host: string; bytes: Uint8Array }> = [];
  const state = { alive: false };
  const open: ChannelFactory = async (target) => ({
    async write(bytes) {
      writes.push({ host: target.host, bytes });
    },
    async query(bytes) {
      asked.push({ host: target.host, bytes });
      if (bytes[0] === 0x7e) return state.alive ? new TextEncoder().encode('4B-2082\r\n') : new Uint8Array(0);
      if (bytes[0] === 0x10) return new Uint8Array([0x12]); // DLE EOT: all clear
      return new Uint8Array(0); // ESC ! ?: silent, as measured over the network
    },
    async close() {},
  });
  return { open, writes, asked, state };
}

function bandRequest(id: string): PrintRequest {
  return { id, kind: 'kids_wristband', job: KIDS_BAND, stationId: STATION_ID, actionId: null, copies: 1 };
}

test('the queue holds a band on a silent network printer with its own reason, retries it, and the alert reads it', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () =>
      bundleWith('192.168.0.104:9100', { label: { livenessWaitMs: 200, livenessWindowMs: 200, livenessAfterMs: 0 } }),
    templates: () => [],
    open: printer.open,
    now: () => new Date(clock),
    retryDelayMs: 1000,
  });

  const held = await printing.submit(bandRequest('job-band-1'));
  assert.equal(held.status, 'queued');
  assert.equal(held.errorCode, 'PRINTER_NOT_ANSWERING');
  assert.equal(printer.writes.length, 0, 'nothing was sent blind');
  assert.equal(printing.health()[BAND_PRINTER]?.lastError, 'PRINTER_NOT_ANSWERING');
  assert.equal(printing.health()[BAND_PRINTER]?.reachability, 'reachable', 'not "unreachable": it took the connection');

  // The printer is put right; the queue's usual rhythm sends the band.
  printer.state.alive = true;
  clock += 1500;
  const outcomes = await printing.tick();
  assert.equal(outcomes.find((o) => o.id === 'job-band-1')?.status, 'printed');
  assert.equal(printer.writes.length, 1);
});

test('the queue: answered before and silent after, the band is failed with the reason and not sent again', async () => {
  let clock = Date.parse(AT);
  const printer = fakeOpen();
  printer.state.alive = true;
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('192.168.0.104:9100', { label: { livenessWaitMs: 200, livenessAfterMs: 0 } }),
    templates: () => [],
    open: async (target) => {
      const channel = await printer.open(target);
      return {
        ...channel,
        async write(bytes) {
          await channel.write(bytes);
          printer.state.alive = false; // the band went in and the printer stopped
        },
      };
    },
    now: () => new Date(clock),
    retryDelayMs: 1000,
  });
  const outcome = await printing.submit(bandRequest('job-band-2'));
  assert.equal(outcome.status, 'failed');
  assert.equal(outcome.errorCode, 'PRINTER_NOT_ANSWERING');
  assert.equal(printing.health()[BAND_PRINTER]?.lastError, 'PRINTER_NOT_ANSWERING');
  printer.state.alive = true;
  clock += 5000;
  await printing.tick();
  assert.equal(printer.writes.length, 1, 'nothing sent again by itself');
});

test('a band printer behind the USB link and the receipt printer are never asked the question', async () => {
  const printer = fakeOpen();
  const printing = createPrintSubsystem({
    bundle: () => bundleWith('127.0.0.1:9101'),
    templates: () => [],
    open: printer.open,
    now: () => new Date(AT),
  });
  const band = await printing.submit(bandRequest('job-band-3'));
  assert.equal(band.status, 'printed', 'the USB link path: sent as before');
  const healths = await printing.probeAll();
  assert.equal(healths[RECEIPT_PRINTER]?.statusUnknown, false, 'the receipt printer answered DLE EOT, as always');
  assert.equal(healths[BAND_PRINTER]?.lastError, null);
  assert.ok(printer.asked.some((q) => q.host === '192.168.0.102' && q.bytes[0] === 0x10));
  assert.equal(
    printer.asked.filter((q) => q.bytes[0] === 0x7e).length,
    0,
    'no ~!T to the USB link or to an ESC/POS printer',
  );
});
