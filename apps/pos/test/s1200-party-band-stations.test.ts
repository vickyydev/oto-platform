import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BandStayView, PartyBandAnswer } from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { loadTabOrPartyBand } from '@/components/fnb/ScanWristband';
import { partyBandTab, usePartyOrder } from '@/components/fnb/PartyOrderBanner';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1200 — A PARTY WRISTBAND AT THE FOOD STATION AND AT THE SHOP.
 *
 * A band printed when a party was settled carries no tab: the counter scan
 * finds no wallet and no stay, and the platform's `GET /parties/band` names its
 * party. At the shop that code now opens as a party band (it said "No tab
 * found" before); the shop's order is always the guest's own paid sale, linked
 * to the party, because a charge on the party bill moves no stock. A band with
 * a tab opens its tab exactly as before, at both stations.
 */

// The hooks run on the harness (support/hooks.ts); the components these
// modules define at load (`forwardRef`) keep React's own.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  ...(await import('./support/hooks')),
}));

const BRANCH = '01a0fbf8-25d9-7800-be56-0000000000b1';
const BAND = '01a0fbf8-25d9-7800-be56-0000000000c1';

const settlementBand: Extract<PartyBandAnswer, { status: 'party' }> = {
  status: 'party',
  band: { id: BAND, kind: 'adult', label: 'Adult · T1-ABC123' },
  party: {
    eventId: '01a0fbf8-25d9-7800-be56-0000000000e1',
    title: 'ZZ TEST party',
    bookingNumber: 'B-4001',
    date: '2099-07-13',
    startTime: '14:00',
    endTime: '16:00',
    guestOrdersPaidBy: 'host_pays',
    payer: 'host',
  },
};

/** The platform as the counter meets it: the band's tab, then its party. */
function platform(answers: { tab: unknown | 'none'; party: PartyBandAnswer }) {
  return vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url.startsWith('/wallets/scan')) {
      if (answers.tab === 'none') throw new ApiError(404, 'WALLET_NOT_FOUND', 'No wallet');
      return answers.tab;
    }
    if (url.startsWith('/parties/band')) return answers.party;
    throw new Error(`unexpected ${url}`);
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a settlement band scanned at the shop opens as its party band', () => {
  it('no tab knows it, and the party look-up opens it with no credit, named by its label', async () => {
    const get = platform({ tab: 'none', party: settlementBand });
    const found = await loadTabOrPartyBand('T1-ABC123', (code) => partyBandTab(BRANCH, code));
    expect(found.error).toBeNull();
    expect(found.wristband).toMatchObject({ id: BAND, code: 'T1-ABC123', customerNickname: 'Adult · T1-ABC123', creditBalanceTHB: 0 });
    expect(get.mock.calls.map((c) => String(c[0]).split('?')[0])).toEqual(['/wallets/scan', '/parties/band']);
  });

  it('a code that is no party band still opens nothing, so the inline "No tab found" stays as it was', async () => {
    platform({ tab: 'none', party: { status: 'not_party' } });
    const found = await loadTabOrPartyBand('T1-ZZZ999', (code) => partyBandTab(BRANCH, code));
    expect(found).toEqual({ wristband: null, error: null });
  });

  it('an ordinary wristband with a tab opens its tab as before, and the party is never asked there', async () => {
    // A child's stay at the park: the tab the counter opens for that band.
    const stay: BandStayView = {
      checkinId: '01a0fbf8-25d9-7800-be56-0000000000d1',
      branchId: BRANCH,
      childName: 'ZZ TEST Child',
      allergiesMedical: null,
      foodRestrictions: null,
      mayOrderFood: true,
      foodProvision: null,
    };
    const asked = platform({ tab: { wallet: null, ledger: [], stay }, party: settlementBand });
    const found = await loadTabOrPartyBand('T1-AAA111', (code) => partyBandTab(BRANCH, code));
    expect(found.error).toBeNull();
    expect(found.wristband).toMatchObject({ stayId: stay.checkinId });
    expect(found.wristband?.id).not.toBe(BAND);
    expect(asked.mock.calls.map((c) => String(c[0]).split('?')[0])).toEqual(['/wallets/scan']);
  });
});

describe('who pays at each station for a settlement band', () => {
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };

  it('the food station: the host answer is the default and the order goes on the party bill', async () => {
    platform({ tab: 'none', party: settlementBand });
    const food = renderHook(() => usePartyOrder(BRANCH, 'T1-ABC123'));
    await settle();
    food.rerender(undefined);
    expect(food.result.current.party?.band.id).toBe(BAND);
    expect(food.result.current.payer).toBe('host');
    expect(food.result.current.chargesToParty).toBe(true);
    expect(food.result.current.hostPaysHere).toBe(true);
  });

  it('the shop: the guest pays here whatever the host answered, and nothing goes on the party bill', async () => {
    platform({ tab: 'none', party: settlementBand });
    const shop = renderHook(() => usePartyOrder(BRANCH, 'T1-ABC123', { hostPays: false }));
    await settle();
    shop.rerender(undefined);
    expect(shop.result.current.party?.band.id).toBe(BAND);
    expect(shop.result.current.payer).toBe('guest');
    expect(shop.result.current.chargesToParty).toBe(false);
    expect(shop.result.current.hostPaysHere).toBe(false);
  });

  it('a band of no party changes nothing at either station', async () => {
    platform({ tab: 'none', party: { status: 'not_party' } });
    const shop = renderHook(() => usePartyOrder(BRANCH, 'T1-ZZZ999', { hostPays: false }));
    const food = renderHook(() => usePartyOrder(BRANCH, 'T1-ZZZ999'));
    await settle();
    shop.rerender(undefined);
    food.rerender(undefined);
    for (const s of [shop, food]) {
      expect(s.result.current.party).toBeNull();
      expect(s.result.current.chargesToParty).toBe(false);
    }
  });
});

describe('the shop station is wired to it', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const shop = readFileSync(join(here, '..', 'src', 'pages', 'MerchStation.tsx'), 'utf8');

  it('asks a code no tab knows about its party, and shows the banner with no host-pays switch', () => {
    expect(shop).toContain("usePartyOrder(partyBranchId, wristband?.code ?? null, { hostPays: false })");
    expect(shop).toContain('findPartyBand={findPartyBand}');
    expect(shop).toContain('<PartyOrderBanner state={partyOrder} />');
    // The shop never charges the party bill.
    expect(shop).not.toContain('chargeOrderToParty');
  });

  it('links the paid shop sale under the party, once, with one retry', () => {
    expect(shop).toContain("if (guestOf && partyOrder.payer === 'guest' && partyBranchId)");
    expect(shop.match(/linkGuestOrderToParty\(link\)/g)).toHaveLength(2);
  });
});
