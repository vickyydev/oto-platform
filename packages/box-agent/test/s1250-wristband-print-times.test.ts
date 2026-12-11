import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewPng, renderJob } from '@oto/print';
import { parseTsplBitmap } from '@oto/print/reader';
import { firstEntryForBandPrint } from '../src/gate/host';
import { createPrinting, profileFor, type PrintRequest } from '../src/printing/index';
import { STATION_ID, TILL_KIDS_BAND_PRINTER, tillBundle } from './_support';

test('a delayed print and a kiosk reprint use dispatch time, and a credited entry fixes the end', async () => {
  const bundle = tillBundle();
  const device = profileFor(bundle.stations[0]!.devices.find(d => d.id === TILL_KIDS_BAND_PRINTER)!);
  const timing = { bandId: 'demo-kid', timezone: 'Asia/Bangkok', stayHours: 1, extraMinutes: 0, entryStartedAt: null };
  const data = {
    plan: '1 Hour Play', printedTime: 'Printed 13:00', date: 'Printed 13:00 · 11 Dec', timeRange: 'Est. end 14:00',
    ticketTiming: timing, bandCode: 'DEMO-WRISTBAND', shortCode: 'DEMO-K001',
  };
  const request = (id: string): PrintRequest => ({
    id, kind: 'kids_wristband', job: { kind: 'kids_wristband', data }, stationId: STATION_ID,
  });
  let clock = new Date('2026-12-11T07:05:00Z');
  let entry: string | null = null;
  const printing = createPrinting({ bundle: () => bundle, templates: () => [], now: () => clock, firstBandEntry: async () => entry });
  const checkPaper = (printed: string, window: string) => {
    const expected = renderJob({ kind: 'kids_wristband', data: {
      ...data, printedTime: printed, date: printed + ' · 11 Dec', timeRange: window,
    } }, { device });
    assert.deepEqual(printing.printouts(TILL_KIDS_BAND_PRINTER, 1)[0]?.preview,
      previewPng(parseTsplBitmap(expected.bytes, device.widthDots)));
  };

  assert.equal((await printing.submit(request('first'))).status, 'printed');
  checkPaper('Printed 14:05', 'Est. end 15:05');
  clock = new Date('2026-12-11T07:40:00Z');
  assert.equal((await printing.printNow([request('late-reprint')])).complete, true);
  checkPaper('Printed 14:40', 'Est. end 15:40');
  entry = '2026-12-11T07:50:00Z';
  clock = new Date('2026-12-11T08:10:00Z');
  assert.equal((await printing.submit(request('entered-reprint'))).status, 'printed');
  checkPaper('Printed 15:10', '14:50 – 15:50');
  assert.equal(data.ticketTiming.entryStartedAt, null);
});

test('an offline band reprint uses only a credited entry for this wearer', () => {
  const entered = '2026-12-11T07:50:00.000Z';
  const local = JSON.stringify({ bands: { kid: { inside: false, at: Date.parse(entered) + 1000, firstEntryAt: Date.parse(entered) } } });
  assert.equal(firstEntryForBandPrint('adult', local, {}), null);
  assert.equal(firstEntryForBandPrint('kid', local, null), entered);
  assert.equal(firstEntryForBandPrint('kid', null, { items: [{ id: 'kid', entryStartedAt: entered }] }), entered);
  assert.equal(firstEntryForBandPrint('kid', null, { items: [{ id: 'kid', validUntil: entered }] }), null);
});
