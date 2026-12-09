import { and, asc, desc, eq, inArray, isNotNull, isNull, like, sql } from 'drizzle-orm';
import { band, bandEvent, checkin, child, eventCheckin, refund, saleExtensionBand, saleLine, ticketPackage, visitChild, type sale } from '@oto/db';
import {
  BAND_CODE_BODY_LENGTH,
  BAND_CODE_SIGNATURE_LENGTH,
  GATE_EXIT_GRACE_MINUTES,
  bandShortCode,
  bandValidUntil,
  mintBandCode,
  owesPartyBands,
  newId,
  normaliseBandCode,
  parseBandCode,
  parseBandShortCode,
  planLedgerBands,
  ulidFromUuid,
  type BandDiscardView,
} from '@oto/shared';
import { firstBandEntries } from './band-entry-times';
import { readCampaign } from './campaigns';
import type { Exec, Tx } from './tx';

/**
 * S2-11 — the bands a ticket sale issues, minted inside finalisation.
 *
 * THE RULE BEING PORTED is the prototype's `sale.bracelets` (`lib/sale.ts:
 * 293-315`): one kids band per child ticket and one adult band per adult on
 * every ticket line, free adults included — `bracelets.adults` is the line's
 * whole `adults` count, not the paid part. `lib/printRouting.tsx:ticketPrintJobs`
 * then prints a kids group and an adult group; the codes are this file's.
 *
 * MINTED HERE FOR NOW, on the box later. The code format is already the one a
 * box verifies offline (`mintBandCode` in `@oto/shared`), and the minting moves
 * to the box with offline selling (SCRUM-269). Until then a band exists from
 * the moment the platform finalises its sale.
 */

// --- The key ------------------------------------------------------------------

let bandKey: string | null = null;

/**
 * Set once when the app is built (`buildApp`), from `resolveBandKey(env)`.
 *
 * Module state rather than a parameter because a sale finalises through four
 * doors — the till's press, a ฿0 comp's commit, the gateway's webhook and an
 * offline replay — and each has its own context object. The key is the
 * deployment's, not the request's, so it is held where every door can see it.
 */
export function configureBandKey(key: string | null): void {
  bandKey = key;
}

/** The key, or null when this deployment cannot mint a band. */
export function currentBandKey(): string | null {
  return bandKey;
}

// --- What a sale owes ---------------------------------------------------------

type SaleLineRow = typeof saleLine.$inferSelect;
type BandRow = typeof band.$inferSelect;

/** One band a sale owes: which kind, which ticket unit it is issued against, and its gate access. */
export interface PlannedBand {
  kind: 'kid' | 'adult';
  saleLineId: string | null;
  cartLineId: string | null;
  /** From the line's ticket package for an adult band; never for a kids band. */
  gateAccess: boolean;
}

/**
 * The bands a sale's ticket lines owe, in cart order: each cart line's kids,
 * then its adults. A kids band is issued against the line's `kids` unit; an
 * adult band against `adults_paid` for the paid adults and `adults_free` for
 * the free ones, falling back to any unit of the line when that row is absent
 * (a line whose adults were all free has no paid row).
 *
 * `gateAccess` is each ticket package's Gate access setting by package id
 * (`packageGateAccess`). An adult band takes its line's; a package missing
 * from the map reads as off, as the approved design's
 * `line.ticketType.gateAccess ?? false` does (`lib/sale.ts:buildPersonGrants`).
 */
export function planBands(
  lines: readonly SaleLineRow[],
  gateAccess: ReadonlyMap<string, boolean> = new Map(),
): PlannedBand[] {
  // The one rule, shared with a box that mints the bands of a sale it takes
  // with no internet (offline plan OD-13): the same lines owe the same bands.
  return planLedgerBands(
    lines.map((line) => ({
      id: line.id,
      cartLineId: line.cartLineId,
      kind: line.kind,
      // SCRUM-804 — a party's admission lines owe bands as a ticket line's do,
      // and its adults pass the gate, as a party guest's band at check-in does.
      // SCRUM-1200 (wave 2): not when its guests were banded as they arrived.
      // SCRUM-1203 — a group sale (a school or an international group, sold by
      // number) owes one kids band per child and one adult band per
      // accompanying adult, as any ticket line does.
      ticket: line.ticketPackageId !== null || owesPartyBands(line.payload),
      kidCount: line.kidCount,
      adultCount: line.adultCount,
      freeAdultCount: line.freeAdultCount,
      gateAccess: line.ticketPackageId
        ? gateAccess.get(line.ticketPackageId) === true
        : owesPartyBands(line.payload),
    })),
  );
}

/**
 * The Gate access setting of every ticket package the lines name, by package
 * id — read when the bands are minted, so a band keeps the setting its ticket
 * had when it was issued (`mockApi.ts:issueWalkInBands`: "from the adult's
 * ticket package").
 */
export async function packageGateAccess(
  db: Exec,
  lines: readonly Pick<SaleLineRow, 'ticketPackageId'>[],
): Promise<Map<string, boolean>> {
  const ids = [...new Set(lines.map((l) => l.ticketPackageId).filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: ticketPackage.id,
      gateAccess: ticketPackage.gateAccess,
      branchId: ticketPackage.branchId,
      hours: ticketPackage.hours,
      campaign: ticketPackage.campaign,
    })
    .from(ticketPackage)
    .where(inArray(ticketPackage.id, ids));
  const access = new Map(rows.map((r) => [r.id, r.gateAccess]));
  for (const r of rows) {
    if (!r.gateAccess && readCampaign(r.campaign)?.mode === 'group') {
      access.set(r.id, await regularTicketGateAccess(db, r.branchId, r.hours));
    }
  }
  return access;
}

/**
 * SCRUM-1203 — the Gate access of the branch's regular ticket of the same
 * length: the one a group ticket's bands take, as the other campaign tickets
 * copy theirs (`tools/data/campaign-tickets-setup.mjs`), and the same ticket a
 * Golden Ticket's forgone value is read from (`priceCart`). Off when the branch
 * sells no regular ticket of that length.
 */
async function regularTicketGateAccess(db: Exec, branchId: string, hours: number): Promise<boolean> {
  const [regular] = await db
    .select({ gateAccess: ticketPackage.gateAccess })
    .from(ticketPackage)
    .where(
      and(
        eq(ticketPackage.branchId, branchId),
        eq(ticketPackage.hours, hours),
        eq(ticketPackage.active, true),
        isNull(ticketPackage.archivedAt),
        isNull(ticketPackage.campaign),
      ),
    )
    .orderBy(asc(ticketPackage.createdAt))
    .limit(1);
  return regular?.gateAccess === true;
}
/** The children a sale's visit named, in the order reception confirmed them. */
async function visitChildrenOf(db: Exec, visitId: string | null): Promise<string[]> {
  if (!visitId) return [];
  const rows = await db
    .select({ childId: visitChild.childId })
    .from(visitChild)
    .innerJoin(child, eq(child.id, visitChild.childId))
    .where(and(eq(visitChild.visitId, visitId), isNull(child.archivedAt)))
    .orderBy(asc(visitChild.confirmedAt), asc(child.name));
  return rows.map((r) => r.childId);
}

export interface MintBandsResult {
  /** Every band the sale now has, oldest first — the ones it already had included. */
  bands: BandRow[];
  /** The ones this call minted. */
  minted: BandRow[];
}

/**
 * Mint whatever bands the sale still owes, and nothing it already has.
 *
 * Idempotent by construction: it counts the sale's existing bands of each kind
 * against the plan and mints only the difference, so a second call — a band
 * reprint on a sale finalised while this deployment had no key — issues the
 * missing bands and never a duplicate. Kids bands take the visit's children in
 * the order they were confirmed, skipping any child already banded on this
 * sale; a child ticket with no named child gets a band with no name on it.
 *
 * @throws when there is no key or the station has no code prefix; the caller
 *   decides whether that stops anything (finalisation: it does not).
 */
/**
 * S2-13 — THE SUPERVISED CHILDREN'S LINES, which finalisation leaves alone.
 *
 * A drop-off or nanny child's cart line is minted by the till under the id of
 * its `pos.checkin` row (`schema/checkin.ts`), so its sale lines carry
 * `cart_line_id = checkin.id`. Those children's bands wait for the check-in
 * choice the prototype makes after payment (`pages/Till.tsx:finalizeSale`,
 * which prints only the non-drop-off kids): "Check in now" mints them through
 * this same function with `checkins`, "Leave as booked" mints nothing.
 */
async function supervisedCheckinsOf(
  db: Exec,
  operatorId: string,
  lines: readonly SaleLineRow[],
): Promise<Map<string, string | null>> {
  const cartLineIds = [...new Set(lines.map((l) => l.cartLineId).filter((id): id is string => !!id))];
  if (cartLineIds.length === 0) return new Map();
  const rows = await db
    .select({ id: checkin.id, childId: checkin.childId })
    .from(checkin)
    .where(and(eq(checkin.operatorId, operatorId), inArray(checkin.id, cartLineIds)));
  return new Map(rows.map((r) => [r.id, r.childId]));
}

export interface MintSaleBandsOptions {
  /**
   * S2-13 — mint the bands of THESE supervised children and nothing else:
   * one kids band on each one's line, named for its child. Idempotent per
   * line — a line that already has its band is skipped.
   */
  checkins?: readonly { id: string; childId: string | null }[];
}

export async function mintSaleBands(
  tx: Tx,
  saleRow: typeof sale.$inferSelect,
  stationPrefix: string,
  scope: { stationId: string | null; boxId: string | null; now: Date },
  options: MintSaleBandsOptions = {},
): Promise<MintBandsResult> {
  const key = currentBandKey();
  if (!key) throw new BandKeyMissingError();
  const allLines = await tx
    .select()
    .from(saleLine)
    .where(eq(saleLine.saleId, saleRow.id))
    .orderBy(asc(saleLine.lineNo));
  const allExisting = await tx
    .select()
    .from(band)
    .where(eq(band.saleId, saleRow.id))
    .orderBy(asc(band.createdAt), asc(band.id));

  const supervised = await supervisedCheckinsOf(tx, saleRow.operatorId, allLines);
  const isSupervised = (line: SaleLineRow): boolean => !!line.cartLineId && supervised.has(line.cartLineId);
  const requested = options.checkins ? new Map(options.checkins.map((c) => [c.id, c.childId])) : null;
  // SCRUM-1206 — a line a refund paid back in full admits nobody: it is owed
  // no band ("Print wristbands" on a band-less sale refunded by item).
  const refundedUnits = new Map<string, number>();
  for (const entry of (await tx.select({ lines: refund.lines }).from(refund).where(eq(refund.saleId, saleRow.id))).flatMap((r) => r.lines ?? [])) {
    if (!entry.restockOnly) refundedUnits.set(entry.saleLineId, (refundedUnits.get(entry.saleLineId) ?? 0) + entry.quantity);
  }
  const standing = (l: SaleLineRow): boolean => !refundedUnits.has(l.id) || refundedUnits.get(l.id)! < l.quantity;
  // The lines this call owes bands for: the named check-ins' lines, or every
  // line that is NOT a supervised child's.
  const lines = (requested
    ? allLines.filter((l) => !!l.cartLineId && requested.has(l.cartLineId))
    : allLines.filter((l) => !isSupervised(l))).filter(standing);
  const lineIds = new Set(lines.map((l) => l.id));
  const existing = allExisting.filter((b) => (b.saleLineId ? lineIds.has(b.saleLineId) : !requested));
  const plan = planBands(lines, await packageGateAccess(tx, lines));
  const have = { kid: existing.filter((b) => b.kind === 'kid').length, adult: existing.filter((b) => b.kind === 'adult').length };
  const seen = { kid: 0, adult: 0 };
  const owed = requested
    ? plan.filter((p) => !existing.some((b) => b.saleLineId === p.saleLineId && b.kind === p.kind))
    : plan.filter((p) => {
        seen[p.kind] += 1;
        return seen[p.kind] > have[p.kind];
      });
  if (owed.length === 0) return { bands: allExisting, minted: [] };

  // A supervised child's band is named by its check-in; every other kids band
  // takes the visit's children in order — never one of the supervised ones,
  // whose bands are theirs to mint at check-in.
  const supervisedChildren = new Set([...supervised.values()].filter((id): id is string => !!id));
  const bandedChildren = new Set(allExisting.map((b) => b.childId).filter((id): id is string => !!id));
  const children = requested
    ? []
    : (await visitChildrenOf(tx, saleRow.visitId)).filter(
        (id) => !bandedChildren.has(id) && !supervisedChildren.has(id),
      );

  const minted: BandRow[] = [];
  let at = scope.now.getTime();
  for (const planned of owed) {
    const id = newId();
    const childId =
      planned.kind !== 'kid'
        ? null
        : requested
          ? (planned.cartLineId ? (requested.get(planned.cartLineId) ?? null) : null)
          : (children.shift() ?? null);
    const [row] = await tx
      .insert(band)
      .values({
        id,
        operatorId: saleRow.operatorId,
        branchId: saleRow.branchId,
        saleId: saleRow.id,
        saleLineId: planned.saleLineId,
        memberId: saleRow.memberId,
        childId,
        kind: planned.kind,
        gateAccess: planned.gateAccess,
        code: mintBandCode(stationPrefix, ulidFromUuid(id), key),
        status: 'active',
        // A millisecond apart, so "oldest first" is the order they were minted.
        createdAt: new Date(at),
        updatedAt: new Date(at),
      })
      .returning();
    at += 1;
    if (!row) throw new Error('the band was not written');
    await tx.insert(bandEvent).values({
      id: newId(),
      bandId: row.id,
      kind: 'minted',
      stationId: scope.stationId,
      boxId: scope.boxId,
      // The facts of the issue. Never the code: it is a gate credential.
      detail: { saleId: saleRow.id, saleLineId: planned.saleLineId, childId, gateAccess: planned.gateAccess },
      createdAt: new Date(row.createdAt.getTime()),
    });
    minted.push(row);
  }
  return { bands: [...allExisting, ...minted], minted };
}

// --- Event bands (S2-20 E3) -------------------------------------------------------

export interface MintEventBandsInput {
  operatorId: string;
  branchId: string;
  /** The check-in that issues them, and the group the kid follows. */
  eventCheckinId: string;
  /** The saved child the till pre-filled the attendee from, when it did. */
  childId: string | null;
  memberId: string | null;
  /** A parent band too: the parent is staying (`parentAttending`). */
  parentAttending: boolean;
  stationPrefix: string;
  stationId: string | null;
  boxId: string | null;
  now: Date;
  /** The facts of the issue for the `minted` event: the event and the attendee. Never a code. */
  detail: Record<string, unknown>;
}

/**
 * THE BANDS AN EVENT CHECK-IN ISSUES (`checkInEventAttendee`,
 * mockApi.ts:3808-3837): a kid band always — no gate access, its own allergy
 * and diet lines on paper — and, when the parent is attending, a parent band
 * that operates the gate. Both name the check-in (`event_checkin_id`), which is
 * the group the kid follows in the occupancy count, and neither names a sale.
 * Event bands carry no credit (nothing is granted here).
 *
 * Idempotent like `mintSaleBands`: a band the check-in already has is not
 * minted again, so a reprint of a check-in made while this deployment had no
 * key issues what is missing and never a second band.
 *
 * @throws `BandKeyMissingError` when there is no key; the caller decides.
 */
export async function mintEventBands(
  tx: Tx,
  input: MintEventBandsInput,
): Promise<{ kid: BandRow; parent: BandRow | null; minted: BandRow[] }> {
  const key = currentBandKey();
  if (!key) throw new BandKeyMissingError();
  if (!input.stationPrefix) throw new Error('the station has no code prefix');
  const existing = await tx
    .select()
    .from(band)
    .where(eq(band.eventCheckinId, input.eventCheckinId))
    .orderBy(asc(band.createdAt), asc(band.id));
  let kid = existing.find((b) => b.kind === 'kid') ?? null;
  let parent = existing.find((b) => b.kind === 'adult') ?? null;
  const minted: BandRow[] = [];
  let at = input.now.getTime();
  const mint = async (kind: 'kid' | 'adult'): Promise<BandRow> => {
    const row = await mintOneEventBand(tx, input, key, kind, new Date(at));
    at += 1;
    minted.push(row);
    return row;
  };
  if (!kid) kid = await mint('kid');
  if (input.parentAttending && !parent) parent = await mint('adult');
  return { kid, parent, minted };
}

/**
 * SCRUM-1200 (wave 2) — THE ONE BAND A PARTY ARRIVAL ISSUES: a kids band for an
 * arriving child, an adult band for an arriving adult, on the arrival's own
 * event check-in. The same band as `mintEventBands` mints, one kind only.
 * Idempotent: a check-in that already has a band of that kind keeps it.
 *
 * @throws `BandKeyMissingError` when there is no key; the caller decides.
 */
export async function mintPartyArrivalBand(
  tx: Tx,
  input: Omit<MintEventBandsInput, 'parentAttending'>,
  kind: 'kid' | 'adult',
): Promise<BandRow> {
  const key = currentBandKey();
  if (!key) throw new BandKeyMissingError();
  if (!input.stationPrefix) throw new Error('the station has no code prefix');
  const [existing] = await tx
    .select()
    .from(band)
    .where(and(eq(band.eventCheckinId, input.eventCheckinId), eq(band.kind, kind)))
    .limit(1);
  if (existing) return existing;
  return mintOneEventBand(tx, { ...input, parentAttending: kind === 'adult' }, key, kind, input.now);
}

/** One event band, minted, signed and recorded: the kid band never opens the gate; the adult band does. */
async function mintOneEventBand(
  tx: Tx,
  input: MintEventBandsInput,
  key: NonNullable<ReturnType<typeof currentBandKey>>,
  kind: 'kid' | 'adult',
  at: Date,
): Promise<BandRow> {
  const id = newId();
  const [row] = await tx
    .insert(band)
    .values({
      id,
      operatorId: input.operatorId,
      branchId: input.branchId,
      saleId: null,
      eventCheckinId: input.eventCheckinId,
      saleLineId: null,
      memberId: input.memberId,
      childId: kind === 'kid' ? input.childId : null,
      kind,
      // The kid band never opens the gate; the parent band does.
      gateAccess: kind === 'adult',
      code: mintBandCode(input.stationPrefix, ulidFromUuid(id), key),
      status: 'active',
      createdAt: new Date(at),
      updatedAt: new Date(at),
    })
    .returning();
  if (!row) throw new Error('the band was not written');
  await tx.insert(bandEvent).values({
    id: newId(),
    bandId: row.id,
    kind: 'minted',
    stationId: input.stationId,
    boxId: input.boxId,
    // The facts of the issue. Never the code: it is a gate credential.
    detail: { ...input.detail, eventCheckinId: input.eventCheckinId, gateAccess: kind === 'adult' },
    createdAt: new Date(row.createdAt.getTime()),
  });
  return row;
}

/** No key, so no band. The sale still finalises; the answer says why no band printed. */
export class BandKeyMissingError extends Error {
  readonly code = 'BAND_KEY_MISSING';
  constructor() {
    super('This deployment has no band key, so no band can be issued');
    this.name = 'BandKeyMissingError';
  }
}

// --- Reading ------------------------------------------------------------------

/** A band as History and the sale detail show it: the short code, never the credential. */
export interface BandView {
  id: string;
  kind: 'kid' | 'adult';
  status: string;
  /** `T1-7KMQ4X` — what is printed under the QR and on the receipt. Not a credential. */
  shortCode: string | null;
  saleLineId: string | null;
  childId: string | null;
  childName: string | null;
  printedJobId: string | null;
  createdAt: string;
  /** SCRUM-1200 — who discarded it, when and why; null when it was never discarded. */
  discarded: BandDiscardView | null;
}

const asText = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** SCRUM-1200 — a discard's band event as History and a scan show it. */
export function discardViewOf(row: { createdAt: Date; detail: Record<string, unknown> }): BandDiscardView {
  return { at: row.createdAt.toISOString(), byName: asText(row.detail.byName), reason: asText(row.detail.reason) };
}

/**
 * SCRUM-1200 — the discard of each band that was discarded by staff (not
 * revoked by a refund), by band id: the `revoked` event whose detail says
 * `discarded`. Bands never discarded are absent.
 */
export async function bandDiscardsOf(db: Exec, bandIds: readonly string[]): Promise<Map<string, BandDiscardView>> {
  if (bandIds.length === 0) return new Map();
  const rows = await db
    .select({ bandId: bandEvent.bandId, createdAt: bandEvent.createdAt, detail: bandEvent.detail })
    .from(bandEvent)
    .where(
      and(
        inArray(bandEvent.bandId, [...bandIds]),
        eq(bandEvent.kind, 'revoked'),
        sql`(${bandEvent.detail} ->> 'discarded') = 'true'`,
      ),
    )
    .orderBy(desc(bandEvent.createdAt));
  const out = new Map<string, BandDiscardView>();
  for (const r of rows) if (!out.has(r.bandId)) out.set(r.bandId, discardViewOf(r));
  return out;
}

export async function bandsOfSale(db: Exec, saleId: string): Promise<BandView[]> {
  const rows = await db
    .select({ band, childName: child.name })
    .from(band)
    .leftJoin(child, eq(child.id, band.childId))
    .where(eq(band.saleId, saleId))
    .orderBy(asc(band.createdAt), asc(band.id));
  const discards = await bandDiscardsOf(
    db,
    rows.filter((r) => r.band.status === 'revoked').map((r) => r.band.id),
  );
  return rows.map(({ band: b, childName }) => ({
    id: b.id,
    kind: b.kind,
    status: b.status,
    shortCode: bandShortCode(b.code),
    saleLineId: b.saleLineId,
    childId: b.childId,
    childName: b.kind === 'kid' ? childName : null,
    printedJobId: b.printedJobId,
    createdAt: b.createdAt.toISOString(),
    discarded: discards.get(b.id) ?? null,
  }));
}

/**
 * The band a code or a short code names, inside one operator — History's
 * search box. A full code is matched exactly (the table stores it normalised);
 * a short code `T1-7KMQ4X` is matched on its prefix and the tail of its body,
 * which is how it was made. No signature check: the database is the authority
 * here, and History finds a band, it does not admit anybody.
 */
export async function findBandsByCode(
  db: Exec,
  operatorId: string,
  raw: string,
  branchId?: string,
): Promise<BandRow[]> {
  const scope = and(eq(band.operatorId, operatorId), branchId ? eq(band.branchId, branchId) : undefined);
  const parsed = parseBandCode(raw);
  if (parsed) {
    return db
      .select()
      .from(band)
      .where(and(scope, eq(band.code, normaliseBandCode(raw))))
      .limit(5);
  }
  const short = parseBandShortCode(raw);
  if (!short) return [];
  /**
   * The short code is the prefix and the LAST six body characters, so the
   * code it came from is exactly: the prefix, 21 body characters, the tail, a
   * dot and 12 signature characters. `_` matches one character and neither
   * `_` nor `%` can occur in a band code, so this pattern is exact rather than
   * a fuzzy search — it matches only codes of that precise shape.
   */
  const pattern = `${short.prefix}${'_'.repeat(BAND_CODE_BODY_LENGTH - short.tail.length)}${short.tail}.${'_'.repeat(BAND_CODE_SIGNATURE_LENGTH)}`;
  return db
    .select()
    .from(band)
    .where(and(scope, like(band.code, pattern)))
    .orderBy(asc(band.createdAt))
    .limit(20);
}

/** A counter identifies one wearer in its branch. A sale's buyer can be someone else. */
export async function readBandHolder(db: Exec, operatorId: string, branchId: string, key: string, mayReadEvents: boolean) {
  const matches = await findBandsByCode(db, operatorId, key, branchId);
  if (matches.length !== 1) return { found: false as const, ambiguous: matches.length > 1 };
  const row = matches[0]!;
  let name: string | null = null;
  let photoFileId: string | null = null;
  if (row.eventCheckinId && mayReadEvents) {
    const [event] = await db.select({ child: eventCheckin.childName, parent: eventCheckin.parentName })
      .from(eventCheckin).where(and(eq(eventCheckin.id, row.eventCheckinId),
        eq(eventCheckin.branchId, branchId), eq(eventCheckin.operatorId, operatorId)));
    name = (row.kind === 'kid' ? event?.child : event?.parent) ?? null;
  } else if (row.kind === 'kid') {
    const [stay] = await db.select({ name: checkin.childName, photoFileId: checkin.photoFileId })
      .from(checkin).where(and(eq(checkin.bandId, row.id), eq(checkin.operatorId, operatorId), eq(checkin.branchId, branchId)));
    name = stay?.name ?? null;
    photoFileId = stay?.photoFileId ?? null;
    if (!name && row.childId) {
      const [holder] = await db.select({ name: child.name }).from(child).where(eq(child.id, row.childId));
      name = holder?.name ?? null;
    }
  }
  const [line] = row.saleLineId ? await db.select({ hours: saleLine.stayHours }).from(saleLine)
    .where(eq(saleLine.id, row.saleLineId)) : [];
  const timed = Boolean(line?.hours && line.hours > 0);
  const entry = timed ? (await firstBandEntries(db, [row.id])).get(row.id) : null;
  // SCRUM-1205 — when the play ends (the gate's rule: first entrance, stay
  // hours, extra time applied to this band) and until when the exit still
  // lets the guest out without paying: the shared exit grace after it.
  let validUntil: Date | null = null;
  if (timed && entry) {
    const extra = await db.select({ minutes: saleExtensionBand.minutesAdded }).from(saleExtensionBand)
      .where(and(eq(saleExtensionBand.bandId, row.id), isNotNull(saleExtensionBand.appliedAt), isNull(saleExtensionBand.revokedAt)));
    validUntil = bandValidUntil(entry, line?.hours, extra.reduce((sum, e) => sum + e.minutes, 0));
  }
  // SCRUM-1200 — the band's short code, so the scan can offer Discard, and who discarded it.
  const discarded = row.status === 'revoked' ? ((await bandDiscardsOf(db, [row.id])).get(row.id) ?? null) : null;
  // SCRUM-1204 — the band and its sale, so the till can open Add Drop-Off on them.
  return { found: true as const, kind: row.kind, status: row.status, name, photoFileId, timed,
    entryAt: entry?.toISOString() ?? null, bandId: row.id, saleId: row.saleId,
    validUntil: validUntil?.toISOString() ?? null,
    exitGraceUntil: validUntil ? new Date(validUntil.getTime() + GATE_EXIT_GRACE_MINUTES * 60_000).toISOString() : null,
    shortCode: bandShortCode(row.code), discarded };
}

/** Mark a band's paper replaced by a new print job: the band, its id and its code stay. */
export async function recordBandReprint(
  tx: Tx,
  row: BandRow,
  input: { printJobId: string; reason: string; stationId: string | null; boxId: string | null; accountId: string },
): Promise<void> {
  await tx.update(band).set({ printedJobId: input.printJobId, updatedAt: new Date() }).where(eq(band.id, row.id));
  await tx.insert(bandEvent).values({
    id: newId(),
    bandId: row.id,
    kind: 'reprinted',
    stationId: input.stationId,
    boxId: input.boxId,
    detail: {
      printJobId: input.printJobId,
      // The paper this one replaces. Null when the band had never printed.
      replacedPrintJobId: row.printedJobId,
      reason: input.reason,
      accountId: input.accountId,
    },
  });
}

/**
 * Revoke a sale's active bands when a refund takes it fully refunded (S2-11).
 * The status becomes `revoked` and a `revoked` band_event names the refund; the
 * band's id and code stay, so the paper still in a guest's hand is a credential
 * the gate refuses tomorrow. A band already replaced or revoked is left as it
 * is. Called inside the refund's own transaction; returns the ids revoked, for
 * the refund's audit row.
 *
 * SCRUM-1206 — `saleLineIds`: only the bands of these lines, for a refund by
 * item that pays back a ticket line in full (Edit order's Remove or Replace):
 * that line's admission is gone, so its bands go, with the same event. A
 * part refund that leaves every line standing passes none and revokes nothing.
 */
export async function revokeSaleBands(
  tx: Tx,
  saleId: string,
  input: { refundId: string; reason: string; stationId: string | null; accountId: string; saleLineIds?: readonly string[] },
): Promise<string[]> {
  if (input.saleLineIds && input.saleLineIds.length === 0) return [];
  const rows = await tx
    .select()
    .from(band)
    .where(
      and(
        eq(band.saleId, saleId),
        eq(band.status, 'active'),
        ...(input.saleLineIds ? [inArray(band.saleLineId, [...input.saleLineIds])] : []),
      ),
    );
  if (rows.length === 0) return [];
  const now = new Date();
  for (const row of rows) {
    await tx.update(band).set({ status: 'revoked', updatedAt: now }).where(eq(band.id, row.id));
    await tx.insert(bandEvent).values({
      id: newId(),
      bandId: row.id,
      kind: 'revoked',
      stationId: input.stationId,
      boxId: null,
      // The refund that killed it, and why. Never the code — it is a credential.
      detail: { refundId: input.refundId, reason: input.reason, accountId: input.accountId },
      createdAt: now,
    });
  }
  return rows.map((r) => r.id);
}

/** The bands of several sales, for a lookup: which sale each belongs to. */
export async function saleIdsOfBands(db: Exec, bandIds: readonly string[]): Promise<string[]> {
  if (bandIds.length === 0) return [];
  const rows = await db.select({ saleId: band.saleId }).from(band).where(inArray(band.id, [...bandIds]));
  // S2-20 E3 — an event band has no sale to name.
  return [...new Set(rows.map((r) => r.saleId).filter((id): id is string => id !== null))];
}
