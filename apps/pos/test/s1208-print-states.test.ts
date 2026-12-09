import { describe, expect, it } from 'vitest';
import { jobStateOf, type PrintJobLike } from '@/lib/printingState';
import { platformPrintOutcome } from '@/lib/salePrinting';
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
