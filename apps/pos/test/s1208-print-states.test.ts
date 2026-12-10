import { describe, expect, it } from 'vitest';
import { missedPrepJobs } from '@oto/shared';
import { jobStateOf, type PrintJobLike } from '@/lib/printingState';
import { platformPrintOutcome } from '@/lib/salePrinting';
import { refundReprintFlash } from '@/lib/refundReceiptPrint';
import type { ApiSalePrintJob } from '@/api/history';

/**
 * SCRUM-1208 — the words a sale's print jobs are shown with once they have
 * ended without paper: History, the refund card and the band rows read the
 * sale's own jobs, which carry no `dispatch`.
 */

const job = (over: Partial<PrintJobLike> = {}): PrintJobLike => ({
  id: 'job-1',
  deviceId: 'dev-kitchen',
  role: 'kitchen',
  kind: 'kitchen_ticket',
  status: 'queued',
  errorCode: null,
  errorMessage: null,
  queuedAt: '2026-12-09T10:00:00.000Z',
  ...over,
});

const saleJob = (over: Partial<ApiSalePrintJob> = {}): ApiSalePrintJob =>
  ({
    id: 'job-1',
    kind: 'kitchen_ticket',
    role: 'kitchen',
    status: 'queued',
    stationId: 'st-1',
    deviceId: 'dev-kitchen',
    deviceLabel: 'ZZ TEST Kitchen printer',
    subjectType: 'sale',
    subjectId: 'sale-1',
    reprintOf: null,
    reprintReason: null,
    requestedByName: null,
    errorCode: null,
    errorMessage: null,
    queuedAt: '2026-12-09T10:00:00.000Z',
    finishedAt: null,
    ...over,
  }) as ApiSalePrintJob;

describe('SCRUM-1208 — a job whose command expired before the box collected it', () => {
  it('reads Not printed — the box never collected it, not Waiting', () => {
    const view = jobStateOf(
      job({ status: 'failed', errorCode: 'COMMAND_EXPIRED', errorMessage: 'the box never collected it' }),
    );
    expect(view.state).toBe('not_printed');
    expect(view.text).toBe('Not printed — the box never collected it');
  });

  it('is said as not printed in the sale’s printing summary', () => {
    const outcome = platformPrintOutcome([
      saleJob({ status: 'failed', errorCode: 'COMMAND_EXPIRED', errorMessage: 'the box never collected it' }),
    ]);
    expect(outcome.notPrinted).toEqual(['Kitchen ticket not printed — the box never collected it']);
    expect(outcome.sent).toEqual([]);
  });
});

describe('SCRUM-1208 — a prep ticket the box printed itself while offline, or one cleared at the till', () => {
  const printedOnBox = saleJob({
    status: 'skipped',
    deviceId: null,
    errorCode: 'PRINTED_ON_BOX',
    errorMessage: 'This sale was already printed at the counter while it was offline, so this late print was refused',
  });
  const cleared = saleJob({ id: 'job-2', kind: 'bar_ticket', role: 'bar', status: 'skipped', errorCode: 'CLEARED_AT_TILL' });

  it('is not offered for sending again when the box printed it', () => {
    expect(missedPrepJobs([printedOnBox])).toEqual([]);
    // Cleared at the till is still missed: nothing printed it.
    expect(missedPrepJobs([printedOnBox, cleared]).map((j) => j.id)).toEqual(['job-2']);
  });

  it('is never called "no kitchen printer at this station"', () => {
    const outcome = platformPrintOutcome([printedOnBox, cleared]);
    expect(outcome.notPrinted).toEqual(['Bar ticket not printed — cleared at the till']);
  });

  it('reads as printed at the counter while offline, not as no printer here', () => {
    expect(jobStateOf(job({ status: 'skipped', deviceId: null, errorCode: 'PRINTED_ON_BOX' })).text).toBe(
      'Printed — at the counter while offline',
    );
    // SCRUM-1231 — a band the box printed at the counter while offline is Printed too.
    expect(
      jobStateOf(job({ status: 'skipped', kind: 'kids_wristband', role: 'kids_band', errorCode: 'PRINTED_ON_BOX' })).text,
    ).toBe('Printed — at the counter while offline');
    expect(jobStateOf(job({ status: 'skipped', errorCode: 'CLEARED_AT_TILL' })).text).toBe('Not printed — cleared at the till');
  });
});

describe('SCRUM-1208 — Print refund receipt again, from the copy the platform answered with', () => {
  it('says sent only when the copy went to a printer at this till', () => {
    expect(refundReprintFlash({ status: 'queued' })).toEqual({ tone: 'ok', text: 'Refund receipt sent to the printer again' });
    expect(refundReprintFlash({ status: 'skipped' })).toEqual({
      tone: 'bad',
      text: 'Refund receipt not printed — no receipt printer at this station',
    });
  });
});
