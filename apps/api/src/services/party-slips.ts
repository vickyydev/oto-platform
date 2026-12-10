import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  account,
  auditLog,
  box,
  boxState,
  branch,
  employee,
  partySlipBaseline,
  partySlipPrint,
  partySlipScheduleStart,
  prepSlipPrint,
  printJob,
  product,
  station,
  type Db,
} from '@oto/db';
import {
  PARTY_SLIP_COMPOSER,
  PARTY_CANCELLED,
  PartyKitchenPlanSchema,
  PartyPlanMenuItemSchema,
  PartyPlanBarItemSchema,
  PARTY_SLIP_STATIONS,
  businessDate,
  clockMinutes,
  clockOf,
  composePartySlips,
  isoDateInTz,
  newId,
  parseDayStart,
  partySlipsTime,
  reprintRootOf,
  wallClockMinutesInTz,
  type PartyKitchenPlan,
  type PartySlipHeld,
  type PartySlipLine,
  type PartySlipRecordView,
  type PartySlipStation,
  type PartySlipStatus,
  type PartySlipTrigger,
  type PartySlipsPrintAnswer,
  type PartySlipsView,
  type PrintJobStatus,
  partyPrepSlips,
  partySlipFingerprint,
  prepSlipTargets,
  type PartySlipDocument,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { boxSettings, inProcessBox } from './box';
import { JobFailedError } from './job-failure';
import { resolveItemPrepStations } from './menu';
import {
  eventStandingAtBranches,
  getBranchEvent,
  getEventAtBranches,
  listEventPackagesOn,
  OtoAppSeamNotGrantedError,
  type SeamEvent,
} from './otoapp-events';
import { partyKitchenOfRow, partyPlanOfRow, readPartyPlan, type PartyPlanSource } from './party-plan';
import { overlayPartyEdits, partyLedgersOf } from './party-tab';
import { nextPartyChangeRun, partySlipsLastGiven, writePrepSlips } from './prep-slips';
import { routeOnBox } from './print';
import { writeJob, type JobScope } from './sale-printing';
import { withTx, type Exec, type OpContext, type Tx } from './tx';

/**
 * SCRUM-805 — A PARTY'S KITCHEN AND BAR SLIPS AT A SET TIME (birthday plan §5;
 * the owner's decision 3 of 2026-11-09).
 *
 * At each party's slip time on its day — the BEO's own, 11:00 when it names
 * none — `job:parties.slips` prints the party's kitchen slip and bar slip once,
 * from the set menu and bar plan the OTO App publishes for it
 * (`readPartyPlan`, the SCRUM-804 reader), to the kitchen and bar printers of
 * the station the branch names (`core.branch.party_slips_station_id`). "Print
 * party slips now" on the party page prints them again.
 *
 * SCRUM-1200 — no single till is named any more: the slips go through the till
 * the party was booked at, else any till of the branch whose box is online, and
 * a press through the till it is pressed at (`partySlipTillOf`). With no till
 * online the job's run waits, recording nothing, and the next tick tries again.
 *
 * ONE RUN, ONE ROW PER STATION (`pos.party_slip_print`), under a transaction
 * lock on the party's day, so the job on two instances, or the job and a press
 * at the same moment, make one run each and never the same run twice:
 *
 *   - `printed` — queued to the station's printer of its kind, exactly as a
 *     sale's prep ticket is (`writeJob`): a print job row and the box command,
 *     the content fetched by the box from the record (`buildPrintDocument`);
 *   - `no_printer` — no station named for the park, or the named station has
 *     no printer of that kind: nothing is queued, the party page says so (the
 *     owner: "until a station is tagged for a park, the job records no
 *     printer");
 *   - `nothing_to_print` — the plan has nothing for that station.
 *
 * The job prints a party once a day: once its own scheduled run is recorded
 * for the party's day, it leaves the party alone. A press of "Print party
 * slips now" is a reprint and never stands in for that run: the plan prints at
 * the slip time and keeps the button for a reprint (§5). A press always prints.
 *
 * SCRUM-906 — the slips are composed from the party's KITCHEN PLAN, with or
 * without a package (the owner's decision 8): every line, the cake, the bar's
 * lines (`readPartyPlan`'s `kitchen`). A party with none has nothing to print.
 */

/** Named once: the runner, the tests, the Health page. */
export const PARTY_SLIPS_JOB = 'job:parties.slips';

type SlipRow = typeof partySlipPrint.$inferSelect;
type StationRow = typeof station.$inferSelect;

interface BranchRow {
  id: string;
  operatorId: string;
  name: string;
  timezone: string;
  businessDayStart: string;
  partySlipsStationId: string | null;
}

async function branchOf(db: Exec, operatorId: string, branchId: string): Promise<BranchRow> {
  const [row] = await db
    .select({
      id: branch.id,
      operatorId: branch.operatorId,
      name: branch.name,
      timezone: branch.timezone,
      businessDayStart: branch.businessDayStart,
      partySlipsStationId: branch.partySlipsStationId,
    })
    .from(branch)
    .where(and(eq(branch.id, branchId), eq(branch.operatorId, operatorId)))
    .limit(1);
  if (!row) throw errors.notFound('Branch not found');
  return row;
}

// --- Which till sends a party's slips (SCRUM-1200) ----------------------------------

/** The audit action a party booked at the till is recorded under (`party-booking.ts`'s `PARTY_BOOKING_ACTION`). */
export const PARTY_BOOKED_AT_TILL_ACTION = 'party.booking.create';

/**
 * The till a party was booked at: the station its booking's audit row keeps
 * (`createPartyBooking`). Null for a party booked in the OTO App, or at the till
 * before the booking kept its till.
 */
async function bookedTillIdOf(db: Exec, operatorId: string, eventId: string): Promise<string | null> {
  const [row] = await db
    .select({ after: auditLog.after })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.operatorId, operatorId),
        eq(auditLog.action, PARTY_BOOKED_AT_TILL_ACTION),
        eq(auditLog.entityType, 'party'),
        eq(auditLog.entityId, eventId.toLowerCase()),
      ),
    )
    .orderBy(asc(auditLog.createdAt))
    .limit(1);
  const id = (row?.after as { stationId?: unknown } | null | undefined)?.stationId;
  return typeof id === 'string' ? id : null;
}

/**
 * Whether a station's counter box can take a print now — the rule the Console's
 * kiosk tile reads a box by (`kiosk-staff.ts` `boxOnline`): not archived, not
 * switched offline, and the agent's own answer where it runs in this process,
 * else a heartbeat within the box settings' offline window. On the wall clock:
 * a heartbeat is a fact of this moment, whatever time a job is asked about.
 */
function boxOnlineNow(row: { boxId: string; lastHeartbeatAt: Date | null; archivedAt: Date | null; offline: boolean | null }): boolean {
  if (row.archivedAt || row.offline) return false;
  const agent = inProcessBox(row.boxId);
  if (agent) return agent.state.linkUp && !agent.state.offline;
  return !!row.lastHeartbeatAt && Date.now() - row.lastHeartbeatAt.getTime() <= boxSettings().offlineAfterS * 1000;
}

interface StationOnline {
  row: StationRow;
  online: boolean;
}

/** The branch's live stations with a counter box, lowest-named first, each with whether its box is online now. */
async function stationsWithBoxesOf(db: Exec, b: Pick<BranchRow, 'id' | 'operatorId'>): Promise<StationOnline[]> {
  const rows = await db
    .select({
      station,
      boxId: box.id,
      lastHeartbeatAt: box.lastHeartbeatAt,
      archivedAt: box.archivedAt,
      offline: boxState.offline,
    })
    .from(station)
    .innerJoin(box, eq(box.id, station.boxId))
    .leftJoin(boxState, eq(boxState.boxId, box.id))
    .where(and(eq(station.branchId, b.id), eq(station.operatorId, b.operatorId), isNull(station.archivedAt)))
    .orderBy(asc(station.name), asc(station.id));
  return rows.map((r) => ({ row: r.station, online: boxOnlineNow(r) }));
}

export interface PartySlipTill {
  /** The till the slips go through first: the one the party was booked at, else the one the branch names. */
  preferred: StationRow | null;
  /**
   * The till they go through now: the first online of the preferred and then the
   * branch's tills, lowest-named first — the first of those with a printer for
   * every slip the run has, when one has.
   */
  online: StationRow | null;
  /** The first of those, online or not: where a slip that cannot wait is queued, printing once its box is back. */
  first: StationRow | null;
}

/**
 * SCRUM-1200 — WHICH TILL SENDS A PARTY'S KITCHEN AND BAR SLIPS. No single till
 * is named for them: a party's slips go through the till that made its booking,
 * and either till can send them (both reach the same kitchen and bar printers).
 *
 *   - a party booked at a till: that till, while its box is online; else any
 *     other till of the branch whose box is online, lowest-named first;
 *   - a party booked in the OTO App: the till the branch names for party slips
 *     (`core.branch.party_slips_station_id`), if it names one and its box is
 *     online — the setting is a first choice only, no longer required — else
 *     any till of the branch whose box is online, lowest-named first.
 *
 * An online till with no printer for a slip the run has is passed over for the
 * next online one that has every printer the run needs, so a till set up
 * without the kitchen or bar printer never keeps a slip from them; when none
 * has them all, the first online takes the run and records what it cannot print.
 *
 * `online` null: no till of the branch is online. A press of "Print party
 * slips now" never asks this: it goes through the till it is pressed at.
 */
export async function partySlipTillOf(
  db: Exec,
  b: BranchRow,
  eventId: string,
  /** The slips the run has, kitchen and/or bar: the printers the till should reach. */
  needs: readonly PartySlipStation[] = [],
): Promise<PartySlipTill> {
  const all = await stationsWithBoxesOf(db, b);
  const booked = await bookedTillIdOf(db, b.operatorId, eventId);
  const bookedRow = booked ? all.find((s) => s.row.id === booked && s.row.kind === 'till') : undefined;
  // The named station keeps whatever kind the Console allowed it to be.
  const namedRow = !bookedRow && b.partySlipsStationId ? all.find((s) => s.row.id === b.partySlipsStationId) : undefined;
  const preferred = bookedRow ?? namedRow;
  const ordered = [...(preferred ? [preferred] : []), ...all.filter((s) => s.row.kind === 'till' && s !== preferred)];
  const online = ordered.filter((s) => s.online);
  let chosen = online[0]?.row ?? null;
  if (needs.length > 0) {
    for (const s of online) {
      let reaches = true;
      for (const st of needs) if (!(await routeOnBox(db, s.row.boxId!, st, s.row.id))) reaches = false;
      if (reaches) {
        chosen = s.row;
        break;
      }
    }
  }
  return { preferred: preferred?.row ?? null, online: chosen, first: ordered[0]?.row ?? null };
}

/** A station that a till pressing "Print party slips now" names: a live station of the branch with a box, or null. */
async function pressedTillOf(db: Exec, b: BranchRow, stationId: string | null | undefined): Promise<StationRow | null> {
  if (!stationId) return null;
  const [row] = await db
    .select()
    .from(station)
    .where(
      and(eq(station.id, stationId), eq(station.branchId, b.id), eq(station.operatorId, b.operatorId), isNull(station.archivedAt)),
    )
    .limit(1);
  return row?.boxId ? row : null;
}

/** The party as the party page shows it: the OTO App's event with the till's edits laid over. */
async function partyShown(db: Exec, branchId: string, eventId: string): Promise<SeamEvent | null> {
  const event = await getBranchEvent(db, { branchId, eventId });
  if (!event || event.type !== 'party') return null;
  const ledgers = (await partyLedgersOf(db, { branchId, eventIds: [event.id] })).get(event.id);
  return ledgers ? overlayPartyEdits(event, ledgers.edits) : event;
}

/**
 * SCRUM-906 — the composer a station's slip is read under: the slip composer's
 * generation and the shape the OTO App published the plan in. Either changing
 * makes an unchanged plan print differently, so neither is ever taken for a
 * change of the plan (see `printPartySlipChanges`).
 */
export const partySlipComposerOf = (source: PartyPlanSource): string => `${PARTY_SLIP_COMPOSER}:${source}`;

/** The till codes a kitchen plan names, set menu and bar alike. */
const codesOf = (kitchen: Pick<PartyKitchenPlan, 'setMenu' | 'barItems'>): string[] =>
  [...kitchen.setMenu, ...kitchen.barItems].map((m) => m.productCode).filter((c): c is string => !!c);

/**
 * Where each till product the set menu names prints, by its code: the item's
 * override, else its category's — `resolveItemPrepStations`, the rule a sale's
 * prep ticket is routed by. A code no live product of the operator carries is
 * absent, and its line is the kitchen's by name.
 */
async function prepStationsByCode(
  db: Exec,
  operatorId: string,
  codes: readonly string[],
): Promise<Map<string, 'kitchen' | 'bar' | 'none'>> {
  const wanted = [...new Set(codes)];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select()
    .from(product)
    .where(and(eq(product.operatorId, operatorId), inArray(product.code, wanted), isNull(product.archivedAt)));
  const resolved = await resolveItemPrepStations(db, rows);
  const out = new Map<string, 'kitchen' | 'bar' | 'none'>();
  for (const row of rows) {
    const prep = resolved.get(row.id);
    if (row.code && prep) out.set(row.code, prep);
  }
  return out;
}

/** "HH:MM" of an instant on the park's clock. */
const clockAt = (instant: Date, timezone: string): string => clockOf(wallClockMinutesInTz(instant, timezone));

/** Kitchen first, then bar, newest run first. */
const STATION_ORDER: Record<PartySlipStation, number> = { kitchen: 0, bar: 1 };

/** A party's slips on its day, newest run first, as the party page shows them. */
async function slipRecordsOf(
  db: Exec,
  q: { eventId: string; partyDate: string; timezone: string },
): Promise<PartySlipRecordView[]> {
  const rows = await db
    .select({
      slip: partySlipPrint,
      jobStatus: printJob.status,
      name: employee.name,
      nickname: employee.nickname,
    })
    .from(partySlipPrint)
    .leftJoin(printJob, eq(printJob.id, partySlipPrint.printJobId))
    .leftJoin(account, eq(account.id, partySlipPrint.requestedByAccountId))
    .leftJoin(employee, eq(employee.id, account.employeeId))
    .where(and(eq(partySlipPrint.eventId, q.eventId.toLowerCase()), eq(partySlipPrint.partyDate, q.partyDate)));
  const tills = rows.length > 0 ? await tillNamesByRun(db, q) : new Map<number, string>();
  return rows
    .sort((a, b) => b.slip.run - a.slip.run || STATION_ORDER[a.slip.station] - STATION_ORDER[b.slip.station])
    .map((r) => ({
      ...recordViewOf(r.slip, q.timezone, (r.jobStatus as PrintJobStatus | null) ?? null, r.nickname ?? r.name ?? null),
      tillName: tills.get(r.slip.run) ?? null,
    }));
}

/**
 * SCRUM-1200 — the till each run of a party's slips on its day went through,
 * by run: the station its `party.slips_print` audit row names, written in the
 * run's own transaction. A run no till took is absent.
 */
async function tillNamesByRun(db: Exec, q: { eventId: string; partyDate: string }): Promise<Map<number, string>> {
  const rows = await db
    .select({ after: auditLog.after })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.action, 'party.slips_print'),
        eq(auditLog.entityType, 'party'),
        eq(auditLog.entityId, q.eventId.toLowerCase()),
      ),
    );
  const byRun = new Map<number, string>();
  for (const r of rows) {
    const after = (r.after ?? {}) as { partyDate?: unknown; run?: unknown; stationId?: unknown };
    if (after.partyDate === q.partyDate && typeof after.run === 'number' && typeof after.stationId === 'string') {
      byRun.set(after.run, after.stationId);
    }
  }
  if (byRun.size === 0) return new Map();
  const names = await db
    .select({ id: station.id, name: station.name })
    .from(station)
    .where(inArray(station.id, [...new Set(byRun.values())]));
  const nameOf = new Map(names.map((n) => [n.id, n.name]));
  return new Map([...byRun].flatMap(([run, id]) => (nameOf.has(id) ? [[run, nameOf.get(id)!] as const] : [])));
}

function recordViewOf(
  slip: SlipRow,
  timezone: string,
  jobStatus: PrintJobStatus | null,
  requestedByName: string | null,
): PartySlipRecordView {
  return {
    id: slip.id,
    station: slip.station,
    run: slip.run,
    trigger: slip.trigger,
    status: slip.status,
    at: clockAt(slip.printedAt ?? slip.createdAt, timezone),
    printJobId: slip.printJobId,
    jobStatus,
    requestedByName,
    createdAt: slip.createdAt.toISOString(),
  };
}

/**
 * A party's slips on its day: its slip time, the till they go through first
 * (SCRUM-1200: the one it was booked at, else the one the park names), the
 * newest run's slip per station and every run, and whether they wait for a
 * till to come online. For `GET /parties/:id` and the print answer.
 */
export async function partySlipsView(
  db: Exec,
  q: {
    operatorId: string;
    branchId: string;
    eventId: string;
    plan: Pick<PartyKitchenPlan, 'partyDate' | 'kitchen'>;
    /** SCRUM-1200 — the moment asked about; without it the slips are never said to wait. */
    now?: Date;
    /** SCRUM-1200 — a cancelled or archived party: the job prints nothing for it, so nothing waits. */
    cancelled?: boolean;
  },
): Promise<PartySlipsView> {
  const b = await branchOf(db, q.operatorId, q.branchId);
  const till = await partySlipTillOf(db, b, q.eventId);
  const records = await slipRecordsOf(db, { eventId: q.eventId, partyDate: q.plan.partyDate, timezone: b.timezone });
  const latestOf = (st: PartySlipStation) => records.find((r) => r.station === st) ?? null;
  const slipsTime = partySlipsTime(q.plan);
  // The job's run is due today and not made, and no till is online to make it: the slips wait.
  const waitingForTill =
    !!q.now &&
    !q.cancelled &&
    !till.online &&
    !records.some((r) => r.trigger === 'schedule') &&
    q.plan.partyDate === businessDate(q.now, b.timezone, parseDayStart(b.businessDayStart)) &&
    clockMinutes(slipsTime)! <= wallClockMinutesInTz(q.now, b.timezone);
  return {
    partyDate: q.plan.partyDate,
    slipsTime,
    station: till.preferred ? { id: till.preferred.id, name: till.preferred.name } : null,
    waitingForTill,
    latest: { kitchen: latestOf('kitchen'), bar: latestOf('bar') },
    records,
  };
}

// --- Printing one run --------------------------------------------------------------

export interface PrintPartySlipsInput {
  operatorId: string;
  branchId: string;
  eventId: string;
  trigger: PartySlipTrigger;
  /** Who pressed "Print party slips now"; null for the job. */
  actorAccountId: string | null;
  /** SCRUM-1200 — the till "Print party slips now" was pressed at: the slips go through it. */
  stationId?: string | null;
  /** The press, or the job's tick: a press again under the same id answers the run it made. */
  actionId: string;
  requestId?: string;
  now: Date;
}

export type PrintPartySlipsResult =
  | { outcome: 'printed'; run: number; partyDate: string; plan: PartyKitchenPlan; slips: SlipRow[]; replayed: boolean }
  /** The job found its own scheduled run already recorded for the party's day. */
  | { outcome: 'already' }
  /** The job leaves a cancelled or archived party alone. */
  | { outcome: 'skipped' }
  /** SCRUM-1200 — the job found no till of the branch online: nothing recorded, the next tick tries again. */
  | { outcome: 'waiting' };

/** Refused: the OTO App publishes no kitchen plan for this party, so there is nothing to print. */
export const PARTY_NO_PLAN = {
  code: 'PARTY_NO_PLAN',
  message: 'The OTO App has no kitchen plan or package for this party, so it has no kitchen or bar slips to print',
} as const;

// --- What each station holds, and under which composer (SCRUM-906) ------------------

type BaselineRow = typeof partySlipBaseline.$inferSelect;
const ComposePlanSchema = PartyKitchenPlanSchema.pick({
  setMenu: true, barItems: true, kitchen: true, counts: true, cake: true, adultsMode: true,
}).extend({
  setMenu: z.array(PartyPlanMenuItemSchema.omit({ lineId: true, unitPriceSatang: true, onTillMenu: true })),
  barItems: z.array(PartyPlanBarItemSchema.pick({ productCode: true, name: true, qty: true, note: true })),
});
const ComposeInputSchema = z.object({
  version: z.literal(1),
  plan: ComposePlanSchema.nullable(),
  partyName: z.string(),
  location: z.string().nullable(),
  prepStations: z.record(z.string(), z.enum(['kitchen', 'bar', 'none']).nullable()),
}).strict();
type ComposeInput = z.infer<typeof ComposeInputSchema>;
interface HeldLines {
  lines: PartySlipLine[];
  orderRef: string;
  /** Serializable semantic input, not a reconstruction from rendered text. */
  composeInput?: ComposeInput;
}

/** Read the supported complete snapshot; old/malformed JSON needs the historical fallback. */
export function partySlipComposeInputOf(value: unknown): ComposeInput | null {
  const parsed = ComposeInputSchema.safeParse(value);
  if (!parsed.success) return null;
  const input = parsed.data;
  if (input.plan && codesOf(input.plan).some((code) => !Object.hasOwn(input.prepStations, code))) return null;
  return input;
}

/**
 * SCRUM-1097 — a snapshot recorded before the plan named the adults' food (a
 * slip composed by an earlier composer, or by this one from a view before app
 * migration 0065) takes the mode the plan names now. The mode was not on the
 * plan then, so nobody changed it: the release, or the OTO App's view arriving,
 * is not a change, and the kitchen is not sent the warning for it alone. A
 * snapshot that names a mode keeps its own, so a real change of it is one.
 */
function withAdultsModeSince(recorded: ComposeInput, now: ComposeInput): ComposeInput {
  if (!recorded.plan || recorded.plan.adultsMode !== undefined || now.plan?.adultsMode === undefined) return recorded;
  return { ...recorded, plan: { ...recorded.plan, adultsMode: now.plan.adultsMode } };
}

/** Whether a station's snapshot was recorded before the plan named the adults' food, which it names now. */
function adultsModeNewSince(mark: BaselineRow | undefined, now: ComposeInput): boolean {
  if (now.plan?.adultsMode === undefined) return false;
  const recorded = partySlipComposeInputOf((mark?.held as HeldLines | null)?.composeInput);
  return !!recorded?.plan && recorded.plan.adultsMode === undefined;
}

function composeInputOf(
  plan: PartyKitchenPlan | null,
  party: { title: string; location: string | null } | null,
  prep: ReadonlyMap<string, 'kitchen' | 'bar' | 'none'> = new Map(),
): ComposeInput {
  const input = partySlipComposeInputOf({
    version: 1,
    plan,
    partyName: party?.title ?? '',
    location: party?.location ?? null,
    prepStations: Object.fromEntries((plan ? [...new Set(codesOf(plan))] : []).map((code) => [code, prep.get(code) ?? null])),
  });
  if (!input) throw new Error('The party slip compose input could not be recorded');
  return input;
}

function composeRecorded(input: ComposeInput, printedAt: string): Record<PartySlipStation, PartySlipDocument | null> {
  return input.plan ? composePartySlips({
    ...input,
    plan: input.plan,
    printedAt,
    prepStationOf: (code) => input.prepStations[code] ?? null,
  }) : { kitchen: null, bar: null };
}

const asHeld = (document: PartySlipDocument | null): PartySlipHeld | null => document
  ? { fingerprint: partySlipFingerprint(document), lines: document.lines, orderRef: document.orderRef }
  : null;

/**
 * Which slip each station was last given for a party on its day — the rule
 * `partySlipsLastGiven` (`prep-slips.ts`) reads the slip by: the newest
 * printing of the party's slips, or its newest change run when that is as new
 * or newer — named "print:<run>", "change:<run>", or "none".
 */
async function heldSourcesOf(db: Exec, q: { eventId: string; partyDate: string }): Promise<{ sources: Record<PartySlipStation, string>; cancelledEmpty: Record<PartySlipStation, boolean> }> {
  const eventId = q.eventId.toLowerCase();
  const printed = await db
    .select({ station: partySlipPrint.station, run: partySlipPrint.run, createdAt: partySlipPrint.createdAt })
    .from(partySlipPrint)
    .where(and(eq(partySlipPrint.eventId, eventId), eq(partySlipPrint.partyDate, q.partyDate)))
    .orderBy(asc(partySlipPrint.createdAt), asc(partySlipPrint.run));
  const changed = await db
    .select({
      station: prepSlipPrint.station, run: prepSlipPrint.run, createdAt: prepSlipPrint.createdAt,
      variant: prepSlipPrint.variant,
      cancelled: sql<boolean>`coalesce((${prepSlipPrint.document}->'details') @> ${JSON.stringify([PARTY_CANCELLED])}::jsonb, false)`,
    })
    .from(prepSlipPrint)
    .where(and(eq(prepSlipPrint.eventId, eventId), eq(prepSlipPrint.partyDate, q.partyDate)))
    .orderBy(asc(prepSlipPrint.createdAt), asc(prepSlipPrint.run));
  const out: Record<PartySlipStation, string> = { kitchen: 'none', bar: 'none' };
  const cancelledEmpty: Record<PartySlipStation, boolean> = { kitchen: false, bar: false };
  for (const st of PARTY_SLIP_STATIONS) {
    const lastPrinted = printed.filter((r) => r.station === st).at(-1);
    const runs = changed.filter((r) => r.station === st);
    const lastRun = runs.at(-1)?.run ?? null;
    const changeAt = lastRun === null ? null : (runs.find((r) => r.run === lastRun)?.createdAt ?? null);
    const printedAt = lastPrinted?.createdAt ?? null;
    if (lastRun !== null && changeAt && (!printedAt || changeAt.getTime() >= printedAt.getTime())) {
      out[st] = `change:${lastRun}`;
      const lastChange = runs.filter((r) => r.run === lastRun);
      cancelledEmpty[st] = !lastChange.some((r) => r.variant === 'updated')
        && lastChange.some((r) => r.variant === 'void' && r.cancelled);
    } else if (lastPrinted) {
      out[st] = `print:${lastPrinted.run}`;
    }
  }
  return { sources: out, cancelledEmpty };
}

async function baselinesOf(db: Exec, q: { eventId: string; partyDate: string }): Promise<Partial<Record<PartySlipStation, BaselineRow>>> {
  const rows = await db
    .select()
    .from(partySlipBaseline)
    .where(and(eq(partySlipBaseline.eventId, q.eventId.toLowerCase()), eq(partySlipBaseline.partyDate, q.partyDate)));
  return Object.fromEntries(rows.map((r) => [r.station, r]));
}

/** Keep explicit empty input too: a later returned plan must compare against nothing. */
const heldOf = (document: Pick<PartySlipDocument, 'lines' | 'orderRef'> | null, composeInput: ComposeInput): HeldLines => ({
  lines: document ? [...document.lines] : [],
  orderRef: document?.orderRef ?? composeInput.partyName,
  composeInput,
});

/**
 * Mark a station beside each print/change, or normalize its previous semantic
 * snapshot without printing (`rebased` true). A historical mark without usable
 * input retains its explicit one-time rebase to current composition.
 */
async function markHeld(
  tx: Tx,
  scope: { operatorId: string; branchId: string; eventId: string; partyDate: string },
  marks: { station: PartySlipStation; composer: string; source: string; rebased: boolean; fingerprint: string; held: HeldLines | null }[],
): Promise<void> {
  for (const m of marks) {
    await tx
      .insert(partySlipBaseline)
      .values({
        id: newId(),
        operatorId: scope.operatorId,
        branchId: scope.branchId,
        eventId: scope.eventId.toLowerCase(),
        partyDate: scope.partyDate,
        station: m.station,
        composer: m.composer,
        source: m.source,
        rebased: m.rebased,
        fingerprint: m.fingerprint,
        held: m.held,
      })
      .onConflictDoUpdate({
        target: [partySlipBaseline.eventId, partySlipBaseline.partyDate, partySlipBaseline.station],
        set: {
          composer: m.composer,
          source: m.source,
          rebased: m.rebased,
          fingerprint: m.fingerprint,
          held: m.held,
          updatedAt: new Date(),
        },
      });
  }
}

/**
 * ONE RUN of a party's slips, inside the caller's transaction: the kitchen
 * slip and the bar slip composed from the plan, each queued to the named
 * station's printer of its kind or recorded as not queued, and an audit row.
 */
export async function printPartySlips(tx: Tx, input: PrintPartySlipsInput): Promise<PrintPartySlipsResult> {
  const read = await readPartyPlan(tx, { branchId: input.branchId, eventId: input.eventId });
  if (read.status === 'seam_not_granted') {
    const missing = new OtoAppSeamNotGrantedError(['SELECT on the OTO App event packages view']);
    throw new AppError(503, 'EVENTS_SEAM_NOT_GRANTED', missing.message, { missing: missing.missing });
  }
  const plan = read.kitchen;
  if (!plan) throw new AppError(409, PARTY_NO_PLAN.code, PARTY_NO_PLAN.message);
  const eventId = plan.eventId.toLowerCase();
  const partyDate = plan.partyDate;

  // One run at a time per party and day: the job on two instances, or the job
  // and a press, decide one after the other on what the last one recorded.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`party-slips:${eventId}:${partyDate}`}, 0))`);
  const earlier = await tx
    .select()
    .from(partySlipPrint)
    .where(and(eq(partySlipPrint.eventId, eventId), eq(partySlipPrint.partyDate, partyDate)));
  const pressed = earlier.filter((r) => r.trigger === 'reprint' && r.actionId === input.actionId);
  if (input.trigger === 'reprint' && pressed.length > 0) {
    const run = pressed[0]!.run;
    return { outcome: 'printed', run, partyDate, plan, slips: earlier.filter((r) => r.run === run), replayed: true };
  }
  // The job's own run for the day, never a press, is what it does once.
  if (input.trigger === 'schedule' && earlier.some((r) => r.trigger === 'schedule')) return { outcome: 'already' };

  const party = await partyShown(tx, input.branchId, eventId);
  if (!party) throw errors.notFound('Party not found');
  if (input.trigger === 'schedule' && (party.archived || party.status === 'cancelled')) return { outcome: 'skipped' };

  const b = await branchOf(tx, input.operatorId, input.branchId);
  const prep = await prepStationsByCode(tx, input.operatorId, codesOf(plan));
  const composeInput = composeInputOf(plan, party, prep);
  const documents = composePartySlips({
    plan,
    partyName: party.title,
    location: party.location,
    prepStationOf: (code) => prep.get(code) ?? null,
    printedAt: clockAt(input.now, b.timezone),
  });
  // SCRUM-1200 — a press goes through the till it is pressed at; the job, and a press
  // from no till, through the party's till while online, else any till online. With
  // none online the job's run waits for the next tick; a press from no till is queued
  // to the first choice, printing once its box is back.
  const pressedAt = input.trigger === 'reprint' ? await pressedTillOf(tx, b, input.stationId) : null;
  const till = pressedAt ? null : await partySlipTillOf(tx, b, eventId, PARTY_SLIP_STATIONS.filter((st) => documents[st]));
  if (input.trigger === 'schedule' && !till?.online) return { outcome: 'waiting' };
  const named = pressedAt ?? till?.online ?? till?.first ?? null;

  const run = earlier.reduce((most, r) => Math.max(most, r.run), 0) + 1;
  const slips: SlipRow[] = [];
  for (const [index, st] of PARTY_SLIP_STATIONS.entries()) {
    const document = documents[st];
    const id = newId();
    const base = {
      id,
      operatorId: input.operatorId,
      branchId: input.branchId,
      eventId,
      partyDate,
      station: st,
      run,
      trigger: input.trigger,
      requestedByAccountId: input.actorAccountId,
      actionId: input.actionId,
    };
    const routed =
      document && named?.boxId ? await routeOnBox(tx, named.boxId, st, named.id) : null;
    let status: PartySlipStatus;
    let printJobId: string | null = null;
    if (!document) status = 'nothing_to_print';
    else if (!routed || !named) status = 'no_printer';
    else {
      // A press after a slip that printed is a copy of it, named as History names one.
      const before = earlier
        .filter((r) => r.station === st && r.printJobId)
        .sort((a, b2) => b2.run - a.run)[0];
      const [original] = before?.printJobId
        ? await tx.select().from(printJob).where(eq(printJob.id, before.printJobId)).limit(1)
        : [];
      const scope: JobScope = {
        operatorId: input.operatorId,
        branchId: input.branchId,
        saleId: null,
        stationRow: named,
        actorAccountId: input.actorAccountId,
        actionId: input.actionId,
        requestId: input.requestId,
        now: input.now,
      };
      const job = await writeJob(
        tx,
        scope,
        {
          kind: st === 'kitchen' ? 'kitchen_ticket' : 'bar_ticket',
          subjectType: 'party_slip',
          subjectId: id,
          ...(input.trigger === 'reprint'
            ? {
                reprintOf: original ? reprintRootOf({ id: original.id, reprintOf: original.reprintOf }) : null,
                reprintReason: 'Print party slips now',
              }
            : {}),
        },
        index,
      );
      status = job.status === 'queued' ? 'printed' : 'no_printer';
      printJobId = status === 'printed' ? job.id : null;
    }
    const [row] = await tx
      .insert(partySlipPrint)
      .values({
        ...base,
        status,
        printJobId,
        document: document ?? null,
        printedAt: status === 'printed' ? input.now : null,
      })
      .returning();
    slips.push(row!);
  }
  // SCRUM-906: what each station now holds, under the composer that printed it.
  await markHeld(
    tx,
    { operatorId: input.operatorId, branchId: input.branchId, eventId, partyDate },
    PARTY_SLIP_STATIONS.map((st) => ({
      station: st,
      composer: partySlipComposerOf(read.source),
      source: `print:${run}`,
      rebased: false,
      fingerprint: partySlipFingerprint(documents[st]),
      held: heldOf(documents[st], composeInput),
    })),
  );

  await audit.record(tx, {
    actorAccountId: input.actorAccountId,
    operatorId: input.operatorId,
    branchId: input.branchId,
    action: 'party.slips_print',
    entityType: 'party',
    entityId: eventId,
    actionId: input.actionId,
    requestId: input.requestId,
    after: {
      partyDate,
      run,
      trigger: input.trigger,
      stationId: named?.id ?? null,
      slips: slips.map((s) => ({ id: s.id, station: s.station, status: s.status, printJobId: s.printJobId })),
    },
  });
  return { outcome: 'printed', run, partyDate, plan, slips, replayed: false };
}

/**
 * `POST /parties/:id/slips/print` — "Print party slips now": a new run,
 * whatever ran before. The answer is made inside the run's transaction, so an
 * `Idempotency-Key` stores the answer the route gives and nothing else.
 */
export async function printPartySlipsNow(
  db: Db,
  ctx: OpContext,
  q: {
    operatorId: string;
    branchId: string;
    eventId: string;
    actorAccountId: string;
    /** SCRUM-1200 — the till it is pressed at. */
    stationId?: string | null;
    actionId: string;
    requestId?: string;
    now: Date;
  },
): Promise<PartySlipsPrintAnswer> {
  return withTx(db, ctx, 'party.slips_print', async (tx) => {
    const result = await printPartySlips(tx, { ...q, trigger: 'reprint' });
    if (result.outcome !== 'printed') throw new Error('a press of Print party slips now always makes a run');
    const slips = await partySlipsView(tx, {
      operatorId: q.operatorId,
      branchId: q.branchId,
      eventId: q.eventId,
      plan: result.plan,
      now: q.now,
    });
    return { printed: slips.records.filter((r) => r.run === result.run), slips, replayed: result.replayed };
  });
}

// --- A plan changed after the slips printed (SCRUM-861) ---------------------------------

type PrepSlipRow = typeof prepSlipPrint.$inferSelect;

export interface PrintPartySlipChangesInput {
  operatorId: string;
  branchId: string;
  eventId: string;
  /** The day the slips printed for, as the record dates it. */
  partyDate: string;
  /** The job's tick. */
  actionId: string;
  now: Date;
}

export type PrintPartySlipChangesResult =
  /** No slip of the party's has printed for the day: the slip time will print the plan as it then is. */
  | { outcome: 'not_printed_yet' }
  /** Every station holds the slip the plan would print now. */
  | { outcome: 'unchanged' }
  /**
   * SCRUM-906 — every station that differed holds a slip composed before this
   * release: what the plan composes now is taken as what it holds, and nothing
   * prints. The next change of the plan prints as any change does.
   */
  | { outcome: 'rebased'; stations: PartySlipStation[] }
  /**
   * The OTO App could not say for certain what the party now is — the plans
   * view missing, the events view not installed, or the party's row not read
   * soundly — so nothing is sent: a plan that cannot be read is never a
   * cancelled party. The next look, once the seam is back, decides.
   */
  | { outcome: 'unknown' }
  | { outcome: 'printed'; run: number; cancelled: boolean; slips: PrepSlipRow[]; rebased?: PartySlipStation[] };

/**
 * ONE LOOK at a party whose slips printed today (the owner, 12 November:
 * "when an order, or an item in a birthday package, is cancelled, send a void
 * receipt and an updated-items receipt to the kitchen and bar"): the slips
 * the plan would print now are composed exactly as the slip time composed
 * them, and each station holding something else is sent a VOID slip of what
 * it lost and an UPDATED slip of what it now makes (`partyPrepSlips`). A
 * cancelled, archived, deleted or moved party sends every station holding
 * lines its VOID slip and nothing else. The slips go to the printers of the
 * station the branch names, as the party's own slips did.
 *
 * ONE PAIR PER STATION PER CHANGE, never a storm: the job looks once a
 * minute, so however many saves the BEO makes in between, the kitchen gets
 * one correction; the row keeps the fingerprint of the slip the station now
 * holds, and the next look finds it unchanged and writes nothing. Under the
 * same lock as the slip time's run and a press of "Print party slips now".
 *
 * A release is not a staff edit. A matching-source, same-publication snapshot is
 * recomposed under the current composer, then compared with the actual current
 * plan. This suppresses presentation-only changes without erasing an edit made
 * before the first upgraded tick. Its original routing remains the before side.
 *
 * Historical marks without usable input, or publication-format transitions, keep
 * the established one-time rebase; newly exposed semantics cannot be reconstructed.
 * The fallback is audited and captures a prospective snapshot. Cancellation
 * always voids the actual last-given lines, including after a silent rebase.
 */
export async function printPartySlipChanges(
  tx: Tx,
  input: PrintPartySlipChangesInput,
): Promise<PrintPartySlipChangesResult> {
  const eventId = input.eventId.toLowerCase();
  const partyDate = input.partyDate;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`party-slips:${eventId}:${partyDate}`}, 0))`);
  const [given] = await tx
    .select({ id: partySlipPrint.id })
    .from(partySlipPrint)
    .where(and(eq(partySlipPrint.eventId, eventId), eq(partySlipPrint.partyDate, partyDate)))
    .limit(1);
  if (!given) return { outcome: 'not_printed_yet' };

  const read = await readPartyPlan(tx, { branchId: input.branchId, eventId });
  if (read.status === 'seam_not_granted') {
    const missing = new OtoAppSeamNotGrantedError(['SELECT on the OTO App event packages view']);
    throw new AppError(503, 'EVENTS_SEAM_NOT_GRANTED', missing.message, { missing: missing.missing });
  }
  // The plans view not here (a restore, an OTO App migration window): what
  // the plan is cannot be said, and saying "cancelled" would tell the
  // kitchen a child's party is off when it is not.
  if (read.status !== 'ready' && read.status !== 'no_package') return { outcome: 'unknown' };
  const plan = read.kitchen;
  const party = await partyShown(tx, input.branchId, eventId);
  // No party row read: gone only when the Events module answers for certain.
  if (!party && !(await partyDefinitelyGone(tx, input.operatorId, input.branchId, eventId))) {
    return { outcome: 'unknown' };
  }
  // No package any more, moved to another day, cancelled, archived or gone:
  // whatever the kitchen holds for today is not to be made.
  const cancelled =
    !plan || plan.partyDate !== partyDate || !party || party.archived || party.status === 'cancelled';
  const b = await branchOf(tx, input.operatorId, input.branchId);
  const time = clockAt(input.now, b.timezone);
  let afterInput = composeInputOf(null, party);
  if (!cancelled && plan && party) {
    const prep = await prepStationsByCode(tx, input.operatorId, codesOf(plan));
    afterInput = composeInputOf(plan, party, prep);
  }
  const after = composeRecorded(afterInput, time);
  const before: Record<PartySlipStation, PartySlipHeld | null> = await partySlipsLastGiven(tx, { eventId, partyDate });
  const { sources, cancelledEmpty } = await heldSourcesOf(tx, { eventId, partyDate });
  const marks = await baselinesOf(tx, { eventId, partyDate });
  // No row says nothing about its publication format. Retain each station's actual epoch.
  const currentComposer = read.rowPresent ? partySlipComposerOf(read.source) : null;
  const composerOf = (st: PartySlipStation) => currentComposer ?? marks[st]?.composer;
  const rebased: PartySlipStation[] = [];
  const normalized: Parameters<typeof markHeld>[2] = [];
  const reasons: Partial<Record<PartySlipStation, string>> = {};
  for (const st of PARTY_SLIP_STATIONS) {
    const mark = marks[st];
    const composer = composerOf(st);
    // SCRUM-1097: a snapshot from before the plan named the adults' food is normalized once, as a release is.
    if (mark && mark.composer === composer && mark.source === sources[st] && !adultsModeNewSince(mark, afterInput)) {
      if (mark.rebased && !cancelled) {
        const held = mark.held as HeldLines | null;
        before[st] = mark.fingerprint === partySlipFingerprint(null) || !held
          ? null : { fingerprint: mark.fingerprint, lines: held.lines, orderRef: held.orderRef };
      }
      continue;
    }
    // Cancellation voids actual given lines, not their new presentation.
    if (cancelled) continue;
    const matchingSource = mark?.source === sources[st];
    const samePublication = mark?.composer.endsWith(`:${read.source}`) ?? false;
    // A newly published format can expose semantics absent from the old input.
    // Even a valid snapshot cannot reconstruct those fields without a staff edit.
    const recordedInput = matchingSource
      ? partySlipComposeInputOf((mark?.held as HeldLines | null)?.composeInput) : null;
    const priorInput = samePublication && recordedInput ? withAdultsModeSince(recordedInput, afterInput) : null;
    // Ordinary empty station content can also gain lines from publication alone.
    // Across formats trust only explicit null-plan input or an actual cancellation VOID.
    const knownEmpty = before[st] === null && sources[st].startsWith('change:')
      && (samePublication || recordedInput?.plan === null || cancelledEmpty[st]);
    const normalizedInput = priorInput ?? (knownEmpty ? composeInputOf(null, party) : afterInput);
    const prior = composeRecorded(normalizedInput, time)[st];
    before[st] = asHeld(prior);
    rebased.push(st);
    reasons[st] = priorInput ? 'semantic_snapshot' : knownEmpty ? 'recorded_empty'
      : matchingSource && !samePublication ? 'historical_publication_transition' : 'historical_without_snapshot';
    normalized.push({
      station: st, composer: composer!, source: sources[st], rebased: true,
      fingerprint: partySlipFingerprint(prior), held: heldOf(prior, normalizedInput),
    });
  }
  if (normalized.length > 0) {
    // Normalize PREVIOUS held semantics atomically even when no change slip is needed.
    await markHeld(tx, { operatorId: input.operatorId, branchId: input.branchId, eventId, partyDate }, normalized);
    await audit.record(tx, {
      actorAccountId: null,
      operatorId: input.operatorId,
      branchId: input.branchId,
      action: 'party.slips_rebase',
      entityType: 'party',
      entityId: eventId,
      actionId: input.actionId,
      after: { partyDate, composer: currentComposer, stations: rebased.map((st) => ({ station: st, source: sources[st], reason: reasons[st] })) },
    });
  }
  const targets = prepSlipTargets(partyPrepSlips({ before, after, cancelled, time }));
  if (targets.length === 0) return rebased.length > 0 ? { outcome: 'rebased', stations: rebased } : { outcome: 'unchanged' };

  // SCRUM-1200 — through the party's till while online, else any till online; none
  // online, queued to the first choice, printing once its box is back.
  const till = await partySlipTillOf(tx, b, eventId, [...new Set(targets.map((t) => t.station))]);
  const named = till.online ?? till.first;
  const run = await nextPartyChangeRun(tx, { eventId, partyDate });
  const { rows } = await writePrepSlips(
    tx,
    {
      operatorId: input.operatorId,
      branchId: input.branchId,
      source: 'party',
      eventId,
      partyDate,
      run,
      planFingerprintOf: (st) => partySlipFingerprint(cancelled ? null : after[st]),
      actorAccountId: null,
      actionId: input.actionId,
      now: input.now,
    },
    targets.map((t) => ({ ...t, stationRow: named })),
  );
  // SCRUM-906: what each station sent a slip now holds, under the composer that composed it.
  const sent = [...new Set(rows.map((r) => r.station))];
  await markHeld(
    tx,
    { operatorId: input.operatorId, branchId: input.branchId, eventId, partyDate },
    sent.flatMap((st) => {
      const composer = composerOf(st);
      // A historical unmarked missing row supplies no trustworthy epoch to invent.
      return composer ? [{
        station: st, composer, source: `change:${run}`, rebased: false,
        fingerprint: partySlipFingerprint(cancelled ? null : after[st]),
        held: heldOf(cancelled ? null : after[st], afterInput),
      }] : [];
    }),
  );
  await audit.record(tx, {
    actorAccountId: null,
    operatorId: input.operatorId,
    branchId: input.branchId,
    action: 'party.slips_change',
    entityType: 'party',
    entityId: eventId,
    actionId: input.actionId,
    after: {
      partyDate,
      run,
      cancelled,
      stationId: named?.id ?? null,
      slips: rows.map((s) => ({ id: s.id, station: s.station, variant: s.variant, status: s.status, printJobId: s.printJobId })),
    },
  });
  return { outcome: 'printed', run, cancelled, slips: rows, ...(rebased.length > 0 ? { rebased } : {}) };
}

/**
 * A party the branch's events read did not answer for is GONE only when the
 * Events module says so for certain (`eventStandingAtBranches`, the SCRUM-820
 * reader that keeps "gone" apart from "unknown"): the seam installed and
 * readable and no event of that id at any branch, or the event now at another
 * of the operator's parks. A seam that is not installed, a row that is not
 * read soundly, or an id at no branch of the operator is not known, and the
 * kitchen is told nothing.
 */
async function partyDefinitelyGone(db: Exec, operatorId: string, branchId: string, eventId: string): Promise<boolean> {
  const rows = await db
    .select({ id: branch.id })
    .from(branch)
    .where(eq(branch.operatorId, operatorId));
  const branchIds = rows.map((r) => r.id);
  const standing = await eventStandingAtBranches(db, { branchIds, eventId });
  if (standing === 'gone') return true;
  if (standing === 'unknown') return false;
  const here = branchId.toLowerCase();
  const elsewhere = await getEventAtBranches(db, {
    branchIds: branchIds.filter((id) => id.toLowerCase() !== here),
    eventId,
  });
  return elsewhere !== null;
}

/** The branch's parties whose slips printed for a day, by the OTO App's id. */
async function partiesWithSlipsOn(db: Exec, q: { branchId: string; date: string }): Promise<string[]> {
  const rows = await db
    .selectDistinct({ eventId: partySlipPrint.eventId })
    .from(partySlipPrint)
    .where(and(eq(partySlipPrint.branchId, q.branchId), eq(partySlipPrint.partyDate, q.date)));
  return rows.map((r) => r.eventId).sort();
}

// --- A release does not catch up (SCRUM-906) -----------------------------------------

/**
 * SCRUM-906 — when the slip time's job began printing a party with no package
 * at the park (`pos.party_slip_schedule_start`): the job's clock at its first
 * tick there under this release, written by that tick (audited), read after.
 *
 * Before this release only a party with a package printed, so no party with a
 * kitchen plan and no package has a scheduled run. Were the job to catch them
 * up, its first tick would print at once every such party of the day whose
 * slip time had passed — parties already over among them. The job prints one
 * only when its slip time is at or after this moment; "Print party slips now"
 * prints any. A party with a package is not touched: the release brings it
 * nothing new to print.
 */
async function noPackageScheduleStart(db: Db, b: { id: string; operatorId: string }, now: Date): Promise<Date> {
  const read = async (): Promise<Date | null> => {
    const [row] = await db
      .select({ startedAt: partySlipScheduleStart.startedAt })
      .from(partySlipScheduleStart)
      .where(and(eq(partySlipScheduleStart.branchId, b.id), eq(partySlipScheduleStart.kind, 'no_package')))
      .limit(1);
    return row?.startedAt ?? null;
  };
  const held = await read();
  if (held) return held;
  await withTx(db, { actorAccountId: null, operatorId: b.operatorId, branchId: b.id }, 'party.slips_schedule_start', async (tx) => {
    const [row] = await tx
      .insert(partySlipScheduleStart)
      .values({ id: newId(), operatorId: b.operatorId, branchId: b.id, kind: 'no_package', startedAt: now })
      .onConflictDoNothing()
      .returning();
    if (!row) return;
    await audit.record(tx, {
      actorAccountId: null,
      operatorId: b.operatorId,
      branchId: b.id,
      action: 'party.slips_schedule_start',
      entityType: 'branch',
      entityId: b.id,
      after: { kind: row.kind, startedAt: row.startedAt.toISOString() },
    });
  });
  // Two instances at once: the row either wrote is the one both read.
  return (await read()) ?? now;
}

/** The party's slip time, on its own day and the park's clock, fell before `start`. */
function slipTimeBefore(plan: Pick<PartyKitchenPlan, 'partyDate' | 'kitchen'>, start: Date, timeZone: string): boolean {
  const startDate = isoDateInTz(start, timeZone);
  if (plan.partyDate !== startDate) return plan.partyDate < startDate;
  return clockMinutes(partySlipsTime(plan))! < wallClockMinutesInTz(start, timeZone);
}

// --- The job -------------------------------------------------------------------------

export interface PartySlipsJobSummary extends Record<string, unknown> {
  branches: number;
  parties: number;
  notDue: number;
  alreadyPrinted: number;
  skipped: number;
  runs: number;
  printed: number;
  noPrinter: number;
  nothingToPrint: number;
  /** SCRUM-1200 — parties due whose slips wait: no till of their branch online this tick. */
  waiting: number;
  /** SCRUM-861 — the parties whose slips printed today that were looked at, and the changes found. */
  changesLooked: number;
  changes: number;
  changePrinted: number;
  changeNoPrinter: number;
  /** SCRUM-861 — looks the OTO App could not answer for certain (its seam away): nothing sent. */
  changesUnknown: number;
  /** SCRUM-906 — looks that took a slip printed before this composer as the plan now composes it, printing nothing. */
  changesRebased: number;
  /** SCRUM-906 — parties with no package whose slip time passed before the job began printing them: not caught up. */
  notCaughtUp: number;
  failed: number;
}

/**
 * `job:parties.slips` — every live branch's parties of its trading day
 * (`businessDate` in the branch's zone, the day the till's party list shows)
 * whose slip time has passed on the park's clock and which have no scheduled
 * run recorded for the day yet (a press before it does not count): one run
 * each, the slips queued or recorded as not. SCRUM-906: a party with no
 * package prints too, unless its slip time passed before the park's job began
 * printing such parties (`noPackageScheduleStart`): a release does not catch up.
 * A party that cannot be printed is counted and the job fails naming how many,
 * after every other party has had its turn. Counts only in the detail.
 */
export async function runPartySlipsJob(db: Db, now: Date): Promise<PartySlipsJobSummary> {
  const branches = await db
    .select({
      id: branch.id,
      operatorId: branch.operatorId,
      timezone: branch.timezone,
      businessDayStart: branch.businessDayStart,
    })
    .from(branch)
    .where(isNull(branch.archivedAt));
  const summary: PartySlipsJobSummary = {
    branches: branches.length,
    parties: 0,
    notDue: 0,
    alreadyPrinted: 0,
    skipped: 0,
    runs: 0,
    printed: 0,
    noPrinter: 0,
    nothingToPrint: 0,
    waiting: 0,
    changesLooked: 0,
    changes: 0,
    changePrinted: 0,
    changeNoPrinter: 0,
    changesUnknown: 0,
    changesRebased: 0,
    notCaughtUp: 0,
    failed: 0,
  };
  for (const b of branches) {
    const date = businessDate(now, b.timezone, parseDayStart(b.businessDayStart));
    const clock = wallClockMinutesInTz(now, b.timezone);
    // SCRUM-906: the moment this park's job began printing a party with no package;
    // unknown (not read or written), no such party prints this tick, and the rest do.
    let noPackageStart: Date | null = null;
    try {
      noPackageStart = await noPackageScheduleStart(db, b, now);
    } catch {
      summary.failed += 1;
    }
    for (const row of await listEventPackagesOn(db, { branchId: b.id, date })) {
      summary.parties += 1;
      // SCRUM-906: a party's kitchen plan prints with or without a package.
      const withPackage = partyPlanOfRow(row);
      const plan = partyKitchenOfRow(row, withPackage);
      if (!plan) {
        summary.skipped += 1;
        continue;
      }
      if (clockMinutes(partySlipsTime(plan))! > clock) {
        summary.notDue += 1;
        continue;
      }
      // A cheap look for the job's own run before the lock; the run itself decides under it.
      const [done] = await db
        .select({ id: partySlipPrint.id })
        .from(partySlipPrint)
        .where(
          and(
            eq(partySlipPrint.eventId, plan.eventId.toLowerCase()),
            eq(partySlipPrint.partyDate, plan.partyDate),
            eq(partySlipPrint.trigger, 'schedule'),
          ),
        )
        .limit(1);
      if (done) {
        summary.alreadyPrinted += 1;
        continue;
      }
      // SCRUM-906: a release does not catch up a party with no package whose slip time it missed.
      if (!withPackage && (!noPackageStart || slipTimeBefore(plan, noPackageStart, b.timezone))) {
        summary.notCaughtUp += 1;
        continue;
      }
      try {
        const result = await withTx(
          db,
          { actorAccountId: null, operatorId: b.operatorId, branchId: b.id },
          'party.slips_print',
          (tx) =>
            printPartySlips(tx, {
              operatorId: b.operatorId,
              branchId: b.id,
              eventId: plan.eventId,
              trigger: 'schedule',
              actorAccountId: null,
              actionId: newId(),
              now,
            }),
        );
        if (result.outcome === 'already') summary.alreadyPrinted += 1;
        else if (result.outcome === 'skipped') summary.skipped += 1;
        else if (result.outcome === 'waiting') summary.waiting += 1;
        else {
          summary.runs += 1;
          for (const s of result.slips) {
            if (s.status === 'printed') summary.printed += 1;
            else if (s.status === 'no_printer') summary.noPrinter += 1;
            else summary.nothingToPrint += 1;
          }
        }
      } catch {
        summary.failed += 1;
      }
    }
    // SCRUM-861 — the parties whose slips printed today: a plan that changed
    // since sends its stations VOID and UPDATED slips, one pair per change.
    for (const eventId of await partiesWithSlipsOn(db, { branchId: b.id, date })) {
      summary.changesLooked += 1;
      try {
        const result = await withTx(
          db,
          { actorAccountId: null, operatorId: b.operatorId, branchId: b.id },
          'party.slips_change',
          (tx) =>
            printPartySlipChanges(tx, {
              operatorId: b.operatorId,
              branchId: b.id,
              eventId,
              partyDate: date,
              actionId: newId(),
              now,
            }),
        );
        if (result.outcome === 'unknown') summary.changesUnknown += 1;
        if (result.outcome === 'rebased' || (result.outcome === 'printed' && result.rebased)) summary.changesRebased += 1;
        if (result.outcome !== 'printed') continue;
        summary.changes += 1;
        for (const s of result.slips) {
          if (s.status === 'printed') summary.changePrinted += 1;
          else summary.changeNoPrinter += 1;
        }
      } catch {
        summary.failed += 1;
      }
    }
  }
  if (summary.failed > 0) {
    throw new JobFailedError(
      'PARTY_SLIPS_FAILED',
      `${summary.failed} ${summary.failed === 1 ? "party's" : "parties'"} kitchen and bar slips could not be printed`,
      summary,
    );
  }
  return summary;
}
