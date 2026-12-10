import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HeldSale, HeldSalesAnswer, Permission, SaleResumeAnswer } from '@oto/shared';
import { ApiError, NetworkError } from '@/api/client';
import { heldSalesApi } from '@/api/heldSales';
import {
  ANOTHER_SALE_ON_SCREEN,
  BOX_LANE_NO_RESUME,
  NOT_IN_HELD_SALES,
  useHeldSaleDesk,
  type ResumedHold,
} from '@/lib/heldSales';
import { reportSaleHeld } from '@/lib/saleHeldRefusal';
import { renderHook } from './support/hooks';
import { settle } from './support/fixtures';

/**
 * SCRUM-1225 — A MONEY PRESS REFUSED BECAUSE THE SALE IS IN HELD SALES.
 *
 * The platform answers `SALE_HELD`; the till's desk (`useHeldSaleDesk`) opens
 * a window with Resume here and Open Held sales. Resume here takes the sale
 * back through the existing resume (`POST /sales/:id/resume`), lets the
 * screen's own copy go as after a hold, and opens it from the platform on the
 * payment step for the balance. Where it cannot run from this screen it says
 * why and asks nothing. Hook on the harness in place of React; round trips
 * replaced.
 */
vi.mock('react', () => import('./support/hooks'));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/api/heldSales', () => ({
  heldSalesApi: { list: vi.fn(), hold: vi.fn(), resume: vi.fn() },
}));
vi.mock('@/api/history', () => ({ refundSale: vi.fn(), newActionId: () => 'refund-press' }));
vi.mock('@/api/sales', () => ({ salesApi: { voidSale: vi.fn() } }));

const resumeCall = vi.mocked(heldSalesApi.resume);
const listCall = vi.mocked(heldSalesApi.list);

const BRANCH = '0192f000-0000-7000-8000-00000000b001';
const SALE_ID = '0192f000-0000-7000-8000-00000000d201';
const OTHER_SALE = '0192f000-0000-7000-8000-00000000d202';
const HOLD_ID = '0192f000-0000-7000-8000-00000000e201';
const HELD_WORDS = `This sale is parked in Held sales under ZZ TEST Khun Ben — resume it from Held sales on this till to take payment.`;

const refused = () => new ApiError(409, 'SALE_HELD', HELD_WORDS, { holdId: HOLD_ID, kind: 'part_paid' });

const heldSale = (over: Partial<HeldSale> = {}): HeldSale => ({
  holdId: HOLD_ID,
  saleId: SALE_ID,
  branchId: BRANCH,
  kind: 'part_paid',
  label: 'ZZ TEST Khun Ben',
  note: null,
  grossSatang: 55_000,
  paidSatang: 20_000,
  balanceSatang: 35_000,
  businessDate: '2026-12-10',
  heldAt: '2026-12-10T07:05:00.000Z',
  heldBy: { accountId: '0192f000-0000-7000-8000-00000000a002', name: 'ZZ TEST Staff' },
  heldStation: { id: '0192f000-0000-7000-8000-00000000c001', name: 'ZZ TEST Till 1' },
  flaggedAt: null,
  ...over,
});

const listOf = (sales: HeldSale[]): HeldSalesAnswer => ({
  branchId: BRANCH,
  sales,
  counts: {
    held: sales.filter((s) => s.kind === 'held').length,
    partPaid: sales.filter((s) => s.kind === 'part_paid').length,
  },
});

const answer: SaleResumeAnswer = {
  replay: false,
  saleId: SALE_ID,
  stationId: '0192f000-0000-7000-8000-00000000c002',
  kind: 'part_paid',
  label: 'ZZ TEST Khun Ben',
  note: null,
  grossSatang: 55_000,
  paidSatang: 20_000,
  balanceSatang: 35_000,
};

interface Props {
  openResumed?: (saleId: string, fromHold: ResumedHold) => Promise<boolean>;
  holdSaleId?: string | null;
  saleOnScreen?: boolean;
  boxLane?: boolean;
  canTakePayment?: boolean;
  /** Read the list (the not-listed check needs it). */
  enabled?: boolean;
}

const mounted: { unmount: () => void }[] = [];

function mountDesk(initial: Props = {}) {
  const order: string[] = [];
  const onHeld = vi.fn(() => {
    order.push('screen let go');
  });
  const openResumed = vi.fn(async (saleId: string, fromHold: ResumedHold) => {
    order.push('opened');
    return (initial.openResumed ?? (async () => true))(saleId, fromHold);
  });
  const hook = renderHook(
    (props: Props) =>
      useHeldSaleDesk({
        branchId: BRANCH,
        enabled: props.enabled ?? false,
        can: (permission: Permission) => permission !== 'pos:sale:update' || (props.canTakePayment ?? true),
        stationId: '0192f000-0000-7000-8000-00000000c002',
        boxLane: props.boxLane ?? false,
        saleOnScreen: props.saleOnScreen ?? true,
        holdSaleId: props.holdSaleId === undefined ? SALE_ID : props.holdSaleId,
        onHeld,
        openResumed,
      }),
    initial,
  );
  mounted.push(hook);
  return { hook, onHeld, openResumed, order };
}

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  // The desk listens for refusals while it is on screen; each test's goes with it.
  for (const hook of mounted.splice(0)) hook.unmount();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('a money press refused on the sale on screen', () => {
  it('opens the window naming what it is held under, with Resume here open to press', async () => {
    const { hook } = mountDesk();
    expect(hook.result.current.saleHeld).toBeNull();
    reportSaleHeld(SALE_ID, refused());
    await settle();
    const desk = hook.result.current;
    expect(desk.saleHeldOpen).toBe(true);
    expect(desk.saleHeld?.refusal).toMatchObject({ saleId: SALE_ID, holdId: HOLD_ID, kind: 'part_paid', label: 'ZZ TEST Khun Ben' });
    // The sale on screen is the held one: it does not wait for itself.
    expect(desk.saleHeld?.reason).toBeNull();
  });

  it('Resume here takes it back, lets the screen go, then opens it for the balance; the window closes', async () => {
    const { hook, onHeld, openResumed, order } = mountDesk();
    reportSaleHeld(SALE_ID, refused());
    await settle();
    resumeCall.mockResolvedValueOnce(answer);
    await hook.result.current.takeBack();
    await settle();
    expect(resumeCall).toHaveBeenCalledTimes(1);
    expect(resumeCall.mock.calls[0]![0]).toBe(SALE_ID);
    expect(onHeld).toHaveBeenCalledTimes(1);
    expect(openResumed).toHaveBeenCalledWith(SALE_ID, { label: 'ZZ TEST Khun Ben', note: null, paidSatang: 20_000 });
    expect(order).toEqual(['screen let go', 'opened']);
    expect(hook.result.current.saleHeld).toBeNull();
    expect(hook.result.current.saleHeldOpen).toBe(false);
  });

  it('a refusal of Resume here stays in the window in the platform’s words; a lost answer keeps the press', async () => {
    const { hook, onHeld } = mountDesk();
    reportSaleHeld(SALE_ID, refused());
    await settle();
    resumeCall.mockRejectedValueOnce(new NetworkError());
    await hook.result.current.takeBack();
    await settle();
    expect(hook.result.current.saleHeld?.error).toBe(
      'No answer from the platform — press Resume again when the connection is back: it picks up the same sale.',
    );
    expect(onHeld).not.toHaveBeenCalled();
    resumeCall.mockRejectedValueOnce(
      new ApiError(409, 'SALE_HOLD_RESUMED', 'This sale was already taken back to ZZ TEST Till 2 — it is no longer in Held sales.'),
    );
    await hook.result.current.takeBack();
    await settle();
    // The same press both times: a lost answer is asked again, not made twice.
    expect(resumeCall.mock.calls[0]![1]).toBe(resumeCall.mock.calls[1]![1]);
    expect(hook.result.current.saleHeld?.error).toBe(
      'This sale was already taken back to ZZ TEST Till 2 — it is no longer in Held sales.',
    );
    expect(hook.result.current.saleHeldOpen).toBe(true);
  });

  it('Open Held sales takes the window’s place; the payment step’s notice brings it back', async () => {
    const { hook } = mountDesk();
    reportSaleHeld(SALE_ID, refused());
    await settle();
    hook.result.current.openList();
    await settle();
    expect(hook.result.current.listOpen).toBe(true);
    expect(hook.result.current.saleHeldOpen).toBe(false);
    hook.result.current.showSaleHeld();
    await settle();
    expect(hook.result.current.saleHeldOpen).toBe(true);
    expect(hook.result.current.listOpen).toBe(false);
  });

  it('a press refused for anything else opens nothing', async () => {
    const { hook } = mountDesk();
    reportSaleHeld(SALE_ID, new ApiError(409, 'SALE_CLOSED', 'This sale is voided and cannot be finalised'));
    await settle();
    expect(hook.result.current.saleHeld).toBeNull();
    expect(hook.result.current.saleHeldOpen).toBe(false);
  });
});

describe('where Resume here cannot run from this screen, it says why and asks nothing', () => {
  it('another sale is open on the screen', async () => {
    const { hook } = mountDesk({ holdSaleId: OTHER_SALE, saleOnScreen: true });
    reportSaleHeld(SALE_ID, refused());
    await settle();
    expect(hook.result.current.saleHeld?.reason).toBe(ANOTHER_SALE_ON_SCREEN);
    await hook.result.current.takeBack();
    await settle();
    expect(resumeCall).not.toHaveBeenCalled();
    expect(hook.result.current.saleHeld?.error).toBe(ANOTHER_SALE_ON_SCREEN);
  });

  it('the till is on its counter box, or the role cannot take payment', async () => {
    const box = mountDesk({ boxLane: true });
    reportSaleHeld(SALE_ID, refused());
    await settle();
    expect(box.hook.result.current.saleHeld?.reason).toBe(BOX_LANE_NO_RESUME);
    box.hook.unmount();
    const role = mountDesk({ canTakePayment: false });
    reportSaleHeld(SALE_ID, refused());
    await settle();
    expect(role.hook.result.current.saleHeld?.reason).toBe('Your role cannot take payment — ask a manager.');
    await role.hook.result.current.takeBack();
    expect(resumeCall).not.toHaveBeenCalled();
  });

  it('the branch’s list, read again after the refusal, no longer has it (another branch, or resumed or voided elsewhere)', async () => {
    // Each read is a new answer, as each response off the wire is.
    listCall.mockImplementation(async () => listOf([]));
    const { hook } = mountDesk({ enabled: true });
    await settle();
    reportSaleHeld(SALE_ID, refused());
    // Until the list is read again nothing is said: the last read is older than the refusal.
    expect(hook.result.current.saleHeld?.reason).toBeNull();
    await settle();
    expect(listCall.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(hook.result.current.saleHeld?.reason).toBe(NOT_IN_HELD_SALES);
  });

  it('read again and still there: the window has its row and Resume here is open', async () => {
    listCall.mockImplementation(async () => listOf([heldSale()]));
    const { hook } = mountDesk({ enabled: true });
    await settle();
    reportSaleHeld(SALE_ID, refused());
    await settle();
    expect(hook.result.current.saleHeld?.listed?.balanceSatang).toBe(35_000);
    expect(hook.result.current.saleHeld?.reason).toBeNull();
  });
});

describe('the Held sales list’s Resume', () => {
  it('on the held sale that is the one on screen: not told to finish it first, and it opens for the balance', async () => {
    const { hook, onHeld, order } = mountDesk({ holdSaleId: SALE_ID, saleOnScreen: true });
    expect(hook.result.current.actionsFor(heldSale()).resumeReason).toBeNull();
    expect(hook.result.current.actionsFor(heldSale({ saleId: OTHER_SALE })).resumeReason).toBe(
      'Finish or cancel the sale on screen first.',
    );
    hook.result.current.openList();
    await settle();
    resumeCall.mockResolvedValueOnce(answer);
    await hook.result.current.resume(heldSale());
    await settle();
    expect(onHeld).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['screen let go', 'opened']);
    // Landed: the window closes.
    expect(hook.result.current.listOpen).toBe(false);
    expect(hook.result.current.refusal).toBeNull();
  });

  it('on a sale of an empty screen: the screen is not touched', async () => {
    const { hook, onHeld, openResumed } = mountDesk({ holdSaleId: null, saleOnScreen: false });
    resumeCall.mockResolvedValueOnce(answer);
    await hook.result.current.resume(heldSale());
    await settle();
    expect(onHeld).not.toHaveBeenCalled();
    expect(openResumed).toHaveBeenCalledTimes(1);
  });
});
