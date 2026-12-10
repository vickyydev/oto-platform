import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyArrivalAnswer, PartyArrivalsView } from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { PartyArrivals } from '@/components/parties/PartyArrivals';
import { PartyArrivalBands } from '@/components/parties/PartyArrivalBands';
import { toast } from '@/hooks/use-toast';
import type { PartyBooking } from '@/types';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1200 (wave 2, arrivals) — THE ARRIVALS BLOCK ON THE PARTY PAGE.
 *
 * "Kids 7 / 10" and "Adults 3 / 4", two buttons that each print ONE band for
 * ONE guest, the guests beyond the package shown in a light tint, and a press
 * that kept its ids until it had an answer (a lost answer is the same band
 * again, never a second one).
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1200';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const harness = await import('./support/hooks');
  const hooks = {
    useState: harness.useState,
    useRef: harness.useRef,
    useMemo: harness.useMemo,
    useCallback: harness.useCallback,
    useEffect: harness.useEffect,
  };
  return { ...real, ...hooks, default: { ...real, ...hooks } };
});
vi.mock('@/api/catalogBridge', () => ({
  apiBranchIdForSlug: (slug: string) => (slug === 'hkt-central' ? HKT_CENTRAL : null),
}));
vi.mock('@/api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/client')>();
  return { ...original, api: { ...original.api, get: vi.fn(), post: vi.fn() } };
});
vi.mock('@/lib/lane', () => ({ currentLane: () => 'platform', viaLane: (onPlatform: () => unknown) => onPlatform() }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), useToast: () => ({ toasts: [], toast: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: TILL, name: 'ZZ TEST till' } }) }));
const till = vi.hoisted(() => ({ locked: false }));
vi.mock('@/auth/OperatorContext', () => ({ useOperator: () => ({ locked: till.locked }) }));

const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);

const view = (over: Partial<PartyArrivalsView> = {}): PartyArrivalsView => ({
  eventId: PARTY,
  kidsArrived: 7,
  adultsArrived: 3,
  kidsBooked: 10,
  adultsBooked: 4,
  kidsIncluded: 10,
  adultsIncluded: 4,
  ...over,
});

const party = (over: Partial<PartyBooking> = {}) =>
  ({ id: PARTY, branchId: 'hkt-central', status: 'in_progress', ...over }) as unknown as PartyBooking;

// --- Reading the block ----------------------------------------------------------------

interface El {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}
const isEl = (n: unknown): n is El => !!n && typeof n === 'object' && 'type' in n && 'props' in n;
function* walk(node: unknown): Generator<El> {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child);
    return;
  }
  if (!isEl(node)) return;
  yield node;
  for (const value of Object.values(node.props)) {
    if (Array.isArray(value) || isEl(value)) yield* walk(value);
  }
}
const textOf = (node: unknown): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return ` ${textOf(node.props.children)} `;
  return '';
};
const byTestId = (tree: unknown, id: string): El | null => {
  for (const el of walk(tree)) if (el.props['data-testid'] === id) return el;
  return null;
};
const words = (el: El | null) => (el ? textOf(el.props.children).replace(/\s+/g, ' ').trim() : '');

async function settle() {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

const block = (p: PartyBooking, surface: 'till' | 'fnb' = 'till') =>
  renderHook((props: { party: PartyBooking; surface: 'till' | 'fnb' }) => PartyArrivals(props), { party: p, surface });

beforeEach(() => {
  getMock.mockReset();
  postMock.mockReset();
  vi.mocked(toast).mockReset();
  getMock.mockResolvedValue({ arrivals: view() });
});

describe('the Arrivals block', () => {
  it('reads arrived against booked, with the two buttons', async () => {
    const r = block(party());
    await settle();
    expect(getMock).toHaveBeenCalledWith(`/parties/${PARTY}/arrivals?branchId=${HKT_CENTRAL}`);
    expect(words(byTestId(r.result.current, 'party-arrivals-kid'))).toBe('Kids 7 / 10');
    expect(words(byTestId(r.result.current, 'party-arrivals-adult'))).toBe('Adults 3 / 4');
    expect(words(byTestId(r.result.current, 'party-arrivals-issue-kid'))).toBe('Issue Kids Band');
    expect(words(byTestId(r.result.current, 'party-arrivals-issue-adult'))).toBe('Issue Adult Band');
    expect(byTestId(r.result.current, 'party-arrivals-extra')).toBeNull();
  });

  it('shows the guests beyond the package, to be charged at settlement', async () => {
    getMock.mockResolvedValue({ arrivals: view({ kidsArrived: 12, adultsArrived: 4 }) });
    const r = block(party());
    await settle();
    expect(words(byTestId(r.result.current, 'party-arrivals-extra'))).toContain('+2 extra kids');
    expect(words(byTestId(r.result.current, 'party-arrivals-extra'))).toContain('when the party is settled');
  });

  it('one press sends one band for one guest under ids kept for its retry, and the count rises', async () => {
    const r = block(party());
    await settle();
    const answer: PartyArrivalAnswer = {
      arrivals: view({ kidsArrived: 8 }),
      arrival: { id: PARTY, kind: 'kid', guestName: 'Guest 8', bandShortCode: 'T1-ABC123' },
      replayed: false,
      printJobs: [],
      notes: [],
    };
    // The first answer is lost on the way back; the second press is the same band.
    postMock.mockRejectedValueOnce(new Error('Failed to fetch')).mockResolvedValueOnce(answer);
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(postMock).toHaveBeenCalledTimes(2);
    const [first, second] = postMock.mock.calls;
    expect(first![0]).toBe(`/parties/${PARTY}/arrivals`);
    expect(first![1]).toMatchObject({ branchId: HKT_CENTRAL, stationId: TILL, kind: 'kid' });
    expect((second![1] as { arrivalId: string }).arrivalId).toBe((first![1] as { arrivalId: string }).arrivalId);
    expect(second![2]).toMatchObject({ idempotencyKey: `party-arrival:${(first![1] as { arrivalId: string }).arrivalId}` });
    expect(words(byTestId(r.result.current, 'party-arrivals-kid'))).toBe('Kids 8 / 10');
    expect(vi.mocked(toast)).toHaveBeenLastCalledWith({ title: 'Kids band sent to the printer — Guest 8', description: 'Band T1-ABC123' });
  });

  it('a refusal in words ends the press: the next press is a new band', async () => {
    const r = block(party());
    await settle();
    postMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_ARRIVAL_NOT_TODAY', 'This party is not on today, so no band can be issued for it'));
    (byTestId(r.result.current, 'party-arrivals-issue-adult')!.props.onClick as () => void)();
    await settle();
    postMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_ARRIVAL_NOT_TODAY', 'again'));
    (byTestId(r.result.current, 'party-arrivals-issue-adult')!.props.onClick as () => void)();
    await settle();
    const [first, second] = postMock.mock.calls;
    expect((second![1] as { arrivalId: string }).arrivalId).not.toBe((first![1] as { arrivalId: string }).arrivalId);
    expect(vi.mocked(toast)).toHaveBeenCalledWith(expect.objectContaining({ title: 'Band not issued' }));
  });

  it('SCRUM-1200: the refusal stays in words under the two buttons until the next press', async () => {
    const r = block(party());
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-refusal')).toBeNull();
    postMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_ARRIVAL_NOT_TODAY', 'This party is not on today, so no band can be issued for it'));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(words(byTestId(r.result.current, 'party-arrivals-refusal'))).toBe(
      'Kids band not issued: This party is not on today, so no band can be issued for it',
    );
    // Still there after the toast is gone, while nothing else is pressed.
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-refusal')).not.toBeNull();
    // The next press clears it, and a band issued leaves none.
    const answer: PartyArrivalAnswer = {
      arrivals: view({ adultsArrived: 4 }),
      arrival: { id: PARTY, kind: 'adult', guestName: 'Guest 4', bandShortCode: null },
      replayed: false,
      printJobs: [],
      notes: [],
    };
    postMock.mockResolvedValueOnce(answer);
    (byTestId(r.result.current, 'party-arrivals-issue-adult')!.props.onClick as () => void)();
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-refusal')).toBeNull();
    // A refusal of the other kind names it.
    postMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_ARRIVAL_CANCELLED', 'This party is cancelled, so no band can be issued for it'));
    (byTestId(r.result.current, 'party-arrivals-issue-adult')!.props.onClick as () => void)();
    await settle();
    expect(words(byTestId(r.result.current, 'party-arrivals-refusal'))).toBe(
      'Adult band not issued: This party is cancelled, so no band can be issued for it',
    );
  });

  it('a closed party issues no band; the F&B surface and an unlinked branch show no block', async () => {
    const r = block(party({ status: 'completed' }));
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.disabled).toBe(true);
    expect(byTestId(r.result.current, 'party-arrivals-issue-adult')!.props.disabled).toBe(true);
    expect(block(party(), 'fnb').result.current).toBeNull();
    expect(block(party({ branchId: 'elsewhere' } as Partial<PartyBooking>)).result.current).toBeNull();
  });
});

describe('SCRUM-1208 — the band just issued', () => {
  const bandJob = {
    id: '0190a0a0-0000-7000-8000-0000000f1208',
    kind: 'kids_wristband',
    role: 'kids_band',
    status: 'queued',
    stationId: TILL,
    deviceId: null,
    deviceLabel: null,
    subjectType: 'band',
    subjectId: null,
    reprintOf: null,
    reprintReason: null,
    requestedByName: null,
    errorCode: null,
    errorMessage: null,
    queuedAt: '2026-12-09T12:00:00.000Z',
    finishedAt: null,
  };
  const issued = (printJobs: PartyArrivalAnswer['printJobs']): PartyArrivalAnswer => ({
    arrivals: view({ kidsArrived: 8 }),
    arrival: { id: PARTY, kind: 'kid', guestName: 'Guest 8', bandShortCode: 'T1-ABC123' },
    replayed: false,
    printJobs,
    notes: [],
  });
  const withReprint = (p: PartyBooking) =>
    renderHook((props: { party: PartyBooking; surface: 'till' | 'fnb'; mayReprint: boolean }) => PartyArrivals(props), {
      party: p,
      surface: 'till',
      mayReprint: true,
    });

  afterEach(() => {
    till.locked = false;
    vi.useRealTimers();
  });

  const printer = {
    deviceId: '0190a0a0-0000-7000-8000-0000000d1231',
    label: 'ZZ TEST kids band printer',
    role: 'kids_band',
    kind: 'printer',
    reachability: 'reachable',
    paperStatus: 'unknown',
    lastError: null,
    lastSeenAt: null,
    queued: 0,
    family: 'band',
    confirms: false,
  };
  const panelJob = (over: Record<string, unknown> = {}) => ({
    ...bandJob,
    deviceId: printer.deviceId,
    attempts: 1,
    startedAt: null,
    dispatch: 'taken',
    ...over,
  });
  const lineState = (r: { result: { current: unknown } }) => words(byTestId(r.result.current, 'party-arrivals-last-band-state'));

  it('SCRUM-1231: the band’s line reads again while it waits and turns to Printed by itself', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let station = { printers: [printer], jobs: [panelJob()] };
    getMock.mockImplementation(async (path: string) =>
      path === `/stations/${TILL}/printing` ? station : { arrivals: view() },
    );
    const r = withReprint(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(lineState(r)).toBe('sent to the printer');
    station = { printers: [printer], jobs: [panelJob({ status: 'printed' })] };
    vi.advanceTimersByTime(4_000);
    await settle();
    expect(lineState(r)).toBe('Printed');
    expect(words(byTestId(r.result.current, 'party-arrivals-last-band'))).not.toContain('not confirmed');
    // Nothing waits: no more reads.
    const reads = getMock.mock.calls.filter(([path]) => path === `/stations/${TILL}/printing`).length;
    vi.advanceTimersByTime(12_000);
    await settle();
    expect(getMock.mock.calls.filter(([path]) => path === `/stations/${TILL}/printing`).length).toBe(reads);
  });

  it('SCRUM-1231: a band the printer went silent after still reads Sent, not confirmed', async () => {
    getMock.mockImplementation(async (path: string) =>
      path === `/stations/${TILL}/printing`
        ? { printers: [printer], jobs: [panelJob({ status: 'failed', errorCode: 'PRINTER_SILENT_AFTER_JOB' })] }
        : { arrivals: view() },
    );
    const r = withReprint(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(lineState(r)).toBe('Sent, not confirmed — the printer stopped answering after it — check it came out');
  });

  it('SCRUM-1231: after Print again the line follows the copy: sent again, then Printed again', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const copyId = '0190a0a0-0000-7000-8000-0000000f1231';
    let station = { printers: [printer], jobs: [panelJob({ status: 'printed' })] };
    getMock.mockImplementation(async (path: string) =>
      path === `/stations/${TILL}/printing` ? station : { arrivals: view() },
    );
    const r = withReprint(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(lineState(r)).toBe('Printed');
    // The guard reads the printer first (nothing to ask); the copy is on the station's read once sent.
    postMock.mockImplementationOnce(async () => {
      station = { printers: [printer], jobs: [panelJob({ status: 'printed' }), panelJob({ id: copyId, reprintOf: bandJob.id })] };
      return { printJob: { ...bandJob, id: copyId, reprintOf: bandJob.id }, commandId: 'c', actionId: 'a' };
    });
    (byTestId(r.result.current, 'party-arrivals-print-again')!.props.onClick as () => void)();
    await settle();
    expect(lineState(r)).toBe('sent to the printer again');
    station = {
      printers: [printer],
      jobs: [panelJob({ status: 'printed' }), panelJob({ id: copyId, reprintOf: bandJob.id, status: 'printed' })],
    };
    vi.advanceTimersByTime(4_000);
    await settle();
    expect(lineState(r)).toBe('Printed again');
  });

  it('SCRUM-1231: a locked till does not read the band’s printing', async () => {
    till.locked = true;
    getMock.mockImplementation(async (path: string) =>
      path === `/stations/${TILL}/printing` ? { printers: [printer], jobs: [panelJob()] } : { arrivals: view() },
    );
    const r = withReprint(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(getMock.mock.calls.filter(([path]) => path === `/stations/${TILL}/printing`)).toHaveLength(0);
    expect(lineState(r)).toBe('sent to the printer');
  });

  it('says the band was sent to the printer, and "Print again" sends its job again', async () => {
    getMock.mockImplementation(async (path: string) =>
      path === `/stations/${TILL}/printing` ? { printers: [], jobs: [] } : { arrivals: view() },
    );
    const r = withReprint(party());
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-print-again')).toBeNull();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(words(byTestId(r.result.current, 'party-arrivals-last-band'))).toContain('Guest 8 · sent to the printer');
    expect(words(byTestId(r.result.current, 'party-arrivals-last-band'))).not.toContain('not confirmed');
    expect(words(byTestId(r.result.current, 'party-arrivals-print-again'))).toBe('Band did not come out? Print again');
    postMock.mockResolvedValueOnce({ printJob: { ...bandJob, id: 'copy' }, commandId: 'c', actionId: 'a' });
    (byTestId(r.result.current, 'party-arrivals-print-again')!.props.onClick as () => void)();
    await settle();
    expect(postMock).toHaveBeenLastCalledWith(
      `/print-jobs/${bandJob.id}/reprint`,
      { reason: expect.stringContaining('Band did not come out') },
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
    expect(vi.mocked(toast)).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Kids band sent to the printer again — Guest 8' }),
    );
  });

  it('a band discarded since its press is not offered "Print again"', async () => {
    const r = withReprint(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-print-again')).not.toBeNull();
    getMock.mockResolvedValue({
      arrivals: view({ kidsArrived: 8 }),
      bands: [
        {
          id: '0190a0a0-0000-7000-8000-0000000b1208',
          kind: 'kid',
          shortCode: 'T1-ABC123',
          guestName: 'Guest 8',
          status: 'revoked',
          createdAt: '2026-12-09T12:00:00.000Z',
          discarded: null,
        },
      ],
    });
    const list = [...walk(r.result.current)].find((el) => el.type === PartyArrivalBands);
    (list!.props.onChange as () => void)();
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-last-band')).toBeNull();
  });

  it('a band that went to no printer offers no "Print again"; without the permission there is none', async () => {
    const r = withReprint(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([{ ...bandJob, status: 'skipped' }]));
    (byTestId(r.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(byTestId(r.result.current, 'party-arrivals-last-band')).toBeNull();

    const plain = block(party());
    await settle();
    postMock.mockResolvedValueOnce(issued([bandJob]));
    (byTestId(plain.result.current, 'party-arrivals-issue-kid')!.props.onClick as () => void)();
    await settle();
    expect(byTestId(plain.result.current, 'party-arrivals-last-band')).not.toBeNull();
    expect(byTestId(plain.result.current, 'party-arrivals-print-again')).toBeNull();
  });
});
