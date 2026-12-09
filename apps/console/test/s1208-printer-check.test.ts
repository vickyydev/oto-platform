import { describe, expect, it } from 'vitest';
import type { DeviceRow } from '@/api/fleet';
import { deviceEditFormOf, deviceEdits } from '@/lib/deviceEdit';
import { printerCheckOf, withPrinterCheck } from '@/lib/printerCheck';

/**
 * SCRUM-1208 — the band printer's check in the Console's device form: whether
 * the box asks the printer a question before and after a band, which one, how
 * long it waits and how long after the band it asks again. Saved only when
 * changed, and never with the band stock's defaults.
 */

const band: DeviceRow = {
  id: 'band', boxId: 'box', kind: 'band_printer', label: 'ZZ TEST kids band printer',
  transport: 'lan', address: '192.0.2.104:9100', model: '4B-2082A', protocol: 'tspl2',
  settings: { label: { labelWidthMm: 25, labelHeightMm: 246 } },
};

describe('SCRUM-1208 — the printer check', () => {
  it('opens on the box default and saves nothing when untouched', () => {
    const form = deviceEditFormOf(band);
    expect(form.printerCheck).toEqual({ ask: 'auto', question: null, waitMs: null, afterMs: null });
    expect(deviceEdits(band, form)).toEqual({});
  });

  it('a changed check alone writes only its own keys, beside what the row holds', () => {
    const form = deviceEditFormOf(band);
    expect(
      deviceEdits(band, { ...form, printerCheck: { ask: 'on', question: 'model', waitMs: 2500, afterMs: 3000 } }),
    ).toEqual({
      settings: {
        label: { labelWidthMm: 25, labelHeightMm: 246, liveness: true, livenessQuestion: 'model', livenessWaitMs: 2500, livenessAfterMs: 3000 },
      },
    });
  });

  it('back to automatic and empty numbers drop the keys', () => {
    const tuned: DeviceRow = {
      ...band,
      settings: { label: { labelWidthMm: 25, liveness: false, livenessWaitMs: 900 } },
    };
    const form = deviceEditFormOf(tuned);
    expect(form.printerCheck).toEqual({ ask: 'off', question: null, waitMs: 900, afterMs: null });
    expect(
      deviceEdits(tuned, { ...form, printerCheck: { ask: 'auto', question: null, waitMs: null, afterMs: null } }),
    ).toEqual({ settings: { label: { labelWidthMm: 25 } } });
    expect(withPrinterCheck(undefined, printerCheckOf(undefined))).toEqual({});
  });

  it('a form built without the check (an older caller) changes nothing about it', () => {
    const { printerCheck: _p, ...older } = deviceEditFormOf(band);
    expect(deviceEdits(band, older)).toEqual({});
  });
});
