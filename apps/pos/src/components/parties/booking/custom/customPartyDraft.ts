import {
  newId,
  customPartyAdmissionOf,
  customPartyAdultRuleOf,
  customPartyAdultsIncludedOf,
  customPartyCreditPreviewOf,
  customPartyKidUnitOf,
  customPartyLinesProblemOf,
  customPartyProgrammeExtrasOf,
  customPartyTotalsOf,
  repriceCustomPartyLines,
  type CustomPartyBuild,
  type CustomPartyCategory,
  type CustomPartyLine,
  type CustomPartyProgrammeLimit,
  type CustomPartyPriceBasis,
  type CustomPartySourceKind,
  type PackagePricingShape,
  type RateMode,
} from '@oto/shared';

/**
 * SCRUM-1200 — A CUSTOM PARTY AS STAFF BUILD IT at the till
 * (CUSTOM_PARTY_CONTRACT §2 and §3): the guest rate, the kids' ticket and the
 * counts, and the lines chosen by category, each at the price list's price, an
 * agreed price or free as agreed. No React here, so the unit runner reads it
 * as it is; the arithmetic is the shared one the api checks against.
 */

export interface CustomPartyDraft {
  /** A crm tier code: thai, expat or tourist. */
  guestRate: string;
  lines: CustomPartyLine[];
  /** The adults each kid frees on the kids' ticket at this rate (its own adult rule). */
  freePerKid: number;
  /** Whether the kids' ticket carries a food credit for the kids (shown, never applied). */
  kidsTicketHasCredit: boolean;
}

export function newCustomPartyDraft(guestRate: string): CustomPartyDraft {
  return { guestRate, lines: [], freePerKid: 0, kidsTicketHasCredit: false };
}

/** A kid ticket as the builder prices it: its prices and adult rule in satang. */
export interface CustomTicketOption {
  id: string;
  name: string;
  shape: PackagePricingShape;
  kidsCredit: boolean;
}

/** A thing to add, with its price list price in satang (null: typed as agreed). */
export interface CustomItemOption {
  category: Exclude<CustomPartyCategory, 'admission'>;
  kind: CustomPartySourceKind;
  ref: string | null;
  name: string;
  unitSatang: number | null;
  /** Socks go on a party only as free pairs (paid pairs are counted at settlement). */
  freeOnly?: boolean;
  hint?: string | null;
  /** Shown on the card only: the shelf holds none today (the party is on its own day). */
  outOfStock?: boolean;
}

const toSatang = (baht: number | undefined | null) => Math.round((Number(baht) || 0) * 100);

/** The till's ticket (prices in baht) as the shared pricing reads it (satang). */
export function ticketShapeOf(t: {
  prices: Record<string, { weekday: number; weekend: number }>;
  adultRules?: Record<string, { kind: 'same_as_kid' | 'set_price' | 'free_adults'; price?: { weekday: number; weekend: number }; freeAdults?: number; overflow?: 'same_as_kid' | 'set_price' }>;
}): PackagePricingShape {
  const prices: PackagePricingShape['prices'] = {};
  for (const [tier, p] of Object.entries(t.prices ?? {})) prices[tier] = { weekday: toSatang(p.weekday), weekend: toSatang(p.weekend) };
  const adultRules: NonNullable<PackagePricingShape['adultRules']> = {};
  for (const [tier, r] of Object.entries(t.adultRules ?? {})) {
    adultRules[tier] = {
      kind: r.kind,
      ...(r.price ? { price: { weekday: toSatang(r.price.weekday), weekend: toSatang(r.price.weekend) } } : {}),
      ...(r.freeAdults !== undefined ? { freeAdults: r.freeAdults } : {}),
      ...(r.overflow ? { overflow: r.overflow } : {}),
    };
  }
  return { prices, adultRules };
}

const lineTotal = (l: Pick<CustomPartyLine, 'quantity' | 'unitSatang'>) => l.quantity * l.unitSatang;

/** The kids' ticket chosen (or changed): both admission lines priced for the rate, the counts kept. */
export function withKidTicket(d: CustomPartyDraft, ticket: CustomTicketOption, rateMode: RateMode): CustomPartyDraft {
  const { kids, adults } = customPartyAdmissionOf(d.lines);
  const kidUnit = customPartyKidUnitOf(ticket.shape, d.guestRate, rateMode);
  const rule = customPartyAdultRuleOf(ticket.shape, d.guestRate, rateMode);
  const kidLine: CustomPartyLine = {
    id: kids?.id ?? newId(),
    category: 'admission',
    audience: 'kids',
    source: { kind: 'ticket_package', ref: ticket.id },
    name: ticket.name,
    quantity: kids?.quantity ?? 1,
    unitSatang: kidUnit,
    priceBasis: 'catalogue',
    catalogueUnitSatang: kidUnit,
    totalSatang: 0,
  };
  const adultLine: CustomPartyLine = {
    id: adults?.id ?? newId(),
    category: 'admission',
    audience: 'adults',
    source: { kind: 'adult_entry', ref: ticket.id },
    name: 'Adult entry',
    quantity: adults?.quantity ?? 0,
    unitSatang: rule.unitSatang,
    priceBasis: 'catalogue',
    catalogueUnitSatang: rule.unitSatang,
    totalSatang: 0,
  };
  const rest = d.lines.filter((l) => l.category !== 'admission');
  return { ...d, lines: [kidLine, adultLine, ...rest], freePerKid: rule.freePerKid, kidsTicketHasCredit: ticket.kidsCredit };
}

/**
 * A new guest rate re-prices every price-list line (D2.2): admission from the
 * kids' ticket, the rest from `priceOf`; agreed and free lines stay.
 */
export function withGuestRate(
  d: CustomPartyDraft,
  guestRate: string,
  rateMode: RateMode,
  ticket: CustomTicketOption | null,
  priceOf: (line: CustomPartyLine) => number | null = () => null,
): CustomPartyDraft {
  const rule = ticket ? customPartyAdultRuleOf(ticket.shape, guestRate, rateMode) : null;
  const lines = repriceCustomPartyLines(d.lines, (l) => {
    if (ticket && l.audience === 'kids') return customPartyKidUnitOf(ticket.shape, guestRate, rateMode);
    if (ticket && l.audience === 'adults') return rule!.unitSatang;
    return priceOf(l);
  });
  return { ...d, guestRate, lines, freePerKid: rule ? rule.freePerKid : d.freePerKid };
}

/** One more of a thing: a new line, or one more on the same price-list line already there. */
export function withItem(d: CustomPartyDraft, item: CustomItemOption, id: string = newId()): CustomPartyDraft {
  const same = d.lines.find(
    (l) => l.source.kind === item.kind && l.source.ref === item.ref && l.source.kind !== 'typed' && l.source.kind !== 'entertainment_template' && l.priceBasis === (item.freeOnly ? 'free' : 'catalogue'),
  );
  if (same) return withQuantity(d, same.id, same.quantity + 1);
  const free = !!item.freeOnly;
  const priced = item.unitSatang !== null && !free;
  const line: CustomPartyLine = {
    id,
    category: item.category,
    source: { kind: item.kind, ref: item.ref },
    name: item.name,
    quantity: 1,
    unitSatang: free ? 0 : (item.unitSatang ?? 0),
    priceBasis: free ? 'free' : priced ? 'catalogue' : 'agreed',
    catalogueUnitSatang: item.unitSatang,
    totalSatang: 0,
  };
  return { ...d, lines: [...d.lines, line] };
}

/** A typed line (Other): name, quantity and the agreed price in baht. */
export function withTypedLine(d: CustomPartyDraft, name: string, quantity: number, priceBaht: number, id: string = newId()): CustomPartyDraft {
  if (!name.trim()) return d;
  const line: CustomPartyLine = {
    id,
    category: 'other',
    source: { kind: 'typed', ref: null },
    name: name.trim().slice(0, 200),
    quantity: Math.max(1, Math.floor(quantity)),
    unitSatang: Math.max(0, Math.round(priceBaht * 100)),
    priceBasis: 'agreed',
    catalogueUnitSatang: null,
    totalSatang: 0,
  };
  return { ...d, lines: [...d.lines, line] };
}

export function withQuantity(d: CustomPartyDraft, lineId: string, quantity: number): CustomPartyDraft {
  const q = Math.max(0, Math.min(10_000, Math.floor(quantity)));
  return { ...d, lines: d.lines.map((l) => (l.id === lineId ? { ...l, quantity: q } : l)) };
}

/** A line's price basis: back to the price list, an agreed price (baht), or free as agreed. */
export function withPrice(d: CustomPartyDraft, lineId: string, basis: CustomPartyPriceBasis, agreedBaht?: number): CustomPartyDraft {
  return {
    ...d,
    lines: d.lines.map((l) => {
      if (l.id !== lineId) return l;
      if (basis === 'free') return { ...l, priceBasis: 'free', unitSatang: 0 };
      if (basis === 'catalogue') {
        return l.catalogueUnitSatang === null ? l : { ...l, priceBasis: 'catalogue', unitSatang: l.catalogueUnitSatang };
      }
      const unit = agreedBaht === undefined ? l.unitSatang : Math.max(0, Math.round(agreedBaht * 100));
      return { ...l, priceBasis: 'agreed', unitSatang: unit };
    }),
  };
}

export function withoutLine(d: CustomPartyDraft, lineId: string): CustomPartyDraft {
  return { ...d, lines: d.lines.filter((l) => l.id !== lineId || l.category === 'admission') };
}

/** A programme's limit and extra-child price, by its template id, from the programme list the till read. */
export type ProgrammeLimitOf = (templateId: string) => CustomPartyProgrammeLimit | null;

/** The programme list the till read, as `ProgrammeLimitOf` reads it. */
export function programmeLimitsOf(programmes: readonly { templateId: string; maxKids: number | null; extraChildSatang: number | null }[]): ProgrammeLimitOf {
  const byId = new Map(programmes.map((p) => [p.templateId.toLowerCase(), { maxKids: p.maxKids, extraChildSatang: p.extraChildSatang }]));
  return (templateId) => byId.get(templateId.toLowerCase()) ?? null;
}

/**
 * Each programme's extra children kept in step with the kids (SCRUM-1200): "<programme>: extra
 * child" × the kids above its limit, at its extra-child price, under the programme. A price staff
 * set stays; the line goes when the kids are back within the limit or the programme goes.
 */
export function withProgrammeExtras(d: CustomPartyDraft, limitOf: ProgrammeLimitOf, mint: () => string = newId): CustomPartyDraft {
  const lines = customPartyProgrammeExtrasOf(d.lines, limitOf, () => mint());
  const same = lines.length === d.lines.length && lines.every((l, i) => JSON.stringify(l) === JSON.stringify(d.lines[i]));
  return same ? d : { ...d, lines };
}

/** The words under a programme or its extra children: the limit, and how the count is worked out. */
export function programmeWordsOf(line: CustomPartyLine, limitOf: ProgrammeLimitOf | null): string | null {
  if (line.source.kind === 'programme_extra_child') {
    return 'Worked out from the kids booked until the day of the party; then from the kids who arrive.';
  }
  if (line.source.kind !== 'entertainment_template' || !line.source.ref || !limitOf) return null;
  const limit = limitOf(line.source.ref);
  if (!limit || limit.maxKids === null) return null;
  if (limit.extraChildSatang === null) return `The show is for up to ${limit.maxKids} children.`;
  return `For up to ${limit.maxKids} children; each kid above that is an extra child at ฿${(limit.extraChildSatang / 100).toLocaleString('en-US')}.`;
}

/** The lines with their totals, the free adults, Total and the food credit preview. */
export function customDraftSummaryOf(d: CustomPartyDraft) {
  const { kids, adults } = customPartyAdmissionOf(d.lines);
  const adultsIncluded = customPartyAdultsIncludedOf(kids?.quantity ?? 0, adults?.quantity ?? 0, d.freePerKid);
  const totals = customPartyTotalsOf(d.lines, adultsIncluded);
  return {
    lines: totals.lines,
    adultsIncluded,
    totalSatang: totals.totalSatang,
    kids: kids?.quantity ?? 0,
    adults: adults?.quantity ?? 0,
    creditPreview: customPartyCreditPreviewOf(totals.lines, { adultsIncluded, kidsTicketHasCredit: d.kidsTicketHasCredit }),
  };
}

/** The line as the summary names it: "Full Day Pass × 10", the free adults said. */
export function customLineLabelOf(l: CustomPartyLine, adultsIncluded: number): string {
  if (l.category === 'admission' && l.audience === 'adults') {
    const free = Math.min(l.quantity, adultsIncluded);
    return `${l.name} × ${l.quantity}${free > 0 ? ` (${free} free with the kids)` : ''}`;
  }
  return `${l.name} × ${l.quantity}`;
}

/** What stops the Build step, in words, or null. */
export function customDraftProblemOf(d: CustomPartyDraft | null | undefined, opts: { withFood: boolean } = { withFood: true }): string | null {
  const kids = d ? customPartyAdmissionOf(d.lines).kids : null;
  if (!d || !kids) return 'Choose the kids’ ticket first, under Admission.';
  const p = customPartyLinesProblemOf(d.lines, opts);
  if (p) return p.message;
  if (d.lines.some((l) => l.priceBasis === 'agreed' && l.unitSatang === 0)) return 'Type the agreed price, or choose Free as agreed.';
  return null;
}

/** The build the booking sends (CUSTOM_PARTY_CONTRACT §7.2). */
export function customBuildOf(d: CustomPartyDraft): CustomPartyBuild {
  return { guestRate: d.guestRate, lines: customPartyTotalsOf(d.lines, customDraftSummaryOf(d).adultsIncluded).lines.map((l) => ({ ...l })) };
}

/** The summary's lines for a Custom Party: one per line, named with its quantity. */
export function customSummaryLinesOf(d: CustomPartyDraft): { label: string; amountSatang: number }[] {
  const s = customDraftSummaryOf(d);
  return s.lines.map((l) => ({ label: customLineLabelOf(l, s.adultsIncluded), amountSatang: l.totalSatang }));
}

/** The Custom Party being built for this booking, or null for a fixed package. */
export function customOfSale(
  sale: { custom?: CustomPartyDraft | null },
  pkg: { pricingMode?: 'fixed' | 'custom' } | null | undefined,
): CustomPartyDraft | null {
  return pkg?.pricingMode === 'custom' ? (sale.custom ?? null) : null;
}

/** The api's newer price-list figure laid onto its line (409 CUSTOM_PARTY_PRICE_CHANGED), so Save again goes through. */
export function withPriceListFigure(d: CustomPartyDraft, lineId: string, unitSatang: number): CustomPartyDraft {
  return {
    ...d,
    lines: d.lines.map((l) =>
      l.id === lineId ? { ...l, catalogueUnitSatang: unitSatang, ...(l.priceBasis === 'catalogue' ? { unitSatang } : {}) } : l,
    ),
  };
}

export { lineTotal };
