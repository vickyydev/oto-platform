import { createHash } from 'node:crypto';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { branch, product, productCategory, ticketPackage, type Db } from '@oto/db';
import {
  CUSTOM_PARTY_REFUSALS,
  SOCKS_PRODUCT_CODES,
  customPartyAdmissionOf,
  customPartyAdultRuleOf,
  customPartyAdultsIncludedOf,
  customPartyCreditPreviewOf,
  customPartyExtraChildNameOf,
  customPartyExtraChildrenOf,
  customPartyKidUnitOf,
  customPartyLinesProblemOf,
  customPartyProgrammeExtrasOf,
  customPartyTotalsOf,
  partySettlementLive,
  type CustomPartyLine,
  type CustomPartyLinesAnswer,
  type CustomPartyLinesChangeBody,
  type PackagePricingShape,
  type PartyBookingProgrammesAnswer,
  type RateMode,
  type TierAdultRuleShape,
  type WWPrice,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { staffNameOf } from './event-writes';
import {
  DIRECTORY_NOT_CONFIGURED,
  type DirectoryBirthdayPackageAddOn,
  type DirectoryCustomPartyBuild,
  type DirectoryEntertainmentOption,
  type DirectoryOutcome,
  type OtoAppDirectory,
} from './otoapp-directory';
import { liveBill } from './parties';
import { lockParty } from './party-tab';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1200 — THE CUSTOM PARTY, the api's half (CUSTOM_PARTY_CONTRACT.md §3,
 * §5.3 and §7).
 *
 * A Custom Party is a birthday party on the package whose `pricingMode` is
 * `custom`; its lines are priced here before the OTO App stores them on the
 * party's own rows. A `catalogue` line is priced from the price list for the
 * party's date and guest rate (a different figure from the till is refused
 * with the api's, so the till shows it); an `agreed` line keeps the price staff
 * typed and records who typed it; a `free` line is ฿0. The adults free with the
 * kids come from the kid ticket's own adult rule (D3.3), never from code.
 *
 * Nothing is charged twice (D3.5): admission is only the snapshot's counts and
 * prices; socks only as free pairs on the snapshot (paid pairs are counted at
 * settlement, as for every party); food and drinks only as kitchen-plan lines.
 */

export const CUSTOM_LINES_ACTION = 'party.custom_lines.change';

export interface CustomPartyDeps {
  db: Db;
  directory?: OtoAppDirectory | null;
  log?: FastifyBaseLogger;
}

export interface CustomPartyActor {
  accountId: string;
  operatorId: string;
  requestId?: string;
}

const invalid = (message: string, lineId: string | null = null) =>
  new AppError(422, CUSTOM_PARTY_REFUSALS.lineInvalid.code, message, lineId ? { lineId } : undefined);

const unavailable = (what: string) =>
  new AppError(503, 'PARTY_BOOKING_UNAVAILABLE', `The OTO App did not answer, so ${what}. Try again.`);

/** The app's refusal of a Custom Party call, in the api's codes. */
export function customRefusalOf(outcome: Extract<DirectoryOutcome<unknown>, { ok: false }>, what: string): AppError {
  switch (outcome.code) {
    case 'OTOAPP_CUSTOM_BUILD_REQUIRED':
      return new AppError(422, CUSTOM_PARTY_REFUSALS.buildRequired.code, CUSTOM_PARTY_REFUSALS.buildRequired.message);
    case 'OTOAPP_CUSTOM_NOT_CUSTOM_PACKAGE':
      return new AppError(422, CUSTOM_PARTY_REFUSALS.notCustom.code, CUSTOM_PARTY_REFUSALS.notCustom.message);
    case 'OTOAPP_NOT_CUSTOM_PARTY':
      return new AppError(404, CUSTOM_PARTY_REFUSALS.notCustomParty.code, CUSTOM_PARTY_REFUSALS.notCustomParty.message);
    case 'OTOAPP_EVENT_NOT_FOUND':
      return errors.notFound('Party not found');
  }
  if (outcome.retryable || outcome.code === DIRECTORY_NOT_CONFIGURED) return unavailable(what);
  return new AppError(502, 'PARTY_CUSTOM_REFUSED', `The OTO App did not take the party's lines: ${outcome.message}`, { code: outcome.code });
}

// --- Pricing (CONTRACT §3) ---------------------------------------------------

export interface CustomPricingInput {
  operatorId: string;
  branchId: string;
  rateMode: RateMode;
  guestRate: string;
  lines: readonly CustomPartyLine[];
  /** The Custom Party package's add-on lines (decoration, reservations). */
  addOns: readonly DirectoryBirthdayPackageAddOn[];
  /** The programmes on offer, read only when a programme line is priced. */
  programmes: () => Promise<readonly DirectoryEntertainmentOption[]>;
  /** Who sets an agreed or free price now. */
  setByName: string;
  /** False on a change after booking: food changes through the kitchen plan. */
  withFood: boolean;
  /** The lines as stored before a change: an unchanged agreed price keeps who set it. */
  before?: readonly CustomPartyLine[];
  /**
   * The guest rate the lines were stored at (a change only). D1.3: a booked price-list line sent
   * back unchanged on the same rate keeps its stored price; a later price-list change touches no
   * booked party.
   */
  beforeGuestRate?: string;
}

export interface PricedCustomBuild {
  lines: CustomPartyLine[];
  adultsIncluded: number;
  totalSatang: number;
  kidsTicketHasCredit: boolean;
  directory: DirectoryCustomPartyBuild;
}

const ratePrice = (p: { priceSatang: number; priceWeekendSatang: number | null }, mode: RateMode) =>
  mode === 'weekend' ? (p.priceWeekendSatang ?? p.priceSatang) : p.priceSatang;

/** The kid ticket, at this branch and still on sale, as the pricing reads it. */
async function kidTicketOf(db: Exec, q: { operatorId: string; branchId: string; ticketPackageId: string }) {
  if (!/^[0-9a-f-]{36}$/i.test(q.ticketPackageId)) return null;
  const [row] = await db
    .select({
      id: ticketPackage.id,
      name: ticketPackage.name,
      prices: ticketPackage.prices,
      adultRules: ticketPackage.adultRules,
      creditRule: ticketPackage.creditRule,
    })
    .from(ticketPackage)
    .where(
      and(
        eq(ticketPackage.id, q.ticketPackageId),
        eq(ticketPackage.operatorId, q.operatorId),
        eq(ticketPackage.branchId, q.branchId),
        isNull(ticketPackage.archivedAt),
      ),
    )
    .limit(1);
  if (!row) return null;
  const shape: PackagePricingShape = {
    prices: (row.prices ?? {}) as Record<string, WWPrice>,
    adultRules: (row.adultRules ?? null) as Record<string, TierAdultRuleShape> | null,
  };
  // A credit for the kids (Eat & Play's "both"), not one for the adults only (Full Day's).
  const appliesTo = (row.creditRule as { appliesTo?: string } | null)?.appliesTo;
  return { id: row.id, name: row.name, shape, hasCredit: appliesTo === 'kids' || appliesTo === 'both' };
}

/** The till products the lines name, with their prep station, by id. */
async function productsOf(db: Exec, operatorId: string, branchId: string, ids: readonly string[]) {
  const wanted = [...new Set(ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];
  if (wanted.length === 0) return new Map<string, ProductRow>();
  const rows = await db
    .select({
      id: product.id,
      code: product.code,
      name: product.name,
      priceSatang: product.priceSatang,
      priceWeekendSatang: product.priceWeekendSatang,
      prepStationOverride: product.prepStationOverride,
      categoryStation: productCategory.defaultPrepStation,
    })
    .from(product)
    .leftJoin(productCategory, eq(productCategory.id, product.categoryId))
    .where(
      and(
        inArray(product.id, wanted),
        eq(product.operatorId, operatorId),
        or(isNull(product.branchId), eq(product.branchId, branchId)),
        isNull(product.archivedAt),
      ),
    );
  return new Map(rows.map((r) => [r.id, r]));
}
type ProductRow = {
  id: string;
  code: string | null;
  name: string;
  priceSatang: number;
  priceWeekendSatang: number | null;
  prepStationOverride: string | null;
  categoryStation: string | null;
};

const isSocks = (p: ProductRow | undefined) => !!p?.code && SOCKS_PRODUCT_CODES.includes(p.code.toUpperCase());

/**
 * Price a Custom Party's lines (§3 and §7.2): every `catalogue` line from the
 * price list, the free adults from the kid ticket's rule, the totals, and the
 * build the OTO App stores. Refuses in words; writes nothing.
 */
export async function priceCustomBuild(db: Exec, input: CustomPricingInput): Promise<PricedCustomBuild> {
  const problem = customPartyLinesProblemOf(input.lines, { withFood: input.withFood });
  if (problem) throw invalid(problem.message, problem.lineId);
  // SCRUM-1218: admission is optional. The shared check has made sure it is the whole pair or none.
  const { kids, adults } = customPartyAdmissionOf(input.lines);
  let ticket: Awaited<ReturnType<typeof kidTicketOf>> = null;
  if (kids && adults) {
    ticket = await kidTicketOf(db, { operatorId: input.operatorId, branchId: input.branchId, ticketPackageId: kids.source.ref ?? '' });
    if (!ticket) throw invalid('The kids’ ticket is no longer on sale at this branch. Choose another.', kids.id);
    if ((adults.source.ref ?? '').toLowerCase() !== ticket.id.toLowerCase()) {
      throw invalid('The adults’ entry must follow the kids’ ticket. Choose the ticket again.', adults.id);
    }
  }
  // No ticket on the party: no adult rule, no free adult, nothing charged for entry.
  const adultRule = ticket ? customPartyAdultRuleOf(ticket.shape, input.guestRate, input.rateMode) : { unitSatang: 0, freePerKid: 0 };
  // The kids a programme's extra children are counted from at booking: the kids' line's, else none
  // (a party with no admission counts its kids on the day, and the settlement charges them then).
  const kidsBooked = kids?.quantity ?? 0;

  const productIds = input.lines
    .filter((l) => l.source.kind === 'menu_product' || l.source.kind === 'shop_product')
    .map((l) => l.source.ref ?? '');
  const products = await productsOf(db, input.operatorId, input.branchId, productIds);
  let options: readonly DirectoryEntertainmentOption[] | null = null;
  const before = new Map((input.before ?? []).map((l) => [l.id.toLowerCase(), l]));

  const priced: CustomPartyLine[] = [];
  for (const line of input.lines) {
    // The price list's figure for this line, or null where there is none (typed, "from" prices).
    let catalogue: number | null = null;
    let name = line.name;
    switch (line.source.kind) {
      case 'ticket_package':
        if (!ticket) throw invalid(`"${line.name}" is a kids’ ticket: add it under Admission.`, line.id);
        catalogue = customPartyKidUnitOf(ticket.shape, input.guestRate, input.rateMode);
        break;
      case 'adult_entry':
        if (!ticket) throw invalid(`"${line.name}" is an adults’ entry: add it under Admission.`, line.id);
        catalogue = adultRule.unitSatang;
        break;
      case 'entertainment_template': {
        options ??= await input.programmes();
        const option = options.find((o) => o.templateId.toLowerCase() === (line.source.ref ?? '').toLowerCase());
        if (!option) throw invalid(`"${line.name}" is no longer offered. Remove it or type it under Other.`, line.id);
        if (line.quantity !== 1) throw invalid(`"${line.name}" is one session. Add another session as its own line.`, line.id);
        catalogue = option.priceIsFrom ? null : option.unitSatang;
        break;
      }
      case 'package_line_template': {
        const addOn = input.addOns.find((a) => a.templateLineId.toLowerCase() === (line.source.ref ?? '').toLowerCase());
        if (!addOn) throw invalid(`"${line.name}" is no longer offered. Remove it or type it under Other.`, line.id);
        catalogue = addOn.priceIsFrom ? null : addOn.unitSatang;
        break;
      }
      case 'menu_product':
      case 'shop_product': {
        const p = products.get(line.source.ref ?? '');
        if (!p) throw invalid(`"${line.name}" is no longer on the till's menu. Remove it.`, line.id);
        if (line.source.kind === 'menu_product' && !p.code) {
          throw invalid(`"${p.name}" has no product code, so the kitchen plan cannot carry it. Ask a manager to give it one.`, line.id);
        }
        if (isSocks(p) && line.priceBasis !== 'free') {
          throw invalid('Socks go on a party only as free pairs. Paid pairs are counted when the party is settled.', line.id);
        }
        catalogue = ratePrice(p, input.rateMode);
        name = line.name || p.name;
        break;
      }
      case 'typed':
        catalogue = null;
        break;
      case 'programme_extra_child': {
        // A programme's extra children: the kids above its limit, at its extra-child price.
        // The count and the price-list figure are the platform's; staff may set the price.
        const programme = input.lines.find((l) => l.id.toLowerCase() === (line.source.ref ?? '').toLowerCase())!;
        options ??= await input.programmes();
        const option = options.find((o) => o.templateId.toLowerCase() === (programme.source.ref ?? '').toLowerCase());
        const expected = customPartyExtraChildrenOf(kidsBooked, option ?? null);
        if (!option || expected === 0) {
          throw invalid(`"${programme.name}" has no extra children at ${kidsBooked} kids. Remove "${line.name}".`, line.id);
        }
        if (line.quantity !== expected) {
          throw invalid(`"${programme.name}" is for up to ${option.maxKids} children: its extra children are ${expected}.`, line.id);
        }
        catalogue = option.extraChildSatang;
        name = customPartyExtraChildNameOf(programme.name);
        break;
      }
    }

    let unit = line.unitSatang;
    let setBy: string | null = null;
    // D1.3: a booked price-list line sent back as stored (same line, source, rate and price) keeps
    // its booked price and figure. Only new lines, or lines staff changed, meet today's price list.
    const stored = before.get(line.id.toLowerCase());
    const keptAsBooked =
      line.priceBasis === 'catalogue' &&
      input.beforeGuestRate !== undefined &&
      input.beforeGuestRate === input.guestRate &&
      stored !== undefined &&
      stored.priceBasis === 'catalogue' &&
      stored.source.kind === line.source.kind &&
      (stored.source.ref ?? '').toLowerCase() === (line.source.ref ?? '').toLowerCase() &&
      stored.unitSatang === line.unitSatang;
    if (keptAsBooked) {
      catalogue = stored.catalogueUnitSatang ?? stored.unitSatang;
    } else if (line.priceBasis === 'catalogue') {
      if (catalogue === null) throw invalid(`"${line.name}" has no fixed price. Type the agreed price.`, line.id);
      if (line.unitSatang !== catalogue) {
        throw new AppError(409, CUSTOM_PARTY_REFUSALS.priceChanged.code, CUSTOM_PARTY_REFUSALS.priceChanged.message, {
          lineId: line.id,
          unitSatang: catalogue,
        });
      }
    } else {
      if (line.priceBasis === 'free') unit = 0;
      const was = before.get(line.id.toLowerCase());
      setBy = was && was.priceBasis === line.priceBasis && was.unitSatang === unit && was.priceSetByName ? was.priceSetByName : input.setByName;
    }
    priced.push({
      ...line,
      name,
      unitSatang: unit,
      catalogueUnitSatang: catalogue,
      note: line.note?.trim() ? line.note.trim() : null,
      priceSetByName: setBy,
      totalSatang: 0,
    });
  }

  // A programme whose limit the kids pass carries its extra-child line, so the total staff and
  // the host read is the bill (the till keeps the line in step with the kids).
  for (const programme of priced.filter((l) => l.source.kind === 'entertainment_template')) {
    const option = options?.find((o) => o.templateId.toLowerCase() === (programme.source.ref ?? '').toLowerCase());
    const expected = customPartyExtraChildrenOf(kidsBooked, option ?? null);
    const carried = priced.some((l) => l.source.kind === 'programme_extra_child' && (l.source.ref ?? '').toLowerCase() === programme.id.toLowerCase());
    if (expected > 0 && !carried) {
      throw invalid(
        `"${programme.name}" is for up to ${option!.maxKids} children: its ${expected} extra ${expected === 1 ? 'child is' : 'children are'} missing from the lines. Open the party's lines again.`,
        programme.id,
      );
    }
  }

  const pk = customPartyAdmissionOf(priced);
  const adultsIncluded = pk.kids && pk.adults ? customPartyAdultsIncludedOf(pk.kids.quantity, pk.adults.quantity, adultRule.freePerKid) : 0;
  const totals = customPartyTotalsOf(priced, adultsIncluded);

  const socksFree = totals.lines
    .filter((l) => l.source.kind === 'shop_product' && isSocks(products.get(l.source.ref ?? '')))
    .reduce((s, l) => s + l.quantity, 0);
  // A programme's extra-child line is kept as a snapshot item under the programme (CONTRACT D1.2's
  // store for a priced line), so the BEO and the settlement read its price.
  const itemLines = totals.lines.filter(
    (l) =>
      (['decoration', 'reservation', 'shop', 'other'].includes(l.category) || l.source.kind === 'programme_extra_child') &&
      !(l.source.kind === 'shop_product' && isSocks(products.get(l.source.ref ?? ''))),
  );
  const k = pk.kids;
  const a = pk.adults;
  const admitted = k && a && ticket ? { k, a, ticket } : null;
  const directory: DirectoryCustomPartyBuild = {
    guestRate: input.guestRate,
    rateMode: input.rateMode,
    // SCRUM-1218: no admission lines, no admission on the party (both null).
    kids: admitted
      ? {
          lineId: admitted.k.id,
          ticketPackageId: admitted.ticket.id,
          name: admitted.k.name,
          quantity: admitted.k.quantity,
          unitSatang: admitted.k.unitSatang,
          priceBasis: admitted.k.priceBasis,
          catalogueUnitSatang: admitted.k.catalogueUnitSatang,
          priceSetByName: admitted.k.priceSetByName ?? null,
        }
      : null,
    adults: admitted
      ? {
          lineId: admitted.a.id,
          name: admitted.a.name,
          quantity: admitted.a.quantity,
          unitSatang: admitted.a.unitSatang,
          priceBasis: admitted.a.priceBasis,
          catalogueUnitSatang: admitted.a.catalogueUnitSatang,
          freePerKid: adultRule.freePerKid,
          included: adultsIncluded,
          priceSetByName: admitted.a.priceSetByName ?? null,
        }
      : null,
    socksFree,
    items: itemLines.map((l) => ({
      lineId: l.id,
      category: l.category,
      sourceKind: l.source.kind,
      sourceRef: l.source.ref,
      label: l.name,
      quantity: l.quantity,
      unitSatang: l.unitSatang,
      priceBasis: l.priceBasis,
      catalogueUnitSatang: l.catalogueUnitSatang,
      note: l.note ?? null,
      priceSetByName: l.priceSetByName ?? null,
    })),
    programmes: totals.lines
      .filter((l) => l.category === 'programme' && l.source.kind !== 'programme_extra_child')
      .map((l) => ({
        lineId: l.id,
        templateId: l.source.ref ?? '',
        name: l.name,
        unitSatang: l.unitSatang,
        priceBasis: l.priceBasis,
        catalogueUnitSatang: l.catalogueUnitSatang,
        note: l.note ?? null,
        priceSetByName: l.priceSetByName ?? null,
      })),
  };
  if (input.withFood) {
    directory.food = totals.lines
      .filter((l) => l.category === 'food')
      .map((l) => {
        const p = products.get(l.source.ref ?? '')!;
        const station = p.prepStationOverride ?? p.categoryStation ?? 'kitchen';
        return {
          lineId: l.id,
          list: station === 'bar' ? ('bar' as const) : ('food' as const),
          name: l.name,
          productCode: p.code!,
          quantity: l.quantity,
          unitSatang: l.unitSatang,
          note: l.note ?? null,
        };
      });
  }
  return { lines: totals.lines, adultsIncluded, totalSatang: totals.totalSatang, kidsTicketHasCredit: ticket?.hasCredit ?? false, directory };
}

/** The programmes reader the pricing uses: the app's list, or a refusal in words. */
export function programmesReaderOf(directory: OtoAppDirectory | null | undefined): () => Promise<DirectoryEntertainmentOption[]> {
  return async () => {
    if (!directory?.listEntertainmentOptions) throw unavailable('the programmes could not be read');
    const outcome = await directory.listEntertainmentOptions();
    if (!outcome.ok) throw customRefusalOf(outcome, 'the programmes could not be read');
    return outcome.body.options;
  };
}

// --- Reading a booked Custom Party back (§7.3) --------------------------------

/** A stable id for a line the app keeps only as a count (the free socks). */
function derivedLineId(eventId: string, what: string): string {
  const h = createHash('sha256').update(`${eventId.toLowerCase()}:${what}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The app's stored build as the till's lines. Food lines are read back by code. */
async function linesOfBuild(db: Exec, q: { operatorId: string; branchId: string; eventId: string }, c: DirectoryCustomPartyBuild): Promise<CustomPartyLine[]> {
  // SCRUM-1218: a party with no admission has no admission lines to read back.
  const lines: CustomPartyLine[] =
    c.kids && c.adults
      ? [
          {
            id: c.kids.lineId,
            category: 'admission',
            audience: 'kids',
            source: { kind: 'ticket_package', ref: c.kids.ticketPackageId },
            name: c.kids.name,
            quantity: c.kids.quantity,
            unitSatang: c.kids.unitSatang,
            priceBasis: c.kids.priceBasis,
            catalogueUnitSatang: c.kids.catalogueUnitSatang,
            totalSatang: 0,
            priceSetByName: c.kids.priceSetByName,
          },
          {
            id: c.adults.lineId,
            category: 'admission',
            audience: 'adults',
            source: { kind: 'adult_entry', ref: c.kids.ticketPackageId },
            name: c.adults.name,
            quantity: c.adults.quantity,
            unitSatang: c.adults.unitSatang,
            priceBasis: c.adults.priceBasis,
            catalogueUnitSatang: c.adults.catalogueUnitSatang,
            totalSatang: 0,
            priceSetByName: c.adults.priceSetByName,
          },
        ]
      : [];
  for (const p of c.programmes) {
    lines.push({
      id: p.lineId,
      category: 'programme',
      source: { kind: 'entertainment_template', ref: p.templateId },
      name: p.name,
      quantity: 1,
      unitSatang: p.unitSatang,
      priceBasis: p.priceBasis,
      catalogueUnitSatang: p.catalogueUnitSatang,
      totalSatang: 0,
      note: p.note,
      priceSetByName: p.priceSetByName,
    });
  }
  for (const i of c.items) {
    const extraChild = i.sourceKind === 'programme_extra_child';
    const line: CustomPartyLine = {
      id: i.lineId,
      category: extraChild
        ? 'programme'
        : ((['decoration', 'reservation', 'shop', 'other'].includes(i.category) ? i.category : 'other') as CustomPartyLine['category']),
      source: { kind: i.sourceKind as CustomPartyLine['source']['kind'], ref: i.sourceRef },
      name: i.label,
      quantity: i.quantity,
      unitSatang: i.unitSatang,
      priceBasis: i.priceBasis,
      catalogueUnitSatang: i.catalogueUnitSatang,
      totalSatang: 0,
      note: i.note,
      priceSetByName: i.priceSetByName,
    };
    // A programme's extra children read back under their programme.
    const under = extraChild ? lines.findIndex((l) => l.id.toLowerCase() === (i.sourceRef ?? '').toLowerCase()) : -1;
    if (under >= 0) lines.splice(under + 1, 0, line);
    else lines.push(line);
  }
  const codes = [...(c.food ?? []).map((f) => f.productCode), ...(c.socksFree > 0 ? SOCKS_PRODUCT_CODES : [])];
  const byCode = new Map<string, { id: string; name: string }>();
  if (codes.length > 0) {
    const rows = await db
      .select({ id: product.id, code: product.code, name: product.name })
      .from(product)
      .where(
        and(
          inArray(product.code, [...new Set(codes)]),
          eq(product.operatorId, q.operatorId),
          or(isNull(product.branchId), eq(product.branchId, q.branchId)),
          isNull(product.archivedAt),
        ),
      );
    for (const r of rows) if (r.code && !byCode.has(r.code)) byCode.set(r.code, { id: r.id, name: r.name });
  }
  if (c.socksFree > 0) {
    const socks = SOCKS_PRODUCT_CODES.map((code) => byCode.get(code)).find(Boolean);
    lines.push({
      id: derivedLineId(q.eventId, 'socks'),
      category: 'shop',
      source: { kind: 'shop_product', ref: socks?.id ?? 'socks' },
      name: socks?.name ?? 'Socks',
      quantity: c.socksFree,
      unitSatang: 0,
      priceBasis: 'free',
      catalogueUnitSatang: null,
      totalSatang: 0,
    });
  }
  for (const f of c.food ?? []) {
    lines.push({
      id: f.lineId,
      category: 'food',
      source: { kind: 'menu_product', ref: byCode.get(f.productCode)?.id ?? f.productCode },
      name: f.name,
      quantity: f.quantity,
      unitSatang: f.unitSatang,
      priceBasis: 'agreed',
      catalogueUnitSatang: null,
      totalSatang: 0,
      note: f.note,
    });
  }
  return customPartyTotalsOf(lines, c.adults?.included ?? 0).lines;
}

/** The branch, inside the caller's operator, or 404. */
async function branchIn(db: Exec, operatorId: string, branchId: string) {
  const [row] = await db
    .select({ id: branch.id })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId), isNull(branch.archivedAt)))
    .limit(1);
  if (!row) throw errors.notFound('Branch not found');
  return row.id;
}

/** JSON with its keys in order, so the same stored lines always give the same text. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The stored non-food lines' fingerprint (§7.5): what Change lines read. Food changes through the
 * kitchen plan, so a kitchen change never makes a window stale.
 */
export function customPartyLinesVersionOf(c: DirectoryCustomPartyBuild): string {
  const { food: _food, ...lines } = c;
  void _food;
  return createHash('sha256').update(canonical(lines)).digest('hex').slice(0, 32);
}

async function answerOf(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; settled: boolean },
  c: DirectoryCustomPartyBuild,
): Promise<CustomPartyLinesAnswer> {
  const lines = await linesOfBuild(db, q, c);
  const ticket = c.kids ? await kidTicketOf(db, { operatorId: q.operatorId, branchId: q.branchId, ticketPackageId: c.kids.ticketPackageId }) : null;
  const adultsIncluded = c.adults?.included ?? 0;
  return {
    eventId: q.eventId,
    guestRate: c.guestRate,
    rateMode: c.rateMode,
    lines,
    adultsIncluded,
    totalSatang: lines.reduce((s, l) => s + l.totalSatang, 0),
    settled: q.settled,
    creditPreview: customPartyCreditPreviewOf(lines, { adultsIncluded, kidsTicketHasCredit: ticket?.hasCredit ?? false }),
    version: customPartyLinesVersionOf(c),
  };
}

/** Whether the party's settlement is live: its lines are then the bill's, not the booking's. */
async function settledOf(db: Exec, branchId: string, eventId: string): Promise<{ settled: boolean; partyDate: string }> {
  const { party, ledgers } = await liveBill(db, branchId, eventId);
  return { settled: !!ledgers.settlement && partySettlementLive(ledgers.settlement), partyDate: party.startDate };
}

/** `GET /parties/:id/custom-lines` — a Custom Party's lines as booked or changed since. */
export async function readCustomPartyLines(
  deps: CustomPartyDeps,
  actor: CustomPartyActor,
  q: { branchId: string; eventId: string },
): Promise<CustomPartyLinesAnswer> {
  const branchId = await branchIn(deps.db, actor.operatorId, q.branchId);
  const { settled } = await settledOf(deps.db, branchId, q.eventId);
  if (!deps.directory?.readCustomPartyLines) throw unavailable("the party's lines could not be read");
  const outcome = await deps.directory.readCustomPartyLines(q.eventId);
  if (!outcome.ok) throw customRefusalOf(outcome, "the party's lines could not be read");
  const answer = await answerOf(deps.db, { operatorId: actor.operatorId, branchId, eventId: q.eventId, settled }, outcome.body.custom);
  return settled ? answer : withExtraChildrenShown(deps, q.eventId, answer);
}

/**
 * SCRUM-1200 — the party page reads a programme's extra children as the settlement will charge
 * them: a party booked before they were a line of its own shows them, at the price list's
 * extra-child price, until Change lines saves them. When the programme list cannot be read the
 * stored lines are shown as they are.
 */
async function withExtraChildrenShown(deps: CustomPartyDeps, eventId: string, answer: CustomPartyLinesAnswer): Promise<CustomPartyLinesAnswer> {
  if (!answer.lines.some((l) => l.source.kind === 'entertainment_template')) return answer;
  let options: readonly DirectoryEntertainmentOption[];
  try {
    options = await programmesReaderOf(deps.directory)();
  } catch {
    return answer;
  }
  const byId = new Map(options.map((o) => [o.templateId.toLowerCase(), o]));
  const synced = customPartyProgrammeExtrasOf(answer.lines, (t) => byId.get(t.toLowerCase()) ?? null, (programmeLineId) => derivedLineId(eventId, `extra-child:${programmeLineId.toLowerCase()}`));
  const added = synced.filter((l) => !answer.lines.some((was) => was.id === l.id));
  if (added.length === 0) return answer;
  // Only the lines the stored build lacks are added, each under its programme; every stored line
  // reads as it is stored.
  const lines = [...answer.lines];
  for (const l of added) {
    const under = lines.findIndex((p) => p.id.toLowerCase() === (l.source.ref ?? '').toLowerCase());
    lines.splice(under + 1, 0, { ...l, totalSatang: l.quantity * l.unitSatang });
  }
  return { ...answer, lines, totalSatang: lines.reduce((s, l) => s + l.totalSatang, 0) };
}

/** `GET /parties/booking/programmes` — the programmes a Custom Party can add. */
export async function listBookingProgrammes(
  deps: CustomPartyDeps,
  actor: CustomPartyActor,
  q: { branchId: string },
): Promise<PartyBookingProgrammesAnswer> {
  await branchIn(deps.db, actor.operatorId, q.branchId);
  const options = await programmesReaderOf(deps.directory)();
  return { programmes: options.map((o) => ({ ...o })) };
}

/**
 * `PUT /parties/:id/custom-lines` — the party's whole set of non-food lines
 * after a change (§5.3, §7.5), until its bill is settled. One audit row, the
 * lines before and after.
 */
export async function changeCustomPartyLines(
  deps: CustomPartyDeps,
  op: OpContext,
  actor: CustomPartyActor,
  eventId: string,
  body: CustomPartyLinesChangeBody,
  q: { addOns: () => Promise<readonly DirectoryBirthdayPackageAddOn[]> },
): Promise<CustomPartyLinesAnswer> {
  const branchId = await branchIn(deps.db, actor.operatorId, body.branchId);
  const directory = deps.directory;
  const setByName = await staffNameOf(deps.db, actor.accountId);
  // Under the party's lock, the one Take balance and Settle party take: the "not settled" check, the
  // read, the write and its audit row cannot interleave with a settlement pricing these lines.
  return withTx(deps.db, op, CUSTOM_LINES_ACTION, async (tx) => {
    await lockParty(tx, eventId);
    const { settled } = await settledOf(tx, branchId, eventId);
    if (settled) throw errors.conflict(CUSTOM_PARTY_REFUSALS.settled.code, CUSTOM_PARTY_REFUSALS.settled.message);
    if (!directory?.readCustomPartyLines || !directory.changeCustomPartyLines) {
      throw unavailable("the party's lines were not changed");
    }
    const addOns = await q.addOns();
    const read = await directory.readCustomPartyLines!(eventId);
    if (!read.ok) throw customRefusalOf(read, "the party's lines were not changed");
    // A window that read the lines before another change (another till, the BEO) is not written over them.
    if (body.expectedVersion !== undefined && body.expectedVersion !== customPartyLinesVersionOf(read.body.custom)) {
      throw errors.conflict(CUSTOM_PARTY_REFUSALS.linesStale.code, CUSTOM_PARTY_REFUSALS.linesStale.message);
    }
    const ctx = { operatorId: actor.operatorId, branchId, eventId, settled: false };
    const before = await answerOf(tx, ctx, read.body.custom);
    // Agreed prices stay with the booking (D1.3): the stored rate's day, never re-priced by a later date.
    const priced = await priceCustomBuild(tx, {
      operatorId: actor.operatorId,
      branchId,
      rateMode: read.body.custom.rateMode,
      guestRate: body.guestRate,
      lines: body.lines,
      addOns,
      programmes: programmesReaderOf(directory),
      setByName,
      withFood: false,
      before: before.lines,
      beforeGuestRate: read.body.custom.guestRate,
    });
    const { food: _food, ...custom } = priced.directory;
    void _food;
    const outcome = await directory.changeCustomPartyLines!(eventId, { changeId: body.changeId, custom, by: { name: setByName } });
    if (!outcome.ok) throw customRefusalOf(outcome, "the party's lines were not changed");
    const after = await answerOf(tx, ctx, outcome.body.custom);
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId,
      action: CUSTOM_LINES_ACTION,
      entityType: 'party',
      entityId: eventId,
      requestId: actor.requestId,
      before: { guestRate: before.guestRate, lines: before.lines, totalSatang: before.totalSatang },
      after: { changeId: body.changeId, guestRate: after.guestRate, lines: after.lines, totalSatang: after.totalSatang },
    });
    return after;
  });
}
