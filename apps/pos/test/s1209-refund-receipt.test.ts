import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiRefund, ApiSalePrintJob } from '@/api/history';
import {
  PRINT_REFUND_RECEIPT_AGAIN,
  printJobLabel,
  refundReceiptJobs,
  refundReceiptStatus,
  refundReceiptsAwaitingPrinter,
  type RefundJobLike,
} from '@/lib/refundReceiptPrint';
import { RefundHistory } from '@/components/history/SaleDetail';

/**
 * SCRUM-1209 — HISTORY SAYS WHERE EACH REFUND'S RECEIPT STANDS, AND PRINTS IT AGAIN.
 *
 * A refund's receipt is a `receipt` job naming the refund, on the sale's read
 * beside the sale's own paper. The refund card shows its state in the
 * Printing panel's four words and offers "Print refund receipt again", which
 * copies the ORIGINAL job.
 */

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), useToast: () => ({ toasts: [], toast: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ active: { id: 'station-1' } }) }));
vi.mock('wouter', () => ({ useLocation: () => ['/', vi.fn()] }));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: { id: 'acc-1', name: 'ZZ TEST Manager' }, can: () => true, offlineUnlock: null }),
}));

const NOW = Date.parse('2026-12-09T13:00:00Z');

const job = (over: Partial<ApiSalePrintJob> = {}): ApiSalePrintJob => ({
  id: 'job-1',
  kind: 'receipt',
  role: 'receipt',
  status: 'queued',
  stationId: 'station-1',
  deviceId: 'dev-receipt',
  deviceLabel: 'ZZ TEST Receipt printer',
  subjectType: 'refund',
  subjectId: 'refund-1',
  reprintOf: null,
  reprintReason: null,
  requestedByName: null,
  errorCode: null,
  errorMessage: null,
  queuedAt: new Date(NOW - 60_000).toISOString(),
  finishedAt: null,
  ...over,
} as ApiSalePrintJob);

const refund = {
  id: 'refund-1',
  number: 'T1-R-000001',
  amountSatang: 10_700,
  reason: 'Spilt',
  note: null,
  lines: [],
  tenderAllocation: [],
  createdAt: new Date(NOW - 60_000).toISOString(),
  createdBy: { accountId: 'acc-1', name: 'ZZ TEST Manager' },
  approvedBy: { accountId: 'acc-1', name: 'ZZ TEST Manager' },
} as unknown as ApiRefund;

describe('SCRUM-1209 — a refund receipt in the till’s print words', () => {
  beforeEach(() => vi.stubGlobal('React', React));

  it('finds only that refund’s receipt jobs, never the sale’s own receipt or another refund’s', () => {
    const jobs: RefundJobLike[] = [
      job(),
      job({ id: 'sale-receipt', subjectType: 'sale', subjectId: 'sale-1' }),
      job({ id: 'other', subjectId: 'refund-2' }),
    ];
    expect(refundReceiptJobs(jobs, 'refund-1').map((j) => j.id)).toEqual(['job-1']);
  });

  it('waiting, printed, sent not confirmed and no printer read as the Printing panel reads them', () => {
    expect(refundReceiptStatus([job()], 'refund-1')!.view.text).toBe('Waiting — not printed yet');
    expect(refundReceiptStatus([job({ status: 'printed' })], 'refund-1')!.view.text).toBe('Printed');
    expect(refundReceiptStatus([job({ status: 'failed', errorCode: 'PRINTER_SILENT_AFTER_JOB' })], 'refund-1')!.view.state).toBe('sent_unconfirmed');
    expect(refundReceiptStatus([job({ status: 'skipped', errorCode: 'NO_DEVICE_FOR_ROLE' })], 'refund-1')!.view.text).toBe('Not printed — no printer for it here');
    expect(refundReceiptStatus([job({ subjectId: 'refund-2' })], 'refund-1')).toBeNull();
  });

  it('a copy is judged by the newest job, and Print again always copies the original', () => {
    const jobs = [
      job({ status: 'failed', errorCode: 'PRINTER_PAPER_OUT' }),
      job({ id: 'copy-1', reprintOf: 'job-1', status: 'printed', queuedAt: new Date(NOW - 10_000).toISOString() }),
    ];
    const status = refundReceiptStatus(jobs, 'refund-1')!;
    expect(status.view.text).toBe('Printed');
    expect(status.rootJobId).toBe('job-1');
    expect(status.copies).toBe(2);
  });

  it('the reprint list and the Printing panel call it a refund receipt, and every other paper by its kind', () => {
    expect(printJobLabel({ kind: 'receipt', subjectType: 'refund' })).toBe('Refund receipt');
    expect(printJobLabel({ kind: 'receipt', subjectType: 'sale' })).toBe('Receipt');
    expect(printJobLabel({ kind: 'kitchen_ticket', subjectType: 'prep_slip' })).toBe('Kitchen ticket');
  });

  it('History reads the sale again while a refund receipt waits, and stops ten minutes on', () => {
    expect(refundReceiptsAwaitingPrinter([job()], NOW)).toBe(true);
    expect(refundReceiptsAwaitingPrinter([job({ status: 'printed' })], NOW)).toBe(false);
    expect(refundReceiptsAwaitingPrinter([job({ queuedAt: new Date(NOW - 11 * 60_000).toISOString() })], NOW)).toBe(false);
    expect(refundReceiptsAwaitingPrinter([job({ subjectType: 'sale', subjectId: 'sale-1' })], NOW)).toBe(false);
  });

  it('the refund card shows the receipt’s state and the Print again button; without the right to reprint, no button', () => {
    const fmt = () => '09 Dec, 20:00';
    const withButton = renderToStaticMarkup(
      React.createElement(RefundHistory, { refunds: [refund], fmt, jobs: [job()], onPrintAgain: () => undefined }),
    );
    expect(withButton).toContain('Refund receipt: Waiting — not printed yet');
    expect(withButton).toContain(PRINT_REFUND_RECEIPT_AGAIN);
    const without = renderToStaticMarkup(React.createElement(RefundHistory, { refunds: [refund], fmt, jobs: [job()] }));
    expect(without).toContain('Refund receipt: Waiting — not printed yet');
    expect(without).not.toContain(PRINT_REFUND_RECEIPT_AGAIN);
    // A refund made before refund receipts existed shows no paper line at all.
    expect(renderToStaticMarkup(React.createElement(RefundHistory, { refunds: [refund], fmt }))).not.toContain('Refund receipt');
  });

  it('while one copy is being asked for, the button waits and says so', () => {
    const html = renderToStaticMarkup(
      React.createElement(RefundHistory, {
        refunds: [refund],
        fmt: () => '',
        jobs: [job({ status: 'printed' })],
        onPrintAgain: () => undefined,
        printingRefundId: 'refund-1',
      }),
    );
    expect(html).toContain('Sending…');
    expect(html).toMatch(/disabled=""[^>]*data-testid="refund-receipt-print-again"|data-testid="refund-receipt-print-again"[^>]*disabled=""/);
  });
});
