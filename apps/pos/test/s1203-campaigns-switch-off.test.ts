import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketCampaign } from '@oto/shared';
import type { ApiBranch, ApiTicketPackage } from '@/api/platform';
import { getCatalogSnapshot, getTicketTypes } from '@/store/catalogStore';
import { groupCampaigns } from '@/lib/campaigns';

/**
 * SCRUM-1203 — A CAMPAIGN SWITCHED OFF IN THE CONSOLE LEAVES THE TILL'S LIST AT
 * ONCE: the Campaigns list re-reads the branch's tickets as it opens, so a
 * ticket switched off (or past its last day) is gone without a new sign-in. A
 * failed read keeps what the till holds. Every name here is invented test data.
 */

const packages = vi.fn();
vi.mock('@/api/platform', () => ({
  catalogApi: { packages: (...args: unknown[]) => packages(...args) },
  branchesApi: { list: vi.fn() },
}));

const { reloadTicketTypesFromApi, restorePreparedCatalog } = await import('@/api/catalogBridge');

const campaign = (name: string): TicketCampaign => ({
  name, mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null,
});
const pkg = (id: string, name: string, c: TicketCampaign | null): ApiTicketPackage => ({
  id, name, description: null, durationLabel: '2 Hours', hours: 2,
  prices: { tourist: { weekday: 50000, weekend: 50000 } }, tierPricing: null, adultRules: null, freebies: null,
  creditRule: null, gateAccess: true, translations: null, active: true, campaign: c,
});

const BRANCH = { id: 'b-zz-test', code: 'zz-test-park', name: 'ZZ TEST Park', timezone: 'Asia/Bangkok', businessDayStart: '00:00', archived: false } as unknown as ApiBranch;

beforeEach(() => {
  packages.mockReset();
  const { branches: _b, ...catalog } = getCatalogSnapshot();
  restorePreparedCatalog({ branch: BRANCH, catalog });
});

describe('the Campaigns list reads the tickets as it opens', () => {
  it('a campaign switched off since sign-in is gone from the list; the regular tickets stay', async () => {
    packages.mockResolvedValueOnce({ packages: [pkg('p-reg', 'ZZ TEST 2 Hours', null), pkg('p-emi', 'ZZ TEST Emirates 2 Hours', campaign('ZZ TEST Emirates'))] });
    expect(await reloadTicketTypesFromApi('zz-test-park')).toBe(true);
    expect(groupCampaigns(getTicketTypes(), '2026-12-09').map((g) => g.name)).toEqual(['ZZ TEST Emirates']);

    // The Console switched the Emirates ticket off: the till's catalogue read no longer lists it.
    packages.mockResolvedValueOnce({ packages: [pkg('p-reg', 'ZZ TEST 2 Hours', null)] });
    expect(await reloadTicketTypesFromApi('zz-test-park')).toBe(true);
    expect(packages).toHaveBeenLastCalledWith('b-zz-test');
    expect(groupCampaigns(getTicketTypes(), '2026-12-09')).toEqual([]);
    expect(getTicketTypes().map((t) => t.id)).toEqual(['p-reg']);
  });

  it('a failed read keeps the tickets the till holds', async () => {
    packages.mockResolvedValueOnce({ packages: [pkg('p-emi', 'ZZ TEST Emirates 2 Hours', campaign('ZZ TEST Emirates'))] });
    await reloadTicketTypesFromApi('zz-test-park');
    packages.mockRejectedValueOnce(new Error('offline'));
    expect(await reloadTicketTypesFromApi('zz-test-park')).toBe(false);
    expect(getTicketTypes().map((t) => t.id)).toEqual(['p-emi']);
    // A branch the till never read is not asked for.
    expect(await reloadTicketTypesFromApi('zz-unknown')).toBe(false);
  });

  it('the voucher tick on the ticket step asks for one voucher per child', () => {
    const step = readFileSync(path.join(import.meta.dirname, '..', 'src', 'components', 'till', 'StepAddTicket.tsx'), 'utf8');
    expect(step).toContain('<CollectedTick label="Voucher collected (one per child)"');
  });

  it('the till opens the Campaigns list through the re-read', () => {
    const till = readFileSync(path.join(import.meta.dirname, '..', 'src', 'pages', 'Till.tsx'), 'utf8');
    // The Campaigns button on Park Admission opens the list through the helper that re-reads the tickets.
    expect(till).toContain('setCampaign(null); openCampaignsDoor(); }');
    expect(till).toMatch(/const openCampaignsDoor = \(\) => \{\s*setDoor\('campaigns'\);\s*void reloadTicketTypesFromApi\(branch\.id\)/);
  });
});
