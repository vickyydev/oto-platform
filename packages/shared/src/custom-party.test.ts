import { describe, expect, it } from 'vitest';
import {
  CustomPartyBuildSchema,
  CustomPartyLineSchema,
  CustomPartyLinesChangeBodySchema,
  CUSTOM_PARTY_TOTAL_MAX_SATANG,
  CUSTOM_PARTY_UNIT_MAX_SATANG,
  customPartyUnitPriceProblemOf,
  customPartyAdmissionOf,
  customPartyAdultRuleOf,
  customPartyAdultsIncludedOf,
  customPartyCreditPreviewOf,
  customPartyHasAdmission,
  customPartyKidUnitOf,
  customPartyLineTotalOf,
  customPartyLinesProblemOf,
  customPartyProgrammeExtrasOf,
  customPartyTotalsOf,
  repriceCustomPartyLines,
  type CustomPartyLine,
} from './custom-party';
import { PartyBookingBodySchema, PartyBookingPackageSchema, isCustomPartyPackage } from './party-booking';
import type { PackagePricingShape } from './pricing';

/** A Full Day ticket shaped as the seeded one: Thai frees one adult per kid, the rest at 350 / 500. */
const FULL_DAY: PackagePricingShape = {
  prices: {
    tourist: { weekday: 72000, weekend: 82000 },
    expat: { weekday: 65000, weekend: 75000 },
    thai: { weekday: 55000, weekend: 65000 },
  },
  adultRules: {
    tourist: { kind: 'set_price', price: { weekday: 35000, weekend: 50000 } },
    expat: { kind: 'set_price', price: { weekday: 35000, weekend: 50000 } },
    thai: { kind: 'free_adults', freeAdults: 1, overflow: 'set_price', price: { weekday: 35000, weekend: 50000 } },
  },
};

const ids = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function line(over: Partial<CustomPartyLine> & Pick<CustomPartyLine, 'category'>): CustomPartyLine {
  return {
    id: ids(Math.floor(Math.random() * 1e9)),
    source: { kind: 'typed', ref: null },
    name: 'ZZ TEST line',
    quantity: 1,
    unitSatang: 0,
    priceBasis: 'catalogue',
    catalogueUnitSatang: null,
    totalSatang: 0,
    ...over,
  };
}

function admission(rate: string, mode: 'weekday' | 'weekend', kids: number, adults: number): CustomPartyLine[] {
  const adultRule = customPartyAdultRuleOf(FULL_DAY, rate, mode);
  const kidUnit = customPartyKidUnitOf(FULL_DAY, rate, mode);
  return [
    line({ id: ids(1), category: 'admission', audience: 'kids', source: { kind: 'ticket_package', ref: 'tp-full-day' }, name: 'Full Day Pass', quantity: kids, unitSatang: kidUnit, catalogueUnitSatang: kidUnit }),
    line({ id: ids(2), category: 'admission', audience: 'adults', source: { kind: 'adult_entry', ref: 'tp-full-day' }, name: 'Adult entry', quantity: adults, unitSatang: adultRule.unitSatang, catalogueUnitSatang: adultRule.unitSatang }),
  ];
}

describe('Custom Party prices (CUSTOM_PARTY_CONTRACT §3)', () => {
  it('a Thai Full Day party of 10 kids and 15 adults on a Saturday: 10 adults free, 5 at ฿500', () => {
    const rule = customPartyAdultRuleOf(FULL_DAY, 'thai', 'weekend');
    expect(rule).toEqual({ unitSatang: 50000, freePerKid: 1 });
    const included = customPartyAdultsIncludedOf(10, 15, rule.freePerKid);
    expect(included).toBe(10);
    const lines = admission('thai', 'weekend', 10, 15);
    const totals = customPartyTotalsOf(lines, included);
    expect(totals.lines[0]!.totalSatang).toBe(10 * 65000);
    expect(totals.lines[1]!.totalSatang).toBe(5 * 50000);
    expect(totals.totalSatang).toBe(10 * 65000 + 5 * 50000);
  });

  it('a Tourist party has no free adult: every adult at ฿350 on a weekday', () => {
    const rule = customPartyAdultRuleOf(FULL_DAY, 'tourist', 'weekday');
    expect(rule).toEqual({ unitSatang: 35000, freePerKid: 0 });
    expect(customPartyAdultsIncludedOf(10, 15, rule.freePerKid)).toBe(0);
    const totals = customPartyTotalsOf(admission('tourist', 'weekday', 10, 15), 0);
    expect(totals.totalSatang).toBe(10 * 72000 + 15 * 35000);
  });

  it('free adults never exceed the adults booked', () => {
    expect(customPartyAdultsIncludedOf(10, 3, 1)).toBe(3);
    expect(customPartyAdultsIncludedOf(0, 3, 1)).toBe(0);
  });

  it('a ticket with no adult rule charges the adult the kid price', () => {
    expect(customPartyAdultRuleOf({ prices: FULL_DAY.prices }, 'expat', 'weekday')).toEqual({ unitSatang: 65000, freePerKid: 0 });
  });

  it('a new guest rate re-prices catalogue lines only; agreed and free lines stay', () => {
    const agreed = line({ category: 'programme', source: { kind: 'entertainment_template', ref: 'ent-1' }, name: 'ZZ TEST Magic show', unitSatang: 250000, priceBasis: 'agreed', catalogueUnitSatang: 300000 });
    const free = line({ category: 'decoration', source: { kind: 'package_line_template', ref: 'pl-1' }, name: 'Decoration Classic', unitSatang: 0, priceBasis: 'free', catalogueUnitSatang: 400000 });
    const before = [...admission('tourist', 'weekday', 4, 2), agreed, free];
    const after = repriceCustomPartyLines(before, (l) => {
      if (l.audience === 'kids') return customPartyKidUnitOf(FULL_DAY, 'thai', 'weekday');
      if (l.audience === 'adults') return customPartyAdultRuleOf(FULL_DAY, 'thai', 'weekday').unitSatang;
      return 999999;
    });
    expect(after[0]!.unitSatang).toBe(55000);
    expect(after[0]!.totalSatang).toBe(4 * 55000);
    expect(after[1]!.unitSatang).toBe(35000);
    expect(after[2]).toBe(agreed);
    expect(after[3]).toBe(free);
  });

  it('an agreed price typed on a line is what the line charges', () => {
    const show = line({ category: 'programme', source: { kind: 'entertainment_template', ref: 'ent-1' }, name: 'ZZ TEST Bubble show', quantity: 2, unitSatang: 180000, priceBasis: 'agreed', catalogueUnitSatang: 200000 });
    expect(customPartyLineTotalOf(show)).toBe(360000);
  });

  it('the food credit preview: paid adults, reservations, and Eat & Play kids only when the ticket carries a credit', () => {
    const lines = [
      ...admission('thai', 'weekday', 2, 7),
      line({ category: 'reservation', source: { kind: 'package_line_template', ref: 'pl-res' }, name: 'Adult Table', unitSatang: 500000, catalogueUnitSatang: 500000 }),
    ];
    const included = customPartyAdultsIncludedOf(2, 7, 1);
    expect(customPartyCreditPreviewOf(lines, { adultsIncluded: included, kidsTicketHasCredit: false })).toEqual({
      adultsSatang: 5 * 35000,
      reservationsSatang: 500000,
      eatAndPlaySatang: 0,
    });
    expect(customPartyCreditPreviewOf(lines, { adultsIncluded: included, kidsTicketHasCredit: true }).eatAndPlaySatang).toBe(2 * 55000);
  });
});

describe('Custom Party checks', () => {
  it('a sound set of lines passes', () => {
    expect(customPartyLinesProblemOf(admission('thai', 'weekday', 3, 1))).toBeNull();
  });

  it('refuses a line twice, a free line with a price, food outside Food & Drinks, no kids', () => {
    const base = admission('thai', 'weekday', 3, 1);
    expect(customPartyLinesProblemOf([...base, base[0]!])?.message).toMatch(/twice/);
    expect(customPartyLinesProblemOf([...base, line({ category: 'other', name: 'ZZ TEST balloon', unitSatang: 100, priceBasis: 'free' })])?.message).toMatch(/free as agreed/);
    expect(customPartyLinesProblemOf([...base, line({ category: 'shop', source: { kind: 'menu_product', ref: 'p1' }, name: 'ZZ TEST cake' })])?.message).toMatch(/Food & Drinks/);
    expect(customPartyLinesProblemOf([{ ...base[0]!, quantity: 0 }, base[1]!])?.message).toMatch(/at least 1/);
    expect(customPartyLinesProblemOf([...base, line({ category: 'food', source: { kind: 'menu_product', ref: 'p1' }, name: 'ZZ TEST cake' })], { withFood: false })?.message).toMatch(/kitchen plan/);
  });

  it('bounds a unit price against a typo: ฿2,000,000 a unit (SCRUM-1200, 10 December)', () => {
    expect(CUSTOM_PARTY_UNIT_MAX_SATANG).toBe(200_000_000);
    expect(CustomPartyLineSchema.safeParse({ ...admission('thai', 'weekday', 1, 0)[0]!, unitSatang: 200_000_000 }).success).toBe(true);
    expect(CustomPartyLineSchema.safeParse({ ...admission('thai', 'weekday', 1, 0)[0]!, unitSatang: 200_000_001 }).success).toBe(false);
  });

  it('says in words when a unit price is below ฿0 or above the ceiling, for the till and the platform alike', () => {
    expect(customPartyUnitPriceProblemOf(0)).toBeNull();
    expect(customPartyUnitPriceProblemOf(CUSTOM_PARTY_UNIT_MAX_SATANG)).toBeNull();
    expect(customPartyUnitPriceProblemOf(-5_000)).toBe('A price cannot be below ฿0.');
    expect(customPartyUnitPriceProblemOf(CUSTOM_PARTY_UNIT_MAX_SATANG + 1)).toBe('A price can be at most ฿2,000,000 a unit. Check the price.');
    expect(customPartyUnitPriceProblemOf(Number.NaN)).toBe('Type the price in baht.');
    // The walk's 99,999,999 baht on a decoration: refused by the lines' own check, in words.
    const base = admission('thai', 'weekday', 1, 0);
    const huge = line({ category: 'decoration', source: { kind: 'package_line_template', ref: 'pl-1' }, name: 'ZZ TEST Decoration', unitSatang: 9_999_999_900, priceBasis: 'agreed', catalogueUnitSatang: 400_000 });
    expect(customPartyLinesProblemOf([...base, huge])).toEqual({ lineId: huge.id, message: '"ZZ TEST Decoration": A price can be at most ฿2,000,000 a unit. Check the price.' });
    expect(customPartyLinesProblemOf([...base, { ...huge, unitSatang: -5_000 }])?.message).toBe('"ZZ TEST Decoration": A price cannot be below ฿0.');
  });

  it('a line at the unit ceiling sits beside the admission; a party above ฿20,000,000 is refused in words', () => {
    expect(CUSTOM_PARTY_TOTAL_MAX_SATANG).toBe(2_000_000_000);
    // The OTO App keeps a party's prices in satang in 32-bit columns: the party's bound fits them.
    expect(CUSTOM_PARTY_TOTAL_MAX_SATANG).toBeLessThanOrEqual(2_147_483_647);
    const base = admission('thai', 'weekday', 1, 0);
    const venue = line({ category: 'other', source: { kind: 'typed', ref: null }, name: 'ZZ TEST Whole park', quantity: 1, unitSatang: CUSTOM_PARTY_UNIT_MAX_SATANG, priceBasis: 'agreed', catalogueUnitSatang: null });
    expect(customPartyLinesProblemOf([...base, venue])).toBeNull();
    expect(customPartyLinesProblemOf([...base, { ...venue, quantity: 10 }])).toEqual({
      lineId: null,
      message: 'The party’s lines add up to more than ฿20,000,000. Check the prices.',
    });
    // Food and drinks go onto the kitchen plan, whose own ceiling is ฿100,000 a unit: said in words.
    const cake = line({ category: 'food', source: { kind: 'menu_product', ref: 'prod-1' }, name: 'ZZ TEST Cake', quantity: 1, unitSatang: 10_000_000, priceBasis: 'agreed', catalogueUnitSatang: 90_000 });
    expect(customPartyLinesProblemOf([...base, cake])).toBeNull();
    expect(customPartyLinesProblemOf([...base, { ...cake, unitSatang: 10_000_001 }])).toEqual({
      lineId: cake.id,
      message: '"ZZ TEST Cake": food and drinks can be at most ฿100,000 a unit on the kitchen plan. Check the price.',
    });
  });

  it('the booking body takes a build; a fixed package reads as before', () => {
    const body = {
      id: ids(9),
      branchId: ids(10),
      eventDate: '2026-12-12',
      startTime: '11:00',
      packageTemplateId: ids(11),
      contactPhone: '0812345678',
      guestOrdersPaidBy: 'host_pays',
    };
    expect(PartyBookingBodySchema.safeParse(body).success).toBe(true);
    expect(CustomPartyBuildSchema.safeParse({ guestRate: 'thai', lines: admission('thai', 'weekday', 2, 2) }).success).toBe(true);
    expect(PartyBookingBodySchema.safeParse({ ...body, custom: { guestRate: 'thai', lines: admission('thai', 'weekday', 2, 2) } }).success).toBe(true);
    const fixed = PartyBookingPackageSchema.parse({
      templateId: 't1', name: 'Classic', description: null, includedSummary: null, kidsIncluded: 10, adultsIncluded: 10,
      hours: 3, priceSatang: 1000000, extraChildSatang: null, extraAdultSatang: null,
    });
    expect(isCustomPartyPackage(fixed)).toBe(false);
    expect(isCustomPartyPackage({ pricingMode: 'custom' })).toBe(true);
    expect(customPartyAdmissionOf(admission('thai', 'weekday', 2, 2)).kids?.quantity).toBe(2);
  });
});

describe('SCRUM-1218: admission is optional on a Custom Party', () => {
  const decoration = () => line({ category: 'decoration', source: { kind: 'package_line_template', ref: 'pl-1' }, name: 'ZZ TEST Decoration Classic', unitSatang: 400_000, catalogueUnitSatang: 400_000 });
  const typed = () => line({ category: 'other', name: 'ZZ TEST Pinata', unitSatang: 80_000, priceBasis: 'agreed' });

  it('a party with no admission lines is sound, with other lines or with none at all', () => {
    expect(customPartyLinesProblemOf([decoration(), typed()])).toBeNull();
    expect(customPartyLinesProblemOf([])).toBeNull();
    expect(customPartyHasAdmission([decoration()])).toBe(false);
    expect(customPartyHasAdmission(admission('thai', 'weekday', 2, 1))).toBe(true);
    expect(customPartyAdmissionOf([decoration()])).toEqual({ kids: null, adults: null });
  });

  it('with admission it is still the whole pair: half of it, or a third line, is refused as before', () => {
    const [kids, adults] = admission('thai', 'weekday', 3, 1);
    expect(customPartyLinesProblemOf([kids!, decoration()])?.message).toBe('The adults’ entry line is missing.');
    expect(customPartyLinesProblemOf([adults!, decoration()])?.message).toBe('Choose the kids’ ticket and how many kids come (at least 1).');
    expect(customPartyLinesProblemOf([kids!, adults!, { ...adults!, id: ids(77) }])?.message).toBe('A Custom Party has one kids’ ticket and one adults’ entry.');
    expect(customPartyLinesProblemOf([{ ...kids!, quantity: 0 }, adults!])?.message).toMatch(/at least 1/);
  });

  it('the booking and Change lines take no admission, one line, or no line', () => {
    expect(CustomPartyBuildSchema.safeParse({ guestRate: 'tourist', lines: [] }).success).toBe(true);
    expect(CustomPartyBuildSchema.safeParse({ guestRate: 'tourist', lines: [typed()] }).success).toBe(true);
    const change = { branchId: ids(20), changeId: ids(21), guestRate: 'tourist' };
    expect(CustomPartyLinesChangeBodySchema.safeParse({ ...change, lines: [] }).success).toBe(true);
    expect(CustomPartyLinesChangeBodySchema.safeParse({ ...change, lines: [decoration()] }).success).toBe(true);
    const body = {
      id: ids(22), branchId: ids(23), eventDate: '2026-12-12', startTime: '11:00', packageTemplateId: ids(24),
      contactPhone: '0800000001', guestOrdersPaidBy: 'host_pays', kids: 12, adults: 4,
      custom: { guestRate: 'tourist', lines: [decoration()] },
    };
    expect(PartyBookingBodySchema.safeParse(body).success).toBe(true);
  });

  it('nothing is charged for entry: the total is the other lines, no free adult, no admission food credit', () => {
    const lines = [decoration(), typed()];
    expect(customPartyTotalsOf(lines, 0).totalSatang).toBe(400_000 + 80_000);
    expect(customPartyCreditPreviewOf(lines, { adultsIncluded: 0, kidsTicketHasCredit: false })).toEqual({ adultsSatang: 0, reservationsSatang: 0, eatAndPlaySatang: 0 });
  });

  it('a programme carries no extra-child line without admission: the kids are counted on the day', () => {
    const show = line({ id: ids(30), category: 'programme', source: { kind: 'entertainment_template', ref: 'ent-clown' }, name: 'ZZ TEST Clown show', unitSatang: 400_000, catalogueUnitSatang: 400_000 });
    const limits = () => ({ maxKids: 2, extraChildSatang: 15_000 });
    expect(customPartyProgrammeExtrasOf([show], limits, () => ids(31))).toEqual([show]);
    // The same show with the pair for 5 kids: its 3 extra children are a line, as before.
    const withPair = customPartyProgrammeExtrasOf([...admission('thai', 'weekday', 5, 1), show], limits, () => ids(31));
    expect(withPair.find((l) => l.source.kind === 'programme_extra_child')).toMatchObject({ quantity: 3, unitSatang: 15_000 });
  });
});
