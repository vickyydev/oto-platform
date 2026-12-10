import type { Express, NextFunction, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import {
  beoEventBilling,
  beoKitchenPlans,
  beoPackageSnapshotItems,
  beoPackageSnapshots,
  beoSetMenuSelections,
  beoSetMenuTemplates,
  beoSetupPlans,
  birthdayPackageTemplates,
  coreEvents,
  employees,
  packageLineItemTemplates,
  roles,
  users,
} from "@shared/schema";
import { refuseStartTime } from "@shared/eventStartTime";
import { guestsSocksRefusal } from "@shared/beoGuestsSocks";
import { servingRefusal } from "@shared/beoServingTimes";
import { adultsModeOf, isAdultsMode } from "@shared/kitchenAdults";
import type { BeoPaidLineKept } from "@shared/beoPaidLines";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { db } from "./db";
import {
  barPlanDbDataOf,
  generateTimelineFromBeo,
  keepPaidLinesOnSave,
  kitchenPlanDbDataOf,
  lockKitchenPlanMutation,
  withoutOldSetMenuLines,
  writeBarPlanRow,
  writeKitchenPlanRow,
} from "./beo-routes";
import { syncApprovedBeoAdditions, type AdditionalBillingResult } from "./lib/beoAdditionalBilling";
import { whatsappColumnsOf } from "./lib/beoAiApprove";
import { applyPackageSnapshot } from "./lib/packageSnapshot";
import { supportingHostsAreInScope, writeBeoHosts } from "./lib/beoSupportingHosts";
import { paidBeoQuantitiesOf } from "./lib/beoPaidLinesRead";
import { currentDeposit, writePartyDeposit } from "./lib/partyDeposit";
import {
  BEO_PART_CHANGED,
  changedFieldsOf,
  partChangedWords,
  partVersionsOf,
  readEventPart,
  readFoodPart,
  readNotesPart,
  readPartVersion,
  readProgrammePart,
  type BeoPart,
} from "./lib/beoPartVersions";
import { guestsAndTimesOf, recordBeoActivity, recordPartSaved, type BeoActivityParty } from "./lib/beoActivity";
import { movePlanIn, timesMovedOf } from "./lib/beoMovePlan";
import { beoClockOf } from "@shared/beoClock";
import { beoAllergyOf } from "@shared/beoAllergy";
import { CUSTOM_PARTY_BUILT_AT_POS } from "./directory/customPartyLines";
import {
  eventPartBodySchema,
  foodPartBodySchema,
  notesPartBodySchema,
  partBodyRefusal,
  type EventPartBody,
  type FoodPartBody,
  type NotesPartBody,
} from "./lib/beoPartBodies";

/**
 * SCRUM-1093 (BEO redesign story A, BUILD_PLAN.md 2.1): SAVING ONE PART AT A
 * TIME. One route per edit window of the record, each a thin wrapper that runs
 * today's writers for that part in ONE transaction:
 *
 *   PUT /api/events/:eventId/beo/parts/event   the Event window
 *   PUT /api/events/:eventId/beo/parts/food    the Food & Drinks window
 *   PUT /api/events/:eventId/beo/parts/notes   the Notes window
 *
 * Each reads a checked body listing exactly the fields its window writes
 * (server/lib/beoPartBodies.ts), takes the version of the part the window
 * opened with and refuses `409 BEO_PART_CHANGED` ("Changed by ZZ TEST Host A at
 * 15:40") when the part moved since, writes, records who changed what in the
 * same transaction (`beo_part_saved`, server/lib/beoActivity.ts), runs the
 * timeline builder as the editor's Save does, and answers the part as stored
 * with the versions its Save left.
 * Who may: the managers who edit a BEO today (`requireManager`), on a party of
 * their own park group (404 for another's or a deleted one). No route here
 * writes a deposit (`PUT /api/events/:eventId/beo` keeps SCRUM-840 and
 * SCRUM-1034 until story H). The editor's own Save is unchanged.
 *
 * The contract: docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md.
 */

type Party = typeof coreEvents.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A Save refused inside its transaction: nothing of it is written. */
class PartRefusal extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {
    super(typeof body.error === "string" ? body.error : "refused");
  }
}
const refuse = (status: number, error: string, extra: Record<string, unknown> = {}): never => {
  throw new PartRefusal(status, { error, ...extra });
};

const PART_NAMES: Record<BeoPart, string> = { event: "Event", food: "Food & Drinks", notes: "Notes", programme: "Programme" };

/** The party, when it is of the caller's park group and park; else null (404). */
async function partyOf(req: Request, eventId: string): Promise<Party | null> {
  const user = req.userWithAccess;
  if (!user?.tenantId) return null;
  const [party] = await db.select().from(coreEvents).where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
  return party && canUserAccessBranch(user, party.branchId) ? party : null;
}

/**
 * The part's version checked against the one the window opened with, under the BEO's write lock
 * and the party's row lock (the deposit writers hold the same row): a part that moved refuses the
 * Save, naming who moved it when the activity record says so.
 */
async function holdPart(tx: Tx, party: Party, part: BeoPart, opened: string): Promise<void> {
  await lockKitchenPlanMutation(tx, party.id);
  await tx.select({ id: coreEvents.id }).from(coreEvents).where(eq(coreEvents.id, party.id)).for("update");
  const current = await readPartVersion(tx, party.id, part);
  if (current === opened) return;
  await refuseChanged(tx, party, part, current);
}

/** The refusal of a part that moved since the window read it (PART_ROUTES.md 3), naming who moved it when the record says. */
async function refuseChanged(tx: Tx, party: Party, part: BeoPart, current: string): Promise<never> {
  const changed = await partChangedWords(tx, party, part, current);
  return refuse(409, changed.words, { code: BEO_PART_CHANGED, part, version: current, changedBy: changed.by, changedAt: changed.at?.toISOString() ?? null });
}

/** "+60 min", "−30 min" (a minus sign, as the window says it). */
const signedMinutes = (minutes: number): string => `${minutes > 0 ? "+" : "−"}${Math.abs(minutes)} min`;

/**
 * What a Save leaves, read in its own transaction once its writes are done: the part as stored,
 * every part's version, and the activity row that says who changed which fields (none when the
 * Save changed nothing). The answer's versions are these, so the row and the answer agree.
 */
async function leftBySave<P>(
  tx: Tx,
  req: Request,
  party: Party,
  part: BeoPart,
  before: P,
  read: (ex: Tx, eventId: string) => Promise<P>,
  extra: { title?: string | null; alsoMoved?: BeoPart[] } = {},
) {
  const after = await read(tx, party.id);
  const partVersions = await partVersionsOf(tx, party.id);
  const who: BeoActivityParty = { id: party.id, tenantId: party.tenantId, branchId: party.branchId, title: extra.title ?? party.title };
  const changed = await recordPartSaved(tx, { party: who, userId: req.user!.id, part, before, after, partVersions, alsoMoved: extra.alsoMoved });
  return { after, partVersions, version: partVersions[part], changed };
}

/** The party's one Allergies value as stored now (shared/beoAllergy.ts): what `GET /beo` answers as `allergy`. */
async function allergyNow(eventId: string) {
  const [event] = await db.select({ allergiesNotes: coreEvents.allergiesNotes, specialRequests: coreEvents.specialRequests }).from(coreEvents).where(eq(coreEvents.id, eventId));
  const [kitchen] = await db.select({ dietaryNotes: beoKitchenPlans.dietaryNotes }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  return beoAllergyOf({ allergiesNotes: event?.allergiesNotes, dietaryNotes: kitchen?.dietaryNotes, specialRequests: event?.specialRequests });
}

const minutesOf = (clock: string): number => {
  const [h, m] = clock.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** One handler shape for the three routes: parse, find the party, save, answer; refusals in words. */
function partRoute<B>(
  part: BeoPart,
  schema: z.ZodType<B, z.ZodTypeDef, unknown>,
  save: (req: Request, party: Party, body: B) => Promise<Record<string, unknown>>,
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const checked = schema.safeParse(req.body ?? {});
      if (!checked.success) return res.status(400).json({ error: partBodyRefusal(PART_NAMES[part], checked.error) });
      const party = await partyOf(req, req.params.eventId!);
      if (!party) return res.status(404).json({ error: "Event not found" });
      // The answer carries the versions the Save left (read in its transaction), as its activity row does.
      res.json({ part, ...(await save(req, party, checked.data)) });
    } catch (error) {
      if (error instanceof PartRefusal) return res.status(error.status).json(error.body);
      next(error);
    }
  };
}

// ─── Event ──────────────────────────────────────────────────────────────────

/** A host named by the Save, checked to be of the party's park group as an activity's people are (SCRUM-1032). */
async function checkHost(tx: Tx, req: Request, party: Party, host: { type: "employee" | "user" | "role"; id: string }, who: string): Promise<void> {
  const operatorId = req.userWithAccess?.operatorId ?? null;
  const found = host.type === "employee"
    ? await tx.select({ id: employees.id }).from(employees).where(and(eq(employees.id, host.id), eq(employees.tenantId, party.tenantId)))
    : host.type === "role"
      ? await tx.select({ id: roles.id }).from(roles).where(and(eq(roles.id, host.id), eq(roles.tenantId, party.tenantId)))
      : operatorId
        ? await tx.select({ id: users.id }).from(users).where(and(eq(users.id, host.id), eq(users.operatorId, operatorId)))
        : [];
  if (found.length === 0) refuse(400, `The ${who} is not on the park's staff list.`);
}

async function saveEventPart(req: Request, party: Party, body: EventPartBody): Promise<Record<string, unknown>> {
  const sent = body.event ?? {};
  // The editor's own rules, in its words, before anything is written.
  if ("startTime" in sent && sent.startTime !== undefined) {
    const startRefused = refuseStartTime(sent.startTime, party.startTime ?? "", party.eventType);
    if (startRefused) refuse(400, startRefused);
  }
  const guestsSocksRefused = guestsSocksRefusal(sent as Record<string, unknown>);
  if (guestsSocksRefused) refuse(400, guestsSocksRefused);
  const start = typeof sent.startTime === "string" ? sent.startTime : party.startTime;
  const end = "endTime" in sent ? sent.endTime ?? null : party.endTime;
  if (("startTime" in sent || "endTime" in sent) && start && end && /^\d{1,2}:\d{2}/.test(start) && /^\d{1,2}:\d{2}/.test(end) && minutesOf(end) <= minutesOf(start)) {
    refuse(400, "End time must be after start time");
  }

  const userId = req.user!.id;
  const saved = await db.transaction(async (tx) => {
    await holdPart(tx, party, "event", body.version);
    const before = await readEventPart(tx, party.id);
    // The package's slips time is Food & Drinks': a package applied, changed or removed moves that part too.
    const foodBefore = body.package !== undefined || body.movePlan ? await readPartVersion(tx, party.id, "food") : null;
    // SCRUM-1095 (D25): "Move all" writes the times of Food & Drinks and the Programme as well, so both
    // must be as the window read them; and the plan moves by exactly as much as the start does.
    const programmeBefore = body.movePlan ? await readPartVersion(tx, party.id, "programme") : null;
    if (body.movePlan) {
      if (foodBefore !== body.movePlan.foodVersion) await refuseChanged(tx, party, "food", foodBefore!);
      if (programmeBefore !== body.movePlan.programmeVersion) await refuseChanged(tx, party, "programme", programmeBefore!);
      const from = beoClockOf(before.event.startTime);
      const to = typeof sent.startTime === "string" ? beoClockOf(sent.startTime) : null;
      if (!from || !to || to.minute - from.minute !== body.movePlan.minutes) {
        refuse(400, `The Event part was not saved: the plan moves by as much as the start moves${from && to ? ` (from ${from.time} to ${to.time}, ${signedMinutes(to.minute - from.minute)})` : ""}.`);
      }
    }

    // Every key here was checked above (the body's schema, the start-time and guests-and-socks rules).
    const columns: Partial<typeof coreEvents.$inferInsert> = {};
    // SCRUM-1218: `guestOrdersPaidBy`, who pays for what guests order, set by a manager on the record.
    for (const key of ["title", "eventDate", "startTime", "endTime", "locationText", "childName", "kidTurningAge", "numChildren", "numAdults", "expectedExtraKids", "expectedExtraAdults", "socksArrangement", "socksNote", "bookingName", "color", "guestOrdersPaidBy"] as const) {
      if (key in sent && sent[key] !== undefined) (columns as Record<string, unknown>)[key] = sent[key];
    }
    if ("whatsappPhoneRaw" in sent && sent.whatsappPhoneRaw !== undefined) {
      const raw = sent.whatsappPhoneRaw;
      // The number and the form the POS reads from it, together, by the app's phone rule.
      Object.assign(columns, raw === null
        ? { whatsappPhoneRaw: null, whatsappPhoneE164: null, whatsappParseValid: true, whatsappParseError: null }
        : { whatsappPhoneRaw: raw, ...whatsappColumnsOf(raw) });
    }
    if (Object.keys(columns).length > 0) {
      await tx.update(coreEvents).set({ ...columns, updatedAt: new Date(), updatedByUserId: userId }).where(eq(coreEvents.id, party.id));
    }

    if (body.partyHost !== undefined || body.secondHost !== undefined || body.supportingHosts !== undefined) {
      if (body.partyHost) await checkHost(tx, req, party, body.partyHost, "party host");
      if (body.secondHost) await checkHost(tx, req, party, body.secondHost, "second host");
      if (body.supportingHosts !== undefined) {
        if (party.eventType !== "birthday") refuse(400, "These host roles are for birthday events.");
        if (!await supportingHostsAreInScope(tx, body.supportingHosts, party.tenantId, req.userWithAccess?.operatorId ?? null)) {
          refuse(400, "Choose birthday hosts from the park's staff list.");
        }
      }
      const host = body.partyHost === undefined
        ? {}
        : {
            assignmentMode: body.partyHost?.type === "role" ? ("ROLE" as const) : ("INDIVIDUAL" as const),
            assignedEmployeeId: body.partyHost?.type === "employee" ? body.partyHost.id : null,
            assignedUserId: body.partyHost?.type === "user" ? body.partyHost.id : null,
            assignedRoleId: body.partyHost?.type === "role" ? body.partyHost.id : null,
          };
      const second = body.secondHost === undefined
        ? {}
        : {
            backupEmployeeId: body.secondHost?.type === "employee" ? body.secondHost.id : null,
            backupUserId: body.secondHost?.type === "user" ? body.secondHost.id : null,
          };
      await writeBeoHosts(tx, party.id, { ...host, ...second }, body.supportingHosts);
    }

    // The package applied, changed or removed with the window's Save, as the package module did at once.
    if (body.package === null) {
      const [snapshot] = await tx.select({ id: beoPackageSnapshots.id, customParty: beoPackageSnapshots.customParty }).from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, party.id));
      // SCRUM-1200 (CUSTOM_PARTY_CONTRACT.md D6.3): removing the package would wipe a Custom Party's lines.
      if (snapshot?.customParty) refuse(409, CUSTOM_PARTY_BUILT_AT_POS, { code: "custom_party_built_at_pos" });
      if (snapshot) {
        await tx.delete(beoPackageSnapshotItems).where(eq(beoPackageSnapshotItems.snapshotId, snapshot.id));
        await tx.delete(beoPackageSnapshots).where(eq(beoPackageSnapshots.id, snapshot.id));
      }
    } else if (body.package) {
      const [template] = await tx.select().from(birthdayPackageTemplates)
        .where(and(eq(birthdayPackageTemplates.id, body.package.templateId), eq(birthdayPackageTemplates.tenantId, party.tenantId)));
      if (!template) refuse(400, "The package is not one of the park's packages.");
      const [snapshot] = await tx.select({ templateId: beoPackageSnapshots.templateId, customParty: beoPackageSnapshots.customParty }).from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, party.id));
      if (!snapshot || snapshot.templateId !== template!.id || body.package.reapply === true) {
        // SCRUM-1200 (CUSTOM_PARTY_CONTRACT.md D6.3): applying a package again would wipe a Custom Party's lines.
        if (snapshot?.customParty) refuse(409, CUSTOM_PARTY_BUILT_AT_POS, { code: "custom_party_built_at_pos" });
        await applyPackageSnapshot(tx, { eventId: party.id, template: template! });
      }
    }

    if (body.addOns && body.addOns.length > 0) {
      const [snapshot] = await tx.select({ id: beoPackageSnapshots.id }).from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, party.id));
      if (!snapshot) refuse(400, "This party has no package, so it has no add-ons to change.");
      const items = await tx.select().from(beoPackageSnapshotItems).where(eq(beoPackageSnapshotItems.snapshotId, snapshot!.id));
      const typedLines = new Set(
        (await tx.select({ id: packageLineItemTemplates.id }).from(packageLineItemTemplates)
          .where(and(
            inArray(packageLineItemTemplates.id, items.map((i) => i.sourceTemplateLineItemId).filter((id): id is string => !!id).concat("00000000-0000-0000-0000-000000000000")),
            eq(packageLineItemTemplates.nameTypedPerParty, true),
          ))).map((l) => l.id),
      );
      for (const edit of body.addOns) {
        const item = items.find((i) => i.id === edit.id) ?? items.find((i) => !!edit.templateLineId && i.sourceTemplateLineItemId === edit.templateLineId);
        if (!item) refuse(400, "An add-on of this Save is not on the party's package.");
        if (edit.label !== undefined && !(item!.sourceTemplateLineItemId && typedLines.has(item!.sourceTemplateLineItemId))) {
          refuse(400, `"${item!.label}" takes its name from the package; only the "Other extra" line takes a name typed on the party.`);
        }
        const change = {
          ...(edit.qty !== undefined ? { qty: edit.qty } : {}),
          ...(edit.unitPrice !== undefined ? { unitPrice: edit.unitPrice } : {}),
          ...(edit.billable !== undefined ? { billable: edit.billable } : {}),
          ...(edit.notes !== undefined ? { notes: edit.notes } : {}),
          ...(edit.label !== undefined ? { label: edit.label } : {}),
        };
        if (Object.keys(change).length > 0) await tx.update(beoPackageSnapshotItems).set(change).where(eq(beoPackageSnapshotItems.id, item!.id));
      }
    }

    // SCRUM-1170: the party's own extras, the whole list as the window leaves it, on the party's
    // billing row beside the reminders (shared/beoPartyExtras.ts). Nothing else of that row is touched.
    if (body.extras !== undefined) {
      const [billing] = await tx.select({ id: beoEventBilling.id, addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, party.id));
      const addOns = recordOf(billing?.addOns);
      const next = { ...addOns, extras: body.extras };
      if (billing) await tx.update(beoEventBilling).set({ addOns: next, updatedAt: new Date() }).where(eq(beoEventBilling.id, billing.id));
      else if (body.extras.length > 0) await tx.insert(beoEventBilling).values({ eventId: party.id, addOns: next });
    }

    // D25: every other time of the plan, moved by as much as the start (server/lib/beoMovePlan.ts).
    let plan: Awaited<ReturnType<typeof movePlanIn>> | null = null;
    const foodTimesBefore = body.movePlan ? await readFoodPart(tx, party.id) : null;
    const programmePartBefore = body.movePlan ? await readProgrammePart(tx, party.id) : null;
    if (body.movePlan) {
      plan = await movePlanIn(tx, party.id, body.movePlan.minutes);
      const past = plan.moved.pastMidnight;
      if (past) refuse(400, `The plan was not moved: ${past.what} at ${past.time} would pass midnight. Move it by hand, or choose "Only the start".`);
    }

    const foodAfter = foodBefore !== null ? await readPartVersion(tx, party.id, "food") : null;
    const programmeAfter = programmeBefore !== null ? await readPartVersion(tx, party.id, "programme") : null;
    const alsoMoved: BeoPart[] = [...(foodAfter !== foodBefore ? (["food"] as const) : []), ...(programmeAfter !== programmeBefore ? (["programme"] as const) : [])];
    const title = typeof columns.title === "string" ? columns.title : party.title;
    const left = await leftBySave(tx, req, party, "event", before, readEventPart, { title, alsoMoved });
    if (plan && body.movePlan) {
      // The move's own record (PART_ROUTES.md 9): the window's part, every part it moved, the minutes,
      // and the times of the party and of Food & Drinks before and after; counts only for the dishes,
      // the drinks and the activities (never a name).
      const foodTimesAfter = await readFoodPart(tx, party.id);
      const timesBefore = { ...guestsAndTimesOf("event", before), ...guestsAndTimesOf("food", foodTimesBefore) };
      const timesAfter = { ...guestsAndTimesOf("event", left.after), ...guestsAndTimesOf("food", foodTimesAfter) };
      const times = Object.keys(timesAfter).filter((key) => /Time$|ReadyBy$/.test(key) && key !== "slipsTime" && (timesBefore[key] ?? null) !== (timesAfter[key] ?? null));
      const others = timesMovedOf(plan.moved.counts);
      await recordBeoActivity(tx, {
        type: "beo_plan_moved",
        party: { id: party.id, tenantId: party.tenantId, branchId: party.branchId, title },
        userId,
        summary: `plan moved by ${signedMinutes(body.movePlan.minutes)} with the start (${others} other ${others === 1 ? "time" : "times"})`,
        part: "event",
        parts: ["event", ...alsoMoved],
        partVersions: left.partVersions,
        fields: [
          "startTime",
          ...changedFieldsOf("food", foodTimesBefore, foodTimesAfter),
          ...changedFieldsOf("programme", programmePartBefore, await readProgrammePart(tx, party.id)),
        ],
        extra: {
          minutes: body.movePlan.minutes,
          timesMoved: timesMovedOf(plan.moved.counts),
          ...plan.moved.counts,
          before: Object.fromEntries(times.map((key) => [key, timesBefore[key] ?? null])),
          after: Object.fromEntries(times.map((key) => [key, timesAfter[key] ?? null])),
        },
      });
    }
    return left;
  });

  await generateTimelineFromBeo(party.id);
  return { ...saved.after, version: saved.version, partVersions: saved.partVersions, changed: saved.changed, additionalBilling: null, paidLinesKept: [] };
}

// ─── Food & Drinks ──────────────────────────────────────────────────────────

const recordOf = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const linesIn = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

async function saveFoodPart(req: Request, party: Party, body: FoodPartBody): Promise<Record<string, unknown>> {
  // A dish's or a drink's own serving time, refused in words before anything is written (SCRUM-1033).
  const servingRefused = servingRefusal([body.kids?.lines ?? null, body.adults?.lines ?? null, body.bar?.items ?? null]);
  if (servingRefused) refuse(400, servingRefused);

  const kitchenNamed = body.kitchenNotes !== undefined || body.foodRequired !== undefined || body.setMenu !== undefined || body.kids !== undefined || body.adults !== undefined || body.cake !== undefined;
  // SCRUM-1002 ruling 3: a line already billed and paid is neither lowered nor removed; the POS says which.
  const paid = kitchenNamed || body.bar !== undefined ? await paidBeoQuantitiesOf(party, req.requestId) : new Map<string, number>();
  const paidLinesKept: BeoPaidLineKept[] = [];
  const userId = req.user!.id;

  const saved = await db.transaction(async (tx) => {
    await holdPart(tx, party, "food", body.version);
    const stored = await readFoodPart(tx, party.id);

    const eventColumns = {
      ...(body.allergies !== undefined ? { allergiesNotes: body.allergies } : {}),
      ...(body.setup?.decoration !== undefined ? { decoration: body.setup.decoration } : {}),
    };
    if (Object.keys(eventColumns).length > 0) {
      await tx.update(coreEvents).set({ ...eventColumns, updatedAt: new Date(), updatedByUserId: userId }).where(eq(coreEvents.id, party.id));
    }

    if (kitchenNamed) {
      const plan = stored.kitchenPlan;
      const menus = recordOf(plan?.menus);
      // A list the Save does not send is kept as every reader reads it: the plan's own, else the
      // older copy a plan of before still holds it in (`simplifiedMenus`, PART_ROUTES.md 1). Read
      // from `menus` alone, a Save of the kitchen notes emptied an older party's two lists.
      const older = recordOf(plan?.simplifiedMenus);
      const storedKids = Array.isArray(menus.kids) ? menus.kids : linesIn(older.kids);
      const storedAdults = Array.isArray(menus.adults) ? menus.adults : linesIn(older.adults);
      if (body.setMenu?.templateId && body.setMenu.templateId !== plan?.setMenuTemplateId) {
        const [template] = await tx.select({ id: beoSetMenuTemplates.id }).from(beoSetMenuTemplates)
          .where(and(eq(beoSetMenuTemplates.id, body.setMenu.templateId), eq(beoSetMenuTemplates.tenantId, party.tenantId)));
        if (!template) refuse(400, "The set menu is not one of the park's set menus.");
      }
      const storedMode = adultsModeOf({ ...menus, kids: storedKids, adults: storedAdults }, party);
      const mode = body.adults?.mode;
      // The window read the family's set-menu answer as it stands (the part's version says so), so
      // its set-menu lines are the ones to keep (isStaleSetMenuSubmission, beo-routes.ts).
      const [selection] = await tx.select({ submittedAt: beoSetMenuSelections.submittedAt }).from(beoSetMenuSelections).where(eq(beoSetMenuSelections.eventId, party.id));
      const kp: Record<string, unknown> = {
        foodRequired: body.foodRequired ?? plan?.foodRequired ?? true,
        cakeMode: body.cake?.mode ?? plan?.cakeMode ?? "NONE",
        cakeQuantity: body.cake?.quantity ?? plan?.cakeQuantity,
        cakeNotes: body.cake && "notes" in body.cake ? body.cake.notes : plan?.cakeNotes ?? null,
        cakeTime: body.cake && "time" in body.cake ? body.cake.time : plan?.cakeTime ?? null,
        // D12: the cake's price is not in the window; a stored one stays as it is.
        cakePrice: typeof menus.cakePrice === "number" ? menus.cakePrice : 0,
        cakeIncluded: body.cake?.included ?? menus.cakeIncluded !== false,
        setMenuEnabled: body.setMenu?.enabled ?? plan?.setMenuEnabled ?? false,
        setMenuTemplateId: body.setMenu ? body.setMenu.templateId : plan?.setMenuTemplateId ?? null,
        serviceSchedule: plan?.serviceSchedule ?? [],
        ...(body.kitchenNotes !== undefined ? { kitchenNotes: body.kitchenNotes } : {}),
        menus: {
          kids: body.kids?.lines ?? storedKids,
          adults: mode === undefined ? storedAdults : mode === "own" ? body.adults?.lines ?? (storedMode === "own" ? storedAdults : []) : [],
          ...(mode !== undefined
            ? { adultsDiffer: mode === "own", adultsMode: mode }
            : { ...(typeof menus.adultsDiffer === "boolean" ? { adultsDiffer: menus.adultsDiffer } : {}), ...(isAdultsMode(menus.adultsMode) ? { adultsMode: menus.adultsMode } : {}) }),
          kidsFoodTime: body.kids && "foodTime" in body.kids ? body.kids.foodTime ?? "" : typeof menus.kidsFoodTime === "string" ? menus.kidsFoodTime : "",
          adultsFoodTime: body.adults && "foodTime" in body.adults ? body.adults.foodTime ?? "" : typeof menus.adultsFoodTime === "string" ? menus.adultsFoodTime : "",
        },
      };
      const kitchenDbData = kitchenPlanDbDataOf(kp);
      // SCRUM-1138 (fault 2): the set menu changed or switched off: the old set menu's lines go, as the
      // window said before Save (a window of before that sent them is held to it here too).
      const fresh = await withoutOldSetMenuLines(tx, party.id, { enabled: kitchenDbData.setMenuEnabled, templateId: kitchenDbData.setMenuTemplateId }, { menus: kitchenDbData.menus, simplifiedMenus: kitchenDbData.simplifiedMenus });
      kitchenDbData.menus = fresh.menus;
      kitchenDbData.simplifiedMenus = fresh.simplifiedMenus;
      const held = await keepPaidLinesOnSave(tx, party.id, { menus: kitchenDbData.menus }, paid);
      if (held.kept.length > 0) {
        paidLinesKept.push(...held.kept);
        kitchenDbData.menus = held.menus;
        kitchenDbData.simplifiedMenus = { ...kitchenDbData.simplifiedMenus, kids: held.menus?.kids, adults: held.menus?.adults };
      }
      await writeKitchenPlanRow(tx, party.id, kitchenDbData, selection?.submittedAt instanceof Date ? selection.submittedAt.toISOString() : null);
    }

    if (body.bar !== undefined) {
      const barDbData = barPlanDbDataOf({
        serviceTime: "serviceTime" in body.bar ? body.bar.serviceTime : stored.barPlan?.serviceTime ?? null,
        items: body.bar.items ?? linesIn(stored.barPlan?.items),
      });
      const held = await keepPaidLinesOnSave(tx, party.id, { barItems: barDbData.items }, paid);
      if (held.kept.length > 0) {
        paidLinesKept.push(...held.kept);
        barDbData.items = held.barItems;
      }
      await writeBarPlanRow(tx, party.id, barDbData);
    }

    const setup = body.setup;
    if (setup && (["readyBy", "responsible", "responsibleId", "responsibleType", "tasks", "notes"] as const).some((key) => setup[key] !== undefined)) {
      const storedTasks = stored.setupPlan?.setupTasks;
      const was = recordOf(storedTasks);
      const wasTasks = Array.isArray(storedTasks) ? storedTasks : linesIn(was.simplifiedTasks);
      const readyBy = setup.readyBy !== undefined ? setup.readyBy ?? "" : typeof was.readyBy === "string" ? was.readyBy : "";
      const tasks = setup.tasks ?? wasTasks;
      const setupDbData = {
        setupRequired: tasks.length > 0 || !!readyBy,
        setupNotes: setup.notes !== undefined ? setup.notes : stored.setupPlan?.setupNotes ?? null,
        setupTasks: {
          readyBy,
          responsible: setup.responsible !== undefined ? setup.responsible ?? "" : typeof was.responsible === "string" ? was.responsible : "",
          responsibleId: setup.responsibleId !== undefined ? setup.responsibleId : (was.responsibleId as string | null | undefined) ?? null,
          responsibleType: setup.responsibleType !== undefined ? setup.responsibleType : (was.responsibleType as string | null | undefined) ?? null,
          simplifiedTasks: tasks,
        },
      };
      if (stored.setupPlan) await tx.update(beoSetupPlans).set({ ...setupDbData, updatedAt: new Date() }).where(eq(beoSetupPlans.eventId, party.id));
      else await tx.insert(beoSetupPlans).values({ ...setupDbData, eventId: party.id });
    }

    if (body.slipsTime !== undefined) {
      if (!stored.hasPackage) refuse(400, "This party has no package, so it has no slips time of its own.");
      await tx.update(beoPackageSnapshots).set({ slipsTime: body.slipsTime, updatedAt: new Date() }).where(eq(beoPackageSnapshots.eventId, party.id));
    }

    return leftBySave(tx, req, party, "food", stored, readFoodPart);
  });

  await generateTimelineFromBeo(party.id);
  // The BEO's newly approved priced lines put on the party's bills at the POS, as the editor's Save does (SCRUM-1001).
  // It marks the lines it billed (billingSync), which no version reads, so the versions this Save left stand.
  const additionalBilling: AdditionalBillingResult | null = kitchenNamed || body.bar !== undefined ? await syncApprovedBeoAdditions(party.id, userId) : null;
  const after = await readFoodPart(db, party.id);
  return { ...after, version: saved.version, partVersions: saved.partVersions, changed: saved.changed, additionalBilling, paidLinesKept, allergy: await allergyNow(party.id) };
}

// ─── Notes ──────────────────────────────────────────────────────────────────

async function saveNotesPart(req: Request, party: Party, body: NotesPartBody): Promise<Record<string, unknown>> {
  const userId = req.user!.id;
  const saved = await db.transaction(async (tx) => {
    await holdPart(tx, party, "notes", body.version);
    const before = await readNotesPart(tx, party.id);
    const columns = {
      ...(body.requests !== undefined ? { specialRequests: body.requests } : {}),
      ...(body.finalMessage !== undefined ? { internalStaffNotes: body.finalMessage } : {}),
    };
    if (Object.keys(columns).length > 0) {
      await tx.update(coreEvents).set({ ...columns, updatedAt: new Date(), updatedByUserId: userId }).where(eq(coreEvents.id, party.id));
    }
    if (body.reminders !== undefined) {
      const [billing] = await tx.select().from(beoEventBilling).where(eq(beoEventBilling.eventId, party.id)).for("update");
      const addOns = recordOf(billing?.addOns);
      const details = recordOf(addOns.partyDetails);
      const wasItems = linesIn(details.items).map(recordOf);
      // The reminders as the print reads the old POS line items (beo-routes.ts, the PDF's POS box); a
      // price an older line kept stays with it, a new one has none (SCRUM-822: never billed).
      const items = body.reminders.map((r) => {
        const was = wasItems.find((w) => w.id === r.id);
        return {
          id: r.id,
          description: r.description,
          type: r.type ?? (was?.type === "included" ? "included" : "extra"),
          price: typeof was?.price === "number" ? was.price : 0,
          notes: r.notes ?? "",
        };
      });
      const nextAddOns = { ...addOns, partyDetails: { ...details, items } };
      if (billing) {
        await tx.update(beoEventBilling).set({ addOns: nextAddOns, updatedAt: new Date() }).where(eq(beoEventBilling.eventId, party.id));
      } else {
        await tx.insert(beoEventBilling).values({ eventId: party.id, addOns: nextAddOns });
        // As the editor's Save does when it makes the billing row (SCRUM-840): the row takes the
        // deposit the party already holds, so every place reads the one deposit. Nothing is changed.
        const [ev] = await tx.select({ prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate }).from(coreEvents).where(eq(coreEvents.id, party.id));
        const holds = currentDeposit(null, ev);
        if (holds.amountThb > 0) await writePartyDeposit(tx, { eventId: party.id, deposit: holds, now: new Date(), event: false });
      }
    }
    return leftBySave(tx, req, party, "notes", before, readNotesPart);
  });
  await generateTimelineFromBeo(party.id);
  return { ...saved.after, version: saved.version, partVersions: saved.partVersions, changed: saved.changed, additionalBilling: null, paidLinesKept: [], allergy: await allergyNow(party.id) };
}

export function registerBeoPartRoutes(app: Express) {
  app.put("/api/events/:eventId/beo/parts/event", requireAuth, requireManager, partRoute("event", eventPartBodySchema, saveEventPart));
  app.put("/api/events/:eventId/beo/parts/food", requireAuth, requireManager, partRoute("food", foodPartBodySchema, saveFoodPart));
  app.put("/api/events/:eventId/beo/parts/notes", requireAuth, requireManager, partRoute("notes", notesPartBodySchema, saveNotesPart));
}
