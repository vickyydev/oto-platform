// @vitest-environment jsdom
//
// SCRUM-1208 — the till's printer alert and its Printing panel, in a DOM: the
// strip names the printer, what is wrong and what to check, and goes away on
// the read after the printer reports ready; the panel shows each job's state
// in words, and "Clear waiting jobs" asks first and then says plainly what
// the box already holds.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const stationPrinters = vi.hoisted(() => vi.fn());
const stationPrinting = vi.hoisted(() => vi.fn());
const clearWaiting = vi.hoisted(() => vi.fn());
vi.mock('@/api/platform', () => ({
  printApi: {
    stationPrinters: (...args: unknown[]) => stationPrinters(...args),
    stationPrinting: (...args: unknown[]) => stationPrinting(...args),
    clearWaiting: (...args: unknown[]) => clearWaiting(...args),
    reprintJob: vi.fn(),
  },
}));
vi.mock('@/station/StationContext', () => ({
  useStation: () => ({ station: { stationId: 'st-1', stationName: 'ZZ TEST Till' } }),
}));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ can: () => true, operator: { name: 'ZZ TEST Staff' } }),
}));

const { PrinterAlertBanner } = await import('@/components/printing/PrinterAlertBanner');
const { PrintingPanel } = await import('@/components/printing/PrintingPanel');
const { openPrinting } = await import('@/lib/openPrinting');

const bandPrinter = (over: Record<string, unknown> = {}) => ({
  deviceId: '00000000-0000-4000-8000-000000000001',
  label: 'ZZ TEST Kids band printer',
  role: 'kids_band',
  kind: 'band_printer',
  reachability: 'reachable',
  paperStatus: 'out',
  lastError: 'PRINTER_PAPER_OUT',
  lastSeenAt: null,
  queued: 2,
  ...over,
});

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  // The till's runner compiles JSX to `React.createElement` (no React plugin
  // here), as `s899-printer-no-address.test.ts` says by stubbing it.
  vi.stubGlobal('React', React);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  stationPrinters.mockReset();
  stationPrinting.mockReset();
  clearWaiting.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe('SCRUM-1208 — the printer alert', () => {
  it('names the printer, the fault and the band checks, then goes away when it reports ready', async () => {
    stationPrinters.mockResolvedValueOnce({ printers: [bandPrinter()] });
    await act(async () => root.render(React.createElement(PrinterAlertBanner)));
    await flush();
    const alert = document.querySelector('[data-testid="printer-alert"]');
    expect(alert?.textContent).toContain('ZZ TEST Kids band printer: No bands · 2 waiting');
    expect(alert?.textContent).toContain('sit on the black mark');
    expect(alert?.textContent).toContain('Open printing');

    stationPrinters.mockResolvedValueOnce({
      printers: [bandPrinter({ paperStatus: 'unknown', lastError: null, queued: 0 })],
    });
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    await flush();
    expect(document.querySelector('[data-testid="printer-alert"]')).toBeNull();
  });

  it('says nothing while every printer is ready', async () => {
    stationPrinters.mockResolvedValue({
      printers: [bandPrinter({ paperStatus: 'unknown', lastError: null, queued: 0 })],
    });
    await act(async () => root.render(React.createElement(PrinterAlertBanner)));
    await flush();
    expect(document.querySelector('[data-testid="printer-alert"]')).toBeNull();
  });
});

describe('SCRUM-1208 — the Printing panel', () => {
  const job = (id: string, over: Record<string, unknown>) => ({
    id,
    deviceId: bandPrinter().deviceId,
    deviceLabel: 'ZZ TEST Kids band printer',
    role: 'kids_band',
    kind: 'kids_wristband',
    status: 'queued',
    errorCode: null,
    errorMessage: null,
    reprintOf: null,
    subjectType: 'band',
    subjectId: 'b1',
    attempts: 0,
    queuedAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    dispatch: 'taken',
    ...over,
  });

  it('shows each job’s state in words, and clears after a confirmation, saying what the box holds', async () => {
    stationPrinting.mockResolvedValue({
      printers: [{ ...bandPrinter(), family: 'band', confirms: false }],
      jobs: [
        job('00000000-0000-4000-8000-00000000000a', { dispatch: 'not_taken' }),
        job('00000000-0000-4000-8000-00000000000b', { errorCode: 'PRINTER_PAPER_OUT' }),
        job('00000000-0000-4000-8000-00000000000c', { status: 'printed', finishedAt: new Date().toISOString() }),
      ],
    });
    clearWaiting.mockResolvedValue({ cleared: ['00000000-0000-4000-8000-00000000000a'], heldByBox: 1 });
    await act(async () => root.render(React.createElement(PrintingPanel)));
    await act(async () => openPrinting());
    await flush();

    const panel = document.querySelector('[data-testid="printing-panel"]');
    expect(panel?.textContent).toContain('No bands');
    const states = [...document.querySelectorAll('[data-testid="printing-job"]')].map((row) => row.textContent ?? '');
    expect(states[0]).toContain('Waiting');
    expect(states[0]).toContain('not sent yet');
    expect(states[1]).toContain('Waiting');
    expect(states[1]).toContain('the box holds it');
    // SCRUM-1231 — a band the box reported printed is Printed; the caution is on the printer's line.
    expect(states[2]).toContain('Printed');
    expect(states.join(' ')).not.toContain('Sent, not confirmed');

    const button = () =>
      [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Clear waiting jobs');
    await act(async () => button()[0]!.click());
    expect(document.body.textContent).toContain('Clear the 2 waiting jobs on ZZ TEST Kids band printer?');
    expect(clearWaiting).not.toHaveBeenCalled();
    await act(async () => button().at(-1)!.click());
    await flush();
    expect(clearWaiting).toHaveBeenCalledWith('st-1', bandPrinter().deviceId);
    expect(document.body.textContent).toContain('Cleared 1 job that had not been sent.');
    expect(document.body.textContent).toContain('1 job is already at the box and cannot be cleared from the till');
  });

  it('SCRUM-1231: a ready band printer says what it cannot tell; a slip printer that does not confirm reads as before', async () => {
    stationPrinting.mockResolvedValue({
      printers: [
        { ...bandPrinter({ paperStatus: 'unknown', lastError: null, queued: 0 }), family: 'band', confirms: false },
        {
          ...bandPrinter({ paperStatus: 'unknown', lastError: null, queued: 0 }),
          deviceId: '00000000-0000-4000-8000-000000000002',
          label: 'ZZ TEST Receipt printer',
          role: 'receipt',
          kind: 'receipt_printer',
          family: 'receipt',
          confirms: false,
        },
      ],
      jobs: [],
    });
    await act(async () => root.render(React.createElement(PrintingPanel)));
    await act(async () => openPrinting());
    await flush();
    const lines = [...document.querySelectorAll('[data-testid="printing-printer"]')].map((row) => row.textContent ?? '');
    expect(lines[0]).toContain('Ready — cannot tell if the roll is empty or the cover is open');
    expect(lines[0]).not.toContain('does not confirm');
    expect(lines[1]).toContain('Ready — does not confirm what it prints');
  });
});
