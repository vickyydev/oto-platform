import { describe, expect, it } from 'vitest';
import { priceCartLine, type TicketCampaign } from '@oto/shared';
import { buildCartPayload, localQuote, type CartIdentity } from '@/api/sales';
import { BANDS_TO_ISSUE_LABEL, bandsToIssue, type ApiSaleDetail, type ApiSaleLine } from '@/api/history';
import { buildGroupLine, isGroupLine } from '@/lib/campaigns';
import { packagePricingShape, pricingContext } from '@/lib/cartWire';
import { computeLineBreakdown, computeLineTotal } from '@/lib/pricing';
import { salePrintCounts, salePrintGroups } from '@/lib/salePrintStatus';
import type { TicketType } from '@/types';

/**
 * SCRUM-1203 — A GROUP ADMISSION'S WRISTBANDS AT THE TILL. The group screen
 * takes the accompanying adults, included at ฿0 and priced by the same rule
 * the platform applies; History offers "Print wristbands" on a ticket sale that
 * has none of its bands yet; the payment confirmation reads one row per kind of
 * band however many there are. Every name and figure here is invented.
 */

const campaign = (over: Partial<TicketCampaign> & { name: string }): TicketCampaign => ({
  mode: 'standard', validFrom: null, validUntil: null, voucherRequired: false, fixedTier: null, goldenOption: null, ...over,
});
const school: TicketType = {
  id: 't-school', name: 'ZZ TEST School Admission', durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 250, weekend: 250 }, thai: { weekday: 250, weekend: 250 } },
  // A rule of its own that would charge adults: a group line never reads it.
  adultRules: { tourist: { kind: 'set_price', price: { weekday: 400, weekend: 400 } } },
  campaign: campaign({ name: 'ZZ TEST School Admission Ticket', mode: 'group' }),
};
const regular: TicketType = {
  id: 't-regular', name: 'ZZ TEST Full Day', durationLabel: 'Full Day', hours: 8,
  prices: { tourist: { weekday: 500, weekend: 500 } },
};
const identity: CartIdentity = {
  branchId: 'b-zz', stationId: 's-zz', tier: 'tourist', accountId: 'account-zz', accountName: 'ZZ TEST Reception',
};

describe('a group line with accompanying adults', () => {
  it('is 12 children × price with 2 adults at ฿0, on every recompute the till makes', () => {
    const line = buildGroupLine(school, 12, 'g1', false, 2);
    expect(line).toMatchObject({ kids: 12, adults: 2, lineTotal: 12 * 250 });
    expect(isGroupLine(line)).toBe(true);
    // A rate change, or an edit on the order panel, prices it the same way.
    expect(computeLineTotal({ ...line, tier: 'thai' })).toBe(12 * 250);
    expect(computeLineTotal({ ...line, adults: 5 })).toBe(12 * 250);
    expect(computeLineBreakdown(line).map((row) => [row.key, row.quantity, row.subtotal])).toEqual([
      ['kids', 12, 12 * 250],
      ['adults-free', 2, 0],
    ]);
    // No adults is still allowed and still the group's price.
    expect(buildGroupLine(school, 12, 'g0')).toMatchObject({ adults: 0, lineTotal: 12 * 250 });
  });

  it('the till sends what the platform charges: the same shared rule, the same figure', () => {
    const line = buildGroupLine(school, 12, 'g1', false, 2);
    const quoted = localQuote([line], [], []).satang!;
    const payload = buildCartPayload([line], [], [], identity, quoted, { mode: 'weekday' });
    expect(payload.lines[0]).toMatchObject({ packageId: 't-school', kids: 12, adults: 2, lineTotalSatang: 12 * 25_000 });
    // The engine the platform prices with, fed the package as the till describes it.
    const engine = priceCartLine(
      {
        id: 'g1', packageId: 't-school', package: packagePricingShape(school), tier: 'tourist',
        kids: 12, adults: 2, socks: 0, addOns: [], lineTotal: 0,
      },
      pricingContext('weekday'),
    );
    expect(engine).toBe(12 * 25_000);
  });

  it('any other ticket still charges its adults as before', () => {
    expect(computeLineTotal({ ticketType: regular, tier: 'tourist', kids: 1, adults: 2, socks: 0, addOns: [] }))
      .toBe(3 * 500);
    expect(packagePricingShape(regular).adultRules).toBeNull();
  });
});

describe('History: Print wristbands', () => {
  const line = (over: Partial<ApiSaleLine>): ApiSaleLine => ({
    id: 'l1', lineNo: 1, cartLineId: 'c1', kind: 'kids', componentKey: 'kids', ticketPackageId: 't-school', label: 'Kids',
    revenueCategory: 'tickets', taxableCategory: 'tickets', quantity: 12, unitSatang: 25_000, baseSatang: 300_000,
    discountSatang: 0, netSatang: 280_374, serviceChargeSatang: 0, taxSatang: 19_626, taxMode: 'inclusive', taxRateBp: 700,
    taxName: 'VAT', grossSatang: 300_000, customerTier: 'tourist', kidCount: 12, adultCount: 2, freeAdultCount: 2,
    stayHours: 8, stayDurationLabel: 'Full Day', ...over,
  });
  const groupSale: Pick<ApiSaleDetail, 'lines' | 'bands'> = {
    lines: [line({}), line({ id: 'l2', lineNo: 2, kind: 'adults_free', componentKey: 'adults-free', quantity: 2, grossSatang: 0 })],
    bands: [],
  };

  it('a paid ticket sale with none of its bands offers to issue the children’s and the adults’ bands', () => {
    expect(bandsToIssue(groupSale, 'finalised')).toEqual(['kids_bands', 'adult_bands']);
    expect(bandsToIssue(groupSale, 'finalised').map((kind) => BANDS_TO_ISSUE_LABEL[kind])).toEqual(['Child wristbands', 'Adult wristbands']);
    expect(bandsToIssue({ ...groupSale, lines: [line({})] }, 'finalised')).toEqual(['kids_bands']);
  });

  it('once the sale has its bands it only reprints, and a refunded or voided sale is offered nothing', () => {
    const banded = { ...groupSale, bands: [{ id: 'b1', kind: 'kid' }] } as unknown as Pick<ApiSaleDetail, 'lines' | 'bands'>;
    expect(bandsToIssue(banded, 'finalised')).toEqual([]);
    expect(bandsToIssue(groupSale, 'refunded')).toEqual([]);
    expect(bandsToIssue(groupSale, 'voided')).toEqual([]);
  });

  it('a drop-off child’s band is issued at check-in, not here; an F&B sale has none', () => {
    const dropOff = { lines: [line({ doorChoice: { service: 'drop_off' } })], bands: [] };
    expect(bandsToIssue(dropOff, 'finalised')).toEqual([]);
    const fnb = { lines: [line({ kind: 'fnb_item', ticketPackageId: null })], bands: [] };
    expect(bandsToIssue(fnb, 'finalised')).toEqual([]);
  });
});

describe('the payment confirmation for a large group', () => {
  it('40 children’s bands read as one row with one count, not forty', () => {
    const bandIds = Array.from({ length: 40 }, (_, i) => `band-${i}`);
    const now = Date.now();
    const jobs = bandIds.map((id, i) => ({
      id: `job-${i}`, deviceId: 'dev-kids', role: 'kids_band', kind: 'kids_wristband' as const,
      status: i < 30 ? 'printed' : 'queued', errorCode: null, errorMessage: null,
      queuedAt: new Date(now - 60_000).toISOString(), dispatch: (i < 30 ? 'taken' : 'not_taken') as 'taken' | 'not_taken',
      subjectType: 'band', subjectId: id,
    }));
    const groups = salePrintGroups({
      saleId: 'sale-zz', kidBandIds: bandIds, adultBandIds: [], knownJobIds: new Set(), jobs,
      printers: [{ deviceId: 'dev-kids', label: 'ZZ TEST kids band printer', role: 'kids_band', reachability: 'reachable', paperStatus: 'ok', lastError: null, family: 'band', confirms: false }],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ kind: 'kids_bands', label: 'Child bands', items: 40 });
    // SCRUM-1231 — the bands the box reported printed are Printed.
    expect(salePrintCounts(groups[0]!)).toBe('10 waiting · 30 printed');
  });
});
