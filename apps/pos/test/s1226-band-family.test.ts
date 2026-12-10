import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/api/client';
import * as catalogBridge from '@/api/catalogBridge';
import { walletKeyOf } from '@/api/wallet';
import { loadTabOrPartyBand, plainBandTab, withBandFamily } from '@/components/fnb/ScanWristband';
import type { Wristband } from '@/types';

/**
 * SCRUM-1226 — THE FAMILY BEHIND A PLAIN WRISTBAND (owner's answer of
 * 11 December 2026). A ticket wristband with no credit and no stay opens its
 * own F&B order; a kid band issued to a saved child now shows that child's
 * allergy notes on it, and a band of a member's sale names the member on the
 * order, so the prep ticket carries the allergy line a member's order prints,
 * and offers the member's credit, spent by that wallet's own key.
 */

const BRANCH = '01a0fbf8-25d9-7800-be56-0000000000b1';
const BAND = '01a0fbf8-25d9-7800-be56-0000000000c1';
const MEMBER = '01a0fbf8-25d9-7800-be56-0000000000a1';

const holder = {
  found: true, kind: 'kid', status: 'active', name: 'ZZ TEST Child', photoFileId: null, timed: true, entryAt: null,
  bandId: BAND, saleId: '01a0fbf8-25d9-7800-be56-0000000000d1', validUntil: null, exitGraceUntil: null,
  shortCode: 'T1-ABC123', discarded: null,
};

function platform(family: Record<string, unknown> | Error) {
  return vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url.startsWith('/wallets/scan')) throw new ApiError(404, 'WALLET_NOT_FOUND', 'No wallet');
    if (url.startsWith('/sales/band-holder')) return holder;
    if (url.startsWith('/wallets/band-family')) {
      if (family instanceof Error) throw family;
      return family;
    }
    throw new Error(`unexpected ${url}`);
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(catalogBridge, 'apiBranchIdForSlug').mockReturnValue(BRANCH);
});
afterEach(() => vi.restoreAllMocks());

describe("a child's plain wristband carries the child's allergy notes", () => {
  it('the saved child’s allergy / medical line and restriction reach the tab, with the member named', async () => {
    const get = platform({
      found: true, memberId: MEMBER,
      child: { name: 'ZZ TEST Child', allergiesMedical: 'ZZ TEST peanut; ZZ TEST inhaler', foodRestrictions: 'ZZ TEST no nuts' },
    });
    const found = await loadTabOrPartyBand('T1-ABC123');
    expect(found.error).toBeNull();
    expect(found.wristband).toEqual({
      id: BAND, code: 'T1-ABC123', customerNickname: 'ZZ TEST Child · T1-ABC123', creditBalanceTHB: 0, gateAccess: false,
      memberId: MEMBER, holderName: 'ZZ TEST Child',
      allergiesMedical: 'ZZ TEST peanut; ZZ TEST inhaler', foodRestrictions: 'ZZ TEST no nuts',
    });
    const asked = new URL(`http://x${String(get.mock.calls.at(-1)![0])}`);
    expect(asked.pathname).toBe('/wallets/band-family');
    expect(asked.searchParams.get('key')).toBe('T1-ABC123');
    expect(asked.searchParams.get('branchId')).toBe(BRANCH);
  });

  it('a child with no notes shows nothing: no allergy or restriction on the tab', async () => {
    platform({ found: true, memberId: MEMBER, child: { name: 'ZZ TEST Child', allergiesMedical: null, foodRestrictions: null } });
    const tab = await plainBandTab(BRANCH, 'T1-ABC123');
    expect(tab).not.toHaveProperty('allergiesMedical');
    expect(tab).not.toHaveProperty('foodRestrictions');
    expect(tab).toMatchObject({ memberId: MEMBER, creditBalanceTHB: 0 });
  });

  it('a band of no member and no saved child opens exactly as before', async () => {
    platform({ found: true, memberId: null, child: null });
    expect(await plainBandTab(BRANCH, 'T1-ABC123')).toEqual({
      id: BAND, code: 'T1-ABC123', customerNickname: 'ZZ TEST Child · T1-ABC123', creditBalanceTHB: 0, gateAccess: false,
    });
  });

  it('a family read that cannot be made leaves the tab as it was, never refused', async () => {
    platform(new ApiError(403, 'FORBIDDEN', 'no'));
    expect(await plainBandTab(BRANCH, 'T1-ABC123')).toEqual({
      id: BAND, code: 'T1-ABC123', customerNickname: 'ZZ TEST Child · T1-ABC123', creditBalanceTHB: 0, gateAccess: false,
    });
  });

  it('an answer that found no band changes nothing', () => {
    const tab: Wristband = { id: BAND, code: 'T1-ABC123', customerNickname: 'Child · T1-ABC123', creditBalanceTHB: 0, gateAccess: false };
    expect(withBandFamily(tab, { found: false, memberId: null, child: null, credit: null })).toBe(tab);
  });
});

const WALLET = '01a0fbf8-25d9-7800-be56-0000000000e1';
const QR = 'QR-ZZTESTFAMILY0001';
const memberWallet = (over: Record<string, unknown> = {}) => ({
  id: WALLET, branchId: BRANCH, memberId: MEMBER, holderName: 'ZZ TEST Family', status: 'active', balanceSatang: 35_000,
  keys: [{ kind: 'voucher_qr', display: QR }], createdAt: '2026-12-11T03:00:00.000Z', expiresAt: null, lapsedSatang: 0, ...over,
});
const grantEntry = {
  id: '01a0fbf8-25d9-7800-be56-0000000000f1', kind: 'grant', source: 'ticket_sale', amountSatang: 35_000, balanceAfterSatang: 35_000,
  saleId: null, refundId: null, branchId: BRANCH, stationId: null, offline: false, businessDate: '2026-12-11', actorName: null,
  expiresAt: null, at: '2026-12-11T03:00:00.000Z',
};

describe("a plain wristband of a member's sale offers the member's credit", () => {
  it('the member’s wallet is the tab’s credit, with its ledger, spent by the wallet’s own key', async () => {
    platform({ found: true, memberId: MEMBER, child: null, credit: { key: QR, wallet: memberWallet(), ledger: [grantEntry] } });
    const tab = await plainBandTab(BRANCH, 'T1-ABC123');
    expect(tab).toMatchObject({ code: 'T1-ABC123', memberId: MEMBER, creditBalanceTHB: 350, creditKey: QR });
    expect(tab!.ledger).toEqual([{ kind: 'grant', amountTHB: 350, source: 'ticket_sale', at: '2026-12-11T03:00:00.000Z' }]);
    // The confirm press spends the member's wallet, not the band (which keys no wallet).
    expect(walletKeyOf(tab!)).toBe(QR);
  });

  it('credit the counter may not spend now (lapsed, expired) is not offered: ฿0 and the band’s own key', async () => {
    const tab: Wristband = { id: BAND, code: 'T1-ABC123', customerNickname: 'Child · T1-ABC123', creditBalanceTHB: 0, gateAccess: false };
    const lapsed = withBandFamily(tab, { found: true, memberId: MEMBER, child: null,
      credit: { key: QR, wallet: memberWallet({ lapsedSatang: 35_000 }), ledger: [] } } as never);
    expect(lapsed).toMatchObject({ creditBalanceTHB: 0 });
    expect(lapsed).not.toHaveProperty('creditKey');
    const expired = withBandFamily(tab, { found: true, memberId: MEMBER, child: null,
      credit: { key: QR, wallet: memberWallet({ expiresAt: '2000-01-01T00:00:00.000Z' }), ledger: [] } } as never);
    expect(walletKeyOf(expired)).toBe('T1-ABC123');
  });

  it('every other tab spends by what was scanned, as before', () => {
    expect(walletKeyOf({ code: 'T1-ABC123', qrCode: QR })).toBe('T1-ABC123');
    expect(walletKeyOf({ code: '', qrCode: QR })).toBe(QR);
  });
});
