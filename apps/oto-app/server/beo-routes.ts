import type { DbExecutor } from "./lib/packageSnapshot";
import type { BeoAiSetMenuItem } from "@shared/beoAiFill";
import { partyExtrasOf } from "@shared/beoPartyExtras";
import { supportingHostsSchema, type BeoSupportingHostNames } from "@shared/beoSupportingHosts";
import { supportingHostNamesOf, supportingHostsAreInScope, writeBeoHosts } from "./lib/beoSupportingHosts";
import { Express, type NextFunction, type Request, type Response } from "express";
import { requireAuth } from "./auth";
import { canUserAccessBranch, requireManager } from "./auth-middleware";
import { db } from "./db";
import { 
  beoLocations, insertBeoLocationSchema,
  beoPartyHostAssignments, insertBeoPartyHostAssignmentSchema,
  beoEntertainmentAssignments, insertBeoEntertainmentAssignmentSchema,
  beoSetupPlans, insertBeoSetupPlanSchema,
  beoKitchenPlans, insertBeoKitchenPlanSchema,
  beoBarPlans,
  beoEventBilling, insertBeoEventBillingSchema,
  beoTimelineItems, insertBeoTimelineItemSchema,
  beoEntertainmentOptions, insertBeoEntertainmentOptionSchema,
  beoSetupItemOptions, insertBeoSetupItemOptionSchema,
  beoAssignmentTargets, insertBeoAssignmentTargetSchema,
  beoSetupItems, insertBeoSetupItemSchema,
  beoEntertainmentItems, insertBeoEntertainmentItemSchema,
  eventLineItemTemplates, insertEventLineItemTemplateSchema,
  eventLineItems, insertEventLineItemSchema,
  beoPackageSnapshots,
  beoPackageSnapshotItems,
  beoEntertainmentSelections,
  beoSetMenuTemplates,
  beoSetMenuSelections,
  setMenuTemplateItemsSchema,
  coreEvents,
  users,
  roles,
  branches,
  employees,
  tasks,
  type BeoEventWithDetails,
  type UserWithBranchAccess,
} from "@shared/schema";
import crypto from "crypto";
import { eq, and, asc, desc, sql, inArray } from "drizzle-orm";
import { generateBeoKitchenPdf, generateBeoPdf, type BeoPdfData } from "./pdf";
import { readBeoProgramme } from "./lib/beoProgrammeRead";
import { readFillTillMenu } from "./lib/beoFillTillMenu";
import { partyPackageTotal } from "@shared/partyPackageTotal";
import { syncApprovedBeoAdditions } from "./lib/beoAdditionalBilling";
import { keepPaidBeoLines, type BeoPaidLineKept } from "@shared/beoPaidLines";
import { paidBeoQuantitiesOf } from "./lib/beoPaidLinesRead";
import { currentDeposit, depositOfBillingColumns, sameDeposit, writePartyDeposit } from "./lib/partyDeposit";
import {
  decideDepositSave,
  depositChangeRefused,
  depositNamedBy,
  expectedDepositOf,
  lowersDeliberately,
  oneDepositOf,
  partyDetailsWithDeposit,
  type GatewayFloor,
} from "./lib/depositSaveGuard";
import { gatewayDepositFloor } from "./party-deposit-routes";
import type { DepositSaveNote } from "@shared/partyDeposit";
import { OBJECT_STORAGE } from "./config/env";
import { activityPeopleOf, beoTimelineSourceOf, madeStepRowsOf, moveHiddenStepKeys, readBeoTimeline, tickMadeStep } from "./lib/beoTimelineRead";
import { writeActivityPeople } from "./lib/beoActivityPeopleWrite";
import { activityPeopleOfBody } from "@shared/beoActivityPeople";
import { servingRefusal } from "@shared/beoServingTimes";
import { BEO_DEPOSIT_MANAGERS_ONLY, mayChangeBeoDeposit, partyMoneyClosed, partyMoneyIsThePos } from "@shared/beoDepositManager";
import { posTakesDepositsAt } from "./beo-pos-deposits-routes";
import { guestsSocksRefusal } from "@shared/beoGuestsSocks";
import { uploadToObjectStorage } from "./file-storage";
import { s3PresignedGet } from "./storage/s3Storage";
import { onStaff } from "./lib/payOnlyAccess";
import { resolveSetMenuLines, setMenuChoicesOfKitchenPlan } from "./lib/setMenuResolve";
import { adultsDifferOf, adultsModeOf, adultsSetCopiesUncoded, adultsSetLinesTillCoded, adultsSetLineWantsCode, isAdultsMode } from "@shared/kitchenAdults";
import { SET_MENU_LINK_STALE, heldSetMenuId, setMenuChanges, setMenuLinkIsStale, withoutSetMenuLines } from "@shared/setMenuChange";
import { adultsModePartyOf, menusWithAdultsMode } from "./lib/beoAdultsMode";
import { BEO_PARTS, EVENT_PART_COLUMNS, partVersionsOf, type BeoPart } from "./lib/beoPartVersions";
import { beoClockNow, readBeoParts, recordBeoActivity, recordEditorSave, timelineRowWords } from "./lib/beoActivity";
import { timelineRowChangeSchema, timelineRowCreateSchema, timelineRowRefusal } from "./lib/beoTimelineBodies";
import { log } from "./lib/logger";
import { beoAllergyOf } from "@shared/beoAllergy";
import { refuseStartTime } from "@shared/eventStartTime";
import { cakeCountOf, kitchenPlanBodyRefusal, kitchenPlanPutBodySchema } from "./lib/kitchenPlanBody";

type KitchenMenuBucket = "kids" | "adults";
type BillingDetails = {
  partyDetails?: { packageName?: string; notes: string; items: { id?: string; label?: string; description?: string; type?: string; notes?: string }[] };
};
type KitchenPlanInput = Partial<typeof beoKitchenPlans.$inferInsert> & {
  menus?: KitchenMenuCollection;
  simplifiedMenus?: KitchenMenuCollection;
  cakePrice?: number;
  cakeIncluded?: boolean;
  setMenuSelectionSubmittedAt?: unknown;
};
type KitchenPlanWrite = Partial<typeof beoKitchenPlans.$inferInsert> & { menus?: KitchenMenuCollection; simplifiedMenus?: KitchenMenuCollection | null };
type KitchenMenuLine = { source?: string; [key: string]: unknown };
type KitchenMenuCollection = Record<string, unknown>;

function asMenuCollection(value: unknown): KitchenMenuCollection {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as KitchenMenuCollection
    : {};
}

function asMenuItems(value: unknown): KitchenMenuLine[] {
  return Array.isArray(value) ? value as KitchenMenuLine[] : [];
}

function withoutSetMenuItems(value: unknown): KitchenMenuCollection {
  const menus = asMenuCollection(value);
  return {
    ...menus,
    kids: asMenuItems(menus.kids).filter((item) => item.source !== "set_menu"),
    adults: asMenuItems(menus.adults).filter((item) => item.source !== "set_menu"),
  };
}

function replaceSetMenuItems(
  value: unknown,
  bucket: KitchenMenuBucket,
  resolvedItems: KitchenMenuLine[],
): KitchenMenuCollection {
  const menus = asMenuCollection(value);
  const additionalItems = asMenuItems(menus[bucket])
    .filter((item) => item.source !== "set_menu");
  return {
    ...menus,
    [bucket]: [...resolvedItems, ...additionalItems],
  };
}

/**
 * The parent's resolved set-menu lines written into the plan: the kids'
 * bucket (or the adults', on a plan of before that holds only an adults'
 * list). SCRUM-1097 (D6, the sales team's "the kids' menu must not copy into
 * the adults'"): the family's choice is the kids' menu, and only that. A
 * choice made or changed for the kids no longer copies its lines into the
 * adults' own list (SCRUM-829's mirror); their dishes, a copy of before among
 * them, stay. SCRUM-970, as every writer keeps it (`withAdultsDiffer`): an
 * adults' set line the kids now hold as the same dish carries no till code of
 * its own, as the kids' line carries none. SCRUM-1132: the till reads it as
 * the adults' own line of the dish, with the code the set menu gives it (app
 * migration 0068), beside the kids' line.
 */
function writeResolvedSetMenu(
  value: unknown,
  bucket: KitchenMenuBucket,
  resolvedItems: KitchenMenuLine[],
): KitchenMenuCollection {
  const next = replaceSetMenuItems(value, bucket, resolvedItems);
  if (bucket !== "kids" || !Array.isArray(next.adults)) return next;
  return { ...next, adults: adultsSetCopiesUncoded(resolvedItems, asMenuItems(next.adults)) };
}

/**
 * A Save made with a form opened before the family answered the set-menu link
 * (`isStaleSetMenuSubmission`): the family's lines stand over the form's in
 * the list the set menu is kept in (the kids', or the adults' on a plan of
 * before that holds only theirs), with the form's other lines. SCRUM-1097
 * (D6): the other list is the form's as sent. The family's answer never
 * touches the adults' own list, so a form that changed it is not stale there,
 * and the kids' set menu is never copied into it (SCRUM-829 copied it when
 * the form's adults' list held set lines and the stored one none).
 */
function preserveServerSetMenuItems(
  staffValue: unknown,
  persistedValue: unknown,
  preserveSubmittedItems: boolean,
): KitchenMenuCollection {
  const staffMenus = asMenuCollection(staffValue);
  if (!preserveSubmittedItems) return staffMenus;

  const persistedMenus = asMenuCollection(persistedValue);
  const mergeBucket = (bucket: KitchenMenuBucket) => {
    const staffItems = asMenuItems(staffMenus[bucket]);
    const persistedSetItems = asMenuItems(persistedMenus[bucket])
      .filter((item) => item.source === "set_menu");
    return [...persistedSetItems, ...staffItems.filter((item) => item.source !== "set_menu")];
  };

  return {
    ...staffMenus,
    kids: mergeBucket("kids"),
    adults: resolveSetMenuBucket(persistedMenus) === "adults" ? mergeBucket("adults") : asMenuItems(staffMenus.adults),
  };
}

/**
 * SCRUM-829: the plan's "Different for adults" switch recorded as every reader
 * resolves it (adultsDifferOf, shared/kitchenAdults.ts) — a boolean the client
 * sent stands; a write without one (an editor from before the switch, a
 * route that spreads the plan) records what its two lists say — so the plan
 * the till reads (otoapp_v.event_packages, migration 0048) never disagrees
 * with the editor or the BEO PDF about a plan written since.
 */
function withAdultsDiffer(value: unknown): KitchenMenuCollection {
  const menus = asMenuCollection(value);
  // SCRUM-970: an adults' set-menu line that is now the kids' dish in its group (the BEO's Save, the
  // till's kitchen edit) carries no till code of its own, as the kids' line does not.
  const adults = Array.isArray(menus.adults) ? { adults: adultsSetCopiesUncoded(asMenuItems(menus.kids), asMenuItems(menus.adults)) } : {};
  return { ...menus, ...adults, adultsDiffer: typeof menus.adultsDiffer === "boolean" ? menus.adultsDiffer : adultsDifferOf(menus) };
}

/**
 * SCRUM-978 (the lane's review): an adults' set-menu line the till reads as the adults' own (another
 * count than the kids' line: "Different for adults" copies the kids' set lines, uncoded, and staff
 * change the count) carries the till code the party's set menu gives it, as the till's plan view
 * (app migration 0050) reads the kids' line's (adultsSetLinesTillCoded, shared/kitchenAdults.ts), so
 * the till names it and never lists it "not on the till menu". The set menu is read only when such a
 * line is there, from the party's own park group, and only while the set menu is on (as the view).
 */
async function withAdultsSetCodes(tx: DbExecutor, eventId: string, setMenu: { enabled: unknown; templateId: unknown }, menus: KitchenMenuCollection): Promise<KitchenMenuCollection> {
  const kids = asMenuItems(menus.kids);
  const adults = asMenuItems(menus.adults);
  const templateId = typeof setMenu.templateId === "string" ? setMenu.templateId : "";
  if (setMenu.enabled !== true || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(templateId)) return menus;
  if (!adults.some((line) => adultsSetLineWantsCode(kids, line))) return menus;
  const [template] = await tx.select({ items: beoSetMenuTemplates.items }).from(beoSetMenuTemplates)
    .innerJoin(coreEvents, and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, beoSetMenuTemplates.tenantId)))
    .where(eq(beoSetMenuTemplates.id, templateId));
  return template ? { ...menus, adults: adultsSetLinesTillCoded(kids, adults, template.items) } : menus;
}

/**
 * SCRUM-1098 (BEO redesign F2, F3; BUILD_PLAN.md 2.7): what both papers print, the Staff BEO
 * (`GET …/beo/pdf`) and the Kitchen sheet (`GET …/beo/kitchen-pdf`), read once here for a party
 * whose access the route has checked, so the two papers read the same stored BEO the same way:
 * the party, its hosts, setup, kitchen and bar plans, the set menu's items of the party's own park
 * group (kitchen names and portions, D14 C), the Day-of dietary notes (one place the allergy is read
 * from, D8), the steps mark (D6), the package's snapshot and Party Details' lines by name, and the
 * programme, the one list (D22). No money is read (D16): not the POS's figures, not the POS's menu,
 * not a typed price; the papers carry none.
 */
async function beoPrintDataOf(event: typeof coreEvents.$inferSelect): Promise<BeoPdfData> {
  const eventId = event.id;
  const [partyHost] = await db.select().from(beoPartyHostAssignments)
    .where(eq(beoPartyHostAssignments.eventId, eventId));

  const [setupPlan] = await db.select().from(beoSetupPlans)
    .where(eq(beoSetupPlans.eventId, eventId));

  const [kitchenPlan] = await db.select().from(beoKitchenPlans)
    .where(eq(beoKitchenPlans.eventId, eventId));

  const [pdfBarPlan] = await db.select().from(beoBarPlans)
    .where(eq(beoBarPlans.eventId, eventId));

  const [pdfSetMenuSel] = await db.select({
    isSubmitted: beoSetMenuSelections.isSubmitted,
    submittedAt: beoSetMenuSelections.submittedAt,
    templateId: beoSetMenuSelections.templateId,
  }).from(beoSetMenuSelections)
    .where(eq(beoSetMenuSelections.eventId, eventId));

  let pdfSetMenuTemplateName: string | undefined;
  // SCRUM-1098 (F1): the set menu's items too, so the Kitchen takes a line's group label by its
  // group id and, once every choice has one, the kitchen's names and portions (D14 C, R6). Only the
  // party's own park group's set menu is read.
  let pdfSetMenuItems: unknown[] | undefined;
  // SCRUM-1138: the party's set menu is the kitchen plan's; the family's link (made for a set menu the
  // party may since have changed) names it only for a plan of before that names none.
  const resolvedSetMenuTemplateId = kitchenPlan?.setMenuTemplateId || pdfSetMenuSel?.templateId;
  if (resolvedSetMenuTemplateId) {
    const [tmpl] = await db.select({ name: beoSetMenuTemplates.name, items: beoSetMenuTemplates.items })
      .from(beoSetMenuTemplates)
      .where(and(eq(beoSetMenuTemplates.id, resolvedSetMenuTemplateId), eq(beoSetMenuTemplates.tenantId, event.tenantId)));
    pdfSetMenuTemplateName = tmpl?.name;
    pdfSetMenuItems = Array.isArray(tmpl?.items) ? tmpl.items : undefined;
  }

  const [billing] = await db.select().from(beoEventBilling)
    .where(eq(beoEventBilling.eventId, eventId));

  // SCRUM-1098 (F2, D22): the programme, the one list, as the record's Programme part reads it.
  const programme = await readBeoProgramme(eventId, event.tenantId);

  let location = null;
  if (event.locationId) {
    const [loc] = await db.select().from(beoLocations)
      .where(eq(beoLocations.id, event.locationId));
    location = loc;
  }

  let branch = null;
  if (event.branchId) {
    const [b] = await db.select().from(branches)
      .where(eq(branches.id, event.branchId));
    branch = b;
  }

  let partyHostUserName = "";
  let partyHostRoleName = "";
  let partyHostEmployeeName = "";
  let backupHostEmployeeName = "";
  const namedHostUserId = partyHost?.assignedUserId || partyHost?.resolvedUserId;
  if (namedHostUserId) {
    const [resolvedUser] = await db.select().from(users).where(eq(users.id, namedHostUserId));
    partyHostUserName = resolvedUser?.fullName || "";
  }
  if (partyHost?.assignedRoleId) {
    const [role] = await db.select().from(roles).where(eq(roles.id, partyHost.assignedRoleId));
    partyHostRoleName = role?.name || "";
  }
  if (partyHost?.assignedEmployeeId) {
    const [employee] = await db.select().from(employees).where(eq(employees.id, partyHost.assignedEmployeeId));
    partyHostEmployeeName = employee?.nickname || employee?.fullName || "";
  }
  if (partyHost?.backupEmployeeId) {
    const [backupEmployee] = await db.select().from(employees).where(eq(employees.id, partyHost.backupEmployeeId));
    backupHostEmployeeName = backupEmployee?.nickname || backupEmployee?.fullName || "";
  } else if (partyHost?.backupUserId) {
    const [backupUser] = await db.select().from(users).where(eq(users.id, partyHost.backupUserId));
    backupHostEmployeeName = backupUser?.preferredName || backupUser?.fullName || "";
  }

  let setupUserName = "";
  if (setupPlan?.resolvedUserId) {
    const [resolvedUser] = await db.select().from(users).where(eq(users.id, setupPlan.resolvedUserId));
    setupUserName = resolvedUser?.fullName || "";
  }

  const [pdfPkgSnapshot] = await db.select().from(beoPackageSnapshots)
    .where(eq(beoPackageSnapshots.eventId, eventId));

  const billingAddOns = billing?.addOns as BillingDetails | null;
  const partyDetails = billingAddOns?.partyDetails || null;
  // D16: Party Details' lines by name and kind only; their prices, the base price and the deposit stay unread.
  const partyDetailsLines = Array.isArray(partyDetails?.items)
    ? partyDetails.items.map((i) => ({ id: i?.id, label: String(i?.label || i?.description || ""), type: String(i?.type || ""), notes: i?.notes || undefined }))
    : undefined;

  const setupTasksData = setupPlan?.setupTasks as { readyBy?: string; responsible?: string; simplifiedTasks?: { itemLabel?: string; label?: string; notes?: string }[] } | null;
  const simplifiedTasks = setupTasksData?.simplifiedTasks || [];
  const setupResponsible = setupTasksData?.responsible || setupUserName || "";

  return {
    eventTitle: event.title,
    eventType: event.eventType,
    eventDate: event.eventDate,
    startTime: event.startTime || "",
    endTime: event.endTime || undefined,
    status: event.status,
    childName: event.childName || undefined,
    parentName: event.parentName || undefined,
    bookingName: event.bookingName || undefined,
    bookingNumber: event.bookingNumber,
    guestOrdersPaidBy: event.guestOrdersPaidBy,
    whatsappPhone: event.whatsappPhoneRaw || undefined,
    kidTurningAge: event.kidTurningAge ?? undefined,
    numChildren: event.numChildren || undefined,
    numAdults: event.numAdults || undefined,
    // SCRUM-1031: the expected extra guests and the socks arrangement, as the party stores them.
    expectedExtraKids: event.expectedExtraKids,
    expectedExtraAdults: event.expectedExtraAdults,
    socksArrangement: event.socksArrangement,
    socksNote: event.socksNote,
    programName: event.programName || undefined,
    programDetails: event.programDetails || undefined,
    activities: event.activities || undefined,
    decoration: event.decoration || undefined,
    location: location?.name || undefined,
    locationText: event.locationText || location?.name || undefined,
    allergiesNotes: event.allergiesNotes || undefined,
    cakeNotes: event.cakeNotes || undefined,
    specialRequests: event.specialRequests || undefined,
    internalStaffNotes: event.internalStaffNotes || undefined,
    partyHost: partyHost ? {
      assignedName: partyHostEmployeeName || partyHostUserName || undefined,
      backupName: backupHostEmployeeName || undefined,
      roleName: partyHostRoleName || undefined,
      supportingHostNames: await supportingHostNamesOf(db, partyHost.supportingHosts, event.tenantId),
      responsibilities: (partyHost.responsibilities as string[]) || undefined,
      notes: partyHost.notes || undefined,
    } : undefined,
    setupPlan: setupPlan ? {
      readyBy: setupTasksData?.readyBy || undefined,
      responsible: setupResponsible || undefined,
      tasks: simplifiedTasks.length > 0
        ? simplifiedTasks.map((t) => ({
            itemLabel: t.itemLabel || t.label || "",
            notes: t.notes || undefined,
          }))
        : undefined,
      notes: setupPlan.setupNotes || undefined,
    } : undefined,
    kitchenPlan: kitchenPlan ? {
      required: kitchenPlan.foodRequired ?? true,
      menus: kitchenPlan.menus as NonNullable<BeoPdfData["kitchenPlan"]>["menus"] || undefined,
      setMenuEnabled: kitchenPlan.setMenuEnabled,
      setMenuTemplateName: pdfSetMenuTemplateName,
      // SCRUM-970: the moment as such (ISO), printed on the park's clock.
      setMenuSelectionStatus: pdfSetMenuSel
        ? { isSubmitted: pdfSetMenuSel.isSubmitted, submittedAt: pdfSetMenuSel.submittedAt ? new Date(pdfSetMenuSel.submittedAt).toISOString() : null }
        : null,
      cakeMode: kitchenPlan.cakeMode || undefined,
      cakeQuantity: kitchenPlan.cakeQuantity,
      cakeTime: kitchenPlan.cakeTime || undefined,
      cakeNotes: kitchenPlan.cakeNotes || undefined,
      notes: kitchenPlan.kitchenNotes || undefined,
      // SCRUM-1098 (F1, D8): the Day-of view's dietary notes, one place the one allergy is read from.
      dietaryNotes: kitchenPlan.dietaryNotes || undefined,
    } : undefined,
    // SCRUM-1098 (F1): the set menu's items (labels by group id, kitchen names and portions) and the
    // party's steps mark (a party made since the release with its steps open: adults "not chosen yet").
    setMenuItems: pdfSetMenuItems,
    beoStepsDoneAt: event.beoStepsDoneAt ?? null,
    barPlan: pdfBarPlan ? {
      serviceTime: pdfBarPlan.serviceTime || undefined,
      items: (pdfBarPlan.items as NonNullable<BeoPdfData["barPlan"]>["items"]) || [],
    } : undefined,
    partyExtras: partyExtrasOf(billingAddOns).map(({ label, qty }) => ({ label, qty })),
    partyDetails: partyDetails ? {
      packageName: partyDetails.packageName || undefined,
      items: partyDetailsLines,
      notes: partyDetails.notes || undefined,
    } : undefined,
    programme,
    // SCRUM-1028: the header's package as the party's snapshot stores it.
    packageSnapshot: pdfPkgSnapshot ? {
      packageName: pdfPkgSnapshot.packageName,
      kidsIncluded: pdfPkgSnapshot.kidsIncluded,
      adultsIncluded: pdfPkgSnapshot.adultsIncluded,
      includedSummary: pdfPkgSnapshot.includedSummary,
    } : undefined,
    branchName: branch?.name || undefined,
    branchAddress: branch?.address || undefined,
    branchLogoUrl: branch?.logoUrl || undefined,
    // SCRUM-970: the party's park's clock, for the dates and times the papers print.
    parkTimeZone: branch?.timezone || undefined,
  };
}

function isStaleSetMenuSubmission(
  selection: { isSubmitted: boolean; submittedAt: Date | null } | undefined,
  clientSubmittedAt: unknown,
): boolean {
  if (!selection?.isSubmitted || !selection.submittedAt) return false;
  if (typeof clientSubmittedAt !== "string") return true;
  const parsedClientDate = new Date(clientSubmittedAt);
  return Number.isNaN(parsedClientDate.getTime()) ||
    selection.submittedAt.toISOString() !== parsedClientDate.toISOString();
}

/**
 * The list the family's set-menu answer is written into: the kids'. Only a plan of before that
 * keeps the set menu in the adults' list as its one list (no kids' line, adults' set-menu lines)
 * keeps it there. SCRUM-1097 (D6, D7): an adults' own menu planned before the family chose (the
 * adults' preorder typed at booking, the kids' list still empty) is not that list: the set menu
 * is the kids' menu, and written into the adults' it printed "adults only" with nothing for the kids.
 */
function resolveSetMenuBucket(value: unknown): KitchenMenuBucket {
  const menus = asMenuCollection(value);
  const kidsItems = asMenuItems(menus.kids);
  const adultsItems = asMenuItems(menus.adults);
  return kidsItems.length === 0 && adultsItems.some((item) => item.source === "set_menu") ? "adults" : "kids";
}

/**
 * A satang amount (the package, line-item and entertainment tables) as the
 * whole baht an event billing line holds (`event_line_items.unit_price_inc_vat`).
 * Rounded, since the billing column has no fraction.
 */
export function wholeBahtFromSatang(satang: number | null | undefined): number {
  return Math.round((satang ?? 0) / 100);
}

export async function lockKitchenPlanMutation(tx: DbExecutor, eventId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${eventId}))`);
}

/**
 * THE BEO'S SAVE OF THE KITCHEN AND BAR PLANS, as one code path (SCRUM-907).
 * The editor's Save (`PUT /api/events/:eventId/beo`, below) and the till's
 * door for a manager's change (server/directory/kitchenPlanRoutes.ts) both
 * write through these, so every rule of the kitchen plan holds whoever
 * changed it: the form's fields mapped to the plan's columns, the set menu a
 * parent submitted kept over a stale form, the adults' list and its switch
 * recorded as their readers resolve them (SCRUM-829).
 */
export function kitchenPlanDbDataOf(kp: KitchenPlanInput): KitchenPlanWrite {
  const cakes = cakeCountOf(kp.cakeQuantity);
  return {
    foodRequired: kp.foodRequired ?? true,
    cakeMode: kp.cakeMode || "NONE",
    // SCRUM-978 (SCRUM-966 point 5): how many cakes, as the editor's Save sends it (the editor held
    // and sent it, and it was never written: a count changed in the editor was back after a reload).
    // Written only when the form names one, 1 to 99 (numeric text as its number): a writer that sends
    // none (the till's kitchen edit) keeps the plan's own count, never resets it.
    ...(cakes !== null ? { cakeQuantity: cakes } : {}),
    cakeNotes: kp.cakeNotes || null,
    cakeTime: kp.cakeTime || null,
    // SCRUM-1030: the Kitchen Notes, the plan's own column the Day-of view already edits, written
    // only when the body names them (the BEO editor names them when they were changed in it): a
    // writer that sends none keeps the plan's own.
    ...("kitchenNotes" in kp ? { kitchenNotes: typeof kp.kitchenNotes === "string" && kp.kitchenNotes.trim() ? kp.kitchenNotes : null } : {}),
    serviceSchedule: kp.serviceSchedule || [],
    setMenuEnabled: kp.setMenuEnabled ?? false,
    setMenuTemplateId: kp.setMenuTemplateId || null,
    menus: {
      // Canonical menus preserve the parent-resolved group identity;
      // simplifiedMenus remains a compatibility fallback for old clients.
      kids: kp.menus?.kids ?? kp.simplifiedMenus?.kids ?? [],
      adults: kp.menus?.adults ?? kp.simplifiedMenus?.adults ?? [],
      // SCRUM-829: "Different for adults", as the editor's switch stands; an editor
      // from before the switch sends none, and the plan records what its lists say
      // (withAdultsDiffer, below, once the parent's lines are in).
      ...(typeof kp.menus?.adultsDiffer === "boolean" ? { adultsDiffer: kp.menus.adultsDiffer } : {}),
      // SCRUM-1093 (M5): the adults' mode, when the writer names one; a writer that names none keeps
      // the plan's own (writeKitchenPlanRow, server/lib/beoAdultsMode.ts).
      ...(isAdultsMode(kp.menus?.adultsMode) ? { adultsMode: kp.menus.adultsMode } : {}),
      cakePrice: kp.cakePrice || 0,
      cakeIncluded: kp.cakeIncluded !== false,
      kidsFoodTime: kp.menus?.kidsFoodTime || "",
      adultsFoodTime: kp.menus?.adultsFoodTime || "",
    },
    simplifiedMenus: kp.simplifiedMenus || {
      kids: kp.menus?.kids || [],
      adults: kp.menus?.adults || [],
    },
  };
}

/** The kitchen plan's row written from those columns. The caller holds the plan's lock (`lockKitchenPlanMutation`). */
export async function writeKitchenPlanRow(
  tx: DbExecutor,
  eventId: string,
  kitchenDbData: KitchenPlanWrite,
  setMenuSelectionSubmittedAt: unknown,
): Promise<void> {
  const [existingKitchen] = await tx.select().from(beoKitchenPlans)
    .where(eq(beoKitchenPlans.eventId, eventId));

  if (existingKitchen) {
    const [selection] = await tx.select({
      isSubmitted: beoSetMenuSelections.isSubmitted,
      submittedAt: beoSetMenuSelections.submittedAt,
    }).from(beoSetMenuSelections)
      .where(eq(beoSetMenuSelections.eventId, eventId));
    // SCRUM-1138 (fault 2): a Save that changes the set menu keeps no line of the old one, the family's included.
    const setMenuChanged = setMenuChanges(
      { enabled: existingKitchen.setMenuEnabled, templateId: existingKitchen.setMenuTemplateId },
      { enabled: kitchenDbData.setMenuEnabled, templateId: kitchenDbData.setMenuTemplateId },
    );
    const preserveSubmittedItems = !setMenuChanged && isStaleSetMenuSubmission(selection, setMenuSelectionSubmittedAt);
    // SCRUM-978: and the adults' own set lines coded from the set menu (withAdultsSetCodes).
    // SCRUM-1093 (M5): and the adults' mode stored beside the switch, agreeing with it.
    const menus = await withAdultsSetCodes(
      tx,
      eventId,
      { enabled: kitchenDbData.setMenuEnabled, templateId: kitchenDbData.setMenuTemplateId },
      await menusWithAdultsMode(tx, eventId, withAdultsDiffer(preserveServerSetMenuItems(kitchenDbData.menus, existingKitchen.menus, preserveSubmittedItems)), existingKitchen.menus),
    );
    const simplifiedMenus = preserveServerSetMenuItems(
      kitchenDbData.simplifiedMenus,
      existingKitchen.simplifiedMenus ?? existingKitchen.menus,
      preserveSubmittedItems,
    );
    await tx.update(beoKitchenPlans)
      .set({ ...kitchenDbData, menus, simplifiedMenus, updatedAt: new Date() })
      .where(eq(beoKitchenPlans.eventId, eventId));
  } else {
    const menus = await withAdultsSetCodes(
      tx,
      eventId,
      { enabled: kitchenDbData.setMenuEnabled, templateId: kitchenDbData.setMenuTemplateId },
      await menusWithAdultsMode(tx, eventId, withAdultsDiffer(kitchenDbData.menus), null),
    );
    await tx.insert(beoKitchenPlans)
      .values({ ...kitchenDbData, menus, eventId });
  }
}

/** A Save's lists with every billed and paid line kept, against the plan as stored now (SCRUM-1002 ruling 3; the till's counts: server/lib/beoPaidLinesRead.ts). */
export async function keepPaidLinesOnSave(
  tx: DbExecutor,
  eventId: string,
  incoming: { menus?: Record<string, unknown>; barItems?: unknown },
  paid: ReadonlyMap<string, number> | null,
): Promise<ReturnType<typeof keepPaidBeoLines>> {
  if (paid?.size === 0) return { ...incoming, kept: [] };
  const [kitchen] = await tx.select({ menus: beoKitchenPlans.menus }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const [bar] = await tx.select({ items: beoBarPlans.items }).from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
  return keepPaidBeoLines({ menus: kitchen?.menus, barItems: bar?.items }, incoming, paid);
}

/**
 * SCRUM-1138 (fault 2, shared/setMenuChange.ts): a Save that changes the party's set menu, or switches
 * it off, takes the old set menu's lines (its choices and the dishes it always includes) out of the
 * lists it writes, before the paid-line rule and the write; extras, the adults' own dishes and every
 * other line stay. A Save that keeps the set menu, or a plan that held none, is answered as sent. The
 * caller holds the plan's lock (`lockKitchenPlanMutation`). Each set menu is read in the party's own
 * park group only.
 */
export async function withoutOldSetMenuLines<M extends Record<string, unknown> | null | undefined>(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  eventId: string,
  next: { enabled: unknown; templateId: unknown },
  lists: { menus: M; simplifiedMenus?: Record<string, unknown> | null },
): Promise<{ menus: M; simplifiedMenus?: Record<string, unknown> | null; changed: boolean }> {
  const [stored] = await tx.select({ enabled: beoKitchenPlans.setMenuEnabled, templateId: beoKitchenPlans.setMenuTemplateId })
    .from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  if (!stored || !setMenuChanges(stored, next)) return { ...lists, changed: false };
  const wasId = heldSetMenuId(stored);
  const keptId = heldSetMenuId(next);
  const templates = await tx.select({ id: beoSetMenuTemplates.id, items: beoSetMenuTemplates.items })
    .from(beoSetMenuTemplates)
    .innerJoin(coreEvents, and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, beoSetMenuTemplates.tenantId)))
    .where(inArray(beoSetMenuTemplates.id, [wasId, keptId].filter(Boolean)));
  const itemsOf = (id: string) => templates.find((t) => t.id === id)?.items ?? [];
  const strip = <C extends Record<string, unknown> | null | undefined>(menus: C): C => {
    if (!menus) return menus;
    const left = withoutSetMenuLines({ kids: asMenuItems(menus.kids), adults: asMenuItems(menus.adults) }, [itemsOf(wasId)], keptId ? itemsOf(keptId) : []);
    return {
      ...menus,
      ...(Array.isArray(menus.kids) ? { kids: left.kids } : {}),
      ...(Array.isArray(menus.adults) ? { adults: left.adults } : {}),
    };
  };
  return { menus: strip(lists.menus), ...(lists.simplifiedMenus !== undefined ? { simplifiedMenus: strip(lists.simplifiedMenus) } : {}), changed: true };
}

/** The bar plan's columns as the BEO's Save maps the form's fields. */
export function barPlanDbDataOf(bp: Partial<typeof beoBarPlans.$inferInsert>): Partial<typeof beoBarPlans.$inferInsert> {
  return {
    serviceTime: bp.serviceTime || null,
    items: bp.items || [],
  };
}

/** The bar plan's row written from those columns. */
export async function writeBarPlanRow(tx: DbExecutor, eventId: string, barDbData: Partial<typeof beoBarPlans.$inferInsert>): Promise<void> {
  const [existingBar] = await tx.select().from(beoBarPlans)
    .where(eq(beoBarPlans.eventId, eventId));
  if (existingBar) {
    await tx.update(beoBarPlans)
      .set({ ...barDbData, updatedAt: new Date() })
      .where(eq(beoBarPlans.eventId, eventId));
  } else {
    await tx.insert(beoBarPlans)
      .values({ ...barDbData, eventId });
  }
}

export async function generateTimelineFromBeo(eventId: string): Promise<void> {
  const [event] = await db.select().from(coreEvents)
    .where(eq(coreEvents.id, eventId));

  if (!event) return;

  // SCRUM-1027: the automatic rows are the steps the one timeline makes (shared/beoTimeline.ts), stored
  // for the Day-of view's ticks; a step whose time the BEO does not store is not stored (no time is
  // invented: a setup task is no longer placed 30 minutes before the start, a service block with no
  // time no longer 15 after it). Offsets are from the start, as the rows have always been held.
  // SCRUM-1050: the rows are made by madeStepRowsOf (server/lib/beoTimelineRead.ts), which the Day-of
  // view's first tick of a step not stored yet stores its row with, under the same source key.
  const sourceMap = madeStepRowsOf(event.startTime, await beoTimelineSourceOf(event));

  // SCRUM-1096 (D1): a dish's own serving time is keyed by its group or line now, not by its time. A
  // hidden row and a stored row still under the time's key of before move to the stable key here,
  // with their hidden state and their tick; until they have, every reader matches either key.
  const legacyKeys = new Set([...sourceMap.values()].map((row) => row.legacyKey).filter((key): key is string => !!key));
  const hiddenNow = event.suppressedTimelineSources || [];
  const suppressed = new Set<string>(
    hiddenNow.some((key) => legacyKeys.has(key)) ? await moveHiddenStepKeys(eventId, sourceMap) : hiddenNow,
  );

  // Fetch all existing system-generated timeline items for this event
  const existingSystemItems = await db.select().from(beoTimelineItems)
    .where(and(
      eq(beoTimelineItems.eventId, eventId),
      eq(beoTimelineItems.isSystemGenerated, true)
    ));

  const existingBySourceKey = new Map<string, typeof existingSystemItems[number]>();
  const existingNoSourceKey: typeof existingSystemItems = [];
  for (const item of existingSystemItems) {
    if (item.sourceKey) {
      existingBySourceKey.set(item.sourceKey, item);
    } else {
      existingNoSourceKey.push(item);
    }
  }

  // Delete legacy system-generated items that have no sourceKey (old purge-and-recreate leftovers)
  if (existingNoSourceKey.length > 0) {
    await db.delete(beoTimelineItems)
      .where(inArray(beoTimelineItems.id, existingNoSourceKey.map(i => i.id)));
  }

  // Process each source key
  for (const [sourceKey, { label, offsetMinutes, assignedToType, legacyKey }] of sourceMap.entries()) {
    // Skip suppressed sources
    if (suppressed.has(sourceKey) || (legacyKey && suppressed.has(legacyKey))) continue;

    // SCRUM-1096: a row still under the time's key of before is this step's row: it takes the stable key, keeping its tick.
    let existing = existingBySourceKey.get(sourceKey);
    let movedFrom: string | null = null;
    if (!existing && legacyKey && !sourceMap.has(legacyKey) && existingBySourceKey.has(legacyKey)) {
      existing = existingBySourceKey.get(legacyKey);
      movedFrom = legacyKey;
    }
    if (existing) {
      // Update if label or offset changed (never touch isCompleted or sortOrder)
      if (movedFrom || existing.label !== label || existing.offsetFromStartMinutes !== offsetMinutes) {
        await db.update(beoTimelineItems)
          .set({ label, offsetFromStartMinutes: offsetMinutes, ...(movedFrom ? { sourceKey } : {}), updatedAt: new Date() })
          .where(eq(beoTimelineItems.id, existing.id));
      }
      if (movedFrom) existingBySourceKey.delete(movedFrom);
      existingBySourceKey.delete(sourceKey); // Mark as handled
    } else {
      // Insert new system-generated item
      await db.insert(beoTimelineItems).values({
        eventId,
        label,
        offsetFromStartMinutes: offsetMinutes,
        assignedToType: assignedToType as typeof beoTimelineItems.$inferInsert.assignedToType,
        isSystemGenerated: true,
        sourceKey,
        sortOrder: 0,
      });
    }
  }

  // Delete system-generated rows whose sourceKey is no longer in the generated map
  // (source was removed from BEO, or is suppressed and already in DB from before suppression)
  // SCRUM-1027: a row staff ticked done is kept with its tick (who and when): the one timeline no
  // longer makes some steps the old rules stored (a setup task or a service block with no time of
  // its own, guests arriving at a start the party does not have). It is not shown again: the
  // timeline shows only the steps it makes and the rows typed by hand.
  const orphanedIds = [...existingBySourceKey.values()]
    .filter(item => !suppressed.has(item.sourceKey!))
    .filter(item => !item.isCompleted)
    .map(item => item.id);
  if (orphanedIds.length > 0) {
    await db.delete(beoTimelineItems)
      .where(inArray(beoTimelineItems.id, orphanedIds));
  }
}

export function registerBeoRoutes(app: Express) {
  // Event data is available only within the signed-in tenant and allowed branches.
  async function verifyEventAccess(eventId: string, user: UserWithBranchAccess | undefined): Promise<boolean> {
    if (!user?.tenantId) return false;
    const [event] = await db.select({ branchId: coreEvents.branchId }).from(coreEvents)
      .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)))
      .limit(1);
    return !!event && canUserAccessBranch(user, event.branchId);
  }

  // ---
  // BEO LOCATIONS
  // ---
  
  app.get("/api/beo/locations", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const branchId = req.query.branchId as string | undefined;
      
      if (branchId) {
        const locations = await db.select().from(beoLocations)
          .where(and(
            eq(beoLocations.tenantId, user.tenantId),
            eq(beoLocations.isActive, true),
            sql`(${beoLocations.branchId} = ${branchId} OR ${branchId} = ANY(${beoLocations.branchIds}))`
          ))
          .orderBy(asc(beoLocations.sortOrder));
        return res.json(locations);
      }
      
      const locations = await db.select().from(beoLocations)
        .where(eq(beoLocations.tenantId, user.tenantId))
        .orderBy(asc(beoLocations.sortOrder));
      res.json(locations);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/beo/locations", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const parsed = insertBeoLocationSchema.parse({ ...req.body, tenantId: user.tenantId });
      const [location] = await db.insert(beoLocations).values(parsed).returning();
      res.status(201).json(location);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/locations/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      const [updated] = await db.update(beoLocations)
        .set(req.body)
        .where(and(eq(beoLocations.id, id), eq(beoLocations.tenantId, user.tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Location not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/beo/locations/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      await db.update(beoLocations)
        .set({ isActive: false })
        .where(and(eq(beoLocations.id, id), eq(beoLocations.tenantId, user.tenantId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO ENTERTAINMENT OPTIONS (configurable)
  // ---

  app.get("/api/beo/entertainment-options", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const activeOnly = req.query.activeOnly === "true";
      
      if (activeOnly) {
        const options = await db.select().from(beoEntertainmentOptions)
          .where(and(
            eq(beoEntertainmentOptions.tenantId, user.tenantId),
            eq(beoEntertainmentOptions.isActive, true)
          ))
          .orderBy(asc(beoEntertainmentOptions.sortOrder));
        return res.json(options);
      }
      
      const options = await db.select().from(beoEntertainmentOptions)
        .where(eq(beoEntertainmentOptions.tenantId, user.tenantId))
        .orderBy(asc(beoEntertainmentOptions.sortOrder));
      res.json(options);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/beo/entertainment-options", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const parsed = insertBeoEntertainmentOptionSchema.parse({ ...req.body, tenantId: user.tenantId });
      const [option] = await db.insert(beoEntertainmentOptions).values(parsed).returning();
      res.status(201).json(option);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/entertainment-options/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      const [updated] = await db.update(beoEntertainmentOptions)
        .set(req.body)
        .where(and(eq(beoEntertainmentOptions.id, id), eq(beoEntertainmentOptions.tenantId, user.tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Entertainment option not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/beo/entertainment-options/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      await db.update(beoEntertainmentOptions)
        .set({ isActive: false })
        .where(and(eq(beoEntertainmentOptions.id, id), eq(beoEntertainmentOptions.tenantId, user.tenantId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO SETUP ITEM OPTIONS (configurable)
  // ---

  app.get("/api/beo/setup-item-options", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const activeOnly = req.query.activeOnly === "true";
      
      if (activeOnly) {
        const options = await db.select().from(beoSetupItemOptions)
          .where(and(
            eq(beoSetupItemOptions.tenantId, user.tenantId),
            eq(beoSetupItemOptions.isActive, true)
          ))
          .orderBy(asc(beoSetupItemOptions.sortOrder));
        return res.json(options);
      }
      
      const options = await db.select().from(beoSetupItemOptions)
        .where(eq(beoSetupItemOptions.tenantId, user.tenantId))
        .orderBy(asc(beoSetupItemOptions.sortOrder));
      res.json(options);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/beo/setup-item-options", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const parsed = insertBeoSetupItemOptionSchema.parse({ ...req.body, tenantId: user.tenantId });
      const [option] = await db.insert(beoSetupItemOptions).values(parsed).returning();
      res.status(201).json(option);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/setup-item-options/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      const [updated] = await db.update(beoSetupItemOptions)
        .set(req.body)
        .where(and(eq(beoSetupItemOptions.id, id), eq(beoSetupItemOptions.tenantId, user.tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Setup item option not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/beo/setup-item-options/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      await db.update(beoSetupItemOptions)
        .set({ isActive: false })
        .where(and(eq(beoSetupItemOptions.id, id), eq(beoSetupItemOptions.tenantId, user.tenantId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO ASSIGNMENT TARGETS
  // ---

  app.get("/api/beo/assignment-targets", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const targets = await db.select().from(beoAssignmentTargets)
        .where(eq(beoAssignmentTargets.tenantId, user.tenantId));
      res.json(targets);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/beo/assignment-targets", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const parsed = insertBeoAssignmentTargetSchema.parse({ ...req.body, tenantId: user.tenantId });
      const [target] = await db.insert(beoAssignmentTargets).values(parsed).returning();
      res.status(201).json(target);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/assignment-targets/:id", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      const [updated] = await db.update(beoAssignmentTargets)
        .set({ ...req.body, updatedAt: new Date() })
        .where(and(eq(beoAssignmentTargets.id, id), eq(beoAssignmentTargets.tenantId, user.tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Assignment target not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/beo/assignment-targets/:id", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      await db.delete(beoAssignmentTargets)
        .where(and(eq(beoAssignmentTargets.id, id), eq(beoAssignmentTargets.tenantId, user.tenantId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO SETUP ITEMS (per-event setup tasks)
  // ---

  app.get("/api/events/:eventId/beo/setup-items", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const items = await db.select().from(beoSetupItems)
        .where(eq(beoSetupItems.eventId, eventId))
        .orderBy(asc(beoSetupItems.sortOrder));
      res.json(items);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/setup-items", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const parsed = insertBeoSetupItemSchema.parse({ 
        ...req.body, 
        eventId, 
        tenantId: user.tenantId 
      });
      const [item] = await db.insert(beoSetupItems).values(parsed).returning();
      res.status(201).json(item);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/setup-items/:id", requireAuth, async (req, res, next) => {
    try {
      const { eventId, id } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const [updated] = await db.update(beoSetupItems)
        .set({ ...req.body, eventId, updatedAt: new Date() })
        .where(and(eq(beoSetupItems.id, id), eq(beoSetupItems.eventId, eventId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Setup item not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/events/:eventId/beo/setup-items/:id", requireAuth, async (req, res, next) => {
    try {
      const { eventId, id } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      await db.delete(beoSetupItems)
        .where(and(eq(beoSetupItems.id, id), eq(beoSetupItems.eventId, eventId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO ENTERTAINMENT ITEMS (per-event)
  // ---

  app.get("/api/events/:eventId/beo/entertainment-items", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const items = await db.select().from(beoEntertainmentItems)
        .where(eq(beoEntertainmentItems.eventId, eventId))
        .orderBy(asc(beoEntertainmentItems.sortOrder));
      // SCRUM-1032: each activity with its people as stored, each named as the print names them
      // (server/lib/beoTimelineRead.ts): a member of staff who has left stays named.
      const people = await activityPeopleOf(req.userWithAccess?.tenantId ?? "", items);
      res.json(items.map((item) => ({ ...item, people: people.get(item.id) ?? [] })));
    } catch (error) {
      next(error);
    }
  });

  // SCRUM-1032: an activity's people (staff by name, one or several, or a role with its number), written
  // at once as the activity's other fields are, all of them in their order (server/lib/beoActivityPeopleWrite.ts).
  // The BEO's record only: nothing is sent to scheduling, payroll or a chat.
  app.put("/api/events/:eventId/beo/entertainment-items/:id/people", requireAuth, async (req, res, next) => {
    try {
      const { eventId, id } = req.params;
      const tenantId = req.userWithAccess?.tenantId;

      if (!tenantId || !await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }

      const asked = activityPeopleOfBody(req.body);
      if (!asked.ok) return res.status(400).json({ error: asked.reason });
      const written = await writeActivityPeople({ tenantId, operatorId: req.userWithAccess?.operatorId ?? null }, eventId, id, asked.people);
      if (!written.ok) return res.status(written.status).json({ error: written.reason });
      const people = await activityPeopleOf(tenantId, [written.item]);
      res.json({ ...written.item, people: people.get(written.item.id) ?? [] });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/entertainment-items", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const parsed = insertBeoEntertainmentItemSchema.parse({ 
        ...req.body, 
        eventId, 
        tenantId: user.tenantId 
      });
      const [item] = await db.insert(beoEntertainmentItems).values(parsed).returning();
      res.status(201).json(item);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/entertainment-items/:id", requireAuth, async (req, res, next) => {
    try {
      const { eventId, id } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const [updated] = await db.update(beoEntertainmentItems)
        .set({ ...req.body, eventId, updatedAt: new Date() })
        .where(and(eq(beoEntertainmentItems.id, id), eq(beoEntertainmentItems.eventId, eventId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Entertainment item not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/events/:eventId/beo/entertainment-items/:id", requireAuth, async (req, res, next) => {
    try {
      const { eventId, id } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      await db.delete(beoEntertainmentItems)
        .where(and(eq(beoEntertainmentItems.id, id), eq(beoEntertainmentItems.eventId, eventId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO EVENT DETAILS (combined endpoint)
  // ---

  app.get("/api/events/:eventId/beo", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;

      // SCRUM-1093: each part's version (server/lib/beoPartVersions.ts) is read once the park group's
      // access is known (the same check as below) and BEFORE every row this answer shows. The reads
      // below are not one snapshot: a change that lands while they run then moves a part past the
      // version answered, so the edit window's Save is refused over it, never written over it.
      const [access] = await db.select({ tenantId: coreEvents.tenantId, branchId: coreEvents.branchId }).from(coreEvents)
        .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
      if (!access || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, access.branchId)) {
        return res.status(404).json({ error: "Event not found" });
      }
      const partVersions = await partVersionsOf(db, eventId);

      const [event] = await db.select().from(coreEvents)
        .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, access.tenantId)));
      
      if (!event || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, event.branchId)) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [partyHost] = await db.select().from(beoPartyHostAssignments)
        .where(eq(beoPartyHostAssignments.eventId, eventId));
      
      const [entertainment] = await db.select().from(beoEntertainmentAssignments)
        .where(eq(beoEntertainmentAssignments.eventId, eventId));
      
      const [setupPlan] = await db.select().from(beoSetupPlans)
        .where(eq(beoSetupPlans.eventId, eventId));
      
      const [kitchenPlan] = await db.select().from(beoKitchenPlans)
        .where(eq(beoKitchenPlans.eventId, eventId));

      const [barPlan] = await db.select().from(beoBarPlans)
        .where(eq(beoBarPlans.eventId, eventId));
      
      const [billing] = await db.select().from(beoEventBilling)
        .where(eq(beoEventBilling.eventId, eventId));
      
      const timeline = await db.select().from(beoTimelineItems)
        .where(eq(beoTimelineItems.eventId, eventId))
        .orderBy(asc(beoTimelineItems.sortOrder));
      
      const lineItems = await db.select().from(eventLineItems)
        .where(eq(eventLineItems.eventId, eventId))
        .orderBy(asc(eventLineItems.sortOrder));

      const [packageSnapshot] = await db.select().from(beoPackageSnapshots)
        .where(eq(beoPackageSnapshots.eventId, eventId));
      
      let packageSnapshotWithItems = null;
      if (packageSnapshot) {
        const snapshotItems = await db.select().from(beoPackageSnapshotItems)
          .where(eq(beoPackageSnapshotItems.snapshotId, packageSnapshot.id))
          .orderBy(asc(beoPackageSnapshotItems.sortOrder));
        packageSnapshotWithItems = { ...packageSnapshot, items: snapshotItems };
      }

      const entertainmentSelectionsData = await db.select().from(beoEntertainmentSelections)
        .where(eq(beoEntertainmentSelections.eventId, eventId))
        .orderBy(asc(beoEntertainmentSelections.sortOrder));

      let location = null;
      if (event.locationId) {
        const [loc] = await db.select().from(beoLocations)
          .where(eq(beoLocations.id, event.locationId));
        location = loc;
      }

      let branchData = null;
      if (event.branchId) {
        const [b] = await db.select().from(branches)
          .where(eq(branches.id, event.branchId));
        branchData = b;
      }

      // Resolve party host names
      const partyHostWithNames: (typeof partyHost & { assignedEmployeeName?: string; resolvedUserName?: string; backupEmployeeName?: string; assignedRoleName?: string; supportingHostNames?: BeoSupportingHostNames }) | null = partyHost ? {
        ...partyHost,
        supportingHostNames: await supportingHostNamesOf(db, partyHost.supportingHosts, event.tenantId),
      } : null;
      if (partyHost?.assignedEmployeeId) {
        const [employee] = await db.select().from(employees).where(eq(employees.id, partyHost.assignedEmployeeId));
        if (partyHostWithNames) {
          partyHostWithNames.assignedEmployeeName = employee?.nickname || employee?.fullName || "";
          partyHostWithNames.resolvedUserName = employee?.nickname || employee?.fullName || "";
        }
      } else if (partyHost?.assignedUserId || partyHost?.resolvedUserId) {
        const [user] = await db.select().from(users).where(eq(users.id, (partyHost.assignedUserId || partyHost.resolvedUserId)!));
        if (partyHostWithNames) {
          partyHostWithNames.resolvedUserName = user?.fullName || "";
        }
      }
      if (partyHost?.backupEmployeeId) {
        const [backupEmployee] = await db.select().from(employees).where(eq(employees.id, partyHost.backupEmployeeId));
        if (partyHostWithNames) {
          partyHostWithNames.backupEmployeeName = backupEmployee?.nickname || backupEmployee?.fullName || "";
        }
      } else if (partyHost?.backupUserId && partyHostWithNames) {
        const [backupUser] = await db.select().from(users).where(eq(users.id, partyHost.backupUserId));
        partyHostWithNames.backupEmployeeName = backupUser?.preferredName || backupUser?.fullName || "";
      }
      if (partyHost?.assignedRoleId) {
        const [role] = await db.select().from(roles).where(eq(roles.id, partyHost.assignedRoleId));
        if (partyHostWithNames) {
          partyHostWithNames.assignedRoleName = role?.name || "";
        }
      }
      
      const billingAddOns = billing?.addOns as BillingDetails | null;
      const storedPartyDetails = billingAddOns?.partyDetails || null;
      // SCRUM-813: Party Details shows the party's one deposit, wherever it was
      // entered (the billing's deposit paid, Party Details, the event's own
      // Prepayment), in the order the till's view reads it.
      const deposit = currentDeposit(billing, event);
      const partyDetails = deposit.amountThb > 0
        ? {
            ...(storedPartyDetails || {}),
            prepaymentReceived: deposit.amountThb,
            ...(deposit.date ? { depositDate: deposit.date } : {}),
          }
        : storedPartyDetails;

      const beoTasks = await db.select().from(tasks)
        .where(and(
          eq(tasks.eventId, eventId),
          eq(tasks.tenantId, user.tenantId),
          sql`(title LIKE '🔧 Setup:%' OR title LIKE '🍽️ Kitchen:%' OR title LIKE '💰 POS Setup:%')`,
        ));

      const [setMenuSel] = await db.select({
        isSubmitted: beoSetMenuSelections.isSubmitted,
        submittedAt: beoSetMenuSelections.submittedAt,
        templateId: beoSetMenuSelections.templateId,
      }).from(beoSetMenuSelections)
        .where(eq(beoSetMenuSelections.eventId, eventId));

      // SCRUM-1138: the party's set menu is the kitchen plan's (the set menu the POS reads); the family's
      // link, made for a set menu the party may since have changed, names it only for a plan that names none.
      const resolvedSetMenuTemplateId = kitchenPlan?.setMenuTemplateId || setMenuSel?.templateId;
      const [setMenuTemplate] = resolvedSetMenuTemplateId
        ? await db.select({
            id: beoSetMenuTemplates.id,
            name: beoSetMenuTemplates.name,
            items: beoSetMenuTemplates.items,
          }).from(beoSetMenuTemplates)
            .where(and(
              eq(beoSetMenuTemplates.id, resolvedSetMenuTemplateId),
              eq(beoSetMenuTemplates.tenantId, user.tenantId),
            ))
        : [undefined];

      const result: Omit<BeoEventWithDetails, "partyDetails"> & {
        partyDetails: typeof partyDetails;
        barPlan: typeof barPlan | null;
        branch: typeof branchData;
        beoTasks: typeof beoTasks;
      } = {
        ...event,
        partyHost: partyHostWithNames || null,
        entertainment: entertainment || null,
        setupPlan: setupPlan || null,
        kitchenPlan: kitchenPlan ? {
          ...kitchenPlan,
          setMenuSelectionStatus: setMenuSel || null,
          setMenuTemplate: setMenuTemplate || null,
        } : null,
        barPlan: barPlan || null,
        billing: billing || null,
        timeline: timeline || [],
        lineItems: lineItems || [],
        location: location,
        branch: branchData,
        packageSnapshot: packageSnapshotWithItems || null,
        entertainmentSelections: entertainmentSelectionsData || [],
        partyDetails: partyDetails,
        beoTasks: beoTasks || [],
      };

      // SCRUM-840: the party's one deposit as this read saw it. The form sends it back with its
      // Save (`expectedDeposit`), so a deposit that moved while the form was open is never
      // written over (server/lib/depositSaveGuard.ts).
      // SCRUM-1093: and each part's version (read above, before these rows), which an edit window sends
      // back with its Save (server/beo-part-routes.ts), so a part changed while the window was open is never written over;
      // and the party's one Allergies value (shared/beoAllergy.ts), joined from the Allergies box, the
      // Day-of view's dietary notes and Special Requests' "Allergy:" lines, never "all clear".
      const allergy = beoAllergyOf({ allergiesNotes: event.allergiesNotes, dietaryNotes: kitchenPlan?.dietaryNotes, specialRequests: event.specialRequests });
      res.json({ ...result, oneDeposit: oneDepositOf(deposit), partVersions, allergy });
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO PARTY HOST ASSIGNMENT
  // ---

  app.get("/api/events/:eventId/beo/party-host", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [partyHost] = await db.select().from(beoPartyHostAssignments)
        .where(eq(beoPartyHostAssignments.eventId, eventId));
      res.json(partyHost || null);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/party-host", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      // This legacy endpoint edits the primary fields only. Supporting hosts use
      // the versioned Event save, or the full editor's scoped save.
      const { supportingHosts: _supporting, supportingHostNames: _hostNames, ...legacyHost } = req.body ?? {};
      
      const [existing] = await db.select().from(beoPartyHostAssignments)
        .where(eq(beoPartyHostAssignments.eventId, eventId));
      
      if (existing) {
        const [updated] = await db.update(beoPartyHostAssignments)
          .set({ ...legacyHost, eventId, updatedAt: new Date() })
          .where(eq(beoPartyHostAssignments.eventId, eventId))
          .returning();
        return res.json(updated);
      }
      
      const parsed = insertBeoPartyHostAssignmentSchema.parse({ ...legacyHost, eventId });
      const [created] = await db.insert(beoPartyHostAssignments).values(parsed).returning();
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/party-host/resolve", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      const { resolvedUserId } = req.body;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [updated] = await db.update(beoPartyHostAssignments)
        .set({ resolvedUserId, resolvedAt: new Date(), updatedAt: new Date() })
        .where(eq(beoPartyHostAssignments.eventId, eventId))
        .returning();
      
      if (!updated) return res.status(404).json({ error: "Party host assignment not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO ENTERTAINMENT ASSIGNMENT
  // ---

  app.get("/api/events/:eventId/beo/entertainment", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [entertainment] = await db.select().from(beoEntertainmentAssignments)
        .where(eq(beoEntertainmentAssignments.eventId, eventId));
      res.json(entertainment || null);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/entertainment", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [existing] = await db.select().from(beoEntertainmentAssignments)
        .where(eq(beoEntertainmentAssignments.eventId, eventId));
      
      if (existing) {
        const [updated] = await db.update(beoEntertainmentAssignments)
          .set({ ...req.body, eventId, updatedAt: new Date() })
          .where(eq(beoEntertainmentAssignments.eventId, eventId))
          .returning();
        return res.json(updated);
      }
      
      const parsed = insertBeoEntertainmentAssignmentSchema.parse({ ...req.body, eventId });
      const [created] = await db.insert(beoEntertainmentAssignments).values(parsed).returning();
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO SETUP PLAN
  // ---

  app.get("/api/events/:eventId/beo/setup-plan", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [setupPlan] = await db.select().from(beoSetupPlans)
        .where(eq(beoSetupPlans.eventId, eventId));
      res.json(setupPlan || null);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/setup-plan", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [existing] = await db.select().from(beoSetupPlans)
        .where(eq(beoSetupPlans.eventId, eventId));
      
      if (existing) {
        const [updated] = await db.update(beoSetupPlans)
          .set({ ...req.body, eventId, updatedAt: new Date() })
          .where(eq(beoSetupPlans.eventId, eventId))
          .returning();
        return res.json(updated);
      }
      
      const parsed = insertBeoSetupPlanSchema.parse({ ...req.body, eventId });
      const [created] = await db.insert(beoSetupPlans).values(parsed).returning();
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/setup-plan/resolve", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      const { resolvedUserId } = req.body;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [updated] = await db.update(beoSetupPlans)
        .set({ setupResolvedUserId: resolvedUserId, setupResolvedAt: new Date(), updatedAt: new Date() })
        .where(eq(beoSetupPlans.eventId, eventId))
        .returning();
      
      if (!updated) return res.status(404).json({ error: "Setup plan not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO KITCHEN PLAN
  // ---

  app.get("/api/events/:eventId/beo/kitchen-plan", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [kitchenPlan] = await db.select().from(beoKitchenPlans)
        .where(eq(beoKitchenPlans.eventId, eventId));
      res.json(kitchenPlan || null);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/kitchen-plan", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      // SCRUM-978: the body is read against the plan's shape before anything is written
      // (server/lib/kitchenPlanBody.ts): what the plan's readers read is taken as they read it (the
      // day-of view sends every stored line back), one no reader can read is refused in staff words.
      const checked = kitchenPlanPutBodySchema.safeParse(req.body ?? {});
      if (!checked.success) return res.status(400).json({ error: kitchenPlanBodyRefusal(checked.error) });
      const body = checked.data;
      // SCRUM-1002 ruling 3: as on the BEO's Save, a billed and paid line is neither lowered below its
      // paid count nor deleted here; it stays as stored, and the answer names it.
      const [party] = body.menus !== undefined
        ? await db.select({ id: coreEvents.id, tenantId: coreEvents.tenantId, branchId: coreEvents.branchId, eventType: coreEvents.eventType }).from(coreEvents).where(eq(coreEvents.id, eventId))
        : [];
      const paid = party ? await paidBeoQuantitiesOf(party, req.requestId) : new Map<string, number>();
      let paidLinesKept: BeoPaidLineKept[] = [];

      const result = await db.transaction(async (tx) => {
        await lockKitchenPlanMutation(tx, eventId);
        const [existing] = await tx.select().from(beoKitchenPlans)
          .where(eq(beoKitchenPlans.eventId, eventId));

        if (existing) {
          const { setMenuSelectionSubmittedAt, ...updates } = body;
          // SCRUM-1138 (fault 2): a write that changes the set menu or switches it off (the Day-of view's
          // switch and picker) takes the old set menu's lines out of the stored lists too.
          const nextSetMenu = {
            enabled: updates.setMenuEnabled !== undefined ? updates.setMenuEnabled : existing.setMenuEnabled,
            templateId: updates.setMenuTemplateId !== undefined ? updates.setMenuTemplateId : existing.setMenuTemplateId,
          };
          const setMenuChanged = setMenuChanges({ enabled: existing.setMenuEnabled, templateId: existing.setMenuTemplateId }, nextSetMenu);
          if (setMenuChanged) {
            const fresh = await withoutOldSetMenuLines(tx, eventId, nextSetMenu, {
              menus: asMenuCollection(updates.menus ?? existing.menus),
              simplifiedMenus: (updates.simplifiedMenus ?? existing.simplifiedMenus ?? null) as Record<string, unknown> | null,
            });
            updates.menus = fresh.menus as typeof updates.menus;
            if (fresh.simplifiedMenus) updates.simplifiedMenus = fresh.simplifiedMenus as typeof updates.simplifiedMenus;
          }
          const held = await keepPaidLinesOnSave(tx, eventId, { menus: updates.menus }, paid);
          if (held.kept.length > 0) {
            paidLinesKept = held.kept;
            updates.menus = held.menus as typeof updates.menus;
            if (updates.simplifiedMenus) updates.simplifiedMenus = { ...updates.simplifiedMenus, kids: held.menus?.kids, adults: held.menus?.adults } as typeof updates.simplifiedMenus;
          }
          const [selection] = await tx.select({
            isSubmitted: beoSetMenuSelections.isSubmitted,
            submittedAt: beoSetMenuSelections.submittedAt,
          }).from(beoSetMenuSelections)
            .where(eq(beoSetMenuSelections.eventId, eventId));
          const preserveSubmittedItems = !setMenuChanged && isStaleSetMenuSubmission(selection, setMenuSelectionSubmittedAt);
          // SCRUM-978: the adults' own set lines coded from the set menu, as the BEO's Save codes them.
          // SCRUM-1093 (M5): the adults' mode stored beside the switch, as the BEO's Save stores it.
          const menus = await withAdultsSetCodes(
            tx,
            eventId,
            {
              enabled: updates.setMenuEnabled !== undefined ? updates.setMenuEnabled : existing.setMenuEnabled,
              templateId: updates.setMenuTemplateId !== undefined ? updates.setMenuTemplateId : existing.setMenuTemplateId,
            },
            await menusWithAdultsMode(tx, eventId, withAdultsDiffer(preserveServerSetMenuItems(updates.menus ?? existing.menus, existing.menus, preserveSubmittedItems)), existing.menus),
          );
          const simplifiedMenus = preserveServerSetMenuItems(
            updates.simplifiedMenus ?? updates.menus ?? existing.simplifiedMenus ?? existing.menus,
            existing.simplifiedMenus ?? existing.menus,
            preserveSubmittedItems,
          );
          const [updated] = await tx.update(beoKitchenPlans)
            .set({ ...updates, eventId, menus, simplifiedMenus, updatedAt: new Date() })
            .where(eq(beoKitchenPlans.eventId, eventId))
            .returning();
          return { status: 200, kitchenPlan: updated };
        }

        const { setMenuSelectionSubmittedAt: _submittedAt, ...fields } = body;
        const parsed = insertBeoKitchenPlanSchema.parse({ ...fields, eventId });
        if (parsed.menus !== undefined && parsed.menus !== null) {
          parsed.menus = await withAdultsSetCodes(
            tx, eventId,
            { enabled: parsed.setMenuEnabled, templateId: parsed.setMenuTemplateId },
            await menusWithAdultsMode(tx, eventId, asMenuCollection(parsed.menus), null),
          );
        }
        const [created] = await tx.insert(beoKitchenPlans).values(parsed).returning();
        return { status: 201, kitchenPlan: created };
      });
      res.status(result.status).json(paidLinesKept.length > 0 ? { ...result.kitchenPlan, paidLinesKept } : result.kitchenPlan);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/kitchen-plan/resolve", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      const { resolvedUserId } = req.body;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [updated] = await db.update(beoKitchenPlans)
        .set({ kitchenResolvedUserId: resolvedUserId, kitchenResolvedAt: new Date(), updatedAt: new Date() })
        .where(eq(beoKitchenPlans.eventId, eventId))
        .returning();
      
      if (!updated) return res.status(404).json({ error: "Kitchen plan not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO EVENT BILLING
  // ---

  app.get("/api/events/:eventId/beo/billing", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [billing] = await db.select().from(beoEventBilling)
        .where(eq(beoEventBilling.eventId, eventId));
      res.json(billing || null);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/beo/billing", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      // SCRUM-840: `expectedDeposit` is the deposit the Billing section showed when the figure was
      // typed, where the screen says so; it and the answer's own two keys are no columns.
      const { expectedDeposit: expectedRaw, oneDeposit: _read, depositSave: _note, ...body } = { ...((req.body ?? {}) as Record<string, unknown>) };
      // The day paid arrives as the billing module sends it ("2099-03-01T00:00:00.000Z"), as the BEO's Save reads it.
      if (typeof body.depositPaidAt === "string") body.depositPaidAt = body.depositPaidAt ? new Date(body.depositPaidAt) : null;
      const DEPOSIT_KEYS = ["depositPaid", "depositPaidAmount", "depositPaidAt"];
      let namesDeposit = DEPOSIT_KEYS.some((k) => k in body);
      const expected = expectedDepositOf(expectedRaw);
      /** The deposit this write says over a billing row: a write that names no day keeps the day the deposit has. */
      const saidOver = (was: ReturnType<typeof currentDeposit>, row: Record<string, unknown> | undefined) => {
        const paid = depositOfBillingColumns({ ...(row ?? {}), ...body });
        return "depositPaidAt" in body ? paid : { ...paid, date: paid.date ?? was.date };
      };

      // SCRUM-1137: where the POS takes deposits at the party's park, a party's deposit is not
      // written here (SCRUM-1100, H5, `closed`). Elsewhere a manager's figure is written as before
      // SCRUM-1100 part 2, under SCRUM-840's rule as the BEO's Save takes it, and never below what
      // was paid by payment link or at the POS: that floor is asked of the platform only for a
      // deliberate lowering, and before the event's row is held.
      const [party] = await db
        .select({ id: coreEvents.id, tenantId: coreEvents.tenantId, branchId: coreEvents.branchId, eventType: coreEvents.eventType, prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate })
        .from(coreEvents).where(eq(coreEvents.id, eventId));
      const closed = !!party && partyMoneyClosed(party.eventType, await posTakesDepositsAt(party));
      // A school group, a camp or a workshop is not a party: its Deposit Paid keeps the rule it has
      // always had here, in both states (a figure over a deposit that moved under the section is kept
      // and said; any other is written, and the platform is never asked).
      const typedParty = !closed && !!party && partyMoneyIsThePos(party.eventType);
      let floor: GatewayFloor | undefined;
      if (namesDeposit && typedParty) {
        const [billingRead] = await db.select().from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
        const depositRead = currentDeposit(billingRead, party);
        if (lowersDeliberately(depositRead, saidOver(depositRead, billingRead), expected)) floor = await gatewayDepositFloor(party, req.requestId);
      }

      // SCRUM-813: a deposit paid written here is the party's one deposit: the
      // event's Prepayment and Party Details take the same figure, in the same
      // transaction, so the till, the Events page and the BEO all read it.
      const written = await db.transaction(async (tx) => {
        // SCRUM-840: the event's row is held while the deposit is read and written, as the
        // platform's gateway fact holds it (server/directory/eventWrites.ts): one after the other.
        const [ev] = await tx.select({ prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate })
          .from(coreEvents).where(eq(coreEvents.id, eventId)).for("update");
        const [existing] = await tx.select().from(beoEventBilling)
          .where(eq(beoEventBilling.eventId, eventId));
        const was = currentDeposit(existing, ev);
        // A deposit typed over a figure that is no longer the stored one (the family paid through
        // the chat meanwhile) is not written: the stored deposit stays and the answer says so. The
        // rest of the write is kept. A deliberate figure typed here is written as before.
        let depositSave: DepositSaveNote | null = null;
        if (namesDeposit) {
          // SCRUM-1100 (H5, D32 A): where `closed`, a party's deposit is paid by link or taken at the
          // POS: the Billing section's Deposit Paid does not write it; a figure that is not the stored
          // one is kept and said (`moved` when it moved under the section, else `pos`). SCRUM-1137:
          // a party elsewhere takes the rule of the BEO's Save (moved, unconfirmed, the floor); another
          // event the rule it always had (moved only). Either way a figure not written leaves the
          // deposit columns alone; the write's other fields are written.
          const decision = closed
            ? decideDepositSave({ was, said: saidOver(was, existing), expected, closed: true })
            : typedParty
              ? decideDepositSave({ was, said: saidOver(was, existing), expected, floor })
              : decideDepositSave({ was, said: null, expected });
          depositSave = decision.note;
          if (closed || depositSave) {
            for (const k of DEPOSIT_KEYS) delete body[k];
            namesDeposit = false;
          }
        }
        let row: typeof beoEventBilling.$inferSelect | null = existing ?? null;
        let status = 200;
        if (depositSave && Object.keys(body).length === 0) {
          // Nothing left to write: the deposit was all the write carried.
        } else if (existing) {
          [row] = await tx.update(beoEventBilling)
            .set({ ...body, eventId, updatedAt: new Date() })
            .where(eq(beoEventBilling.eventId, eventId))
            .returning();
        } else {
          const parsed = insertBeoEventBillingSchema.parse({ ...body, eventId });
          [row] = await tx.insert(beoEventBilling).values(parsed).returning();
          status = 201;
          if (!namesDeposit && was.amountThb > 0) {
            // SCRUM-840: the row made here takes the deposit the party already holds (the event's
            // own, paid through the chat or typed on the Events page), so the Billing section
            // reads the party's one deposit from its first write on. The event's own is left as it is.
            await writePartyDeposit(tx, { eventId, deposit: was, now: new Date(), event: false });
            [row] = await tx.select().from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
          }
        }
        if (namesDeposit && row) {
          const paid = depositOfBillingColumns(row);
          // A write that names no day keeps the day the deposit already has.
          const deposit = "depositPaidAt" in body ? paid : { ...paid, date: paid.date ?? was.date };
          if (!sameDeposit(deposit, was)) {
            await writePartyDeposit(tx, { eventId, deposit, now: new Date(), userId: user.id });
            [row] = await tx.select().from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
          }
        }
        const [after] = await tx.select({ prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate })
          .from(coreEvents).where(eq(coreEvents.id, eventId));
        return { row, status, depositSave, oneDeposit: oneDepositOf(currentDeposit(row, after)) };
      });
      res.status(written.status).json({
        ...(written.row ?? {}),
        oneDeposit: written.oneDeposit,
        ...(written.depositSave ? { depositSave: written.depositSave } : {}),
      });
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO TIMELINE ITEMS
  // ---

  app.get("/api/events/:eventId/beo/timeline", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const timeline = await db.select().from(beoTimelineItems)
        .where(eq(beoTimelineItems.eventId, eventId))
        .orderBy(asc(beoTimelineItems.offsetFromStartMinutes), asc(beoTimelineItems.sortOrder));
      res.json(timeline);
    } catch (error) {
      next(error);
    }
  });

  // SCRUM-1027: the party's one timeline, made by the system from the stored BEO (shared/beoTimeline.ts):
  // what the editor's preview, the Day-of view and the view-only BEO show, as the PDF prints it.
  app.get("/api/events/:eventId/beo/timeline/built", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;

      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }

      const [event] = await db.select().from(coreEvents).where(eq(coreEvents.id, eventId));
      if (!event) return res.status(404).json({ error: "Event not found" });
      res.json(await readBeoTimeline(event));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/timeline", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      // SCRUM-1093 (A6): a checked body (server/lib/beoTimelineBodies.ts): a row typed by hand is never
      // given a source key or the BEO's own mark, a tick, another party or a login; refused in words.
      const checked = timelineRowCreateSchema.safeParse(req.body ?? {});
      if (!checked.success) return res.status(400).json({ error: timelineRowRefusal(checked.error) });
      const parsed = insertBeoTimelineItemSchema.parse({ ...checked.data, eventId });
      const [created] = await db.insert(beoTimelineItems).values(parsed).returning();
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  // SCRUM-1093 (A6): PATCH and PUT change a row's words, time, who it is for or place, through one
  // checked body (server/lib/beoTimelineBodies.ts); the row stays the party's and keeps its marks.
  const changeTimelineRow = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { eventId, id } = req.params;

      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      const checked = timelineRowChangeSchema.safeParse(req.body ?? {});
      if (!checked.success) return res.status(400).json({ error: timelineRowRefusal(checked.error) });

      const [updated] = await db.update(beoTimelineItems)
        .set({ ...checked.data, updatedAt: new Date() })
        .where(and(eq(beoTimelineItems.id, id), eq(beoTimelineItems.eventId, eventId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Timeline item not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  };
  app.patch("/api/events/:eventId/beo/timeline/:id", requireAuth, requireManager, changeTimelineRow);
  app.put("/api/events/:eventId/beo/timeline/:id", requireAuth, requireManager, changeTimelineRow);

  app.delete("/api/events/:eventId/beo/timeline/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId, id } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      // SCRUM-1093 (A4): one transaction under the BEO's write lock, so a row the BEO makes, hidden,
      // and the record of who hid it are one (beo_timeline_row_hidden, server/lib/beoActivity.ts).
      const found = await db.transaction(async (tx) => {
        await lockKitchenPlanMutation(tx, eventId);
        const [item] = await tx.select().from(beoTimelineItems)
          .where(and(eq(beoTimelineItems.id, id), eq(beoTimelineItems.eventId, eventId)));
        if (!item) return false;

        // For system-generated items with a sourceKey, record suppression so they don't regenerate
        let hidden = false;
        if (item.isSystemGenerated && item.sourceKey) {
          const [currentEvent] = await tx.select({ suppressedTimelineSources: coreEvents.suppressedTimelineSources })
            .from(coreEvents).where(eq(coreEvents.id, eventId)).for("update");
          const existing = currentEvent?.suppressedTimelineSources || [];
          if (!existing.includes(item.sourceKey)) {
            await tx.update(coreEvents)
              .set({ suppressedTimelineSources: [...existing, item.sourceKey], updatedAt: new Date() })
              .where(eq(coreEvents.id, eventId));
            hidden = true;
          }
        }

        await tx.delete(beoTimelineItems).where(eq(beoTimelineItems.id, id));
        if (hidden) {
          const [party] = await tx.select({ id: coreEvents.id, tenantId: coreEvents.tenantId, branchId: coreEvents.branchId, title: coreEvents.title })
            .from(coreEvents).where(eq(coreEvents.id, eventId));
          await recordBeoActivity(tx, {
            type: "beo_timeline_row_hidden", party: party!, userId: req.user!.id, summary: timelineRowWords.hidden(item.label),
            part: "programme", partVersions: await partVersionsOf(tx, eventId), fields: ["hiddenRows"], extra: { sourceKey: item.sourceKey },
          });
        }
        return true;
      });

      if (!found) return res.status(404).json({ error: "Timeline item not found" });
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // Clear suppressed timeline sources and regenerate
  app.delete("/api/events/:eventId/beo/timeline-suppressions", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;

      const [event] = await db.select().from(coreEvents)
        .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
      if (!event || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, event.branchId)) {
        return res.status(404).json({ error: "Event not found" });
      }

      // SCRUM-1093 (A4): the rows shown again and the record of who showed them are one
      // (beo_timeline_row_shown, server/lib/beoActivity.ts); nothing hidden writes no record.
      await db.transaction(async (tx) => {
        await lockKitchenPlanMutation(tx, eventId);
        const [held] = await tx.select({ suppressedTimelineSources: coreEvents.suppressedTimelineSources })
          .from(coreEvents).where(eq(coreEvents.id, eventId)).for("update");
        const shown = held?.suppressedTimelineSources ?? [];
        await tx.update(coreEvents)
          .set({ suppressedTimelineSources: [], updatedAt: new Date() })
          .where(eq(coreEvents.id, eventId));
        if (shown.length > 0) {
          await recordBeoActivity(tx, {
            type: "beo_timeline_row_shown", party: event, userId: user.id, summary: timelineRowWords.shown(shown.length),
            part: "programme", partVersions: await partVersionsOf(tx, eventId), fields: ["hiddenRows"], extra: { sourceKeys: shown },
          });
        }
      });

      await generateTimelineFromBeo(eventId);

      const timeline = await db.select().from(beoTimelineItems)
        .where(eq(beoTimelineItems.eventId, eventId))
        .orderBy(asc(beoTimelineItems.offsetFromStartMinutes), asc(beoTimelineItems.sortOrder));
      res.json(timeline);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/beo/timeline/:id/complete", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId, id } = req.params;
      
      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      const [existing] = await db.select().from(beoTimelineItems)
        .where(eq(beoTimelineItems.id, id));
      if (!existing) return res.status(404).json({ error: "Timeline item not found" });

      const newCompleted = !existing.isCompleted;
      const [updated] = await db.update(beoTimelineItems)
        .set({ 
          isCompleted: newCompleted, 
          completedAt: newCompleted ? new Date() : null, 
          completedByUserId: newCompleted ? user.id : null,
          updatedAt: new Date() 
        })
        .where(eq(beoTimelineItems.id, id))
        .returning();
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // SCRUM-1050: an automatic step of the one timeline ticked on the Day-of view before the BEO's next
  // Save stored its row: the row is stored now under the generator's own source key, ticked done
  // (tickMadeStep, server/lib/beoTimelineRead.ts). Who may tick is who may tick a stored row (above).
  app.post("/api/events/:eventId/beo/timeline/steps/:key/complete", requireAuth, async (req, res, next) => {
    try {
      const { eventId, key } = req.params;

      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }

      const [event] = await db.select().from(coreEvents).where(eq(coreEvents.id, eventId));
      if (!event) return res.status(404).json({ error: "Event not found" });
      const row = await tickMadeStep(event, key, req.user!.id);
      if (!row) return res.status(404).json({ error: "This step is not on the party's timeline" });
      res.json(row);
    } catch (error) {
      next(error);
    }
  });

  // Auto-generate timeline based on event settings
  app.post("/api/events/:eventId/beo/timeline/generate", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      
      const [event] = await db.select().from(coreEvents)
        .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
      
      if (!event || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, event.branchId)) {
        return res.status(404).json({ error: "Event not found" });
      }
      
      await generateTimelineFromBeo(eventId);
      const timeline = await db.select().from(beoTimelineItems)
        .where(eq(beoTimelineItems.eventId, eventId))
        .orderBy(asc(beoTimelineItems.offsetFromStartMinutes), asc(beoTimelineItems.sortOrder));
      res.json(timeline);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BULK SAVE BEO DATA
  // ---

  // Helper to strip timestamp and id fields from incoming data
  const sanitizeBeoData = <T extends Record<string, unknown>>(data: T | undefined): Partial<T> | undefined => {
    if (!data) return undefined;
    const { id: _id, eventId: _eventId, createdAt: _createdAt, updatedAt: _updatedAt, ...rest } = data as Record<string, unknown>;
    return rest as Partial<T>;
  };

  app.put("/api/events/:eventId/beo", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      const rawBody = req.body;
      const { supportingHosts: _heldSupporting, supportingHostNames: _hostNames, ...legacyHost } = sanitizeBeoData(rawBody.partyHost) ?? {};
      const partyHost = rawBody.partyHost ? legacyHost : undefined;
      const entertainment = sanitizeBeoData(rawBody.entertainment);
      const setupPlan = sanitizeBeoData(rawBody.setupPlan);
      const kitchenPlan = sanitizeBeoData(rawBody.kitchenPlan);
      const barPlan = sanitizeBeoData(rawBody.barPlan);
      const billing = sanitizeBeoData(rawBody.billing);
      const eventUpdates = sanitizeBeoData(rawBody.event);
      
      // Verify event belongs to user's tenant
      const [existingEvent] = await db.select().from(coreEvents)
        .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
      
      if (!existingEvent || !req.userWithAccess || !canUserAccessBranch(req.userWithAccess, existingEvent.branchId)) {
        return res.status(404).json({ error: "Event not found" });
      }
      if (eventUpdates && ("tenantId" in eventUpdates || "branchId" in eventUpdates)) {
        return res.status(400).json({ error: "Event tenant and branch cannot be changed from BEO" });
      }
      const supporting = supportingHostsSchema.optional().safeParse(rawBody.supportingHosts);
      if (!supporting.success || (supporting.data !== undefined && (existingEvent.eventType !== "birthday" ||
          !await supportingHostsAreInScope(db, supporting.data, existingEvent.tenantId, req.userWithAccess.operatorId ?? null)))) {
        return res.status(400).json({ error: "Choose birthday hosts from the park's staff list." });
      }
      
      // SCRUM-836: a start time named by the form is a clock time. An emptied one is refused in
      // words (never written over the party's time, never a 500 for a null).
      if (eventUpdates && "startTime" in eventUpdates) {
        const startRefused = refuseStartTime(eventUpdates.startTime, existingEvent.startTime ?? "", existingEvent.eventType);
        if (startRefused) return res.status(400).json({ error: startRefused });
      }

      // SCRUM-1031: the expected extra guests and the socks arrangement the form names are refused
      // in words, before anything is written, when they are not what the party can store
      // (shared/beoGuestsSocks.ts); a Save that names none of them is not asked.
      const guestsSocksRefused = guestsSocksRefusal(eventUpdates as Record<string, unknown> | undefined);
      if (guestsSocksRefused) return res.status(400).json({ error: guestsSocksRefused });

      // SCRUM-1033: a dish's or a drink's own serving time and its group, as the form names them, are
      // refused in words before anything is written when they are not a time of day and a short name
      // (shared/beoServingTimes.ts); a line with neither (every line of before) is never asked.
      const servingMenus = (kitchenPlan as { menus?: { kids?: unknown; adults?: unknown } } | undefined)?.menus;
      const servingRefused = servingRefusal([servingMenus?.kids, servingMenus?.adults, (barPlan as { items?: unknown } | undefined)?.items].map((list) => (Array.isArray(list) ? list : null)));
      if (servingRefused) return res.status(400).json({ error: servingRefused });

      // Validate times: endTime must be after startTime
      if (eventUpdates?.startTime && eventUpdates?.endTime) {
        const timeToMinutes = (time: string): number => {
          const [hours, minutes] = time.split(":").map(Number);
          return hours * 60 + minutes;
        };
        const startMinutes = timeToMinutes(eventUpdates.startTime);
        const endMinutes = timeToMinutes(eventUpdates.endTime);
        if (endMinutes <= startMinutes) {
          return res.status(400).json({ error: "End time must be after start time" });
        }
      }
      
      // SCRUM-1034: the deposit typed by hand is a manager's to type or change (a deposit taken in
      // cash; shared/beoDepositManager.ts). Only managers reach this route today (requireManager);
      // the rule is held here on the deposit itself as well, before anything is written: a Save
      // from anyone else that would change the stored deposit is refused in words, and one that
      // leaves it as stored goes on.
      if (!mayChangeBeoDeposit(req.userWithAccess?.role)) {
        const [billingNow] = await db.select().from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
        if (depositChangeRefused({
          mayChange: false,
          depositChanged: rawBody.depositChanged,
          partyDetails: rawBody.partyDetails,
          billing: billing as Record<string, unknown> | undefined,
          stored: currentDeposit(billingNow, existingEvent),
          storedBilling: billingNow,
        })) {
          return res.status(403).json({ error: BEO_DEPOSIT_MANAGERS_ONLY });
        }
      }

      // SCRUM-840: the party's deposit is never written from the event's own fields here. The
      // BEO's deposit is Party Details' (below), written under the rule of depositSaveGuard.ts.
      if (eventUpdates) {
        delete (eventUpdates as Record<string, unknown>).prepaymentAmount;
        delete (eventUpdates as Record<string, unknown>).prepaymentDate;
      }

      // SCRUM-1093 (A4): the parts this Save names, as it found them and when it began on the
      // database's clock, for its activity row (recordEditorSave, server/lib/beoActivity.ts).
      const eventKeys = Object.keys(eventUpdates ?? {});
      const namesEventKey = (keys: readonly string[]) => eventKeys.some((key) => keys.includes(key));
      const namedParts: BeoPart[] = BEO_PARTS.filter((part) =>
        part === "event" ? namesEventKey(EVENT_PART_COLUMNS) || partyHost !== undefined || supporting.data !== undefined
          : part === "food" ? kitchenPlan !== undefined || barPlan !== undefined || setupPlan !== undefined || namesEventKey(["allergiesNotes", "decoration"])
            : part === "notes" ? rawBody.partyDetails !== undefined || namesEventKey(["specialRequests", "internalStaffNotes"])
              : namesEventKey(["suppressedTimelineSources"]));
      const saveStartedAt = await beoClockNow(db);
      const partsBefore = await readBeoParts(db, eventId);

      // SCRUM-1002 ruling 3: a line already billed and paid is neither lowered below its paid count
      // nor deleted. The till says which; such a line stays as stored, the rest of the Save is
      // written, and the answer names it (shared/beoPaidLines.ts).
      const paid = kitchenPlan !== undefined || barPlan !== undefined ? await paidBeoQuantitiesOf(existingEvent, req.requestId) : new Map<string, number>();
      const paidLinesKept: BeoPaidLineKept[] = [];

      if (kitchenPlan !== undefined || barPlan !== undefined) {
        await db.transaction(async (tx) => {
          await lockKitchenPlanMutation(tx, eventId);
          if (kitchenPlan !== undefined) {
            const kp = kitchenPlan as KitchenPlanInput;
            const kitchenDbData = kitchenPlanDbDataOf(kp);
            // SCRUM-1138 (fault 2): the set menu changed or switched off: the old set menu's lines go.
            const fresh = await withoutOldSetMenuLines(tx, eventId, { enabled: kitchenDbData.setMenuEnabled, templateId: kitchenDbData.setMenuTemplateId }, { menus: kitchenDbData.menus, simplifiedMenus: kitchenDbData.simplifiedMenus });
            kitchenDbData.menus = fresh.menus;
            kitchenDbData.simplifiedMenus = fresh.simplifiedMenus;
            const held = await keepPaidLinesOnSave(tx, eventId, { menus: kitchenDbData.menus }, paid);
            if (held.kept.length > 0) {
              paidLinesKept.push(...held.kept);
              kitchenDbData.menus = held.menus;
              kitchenDbData.simplifiedMenus = { ...kitchenDbData.simplifiedMenus, kids: held.menus?.kids, adults: held.menus?.adults };
            }
            await writeKitchenPlanRow(tx, eventId, kitchenDbData, kp.setMenuSelectionSubmittedAt);
          }
          if (barPlan !== undefined) {
            const barDbData = barPlanDbDataOf(barPlan as Partial<typeof beoBarPlans.$inferInsert>);
            const held = await keepPaidLinesOnSave(tx, eventId, { barItems: barDbData.items }, paid);
            if (held.kept.length > 0) {
              paidLinesKept.push(...held.kept);
              barDbData.items = held.barItems;
            }
            await writeBarPlanRow(tx, eventId, barDbData);
          }
        });
      }

      // Update event if provided
      if (eventUpdates) {
        await db.update(coreEvents)
          .set({ ...eventUpdates, updatedAt: new Date() })
          .where(and(eq(coreEvents.id, eventId), eq(coreEvents.tenantId, user.tenantId)));
      }
      
      // Upsert party host
      if (partyHost !== undefined || supporting.data !== undefined) {
        await writeBeoHosts(db, eventId, partyHost ?? {}, supporting.data);
      }
      
      // Upsert entertainment
      if (entertainment !== undefined) {
        const [existingEnt] = await db.select().from(beoEntertainmentAssignments)
          .where(eq(beoEntertainmentAssignments.eventId, eventId));
        
        if (existingEnt) {
          await db.update(beoEntertainmentAssignments)
            .set({ ...entertainment, updatedAt: new Date() })
            .where(eq(beoEntertainmentAssignments.eventId, eventId));
        } else if (entertainment) {
          await db.insert(beoEntertainmentAssignments)
            .values({ ...entertainment, eventId });
        }
      }
      
      // Upsert setup plan - map frontend fields to valid DB columns
      if (setupPlan !== undefined) {
        const sp = setupPlan as Partial<typeof beoSetupPlans.$inferInsert> & {readyBy?: string; responsible?: string; responsibleId?: string; responsibleType?: string; simplifiedTasks?: unknown[] };
        const setupDbData: Partial<typeof beoSetupPlans.$inferInsert> = {
          setupRequired: sp.setupRequired ?? true,
          setupNotes: sp.setupNotes || null,
          setupTasks: {
            readyBy: sp.readyBy || "",
            responsible: sp.responsible || "",
            responsibleId: sp.responsibleId || null,
            responsibleType: sp.responsibleType || null,
            simplifiedTasks: sp.simplifiedTasks || [],
          },
        };
        const [existingSetup] = await db.select().from(beoSetupPlans)
          .where(eq(beoSetupPlans.eventId, eventId));
        
        if (existingSetup) {
          await db.update(beoSetupPlans)
            .set({ ...setupDbData, updatedAt: new Date() })
            .where(eq(beoSetupPlans.eventId, eventId));
        } else {
          await db.insert(beoSetupPlans)
            .values({ ...setupDbData, eventId });
        }
      }
      
      // Upsert billing (also stores partyDetails in addOns)
      const partyDetails = rawBody.partyDetails;
      let depositSave: DepositSaveNote | null = null;
      let oneDeposit: ReturnType<typeof oneDepositOf> | null = null;
      if (billing !== undefined || partyDetails !== undefined) {
        const billingData = { ...(billing || {}) } as Record<string, unknown>;
        if (billingData.depositPaidAt && typeof billingData.depositPaidAt === "string") {
          billingData.depositPaidAt = new Date(billingData.depositPaidAt as string);
        }
        if (billingData.depositPaidAt === null) {
          billingData.depositPaidAt = null;
        }
        // SCRUM-813: the deposit the BEO now says, when it is not the party's
        // one deposit already (the figure its read showed), is written to every
        // place the app keeps it: the event's Prepayment (the till's and the
        // Events page's) and the billing's deposit paid. A Save that leaves the
        // deposit as it was writes nothing more.
        //
        // SCRUM-840: and a Save never lowers or clears a deposit it did not
        // deliberately change (server/lib/depositSaveGuard.ts). The form names
        // the deposit only when the person changed it, and says which deposit
        // it was opened with (`expectedDeposit`); a deposit that moved since
        // (the family paid through the chat) stays as stored, the rest of the
        // Save is written, and the answer says so (`depositSave`).
        const DEPOSIT_KEYS = ["depositPaid", "depositPaidAmount", "depositPaidAt"];
        const namesPaid = !!billing && DEPOSIT_KEYS.some((k) => k in billingData);
        const expected = expectedDepositOf(rawBody.expectedDeposit);
        type BillingRow = typeof beoEventBilling.$inferSelect;
        // The form sends Party Details' deposit with every Save and says whether the person
        // changed it (`depositChanged`): one it did not change is not a deposit this Save names.
        const formNamesDeposit = rawBody.depositChanged !== false;
        const saidOver = (was: ReturnType<typeof currentDeposit>, row: BillingRow | undefined) =>
          (formNamesDeposit ? depositNamedBy(partyDetails, was) : null)
            ?? (namesPaid ? depositOfBillingColumns({ ...(row ?? {}), ...billingData }) : null);
        // What the family paid through the chat is asked of the platform only when this Save
        // deliberately lowers the deposit, and before the event's row is held.
        const [billingRead] = await db.select().from(beoEventBilling)
          .where(eq(beoEventBilling.eventId, eventId));
        const [eventRead] = await db.select({ prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate })
          .from(coreEvents).where(eq(coreEvents.id, eventId));
        const depositRead = currentDeposit(billingRead, eventRead);
        // SCRUM-1100 (H5, D32 A): a birthday's or a private event's deposit is paid by link or taken
        // at the POS; this Save never changes it (depositSaveGuard.ts, `closed`), so nothing is asked.
        // SCRUM-1137: only where the POS takes deposits at the party's park; elsewhere a manager's
        // deposit is written under the rule of before (SCRUM-840), the floor asked for a lowering.
        const closed = partyMoneyClosed(existingEvent.eventType, await posTakesDepositsAt(existingEvent));
        const floor: GatewayFloor | undefined = !closed && lowersDeliberately(depositRead, saidOver(depositRead, billingRead), expected)
          ? await gatewayDepositFloor(existingEvent, req.requestId)
          : undefined;

        const saved = await db.transaction(async (tx) => {
          // The event's row is held while the deposit is read, decided and written: the
          // platform's gateway fact holds the same row, so the two never cross.
          const [ev] = await tx.select({ prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate })
            .from(coreEvents).where(eq(coreEvents.id, eventId)).for("update");
          const [existingBilling] = await tx.select().from(beoEventBilling)
            .where(eq(beoEventBilling.eventId, eventId));
          const was = currentDeposit(existingBilling, ev);
          const decision = decideDepositSave({ was, said: saidOver(was, existingBilling), expected, floor, closed });
          const stands = decision.write ?? was;
          let madeRow = false;
          // A deposit that is not written is not written through the billing's own columns either.
          if (!decision.write) for (const k of DEPOSIT_KEYS) delete billingData[k];
          if (partyDetails !== undefined) {
            billingData.addOns = { ...asMenuCollection(existingBilling?.addOns), partyDetails: partyDetails === null ? null : partyDetailsWithDeposit(partyDetails, stands) };
          }
          if (existingBilling) {
            await tx.update(beoEventBilling)
              .set({ ...billingData, updatedAt: new Date() })
              .where(eq(beoEventBilling.eventId, eventId));
          } else if (Object.keys(billingData).length > 0) {
            await tx.insert(beoEventBilling)
              .values({ ...billingData, eventId } as typeof beoEventBilling.$inferInsert);
            madeRow = true;
          }
          if (decision.write && !sameDeposit(decision.write, was)) {
            await writePartyDeposit(tx, { eventId, deposit: decision.write, now: new Date(), userId: user.id });
          } else if (madeRow && stands.amountThb > 0) {
            // The billing row this Save made takes the deposit the party already holds (the
            // event's own, paid through the chat or typed on the Events page), so the Billing
            // section reads the same figure as Party Details from its first Save on. The
            // event's own Prepayment is left exactly as it is.
            await writePartyDeposit(tx, { eventId, deposit: stands, now: new Date(), event: false });
          }
          return { note: decision.note, oneDeposit: oneDepositOf(stands) };
        });
        depositSave = saved.note;
        oneDeposit = saved.oneDeposit;
      }

      await generateTimelineFromBeo(eventId);

      const [event] = await db.select().from(coreEvents).where(eq(coreEvents.id, eventId));
      const [ph] = await db.select().from(beoPartyHostAssignments).where(eq(beoPartyHostAssignments.eventId, eventId));
      const [ent] = await db.select().from(beoEntertainmentAssignments).where(eq(beoEntertainmentAssignments.eventId, eventId));
      const [sp2] = await db.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, eventId));
      const [kp2] = await db.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
      const [bp2] = await db.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
      const [bl] = await db.select().from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
      const tl = await db.select().from(beoTimelineItems).where(eq(beoTimelineItems.eventId, eventId)).orderBy(asc(beoTimelineItems.sortOrder));

      let location = null;
      if (event?.locationId) {
        const [loc] = await db.select().from(beoLocations).where(eq(beoLocations.id, event.locationId));
        location = loc;
      }
      
      const result = {
        ...event,
        partyHost: ph || null,
        entertainment: ent || null,
        setupPlan: sp2 || null,
        kitchenPlan: kp2 || null,
        barPlan: bp2 || null,
        billing: bl || null,
        timeline: tl || [],
        location,
        beoTasks: [],
      };

      const additionalBilling = await syncApprovedBeoAdditions(eventId, user.id);
      // SCRUM-1093 (A4): who saved which parts of the BEO, once its writes and the sync are done. The
      // Save itself stands whatever happens to its record, so a record that cannot be written is logged.
      await recordEditorSave({ eventId, userId: user.id, named: namedParts, before: partsBefore, startedAt: saveStartedAt })
        .catch((error: unknown) => log().warn({ err: (error as Error)?.message ?? String(error), eventId }, "the BEO editor's Save: its activity row was not written"));
      // SCRUM-840: the party's one deposit as it stands after this Save, and, when the Save
      // carried a deposit that was not written, why (the form shows the words and the figure).
      res.json({
        ...result,
        additionalBilling,
        oneDeposit: oneDeposit ?? oneDepositOf(currentDeposit(bl, event)),
        ...(depositSave ? { depositSave } : {}),
        ...(paidLinesKept.length > 0 ? { paidLinesKept } : {}),
      });
    } catch (error) {
      next(error);
    }
  });

  // ---
  // GET STAFF FOR ASSIGNMENT (for picker UI)
  // ---

  app.get("/api/beo/staff", requireAuth, async (req, res, next) => {
    try {
      
      // Get all active users
      const staffList = await db.select({
        id: users.id,
        username: users.username,
        displayName: users.fullName,
        role: users.role,
      }).from(users)
        // SCRUM-769: on staff — a login in pay only (the employment ended) staffs no event.
        .where(onStaff());
      
      res.json(staffList);
    } catch (error) {
      next(error);
    }
  });

  // Get roles for assignment
  app.get("/api/beo/roles", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const rolesList = await db.select().from(roles)
        .where(eq(roles.tenantId, user.tenantId));
      res.json(rolesList);
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/beo/party-hosts", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      
      const activeEmployees = await db.select({
        id: employees.id,
        fullName: employees.fullName,
        nickname: employees.nickname,
      })
        .from(employees)
        .where(and(
          eq(employees.tenantId, user.tenantId),
          eq(employees.employmentState, "ACTIVE")
        ))
        .orderBy(asc(employees.fullName));
      
      if (activeEmployees.length > 0) {
        res.json({ source: "employee", items: activeEmployees });
        return;
      }

      const activeUsers = await db.select({
        id: users.id,
        fullName: users.fullName,
        nickname: users.preferredName,
      })
        .from(users)
        .where(and(
          eq(users.operatorId, user.operatorId),
          // SCRUM-769: on staff — a login in pay only (the employment ended) hosts no party.
          onStaff(),
        ))
        .orderBy(asc(users.fullName));
      
      res.json({ source: "user", items: activeUsers });
    } catch (error) {
      next(error);
    }
  });

  // ---
  // EVENT LINE ITEM TEMPLATES (Settings)
  // ---

  app.get("/api/settings/line-item-templates", requireAuth, async (req, res, next) => {
    try {
      const user = req.user!;
      const includeInactive = req.query.includeInactive === "true";
      const category = req.query.category as string | undefined;
      
      const query = db.select().from(eventLineItemTemplates)
        .where(eq(eventLineItemTemplates.tenantId, user.tenantId));
      
      const templates = await query.orderBy(asc(eventLineItemTemplates.name));
      
      let filtered = templates;
      if (!includeInactive) {
        filtered = filtered.filter(t => t.isActive);
      }
      if (category) {
        filtered = filtered.filter(t => t.category === category);
      }
      
      res.json(filtered);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/settings/line-item-templates", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const parsed = insertEventLineItemTemplateSchema.parse({
        ...req.body,
        tenantId: user.tenantId,
        createdByUserId: user.id,
        updatedByUserId: user.id,
      });
      
      const [created] = await db.insert(eventLineItemTemplates)
        .values(parsed)
        .returning();
      
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/settings/line-item-templates/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      
      const [existing] = await db.select().from(eventLineItemTemplates)
        .where(and(
          eq(eventLineItemTemplates.id, id),
          eq(eventLineItemTemplates.tenantId, user.tenantId)
        ));
      
      if (!existing) {
        return res.status(404).json({ error: "Template not found" });
      }
      
      const { tenantId: _tenant, createdByUserId: _creator, createdAt: _created, ...updateData } = req.body;
      
      const [updated] = await db.update(eventLineItemTemplates)
        .set({ ...updateData, updatedByUserId: user.id, updatedAt: new Date() })
        .where(eq(eventLineItemTemplates.id, id))
        .returning();
      
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/settings/line-item-templates/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      
      const [existing] = await db.select().from(eventLineItemTemplates)
        .where(and(
          eq(eventLineItemTemplates.id, id),
          eq(eventLineItemTemplates.tenantId, user.tenantId)
        ));
      
      if (!existing) {
        return res.status(404).json({ error: "Template not found" });
      }
      
      // Soft delete by setting isActive to false
      const [updated] = await db.update(eventLineItemTemplates)
        .set({ isActive: false, updatedByUserId: user.id, updatedAt: new Date() })
        .where(eq(eventLineItemTemplates.id, id))
        .returning();
      
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // EVENT LINE ITEMS (Per-event billing)
  // ---

  app.get("/api/events/:eventId/line-items", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const items = await db.select().from(eventLineItems)
        .where(eq(eventLineItems.eventId, eventId))
        .orderBy(asc(eventLineItems.sortOrder));
      
      res.json(items);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/events/:eventId/line-items", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      // Get max sort order
      const existing = await db.select().from(eventLineItems)
        .where(eq(eventLineItems.eventId, eventId))
        .orderBy(desc(eventLineItems.sortOrder));
      
      const maxSort = existing.length > 0 ? existing[0].sortOrder : -1;
      
      const parsed = insertEventLineItemSchema.parse({
        ...req.body,
        eventId,
        sortOrder: req.body.sortOrder ?? maxSort + 1,
        createdByUserId: user.id,
        updatedByUserId: user.id,
      });
      
      const [created] = await db.insert(eventLineItems)
        .values(parsed)
        .returning();
      
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/events/:eventId/line-items/:itemId", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId, itemId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const [existing] = await db.select().from(eventLineItems)
        .where(and(
          eq(eventLineItems.id, itemId),
          eq(eventLineItems.eventId, eventId)
        ));
      
      if (!existing) {
        return res.status(404).json({ error: "Line item not found" });
      }
      
      const { eventId: _eventId, createdByUserId: _creator, createdAt: _created, id: _id, ...updateData } = req.body;
      
      const [updated] = await db.update(eventLineItems)
        .set({ ...updateData, updatedByUserId: user.id, updatedAt: new Date() })
        .where(eq(eventLineItems.id, itemId))
        .returning();
      
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/events/:eventId/line-items/:itemId", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId, itemId } = req.params;
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      const [deleted] = await db.delete(eventLineItems)
        .where(and(
          eq(eventLineItems.id, itemId),
          eq(eventLineItems.eventId, eventId)
        ))
        .returning();
      
      if (!deleted) {
        return res.status(404).json({ error: "Line item not found" });
      }
      
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  });

  // Bulk add line items from templates
  app.post("/api/events/:eventId/line-items/from-templates", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      const { templateIds } = req.body as { templateIds: string[] };
      
      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      // Get templates
      const templates = await db.select().from(eventLineItemTemplates)
        .where(eq(eventLineItemTemplates.tenantId, user.tenantId));
      
      const selectedTemplates = templates.filter(t => templateIds.includes(t.id));
      
      // Get max sort order
      const existing = await db.select().from(eventLineItems)
        .where(eq(eventLineItems.eventId, eventId))
        .orderBy(desc(eventLineItems.sortOrder));
      
      let sortOrder = existing.length > 0 ? existing[0].sortOrder + 1 : 0;
      
      const created = [];
      for (const template of selectedTemplates) {
        const [item] = await db.insert(eventLineItems)
          .values({
            eventId,
            templateId: template.id,
            name: template.name,
            category: template.category,
            qty: template.defaultQty,
            unitPriceIncVat: template.defaultUnitPriceIncVat,
            isIncluded: template.isIncludedByDefault,
            isManual: false,
            sortOrder: sortOrder++,
            createdByUserId: user.id,
            updatedByUserId: user.id,
          })
          .returning();
        created.push(item);
      }
      
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // GENERATE BILLING FROM BEO DATA
  // ---

  app.post("/api/events/:eventId/line-items/generate-from-beo", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId } = req.params;
      const { mode } = req.body as { mode?: "merge" | "replace" };

      if (!await verifyEventAccess(eventId, req.userWithAccess)) {
        return res.status(403).json({ error: "Access denied" });
      }

      const [event] = await db.select().from(coreEvents).where(eq(coreEvents.id, eventId));
      if (!event) return res.status(404).json({ error: "Event not found" });

      const [setupPlan] = await db.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, eventId));
      const setupItemsList = await db.select().from(beoSetupItems).where(eq(beoSetupItems.eventId, eventId)).orderBy(asc(beoSetupItems.sortOrder));
      const entItems = await db.select().from(beoEntertainmentItems).where(eq(beoEntertainmentItems.eventId, eventId)).orderBy(asc(beoEntertainmentItems.sortOrder));
      const [kitchenPlan] = await db.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));

      const [packageSnapshot] = await db.select().from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, eventId));
      let pkgSnapshotItems: (typeof beoPackageSnapshotItems.$inferSelect)[] = [];
      if (packageSnapshot) {
        pkgSnapshotItems = await db.select().from(beoPackageSnapshotItems)
          .where(eq(beoPackageSnapshotItems.snapshotId, packageSnapshot.id))
          .orderBy(asc(beoPackageSnapshotItems.sortOrder));
      }

      const entSelections = await db.select().from(beoEntertainmentSelections)
        .where(eq(beoEntertainmentSelections.eventId, eventId))
        .orderBy(asc(beoEntertainmentSelections.sortOrder));

      if (mode === "replace") {
        await db.delete(eventLineItems)
          .where(and(
            eq(eventLineItems.eventId, eventId),
            eq(eventLineItems.autoGenerated, true)
          ));
      }

      const existing = await db.select().from(eventLineItems)
        .where(eq(eventLineItems.eventId, eventId))
        .orderBy(desc(eventLineItems.sortOrder));
      let sortOrder = existing.length > 0 ? existing[0].sortOrder + 1 : 0;

      const existingSourceIds = new Set(existing.map(e => e.sourceId).filter(Boolean));
      const created: (typeof eventLineItems.$inferSelect)[] = [];

      const chargeMode = setupPlan?.setupChargeMode || "included";

      if (chargeMode === "total" && setupPlan?.setupTotalPrice) {
        const sourceKey = `setup_total`;
        if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
          const [item] = await db.insert(eventLineItems).values({
            eventId,
            name: "Setup Plan (Total)",
            category: "SERVICE",
            qty: 1,
            unitPriceIncVat: setupPlan.setupTotalPrice,
            isIncluded: false,
            isManual: false,
            autoGenerated: true,
            sourceType: "setup",
            sourceId: sourceKey,
            sortOrder: sortOrder++,
            createdByUserId: user.id,
            updatedByUserId: user.id,
          }).returning();
          created.push(item);
        }
      } else if (chargeMode === "per_item") {
        const setupTasks = (setupPlan?.setupTasks as { id: string; itemLabel?: string; itemKey?: string; priceAmount?: number }[]) || [];
        if (setupTasks.length > 0) {
          for (const task of setupTasks) {
            if (task.priceAmount && task.priceAmount > 0) {
              const sourceKey = `setup_task_${task.id}`;
              if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
                const [item] = await db.insert(eventLineItems).values({
                  eventId,
                  name: `Setup: ${task.itemLabel || task.itemKey}`,
                  category: "SERVICE",
                  qty: 1,
                  unitPriceIncVat: task.priceAmount,
                  isIncluded: false,
                  isManual: false,
                  autoGenerated: true,
                  sourceType: "setup",
                  sourceId: sourceKey,
                  sortOrder: sortOrder++,
                  createdByUserId: user.id,
                  updatedByUserId: user.id,
                }).returning();
                created.push(item);
              }
            }
          }
        } else {
          for (const si of setupItemsList) {
            if (si.priceAmount && si.priceAmount > 0) {
              const sourceKey = `setup_item_${si.id}`;
              if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
                const [item] = await db.insert(eventLineItems).values({
                  eventId,
                  name: `Setup: ${si.title}`,
                  category: "SERVICE",
                  qty: 1,
                  unitPriceIncVat: si.priceAmount,
                  isIncluded: false,
                  isManual: false,
                  autoGenerated: true,
                  sourceType: "setup",
                  sourceId: sourceKey,
                  sortOrder: sortOrder++,
                  createdByUserId: user.id,
                  updatedByUserId: user.id,
                }).returning();
                created.push(item);
              }
            }
          }
        }
      }

      // Birthday package snapshot items (breakdown + add-ons). The package and
      // entertainment tables keep satang; a billing line keeps whole baht
      // (formatThb shows it as it is, the app's seed writes 5500 for 5,500),
      // so both are converted here (SCRUM-806). An add-on is billed only as
      // the BEO keeps it: switched to billable, at the quantity staff set; one
      // switched off or at 0 was not bought and adds nothing, as
      // otoapp_v.event_packages reads the party's add-ons (SCRUM-803).
      // SCRUM-808: the package's own price for the party's day, and the children and
      // adults beyond its included counts at its own extra prices, read as the BEO's
      // package module reads them (shared/partyPackageTotal.ts), so the billing and the
      // module agree; the included lines below stay 0-baht and the add-ons bill as before.
      if (packageSnapshot) {
        const reading = partyPackageTotal(
          { ...packageSnapshot, items: pkgSnapshotItems },
          { eventDate: event.eventDate, numChildren: event.numChildren, numAdults: event.numAdults },
        );
        const priceLines = [
          {
            sourceId: "package_price",
            name: `Package: ${packageSnapshot.packageName} (${reading.day ? `${reading.day}, ` : ""}${reading.mode} price)`,
            qty: 1,
            unitSatang: reading.packageSatang,
          },
          ...(reading.extraChildren > 0 && reading.extraChildUnitSatang !== null
            ? [{ sourceId: "package_extra_children", name: "Package: extra children", qty: reading.extraChildren, unitSatang: reading.extraChildUnitSatang }]
            : []),
          ...(reading.extraAdults > 0 && reading.extraAdultUnitSatang !== null
            ? [{ sourceId: "package_extra_adults", name: "Package: extra adults", qty: reading.extraAdults, unitSatang: reading.extraAdultUnitSatang }]
            : []),
        ];
        for (const line of priceLines) {
          if (mode !== "replace" && existingSourceIds.has(line.sourceId)) continue;
          const [item] = await db.insert(eventLineItems).values({
            eventId,
            name: line.name,
            category: "SERVICE",
            qty: line.qty,
            unitPriceIncVat: wholeBahtFromSatang(line.unitSatang),
            isIncluded: false,
            isManual: false,
            autoGenerated: true,
            sourceType: "package",
            sourceId: line.sourceId,
            sortOrder: sortOrder++,
            createdByUserId: user.id,
            updatedByUserId: user.id,
          }).returning();
          created.push(item);
        }
      }
      if (packageSnapshot && pkgSnapshotItems.length > 0) {
        for (const pi of pkgSnapshotItems) {
          if (!pi.included && (!pi.billable || !(pi.qty > 0))) continue;
          const sourceKey = `package_item_${pi.id}`;
          if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
            const prefix = pi.included ? "Package" : "Add-on";
            const [item] = await db.insert(eventLineItems).values({
              eventId,
              name: `${prefix}: ${pi.label}`,
              category: "SERVICE",
              qty: pi.included ? pi.qty || 1 : pi.qty,
              unitPriceIncVat: wholeBahtFromSatang(pi.unitPrice),
              isIncluded: pi.included,
              isManual: false,
              autoGenerated: true,
              sourceType: "package",
              sourceId: sourceKey,
              notes: pi.notes || undefined,
              sortOrder: sortOrder++,
              createdByUserId: user.id,
              updatedByUserId: user.id,
            }).returning();
            created.push(item);
          }
        }
      }

      // Entertainment selections (with actual prices)
      if (entSelections.length > 0) {
        for (const es of entSelections) {
          const sourceKey = `entertainment_sel_${es.id}`;
          if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
            const [item] = await db.insert(eventLineItems).values({
              eventId,
              name: `Entertainment: ${es.name}`,
              category: "SERVICE",
              qty: 1,
              unitPriceIncVat: wholeBahtFromSatang(es.price),
              isIncluded: !es.billable,
              isManual: false,
              autoGenerated: true,
              sourceType: "entertainment",
              sourceId: sourceKey,
              notes: es.notes || undefined,
              sortOrder: sortOrder++,
              createdByUserId: user.id,
              updatedByUserId: user.id,
            }).returning();
            created.push(item);
          }
        }
      } else {
        // Fallback to old entertainment items if no selections exist
        for (const ei of entItems) {
          const sourceKey = `entertainment_${ei.id}`;
          if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
            const [item] = await db.insert(eventLineItems).values({
              eventId,
              name: `Entertainment: ${ei.title}`,
              category: "SERVICE",
              qty: 1,
              unitPriceIncVat: 0,
              isIncluded: false,
              isManual: false,
              autoGenerated: true,
              sourceType: "entertainment",
              sourceId: sourceKey,
              notes: ei.notes || undefined,
              sortOrder: sortOrder++,
              createdByUserId: user.id,
              updatedByUserId: user.id,
            }).returning();
            created.push(item);
          }
        }
      }

      if (kitchenPlan) {
        const menus = asMenuCollection(kitchenPlan.menus);
        const allMenuItems: { itemName: string; quantity: number; notes?: string; unitPrice: number; includedInPackage?: boolean; category: string }[] = [];

        if (menus?.kids && Array.isArray(menus.kids)) {
          for (const mi of menus.kids) {
            if (mi.itemName) allMenuItems.push({ ...mi, category: "Kids" });
          }
        }
        if (menus?.adults && Array.isArray(menus.adults)) {
          for (const mi of menus.adults) {
            if (mi.itemName) allMenuItems.push({ ...mi, category: "Adults" });
          }
        }

        const schedule = kitchenPlan.serviceSchedule as { items?: Omit<(typeof allMenuItems)[number], "category">[] }[];
        if (Array.isArray(schedule)) {
          for (const block of schedule) {
            if (block.items && Array.isArray(block.items)) {
              for (const mi of block.items) {
                if (mi.itemName && (mi.unitPrice > 0 || mi.includedInPackage)) {
                  allMenuItems.push({ ...mi, category: "F&B" });
                }
              }
            }
          }
        }

        if (allMenuItems.length > 0) {
          for (const mi of allMenuItems) {
            const sourceKey = `food_menu_${mi.category.toLowerCase()}_${mi.itemName.replace(/\s+/g, '_').toLowerCase()}`;
            if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
              const itemName = `${mi.category}: ${mi.itemName}${mi.notes ? ` (${mi.notes})` : ""}`;
              const [item] = await db.insert(eventLineItems).values({
                eventId,
                name: itemName,
                category: "FOOD",
                qty: mi.quantity || 1,
                unitPriceIncVat: mi.includedInPackage ? 0 : (mi.unitPrice || 0),
                isIncluded: mi.includedInPackage || false,
                isManual: false,
                autoGenerated: true,
                sourceType: "food",
                sourceId: sourceKey,
                sortOrder: sortOrder++,
                createdByUserId: user.id,
                updatedByUserId: user.id,
              }).returning();
              created.push(item);
            }
          }
        } else {
          const sourceKey = `food_kitchen`;
          if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
            const [item] = await db.insert(eventLineItems).values({
              eventId,
              name: kitchenPlan.foodPackageName || "Food & Kitchen",
              category: "FOOD",
              qty: event.guestCount || 1,
              unitPriceIncVat: 0,
              isIncluded: false,
              isManual: false,
              autoGenerated: true,
              sourceType: "food",
              sourceId: sourceKey,
              notes: kitchenPlan.kitchenNotes || undefined,
              sortOrder: sortOrder++,
              createdByUserId: user.id,
              updatedByUserId: user.id,
            }).returning();
            created.push(item);
          }
        }

        const cakeMode = kitchenPlan.cakeMode;
        const cakeCharge = kitchenPlan.ownCakeCharge;
        if (cakeMode && cakeMode !== "NONE") {
          const sourceKey = `food_cake`;
          if (mode === "replace" || !existingSourceIds.has(sourceKey)) {
            const cakeLabel = cakeMode === "EXTERNAL" ? "Cake (Own)" : "Cake (Provided)";
            const cakeNotes = kitchenPlan.cakeNotes || undefined;
            const [item] = await db.insert(eventLineItems).values({
              eventId,
              name: cakeLabel,
              category: "FOOD",
              qty: 1,
              unitPriceIncVat: cakeCharge || 0,
              isIncluded: cakeMode === "INTERNAL",
              isManual: false,
              autoGenerated: true,
              sourceType: "food",
              sourceId: sourceKey,
              notes: cakeNotes,
              sortOrder: sortOrder++,
              createdByUserId: user.id,
              updatedByUserId: user.id,
            }).returning();
            created.push(item);
          }
        }
      }

      res.status(201).json({ created, count: created.length });
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO PDF GENERATION
  // ---

  // SCRUM-1098 (BEO redesign F2, F3): the Staff BEO and the Kitchen sheet read the same party the
  // same way (beoPrintDataOf), after the same access check: signed in, the party in the caller's
  // park group at a park they may see; else 404. Neither paper carries money (D16).
  app.get("/api/events/:eventId/beo/pdf", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;

      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }

      const [event] = await db.select().from(coreEvents)
        .where(eq(coreEvents.id, eventId));

      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }

      // SCRUM-1167: where the party's park types its deposits, the extras line does not send anyone to the POS.
      const pdfData = { ...(await beoPrintDataOf(event)), posTakesDeposits: await posTakesDepositsAt(event) };
      const pdfBuffer = await generateBeoPdf(pdfData);

      const filename = `BEO_${event.title.replace(/[^a-zA-Z0-9]/g, '_')}_${event.eventDate}.pdf`;
      if (OBJECT_STORAGE === "s3") {
        const objectName = `${eventId}.pdf`;
        await uploadToObjectStorage(pdfBuffer, "beo-pdfs", objectName, "application/pdf");
        const url = await s3PresignedGet("beo-pdfs", objectName, 300);
        res.setHeader("Cache-Control", "private, no-store");
        return res.redirect(302, url);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  });

  // SCRUM-1098 (F3; BUILD_PLAN.md 2.7, 5.2, V3): the Kitchen sheet, A4 in large type for the pass,
  // printed from the same kitchen builder as the Staff BEO's Kitchen (server/lib/beoKitchenLines.ts).
  // The same access check and the same reads as the Staff BEO; kept beside it in storage under its
  // own name, a short-lived link as the Staff BEO's.
  app.get("/api/events/:eventId/beo/kitchen-pdf", requireAuth, async (req, res, next) => {
    try {
      const { eventId } = req.params;

      if (!(await verifyEventAccess(eventId, req.userWithAccess))) {
        return res.status(404).json({ error: "Event not found" });
      }

      const [event] = await db.select().from(coreEvents)
        .where(eq(coreEvents.id, eventId));

      if (!event) {
        return res.status(404).json({ error: "Event not found" });
      }

      const pdfData = await beoPrintDataOf(event);
      const pdfBuffer = await generateBeoKitchenPdf(pdfData);

      const filename = `Kitchen_${event.title.replace(/[^a-zA-Z0-9]/g, '_')}_${event.eventDate}.pdf`;
      if (OBJECT_STORAGE === "s3") {
        const objectName = `${eventId}-kitchen.pdf`;
        await uploadToObjectStorage(pdfBuffer, "beo-pdfs", objectName, "application/pdf");
        const url = await s3PresignedGet("beo-pdfs", objectName, 300);
        res.setHeader("Cache-Control", "private, no-store");
        return res.redirect(302, url);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.setHeader('Content-Length', pdfBuffer.length);
      res.send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO SET MENU TEMPLATES (CRUD)
  // ---

  app.get("/api/beo/set-menu-templates", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const templates = await db.select().from(beoSetMenuTemplates)
        .where(eq(beoSetMenuTemplates.tenantId, user.tenantId))
        .orderBy(asc(beoSetMenuTemplates.createdAt));
      res.json(templates);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/beo/set-menu-templates", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { name, items } = req.body;
      if (!name?.trim()) return res.status(400).json({ error: "Name is required" });
      if (items !== undefined && items !== null && !setMenuTemplateItemsSchema.safeParse(items).success) {
        return res.status(400).json({ error: "Invalid set menu items" });
      }
      const [template] = await db.insert(beoSetMenuTemplates)
        .values({ tenantId: user.tenantId, name: name.trim(), items: items || [] })
        .returning();
      res.status(201).json(template);
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/beo/set-menu-templates/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      const { name, items, isActive } = req.body;
      if (items !== undefined && !setMenuTemplateItemsSchema.safeParse(items).success) {
        return res.status(400).json({ error: "Invalid set menu items" });
      }
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (name !== undefined) updates.name = name;
      if (items !== undefined) updates.items = items;
      if (isActive !== undefined) updates.isActive = isActive;
      const [updated] = await db.update(beoSetMenuTemplates)
        .set(updates)
        .where(and(eq(beoSetMenuTemplates.id, id), eq(beoSetMenuTemplates.tenantId, user.tenantId)))
        .returning();
      if (!updated) return res.status(404).json({ error: "Template not found" });
      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/beo/set-menu-templates/:id", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { id } = req.params;
      await db.update(beoSetMenuTemplates)
        .set({ isActive: false, updatedAt: new Date() })
        .where(and(eq(beoSetMenuTemplates.id, id), eq(beoSetMenuTemplates.tenantId, user.tenantId)));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  // ---
  // BEO SET MENU SELECTIONS (Parent link / token)
  // ---

  // Manager: generate / get selection state for an event
  app.get("/api/beo/set-menu-selections/:eventId", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      const ok = await verifyEventAccess(eventId, req.userWithAccess);
      if (!ok) return res.status(404).json({ error: "Event not found" });
      const [sel] = await db.select().from(beoSetMenuSelections)
        .where(eq(beoSetMenuSelections.eventId, eventId));
      res.json(sel || null);
    } catch (error) {
      next(error);
    }
  });

  // Manager: create / regenerate a selection token
  app.post("/api/beo/set-menu-selections", requireAuth, requireManager, async (req, res, next) => {
    try {
      const user = req.user!;
      const { eventId, templateId } = req.body;
      if (!eventId || !templateId) return res.status(400).json({ error: "eventId and templateId are required" });
      const ok = await verifyEventAccess(eventId, req.userWithAccess);
      if (!ok) return res.status(404).json({ error: "Event not found" });
      const [tmpl] = await db.select().from(beoSetMenuTemplates)
        .where(and(eq(beoSetMenuTemplates.id, templateId), eq(beoSetMenuTemplates.tenantId, user.tenantId)));
      if (!tmpl) return res.status(404).json({ error: "Template not found" });

      const token = crypto.randomBytes(24).toString("hex");
      const sel = await db.transaction(async (tx) => {
        await lockKitchenPlanMutation(tx, eventId);
        const [existing] = await tx.select().from(beoSetMenuSelections)
          .where(eq(beoSetMenuSelections.eventId, eventId));

        if (!existing) {
          const [created] = await tx.insert(beoSetMenuSelections)
            .values({ eventId, templateId, token, isSubmitted: false })
            .returning();
          return created;
        }

        const [updated] = await tx.update(beoSetMenuSelections)
          .set({ templateId, token, isSubmitted: false, submittedAt: null, selections: null, updatedAt: new Date() })
          .where(eq(beoSetMenuSelections.eventId, eventId))
          .returning();

        const [kitchenPlan] = await tx.select().from(beoKitchenPlans)
          .where(eq(beoKitchenPlans.eventId, eventId));
        if (kitchenPlan) {
          await tx.update(beoKitchenPlans)
            .set({
              menus: withoutSetMenuItems(kitchenPlan.menus),
              simplifiedMenus: withoutSetMenuItems(kitchenPlan.simplifiedMenus ?? kitchenPlan.menus),
              updatedAt: new Date(),
            })
            .where(eq(beoKitchenPlans.eventId, eventId));
        }

        return updated;
      });
      res.status(201).json(sel);
    } catch (error) {
      next(error);
    }
  });

  // Manager: reset selections (unlock the link, clear resolved set_menu items from kitchen plan)
  app.post("/api/beo/set-menu-selections/:eventId/reset", requireAuth, requireManager, async (req, res, next) => {
    try {
      const { eventId } = req.params;
      const ok = await verifyEventAccess(eventId, req.userWithAccess);
      if (!ok) return res.status(404).json({ error: "Event not found" });

      const token = crypto.randomBytes(24).toString("hex");
      const updated = await db.transaction(async (tx) => {
        await lockKitchenPlanMutation(tx, eventId);
        const [selection] = await tx.update(beoSetMenuSelections)
          .set({ isSubmitted: false, submittedAt: null, selections: null, token, updatedAt: new Date() })
          .where(eq(beoSetMenuSelections.eventId, eventId))
          .returning();
        if (!selection) return null;

        const [kitchenPlan] = await tx.select().from(beoKitchenPlans)
          .where(eq(beoKitchenPlans.eventId, eventId));
        if (kitchenPlan) {
          await tx.update(beoKitchenPlans)
            .set({
              menus: withoutSetMenuItems(kitchenPlan.menus),
              simplifiedMenus: withoutSetMenuItems(kitchenPlan.simplifiedMenus ?? kitchenPlan.menus),
              updatedAt: new Date(),
            })
            .where(eq(beoKitchenPlans.eventId, eventId));
        }

        return selection;
      });
      if (!updated) return res.status(404).json({ error: "No selection record found" });

      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  // Public (no auth): get template items for parent
  app.get("/api/beo/set-menu-selections/public/:token", async (req, res, next) => {
    try {
      const { token } = req.params;
      const [sel] = await db.select().from(beoSetMenuSelections)
        .where(eq(beoSetMenuSelections.token, token));
      if (!sel) return res.status(404).json({ error: "Invalid or expired link" });

      const [tmpl] = await db.select().from(beoSetMenuTemplates)
        .where(eq(beoSetMenuTemplates.id, sel.templateId));
      if (!tmpl) return res.status(404).json({ error: "Template not found" });

      const [event] = await db.select({ title: coreEvents.title, childName: coreEvents.childName, eventDate: coreEvents.eventDate, tenantId: coreEvents.tenantId, branchId: coreEvents.branchId })
        .from(coreEvents).where(eq(coreEvents.id, sel.eventId));
      // SCRUM-978 (SCRUM-976 point 7): the party's park's clock, so the link prints the day the family
      // submitted on the park's calendar, as the BEO PDF does (pdf.ts), never the device's.
      const [park] = await db.select({ timezone: branches.timezone })
        .from(coreEvents).innerJoin(branches, eq(branches.id, coreEvents.branchId))
        .where(eq(coreEvents.id, sel.eventId));

      // SCRUM-906 (decision 3): once submitted, the choices are the kitchen plan's, the one record
      // the BEO and the till read, so a choice staff changed since is what the parent sees.
      let selections = sel.selections;
      if (sel.isSubmitted) {
        const [kitchenPlan] = await db.select({ menus: beoKitchenPlans.menus }).from(beoKitchenPlans)
          .where(eq(beoKitchenPlans.eventId, sel.eventId));
        selections = setMenuChoicesOfKitchenPlan((tmpl.items as unknown[]) ?? [], kitchenPlan?.menus) ?? sel.selections;
      }

      const publicItems = (Array.isArray(tmpl.items) ? tmpl.items : []).map((raw) => {
        const item = raw as Record<string, unknown>;
        return Object.fromEntries(["id", "type", "label", "options", "allowMultiple", "qty", "note", "productCode", "optionProductCodes"].filter((key) => item[key] !== undefined).map((key) => [key, item[key]]));
      });
      const [savedKitchen] = await db.select({ menus: beoKitchenPlans.menus }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, sel.eventId));
      const [savedBar] = await db.select({ items: beoBarPlans.items }).from(beoBarPlans).where(eq(beoBarPlans.eventId, sel.eventId));
      const savedMenus = savedKitchen?.menus as Record<string, unknown> | null;
      // SCRUM-1097 (D6): the adults' dishes as the POS bills them: their own list while the switch is saved on,
      // which every writer keeps on exactly when the adults' food is Own (the POS's view reads the same switch).
      const plannedItems =([['Kids kitchen', savedMenus?.kids], ['Adults kitchen', savedMenus?.adultsDiffer === true ? savedMenus?.adults : []], ['Bar', savedBar?.items]] as const).flatMap(([area, rows]) => (Array.isArray(rows) ? rows : []).flatMap((raw: Record<string, unknown>) => {
        if (typeof raw.itemName !== 'string' || !raw.itemName.trim()) return [];
        const included = raw.included === true || raw.source === 'set_menu';
        return [{ area, name: raw.itemName, quantity: typeof raw.quantity === 'number' && raw.quantity > 0 ? raw.quantity : 1, included,
          unitSatang: included ? 0 : typeof raw.price === 'number' && raw.price > 0 ? Math.round(raw.price * 100) : null }];
      }));
      const codes = new Set(publicItems.flatMap((item) => [item.productCode, ...Object.values((item.optionProductCodes ?? {}) as Record<string, unknown>)]).filter((code): code is string => typeof code === "string"));
      const till = event ? await readFillTillMenu(db, event) : null;
      const menuPrices = till?.status === "ok" ? till.items.filter((item) => codes.has(item.code)).map((item) => ({ code: item.code, unitSatang: item.priceSatang })) : [];
      res.json({
        isSubmitted: sel.isSubmitted,
        submittedAt: sel.submittedAt,
        selections,
        template: { id: tmpl.id, name: tmpl.name, items: publicItems },
        menuPrices,
        plannedItems,
        event: event ? { title: event.title, childName: event.childName, eventDate: event.eventDate } : null,
        parkTimeZone: park?.timezone || null,
      });
    } catch (error) {
      next(error);
    }
  });

  // Public (no auth): submit parent selections
  app.post("/api/beo/set-menu-selections/public/:token/submit", async (req, res, next) => {
    try {
      const { token } = req.params;
      const { selections } = req.body;

      const [sel] = await db.select().from(beoSetMenuSelections)
        .where(eq(beoSetMenuSelections.token, token));
      if (!sel) return res.status(404).json({ error: "Invalid or expired link" });
      if (sel.isSubmitted) return res.status(409).json({ error: "Selections already submitted" });

      const [tmpl] = await db.select().from(beoSetMenuTemplates)
        .where(eq(beoSetMenuTemplates.id, sel.templateId));
      if (!tmpl) return res.status(404).json({ error: "Template not found" });

      const templateItems = (tmpl.items as BeoAiSetMenuItem[]) || [];

      // Server-side validation: verify selections against template constraints
      if (!Array.isArray(selections)) {
        return res.status(400).json({ error: "selections must be an array" });
      }
      const choiceGroups = templateItems.filter((i) => i.type === "choice_group");
      const validGroupIds = new Set(choiceGroups.map((g) => g.id));

      // Reject duplicate groupId entries
      const seenGroupIds = new Set<string>();
      for (const s of selections) {
        if (s?.groupId) {
          if (seenGroupIds.has(s.groupId)) {
            return res.status(400).json({ error: `Duplicate groupId "${s.groupId}" in selections` });
          }
          seenGroupIds.add(s.groupId);
        }
      }

      for (const s of selections) {
        if (!s || typeof s !== "object" || !s.groupId) {
          return res.status(400).json({ error: "Invalid selection entry" });
        }
        if (!validGroupIds.has(s.groupId)) {
          return res.status(400).json({ error: `Unknown group id: ${s.groupId}` });
        }
        const group = choiceGroups.find((g) => g.id === s.groupId)!;
        const validOptions = new Set<string>(group.options || []);
        if (!Array.isArray(s.chosenOptions)) {
          return res.status(400).json({ error: `chosenOptions must be an array for group ${s.groupId}` });
        }
        if (s.chosenOptions.length === 0) {
          return res.status(400).json({ error: `Group "${group.label}" requires at least one selection` });
        }
        for (const opt of s.chosenOptions) {
          if (!validOptions.has(opt)) {
            return res.status(400).json({ error: `Invalid option "${opt}" for group ${s.groupId}` });
          }
        }
        if (!group.allowMultiple && s.chosenOptions.length > 1) {
          return res.status(400).json({ error: `Group ${s.groupId} only allows one selection` });
        }
      }

      // Ensure every choice group has a corresponding selection entry
      for (const group of choiceGroups) {
        const found = selections.find((s) => s.groupId === group.id);
        if (!found || !found.chosenOptions || found.chosenOptions.length === 0) {
          return res.status(400).json({ error: `Group "${group.label}" requires at least one selection` });
        }
      }

      // Build resolved menu items from template + validated selections, as the
      // BEO AI Fill's approval does (server/lib/setMenuResolve.ts).
      const resolvedItems: KitchenMenuLine[] = resolveSetMenuLines(templateItems, selections);

      const submission = await db.transaction(async (tx) => {
        await lockKitchenPlanMutation(tx, sel.eventId);
        const [kitchenPlan] = await tx.select().from(beoKitchenPlans)
          .where(eq(beoKitchenPlans.eventId, sel.eventId));
        // SCRUM-1138 (fault 2): a set menu's choices belong to that set menu. A link made for a set menu
        // the party no longer has (changed to another, or switched off, since the link was made) writes
        // nothing: its dishes would print beside the party's own set menu's. Nothing is recorded.
        if (kitchenPlan && setMenuLinkIsStale({ enabled: kitchenPlan.setMenuEnabled, templateId: kitchenPlan.setMenuTemplateId }, sel.templateId)) {
          return { alreadySubmitted: false, linkForAnotherSetMenu: true };
        }
        // Single-use update and kitchen-plan persistence must succeed together.
        const [atomicUpdate] = await tx.update(beoSetMenuSelections)
          .set({ isSubmitted: true, submittedAt: new Date(), selections, updatedAt: new Date() })
          .where(and(eq(beoSetMenuSelections.token, token), eq(beoSetMenuSelections.isSubmitted, false)))
          .returning({ id: beoSetMenuSelections.id, submittedAt: beoSetMenuSelections.submittedAt });
        if (!atomicUpdate) return { alreadySubmitted: true };

        if (kitchenPlan) {
          const bucket = resolveSetMenuBucket(kitchenPlan.menus);
          // SCRUM-1097 (D6): the adults' food stays what it was (`adultsModeOf`), stored with the switch
          // that agrees with it (SCRUM-1093, M5); the family's answer is the kids' menu, never copied.
          const adultsMode = adultsModeOf(kitchenPlan.menus, await adultsModePartyOf(tx, sel.eventId));
          const setMenu = { enabled: kitchenPlan.setMenuEnabled, templateId: kitchenPlan.setMenuTemplateId };
          const menus = await withAdultsSetCodes(tx, sel.eventId, setMenu, await menusWithAdultsMode(tx, sel.eventId, {
            ...writeResolvedSetMenu(kitchenPlan.menus, bucket, resolvedItems),
            adultsDiffer: adultsMode === "own",
            adultsMode,
          }, kitchenPlan.menus));
          const simplifiedMenus = await withAdultsSetCodes(tx, sel.eventId, setMenu, writeResolvedSetMenu(
            kitchenPlan.simplifiedMenus ?? kitchenPlan.menus,
            bucket,
            resolvedItems,
          ));
          const [updatedKitchenPlan] = await tx.update(beoKitchenPlans)
            .set({ menus, simplifiedMenus, updatedAt: new Date() })
            .where(eq(beoKitchenPlans.eventId, sel.eventId))
            .returning({ id: beoKitchenPlans.id });
          if (!updatedKitchenPlan) {
            throw new Error("Kitchen plan disappeared while saving set-menu selections");
          }
        } else {
          const [createdKitchenPlan] = await tx.insert(beoKitchenPlans)
            .values({
              eventId: sel.eventId,
              menus: await menusWithAdultsMode(tx, sel.eventId, { kids: resolvedItems, adults: [] }, null),
              simplifiedMenus: { kids: resolvedItems, adults: [] },
            })
            .returning({ id: beoKitchenPlans.id });
          if (!createdKitchenPlan) {
            throw new Error("Failed to create kitchen plan for set-menu selections");
          }
        }

        return { alreadySubmitted: false, submittedAt: atomicUpdate.submittedAt };
      });
      if (submission.alreadySubmitted) {
        return res.status(409).json({ error: "Selections already submitted" });
      }
      if ("linkForAnotherSetMenu" in submission && submission.linkForAnotherSetMenu) {
        return res.status(409).json({ error: SET_MENU_LINK_STALE, code: "SET_MENU_LINK_FOR_ANOTHER_SET_MENU" });
      }

      res.json({ success: true, submittedAt: submission.submittedAt });
    } catch (error) {
      next(error);
    }
  });
}
