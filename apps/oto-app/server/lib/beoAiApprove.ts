import { isWeekendDate } from "@shared/beoExtras";
import { beoReviewState } from "./beoReviewState";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import {
  beoBarPlans,
  beoEntertainmentItems,
  beoEntertainmentSelections,
  beoEventBilling,
  beoKitchenPlans,
  beoPackageSnapshots,
  beoPackageSnapshotItems,
  beoPartyHostAssignments,
  beoSetMenuSelections,
  beoSetupPlans,
  beoTimelineStepWords,
  birthdayPackageTemplates,
  coreEvents,
  departments,
  employees,
  entertainmentPackageTemplates,
} from "@shared/schema";
import { adultsLinesRepeatKids, allergiesMerged, CHOICE_FROM_CHAT, codedLineNameOf, foodNameFor, foodNamesFor, foodOptionNamed, setMenuOptionOf, sharedFoodLabel, tillItemOf, type BeoAiApproveBody, type BeoAiHeld, type BeoAiStepKey, type BeoAiTillItem, type BeoAiSetMenuChoices, type BeoAiSetMenuItem } from "@shared/beoAiFill";
import { ACTIVITY_NOTE_MAX } from "@shared/beoActivityPeople";
import { beoClockOf } from "@shared/beoClock";
import { buildBeoProgramme, programmeMomentRows, programmeWordKeys } from "@shared/beoProgramme";
import { momentOfKey, sameMomentOf, SAME_MOMENT_KEYS } from "@shared/beoSameMoment";
import { programmeSourceOf } from "./beoProgrammeRead";
import { adultsCopiesOf, adultsModeOf, adultsSetCopiesUncoded, foldDishName } from "@shared/kitchenAdults";
import { keepPaidBeoLines, type BeoPaidLineKept } from "@shared/beoPaidLines";
import { depositWordsOf, type DepositSaveReason } from "@shared/partyDeposit";
import { mergePartyExtras, partyExtrasOf, PARTY_EXTRAS_MAX, type BeoPartyExtra } from "@shared/beoPartyExtras";
import { isTillPartyEventType } from "@shared/tillBilling";
import type { db as appDb } from "../db";
import { normalizeThaiPhone, validatePhoneInput } from "../phone-utils";
import type { ActivityLogInput } from "../storage";
import { loadBeoCatalogue, type BeoCatalogue } from "./beoCatalogueFill";
import { tillItemsForFill } from "./beoFillTillMenu";
import type { TillMenuItem } from "@shared/tillMenu";
import { applyPackageSnapshot, type DbExecutor } from "./packageSnapshot";
import { CUSTOM_PARTY_BUILT_AT_POS, customPartyHasAdmission } from "../directory/customPartyLines";
import { decideDepositSave, expectedDepositOf, lowersDeliberately, noDepositDay, type GatewayFloor } from "./depositSaveGuard";
import { currentDeposit, writePartyDeposit, type PartyDeposit } from "./partyDeposit";
import { resolveSetMenuLines, type SetMenuChoice } from "./setMenuResolve";
import { menusWithAdultsMode } from "./beoAdultsMode";

/**
 * "APPROVE AND CREATE" (SCRUM-815): the BEO the AI Fill proposed from the
 * conversation, as the reviewer left it, written at once.
 *
 * Nothing is written before this: the fill only proposes. Here, in ONE
 * transaction under the kitchen plan's own lock (the lock every BEO writer
 * takes), every section the reviewed BEO speaks to is written the way the
 * BEO's own routes write it:
 *   - the event's counts, times and child's name, and its date only where
 *     the reviewer ticked the one the confirmation names (SCRUM-814); Final
 *     Message to Parent (the ruling message) only while the BEO's is empty;
 *     lines the catalogue lacks that the reviewer kept, added to Special
 *     Requests; SCRUM-1031: on a party the till settles, the expected extra
 *     guests and the socks arrangement (information only, never the till's);
 *   - the package, applied as the package module applies it
 *     (`applyPackageSnapshot`), with the add-on quantities bought;
 *   - the kitchen plan: the set menu and its choices (the lines the parent
 *     link would write, and the selection recorded as received), the extra
 *     dishes, the cake. On a set menu whose choices are already recorded as
 *     received (the family's parent link, or an earlier approval), a group the
 *     review leaves unchosen keeps its choice and the family's link keeps
 *     working; a new set menu resets the link, as Reset Selections does;
 *   - the bar plan's lines; the entertainment selections, from the
 *     entertainment menu at its prices;
 *   - requested deposits remain billing's deposit-required amount. A chat claim
 *     of paid money is informational and never writes a received deposit;
 *   - SCRUM-827, the rest of the BEO in the same pass (`body.details`): the
 *     event's title, booking name, location, special requests, activities
 *     and decoration; the setup plan's ready-by, who and tasks; the POS box's
 *     name, notes and line items (Party Details); the kitchen plan's Kitchen
 *     Notes (SCRUM-1030); the party host, the entertainment host and
 *     the setup's who, where the reviewer ticked a person of the park. A
 *     text field is written as the reviewer left it; tasks and line items
 *     are added to what the BEO holds, never replacing it;
 *   - SCRUM-1099 (BEO redesign story G): the programme — every show an
 *     activity at its time (one the park's list lacks marked "Outside
 *     company", never charged), the chat's own moments as activities, its
 *     words on a moment the BEO makes where that moment has none
 *     (`writeProgramme`), never a typed timeline row; the allergies added to
 *     the party's Allergies box; the adults' food as the chat says it;
 *   - one `beo_ai_fill` activity row naming the sources and the catalogue
 *     items matched (never the chat's words).
 * A section the reviewed BEO says nothing about is left as it is; one it
 * speaks to is replaced (the review said which). Prices are the catalogue's:
 * the chat's own prices are shown beside them in the review and never
 * written over them; SCRUM-946: a dish or drink line beyond the set menu is an
 * EXTRA, written with the price the review shows for each item (the chat's),
 * which is what the till charges it at. Every id is checked again against the park's catalogue:
 * one it does not hold refuses the whole approval, and nothing is written.
 *
 * D1: paid claims from chat are reported as not written while the other
 * approved fields save. Existing gateway and legacy receipts remain unchanged.
 */

/**
 * SCRUM-926: the catalogue's name a dish line is written as: the option the
 * review showed (`option`, written only when it is one of the code's names),
 * else the one the chat's words name; with neither (a page from before this
 * rule, or a code whose options nobody chose), the name the options share
 * ("Fried rice"), never the first option. Null when the names share nothing:
 * the line keeps its own words and its code. Always a catalogue name, so the
 * activity row never holds the chat's words.
 */
export function catalogueNameOf(names: string[], line: { itemName: string; option?: string }): string | null {
  return foodOptionNamed(names, line.option) ?? foodNameFor(names, line.itemName) ?? sharedFoodLabel(names);
}

/**
 * SCRUM-1170 (SCRUM-843's words, back with the typed deposit): why "Approve and create" left
 * the party's deposit as it was stored, in the words its result reads after "Not written: the
 * deposit — ". The approval follows the Save's rule (server/lib/depositSaveGuard.ts): a deposit
 * that moved since the review was read stays; so does one the approval would lower below what
 * was paid by payment link or at the POS, or lower with nobody to ask; and at a park where the
 * POS takes deposits nothing typed changes it.
 */
export function depositNotApprovedWords(reason: DepositSaveReason, staysThb: number, paidThb = 0): string {
  const stays = depositWordsOf(staysThb);
  switch (reason) {
    case "moved":
      return `it changed while this review was open (now ${stays})`;
    case "unconfirmed":
      return `it was not lowered (it stays ${stays}): this page is out of date. Reload it, then run AI Fill again`;
    case "gateway":
      return `${depositWordsOf(paidThb)} of it was paid by payment link or at the POS, so the approval does not lower it below that (it stays ${stays})`;
    case "pos":
      return `this park's POS takes deposits, so nothing is typed here (it stays ${stays}): take the deposit at the POS`;
    default:
      return `it was not lowered (it stays ${stays}): the till could not be asked what was paid. Try again in a moment`;
  }
}

export interface ApproveEvent {
  id: string;
  tenantId: string;
  branchId: string | null;
  title: string;
}

/**
 * SCRUM-827 review: what the approval could not write, and why, so the review
 * can say so instead of dropping it in silence. The timeline holds a step as
 * minutes from the party's start (`beo_timeline_items.offset_from_start_minutes`):
 * a party with no start time yet has no place for the chat's timed steps.
 */
export interface NotWritten {
  /**
   * Before SCRUM-1099: the chat's timed steps on a party with no start time. Never set now: a step
   * is an activity of the programme (a clock time of its own) or words on a moment (D22, D23).
   */
  timeline?: { reason: "no_start_time"; message: string; steps: Array<{ time: string; label: string }> };
  /**
   * SCRUM-1099 (D27, D29): a chat time for an activity the BEO holds at another time, which the
   * person did not take: offered, never applied silently. The held time stays.
   */
  times?: Array<{ name: string; chat: string; held: string }>;
  /**
   * SCRUM-1099 (D23): words for a moment that already holds other words of a manager's: kept as
   * they are (never overwritten), by the moment's key.
   */
  stepWords?: Array<{ key: string; reason: "held" }>;
  /**
   * SCRUM-843: the received deposit the approval carried was not written; the
   * deposit as it stays, and why, in the words the review's result reads after
   * "Not written: the deposit — ".
   */
  deposit?: { reason: DepositSaveReason | "chat_claim"; message: string; amountThb: number; date: string | null };
  /**
   * SCRUM-1200 (CUSTOM_PARTY_CONTRACT D6.3): on a Custom Party built at the POS, the parts of the
   * review its lines own (the package, a programme a till line carries, the counts of kids and
   * adults), left as the till wrote them, with the words the BEO's own package routes refuse with.
   */
  customParty?: { reason: "custom_party_built_at_pos"; message: string; parts: string[] };
}

export type ApproveOutcome =
  /** `paidLinesKept`: SCRUM-1002 ruling 3, the billed and paid lines the review would have lowered, kept as stored. */
  | { ok: true; written: Record<string, number | boolean>; notWritten: NotWritten; paidLinesKept: BeoPaidLineKept[] }
  | { ok: false; status: 400 | 409; message: string };

type KitchenLine = Record<string, unknown> & { source?: string };

const asLines = (v: unknown): KitchenLine[] => (Array.isArray(v) ? (v as KitchenLine[]) : []);
/** A review changes only the named dishes; unrelated manual lines keep their identity and edits. */
function mergeReviewedLines(current: KitchenLine[], proposed: KitchenLine[]): KitchenLine[] {
  const result = [...current];
  const used = new Set<number>();
  const reserved = new Set(proposed.map(l => l.confirmationLineKey).filter(Boolean));
  for (const line of proposed) {
    const key = line.confirmationLineKey;
    let at = key ? result.findIndex(held => held.confirmationLineKey === key && held.source !== "set_menu") : -1;
    if (at < 0) {
      const candidates = key ? current : result;
      at = candidates.findIndex((held, i) => (!key || !used.has(i)) && held.source !== "set_menu" && !reserved.has(held.confirmationLineKey)
        && (!key || !held.confirmationLineKey || String(held.confirmationLineKey).split("-")[0] !== String(key).split("-")[0])
        && fold(held.itemName) === fold(line.itemName) && fold(held.productCode) === fold(line.productCode)
        && (held.audience ?? "everyone") === (line.audience ?? "everyone"));
    }
    if (at < 0) result.push({ ...line, chargeApproved: true });
    else {
      used.add(at);
      result[at] = { ...result[at], ...line, id: result[at]!.id, chargeApproved: result[at]!.chargeApproved === true };
    }
  }
  return result;
}

const asCollection = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h! * 60 + m!;
};
/**
 * SCRUM-927: a WhatsApp number's stored columns, by the app's own phone rule
 * (server/phone-utils.ts): the international form (a Thai number without its
 * +66 takes it) and whether it parsed; one the rule cannot read keeps no
 * international form and says why, as an event saved with such a number does.
 */
export function whatsappColumnsOf(raw: string): Pick<typeof coreEvents.$inferInsert, "whatsappPhoneE164" | "whatsappParseValid" | "whatsappParseError"> {
  const checked = validatePhoneInput(raw);
  if (!checked.valid) return { whatsappPhoneE164: null, whatsappParseValid: false, whatsappParseError: checked.error ?? "The number could not be read" };
  return { whatsappPhoneE164: normalizeThaiPhone(raw), whatsappParseValid: true, whatsappParseError: null };
}

/**
 * SCRUM-946: the price a dish or drink line is written with, in baht for each item (a BEO line
 * keeps baht; the till charges an EXTRA at it times the quantity, SCRUM-906): the one the review
 * sent, to the satang; none (0, as the form's own new line) when it sent none.
 */
const priceOf = (l: { price?: number }): number => (typeof l.price === "number" && Number.isFinite(l.price) && l.price > 0 ? Math.round(l.price * 100) / 100 : 0);
/** The same words, case and spacing aside (SCRUM-827: a task, a line item or a step the BEO already holds). */
const fold = (s: unknown) => (typeof s === "string" ? s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ") : "");

/** SCRUM-827: the people the reviewer ticked, as the park group's roster holds them; null names what is not there. */
type TeamRow = { kind: "employee" | "department"; id: string; label: string };
type ApprovedTeam = NonNullable<NonNullable<BeoAiApproveBody["details"]>["team"]>;
async function checkTeam(db: DbExecutor, tenantId: string, team: ApprovedTeam | undefined): Promise<string | null> {
  const members = Object.values(team ?? {}).filter((m): m is TeamRow => !!m);
  for (const m of members) {
    if (m.kind === "employee") {
      const [row] = await db.select({ id: employees.id }).from(employees)
        .where(and(eq(employees.id, m.id), eq(employees.tenantId, tenantId), eq(employees.employmentState, "ACTIVE")));
      if (!row) return "A team member is not one of this park group's people. Choose them again in the review.";
    } else {
      const [row] = await db.select({ id: departments.id }).from(departments)
        .where(and(eq(departments.id, m.id), eq(departments.tenantId, tenantId), eq(departments.isActive, true)));
      if (!row) return "A department is not one of this park group's. Choose it again in the review.";
    }
  }
  if (team?.partyHost && team.partyHost.kind !== "employee") return "The party host is a person, not a department.";
  if (team?.entertainmentHost && team.entertainmentHost.kind !== "employee") return "The entertainment host is a person, not a department.";
  return null;
}

type ChoiceGroup = Extract<BeoAiSetMenuItem, { type: "choice_group" }>;

/** SCRUM-958: a choice group of the set menu the approval writes, by its id. */
function setMenuGroupOf(body: BeoAiApproveBody, catalogue: BeoCatalogue, itemId: string): ChoiceGroup | undefined {
  const menu = body.setMenu ? catalogue.setMenus.find((m) => m.id === body.setMenu!.templateId) : undefined;
  return menu?.items.find((i): i is ChoiceGroup => i.id === itemId && i.type === "choice_group");
}

/**
 * SCRUM-958 — THE ADULTS' SET LINE OF A SET-MENU DISH. "Chicken fried rice for
 * the adults" is the set menu's Fried rice for the adults, not the kids' choice
 * and not a charged EXTRA: the line the adults' own menu holds when staff turn
 * "Different for adults" on and change that dish there (shared/kitchenAdults.ts,
 * SCRUM-829), which is the line the set menu resolves for the group and option
 * (`resolveSetMenuLines`, the parent link's and the approval's own shape: SET,
 * its group's id, "(Fried rice)" as its mark, no price), as the adults' copy
 * (`adultsCopiesOf`'s id). The chat's note on the dish rides on it. Null when
 * the line names no group of the set menu written, or no option of it.
 *
 * SCRUM-970 (the staging proof, threads A and B: the till's party page and
 * Edit form said "Chicken · adults · not on the till menu" while the review
 * showed "Fried rice (Chicken) (CF-43)"): the line carries the till code the
 * set menu gives that option — the option's own, else its group's — which is
 * the code the till reads for the kids' line of the same dish (app migration
 * 0050 takes it from the set menu, the kids' line holding none; the adults'
 * own list is read by the line's own code alone). The till then names it as
 * it names the kids' line and the slip prints it; it stays a SET line, never
 * charged. A copy of the kids' line carries none, as the kids' line carries
 * none (`adultsSetCopiesUncoded`).
 */
function adultsSetLineOf(body: BeoAiApproveBody, catalogue: BeoCatalogue, l: BeoAiApproveBody["menuLines"][number]): KitchenLine | null {
  if (!l.setMenuItemId || l.menu !== "adults" || !body.setMenu) return null;
  const group = setMenuGroupOf(body, catalogue, l.setMenuItemId);
  const option = group ? setMenuOptionOf(group, l.option ?? null, l.productCode) : null;
  if (!group || !option) return null;
  const menu = catalogue.setMenus.find((m) => m.id === body.setMenu!.templateId)!;
  const [line] = adultsCopiesOf(resolveSetMenuLines(menu.items, [{ groupId: group.id, chosenOptions: [option] }]).filter((r) => r.groupId === group.id));
  if (!line) return null;
  const code = group.optionProductCodes[option]?.trim() || group.productCode?.trim() || null;
  const notes = l.notes?.trim();
  return { ...line, ...(notes ? { notes: [line.notes, notes].filter(Boolean).join(" · ") } : {}), ...(code ? { productCode: code } : {}) };
}

/** Why the reviewed BEO cannot be written as it is, in one line; null when it can. */
export function refuseApproval(
  body: BeoAiApproveBody,
  catalogue: BeoCatalogue,
  current: { startTime: string | null; endTime: string | null },
  /**
   * SCRUM-944: the till's menu as read now, for a code no set menu has: null when it could not
   * be read (such a code cannot be checked, so it is not written), undefined when not asked.
   */
  till?: BeoAiTillItem[] | null,
): string | null {
  if (body.package) {
    const pkg = catalogue.packages.find((p) => p.id === body.package!.templateId);
    if (!pkg) return "The package is not one this park sells. Choose it again in the review.";
    for (const a of body.package.addOns) {
      if (!pkg.lines.some((l) => l.id === a.lineId && !l.included)) return "An add-on is not one of the package's add-ons. Choose it again in the review.";
    }
  }
  if (body.setMenu) {
    const menu = catalogue.setMenus.find((m) => m.id === body.setMenu!.templateId);
    if (!menu) return "The set menu is not one of this park group's set menus. Choose it again in the review.";
    for (const c of body.setMenu.choices) {
      const group = menu.items.find((i) => i.id === c.itemId && i.type === "choice_group") as Extract<BeoAiSetMenuItem, { type: "choice_group" }> | undefined;
      if (!group) return "A set-menu choice is not one of the set menu's choices. Choose it again in the review.";
      if (c.options.some((o) => !group.options.includes(o))) return `"${group.label}" has no such option. Choose it again in the review.`;
      if (!group.allowMultiple && c.options.length > 1) return `"${group.label}" takes one choice.`;
    }
    if (new Set(body.setMenu.choices.map((c) => c.itemId)).size !== body.setMenu.choices.length) return "A set-menu choice is given twice.";
  }
  // SCRUM-958: an adults' SET line names a choice group of the set menu this approval writes, and
  // one of its options.
  for (const l of body.menuLines) {
    if (!l.setMenuItemId) continue;
    if (l.menu !== "adults") return "A set-menu line is the adults' only. Open the review again.";
    if (!adultsSetLineOf(body, catalogue, l)) {
      const group = setMenuGroupOf(body, catalogue, l.setMenuItemId);
      return group
        ? `Choose the adults' option of "${group.label}" in the review.`
        : "An adults' set-menu line is not one of the set menu's dishes. Open the review again.";
    }
  }
  // SCRUM-958 (the lane's reviews): the set menu gives the adults one dish of a group of one
  // choice, as it gives the kids; two such SET lines would leave one dish uncharged.
  const adultsSetGroups = body.menuLines.flatMap((l) => (l.setMenuItemId && l.menu === "adults" ? [l.setMenuItemId] : []));
  for (const id of new Set(adultsSetGroups)) {
    const group = setMenuGroupOf(body, catalogue, id);
    if (group && !group.allowMultiple && adultsSetGroups.filter((g) => g === id).length > 1) {
      return `The set menu gives the adults one "${group.label}": keep one of its options in the review.`;
    }
  }
  const codes = new Set(catalogue.food.map((f) => f.code.toUpperCase()));
  const offMenus = body.menuLines.filter((l) => l.productCode && !codes.has(l.productCode.toUpperCase()));
  if (offMenus.length > 0) {
    // SCRUM-944: a code the till sells is a dish of the party's too, checked against the till's menu again.
    if (till === undefined) return "A menu line names a product code the set menus do not have.";
    if (till === null) return "The till's menu could not be read just now to check a dish's till code. Try Approve and create again in a moment.";
    if (offMenus.some((l) => !tillItemOf({ till }, l.productCode))) return "A menu line names a till code the till's menu does not have. Open the review again.";
  }
  if (body.entertainment.some((e) => e.templateId && !catalogue.entertainment.some((t) => t.id === e.templateId))) {
    return "An entertainment line is not on this park group's entertainment menu. Choose it again in the review.";
  }
  const start = body.event.startTime ?? current.startTime;
  const end = body.event.endTime ?? current.endTime;
  if (start && end && /^\d{1,2}:\d{2}/.test(start) && /^\d{1,2}:\d{2}/.test(end) && minutes(end.slice(0, 5)) <= minutes(start.slice(0, 5))) {
    return "End time must be after start time";
  }
  return null;
}

/**
 * The sections the BEO already holds that an approval would replace, as the
 * review names them before anything is pressed.
 */
export async function sectionsHeld(db: DbExecutor, eventId: string): Promise<string[]> {
  const held: string[] = [];
  const [snapshot] = await db.select({ id: beoPackageSnapshots.id }).from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, eventId));
  if (snapshot) held.push("package");
  const [plan] = await db.select({ menus: beoKitchenPlans.menus, setMenuTemplateId: beoKitchenPlans.setMenuTemplateId })
    .from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const menus = asCollection(plan?.menus);
  if (plan && (plan.setMenuTemplateId || asLines(menus.kids).length > 0 || asLines(menus.adults).length > 0)) held.push("kitchen plan");
  const [bar] = await db.select({ items: beoBarPlans.items }).from(beoBarPlans).where(eq(beoBarPlans.eventId, eventId));
  if (asLines(bar?.items).length > 0) held.push("bar plan");
  const [ent] = await db.select({ id: beoEntertainmentSelections.id }).from(beoEntertainmentSelections).where(eq(beoEntertainmentSelections.eventId, eventId)).limit(1);
  if (ent) held.push("entertainment");
  const [billing] = await db
    .select({ paid: beoEventBilling.depositPaidAmount, required: beoEventBilling.depositAmount, addOns: beoEventBilling.addOns })
    .from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
  const prepayment = Number(asCollection(asCollection(billing?.addOns).partyDetails).prepaymentReceived) || 0;
  // SCRUM-843: and the event's own Prepayment, where a deposit paid through the chat lands on a
  // party the BEO was never saved on (no billing row): the party's one deposit, wherever it is kept.
  const one = (await depositHeld(db, eventId)).amountThb;
  if ((billing?.paid ?? 0) > 0 || (billing?.required ?? 0) > 0 || prepayment > 0 || one > 0) held.push("deposit");
  return held;
}

/**
 * SCRUM-843: the party's one deposit (SCRUM-813) as the app reads it now, in
 * the order every reader reads it (`currentDeposit`): what a review is read
 * with. This read is informational; paid claims never authorize receipt writes.
 */
export async function depositHeld(db: DbExecutor, eventId: string): Promise<PartyDeposit> {
  const [billing] = await db
    .select({
      depositPaid: beoEventBilling.depositPaid,
      depositPaidAmount: beoEventBilling.depositPaidAmount,
      depositPaidAt: beoEventBilling.depositPaidAt,
      addOns: beoEventBilling.addOns,
    })
    .from(beoEventBilling).where(eq(beoEventBilling.eventId, eventId));
  const [event] = await db
    .select({ prepaymentAmount: coreEvents.prepaymentAmount, prepaymentDate: coreEvents.prepaymentDate })
    .from(coreEvents).where(eq(coreEvents.id, eventId));
  return noDepositDay(currentDeposit(billing, event));
}

/** The set-menu choices recorded as received (the parent link, or an earlier approval); null while none are. */
export async function parentSelectionOf(db: DbExecutor, eventId: string): Promise<BeoAiSetMenuChoices | null> {
  const [sel] = await db
    .select({ templateId: beoSetMenuSelections.templateId, isSubmitted: beoSetMenuSelections.isSubmitted, selections: beoSetMenuSelections.selections })
    .from(beoSetMenuSelections)
    .where(eq(beoSetMenuSelections.eventId, eventId));
  if (!sel?.isSubmitted) return null;
  return { templateId: sel.templateId, choices: storedChoices(sel.selections).map((s) => ({ itemId: s.groupId, options: s.chosenOptions })) };
}

/**
 * A selection row's choices, as the parent link stores them; an entry off its shape is left out.
 * SCRUM-927: a choice an approval recorded from the chat keeps its mark (`recordedFrom`).
 */
function storedChoices(raw: unknown): Array<SetMenuChoice & { recordedFrom?: typeof CHOICE_FROM_CHAT }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s) => {
    const entry = asCollection(s);
    const options = Array.isArray(entry.chosenOptions) ? entry.chosenOptions.filter((o): o is string => typeof o === "string") : [];
    const mark = entry.recordedFrom === CHOICE_FROM_CHAT ? { recordedFrom: CHOICE_FROM_CHAT as typeof CHOICE_FROM_CHAT } : {};
    return typeof entry.groupId === "string" && options.length > 0 ? [{ groupId: entry.groupId, chosenOptions: options, ...mark }] : [];
  });
}

/**
 * SCRUM-1099 (BEO redesign story G; D8, D23, D27, D28): what the BEO holds where the approval now
 * writes, for the review to show beside the chat's: the programme's activities with their times,
 * the words on its moments by key, and the Allergies box.
 */
export async function programmeHeldOf(db: DbExecutor, eventId: string): Promise<BeoAiHeld> {
  const acts = await db
    .select({ name: beoEntertainmentItems.customName, time: beoEntertainmentItems.startTime, outsideCompany: beoEntertainmentItems.outsideCompany })
    .from(beoEntertainmentItems)
    .where(eq(beoEntertainmentItems.eventId, eventId))
    .orderBy(beoEntertainmentItems.sortOrder);
  const words = await db
    .select({ key: beoTimelineStepWords.sourceKey, words: beoTimelineStepWords.words })
    .from(beoTimelineStepWords)
    .where(eq(beoTimelineStepWords.eventId, eventId));
  const [event] = await db
    .select({ allergies: coreEvents.allergiesNotes, beoStepsDoneAt: coreEvents.beoStepsDoneAt })
    .from(coreEvents)
    .where(eq(coreEvents.id, eventId));
  const [plan] = await db.select({ menus: beoKitchenPlans.menus }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, eventId));
  const stepWords: BeoAiHeld["stepWords"] = {};
  for (const w of words) {
    if ((SAME_MOMENT_KEYS as readonly string[]).includes(w.key) && w.words.trim()) stepWords[w.key as BeoAiStepKey] = w.words.trim();
  }
  return {
    activities: acts.flatMap((a) => (a.name?.trim() ? [{ name: a.name.trim(), time: beoClockOf(a.time)?.time ?? null, outsideCompany: a.outsideCompany }] : [])),
    stepWords,
    allergies: event?.allergies?.trim() ? event.allergies.trim() : null,
    // The adults' food as its readers read it (a party with no row is an older one's reading).
    adultsMode: adultsModeOf(plan?.menus, event ? { beoStepsDoneAt: event.beoStepsDoneAt ?? null } : undefined),
  };
}

/** Words joined onto words a moment already gets in the same approval, each once, at most a row's 500 characters. */
function joinedWords(held: string | undefined, add: string): string {
  const next = !held ? add : fold(held).includes(fold(add)) ? held : `${held}, ${add}`;
  return next.length <= ACTIVITY_NOTE_MAX ? next : `${next.slice(0, ACTIVITY_NOTE_MAX - 1).trimEnd()}…`;
}

/** One activity the approval writes. */
interface ProgrammeEntry {
  name: string;
  time: string | null;
  note: string | null;
  outsideCompany: boolean;
  moveTime: boolean;
  /** A show of the park's list; a show it does not have (an outside company's); a moment of the chat's own. */
  kind: "show" | "outside" | "typed" | "moment";
}

/**
 * SCRUM-1099 (BEO redesign story G, G3; BUILD_PLAN 2.5, 2.2; D22, D23, D27, D28) — THE PROGRAMME,
 * WRITTEN BY THE APPROVAL, in its transaction, after every field it writes:
 *   - every show approved is an activity of the programme at the time the chat gives it (SCRUM-904's
 *     act, kept): a show of the park's list beside its line on the POS bill; a show the list does not
 *     have marked "Outside company", with its note, and never charged (D28; it was Special Requests
 *     text, "entertainment and price unresolved");
 *   - each moment of the chat's own that no field holds (a piñata at 13:30) is an activity at its time,
 *     with no price and no people (D22); one that names a moment the BEO makes at its minute ("Birthday
 *     cake" at the cake's 16:00) is that moment's words instead (D3's guard, its default), never a
 *     second row; a step of a review opened before story G is read the same way: no typed timeline
 *     row is written any more;
 *   - an activity the BEO holds by the same name is not added again (a second approval adds nothing):
 *     one with no time takes the chat's; one at another time keeps its own unless the person took the
 *     chat's (`moveTime`), and the answer says so (`notWritten.times`): offered, never applied silently
 *     (D27, D29); an outside company's mark and a note are added where it has none;
 *   - the chat's words on a moment the BEO makes go to `beo_timeline_step_words` only where that moment
 *     has none: a manager's words are never overwritten (`notWritten.stepWords`). A moment the party
 *     does not make yet (a cake with no type) keeps its words for when it does.
 * Never an activity's people (SCRUM-1032's, the team's to choose).
 */
async function writeProgramme(
  tx: DbExecutor,
  ctx: {
    event: ApproveEvent;
    body: BeoAiApproveBody;
    catalogue: BeoCatalogue;
    now: Date;
    userId: string | null;
    written: Record<string, number | boolean>;
    notWritten: NotWritten;
  },
): Promise<void> {
  const { event, body, catalogue, written, notWritten } = ctx;
  const details = body.details;
  const entries: ProgrammeEntry[] = [];
  for (const e of body.entertainment) {
    const moveTime = e.moveTime === true;
    if (e.templateId) {
      const name = catalogue.entertainment.find((t) => t.id === e.templateId)?.name ?? e.name;
      entries.push({ name, time: e.time ?? null, note: null, outsideCompany: false, moveTime, kind: "show" });
    } else {
      const note = e.notes?.trim() ? (e.notes.trim().length <= ACTIVITY_NOTE_MAX ? e.notes.trim() : `${e.notes.trim().slice(0, ACTIVITY_NOTE_MAX - 1).trimEnd()}…`) : null;
      // SCRUM-1170: a show the park's list lacks is an activity typed on the party; it is marked
      // "Outside company" only when the review says an outside company runs it (the text said so).
      // A review of before sends the mark for every such show, so it writes what it always wrote.
      entries.push({ name: e.name, time: e.time ?? null, note, outsideCompany: e.outsideCompany === true, moveTime, kind: e.outsideCompany === true ? "outside" : "typed" });
    }
  }
  // SCRUM-1127: an activity's note (the rest of a long name the chat gave) is its activity's note.
  for (const a of details?.programmeActivities ?? []) entries.push({ name: a.name, time: a.time, note: a.note?.trim() || null, outsideCompany: false, moveTime: a.moveTime === true, kind: "moment" });
  for (const s of details?.timeline ?? []) entries.push({ name: s.label, time: s.time, note: null, outsideCompany: false, moveTime: false, kind: "moment" });
  const words = new Map<string, string>();
  for (const w of details?.stepWords ?? []) words.set(w.key, joinedWords(words.get(w.key), w.words));
  if (entries.length === 0 && words.size === 0) return;

  // The moments the BEO makes as the programme reads them now, this approval's own times included.
  const list = buildBeoProgramme(await programmeSourceOf(tx, event.id));
  const moments = programmeMomentRows(list);
  const wordKeys = programmeWordKeys(list);
  const counts = { shows: 0, outside: 0, typed: 0, moments: 0, asWords: 0, moved: 0 };
  const bump = (kind: ProgrammeEntry["kind"]) => {
    if (kind === "show") counts.shows += 1;
    else if (kind === "outside") counts.outside += 1;
    else if (kind === "typed") counts.typed += 1;
    else counts.moments += 1;
  };
  const acts = await tx
    .select({
      id: beoEntertainmentItems.id,
      customName: beoEntertainmentItems.customName,
      startTime: beoEntertainmentItems.startTime,
      outsideCompany: beoEntertainmentItems.outsideCompany,
      notes: beoEntertainmentItems.notes,
      sortOrder: beoEntertainmentItems.sortOrder,
    })
    .from(beoEntertainmentItems)
    .where(eq(beoEntertainmentItems.eventId, event.id));
  let order = acts.reduce((most, a) => Math.max(most, a.sortOrder + 1), 0);
  const offered: NonNullable<NotWritten["times"]> = [];
  for (const entry of entries) {
    const held = acts.find((a) => fold(a.customName) === fold(entry.name));
    if (!held && entry.kind === "moment") {
      // SCRUM-1127: an activity's name and note are the words the chat gave whole ("Birthday cake with
      // the family's song"): the moment they name is found by both, as by the name before it was short.
      const whole = entry.note ? `${entry.name} ${entry.note}` : entry.name;
      const same = sameMomentOf(whole, beoClockOf(entry.time)?.minute ?? null, moments);
      if (same && momentOfKey(same.key)) {
        words.set(same.key, joinedWords(words.get(same.key), whole));
        counts.asWords += 1;
        continue;
      }
    }
    if (held) {
      const change: Partial<typeof beoEntertainmentItems.$inferInsert> = {};
      const heldTime = beoClockOf(held.startTime)?.time ?? null;
      if (entry.time && heldTime === null) change.startTime = entry.time;
      else if (entry.time && heldTime !== entry.time) {
        if (entry.moveTime) {
          change.startTime = entry.time;
          counts.moved += 1;
        } else {
          offered.push({ name: held.customName ?? entry.name, chat: entry.time, held: heldTime! });
        }
      }
      if (entry.outsideCompany && !held.outsideCompany) change.outsideCompany = true;
      if (entry.note && !held.notes?.trim()) change.notes = entry.note;
      if (Object.keys(change).length > 0) {
        await tx.update(beoEntertainmentItems).set({ ...change, updatedAt: ctx.now }).where(eq(beoEntertainmentItems.id, held.id));
        Object.assign(held, change);
        bump(entry.kind);
      }
      continue;
    }
    const [row] = await tx
      .insert(beoEntertainmentItems)
      .values({
        eventId: event.id,
        tenantId: event.tenantId,
        customName: entry.name,
        startTime: entry.time,
        notes: entry.note,
        outsideCompany: entry.outsideCompany,
        sortOrder: order++,
      })
      .returning({ id: beoEntertainmentItems.id, sortOrder: beoEntertainmentItems.sortOrder });
    acts.push({ id: row!.id, customName: entry.name, startTime: entry.time, outsideCompany: entry.outsideCompany, notes: entry.note, sortOrder: row!.sortOrder });
    bump(entry.kind);
  }
  if (counts.shows > 0) written.entertainmentActs = counts.shows;
  if (counts.outside > 0) written.outsideShows = counts.outside;
  if (counts.typed > 0) written.typedShows = counts.typed;
  if (counts.moments > 0) written.activities = counts.moments;
  if (counts.asWords > 0) written.activitiesAsWords = counts.asWords;
  if (counts.moved > 0) written.timesMoved = counts.moved;
  if (offered.length > 0) notWritten.times = offered;

  if (words.size > 0) {
    const heldWords = await tx
      .select({ key: beoTimelineStepWords.sourceKey, words: beoTimelineStepWords.words })
      .from(beoTimelineStepWords)
      .where(eq(beoTimelineStepWords.eventId, event.id));
    const kept: NonNullable<NotWritten["stepWords"]> = [];
    let set = 0;
    for (const [key, said] of words) {
      if (!wordKeys.has(key) && !(SAME_MOMENT_KEYS as readonly string[]).includes(key)) continue;
      const held = heldWords.find((w) => w.key === key);
      if (held?.words.trim()) {
        if (fold(held.words) !== fold(said)) kept.push({ key, reason: "held" });
        continue;
      }
      await tx
        .insert(beoTimelineStepWords)
        .values({ eventId: event.id, sourceKey: key, words: said, updatedByUserId: ctx.userId })
        .onConflictDoNothing({ target: [beoTimelineStepWords.eventId, beoTimelineStepWords.sourceKey] });
      set += 1;
    }
    if (set > 0) written.stepWords = set;
    if (kept.length > 0) notWritten.stepWords = kept;
  }
}

export async function approveBeoAiFill(
  db: typeof appDb,
  input: {
    event: ApproveEvent;
    userId: string | null;
    body: BeoAiApproveBody;
    now: Date;
    recordActivity: (entry: ActivityLogInput, executor: DbExecutor) => Promise<unknown>;
    /**
     * SCRUM-843, for a typed deposit (SCRUM-1170): what the family paid by payment link or at the
     * POS for this party, as the platform holds it. Asked only when the approval would lower the
     * stored deposit, and before the event's row is held; with nobody to ask, it is not lowered.
     */
    gatewayFloor?: () => Promise<GatewayFloor>;
    /**
     * SCRUM-1170: whether "The POS takes deposits here" is on at the party's park (SCRUM-1137).
     * Off (every park's default): a deposit the reviewed text says was paid is written as the
     * party's typed deposit. On: nothing is typed, and the answer says the POS takes it.
     */
    posTakesDeposits?: () => Promise<boolean>;
    /**
     * SCRUM-944: the party's park's till menu (held a minute), or null when it cannot be read:
     * asked only when a line carries a till code, to check it and to name the line by the till.
     */
    tillMenu?: () => Promise<TillMenuItem[] | null>;
    /**
     * SCRUM-1002 ruling 3: each BEO line's paid count, as the till holds it (server/lib/beoPaidLinesRead.ts),
     * asked only when the approval writes the kitchen or the bar's lines; none known, nothing is held.
     */
    paidLines?: () => Promise<ReadonlyMap<string, number> | null>;
  },
): Promise<ApproveOutcome> {
  const { event, body } = input;
  const catalogue = await loadBeoCatalogue(db, { tenantId: event.tenantId, branchId: event.branchId });
  // SCRUM-944: the till's menu, when a line carries a code (asked before anything is held).
  const tillItems = input.tillMenu && body.menuLines.some(l => l.productCode) ? await input.tillMenu() : undefined;
  const till: BeoAiTillItem[] | null | undefined = tillItems ? tillItemsForFill(tillItems) : tillItems;
  // SCRUM-1002 ruling 3, as on the BEO's Save: the till's paid counts, read before anything is held. A
  // billed and paid line the review would lower below its paid count stays as stored; the rest is written.
  // SCRUM-1099: the adults' mode may empty the adults' list (Same as kids, No adults' food) too.
  const writesLines = !!body.setMenu || body.menuLines.length > 0 || !!body.cake || !!body.service?.kidsFoodTime || !!body.service?.adultsFoodTime || !!body.adultsMode;
  const paid: ReadonlyMap<string, number> | null = writesLines && input.paidLines ? await input.paidLines() : new Map();
  const paidLinesKept: BeoPaidLineKept[] = [];
  const [current] = await db
    .select({ startTime: coreEvents.startTime, endTime: coreEvents.endTime })
    .from(coreEvents)
    .where(and(eq(coreEvents.id, event.id), eq(coreEvents.tenantId, event.tenantId)));
  const refused = refuseApproval(body, catalogue, { startTime: current?.startTime ?? null, endTime: current?.endTime ?? null }, till);
  if (refused) return { ok: false, status: 400, message: refused };
  // SCRUM-827: the people ticked for the team are the park group's, checked again here.
  const teamRefused = await checkTeam(db, event.tenantId, body.details?.team);
  if (teamRefused) return { ok: false, status: 400, message: teamRefused };

  // D1: a chat's payment claim (`body.deposit.paid`) is informational and writes no receipt.
  // SCRUM-1170: a deposit the reviewer approved as TYPED (`body.typedDeposit`) is a manager's
  // typed deposit, written where the park types its deposits and decided as a Save's is. What
  // was paid by link or at the POS is asked only for a deliberate lowering, before the row is held.
  const typedSaid = body.typedDeposit ? noDepositDay({ amountThb: body.typedDeposit.amountThb, date: body.typedDeposit.date }) : null;
  const typedHere = typedSaid ? !(input.posTakesDeposits ? await input.posTakesDeposits() : false) : false;
  const depositExpected = expectedDepositOf(body.expectedDeposit);
  const depositFloor: GatewayFloor | undefined =
    typedSaid && typedHere && input.gatewayFloor && lowersDeliberately(await depositHeld(db, event.id), typedSaid, depositExpected)
      ? await input.gatewayFloor()
      : undefined;
  const food = new Map(catalogue.food.map((f) => [f.code.toUpperCase(), f]));
  /**
   * SCRUM-944: a line's till code and the name it is written by. A code the set menus have: the
   * option the review showed when the party's set menu shares the code among options (SCRUM-926,
   * never the first), else the till's own name when the till sells it, else the set menu's. A
   * code only the till has: the till's name. No code: the line's own words.
   */
  const codedLine = (l: BeoAiApproveBody["menuLines"][number], setMenuId: string | null): { code: string | null; name: string | null } => {
    const matched = l.productCode ? food.get(l.productCode.toUpperCase()) : undefined;
    const onTill = till ? tillItemOf({ till }, l.productCode) : undefined;
    if (matched) {
      const names = foodNamesFor(catalogue, matched.code, setMenuId);
      return { code: onTill?.code ?? matched.code, name: codedLineNameOf(names, onTill, catalogueNameOf(names, l)) };
    }
    return onTill ? { code: onTill.code, name: onTill.name } : { code: null, name: null };
  };
  /**
   * SCRUM-946: a line's price of its own (the chat's, or one staff entered): the price it is
   * written with, unless that is the till's price for the booked day, which the saved coded line uses.
   */
  const ownPriceOf = (line: BeoAiApproveBody["menuLines"][number], partyDay: string | null): number => {
    const price = priceOf(line);
    const item = tillItems?.find(item => item.code.trim().toUpperCase() === line.productCode?.toUpperCase());
    const dayPrice = isWeekendDate(partyDay) ? item?.priceWeekendSatang : item?.priceSatang;
    return dayPrice === Math.round(price * 100) ? 0 : price;
  };
  const written: Record<string, number | boolean> = {};
  const notWritten: NotWritten = {};
  const matches: Array<Record<string, unknown>> = [];

  const incomingExtras: BeoPartyExtra[] = (body.extras ?? []).map((x) => ({
      id: `px_${randomUUID()}`,
      ...(x.confirmationLineKey ? { confirmationLineKey: x.confirmationLineKey } : {}),
      label: x.name,
      qty: x.quantity,
      unitPrice: x.unitPrice === null ? null : Math.round(x.unitPrice * 100),
      total: Math.round(x.total * 100),
      ...(x.note ? { notes: x.note } : {}),
    }));

  const accepted = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${event.id}))`);
    // SCRUM-843: the event's row is held from here to the commit, as the platform's gateway fact
    // and the BEO's Save hold it. A paid chat claim below only reads this receipt and leaves it unchanged.
    const [ev] = await tx.select().from(coreEvents).where(and(eq(coreEvents.id, event.id), eq(coreEvents.tenantId, event.tenantId))).for("update");
    const destinations = new Map<string, string>();
    const savedState = await beoReviewState(tx, event.id, true, destinations);
    for (const l of body.menuLines) {
      if (!l.confirmationLineKey) continue;
      const destination = l.menu === "bar" ? "bar/" + (l.audience ?? "everyone") : l.menu;
      const previous = destinations.get(l.confirmationLineKey);
      if (previous && previous !== destination) return "changedDestination" as const;
      destinations.set(l.confirmationLineKey, destination);
    }
    if (body.expectedState ? savedState.version !== body.expectedState : savedState.lines.length > 0) return false;

    if (incomingExtras.length) {
      const [billing] = await tx.select({ addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, event.id));
      const held = partyExtrasOf(billing?.addOns);
      if (mergePartyExtras(held, incomingExtras).lines.length > PARTY_EXTRAS_MAX) return "tooManyExtras" as const;
    }

    // SCRUM-1200 (D6.3): a Custom Party's lines were built at the POS and change there only. The
    // review writes no package over them and no programme a till line carries; it says so instead.
    const [heldSnapshot] = await tx.select({ customParty: beoPackageSnapshots.customParty }).from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, event.id));
    const builtAtPos = !!heldSnapshot?.customParty;
    // SCRUM-1218: a Custom Party booked with no admission lines has counts of its own, as a fixed package's.
    const countsAreTillLines = builtAtPos && customPartyHasAdmission(heldSnapshot?.customParty);
    const keptForTill = (part: string) => {
      const held = notWritten.customParty ?? { reason: "custom_party_built_at_pos" as const, message: CUSTOM_PARTY_BUILT_AT_POS, parts: [] };
      if (!held.parts.includes(part)) held.parts.push(part);
      notWritten.customParty = held;
    };

    // The event's own fields. SCRUM-904: the age the child turns and the family's WhatsApp number
    // too, the number as the BEO's own Save writes it (the raw text the form shows).
    const eventUpdates: Partial<typeof coreEvents.$inferInsert> = {};
    for (const key of ["childName", "numChildren", "numAdults", "startTime", "endTime", "eventDate", "kidTurningAge", "whatsappPhoneRaw"] as const) {
      const v = body.event[key];
      // SCRUM-1200 (D3.3): a Custom Party's kids and adults are its admission lines; they change at the POS.
      if (countsAreTillLines && (key === "numChildren" || key === "numAdults") && v !== undefined && v !== ev?.[key]) {
        keptForTill("the counts of kids and adults");
        continue;
      }
      if (v !== undefined) (eventUpdates as Record<string, unknown>)[key] = v;
    }
    // SCRUM-927: another WhatsApp number is written with its stored international form too, so
    // the links that use it reach the new number.
    if (body.event.whatsappPhoneRaw !== undefined) Object.assign(eventUpdates, whatsappColumnsOf(body.event.whatsappPhoneRaw));
    // SCRUM-1031: the expected extra guests and the socks arrangement, as the reviewer left them, on
    // the party's own four columns (information for the BEO and its print: nothing goes to the till,
    // the quote or a price), on a party the till settles only, as the editor holds them. The note
    // goes with "Other / Custom" alone, as the editor's Socks field keeps it; "Other / Custom" sent
    // with no note keeps the party's own.
    if (isTillPartyEventType(ev?.eventType)) {
      for (const key of ["expectedExtraKids", "expectedExtraAdults"] as const) {
        if (body.event[key] !== undefined) eventUpdates[key] = body.event[key];
      }
      const socks = body.event.socksArrangement;
      if (socks !== undefined) {
        eventUpdates.socksArrangement = socks;
        if (socks !== "other") eventUpdates.socksNote = null;
        else if (body.event.socksNote !== undefined) eventUpdates.socksNote = body.event.socksNote;
      }
    }
    if (body.event.internalStaffNotes && !(ev?.internalStaffNotes ?? "").trim()) {
      eventUpdates.internalStaffNotes = body.event.internalStaffNotes;
    }
    // SCRUM-827: the rest of the event's own fields, as the reviewer left them.
    const details = body.details;
    for (const key of ["title", "bookingName", "locationText", "activities", "decoration"] as const) {
      const v = details?.[key];
      if (v !== undefined) (eventUpdates as Record<string, unknown>)[key] = v;
    }
    const requests = details?.specialRequests !== undefined ? details.specialRequests : (ev?.specialRequests ?? "").trim();
    if (details?.specialRequests !== undefined) eventUpdates.specialRequests = requests;
    // SCRUM-1099 (D28): a show the park's list does not have is no longer Special Requests text
    // ("entertainment and price unresolved"): it is an activity of the programme marked "Outside
    // company", written below with its time and note. The other lines the catalogue lacks stay here.
    if (body.otherLines.length > 0) {
      const add = body.otherLines.filter((l) => !requests.includes(l));
      if (add.length > 0) eventUpdates.specialRequests = [requests, ...add].filter(Boolean).join("\n");
      written.otherLines = add.length;
    }
    // SCRUM-1099 (D8): the allergies go to the party's one Allergies box, added under what it holds
    // (merged, never replaced; a line it holds already, "Allergy:" or case aside, is not added twice).
    if (details?.allergies !== undefined) {
      const merged = allergiesMerged(ev?.allergiesNotes ?? null, details.allergies);
      if (merged !== (ev?.allergiesNotes ?? "").trim()) {
        eventUpdates.allergiesNotes = merged;
        written.allergies = true;
      }
    }
    if (Object.keys(eventUpdates).length > 0) {
      await tx.update(coreEvents)
        .set({ ...eventUpdates, updatedAt: input.now, updatedByUserId: input.userId })
        .where(and(eq(coreEvents.id, event.id), eq(coreEvents.tenantId, event.tenantId)));
      written.event = true;
      if (eventUpdates.eventDate) written.eventDate = true;
    }

    // The package, with the add-ons bought. SCRUM-1200 (D6.3): never over a Custom Party's lines.
    if (body.package && builtAtPos) keptForTill("the package");
    else if (body.package) {
      const [template] = await tx.select().from(birthdayPackageTemplates)
        .where(and(eq(birthdayPackageTemplates.id, body.package.templateId), eq(birthdayPackageTemplates.tenantId, event.tenantId)));
      const quantities = new Map(body.package.addOns.map((a) => [a.lineId, a.quantity]));
      const [held] = await tx.select().from(beoPackageSnapshots).where(eq(beoPackageSnapshots.eventId, event.id));
      if (held?.templateId === template!.id) {
        for (const [lineId, qty] of quantities) {
          await tx.update(beoPackageSnapshotItems).set({ qty }).where(and(
            eq(beoPackageSnapshotItems.snapshotId, held.id), eq(beoPackageSnapshotItems.sourceTemplateLineItemId, lineId),
          ));
        }
      } else {
        await applyPackageSnapshot(tx, { eventId: event.id, template: template!, quantities });
      }
      written.package = true;
      written.addOns = body.package.addOns.filter((a) => a.quantity > 0).length;
      matches.push({ kind: "package", id: template!.id, name: template!.name });
      const pkg = catalogue.packages.find((p) => p.id === template!.id)!;
      for (const a of body.package.addOns) {
        const line = pkg.lines.find((l) => l.id === a.lineId)!;
        matches.push({ kind: "addOn", id: line.id, name: line.label, quantity: a.quantity });
      }
    }

    // The kitchen plan: the set menu and its choices, the extra dishes, the cake.
    // SCRUM-904: and when the kids' and the adults' food is served.
    const kitchenLines = body.menuLines.filter((l) => l.menu !== "bar");
    const service = body.service ?? {};
    if (body.setMenu || kitchenLines.length > 0 || body.cake || service.kidsFoodTime || service.adultsFoodTime || body.adultsMode) {
      const [plan] = await tx.select().from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, event.id));
      const menus = asCollection(plan?.menus);
      let kids = asLines(menus.kids);
      let adults = asLines(menus.adults);
      const setMenuEnabled = body.setMenu ? true : (plan?.setMenuEnabled ?? false);
      const setMenuTemplateId = body.setMenu ? body.setMenu.templateId : (plan?.setMenuTemplateId ?? null);
      if (body.setMenu) {
        const menu = catalogue.setMenus.find((m) => m.id === body.setMenu!.templateId)!;
        // SCRUM-927: marked as read from the chat, so the Kitchen Plan does not call them a parent's.
        const approved = body.setMenu.choices.map((c) => ({ groupId: c.itemId, chosenOptions: c.options, recordedFrom: CHOICE_FROM_CHAT }));
        const [had] = await tx
          .select({ id: beoSetMenuSelections.id, templateId: beoSetMenuSelections.templateId, isSubmitted: beoSetMenuSelections.isSubmitted, selections: beoSetMenuSelections.selections })
          .from(beoSetMenuSelections)
          .where(eq(beoSetMenuSelections.eventId, event.id));
        const sameMenu = had?.templateId === menu.id;
        // On a set menu whose choices are already recorded as received, a group
        // the review leaves unchosen keeps its recorded choice.
        const kept = sameMenu && had?.isSubmitted ? storedChoices(had.selections).filter((s) => !approved.some((a) => a.groupId === s.groupId)) : [];
        const selections = [...kept, ...approved];
        // The set menu's lines: what it always includes, and every group's choice.
        // SCRUM-904: the chat's note on a dish chosen rides on that dish's line.
        const resolved = resolveSetMenuLines(menu.items, selections).map((line) => {
          const said = body.setMenu!.choices.find((c) => c.itemId === line.groupId && c.notes && c.options.includes(line.itemName));
          return said ? { ...line, notes: [line.notes, said.notes!.trim()].filter(Boolean).join(" · ") } : line;
        });
        kids = [...resolved, ...kids.filter((l) => l.source !== "set_menu")];
        // SCRUM-1097 (D6): the set menu is the kids' menu. The adults' own list keeps its set-menu dishes
        // (they are theirs, never the kids' copied), except those of a set menu this approval replaces.
        if (plan?.setMenuTemplateId !== menu.id) {
          const groups = new Set(menu.items.map((item) => item.id));
          adults = adults.filter((l) => l.source !== "set_menu" || groups.has(String(l.groupId ?? "")));
        }
        written.setMenu = true;
        written.choices = approved.length;
        if (kept.length > 0) written.parentChoicesKept = kept.length;
        matches.push({ kind: "setMenu", id: menu.id, name: menu.name });
        for (const c of body.setMenu.choices) {
          const group = menu.items.find((i) => i.id === c.itemId) as Extract<BeoAiSetMenuItem, { type: "choice_group" }>;
          for (const option of c.options) {
            matches.push({ kind: "choice", itemId: c.itemId, option, code: group.optionProductCodes[option] ?? group.productCode ?? null });
          }
        }
        if (approved.length > 0) {
          // The choices are recorded as received, as the parent link records them
          // (the link the family holds keeps working on the same set menu);
          // Reset Selections opens the link again for the family.
          const values = { templateId: menu.id, isSubmitted: true, submittedAt: input.now, selections, updatedAt: input.now };
          if (had && sameMenu) await tx.update(beoSetMenuSelections).set(values).where(eq(beoSetMenuSelections.id, had.id));
          else if (had) await tx.update(beoSetMenuSelections).set({ ...values, token: randomBytes(24).toString("hex") }).where(eq(beoSetMenuSelections.id, had.id));
          else await tx.insert(beoSetMenuSelections).values({ eventId: event.id, token: randomBytes(24).toString("hex"), ...values });
        } else if (had && !sameMenu) {
          // Another set menu and no choices yet: the link starts again for it, as Reset Selections does.
          await tx
            .update(beoSetMenuSelections)
            .set({ templateId: menu.id, isSubmitted: false, submittedAt: null, selections: null, token: randomBytes(24).toString("hex"), updatedAt: input.now })
            .where(eq(beoSetMenuSelections.id, had.id));
          written.selectionReset = true;
        }
      }
      const lineOf = (l: BeoAiApproveBody["menuLines"][number]): KitchenLine => {
        // SCRUM-926: the option the review showed when options share one code (never the first).
        // SCRUM-946: among the names the party's own set menu gives the code.
        const coded = codedLine(l, setMenuTemplateId);
        if (coded.code) matches.push({ kind: "menu", code: coded.code, name: coded.name });
        return {
          id: `ai_${randomUUID()}`,
          ...(l.confirmationLineKey ? { confirmationLineKey: l.confirmationLineKey } : {}),
          itemName: coded.name ?? l.itemName,
          quantity: l.quantity,
          // SCRUM-944: the till's code is the line's own product code, as a line picked from the
          // till's menu holds it (SCRUM-905), never in its note; a line no menu codes says so.
          notes: [coded.code ? null : "Not in the menu", l.notes?.trim() || null].filter(Boolean).join(" · "),
          included: false,
          // SCRUM-946: an EXTRA, at the price the review shows for each item (the chat's, or the
          // till's weekday price as the picker writes it), else none.
          price: priceOf(l),
          ...(setMenuEnabled ? { source: "additional" } : {}),
          ...(coded.code ? { productCode: coded.code } : {}),
        };
      };
      const kidsSaid = kitchenLines.filter((l) => l.menu === "kids");
      // SCRUM-958: the adults' SET lines of set-menu dishes are not EXTRAs (written below).
      const adultsSaidLines = kitchenLines.filter((l) => l.menu === "adults" && !l.setMenuItemId);
      const kidsExtra = kidsSaid.map(lineOf);
      const adultsExtra = adultsSaidLines.map(lineOf);
      if (kidsExtra.length > 0) kids = mergeReviewedLines(kids, kidsExtra);
      // SCRUM-958: an adults' SET line of the group and option the kids' set menu already holds is
      // the kids' menu repeated (folded, as SCRUM-829's mirror); any other is the adults' own.
      const adultsSet = kitchenLines.flatMap((l) => {
        const line = l.setMenuItemId ? adultsSetLineOf(body, catalogue, l) : null;
        return line ? [line] : [];
      });
      const adultsSetOwn = adultsSet.filter(
        (a) => !kids.some((k) => k.source === "set_menu" && k.groupId === a.groupId && fold(k.itemName) === fold(a.itemName)),
      );
      for (const a of adultsSetOwn) {
        const group = setMenuGroupOf(body, catalogue, String(a.groupId));
        matches.push({ kind: "adultsChoice", itemId: a.groupId, option: a.itemName, code: group?.optionProductCodes[String(a.itemName)] ?? group?.productCode ?? null });
      }

      // SCRUM-829: the adults eat the kids' menu unless the chat said otherwise. The review's
      // "adults" lines are everything the adults eat beyond the set menu (the prompts ask for
      // the whole of it when it differs), so they are the adults' own list and the BEO opens
      // with "Different for adults" on; with none, the switch stays as the BEO holds it,
      // recorded as its readers resolve it (shared/kitchenAdults.ts). SCRUM-1097 (D6): the kids'
      // set menu is no longer copied into the adults' own list; the adults' set-menu dishes are
      // the ones the chat names for them (below). "Adults" lines that only name the kids' dishes again (a model told
      // "the adults eat the same" still marking them, as the free-text fill did) are the kids'
      // list in other words: they are not the adults' own, and the switch stays as the BEO holds it.
      // SCRUM-946: decided line by line, never by the dish names alone (`adultsLinesRepeatKids`):
      // compared by names, an extra order of a dish the set menu already has ("3 more Margherita
      // pizzas for the adults", one the chat prices) read as the kids' menu repeated and was
      // dropped while the review showed it. A line is the kids' dish repeated only at 1, the
      // adults' headcount or that kids' line's count, with no price of its own (the till's price
      // a coded line opens with is not one) and no word asking for more; and, as SCRUM-829 has it,
      // only when with the set menu's copies they name the kids' whole list and nothing else.
      const adultsCount = body.event.numAdults ?? ev?.numAdults ?? null;
      const adultsRepeat = adultsLinesRepeatKids(
        kids,
        adultsSaidLines.map((l, i) => ({
          itemName: typeof adultsExtra[i]?.itemName === "string" ? (adultsExtra[i]!.itemName as string) : l.itemName,
          quantity: l.quantity,
          price: ownPriceOf(l, body.event.eventDate ?? ev.eventDate),
          said: [l.itemName, l.notes].filter(Boolean).join(" "),
        })),
        adultsCount,
      );
      const adultsSaid = adultsExtra.length > 0 && !adultsRepeat;
      // SCRUM-958: an adults' SET line of their own makes the adults' menu theirs, as staff turning
      // "Different for adults" on to change that dish do.
      // SCRUM-1099 (D6): the adults' food the chat says (or the reviewer chose) decides the switch
      // where the review's own lines do not: "Own menu" turns it on; "Same as kids" and "No adults'
      // food" turn it off (a billed and paid line stays, below, as on the BEO's Save). Not said, the
      // switch stays as the BEO holds it, as before.
      const modeAsked = body.adultsMode;
      const adultsOwn =
        adultsSaid ||
        adultsSetOwn.length > 0 ||
        modeAsked === "own" ||
        (modeAsked === undefined && adultsModeOf(menus, { beoStepsDoneAt: ev?.beoStepsDoneAt ?? null }) === "own");
      // What was written, counted as written: an adults' line folded into the kids' menu is not.
      // SCRUM-978 (SCRUM-968 point 4): the same rule whether "Different for adults" was on or off
      // before the fill (or another line of theirs makes their menu their own): adults' lines that
      // only repeat the kids' menu are never written as charged EXTRAs. The set menu's dish is on the
      // adults' own menu as its SET line (the copy of the kids' set menu, below), not charged; a dish
      // ordered on top ("3 more Margherita pizzas for the adults", one the chat prices) is no repeat
      // and stays an EXTRA, as before.
      const adultsWritten = adultsOwn && !adultsRepeat ? adultsSaidLines : [];
      // SCRUM-978 (the lane's review): that rule is the set menu's. A repeat of a kids' line that is
      // no set-menu dish (the kids' own extra: "nuggets for the adults, the same as the kids") is on
      // the adults' own menu as the copy of that kids' line (same name, code and price); it is never
      // dropped, and never said to come "from the set menu".
      const repeatNames = adultsOwn && adultsRepeat
        ? adultsSaidLines.map((l, i) => foldDishName(typeof adultsExtra[i]?.itemName === "string" ? adultsExtra[i]!.itemName : l.itemName))
        : [];
      // SCRUM-1132 (the owner's ruling of 3 December: "print according to right quantity in right
      // sections"): the POS no longer reads such a copy and the kids' line as one dish; each list's line
      // is cooked and charged for its own count. So the copy is the adults' own line of the dish, in the
      // count the review gave the adults' line (what the person approved for them), never the kids'
      // count, and one for each dish the review named.
      const repeatCounts = new Map<string, number>();
      repeatNames.forEach((name, i) => {
        if (!repeatCounts.has(name)) repeatCounts.set(name, adultsSaidLines[i]!.quantity);
      });
      const inAdultsCount = <T extends KitchenLine>(lines: T[]): T[] => {
        const seen = new Set<string>();
        return lines.flatMap((line) => {
          const name = foldDishName(line.itemName);
          if (seen.has(name)) return [];
          seen.add(name);
          const quantity = repeatCounts.get(name);
          return [quantity === undefined ? line : { ...line, quantity }];
        });
      };
      const kidsSetDish = (name: string) => kids.some((k) => k.source === "set_menu" && foldDishName(k.itemName) === name);
      const kidsLineRepeats = repeatNames.filter((name) => !kidsSetDish(name));
      const kidsLineCopies = inAdultsCount(adultsCopiesOf(
        kids.filter((k) => k.source !== "set_menu" && kidsLineRepeats.includes(foldDishName(k.itemName))
          && !adults.some((a) => a.source !== "set_menu" && foldDishName(a.itemName) === foldDishName(k.itemName))),
      ));
      // SCRUM-1097 (D6): a repeat of a kids' set-menu dish ("Margherita for the adults too") is the
      // adults' set-menu line of that dish, the kids' line's twin: the dish the chat named, never the
      // kids' whole set menu (which SCRUM-829 copied in and so covered it); SCRUM-1132: in the adults' count.
      const setRepeatCopies = inAdultsCount(adultsCopiesOf(kids.filter((k) => k.source === "set_menu" && repeatNames.includes(foldDishName(k.itemName)))));
      written.kitchenLines = kidsExtra.length + adultsWritten.length + adultsSetOwn.length;
      written.freeKitchenLines = [...kidsSaid, ...adultsWritten].filter((l) => !l.productCode).length;
      // SCRUM-958 (the proof read 3 for 4 coded lines): every line written with a till code, a code a
      // set menu names too among them.
      const tillCoded = [...kidsExtra, ...(adultsOwn && !adultsRepeat ? adultsExtra : [])].filter((l) => typeof l.productCode === "string").length;
      if (tillCoded > 0) written.tillLines = tillCoded;
      if (adultsSetOwn.length > 0) written.adultsSetLines = adultsSetOwn.length;
      // SCRUM-958: and the lines the review showed folded before it (`adultsFolded`, a count).
      // SCRUM-978: a repeat of a kids' line that is no set-menu dish is said apart (`adultsKidsLinesCopied`).
      const folded = adultsExtra.length - adultsWritten.length - kidsLineRepeats.length + (adultsSet.length - adultsSetOwn.length) + (body.adultsFolded ?? 0);
      if (folded > 0) {
        written.adultsLinesFolded = folded;
        if (adultsOwn) written.adultsMenuOwn = true;
      }
      // Said for the lines copied; one whose dish the adults' own menu already holds changes nothing.
      const copiedNames = new Set(kidsLineCopies.map((l) => foldDishName(l.itemName)));
      const copiedRepeats = kidsLineRepeats.filter((name) => copiedNames.has(name)).length;
      if (copiedRepeats > 0) written.adultsKidsLinesCopied = copiedRepeats;
      if (!adultsOwn) {
        adults = [];
      } else {
        if (adultsExtra.length > 0 && !adultsRepeat) adults = mergeReviewedLines(adults, adultsExtra);
        if (kidsLineCopies.length > 0) adults = [...adults, ...kidsLineCopies];
        if (adultsSet.length > 0 || setRepeatCopies.length > 0) {
          // SCRUM-1097 (D6): the adults' set-menu dishes are the ones the chat names for them, one per
          // group, in place of the adults' own line of that group (SCRUM-958: both choices stand); the
          // kids' set menu is never copied in. A dish the kids' set menu holds too is written as the
          // kids' line's twin, with no till code of its own (SCRUM-970), and the review's words ("the
          // adults' menu has it from the set menu") hold; SCRUM-1132: the POS reads it as the adults'
          // own line of the dish, with the code the set menu gives it (app migration 0068).
          const named = adultsSetCopiesUncoded(kids, [...adultsSet, ...setRepeatCopies.filter((c) => !adultsSet.some((a) => a.groupId === c.groupId))]);
          const groups = new Set(named.map((l) => String(l.groupId ?? "")));
          adults = [
            ...adults.filter((l) => l.source === "set_menu" && !groups.has(String(l.groupId ?? ""))),
            ...named,
            ...adults.filter((l) => l.source !== "set_menu"),
          ];
        }
      }
      // SCRUM-904: the food's times, and whether the cake comes with the package and its price, where the menus keep them.
      const nextMenus = {
        ...menus,
        kids,
        adults,
        adultsDiffer: adultsOwn,
        // SCRUM-1099 (D6): the mode asked, stored beside the switch (`menusWithAdultsMode` keeps the
        // two agreeing: the switch on is Own whatever was asked). Not asked: the stored one stays.
        ...(modeAsked ? { adultsMode: modeAsked } : {}),
        ...(service.kidsFoodTime ? { kidsFoodTime: service.kidsFoodTime } : {}),
        ...(service.adultsFoodTime ? { adultsFoodTime: service.adultsFoodTime } : {}),
        ...(body.cake?.included !== undefined ? { cakeIncluded: body.cake.included } : {}),
        // SCRUM-946: a cake the review writes without a word of the package, on a plan that never
        // said, is not ticked "In the package" (the form reads a missing key as INCL): the review
        // showed it unticked. A plan that holds staff's own tick keeps it.
        ...(body.cake && body.cake.included === undefined && body.cake.mode !== "NONE" && typeof menus.cakeIncluded !== "boolean" ? { cakeIncluded: false } : {}),
        ...(body.cake?.price !== undefined ? { cakePrice: body.cake.price } : {}),
      };
      // SCRUM-1002 ruling 3: a billed and paid line the review lowers below its paid count stays as stored.
      const held = keepPaidBeoLines({ menus: plan?.menus, barItems: undefined }, { menus: nextMenus }, paid);
      if (held.kept.length > 0) {
        written.kitchenLines = Math.max(0, Number(written.kitchenLines || 0) - held.kept.length);
        paidLinesKept.push(...held.kept);
        kids = asLines(held.menus?.kids);
        adults = asLines(held.menus?.adults);
      }
      const values = {
        setMenuEnabled,
        setMenuTemplateId,
        // SCRUM-1093 (M5): the adults' mode stored beside the switch, agreeing with it.
        menus: await menusWithAdultsMode(tx, event.id, held.kept.length > 0 ? { ...nextMenus, ...held.menus, kids, adults } : nextMenus, plan?.menus),
        simplifiedMenus: { kids, adults },
        // SCRUM-787: a cake whose type the chat does not say keeps the BEO's own type.
        ...(body.cake ? { ...(body.cake.mode ? { cakeMode: body.cake.mode } : {}), cakeNotes: body.cake.notes, cakeTime: body.cake.time } : {}),
        // SCRUM-904: how many cakes, only where the chat says so.
        ...(body.cake?.quantity !== undefined ? { cakeQuantity: body.cake.quantity } : {}),
        updatedAt: input.now,
      };
      if (plan) await tx.update(beoKitchenPlans).set(values).where(eq(beoKitchenPlans.id, plan.id));
      else await tx.insert(beoKitchenPlans).values({ eventId: event.id, ...values });
      if (body.cake) written.cake = true;
      if (service.kidsFoodTime || service.adultsFoodTime) written.foodTimes = true;
      if (modeAsked) written.adultsMode = true;
    }
    // SCRUM-1030: the Kitchen Notes, as the reviewer left them (the BEO keeps its own when none is
    // sent), on the kitchen plan's own field, which the Day-of view and the BEO's Save edit too.
    if (details?.kitchenNotes !== undefined) {
      const [plan] = await tx.select({ id: beoKitchenPlans.id }).from(beoKitchenPlans).where(eq(beoKitchenPlans.eventId, event.id));
      if (plan) await tx.update(beoKitchenPlans).set({ kitchenNotes: details.kitchenNotes, updatedAt: input.now }).where(eq(beoKitchenPlans.id, plan.id));
      else await tx.insert(beoKitchenPlans).values({ eventId: event.id, kitchenNotes: details.kitchenNotes });
      written.kitchenNotes = true;
    }

    // The bar plan's lines.
    const barLines = body.menuLines.filter((l) => l.menu === "bar");
    // SCRUM-904: when the bar serves the drinks, alone: the bar's lines stay as they are.
    if (barLines.length === 0 && service.barServiceTime) {
      const [bar] = await tx.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, event.id));
      if (bar) await tx.update(beoBarPlans).set({ serviceTime: service.barServiceTime, updatedAt: input.now }).where(eq(beoBarPlans.id, bar.id));
      else await tx.insert(beoBarPlans).values({ eventId: event.id, items: [], serviceTime: service.barServiceTime });
      written.barServiceTime = true;
    }
    if (barLines.length > 0) {
      const items = barLines.map((l) => {
        const coded = codedLine(l, body.setMenu?.templateId ?? null);
        if (coded.code) matches.push({ kind: "bar", code: coded.code, name: coded.name });
        return {
          id: `ai_${randomUUID()}`,
          ...(l.confirmationLineKey ? { confirmationLineKey: l.confirmationLineKey } : {}),
          itemName: coded.name ?? l.itemName,
          quantity: l.quantity,
          chargeApproved: true,
          // SCRUM-944: the drink's till code on the line itself, as a drink picked from the till's menu.
          notes: l.notes?.trim() || "",
          included: false,
          price: priceOf(l),
          ...(coded.code ? { productCode: coded.code } : {}),
          // SCRUM-1170: whose table the drink is for, as the text's heading says it (absent: for everyone).
          ...(l.audience === "kids" || l.audience === "adults" ? { audience: l.audience } : {}),
        };
      });
      const [bar] = await tx.select().from(beoBarPlans).where(eq(beoBarPlans.eventId, event.id));
      let mergedItems = mergeReviewedLines(asLines(bar?.items), items);
      // SCRUM-1002 ruling 3: as the kitchen's, a billed and paid drink the review lowers stays as stored.
      const heldBar = keepPaidBeoLines({ menus: undefined, barItems: bar?.items }, { barItems: mergedItems }, paid);
      if (heldBar.kept.length > 0) {
        paidLinesKept.push(...heldBar.kept);
        mergedItems = asLines(heldBar.barItems);
      }
      const serviceTime = service.barServiceTime ? { serviceTime: service.barServiceTime } : {};
      if (bar) await tx.update(beoBarPlans).set({ items: mergedItems, ...serviceTime, updatedAt: input.now }).where(eq(beoBarPlans.id, bar.id));
      else await tx.insert(beoBarPlans).values({ eventId: event.id, items: mergedItems, ...serviceTime });
      written.barLines = Math.max(0, items.length - heldBar.kept.length);
      // SCRUM-958: and the drinks written with a till code.
      const barCoded = items.filter((l) => typeof l.productCode === "string").length;
      if (barCoded > 0) written.tillLines = (Number(written.tillLines) || 0) + barCoded;
      if (service.barServiceTime) written.barServiceTime = true;
    }

    // Entertainment, from the entertainment menu at its own prices.
    const approvedEntertainment = body.entertainment.filter((show) => !!show.templateId);
    if (approvedEntertainment.length > 0) {
      const heldShows = await tx.select().from(beoEntertainmentSelections).where(eq(beoEntertainmentSelections.eventId, event.id));
      let sortOrder = 0;
      let showsWritten = 0;
      for (const e of approvedEntertainment) {
        const quantityNote = e.quantity > 1 ? `Quantity ${e.quantity}` : null;
        if (e.templateId) {
          const [t] = await tx.select().from(entertainmentPackageTemplates)
            .where(and(eq(entertainmentPackageTemplates.id, e.templateId), eq(entertainmentPackageTemplates.tenantId, event.tenantId)));
          // SCRUM-1200 (D6.3): a programme a till line carries keeps its price, its basis and its words.
          if (builtAtPos && heldShows.some(row => row.templateId === t!.id && row.posLineId)) {
            keptForTill(t!.name);
            continue;
          }
          showsWritten += 1;
          const held = heldShows.find(row => row.templateId === t!.id);
          const values = {
            eventId: event.id,
            templateId: t!.id,
            templateNameAtApply: t!.name,
            templateUpdatedAtAtApply: t!.updatedAt,
            name: t!.name,
            description: t!.description,
            durationMinutes: t!.durationMinutes,
            // SCRUM-1170: what the show costs on this party in all, when the review gives it (a
            // workshop priced by the child: 14 at 100 is 1,400), else the list's price for one.
            price: e.total !== undefined ? Math.round(e.total * 100) : held?.price ?? t!.defaultPrice,
            billable: t!.billableByDefault,
            notes: [quantityNote, e.notes?.trim() || null].filter(Boolean).join(" · ") || null,
            sortOrder: sortOrder++,
          };
          if (held) await tx.update(beoEntertainmentSelections).set({ ...values, updatedAt: input.now }).where(eq(beoEntertainmentSelections.id, held.id));
          else await tx.insert(beoEntertainmentSelections).values(values);
          matches.push({ kind: "entertainment", id: t!.id, name: t!.name, quantity: e.quantity });
        }
      }
      written.entertainment = showsWritten;
    }

    // SCRUM-827: the setup plan — ready-by, who (a person or a department of the park when
    // ticked, else the words as typed), and the tasks added to the ones the BEO holds.
    const team = details?.team;
    const who = team?.setupResponsible;
    if (
      details?.setupReadyBy !== undefined ||
      details?.setupResponsible !== undefined ||
      details?.setupNotes !== undefined ||
      who ||
      (details?.setupTasks?.length ?? 0) > 0
    ) {
      const [plan] = await tx.select().from(beoSetupPlans).where(eq(beoSetupPlans.eventId, event.id));
      const stored = plan?.setupTasks;
      const was = stored && typeof stored === "object" && !Array.isArray(stored) ? asCollection(stored) : {};
      const held = Array.isArray(stored) ? asLines(stored) : asLines(was.simplifiedTasks);
      const added = (details?.setupTasks ?? [])
        .filter((t) => !held.some((h) => fold(h.itemLabel) === fold(t.itemLabel)))
        .map((t) => ({ id: `task_${randomUUID()}`, itemLabel: t.itemLabel, notes: t.notes ?? "" }));
      const setupTasks = {
        ...was,
        readyBy: details?.setupReadyBy ?? (typeof was.readyBy === "string" ? was.readyBy : ""),
        responsible: who ? who.label : (details?.setupResponsible ?? (typeof was.responsible === "string" ? was.responsible : "")),
        responsibleId: who ? who.id : details?.setupResponsible !== undefined ? null : (was.responsibleId ?? null),
        responsibleType: who ? who.kind : details?.setupResponsible !== undefined ? null : (was.responsibleType ?? null),
        simplifiedTasks: [...held, ...added],
      };
      // SCRUM-904: the setup plan's notes, as the reviewer left them (the BEO keeps its own when none is sent).
      const values = { setupRequired: true, setupTasks, ...(details?.setupNotes !== undefined ? { setupNotes: details.setupNotes } : {}), updatedAt: input.now };
      if (plan) await tx.update(beoSetupPlans).set(values).where(eq(beoSetupPlans.id, plan.id));
      else await tx.insert(beoSetupPlans).values({ eventId: event.id, ...values });
      written.setup = true;
      written.setupTasks = added.length;
    }

    // SCRUM-827: the party host and the entertainment host, where a person of the park was ticked.
    if (team?.partyHost || team?.entertainmentHost) {
      const [host] = await tx.select({ id: beoPartyHostAssignments.id }).from(beoPartyHostAssignments).where(eq(beoPartyHostAssignments.eventId, event.id));
      const values = {
        ...(team.partyHost
          ? { assignedEmployeeId: team.partyHost.id, assignedUserId: null, assignedRoleId: null, assignmentMode: "INDIVIDUAL" as const }
          : {}),
        ...(team.entertainmentHost ? { backupEmployeeId: team.entertainmentHost.id, backupUserId: null } : {}),
        updatedAt: input.now,
      };
      if (host) await tx.update(beoPartyHostAssignments).set(values).where(eq(beoPartyHostAssignments.id, host.id));
      else await tx.insert(beoPartyHostAssignments).values({ eventId: event.id, ...values });
    }
    const teamWritten = Object.entries(team ?? {}).filter(([, m]) => m);
    if (teamWritten.length > 0) {
      written.team = teamWritten.length;
      for (const [field, m] of teamWritten) matches.push({ kind: "team", field, memberKind: m!.kind, id: m!.id });
    }

    // SCRUM-827: the POS box (Party Details): its name and notes as left, its line items added.
    if (details?.posName !== undefined || details?.posNotes !== undefined || (details?.posItems?.length ?? 0) > 0) {
      const [billing] = await tx.select({ id: beoEventBilling.id, addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, event.id));
      const addOns = asCollection(billing?.addOns);
      const pos = asCollection(addOns.partyDetails);
      const heldItems = asLines(pos.items);
      const addedItems = (details?.posItems ?? [])
        .filter((i) => !heldItems.some((h) => fold(h.description) === fold(i.description)))
        // SCRUM-904: the price the chat names for the item, else none (0, as the form's own new line).
        .map((i) => ({ id: `pi_${randomUUID()}`, description: i.description, type: i.type, price: i.price ?? 0, notes: "" }));
      const partyDetails = {
        ...pos,
        ...(details?.posName !== undefined ? { packageName: details.posName } : {}),
        ...(details?.posNotes !== undefined ? { notes: details.posNotes } : {}),
        items: [...heldItems, ...addedItems],
      };
      const values = { addOns: { ...addOns, partyDetails }, updatedAt: input.now };
      if (billing) await tx.update(beoEventBilling).set(values).where(eq(beoEventBilling.id, billing.id));
      else await tx.insert(beoEventBilling).values({ eventId: event.id, ...values });
      written.pos = true;
      written.posItems = addedItems.length;
    }

    // SCRUM-1170: the charges that are no dish, drink or show (entry tickets, a ticket promotion,
    // an extra guest, a table reservation, a cake service fee): the party's own extras, each with
    // its name, count and price, added to those it holds (shared/beoPartyExtras.ts). One the
    // party holds already by the same name and total is not added again.
    if ((body.extras?.length ?? 0) > 0) {
      const [billing] = await tx.select({ id: beoEventBilling.id, addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, event.id));
      const addOns = asCollection(billing?.addOns);
      const held = partyExtrasOf(addOns);
      const merged = mergePartyExtras(held, incomingExtras);
      if (merged.changed > 0) {
        const values = { addOns: { ...addOns, extras: merged.lines }, updatedAt: input.now };
        if (billing) await tx.update(beoEventBilling).set(values).where(eq(beoEventBilling.id, billing.id));
        else await tx.insert(beoEventBilling).values({ eventId: event.id, ...values });
        written.extras = merged.changed;
      }
    }

    // SCRUM-1099 (BEO redesign story G, G3; BUILD_PLAN 2.5 and 2.2; D22, D23, D28): the programme,
    // after every field this approval writes, so the moments the BEO makes stand at their new times.
    // No typed timeline row is written any more (D22): the shows and the chat's own moments are
    // activities of the programme, the chat's words on a moment are that moment's words.
    await writeProgramme(tx, { event, body, catalogue, now: input.now, userId: input.userId, written, notWritten });

    // A requested amount is separate from received money. A crafted paid claim
    // cannot create, increase, lower, redate or normalize any stored receipt.
    if (typedSaid) {
      const [billing] = await tx
        .select({ depositPaid: beoEventBilling.depositPaid, depositPaidAmount: beoEventBilling.depositPaidAmount, depositPaidAt: beoEventBilling.depositPaidAt, addOns: beoEventBilling.addOns })
        .from(beoEventBilling).where(eq(beoEventBilling.eventId, event.id));
      const was = noDepositDay(currentDeposit(billing, ev));
      // The stored amount with no day of the text's own is the stored deposit, day and all.
      const said = typedSaid.date === null && typedSaid.amountThb === was.amountThb ? was : typedSaid;
      // Where the POS takes deposits (`closed`) nothing typed changes the party's deposit.
      const decision = decideDepositSave({ was, said, expected: depositExpected, floor: depositFloor, closed: !typedHere });
      if (decision.note) {
        const kept = decision.note;
        notWritten.deposit = {
          reason: kept.reason,
          message: depositNotApprovedWords(kept.reason, kept.amountThb, depositFloor?.known ? depositFloor.amountThb : 0),
          amountThb: kept.amountThb,
          date: kept.date,
        };
      } else if (decision.write) {
        await writePartyDeposit(tx, { eventId: event.id, deposit: decision.write, now: input.now, userId: input.userId });
        written.deposit = true;
        written.typedDeposit = true;
      }
    } else if (body.deposit) {
      const d = body.deposit;
      if (d.paid) {
        const [billing] = await tx.select({ depositPaid: beoEventBilling.depositPaid,
          depositPaidAmount: beoEventBilling.depositPaidAmount, depositPaidAt: beoEventBilling.depositPaidAt,
          addOns: beoEventBilling.addOns }).from(beoEventBilling).where(eq(beoEventBilling.eventId, event.id));
        const was = currentDeposit(billing, ev);
        notWritten.deposit = { reason: "chat_claim", message: "the chat payment claim is informational and does not record received money. The saved receipt is unchanged; confirm payment through the gateway", amountThb: was.amountThb, date: was.date };
      } else {
        const [billing] = await tx.select({ id: beoEventBilling.id }).from(beoEventBilling).where(eq(beoEventBilling.eventId, event.id));
        const values = { depositRequired: true, depositAmount: d.amount, updatedAt: input.now };
        if (billing) await tx.update(beoEventBilling).set(values).where(eq(beoEventBilling.id, billing.id));
        else await tx.insert(beoEventBilling).values({ eventId: event.id, ...values });
        written.deposit = true;
      }
    }

    await input.recordActivity(
      {
        tenantId: event.tenantId,
        branchId: event.branchId,
        activityType: "beo_ai_fill",
        createdBy: input.userId,
        summaryText: `AI Fill approved for the BEO of "${event.title}"`,
        metadataJson: JSON.stringify({
          eventId: event.id,
          step: "approved",
          source: body.conversationId ? "inbox" : "pasted",
          ...(body.conversationId ? { inboxConversationId: body.conversationId, inboxMessageId: body.messageId ?? null } : {}),
          sources: body.sources,
          matches,
          written,
          // What could not be written, counted: never the chat's words.
          ...(notWritten.timeline || notWritten.deposit || notWritten.times || notWritten.stepWords || notWritten.customParty
            ? {
                notWritten: {
                  ...(notWritten.timeline ? { timeline: { reason: notWritten.timeline.reason, steps: notWritten.timeline.steps.length } } : {}),
                  // SCRUM-843: that the deposit was kept, and why; never an amount.
                  ...(notWritten.deposit ? { deposit: { reason: notWritten.deposit.reason } } : {}),
                  // SCRUM-1099: the times offered and not taken, and the words kept, as counts (never a name or a word).
                  ...(notWritten.times ? { times: notWritten.times.length } : {}),
                  ...(notWritten.stepWords ? { stepWords: notWritten.stepWords.map((w) => w.key) } : {}),
                  // SCRUM-1200 (D6.3): the Custom Party's parts left as the till wrote them, counted.
                  ...(notWritten.customParty ? { customParty: { reason: notWritten.customParty.reason, parts: notWritten.customParty.parts.length } } : {}),
                },
              }
            : {}),
        }),
      },
      tx,
    );
    return true;
  });

  if (accepted === "changedDestination") return { ok: false, status: 409, message: "This confirmation already placed an item at a different table. Open Food & Drinks to check its table before applying it again." };
  if (accepted === "tooManyExtras") return { ok: false, status: 400, message: `A party can hold up to ${PARTY_EXTRAS_MAX} extra charges. Nothing was written.` };
  if (!accepted) return { ok: false, status: 409, message: "This BEO changed after the review opened. Read the chat again to compare the latest saved plan. Nothing was written." };
  return { ok: true, written, notWritten, paidLinesKept };
}
