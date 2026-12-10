import { z } from 'zod';
import { PARTY_MENU_PRICE_MAX_SATANG } from './party-menu';
import type { RateMode } from './pricing-mode';
import { resolveRate } from './pricing-mode';
import { priceForTier, type PackagePricingShape } from './pricing';

/**
 * SCRUM-1200 — THE CUSTOM PARTY (plan docs/progress/plans/birthday-pos-booking,
 * CUSTOM_PARTY_CONTRACT.md §1 to §4 and §7).
 *
 * A Custom Party is a birthday party on the fourth package (the one whose
 * `pricingMode` is `custom`), whose lines are chosen and priced per party at the
 * till: the kids' and the adults' admission, programmes, decoration,
 * reservations, shop items, food and drinks, and typed lines. Every price is
 * the catalogue's for the party's date and guest rate, a price staff typed as
 * agreed with the host, or free as agreed. Agreed prices stay on the booking and
 * are never re-priced.
 *
 * The till and the api read the same shapes and the same arithmetic here, so
 * the summary staff read is the bill the api works out. Money is satang.
 *
 * SCRUM-1218 — admission is optional (the owner, 10 December 2026: "it is
 * optional and can be skipped"). A Custom Party holds either no admission
 * line or exactly the pair (one kids' ticket, one adults' entry). Without
 * them nothing is charged for entry when the party is booked; its guest
 * counts are the booking's own, as a fixed package's are, and the kids are
 * counted on the party's day.
 */

export const CUSTOM_PARTY_CATEGORIES = ['admission', 'programme', 'decoration', 'food', 'reservation', 'shop', 'other'] as const;
export type CustomPartyCategory = (typeof CUSTOM_PARTY_CATEGORIES)[number];

export const CUSTOM_PARTY_SOURCE_KINDS = [
  /** A kid's admission: pos.ticket_package.id. */
  'ticket_package',
  /** An adult's admission: the kid ticket's adult rule (ref = the same ticket_package.id). */
  'adult_entry',
  /** A programme: entertainment_package_templates.id (the OTO App's). */
  'entertainment_template',
  /** A decoration or a reservation: the Custom Party template's add-on line. */
  'package_line_template',
  /** Food or drink: the till product's id (its code goes to the kitchen plan). */
  'menu_product',
  /** A shop item: the till product's id. */
  'shop_product',
  /** A line with no catalogue item: ref null. */
  'typed',
  /**
   * A programme's extra children (category `programme`): the kids above the programme's limit at
   * its extra-child price. ref = the programme line's own id. Kept in step with the kids by
   * `customPartyProgrammeExtrasOf`; the platform checks its count and its price-list figure.
   */
  'programme_extra_child',
] as const;
export type CustomPartySourceKind = (typeof CUSTOM_PARTY_SOURCE_KINDS)[number];

export const CUSTOM_PARTY_PRICE_BASES = ['catalogue', 'agreed', 'free'] as const;
export type CustomPartyPriceBasis = (typeof CUSTOM_PARTY_PRICE_BASES)[number];

/**
 * ฿2,000,000 per unit (raised from ฿200,000 on 10 December 2026): a bound
 * against a typo, nothing more. The till's price fields and the platform both
 * read it; the OTO App holds the same figure (`customPartyLines.ts`).
 */
export const CUSTOM_PARTY_UNIT_MAX_SATANG = 200_000_000;
/**
 * ฿20,000,000 for a whole party's lines: the same kind of bound, raised with
 * the unit's so a line at the unit's ceiling can still sit beside the kids'
 * admission. It is also what keeps every figure stored: the OTO App keeps a
 * party's prices in satang in 32-bit columns (at most 2,147,483,647, about
 * ฿21.4 million), and nothing above this bound is ever sent to it.
 */
export const CUSTOM_PARTY_TOTAL_MAX_SATANG = 2_000_000_000;

const bahtWords = (satang: number) => `฿${String(Math.floor(satang / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/**
 * What is wrong with one unit's price on a Custom Party line, in the words the
 * till shows beside the field and the platform refuses with; null when it is
 * within its bounds (฿0 to CUSTOM_PARTY_UNIT_MAX_SATANG).
 */
export function customPartyUnitPriceProblemOf(unitSatang: number): string | null {
  if (!Number.isFinite(unitSatang)) return 'Type the price in baht.';
  if (unitSatang < 0) return 'A price cannot be below ฿0.';
  if (unitSatang > CUSTOM_PARTY_UNIT_MAX_SATANG) return `A price can be at most ${bahtWords(CUSTOM_PARTY_UNIT_MAX_SATANG)} a unit. Check the price.`;
  return null;
}

/** The category names staff read, in the park's words and order. */
export const CUSTOM_PARTY_CATEGORY_WORDS: Record<CustomPartyCategory, string> = {
  admission: 'Admission',
  programme: 'Programs',
  decoration: 'Decoration',
  food: 'Food & Drinks',
  reservation: 'Reservations',
  shop: 'Shop',
  other: 'Other',
};

export const CUSTOM_PARTY_PRICE_BASIS_WORDS: Record<CustomPartyPriceBasis, string> = {
  catalogue: 'Price list',
  agreed: 'Agreed price',
  free: 'Free as agreed',
};

export const CustomPartyLineSchema = z
  .object({
    /** Minted by the till; the same id again is the same line (replay and later changes). */
    id: z.string().uuid(),
    category: z.enum(CUSTOM_PARTY_CATEGORIES),
    /** For admission only: who the line is for. */
    audience: z.enum(['kids', 'adults']).optional(),
    source: z.object({ kind: z.enum(CUSTOM_PARTY_SOURCE_KINDS), ref: z.string().min(1).max(200).nullable() }).strict(),
    name: z.string().trim().min(1).max(200),
    quantity: z.number().int().min(0).max(10_000),
    /** What one costs on this party, satang. */
    unitSatang: z.number().int().min(0).max(CUSTOM_PARTY_UNIT_MAX_SATANG),
    priceBasis: z.enum(CUSTOM_PARTY_PRICE_BASES),
    /** The catalogue's price for the party's date and rate when the line was priced; null for a typed line. */
    catalogueUnitSatang: z.number().int().min(0).nullable(),
    /** What the line charges; worked out again by the api, never trusted. */
    totalSatang: z.number().int().min(0),
    note: z.string().trim().max(500).nullable().optional(),
    /** Read only: who set an agreed or free price (the POS account's name, or the BEO user's). */
    priceSetByName: z.string().nullable().optional(),
  })
  .strict();
export type CustomPartyLine = z.infer<typeof CustomPartyLineSchema>;

/** The guest rate is a crm tier code (thai, expat, tourist). */
export const CustomPartyGuestRateSchema = z.string().trim().min(1).max(40);

/**
 * What the till sends with a Custom Party's booking (CONTRACT §7.2). SCRUM-1218: the admission pair
 * is optional, so a build may hold any number of lines up to the bound, none included.
 */
export const CustomPartyBuildSchema = z
  .object({
    guestRate: CustomPartyGuestRateSchema,
    lines: z.array(CustomPartyLineSchema).max(300),
  })
  .strict();
export type CustomPartyBuild = z.infer<typeof CustomPartyBuildSchema>;

// --- Prices (CONTRACT §3) ----------------------------------------------------

/** The kid ticket's shape the pricing reads: its prices and adult rules, and whether it carries a food credit. */
export interface CustomPartyTicketShape extends PackagePricingShape {
  creditRule?: unknown;
}

/** D3.1 — a kid's admission: the ticket's price for the guest rate and the party date's rate. */
export function customPartyKidUnitOf(ticket: PackagePricingShape, guestRate: string, rateMode: RateMode): number {
  return priceForTier(ticket, guestRate, rateMode);
}

/**
 * D3.2 and D3.3 — an adult's admission and the free adults, from the kid
 * ticket's adult rule for the guest rate: `set_price` → that price for the
 * day; `same_as_kid` or no rule → the kid's price; `free_adults` → its overflow
 * price for the paid adults and `freeAdults` adults free per eligible kid.
 */
export function customPartyAdultRuleOf(
  ticket: PackagePricingShape,
  guestRate: string,
  rateMode: RateMode,
): { unitSatang: number; freePerKid: number } {
  const kid = priceForTier(ticket, guestRate, rateMode);
  const rule = ticket.adultRules?.[guestRate];
  if (!rule || rule.kind === 'same_as_kid') return { unitSatang: kid, freePerKid: 0 };
  if (rule.kind === 'set_price') return { unitSatang: resolveRate(rule.price, rateMode), freePerKid: 0 };
  const unitSatang = rule.overflow === 'set_price' ? resolveRate(rule.price, rateMode) : kid;
  return { unitSatang, freePerKid: Math.max(0, rule.freeAdults ?? 0) };
}

/** D3.3 — the adults free with the kids: never more than the adults booked. */
export function customPartyAdultsIncludedOf(kids: number, adults: number, freePerKid: number): number {
  return Math.max(0, Math.min(adults, kids * Math.max(0, freePerKid)));
}

/**
 * The kids' and the adults' admission lines, or null when one is missing. SCRUM-1218: a party with
 * no admission (both null) is a sound one; one with only half of the pair is not.
 */
export function customPartyAdmissionOf(lines: readonly CustomPartyLine[]): {
  kids: CustomPartyLine | null;
  adults: CustomPartyLine | null;
} {
  return {
    kids: lines.find((l) => l.category === 'admission' && l.audience === 'kids') ?? null,
    adults: lines.find((l) => l.category === 'admission' && l.audience === 'adults') ?? null,
  };
}

/** SCRUM-1218 — whether the lines carry admission at all (any admission line). */
export function customPartyHasAdmission(lines: readonly Pick<CustomPartyLine, 'category'>[]): boolean {
  return lines.some((l) => l.category === 'admission');
}

/**
 * What one line charges: quantity × unit, except the adults' admission, whose
 * free adults (`adultsIncluded`) are taken off first.
 */
export function customPartyLineTotalOf(line: Pick<CustomPartyLine, 'category' | 'audience' | 'quantity' | 'unitSatang'>, adultsIncluded = 0): number {
  const charged =
    line.category === 'admission' && line.audience === 'adults' ? Math.max(0, line.quantity - Math.max(0, adultsIncluded)) : line.quantity;
  return charged * line.unitSatang;
}

/** Every line with its total worked out again, and the party's total. */
export function customPartyTotalsOf(
  lines: readonly CustomPartyLine[],
  adultsIncluded: number,
): { lines: CustomPartyLine[]; totalSatang: number } {
  const out = lines.map((l) => ({ ...l, totalSatang: customPartyLineTotalOf(l, adultsIncluded) }));
  return { lines: out, totalSatang: out.reduce((sum, l) => sum + l.totalSatang, 0) };
}

/**
 * D2.2 — a new guest rate or date re-prices every `catalogue` line from
 * `priceOf` (null = keep the line's price) and leaves `agreed` and `free`
 * lines as they are.
 */
export function repriceCustomPartyLines(
  lines: readonly CustomPartyLine[],
  priceOf: (line: CustomPartyLine) => number | null,
): CustomPartyLine[] {
  return lines.map((l) => {
    if (l.priceBasis !== 'catalogue') return l;
    const unit = priceOf(l);
    if (unit === null) return l;
    return { ...l, unitSatang: unit, catalogueUnitSatang: unit, totalSatang: l.quantity * unit };
  });
}

// --- A programme's extra children ---------------------------------------------

/** What a programme's extra-child line reads from the programme list: its limit and its extra-child price. */
export interface CustomPartyProgrammeLimit {
  maxKids: number | null;
  extraChildSatang: number | null;
}

/** The extra-child line's name: "<programme>: extra child". */
export function customPartyExtraChildNameOf(programmeName: string): string {
  return `${programmeName.trim()}: extra child`.slice(0, 200);
}

/** The kids above a programme's limit; 0 when the programme has no limit or no extra-child price. */
export function customPartyExtraChildrenOf(kids: number, limit: CustomPartyProgrammeLimit | null | undefined): number {
  if (!limit || limit.maxKids === null || limit.extraChildSatang === null) return 0;
  return Math.max(0, Math.floor(kids) - Math.max(0, limit.maxKids));
}

const isExtraChildLine = (l: Pick<CustomPartyLine, 'source'>) => l.source.kind === 'programme_extra_child';

/**
 * The lines with each programme's extra-child line kept in step with the kids: a programme whose
 * limit the kids pass, and which has an extra-child price, carries one line under it,
 * "<programme>: extra child" × (kids − limit) at that price; it goes when the kids are back
 * within the limit or the programme goes. A price staff set (agreed, or free as agreed) stays with
 * the line: only a price-list line takes the programme's figure. A programme marked free does not
 * make its extra children free. `limitOf` reads the programme list by template id (null: unknown,
 * no line). `newLineId` mints the id of a new line, given its programme's line id.
 */
export function customPartyProgrammeExtrasOf(
  lines: readonly CustomPartyLine[],
  limitOf: (templateId: string) => CustomPartyProgrammeLimit | null,
  newLineId: (programmeLineId: string) => string,
): CustomPartyLine[] {
  const kids = customPartyAdmissionOf(lines).kids?.quantity ?? 0;
  const extras = new Map(lines.filter(isExtraChildLine).map((l) => [(l.source.ref ?? '').toLowerCase(), l]));
  const out: CustomPartyLine[] = [];
  for (const line of lines) {
    if (isExtraChildLine(line)) continue;
    out.push(line);
    if (line.source.kind !== 'entertainment_template' || !line.source.ref) continue;
    const limit = limitOf(line.source.ref);
    const count = customPartyExtraChildrenOf(kids, limit);
    if (count === 0 || !limit || limit.extraChildSatang === null) continue;
    const was = extras.get(line.id.toLowerCase());
    const figure = limit.extraChildSatang;
    const basis = was?.priceBasis ?? 'catalogue';
    out.push({
      id: was?.id ?? newLineId(line.id),
      category: 'programme',
      source: { kind: 'programme_extra_child', ref: line.id },
      name: customPartyExtraChildNameOf(line.name),
      quantity: count,
      unitSatang: basis === 'catalogue' ? figure : (was?.unitSatang ?? figure),
      priceBasis: basis,
      catalogueUnitSatang: figure,
      totalSatang: 0,
      ...(was?.note ? { note: was.note } : {}),
      ...(was?.priceSetByName ? { priceSetByName: was.priceSetByName } : {}),
    });
  }
  return out;
}

/**
 * D4.2 — the food credit that WOULD count once the accountant confirms it:
 * shown, never stored, never charged. The paid adults' total, the
 * reservations' total, and the kids' total on a ticket that carries a credit
 * rule (Eat & Play).
 */
export function customPartyCreditPreviewOf(
  lines: readonly CustomPartyLine[],
  opts: { adultsIncluded: number; kidsTicketHasCredit: boolean },
): { adultsSatang: number; reservationsSatang: number; eatAndPlaySatang: number } {
  const { kids, adults } = customPartyAdmissionOf(lines);
  return {
    adultsSatang: adults ? customPartyLineTotalOf(adults, opts.adultsIncluded) : 0,
    reservationsSatang: lines.filter((l) => l.category === 'reservation').reduce((s, l) => s + customPartyLineTotalOf(l), 0),
    eatAndPlaySatang: kids && opts.kidsTicketHasCredit ? customPartyLineTotalOf(kids) : 0,
  };
}

/** The D4.2 note's words, from the preview. */
export function customPartyCreditNoteOf(
  preview: { adultsSatang: number; reservationsSatang: number; eatAndPlaySatang: number },
  baht: (satang: number) => string,
): string {
  return (
    'Food credit is not applied yet. These would count once the accountant confirms: ' +
    `paid adult entry ฿${baht(preview.adultsSatang)} · reservations ฿${baht(preview.reservationsSatang)} · Eat & Play ฿${baht(preview.eatAndPlaySatang)}.`
  );
}

// --- The checks both sides make (CONTRACT §3.5 and §7.2) ----------------------

export const CUSTOM_PARTY_REFUSALS = {
  buildRequired: {
    code: 'PARTY_CUSTOM_BUILD_REQUIRED',
    message: 'A Custom Party needs its lines. Build the party first.',
  },
  notCustom: {
    code: 'PARTY_CUSTOM_BUILD_NOT_CUSTOM',
    message: 'Party lines go only with the Custom Party package.',
  },
  lineInvalid: {
    code: 'CUSTOM_PARTY_LINE_INVALID',
    message: 'One of the party lines cannot be saved.',
  },
  priceChanged: {
    code: 'CUSTOM_PARTY_PRICE_CHANGED',
    message: 'A price on the price list has changed. Check the line and save again.',
  },
  settled: {
    code: 'PARTY_CUSTOM_LINES_SETTLED',
    message: "This party's bill is settled. Add anything more on an additional bill.",
  },
  notCustomParty: {
    code: 'PARTY_NOT_CUSTOM',
    message: 'This party is not a Custom Party.',
  },
  /** Change lines saved on lines another till or the BEO changed after the window read them. */
  linesStale: {
    code: 'CUSTOM_PARTY_LINES_STALE',
    message: "This party's lines were changed somewhere else after this window opened. Close it and open Change lines again.",
  },
  /** Edit party on a Custom Party: its kids and adults are its admission lines (D3.3, §5.3). */
  countsAreLines: {
    code: 'CUSTOM_PARTY_BUILT_AT_POS',
    message: "A Custom Party's kids and adults are its lines. Change them in Change lines.",
  },
} as const;

/**
 * What stops a set of lines, in words staff read, or null. `withFood` false
 * is a change after booking (§7.5): food lines change through the kitchen plan.
 */
export function customPartyLinesProblemOf(
  lines: readonly CustomPartyLine[],
  opts: { withFood: boolean } = { withFood: true },
): { lineId: string | null; message: string } | null {
  const seen = new Set<string>();
  for (const l of lines) {
    const id = l.id.toLowerCase();
    if (seen.has(id)) return { lineId: l.id, message: `"${l.name}" is on the party twice.` };
    seen.add(id);
    if (l.category === 'admission' && !l.audience) return { lineId: l.id, message: `"${l.name}" must say whether it is for kids or adults.` };
    if (l.category !== 'admission' && l.audience) return { lineId: l.id, message: `"${l.name}" is not an admission line.` };
    if (l.source.kind === 'menu_product' && l.category !== 'food') return { lineId: l.id, message: `"${l.name}" is food or drink: add it under Food & Drinks.` };
    if (l.category === 'food' && !opts.withFood) return { lineId: l.id, message: 'Food and drinks change through the kitchen plan after booking.' };
    if (l.source.kind !== 'typed' && !l.source.ref) return { lineId: l.id, message: `"${l.name}" has lost its price list item.` };
    if (l.priceBasis === 'free' && l.unitSatang !== 0) return { lineId: l.id, message: `"${l.name}" is free as agreed, so its price must be 0.` };
    const priceProblem = customPartyUnitPriceProblemOf(l.unitSatang);
    if (priceProblem) return { lineId: l.id, message: `"${l.name}": ${priceProblem}` };
    // SCRUM-1200 — food and drinks go onto the OTO App's kitchen plan, whose own ceiling is
    // lower than a line's (PARTY_MENU_PRICE_MAX_SATANG): said here, never refused there unexplained.
    if (l.category === 'food' && l.unitSatang > PARTY_MENU_PRICE_MAX_SATANG) {
      return {
        lineId: l.id,
        message: `"${l.name}": food and drinks can be at most ${bahtWords(PARTY_MENU_PRICE_MAX_SATANG)} a unit on the kitchen plan. Check the price.`,
      };
    }
    if (l.category !== 'admission' && l.quantity < 1) return { lineId: l.id, message: `"${l.name}" needs a quantity of at least 1.` };
  }
  // SCRUM-1218: admission is optional. With none, the party's guests are counted on its day; with
  // any, it is the pair as before: one kids' ticket (at least one kid) and one adults' entry.
  const admissions = lines.filter((l) => l.category === 'admission');
  if (admissions.length > 0) {
    const { kids, adults } = customPartyAdmissionOf(lines);
    if (!kids || kids.source.kind !== 'ticket_package' || kids.quantity < 1) {
      return { lineId: kids?.id ?? null, message: 'Choose the kids’ ticket and how many kids come (at least 1).' };
    }
    if (!adults || adults.source.kind !== 'adult_entry') return { lineId: adults?.id ?? null, message: 'The adults’ entry line is missing.' };
    if (admissions.length !== 2) return { lineId: null, message: 'A Custom Party has one kids’ ticket and one adults’ entry.' };
  }
  const programmeIds = new Set(lines.filter((l) => l.source.kind === 'entertainment_template').map((l) => l.id.toLowerCase()));
  const extraOf = new Set<string>();
  for (const l of lines.filter(isExtraChildLine)) {
    const of = (l.source.ref ?? '').toLowerCase();
    if (l.category !== 'programme' || !programmeIds.has(of) || extraOf.has(of)) {
      return { lineId: l.id, message: `"${l.name}" does not belong to a programme on the party. Remove it.` };
    }
    extraOf.add(of);
  }
  const total = lines.reduce((s, l) => s + l.quantity * l.unitSatang, 0);
  if (total > CUSTOM_PARTY_TOTAL_MAX_SATANG) {
    return { lineId: null, message: `The party’s lines add up to more than ${bahtWords(CUSTOM_PARTY_TOTAL_MAX_SATANG)}. Check the prices.` };
  }
  return null;
}

// --- The api's routes for a booked Custom Party (CONTRACT §7.3 to §7.5) ------

/** `GET /parties/:id/custom-lines?branchId=` and `PUT`'s answer. */
export const CustomPartyLinesQuerySchema = z.object({ branchId: z.string().uuid() });

export const CustomPartyCreditPreviewSchema = z.object({
  adultsSatang: z.number().int(),
  reservationsSatang: z.number().int(),
  eatAndPlaySatang: z.number().int(),
});

export const CustomPartyLinesAnswerSchema = z.object({
  eventId: z.string(),
  guestRate: z.string(),
  rateMode: z.enum(['weekday', 'weekend']),
  lines: z.array(CustomPartyLineSchema),
  /** The adults free with the kids (D3.3), as the party stores them. */
  adultsIncluded: z.number().int(),
  totalSatang: z.number().int(),
  settled: z.boolean(),
  creditPreview: CustomPartyCreditPreviewSchema,
  /** The stored lines' fingerprint as read: a change sends it back, and a change made since is refused. */
  version: z.string().optional(),
});
export type CustomPartyLinesAnswer = z.infer<typeof CustomPartyLinesAnswerSchema>;

/**
 * `PUT /parties/:id/custom-lines`: the party's whole set of non-food lines after the change.
 * SCRUM-1218: with or without the admission pair, so none to the pair and back both pass here.
 */
export const CustomPartyLinesChangeBodySchema = z
  .object({
    branchId: z.string().uuid(),
    changeId: z.string().uuid(),
    guestRate: CustomPartyGuestRateSchema,
    lines: z.array(CustomPartyLineSchema).max(300),
    /** The `version` the window read: when the stored lines changed since, the change is refused (stale). */
    expectedVersion: z.string().min(1).max(128).optional(),
  })
  .strict();
export type CustomPartyLinesChangeBody = z.infer<typeof CustomPartyLinesChangeBodySchema>;

/** `GET /parties/booking/programmes?branchId=`: the programmes a Custom Party can add. */
export const PartyBookingProgrammesQuerySchema = z.object({ branchId: z.string().uuid() });

export const PartyBookingProgrammeSchema = z.object({
  templateId: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  unitSatang: z.number().int(),
  unit: z.string().nullable(),
  /** "From" a price: the till opens it with the price empty, to be typed. */
  priceIsFrom: z.boolean(),
  durationMinutes: z.number().int().nullable(),
  maxKids: z.number().int().nullable(),
  extraChildSatang: z.number().int().nullable(),
});
export type PartyBookingProgramme = z.infer<typeof PartyBookingProgrammeSchema>;

export const PartyBookingProgrammesAnswerSchema = z.object({ programmes: z.array(PartyBookingProgrammeSchema) });
export type PartyBookingProgrammesAnswer = z.infer<typeof PartyBookingProgrammesAnswerSchema>;
