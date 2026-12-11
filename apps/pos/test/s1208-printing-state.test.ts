import { describe, expect, it } from 'vitest';
import {
  cautionSentence,
  jobStateOf,
  printerFaultOf,
  reprintCautions,
  type PrintJobLike,
  type PrinterLike,
} from '@/lib/printingState';

/**
 * SCRUM-1208 — the till's printer alert, the four job states and the reprint
 * window's rule, read from what the box reports through the platform.
 */

const band = (over: Partial<PrinterLike> = {}): PrinterLike => ({
  deviceId: 'dev-band',
  label: 'ZZ TEST Kids band printer',
  role: 'kids_band',
  reachability: 'reachable',
  paperStatus: 'unknown',
  lastError: null,
  queued: 0,
  family: 'band',
  confirms: false,
  ...over,
});

const receipt = (over: Partial<PrinterLike> = {}): PrinterLike => ({
  deviceId: 'dev-receipt',
  label: 'ZZ TEST Receipt printer',
  role: 'receipt',
  reachability: 'reachable',
  paperStatus: 'ok',
  lastError: null,
  queued: 0,
  family: 'receipt',
  confirms: true,
  ...over,
});

const NOW = new Date('2026-12-09T12:00:00.000Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

const job = (over: Partial<PrintJobLike> = {}): PrintJobLike => ({
  id: `job-${Math.random()}`,
  deviceId: 'dev-band',
  role: 'kids_band',
  kind: 'kids_wristband',
  status: 'printed',
  errorCode: null,
  errorMessage: null,
  queuedAt: minutesAgo(1),
  dispatch: 'taken',
  ...over,
});

describe('SCRUM-1208 — the alert: each fault, and ready', () => {
  it('a band printer with no bands tells the band checks', () => {
    const fault = printerFaultOf(band({ paperStatus: 'out', lastError: 'PRINTER_PAPER_OUT' }));
    expect(fault?.problem).toBe('No bands');
    expect(fault?.check).toContain('black mark');
    expect(fault?.check).toContain('cover is closed');
    expect(fault?.check).toContain('light is green');
  });

  it('a receipt printer out of paper says paper, not bands', () => {
    expect(printerFaultOf(receipt({ paperStatus: 'out' }))).toEqual({
      problem: 'Out of paper',
      check: 'Load a new paper roll and close the cover.',
    });
  });

  it.each([
    [{ lastError: 'PRINTER_COVER_OPEN' }, 'Cover open'],
    [{ lastError: 'PRINTER_HEAD_OPEN' }, 'Cover open'],
    [{ lastError: 'PRINTER_PAPER_JAM' }, 'Jammed'],
    [{ lastError: 'PRINTER_CUTTER_ERROR' }, 'Jammed'],
    [{ lastError: 'PRINTER_OFFLINE' }, 'Off-line'],
    [{ reachability: 'unreachable' }, 'Not reachable'],
    [{ lastError: 'PRINTER_UNREACHABLE' }, 'Not reachable'],
    [{ lastError: 'PRINTER_SILENT_BEFORE_JOB' }, 'Stopped answering'],
    [{ lastError: 'DEVICE_NO_ADDRESS' }, 'Not set up — no address'],
  ] as const)('%o reads as %s', (over, problem) => {
    expect(printerFaultOf(receipt(over))?.problem).toBe(problem);
    expect(printerFaultOf(band(over))?.problem).toBe(problem);
  });

  it('a ready printer raises nothing — including a band printer whose paper the box cannot see', () => {
    expect(printerFaultOf(receipt())).toBeNull();
    expect(printerFaultOf(band())).toBeNull();
    expect(printerFaultOf(receipt({ paperStatus: 'low' }))).toBeNull();
    expect(printerFaultOf(receipt({ lastError: '' }))).toBeNull();
  });

  it('without the panel’s family, a band role still gets the band checks', () => {
    const { family: _f, confirms: _c, ...older } = band({ paperStatus: 'out' });
    expect(printerFaultOf(older)?.problem).toBe('No bands');
  });
});

describe('SCRUM-1208 — the four states, from the box’s reports', () => {
  it('Waiting: not taken by the box, with the printer’s fault', () => {
    const v = jobStateOf(job({ status: 'queued', dispatch: 'not_taken' }), band({ paperStatus: 'out' }));
    expect(v.label).toBe('Waiting');
    expect(v.text).toBe('Waiting — no bands · not sent yet');
  });

  it('Waiting: held by the box on a fault it reported', () => {
    const v = jobStateOf(
      job({ status: 'queued', dispatch: 'taken', errorCode: 'PRINTER_PAPER_OUT', errorMessage: 'has no bands loaded' }),
      band(),
    );
    expect(v.state).toBe('waiting');
    expect(v.text).toBe('Waiting — no bands · the box holds it');
  });

  // SCRUM-1231 — a band the box reported printed is Printed, with no "check it came out".
  it('Printed: a kids band and an adult band the box reported printed', () => {
    const kids = jobStateOf(job(), band());
    expect(kids).toEqual({ state: 'printed', label: 'Printed', reason: '', text: 'Printed' });
    const adult = jobStateOf(
      job({ deviceId: 'dev-adult', role: 'adult_band', kind: 'adult_wristband' }),
      band({ deviceId: 'dev-adult', role: 'adult_band', label: 'ZZ TEST Adult band printer' }),
    );
    expect(adult.text).toBe('Printed');
  });

  it('Printed: a band on a sale’s own read, with no printer to hand', () => {
    const { dispatch: _d, ...saleRead } = job();
    expect(jobStateOf(saleRead).state).toBe('printed');
    expect(jobStateOf({ ...saleRead, kind: 'adult_wristband', role: 'adult_band' }).state).toBe('printed');
  });

  it('Printed: a band the box printed at the counter while offline', () => {
    expect(jobStateOf(job({ status: 'skipped', errorCode: 'PRINTED_ON_BOX' }), band()).text).toBe(
      'Printed — at the counter while offline',
    );
  });

  it('Sent, not confirmed stays for the true unknowns: a band printer silent after the job, or not answering', () => {
    const silent = jobStateOf(job({ status: 'failed', errorCode: 'PRINTER_SILENT_AFTER_JOB' }), band());
    expect(silent.state).toBe('sent_unconfirmed');
    expect(silent.label).toBe('Sent, not confirmed');
    expect(jobStateOf(job({ status: 'failed', errorCode: 'PRINTER_NOT_ANSWERING' }), band()).state).toBe('sent_unconfirmed');
  });

  it('Sent, not confirmed: a slip printer that answers no status query, and one silent after the job (unchanged)', () => {
    const slip = job({ deviceId: 'dev-receipt', role: 'receipt', kind: 'receipt' });
    expect(jobStateOf(slip, receipt({ confirms: false, paperStatus: 'unknown' })).text).toBe(
      'Sent, not confirmed — this printer does not confirm what it prints — check it came out',
    );
    expect(jobStateOf({ ...slip, status: 'skipped', errorCode: 'PRINTED_ON_BOX' }, receipt({ confirms: false })).state).toBe(
      'sent_unconfirmed',
    );
    expect(jobStateOf({ ...slip, status: 'failed', errorCode: 'PRINTER_SILENT_AFTER_JOB' }, receipt()).state).toBe(
      'sent_unconfirmed',
    );
  });

  it('Printed: only from a printer that confirms', () => {
    const slip = job({ deviceId: 'dev-receipt', role: 'receipt', kind: 'receipt' });
    expect(jobStateOf(slip, receipt()).text).toBe('Printed');
    const { dispatch: _d, ...saleRead } = slip;
    expect(jobStateOf(saleRead).text).toBe('Printed');
  });

  it('Not printed, with the reason', () => {
    expect(jobStateOf(job({ status: 'failed', errorCode: 'PRINTER_PAPER_OUT' }), band()).text).toBe(
      'Not printed — out of paper',
    );
    expect(jobStateOf(job({ status: 'skipped', errorCode: 'CLEARED_AT_TILL' })).text).toBe(
      'Not printed — cleared at the till',
    );
    expect(jobStateOf(job({ status: 'skipped', errorCode: 'NO_DEVICE_FOR_ROLE' })).text).toBe(
      'Not printed — no printer for it here',
    );
    expect(jobStateOf(job({ status: 'skipped', errorCode: 'DEVICE_NO_ADDRESS' })).text).toBe(
      'Not printed — this printer has no address',
    );
    expect(jobStateOf(job({ status: 'queued', dispatch: 'never_collected' })).text).toBe(
      'Not printed — the box never collected it',
    );
  });
});

describe('SCRUM-1208 — the reprint window asks first', () => {
  it('asks when the printer is in a fault', () => {
    const out = reprintCautions([band({ paperStatus: 'out' })], [], ['kids_band'], NOW);
    expect(out).toHaveLength(1);
    expect(cautionSentence(out[0]!)).toBe('ZZ TEST Kids band printer: reports: no bands');
  });

  it('asks when earlier jobs are waiting, or were sent in the last ten minutes and not confirmed', () => {
    const jobs = [
      job({ status: 'queued', dispatch: 'not_taken' }),
      job({ queuedAt: minutesAgo(2), status: 'failed', errorCode: 'PRINTER_SILENT_AFTER_JOB' }),
      job({ queuedAt: minutesAgo(4), status: 'failed', errorCode: 'PRINTER_NOT_ANSWERING' }),
    ];
    const [c] = reprintCautions([band()], jobs, ['kids_band'], NOW);
    expect(c).toMatchObject({ waiting: 1, unconfirmed: 2 });
    expect(cautionSentence(c!)).toBe(
      'ZZ TEST Kids band printer: 1 job still waiting · 2 jobs in the last 10 minutes sent but not confirmed',
    );
  });

  // SCRUM-1231 — bands the box reported printed are Printed: they never make the window ask.
  it('does not ask for a ready band printer whose recent bands the box reported printed', () => {
    const jobs = [job({ queuedAt: minutesAgo(1) }), job({ queuedAt: minutesAgo(3), kind: 'adult_wristband' })];
    expect(reprintCautions([band()], jobs, ['kids_band'], NOW)).toEqual([]);
  });

  it('a receipt printer that does not confirm still asks for its recent slips, as before', () => {
    const slip = job({ deviceId: 'dev-receipt', role: 'receipt', kind: 'receipt', queuedAt: minutesAgo(2) });
    const [c] = reprintCautions([receipt({ confirms: false, paperStatus: 'unknown' })], [slip], ['receipt'], NOW);
    expect(c).toMatchObject({ waiting: 0, unconfirmed: 1 });
  });

  it('does not ask for a ready printer whose earlier jobs printed, or are older than ten minutes', () => {
    const jobs = [
      job({ deviceId: 'dev-receipt', role: 'receipt', kind: 'receipt' }),
      job({ queuedAt: minutesAgo(11) }),
    ];
    expect(reprintCautions([receipt(), band()], jobs, ['receipt', 'kids_band'], NOW)).toEqual([]);
  });

  it('looks only at the printers the reprint would use', () => {
    expect(reprintCautions([band({ paperStatus: 'out' })], [], ['receipt'], NOW)).toEqual([]);
  });
});
it('shows the power-cycle instruction after repeated silence at the receipt printer', () => {
  expect(printerFaultOf(receipt({ lastError: 'PRINTER_POWER_CYCLE' }))?.check)
    .toContain('Switch the printer off and on.');
});
