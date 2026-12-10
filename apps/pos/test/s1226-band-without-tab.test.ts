import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOX_WALLET_REFUSALS, BRIDGE_CHECKIN_INTENTS, BRIDGE_WALLET_INTENTS, type PartyBandAnswer } from '@oto/shared';
import { api, ApiError, NetworkError } from '@/api/client';
import { bridgeApi } from '@/api/bridge';
import * as catalogBridge from '@/api/catalogBridge';
import { currentLane, noteLaneFailure, setLaneStation } from '@/lib/lane';
import {
  BAND_NOT_CHECKED_ON_BOX,
  loadScannedTab,
  loadTabOrPartyBand,
  plainBandTab,
} from '@/components/fnb/ScanWristband';
import { partyBandTab } from '@/components/fnb/PartyOrderBanner';

/**
 * SCRUM-1226 — A WRISTBAND WITH NO TAB STILL TAKES AN ORDER.
 *
 * A plain ticket wristband carries no wallet and no stay, so the F&B counter
 * said "No tab found" and nobody wearing one could order. The park's band
 * records (`GET /sales/band-holder`) now open it as its own tab, ฿0 credit,
 * paid the normal ways. On the box lane a band the box cannot name opens the
 * same way with one line saying it could not be checked. A code that is no
 * wristband keeps its refusal, with a button to go on as a guest.
 */

const BRANCH = '01a0fbf8-25d9-7800-be56-0000000000b1';
const BAND = '01a0fbf8-25d9-7800-be56-0000000000c1';

type Holder = { found: false; ambiguous: boolean } | Record<string, unknown>;
const holder = (over: Record<string, unknown> = {}): Holder => ({
  found: true, kind: 'adult', status: 'active', name: null, photoFileId: null, timed: true, entryAt: null,
  bandId: BAND, saleId: '01a0fbf8-25d9-7800-be56-0000000000d1', validUntil: null, exitGraceUntil: null,
  shortCode: 'T1-ABC123', discarded: null, ...over,
});

/** The platform as the counter meets it: no tab, then (maybe) a party, then the band records. */
function platform(answers: { party?: PartyBandAnswer; holder: Holder | Error }) {
  return vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url.startsWith('/wallets/scan')) throw new ApiError(404, 'WALLET_NOT_FOUND', 'No wallet');
    if (url.startsWith('/parties/band')) return answers.party ?? { status: 'not_party' };
    if (url.startsWith('/sales/band-holder')) {
      if (answers.holder instanceof Error) throw answers.holder;
      return answers.holder;
    }
    // The band's family (owner's answer of 11 December): none known here.
    if (url.startsWith('/wallets/band-family')) return { found: true, memberId: null, child: null };
    throw new Error(`unexpected ${url}`);
  });
}
const paths = (get: ReturnType<typeof platform>) => get.mock.calls.map((c) => String(c[0]).split('?')[0]);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(catalogBridge, 'apiBranchIdForSlug').mockReturnValue(BRANCH);
});
afterEach(() => {
  vi.restoreAllMocks();
  setLaneStation(null);
});

describe('online: a plain wristband opens its own tab with no credit', () => {
  it('the phone F&B (no party look-up): the band records name it, ฿0, worded as a party band is', async () => {
    const get = platform({ holder: holder() });
    const found = await loadTabOrPartyBand('T1-ABC123');
    expect(found.error).toBeNull();
    expect(found.wristband).toEqual({ id: BAND, code: 'T1-ABC123', customerNickname: 'Adult · T1-ABC123', creditBalanceTHB: 0, gateAccess: false });
    expect(paths(get)).toEqual(['/wallets/scan', '/sales/band-holder', '/wallets/band-family']);
    const asked = new URL(`http://x${String(get.mock.calls[1]![0])}`).searchParams;
    expect(asked.get('band')).toBe('T1-ABC123');
    expect(asked.get('branchId')).toBe(BRANCH);
  });

  it('the shop: the party is asked first, then the band records; the holder’s name is used when recorded', async () => {
    const get = platform({ holder: holder({ kind: 'kid', name: 'ZZ TEST Child' }) });
    const found = await loadTabOrPartyBand('T1-ABC123', (code) => partyBandTab(BRANCH, code));
    expect(found.wristband).toMatchObject({ id: BAND, customerNickname: 'ZZ TEST Child · T1-ABC123', creditBalanceTHB: 0 });
    expect(paths(get)).toEqual(['/wallets/scan', '/parties/band', '/sales/band-holder', '/wallets/band-family']);
  });

  it('a party band still opens as the party’s, and the band records are not asked', async () => {
    const party: PartyBandAnswer = {
      status: 'party',
      band: { id: BAND, kind: 'adult', label: 'Adult · T1-ABC123' },
      party: { eventId: '01a0fbf8-25d9-7800-be56-0000000000e1', title: 'ZZ TEST party', bookingNumber: 'B-4001', date: '2099-07-13',
        startTime: '14:00', endTime: '16:00', guestOrdersPaidBy: 'host_pays', payer: 'host' },
    };
    const get = platform({ party, holder: holder() });
    const found = await loadTabOrPartyBand('T1-ABC123', (code) => partyBandTab(BRANCH, code));
    expect(found.wristband).toMatchObject({ id: BAND, customerNickname: 'Adult · T1-ABC123' });
    expect(paths(get)).toEqual(['/wallets/scan', '/parties/band']);
  });

  it('the F&B station’s form leaves the party and the band records to the station (asked there, in that order)', async () => {
    const get = platform({ holder: holder() });
    expect(await loadTabOrPartyBand('T1-ABC123', undefined, false)).toEqual({ wristband: null, error: null });
    expect(paths(get)).toEqual(['/wallets/scan']);
  });

  it('a code no wristband of this park carries opens nothing, so the station refuses it', async () => {
    platform({ holder: { found: false, ambiguous: false } });
    expect(await loadTabOrPartyBand('ZZ-NOT-A-BAND-9')).toEqual({ wristband: null, error: null });
  });

  it('a band-records read that fails is read as no band, never as a tab with credit', async () => {
    platform({ holder: new ApiError(500, 'INTERNAL', 'boom') });
    expect(await plainBandTab(BRANCH, 'T1-ABC123')).toBeNull();
    expect(await plainBandTab(null, 'T1-ABC123')).toBeNull();
  });
});

// --- The box lane ---------------------------------------------------------------------

const noStay = { stay: null, cacheAppliedAt: '2026-12-10T10:00:00.000Z' };
const notOnBox = () => new ApiError(404, BOX_WALLET_REFUSALS.unknown.code, BOX_WALLET_REFUSALS.unknown.message);
/** A full signed band code of the right shape: prefix, 27 body characters, a dot, 12 signature characters. */
const SIGNED = `T1${'2'.repeat(21)}7KMQ4X.${'2'.repeat(12)}`;

function onBoxLane(): void {
  setLaneStation('station-1');
  noteLaneFailure(new NetworkError('offline'));
  expect(currentLane()).toBe('box');
}

describe('the box lane: a band the box cannot name still takes an order', () => {
  it('no stay and no wallet copy: its own tab, ฿0, and one line saying it could not be checked', async () => {
    onBoxLane();
    const get = vi.spyOn(api, 'get');
    const intent = vi.spyOn(bridgeApi, 'intent')
      .mockResolvedValueOnce({ document: {} as never, result: noStay })
      .mockRejectedValueOnce(notOnBox());
    const found = await loadScannedTab('T1-7KMQ4X');
    expect(get).not.toHaveBeenCalled();
    expect(intent).toHaveBeenCalledWith('station-1', BRIDGE_CHECKIN_INTENTS.bandFood, { key: 'T1-7KMQ4X' });
    expect(intent).toHaveBeenCalledWith('station-1', BRIDGE_WALLET_INTENTS.lookup, { key: 'T1-7KMQ4X' });
    expect(found).toEqual({
      wristband: { id: 'T1-7KMQ4X', code: 'T1-7KMQ4X', customerNickname: 'Wristband · T1-7KMQ4X', creditBalanceTHB: 0, gateAccess: false,
        creditNote: BAND_NOT_CHECKED_ON_BOX },
      error: null,
    });
  });

  it('the band’s QR is named by the short code printed under it', async () => {
    onBoxLane();
    vi.spyOn(bridgeApi, 'intent')
      .mockResolvedValueOnce({ document: {} as never, result: noStay })
      .mockRejectedValueOnce(notOnBox());
    const found = await loadScannedTab(SIGNED);
    expect(found.wristband).toMatchObject({ code: SIGNED, customerNickname: 'Wristband · T1-7KMQ4X', creditBalanceTHB: 0 });
  });

  it('a box that does not answer at all: the band still opens, ฿0, with the same line', async () => {
    onBoxLane();
    vi.spyOn(bridgeApi, 'intent').mockRejectedValue(new NetworkError('box unreachable'));
    const found = await loadScannedTab('T1-7KMQ4X');
    expect(found).toEqual({ wristband: expect.objectContaining({ creditBalanceTHB: 0, creditNote: BAND_NOT_CHECKED_ON_BOX }), error: null });
  });

  it('a credit refusal of the box (snapshot too old) keeps the box’s own words on the band', async () => {
    onBoxLane();
    vi.spyOn(bridgeApi, 'intent')
      .mockResolvedValueOnce({ document: {} as never, result: noStay })
      .mockRejectedValueOnce(new ApiError(409, BOX_WALLET_REFUSALS.stale.code, BOX_WALLET_REFUSALS.stale.message));
    const found = await loadScannedTab('T1-7KMQ4X');
    expect(found.wristband).toMatchObject({ creditBalanceTHB: 0, creditNote: BOX_WALLET_REFUSALS.stale.message });
  });

  it('a key of no wristband’s shape is still refused in the box’s words', async () => {
    onBoxLane();
    vi.spyOn(bridgeApi, 'intent')
      .mockResolvedValueOnce({ document: {} as never, result: noStay })
      .mockRejectedValueOnce(notOnBox());
    expect(await loadScannedTab('QR-NOTONTHEBOXATALL000')).toEqual({ wristband: null, error: BOX_WALLET_REFUSALS.unknown.message });
  });
});

// --- The stations ---------------------------------------------------------------------

describe('every F&B entry point is wired to it, and an unknown code is never a dead end', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const read = (...p: string[]) => readFileSync(join(here, '..', 'src', ...p), 'utf8');
  const station = read('pages', 'OrderStation.tsx');
  const scan = read('components', 'fnb', 'ScanWristband.tsx');

  it('the F&B station (reception till and order station) asks the party, then the band records, then refuses with a guest button', () => {
    const party = station.indexOf('await partyBandOf(partyBranchId, code)');
    const plain = station.indexOf('await plainBandTab(partyBranchId, code)');
    const refusal = station.indexOf('title: noTabFoundTitle(code)');
    expect(party).toBeGreaterThan(-1);
    expect(plain).toBeGreaterThan(party);
    expect(refusal).toBeGreaterThan(plain);
    expect(station.slice(refusal, refusal + 500)).toContain('<ToastAction altText="Continue as guest"');
  });

  it('the shared scan form (shop, phone F&B) asks the band records itself and shows the guest button under a refusal', () => {
    expect(scan).toContain('await loadTabOrPartyBand(value, onUnknownCode ? undefined : findPartyBand, !onUnknownCode)');
    expect(scan).toContain('{error && !looking && onGuest && (');
    expect(scan).toContain('data-testid="unknown-code-guest"');
  });
});
