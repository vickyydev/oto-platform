// SCRUM-1200 — the Custom Party as staff build it at the till (CUSTOM_PARTY_CONTRACT §2, §3):
// the lines priced through the shared arithmetic, the Thai free adult, an agreed price typed and
// shown, Total, Paid and Balance. Every name and figure here is invented test data.
import { describe, expect, it } from 'vitest';
import { newBookingDraft, bookingBodyOf, bookingSummaryOf } from '@/components/parties/booking/bookingDraft';
import {
  customBuildOf,
  customDraftProblemOf,
  customDraftSummaryOf,
  customOfSale,
  customSummaryLinesOf,
  newCustomPartyDraft,
  ticketShapeOf,
  withGuestRate,
  withItem,
  withKidTicket,
  withPrice,
  withPriceListFigure,
  withQuantity,
  withTypedLine,
  withoutLine,
  type CustomTicketOption,
} from '@/components/parties/booking/custom/customPartyDraft';

/** The till's ticket, in baht, as the catalogue loads it. */
const FULL_DAY: CustomTicketOption = {
  id: '0193f9a0-0000-7000-8000-0000000000f1',
  name: 'ZZ TEST Full Day',
  shape: ticketShapeOf({
    prices: { tourist: { weekday: 720, weekend: 820 }, thai: { weekday: 550, weekend: 650 } },
    adultRules: {
      tourist: { kind: 'set_price', price: { weekday: 350, weekend: 500 } },
      thai: { kind: 'free_adults', freeAdults: 1, overflow: 'set_price', price: { weekday: 350, weekend: 500 } },
    },
  }),
  kidsCredit: false,
};

const kidsOf = (d: ReturnType<typeof newCustomPartyDraft>) => d.lines.find((l) => l.audience === 'kids')!;
const adultsOf = (d: ReturnType<typeof newCustomPartyDraft>) => d.lines.find((l) => l.audience === 'adults')!;

function thaiSaturday(kids: number, adults: number) {
  let d = withKidTicket(newCustomPartyDraft('thai'), FULL_DAY, 'weekend');
  d = withQuantity(d, kidsOf(d).id, kids);
  return withQuantity(d, adultsOf(d).id, adults);
}

describe('the Custom Party draft', () => {
  it('prices the admission through the shared function: Thai frees one adult per kid, the rest at ฿500 on a Saturday', () => {
    const d = thaiSaturday(10, 15);
    expect(kidsOf(d).unitSatang).toBe(65_000);
    expect(adultsOf(d).unitSatang).toBe(50_000);
    const s = customDraftSummaryOf(d);
    expect(s.adultsIncluded).toBe(10);
    expect(s.totalSatang).toBe(10 * 65_000 + 5 * 50_000);
    expect(customSummaryLinesOf(d)[1]).toEqual({ label: 'Adult entry × 15 (10 free with the kids)', amountSatang: 250_000 });
  });

  it('a Tourist rate has no free adult, and changing the rate re-prices price-list lines only', () => {
    let d = thaiSaturday(4, 2);
    d = withItem(d, { category: 'programme', kind: 'entertainment_template', ref: 'show-1', name: 'ZZ TEST Show', unitSatang: 300_000 });
    const show = d.lines.at(-1)!;
    d = withPrice(d, show.id, 'agreed', 2500);
    d = withGuestRate(d, 'tourist', 'weekend', FULL_DAY);
    expect(kidsOf(d).unitSatang).toBe(82_000);
    expect(customDraftSummaryOf(d).adultsIncluded).toBe(0);
    expect(d.lines.find((l) => l.id === show.id)).toMatchObject({ priceBasis: 'agreed', unitSatang: 250_000 });
  });

  it('an agreed price typed is what the line charges; free as agreed is ฿0; back to the price list restores it', () => {
    let d = thaiSaturday(2, 0);
    d = withItem(d, { category: 'decoration', kind: 'package_line_template', ref: 'decor-1', name: 'ZZ TEST Decoration', unitSatang: 400_000 });
    const decor = d.lines.at(-1)!;
    d = withPrice(d, decor.id, 'agreed', 3200.5);
    expect(customDraftSummaryOf(d).lines.find((l) => l.id === decor.id)!.totalSatang).toBe(320_050);
    d = withPrice(d, decor.id, 'free');
    expect(customDraftSummaryOf(d).lines.find((l) => l.id === decor.id)!.totalSatang).toBe(0);
    d = withPrice(d, decor.id, 'catalogue');
    expect(d.lines.find((l) => l.id === decor.id)!.unitSatang).toBe(400_000);
  });

  it('a "from" price opens as agreed with no price, and the draft asks for it', () => {
    let d = thaiSaturday(2, 0);
    d = withItem(d, { category: 'programme', kind: 'entertainment_template', ref: 'show-2', name: 'ZZ TEST Science', unitSatang: null });
    expect(d.lines.at(-1)).toMatchObject({ priceBasis: 'agreed', unitSatang: 0 });
    expect(customDraftProblemOf(d)).toMatch(/agreed price/);
  });

  it('adds one more on the same price-list item, adds typed lines, takes admission off as a pair', () => {
    let d = thaiSaturday(2, 1);
    const item = { category: 'shop' as const, kind: 'shop_product' as const, ref: 'p-1', name: 'ZZ TEST Balloon', unitSatang: 5_000 };
    d = withItem(withItem(d, item), item);
    expect(d.lines.filter((l) => l.source.ref === 'p-1')).toHaveLength(1);
    expect(d.lines.find((l) => l.source.ref === 'p-1')!.quantity).toBe(2);
    d = withTypedLine(d, 'ZZ TEST Pinata', 1, 800);
    expect(d.lines.at(-1)).toMatchObject({ category: 'other', priceBasis: 'agreed', unitSatang: 80_000, catalogueUnitSatang: null });
    // SCRUM-1218: admission is optional, so its two lines leave together; while it was required they stayed.
    expect(withoutLine(d, kidsOf(d).id).lines).toHaveLength(d.lines.length - 2);
    expect(withoutLine(d, kidsOf(d).id, true).lines).toHaveLength(d.lines.length);
    expect(customDraftProblemOf(d)).toBeNull();
  });

  it("Total, Paid and Balance: the lines are the total, the deposit is paid", () => {
    const d = thaiSaturday(3, 4);
    const lines = customSummaryLinesOf(d);
    const summary = bookingSummaryOf({ name: 'Custom Party', priceSatang: 0 } as never, 50_000, lines);
    expect(summary.totalSatang).toBe(3 * 65_000 + 1 * 50_000);
    expect(summary.paidSatang).toBe(50_000);
    expect(summary.balanceSatang).toBe(summary.totalSatang - 50_000);
  });

  it('the booking body carries the build and leaves the typed counts out; a fixed package is unchanged', () => {
    const d = thaiSaturday(3, 4);
    const draft = { ...newBookingDraft('0193f9a0-0000-7000-8000-0000000000a1', '2099-12-12'), startTime: '11:00', packageTemplateId: 'custom', phone: '081', kidsText: '9', guestOrdersPaidBy: 'host_pays' as const };
    const body = bookingBodyOf(draft, 'branch', undefined, customBuildOf(d));
    expect(body.kids).toBeUndefined();
    expect(body.custom!.guestRate).toBe('thai');
    expect(body.custom!.lines.find((l) => l.audience === 'adults')!.totalSatang).toBe(50_000);
    expect(bookingBodyOf(draft, 'branch')).not.toHaveProperty('custom');
    expect(bookingBodyOf(draft, 'branch').kids).toBe(9);
  });

  it('is only the sale\'s build when the package is the Custom Party; the api\'s newer figure goes on its line', () => {
    const d = thaiSaturday(1, 0);
    expect(customOfSale({ custom: d }, { pricingMode: 'custom' })).toBe(d);
    expect(customOfSale({ custom: d }, { pricingMode: 'fixed' })).toBeNull();
    expect(customOfSale({ custom: d }, {})).toBeNull();
    const moved = withPriceListFigure(d, kidsOf(d).id, 66_000);
    expect(kidsOf(moved)).toMatchObject({ unitSatang: 66_000, catalogueUnitSatang: 66_000 });
  });
});
