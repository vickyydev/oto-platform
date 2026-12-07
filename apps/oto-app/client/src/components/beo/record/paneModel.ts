import { beoHostNames, type BeoSupportingHostNames } from "@shared/beoSupportingHosts";
/**
 * SCRUM-1094 (BEO redesign story B, B4 and B5; BUILD_PLAN.md 4.3, 4.6, 2.6, 1.2, D31, D33, R4):
 * WHAT EACH READ-ONLY PART OF THE RECORD SAYS, read from what the server answered.
 *
 * Pure, as recordModel.ts is: every pane of `panes/` draws what these functions answer, so the
 * checks hold the words without a browser and the parts read one way wherever they are shown.
 *
 * Rules kept here:
 *   - the allergy is read only from the read's one value (`allergy`, shared/beoAllergy.ts); with
 *     nothing recorded the words are "No allergy recorded. Ask the family.", never "all clear";
 *   - money is the POS's: the Deposit and Still to pay rows read the same figures as the summary
 *     bar's two cells (`tillFiguresOf`, `partyBillStateOf`); the breakdown is the POS's own
 *     lines; nothing is added up here; the POS not answering is said, never ฿0;
 *   - the app's own invoice rows are read-only, only on a party that has them, "not the bill",
 *     totals never shown (D31 A);
 *   - an older party reads as it was stored: the older boxes (POS name, POS notes, the cake notes
 *     column) are shown read-only where they belong (BUILD_PLAN.md 1.2); its adults' food is
 *     never "not chosen".
 *
 * SCRUM-1116: a state the parts show carries its `tone` (recordTones.ts) beside its words: an
 * allergy recorded red, none recorded amber (never green); a required value not set amber; the
 * family's choices in green, not in yet amber; money paid green, owed or asked amber, no figure
 * grey; a payment link paid green, asked or expired amber, not made red, cancelled grey.
 */
import { adultsModeOf, kitchenLinesOf, type AdultsMode, type KitchenLineLike } from "@shared/kitchenAdults";
import { menusWithAlwaysIncluded } from "@shared/setMenuAlwaysIncluded";
import { NO_ALLERGY_RECORDED, type BeoAllergy, type BeoAllergySource } from "@shared/beoAllergy";
import { beoDishNameOf } from "@shared/beoAdultWaffles";
import { beoQuantityOf } from "@shared/beoQuantity";
import { lineServingTagOf } from "@shared/beoServingTimes";
import { beoExtraChargeOf } from "@shared/beoExtras";
import { beoPackageAllowanceOf } from "@shared/beoPackageLine";
import { partyExtrasOf, partyExtraWords } from "@shared/beoPartyExtras";
import { addOnsBoughtOf } from "@shared/partyPackageTotal";
import { expectedExtraWordsOf, socksWordsOf } from "@shared/beoGuestsSocks";
import { bahtOfSatang, openAdditionalBillsOf, partyBillStateOf, tillFiguresOf, tillProblemOf, type TillBillingReading } from "@shared/tillBilling";
import { depositProblemOf, depositStateWordsOf, posDepositSatangOf, type PartyDepositReading, type PartyDepositRequest } from "@shared/partyDeposit";
import { clockOf, heldDepositSatangOf, lengthOf, partyDayOf, timesOf, type AttentionItem, type BeoRead } from "./recordModel";
import type { RecordTone } from "./recordTones";

// ─── The read, as far as the parts read it ──────────────────────────────────

/** A kitchen or bar line as the plan stores it (only what a part reads). */
export interface PaneLine extends KitchenLineLike {
  price?: number | null;
  groupId?: string | null;
  serviceTime?: unknown;
  serviceGroup?: unknown;
  chargeApproved?: boolean;
}

/** A set menu's item as Settings stores it (only what a part reads). */
interface SetMenuItem {
  id?: unknown;
  type?: unknown;
  label?: unknown;
}

/**
 * `GET /api/events/:eventId/beo` as the parts read it. Every field may be missing on an older
 * party or from an older server; nothing here is ever required.
 */
export interface PaneRead extends BeoRead {
  parentName?: string | null;
  whatsappPhoneRaw?: string | null;
  whatsappPhoneE164?: string | null;
  color?: string | null;
  expectedExtraKids?: number | null;
  expectedExtraAdults?: number | null;
  socksArrangement?: string | null;
  socksNote?: string | null;
  decoration?: string | null;
  /** The older Activities box (D36): shown read-only in Programme, "From older boxes". */
  activities?: string | null;
  /** The older cake notes column: shown read-only in Notes, "From older boxes". */
  cakeNotes?: string | null;
  /** "Requests and notes for the team" (printed). Read only by `notesPaneOf`. */
  specialRequests?: string | null;
  /** "Final message to the family" (not printed). */
  internalStaffNotes?: string | null;
  suppressedTimelineSources?: readonly string[] | null;
  partyHost?: (NonNullable<BeoRead["partyHost"]> & {
    assignedEmployeeName?: string | null;
    resolvedUserName?: string | null;
    assignedRoleName?: string | null;
    backupEmployeeName?: string | null;
    supportingHostNames?: BeoSupportingHostNames;
  }) | null;
  kitchenPlan?: (NonNullable<BeoRead["kitchenPlan"]> & {
    kitchenNotes?: string | null;
    simplifiedMenus?: unknown;
    cakeMode?: string | null;
    cakeTime?: string | null;
    cakeNotes?: string | null;
    cakeQuantity?: number | null;
    setMenuSelectionStatus?: { isSubmitted?: boolean | null; submittedAt?: string | null } | null;
    setMenuTemplate?: { id?: string | null; name?: string | null; items?: unknown } | null;
  }) | null;
  barPlan?: (NonNullable<BeoRead["barPlan"]> & { serviceTime?: string | null; items?: unknown }) | null;
  setupPlan?: (NonNullable<BeoRead["setupPlan"]> & { setupNotes?: string | null }) | null;
  packageSnapshot?: (NonNullable<BeoRead["packageSnapshot"]> & {
    kidsIncluded?: number | null;
    adultsIncluded?: number | null;
    includedSummary?: string | null;
    slipsTime?: string | null;
    items?: ReadonlyArray<{ label?: string | null; included?: boolean | null; billable?: boolean | null; qty?: number | null; unitPrice?: number | null }> | null;
  }) | null;
  /** The older POS details (`beo_event_billing.add_ons.partyDetails`), the deposit merged in by the read. */
  partyDetails?: {
    packageName?: string | null;
    notes?: string | null;
    items?: ReadonlyArray<{ id?: string; description?: string | null; label?: string | null; notes?: string | null }> | null;
  } | null;
  /** The app's own invoice rows (`event_line_items`): older, "not the bill". */
  lineItems?: ReadonlyArray<{ id?: string; name?: string | null; qty?: number | null; unitPriceIncVat?: number | null; isIncluded?: boolean | null }> | null;
  /** The billed shows AI approval wrote (`beo_entertainment_selections`). */
  entertainmentSelections?: ReadonlyArray<{ id?: string; name?: string | null; price?: number | null; billable?: boolean | null }> | null;
  billing?: (NonNullable<BeoRead["billing"]> & { depositRequired?: boolean | null; depositAmount?: number | null; depositPaid?: boolean | null }) | null;
}

// ─── Words ───────────────────────────────────────────────────────────────────

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const blank = (value: unknown): boolean => text(value) === "";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A stored day or moment as "23 Nov" on the park's clock (with its year when it is not `now`'s). */
export function dayWordsOf(value: unknown, now: Date, timeZone = "Asia/Bangkok"): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const v = value.trim();
  let year: number;
  let month: number;
  let day: number;
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (plain) {
    [year, month, day] = [Number(plain[1]), Number(plain[2]), Number(plain[3])];
  } else {
    const at = new Date(v);
    if (Number.isNaN(at.getTime())) return null;
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    [year, month, day] = [get("year"), get("month"), get("day")];
  }
  if (!year || !month || !day) return null;
  const thisYear = Number(new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric" }).format(now));
  const words = `${day} ${MONTHS[month - 1]}`;
  return year === thisYear ? words : `${words} ${year}`;
}

/** A moment as "15:42" on the park's clock; null when it is not a moment. */
export function clockWordsOf(value: unknown, timeZone = "Asia/Bangkok"): string | null {
  if (typeof value !== "string") return null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

const timeZoneOf = (beo: PaneRead): string => text(beo.branch?.timezone) || "Asia/Bangkok";

/** The till's shared words name the till; on the record it is the POS (BUILD_PLAN.md: "the POS" on every screen). */
export const posWordsOf = (words: string): string => words.replace(/\bTill\b/g, "POS").replace(/\btill\b/g, "POS");

/** A read-only row (MINIMAL_BRIEF.md 2.10): the label, the value (or "Not set" in muted), its sub-line. */
export interface ReadRow {
  /** A stable id for the screen and the checks. */
  id: string;
  label: string;
  value: string;
  /** The value is empty: it reads "Not set" / "None" in muted. */
  empty: boolean;
  /** Muted words after the value on its line ("· 6 adults beyond the package"). */
  extra?: string | null;
  sub?: string | null;
  /** The attention dot sits after the label (a key of `attentionOf`). */
  attention: boolean;
  /** A colour shown as a swatch before the value (a studio event's calendar colour, D4). */
  swatch?: string | null;
  /** SCRUM-1116: the value as a chip of this tone: a required value not set is amber ("Not set"). */
  tone?: RecordTone | null;
  /** SCRUM-1116: the value in strong ink (a time, a count). */
  strong?: boolean;
}

const row = (id: string, label: string, value: string | null | undefined, opts: { empty?: string; extra?: string | null; sub?: string | null; attention?: boolean; strong?: boolean } = {}): ReadRow => {
  const has = !blank(value);
  return {
    id,
    label,
    value: has ? String(value).trim() : (opts.empty ?? "Not set"),
    empty: !has,
    extra: has ? (opts.extra ?? null) : null,
    sub: opts.sub ?? null,
    attention: !!opts.attention,
    // A required value that is missing waits on a person.
    tone: !has && opts.attention ? "amber" : null,
    strong: has && !!opts.strong,
  };
};

const attended = (attention: readonly AttentionItem[], ...keys: string[]) => attention.some((item) => keys.includes(item.key));

// ─── 4.6: the allergy line ──────────────────────────────────────────────────

/** Where an allergy line was written, in the words staff know the places by. */
export const ALLERGY_SOURCE_WORDS: Readonly<Record<BeoAllergySource, string>> = {
  allergies: "the Allergies box",
  day_of_dietary_notes: "the Day-of view's Dietary Notes",
  special_requests: "Requests and notes for the team",
};

export interface AllergyLine {
  state: "recorded" | "none_recorded";
  /** "Allergy · One child is allergic to peanuts", each further line under it; or NO_ALLERGY_RECORDED. */
  lines: string[];
  /** While older places still hold an allergy (until story K moves them): where else it was read from. */
  alsoFrom: string | null;
  /** SCRUM-1116: red when recorded; amber when none is (a person asks the family), never green. */
  tone: RecordTone;
}

/**
 * The full allergy line at the top of Food & Drinks (BUILD_PLAN.md 4.6, MINIMAL_BRIEF.md 2.13),
 * read only from the read's one value. Nothing recorded: "No allergy recorded. Ask the family."
 * on amber (SCRUM-1116; grey before it), never green, never "all clear".
 */
export function allergyLineOf(allergy: BeoAllergy | null | undefined): AllergyLine {
  if (!allergy || allergy.state !== "recorded" || !allergy.text || !allergy.text.trim()) {
    return { state: "none_recorded", lines: [NO_ALLERGY_RECORDED], alsoFrom: null, tone: "amber" };
  }
  const lines = allergy.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const [first, ...rest] = lines;
  const elsewhere = [...new Set((allergy.sources ?? []).map((s) => s.source).filter((s) => s !== "allergies"))]
    .map((s) => ALLERGY_SOURCE_WORDS[s])
    .filter(Boolean);
  return {
    state: "recorded",
    lines: [`Allergy · ${first ?? allergy.text.trim()}`, ...rest],
    alsoFrom: elsewhere.length ? `Also read from ${elsewhere.join(" and ")}` : null,
    tone: "red",
  };
}

// ─── B4: Event ──────────────────────────────────────────────────────────────

export interface EventPane {
  /** When, where, guests, package, add-ons (the first group of the board). */
  facts: ReadRow[];
  /** Hosts, family contact, on arrival, the calendar colour (the second group). */
  people: ReadRow[];
  /** "From older boxes": the POS name (D36), when the party holds one. */
  older: ReadRow[];
  /** A studio event's calendar colour (D4), for its swatch. */
  colour: string | null;
}

const hostNameOf = (host: PaneRead["partyHost"]): string | null => {
  if (!host) return null;
  const named = text(host.assignedEmployeeName) || text(host.resolvedUserName);
  if (named) return named;
  const role = text(host.assignedRoleName);
  return role ? `${role} (a role)` : null;
};

export function eventPaneOf(beo: PaneRead, attention: readonly AttentionItem[]): EventPane {
  const birthday = (beo.eventType ?? "birthday") === "birthday";
  const pkg = beo.packageSnapshot ?? null;
  const kids = Number(beo.numChildren) || 0;
  const adults = Number(beo.numAdults) || 0;

  const facts: ReadRow[] = [];
  if (birthday) {
    const age = typeof beo.kidTurningAge === "number" ? `turns ${beo.kidTurningAge}` : "";
    const child = [text(beo.childName), age].filter(Boolean).join(", ");
    facts.push(row("child", "Birthday child", child ? child.charAt(0).toUpperCase() + child.slice(1) : "", { attention: attended(attention, "childName", "kidTurningAge") }));
  }
  const day = partyDayOf(beo.eventDate);
  const times = timesOf(beo.startTime, beo.endTime);
  const length = lengthOf(beo.startTime, beo.endTime);
  const when = [day, times].filter(Boolean).join(", ");
  facts.push(row("when", "When", when ? `${when}${length ? ` (${length})` : ""}` : "", { attention: attended(attention, "eventDate", "startTime"), strong: true }));
  // The typed room first, as the Staff BEO and the calendar preview read it (the Event window writes it).
  const room = text(beo.locationText) || text(beo.location?.name);
  const park = text(beo.branch?.name);
  facts.push(row("where", "Where", room ? [room, park].filter(Boolean).join(", ") : "", { attention: attended(attention, "room"), sub: room ? null : park || null }));

  const beyond: string[] = [];
  if (pkg && typeof pkg.kidsIncluded === "number" && kids > pkg.kidsIncluded) beyond.push(plural(kids - pkg.kidsIncluded, "kid", "kids"));
  if (pkg && typeof pkg.adultsIncluded === "number" && adults > pkg.adultsIncluded) beyond.push(plural(adults - pkg.adultsIncluded, "adult", "adults"));
  facts.push(row("guests", "Guests", kids || adults ? `${plural(kids, "kid", "kids")}, ${plural(adults, "adult", "adults")}` : "", {
    extra: beyond.length ? `${beyond.join(" and ")} beyond the package` : null,
    attention: attended(attention, "numChildren"),
    strong: true,
  }));

  const pkgName = text(pkg?.packageName);
  const allowance = beoPackageAllowanceOf(pkg);
  const included = text(pkg?.includedSummary);
  facts.push(row("package", "Package", pkgName ? `${pkgName}${allowance ? ` · ${allowance} included` : ""}` : "", {
    empty: "No package",
    sub: pkgName && included ? `Included: ${included}` : null,
  }));
  const bought = addOnsBoughtOf(
    (pkg?.items ?? []).map((i) => ({ label: text(i.label), included: !!i.included, billable: i.billable !== false, qty: Number(i.qty) || 0, unitPrice: Number(i.unitPrice) || 0 })),
  );
  const extras = partyExtrasOf(beo.billing?.addOns);
  facts.push(row("addons", "Add-ons and extras", [...bought.map((a) => `${a.label}${a.qty > 1 ? ` × ${a.qty}` : ""}${a.unitPrice > 0 ? ` · ${bahtOfSatang(a.unitPrice)}${a.qty > 1 ? " each" : ""}` : ""}`), ...extras.map(line => partyExtraWords(line, bahtOfSatang))].join(", "), {
    empty: pkgName ? "None in this package" : "None",
    sub: extras.length ? "Party extras are recorded on the BEO." : bought.length ? "Charged at the POS at these prices" : null,
  }));

  const people: ReadRow[] = [];
  const hostNames = beo.partyHost?.supportingHostNames;
  people.push(row("host", birthday ? "Birthday hosts" : "Party host",
    beoHostNames(hostNameOf(beo.partyHost), hostNames?.birthday), { attention: attended(attention, "partyHost") }));
  people.push(row("host2", birthday ? "Program hosts" : "Second host",
    beoHostNames(beo.partyHost?.backupEmployeeName, hostNames?.program)));
  if (birthday) people.push(row("activity-hosts", "Activity hosts", beoHostNames(undefined, hostNames?.activity)));
  const booking = text(beo.bookingName) || text(beo.parentName);
  const phone = text(beo.whatsappPhoneRaw) || text(beo.whatsappPhoneE164);
  people.push(row("contact", "Family contact", [booking, phone].filter(Boolean).join(" · "), {
    attention: attended(attention, "bookingName"),
    sub: !booking && phone ? "No booking name" : null,
  }));
  const extra = expectedExtraWordsOf(beo);
  const socks = socksWordsOf(beo);
  people.push(row("arrival", "On arrival at the POS", [extra ? `${extra} expected` : "", socks ? `socks: ${socks}` : ""].filter(Boolean).join(" · "), {
    empty: "Nothing expected",
    sub: extra || socks ? "Printed, not sent to the POS" : null,
  }));
  const colour = beo.eventType === "studio_event" && !blank(beo.color) ? text(beo.color) : null;
  if (colour) people.push({ ...row("colour", "Calendar colour", colour), swatch: colour });

  const older: ReadRow[] = [];
  const posName = text(beo.partyDetails?.packageName);
  if (posName) older.push(row("pos-name", "POS name", posName, { sub: "Still printed" }));
  return { facts, people, older, colour };
}

// ─── B4: Food & Drinks ──────────────────────────────────────────────────────

/** A dish or drink row (MINIMAL_BRIEF.md 2.10): the name, muted words after it, "× n" on the right. */
export interface DishRow {
  id: string;
  name: string;
  /** "extra", "at 13:00", the line's note, joined by " · ". */
  note: string | null;
  count: string;
  /** An extra with neither a price nor a POS code: the POS does not charge it (R24, the editor's mark). */
  notCharged: boolean;
}

/** A set-menu choice the family has not made: red, with the attention dot (4.9: "red only for allergies and a choice not made"). */
export interface OpenChoice {
  key: string;
  words: string;
}

export interface FoodPane {
  /** "Kitchen slips print at 11:00", or that the party has no food; null when there is nothing to say. */
  slips: string | null;
  allergy: AllergyLine;
  /** The allergy line carries the attention dot (nothing recorded). */
  allergyAttention: boolean;
  food: boolean;
  kids: {
    title: string;
    served: string | null;
    /** "Set menu: ZZ TEST Floresta Set · the family's choices are in, 23 Nov". */
    setMenu: string | null;
    /** SCRUM-1116: the same line in two pieces: the set's name, then the family's choices as a chip (in green, waiting amber). */
    setMenuParts: { name: string; state: string; tone: RecordTone } | null;
    rows: DishRow[];
    open: OpenChoice[];
    included: DishRow[];
  };
  kitchenNotes: string | null;
  adults: {
    mode: AdultsMode;
    served: string | null;
    rows: DishRow[];
    /**
     * "Adults' preorder · 3 dishes, 7 portions · ฿1,190 (POS prices)" (D7): the record's own count
     * of the adults' dishes and the POS's total for them (SCRUM-1097 E4, the billing answer's
     * `adultsPreorder`); "· priced at the POS" while the POS gives no figure. Never a sum of the app's.
     */
    preorder: string | null;
    /** The words when the adults hold no list of their own. */
    line: string | null;
    /** SCRUM-1116: "not chosen yet" waits on a person: amber; the other lines have no tint. */
    lineTone: RecordTone | null;
    attention: boolean;
  };
  bar: { shown: boolean; served: string | null; rows: DishRow[] };
  setup: { required: boolean; readyBy: string | null; rows: ReadRow[] };
  cake: { at: string | null; line: string; empty: boolean };
}

/**
 * The slot a set-menu choice's note names ("(Pizza 1)", as the parent's link and AI Fill write it,
 * server/lib/setMenuResolve.ts): a label of the set, not a note for the kitchen (D13).
 */
const isSlotLabel = (line: PaneLine): boolean => line.source === "set_menu" && /^\(.+\)$/.test(text(line.notes));

/**
 * The adults' own menu is a list of its own (D6): every dish on it is the adults' preorder, so none
 * is marked "extra" (the boards: `kind !== "adults"`). The kids' list and the bar mark a line that
 * is not part of the set menu or the package as "extra".
 */
function dishRowsOf(lines: readonly PaneLine[], area: "food" | "bar", menuTime: unknown, partyDate: string | null, idPrefix: string, markExtras = true): DishRow[] {
  type Built = DishRow & { merge: string | null; qty: number };
  const built: Built[] = [];
  lines.forEach((line, index) => {
    const name = text(beoDishNameOf({ itemName: text(line.itemName), source: line.source ?? null, groupId: line.groupId ?? null }));
    if (!name) return;
    const set = line.source === "set_menu";
    const note = isSlotLabel(line) ? "" : text(line.notes);
    const tag = lineServingTagOf(line, menuTime);
    const words = [set || !markExtras ? "" : "extra", tag ? `at ${tag}` : "", note].filter(Boolean);
    const charge = beoExtraChargeOf(
      { itemName: name, quantity: beoQuantityOf(line.quantity), price: typeof line.price === "number" ? line.price : null, source: line.source ?? null, productCode: typeof line.productCode === "string" ? line.productCode : null, chargeApproved: line.chargeApproved },
      area,
      { till: { known: false, byCode: new Map() }, partyDate },
    );
    const qty = beoQuantityOf(line.quantity);
    // The same set-menu dish chosen in two slots ("Margherita" for Pizza 1 and Pizza 2) reads once, counted together.
    const merge = set ? [name.toLowerCase(), tag ?? "", note].join("|") : null;
    const twin = merge ? built.find((b) => b.merge === merge) : undefined;
    if (twin) {
      twin.qty += qty;
      twin.count = `× ${twin.qty}`;
      return;
    }
    built.push({ id: `${idPrefix}-${text(line.id) || index}`, name, note: words.length ? words.join(" · ") : null, count: `× ${qty}`, notCharged: charge.kind === "not_charged", merge, qty });
  });
  return built.map(({ merge: _merge, qty: _qty, ...dish }) => dish);
}

/** SCRUM-1097 (E4, D7): the POS's total for the adults' preorder, when its billing answer gives one; else null. */
function posAdultsPreorderOf(till: TillBillingReading | null | undefined): string | null {
  const figure = till && till.status === "ok" ? till.billing.adultsPreorder : null;
  return figure ? `${bahtOfSatang(figure.totalSatang)} (POS prices)` : null;
}

export function foodPaneOf(beo: PaneRead, attention: readonly AttentionItem[], now: Date, till?: TillBillingReading | null): FoodPane {
  const kp = beo.kitchenPlan ?? null;
  const food = kp?.foodRequired !== false;
  const menus = asObject(kp?.menus);
  const older = asObject(kp?.simplifiedMenus);
  const storedKids = kitchenLinesOf(Array.isArray(menus.kids) ? menus.kids : older.kids) as PaneLine[];
  const storedAdults = kitchenLinesOf(Array.isArray(menus.adults) ? menus.adults : older.adults) as PaneLine[];
  const items = (Array.isArray(kp?.setMenuTemplate?.items) ? (kp!.setMenuTemplate!.items as SetMenuItem[]) : []).map(asObject);
  // SCRUM-1138 (fault 1): every dish the party's set menu always includes is listed once under "Always
  // included", whoever made the choices and before any is made, as the papers list it; nothing is stored.
  const lists = menusWithAlwaysIncluded({ kids: storedKids, adults: storedAdults }, items, kp?.setMenuEnabled === true);
  const kidsLines = lists.kids as PaneLine[];
  const adultsLines = lists.adults as PaneLine[];
  const always = new Set(items.filter((i) => i.type === "always_included" && typeof i.id === "string").map((i) => String(i.id)));
  const partyDate = typeof beo.eventDate === "string" ? beo.eventDate : null;
  const tz = timeZoneOf(beo);

  const slipsTime = clockOf(beo.packageSnapshot?.slipsTime);
  const slips = !food ? "No food for this party · no kitchen slips" : slipsTime ? `Kitchen slips print at ${slipsTime}` : null;

  const kidsServed = clockOf(menus.kidsFoodTime);
  const isAlways = (line: PaneLine) => line.source === "set_menu" && always.has(text(line.groupId));
  const status = kp?.setMenuSelectionStatus ?? null;
  const setName = text(kp?.setMenuTemplate?.name);
  const submittedOn = status?.isSubmitted ? dayWordsOf(status.submittedAt, now, tz) : null;
  const setMenuParts = kp?.setMenuEnabled
    ? {
        name: setName ? `Set menu: ${setName}` : "Set menu",
        state: status?.isSubmitted ? `the family's choices are in${submittedOn ? `, ${submittedOn}` : ""}` : "waiting for the family's choices",
        tone: (status?.isSubmitted ? "green" : "amber") as RecordTone,
      }
    : null;
  const setMenu = setMenuParts ? [setMenuParts.name, setMenuParts.state].join(" · ") : null;
  const open = attention.filter((item) => item.part === "food" && item.key.startsWith("choice:")).map((item) => ({ key: item.key, words: item.words }));

  // The lists as every reader reads them (the older copy only where `menus` lacks a list), so an
  // older plan's adults' own list reads Own as it always has (BUILD_PLAN.md 1.2).
  const mode = adultsModeOf({ ...menus, kids: storedKids, adults: storedAdults }, "beoStepsDoneAt" in beo ? { beoStepsDoneAt: beo.beoStepsDoneAt } : undefined);
  const adultsServed = clockOf(menus.adultsFoodTime);
  const adultsRows = mode === "own" ? dishRowsOf(adultsLines, "food", menus.adultsFoodTime, partyDate, "adults", false) : [];
  const portions = adultsLines.filter((l) => text(l.itemName)).reduce((sum, l) => sum + beoQuantityOf(l.quantity), 0);
  const adultsLine = mode === "same"
    ? "Adults eat the kids' menu. Nothing is copied into a second list."
    : mode === "none"
      ? "No food for the adults. The POS and the print say so."
      : mode === "unset"
        ? "Adults' food not chosen yet: own menu, same as kids, or none."
        : adultsRows.length === 0
          ? "No dishes yet."
          : null;

  const bar = beo.barPlan ?? null;
  const barLines = kitchenLinesOf(bar?.items) as PaneLine[];
  const barServed = clockOf(bar?.serviceTime);
  const barRows = dishRowsOf(barLines, "bar", bar?.serviceTime, partyDate, "bar");

  const sp = beo.setupPlan ?? null;
  const tasksRaw = sp?.setupTasks;
  const plan = asObject(tasksRaw);
  const taskList: unknown[] = Array.isArray(tasksRaw) ? tasksRaw : Array.isArray(plan.simplifiedTasks) ? plan.simplifiedTasks : [];
  const tasks = taskList.map((t) => text(asObject(t).itemLabel) || text(asObject(t).itemKey)).filter(Boolean);
  const who = text(plan.responsible);
  const olderWho = !who && (!blank(sp?.setupResponsibleUserId) || !blank(sp?.setupResponsibleRoleId) || !blank(sp?.setupResponsibleDepartmentId));
  const setupRows = [
    row("who", "Who sets up", who || (olderWho ? "Named in the older setup plan" : ""), { attention: attended(attention, "setupResponsible") }),
    row("decoration", "Decoration", beo.decoration, { empty: "None" }),
    row("tasks", "Tasks", tasks.join(", "), { empty: "None" }),
    ...(blank(sp?.setupNotes) ? [] : [row("setup-notes", "Setup notes", sp?.setupNotes)]),
  ];

  const cakeMode = text(kp?.cakeMode) || "NONE";
  const cakeNote = text(kp?.cakeNotes);
  const cakeCount = beoQuantityOf(kp?.cakeQuantity);
  const cakeLine = cakeMode === "EXTERNAL"
    ? `Own cake${cakeCount > 1 ? ` × ${cakeCount}` : ""}${cakeNote ? ` · ${cakeNote}` : ""}`
    : cakeMode === "INTERNAL"
      ? `Our cake × ${cakeCount}${cakeNote ? ` · ${cakeNote}` : ""}`
      : "No cake";

  return {
    slips,
    allergy: allergyLineOf(beo.allergy),
    allergyAttention: attended(attention, "allergy"),
    food,
    kids: {
      title: kp?.setMenuEnabled ? "Kids' set menu" : "Kids' menu",
      served: kidsServed,
      setMenu,
      setMenuParts,
      rows: dishRowsOf(kidsLines.filter((l) => !isAlways(l)), "food", menus.kidsFoodTime, partyDate, "kids"),
      open,
      included: dishRowsOf(kidsLines.filter(isAlways), "food", menus.kidsFoodTime, partyDate, "included"),
    },
    kitchenNotes: blank(kp?.kitchenNotes) ? null : text(kp?.kitchenNotes),
    adults: {
      mode,
      served: mode === "none" ? null : adultsServed,
      rows: adultsRows,
      preorder: mode === "own" && adultsRows.length > 0
        ? `Adults' preorder · ${plural(adultsRows.length, "dish", "dishes")}, ${plural(portions, "portion", "portions")} · ${posAdultsPreorderOf(till) ?? "priced at the POS"}`
        : null,
      line: adultsLine,
      lineTone: mode === "unset" ? "amber" : null,
      attention: attended(attention, "adultsMode"),
    },
    bar: { shown: food || barRows.length > 0 || !!barServed, served: barServed, rows: barRows },
    setup: { required: sp?.setupRequired !== false, readyBy: clockOf(plan.readyBy), rows: setupRows },
    cake: { at: cakeMode === "NONE" ? null : clockOf(kp?.cakeTime), line: cakeLine, empty: cakeMode === "NONE" },
  };
}

// ─── B4: Notes ──────────────────────────────────────────────────────────────

/** A reminder (not billed) as the party stores it (the old POS line items): its words and its note. */
export interface NotesReminder {
  id: string;
  description: string;
  notes: string;
}

export interface NotesPane {
  rows: ReadRow[];
  /** "From older boxes": the POS notes and the older cake notes column, only when present. */
  older: ReadRow[];
  /**
   * SCRUM-1095 (C3): the three boxes as stored, which the Notes window starts from (the requests
   * box is read here and nowhere else on the record).
   */
  boxes: { requests: string; finalMessage: string; reminders: NotesReminder[] };
}

/** A reminder as one line: "Photo frame · bring tape". */
export const reminderLineOf = (r: Pick<NotesReminder, "description" | "notes">): string => [r.description, r.notes].filter(Boolean).join(" · ");

/** The Notes part (D5): who reads each box under it. The only reader of the requests box on the record. */
export function notesPaneOf(beo: PaneRead): NotesPane {
  const stored: NotesReminder[] = (beo.partyDetails?.items ?? [])
    .map((item) => ({ id: typeof item.id === "string" ? item.id : "", description: text(item.description) || text(item.label), notes: text(item.notes) }))
    .filter((r) => r.description || r.notes);
  const reminders = stored.map(reminderLineOf);
  const older: ReadRow[] = [];
  if (!blank(beo.partyDetails?.notes)) older.push(row("pos-notes", "POS notes", beo.partyDetails?.notes, { sub: "Still printed" }));
  if (!blank(beo.cakeNotes)) older.push(row("cake-notes", "Cake notes", beo.cakeNotes));
  return {
    rows: [
      row("requests", "Requests and notes for the team", beo.specialRequests, { empty: "None", sub: "Printed on the Staff BEO" }),
      row("reminders", "Reminders (not billed)", reminders.join("\n"), { empty: "None", sub: "For the team. Nothing here goes on the POS bill" }),
      row("final", "Final message to the family", beo.internalStaffNotes, { empty: "Not written yet", sub: "Not printed" }),
    ],
    older,
    boxes: { requests: text(beo.specialRequests), finalMessage: text(beo.internalStaffNotes), reminders: stored },
  };
}

// ─── B5: Money (2.6, D31, D33, R4) ──────────────────────────────────────────

export interface MoneyRow {
  id: "deposit" | "still";
  label: string;
  words: string;
  /** The POS's figure; null when the POS gave none (the words say why: never ฿0). */
  amount: string | null;
  /**
   * SCRUM-1116: the row's state. The amount is drawn as a chip of this tone; with no amount, the
   * short `state` is ("Asked ฿3,000", "Link expired"); with neither, the words are.
   */
  tone: RecordTone;
  state: string | null;
}

export interface BreakdownRow {
  id: string;
  label: string;
  note: string | null;
  amount: string;
  strong: boolean;
  /** A rule above the row (the bill's total, what is still to pay). */
  rule: boolean;
}

export interface AdditionalBill {
  id: string;
  title: string;
  state: "open" | "paid";
  items: string;
  amount: string;
  words: string;
  /** SCRUM-1116: open amber, paid green. */
  chipTone: RecordTone;
}

export interface DepositLink {
  id: string;
  open: boolean;
  headline: string;
  detail: string;
  tone: "open" | "overdue" | "paid" | "closed";
  /** SCRUM-1116: the headline's chip: paid green; asked, overdue or expired amber; not made red; cancelled or closed grey. */
  chipTone: RecordTone;
  simulator: boolean;
}

/**
 * SCRUM-1127: the names of the record's Money button that asks for a payment by link (D33): before
 * a deposit is paid, and once one is. The button (`askLabel`) and the hint of an expired, failed or
 * cancelled link ("Press “Ask for the deposit by link” to send a fresh one.") both read these, so
 * they cannot drift; the older editor keeps its own ("Request deposit", shared/partyDeposit.ts).
 */
export const RECORD_ASK_DEPOSIT_BUTTON = "Ask for the deposit by link";
export const RECORD_ASK_ANOTHER_BUTTON = "Ask for another payment by link";

/** SCRUM-1116: the tone of a payment link's state, beside today's words for it (`depositStateWordsOf`). */
export function depositLinkToneOf(request: Pick<PartyDepositRequest, "state" | "closeReason">): RecordTone {
  if (request.state === "paid") return "green";
  if (request.state === "requested" || request.state === "expired") return "amber";
  return request.closeReason === "gateway_refused" ? "red" : "grey";
}

export interface MoneyPane {
  rows: [MoneyRow, MoneyRow];
  /** Why the POS gave no figures ("POS not reachable" and the like), with its detail. */
  problem: { headline: string; detail: string } | null;
  /** The POS's own lines, the bill, the deposit and what is still to pay; null with no figures. */
  breakdown: BreakdownRow[] | null;
  /** "Settled at the POS · receipt T1-000822 · ZZ TEST Till 1 · 18 Nov, 16:05". */
  receipt: string | null;
  additional: AdditionalBill[];
  /** A quote's PDF exists (before the party is settled). */
  quotePdf: boolean;
  /** The deposit request by payment link, newest first in its state words (today's, shared/partyDeposit.ts). */
  link: DepositLink | null;
  /** Why the request's state could not be read. */
  linkProblem: { headline: string; detail: string } | null;
  /** The party has no inbox chat the payment link could be posted in. */
  noChat: boolean;
  /** What the family paid through payment links, in satang; null when it could not be read. */
  paidByLinkSatang: number | null;
  /** SCRUM-1100 (H1): what was taken at the POS as the deposit, in satang; null when it could not be read. */
  paidAtPosSatang: number | null;
  /** The deposit the BEO asks and has not received (SCRUM-927), whole baht; null when none. */
  asked: number | null;
  /** The app's own invoice rows: older, read-only, "not the bill"; no total. */
  olderRows: { id: string; name: string; count: string; price: string | null }[];
  /** "Ask for another payment by link" once a deposit is paid (D33), else "Ask for the deposit by link". */
  askLabel: string;
}

const requestsOf = (reading: PartyDepositReading | null | undefined): PartyDepositRequest[] => {
  if (!reading || reading.status !== "ok") return [];
  const all = [reading.answer.current, ...reading.answer.history].filter((r): r is PartyDepositRequest => !!r);
  const seen = new Set<string>();
  return all.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
};

/**
 * SCRUM-1100 (H1): where the party's one deposit came from, after "Paid 23 Nov": by payment link in
 * the chat, at the POS (cash or bank transfer, D32 A), or recorded in the BEO (an older typed one,
 * SCRUM-1034). One source is named alone, as before; several are named with their amounts.
 */
export function depositSourceWordsOf(depositSatang: number, byLinkSatang: number, atPosSatang: number): string {
  const typed = Math.max(0, depositSatang - byLinkSatang - atPosSatang);
  const parts = [
    atPosSatang > 0 ? { satang: atPosSatang, words: "at the POS" } : null,
    byLinkSatang > 0 ? { satang: byLinkSatang, words: "by payment link in the chat" } : null,
    typed > 0 && (atPosSatang > 0 || byLinkSatang > 0) ? { satang: typed, words: "recorded in the BEO" } : null,
  ].filter((p): p is { satang: number; words: string } => p !== null);
  if (parts.length === 0) return ", recorded in the BEO";
  if (parts.length === 1) return ` ${parts[0]!.words}`;
  return `: ${parts.map((p) => `${bahtOfSatang(p.satang)} ${p.words}`).join(", ")}`;
}

/** The Money part. `till` and `deposit` are the POS's readings, as the summary bar reads them. */
export function moneyPaneOf(beo: PaneRead, till: TillBillingReading | null | undefined, deposit: PartyDepositReading | null | undefined, now: Date): MoneyPane {
  const tz = timeZoneOf(beo);
  const figures = tillFiguresOf(till);
  const open = openAdditionalBillsOf(till);
  const readAt = till && till.status === "ok" ? clockWordsOf(till.readAt, tz) : null;
  const requests = requestsOf(deposit);
  const paidByLink = requests.find((r) => r.state === "paid");
  const paidByLinkSatang = deposit && deposit.status === "ok" ? requests.filter((r) => r.state === "paid").reduce((sum, r) => sum + r.amountSatang, 0) : null;
  // SCRUM-1100 (H1, D32 A): what was taken at the POS in cash or by bank transfer, part of the one deposit.
  const paidAtPosSatang = deposit && deposit.status === "ok" ? posDepositSatangOf(deposit.answer) : null;

  // A deposit paid, as the Deposit row says it: "Paid 23 Nov, recorded in the BEO", the shares when it came from two.
  const paidWords = (depositSatang: number): string => {
    const day = dayWordsOf(beo.oneDeposit?.date, now, tz) ?? (paidByLink ? dayWordsOf(paidByLink.paidAt ?? paidByLink.requestedAt, now, tz) : null);
    return `Paid${day ? ` ${day}` : ""}${depositSourceWordsOf(depositSatang, paidByLink ? paidByLinkSatang ?? 0 : 0, paidAtPosSatang ?? 0)}`;
  };
  // SCRUM-1167 (B1): with no figures from the POS, the deposit the party holds is still shown (before
  // the POS answers, and when it could not be reached, as before); only what is still to pay cannot
  // be known without a quote.
  const held = !figures && till && till.status !== "not_reachable" ? heldDepositSatangOf(beo, deposit) : 0;

  let rows: [MoneyRow, MoneyRow];
  let problem: MoneyPane["problem"] = null;
  if (!figures) {
    const p = !till
      ? { headline: "Reading the POS…", detail: "The POS's figures are being read." }
      : tillProblemOf(till) ?? { headline: "POS not reachable", detail: "Try again with Refresh." };
    problem = { headline: posWordsOf(p.headline), detail: p.detail };
    rows = [
      held > 0
        ? { id: "deposit", label: "Deposit", words: paidWords(held), amount: bahtOfSatang(held), tone: "green", state: null }
        : { id: "deposit", label: "Deposit", words: problem.headline, amount: null, tone: "grey", state: null },
      { id: "still", label: "Still to pay", words: problem.headline, amount: null, tone: "grey", state: null },
    ];
  } else {
    const depositWords = figures.depositSatang > 0 ? paidWords(figures.depositSatang) : "No deposit yet";
    // The summary bar's figure (recordModel.ts): `partyBillStateOf`, never below nothing.
    const outstanding = partyBillStateOf(till)?.outstandingSatang ?? 0;
    const stillAmount = figures.kind === "sale" && outstanding <= 0 ? "Paid" : bahtOfSatang(outstanding);
    // SCRUM-1116: as the summary bar's Deposit cell: asked by a link and unpaid, or its link ran out, amber.
    const askedByLink = requests.find((r) => r.state === "requested") ?? null;
    const expired = !askedByLink && requests[0]?.state === "expired";
    const billing = beo.billing ?? null;
    const beoAsks = !!billing?.depositRequired && !billing.depositPaid && typeof billing.depositAmount === "number" && billing.depositAmount > 0;
    const depositTone: RecordTone = figures.depositSatang > 0 ? "green" : askedByLink || expired || beoAsks ? "amber" : "grey";
    const depositState = figures.depositSatang > 0 ? null : askedByLink ? `Asked ${bahtOfSatang(askedByLink.amountSatang)}` : expired ? "Link expired" : null;
    rows = [
      { id: "deposit", label: "Deposit", words: depositWords, amount: figures.depositSatang > 0 ? bahtOfSatang(figures.depositSatang) : null, tone: depositTone, state: depositState },
      { id: "still", label: "Still to pay", words: [open.words, `POS figure${readAt ? ` at ${readAt}` : ""}`].filter(Boolean).join(" · "), amount: stillAmount, tone: outstanding > 0 ? "amber" : "green", state: null },
    ];
  }

  let breakdown: BreakdownRow[] | null = null;
  let receipt: string | null = null;
  if (figures && till && till.status === "ok") {
    breakdown = figures.lines.map((line, i) => ({
      id: `line-${i}`,
      label: `${line.label}${line.quantity > 1 ? ` × ${line.quantity}` : ""}`,
      note: null,
      amount: line.totalSatang === 0 ? "Included" : bahtOfSatang(line.totalSatang),
      strong: false,
      rule: false,
    }));
    breakdown.push({ id: "bill", label: "On the POS bill", note: null, amount: bahtOfSatang(figures.expectedSatang), strong: true, rule: true });
    const quote = till.billing.quote;
    const sale = till.billing.sale;
    if (figures.kind === "quote" && quote) {
      if (quote.creditSatang > 0) breakdown.push({ id: "credit", label: "Credit", note: null, amount: `−${bahtOfSatang(quote.creditSatang)}`, strong: false, rule: false });
      if (quote.depositSatang > 0) {
        const day = dayWordsOf(beo.oneDeposit?.date, now, tz);
        breakdown.push({ id: "deposit", label: `Deposit, paid${day ? ` ${day}` : ""}`, note: null, amount: `−${bahtOfSatang(quote.depositSatang)}`, strong: false, rule: false });
      }
    }
    if (figures.kind === "sale" && sale) {
      for (const p of sale.payments) {
        breakdown.push({ id: `pay-${p.id}`, label: p.label, note: p.deposit ? "deposit" : null, amount: `−${bahtOfSatang(p.amountSatang)}`, strong: false, rule: false });
      }
      const settled = sale.settledAt ? `${dayWordsOf(sale.settledAt, now, tz) ?? ""}, ${clockWordsOf(sale.settledAt, tz) ?? ""}`.replace(/^, |, $/g, "") : null;
      receipt = [
        sale.state === "settled" ? "Settled at the POS" : sale.state === "open" ? "Open at the POS" : sale.state === "voided" ? "Voided at the POS" : "Refunded at the POS",
        sale.receiptNumber ? `receipt ${sale.receiptNumber}` : null,
        sale.stationName,
        settled,
      ].filter(Boolean).join(" · ");
    }
    breakdown.push({
      id: "still",
      label: (till.billing.additionalBills?.length ?? 0) > 0 ? "Still to pay on the main bill" : "Still to pay",
      note: `POS figure${readAt ? ` at ${readAt}` : ""}`,
      // As the POS's party page shows it: a deposit larger than the bill leaves ฿0, never "-฿".
      amount: bahtOfSatang(Math.max(0, figures.outstandingSatang)),
      strong: true,
      rule: true,
    });
  }

  const additional: AdditionalBill[] = till && till.status === "ok"
    ? (till.billing.additionalBills ?? []).map((bill, i) => ({
        id: bill.id,
        title: `Additional bill ${i + 1}`,
        state: bill.state,
        items: bill.charges.flatMap((c) => c.items).map((item) => `${item.name} × ${item.qty}`).join(", "),
        amount: bahtOfSatang(bill.totalSatang),
        words: bill.state === "open" ? `Open · ${bahtOfSatang(bill.outstandingSatang)} left to pay` : "Paid",
        chipTone: (bill.state === "open" ? "amber" : "green") as RecordTone,
      }))
    : [];

  const linkProblem = depositProblemOf(deposit);
  const current = deposit && deposit.status === "ok" ? deposit.answer.current : null;
  // SCRUM-1127: one name for the button and its hint: a closed link says to press the button this part shows.
  // SCRUM-1167: a deposit the party holds with no quote is a deposit paid too.
  const askLabel = (figures ? figures.depositSatang : held) > 0 ? RECORD_ASK_ANOTHER_BUTTON : RECORD_ASK_DEPOSIT_BUTTON;
  const said = current ? depositStateWordsOf(current, `“${askLabel}”`) : null;
  const link: DepositLink | null = current && said
    ? { id: current.id, open: current.state === "requested", headline: posWordsOf(said.headline), detail: posWordsOf(said.detail), tone: said.tone, chipTone: depositLinkToneOf(current), simulator: current.provider === "simulator" }
    : null;

  const billing = beo.billing ?? null;
  const asked = billing?.depositRequired && !billing.depositPaid && typeof billing.depositAmount === "number" && billing.depositAmount > 0 ? billing.depositAmount : null;

  const olderRows = (beo.lineItems ?? []).filter((r) => !blank(r.name)).map((r, i) => ({
    id: text(r.id) || `row-${i}`,
    name: text(r.name),
    count: `× ${Math.max(1, Math.round(Number(r.qty) || 1))}`,
    price: r.isIncluded ? "included" : typeof r.unitPriceIncVat === "number" && r.unitPriceIncVat > 0 ? `${bahtOfSatang(Math.round(r.unitPriceIncVat * 100))} each` : null,
  }));

  return {
    rows,
    problem,
    breakdown,
    receipt,
    additional,
    quotePdf: figures?.kind === "quote",
    link,
    linkProblem: linkProblem ? { headline: posWordsOf(linkProblem.headline), detail: linkProblem.detail } : null,
    noChat: deposit?.status === "ok" ? !deposit.answer.hasConversation : false,
    paidByLinkSatang,
    paidAtPosSatang,
    asked,
    olderRows,
    askLabel,
  };
}

/**
 * Why the managers' typed deposit (R4, SCRUM-1034) is not sent; null when it may be. The party's one
 * deposit is typed in total, whole baht. It is never lowered below what the family paid through a
 * payment link, nor lowered at all while that cannot be read (the rule the BEO's Save keeps,
 * server/lib/depositSaveGuard.ts); raising it, or changing only its day, always goes through.
 *
 * SCRUM-1137: offered only at a park where the POS does not take deposits yet (the per-park
 * setting, shared/beoPosDeposits.ts); the server holds the same floor on its write.
 */
export function typedDepositProblem(input: {
  amountBaht: number | null;
  day: string;
  storedBaht: number;
  paidByLinkSatang: number | null;
  /** SCRUM-1100 (H1): what was taken at the POS; the deposit is never lowered below link and POS together. */
  paidAtPosSatang?: number | null;
}): string | null {
  const { amountBaht, day, storedBaht, paidByLinkSatang } = input;
  const atPos = input.paidAtPosSatang ?? 0;
  if (amountBaht === null) return "Type the deposit paid, in baht.";
  if (!Number.isFinite(amountBaht) || !Number.isInteger(amountBaht) || amountBaht < 0) return "The deposit is whole baht, 0 or more.";
  if (amountBaht > 1_000_000) return "The deposit is at most ฿1,000,000.";
  if (amountBaht > 0 && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "Choose the day it was paid.";
  if (amountBaht < storedBaht) {
    if (paidByLinkSatang === null) return "The deposit cannot be lowered now: the POS could not be asked what was paid by payment link. Try again in a moment.";
    if (atPos > 0 && amountBaht * 100 < paidByLinkSatang + atPos) {
      return `${bahtOfSatang(paidByLinkSatang + atPos)} was paid ${paidByLinkSatang > 0 ? "by payment link and at the POS" : "at the POS"}, so the deposit cannot be lower than that.`;
    }
    if (amountBaht * 100 < paidByLinkSatang) return `${bahtOfSatang(paidByLinkSatang)} was paid by payment link, so the deposit cannot be lower than that.`;
  }
  return null;
}

/**
 * SCRUM-1137: what was paid by payment link, as the typed deposit's floor, read as the server's own
 * floor reads it (server/party-deposit-routes.ts `gatewayDepositFloor`): a park not linked to the
 * POS, a deployment without it, or an event the POS never settles has taken no link payment (0), so
 * a manager there lowers or clears a typed deposit as the server lets them. Only a POS that did not
 * answer, or a read not back yet, leaves it unknown (null): then the deposit is not lowered.
 */
export function linkFloorSatangOf(deposit: PartyDepositReading | null | undefined, paidByLinkSatang: number | null): number | null {
  if (paidByLinkSatang !== null) return paidByLinkSatang;
  return deposit && (deposit.status === "not_linked" || deposit.status === "unconfigured" || deposit.status === "not_a_party") ? 0 : null;
}

// ─── B4: Family links (today's Parent Experience) ───────────────────────────

export interface RsvpSummaryRead {
  total?: number;
  attending?: number;
  declined?: number;
  maybe?: number;
  totalKids?: number;
  totalAdults?: number;
}

/** "In, 23 Nov" / "Not in yet" / "No set menu". */
export function menuChoicesWordsOf(beo: PaneRead, now: Date): string {
  const kp = beo.kitchenPlan ?? null;
  if (!kp?.setMenuEnabled) return "No set menu";
  const status = kp.setMenuSelectionStatus ?? null;
  if (!status?.isSubmitted) return "Not in yet";
  const day = dayWordsOf(status.submittedAt, now, timeZoneOf(beo));
  return day ? `In, ${day}` : "In";
}

/** SCRUM-1116: the family's menu choices in green, not in yet amber; a party with no set menu has no tint. */
export function menuChoicesToneOf(beo: PaneRead): RecordTone | null {
  const kp = beo.kitchenPlan ?? null;
  if (!kp?.setMenuEnabled) return null;
  return kp.setMenuSelectionStatus?.isSubmitted ? "green" : "amber";
}

/**
 * SCRUM-1127: the Food & Drinks window's set-menu banner (the family's menu link beside it): green once
 * the family's choices for the chosen set menu are in; amber while they wait, or no set menu is chosen.
 */
export function setMenuBannerToneOf(input: { chosen: boolean; choicesIn: boolean }): RecordTone {
  return input.chosen && input.choicesIn ? "green" : "amber";
}

/** SCRUM-1116: replies in green; none yet amber (the family's guests have not answered). */
export function rsvpToneOf(summary: RsvpSummaryRead | null | undefined): RecordTone {
  return (Number(summary?.total) || 0) > 0 ? "green" : "amber";
}

/** "No replies yet" / "3 coming (5 kids, 4 adults) · 1 maybe · 2 not coming". */
export function rsvpWordsOf(summary: RsvpSummaryRead | null | undefined): string {
  const total = Number(summary?.total) || 0;
  if (!summary || total === 0) return "No replies yet";
  const coming = Number(summary.attending) || 0;
  const kids = Number(summary.totalKids) || 0;
  const adults = Number(summary.totalAdults) || 0;
  return [
    `${coming} coming${kids || adults ? ` (${plural(kids, "kid", "kids")}, ${plural(adults, "adult", "adults")})` : ""}`,
    `${Number(summary.maybe) || 0} maybe`,
    `${Number(summary.declined) || 0} not coming`,
  ].join(" · ");
}
