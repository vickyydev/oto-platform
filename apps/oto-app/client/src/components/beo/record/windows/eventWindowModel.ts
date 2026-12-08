/**
 * SCRUM-1095 (BEO redesign story C, C1; BUILD_PLAN.md 4.4, D4, D10, D11, D25; boards/C-Overview
 * and C-Tablet "EVENT window"): WHAT THE EVENT WINDOW HOLDS AND WHAT ITS SAVE SENDS.
 *
 * Pure, as recordModel.ts and paneModel.ts are, so the checks hold every rule without a browser:
 *
 *   - the draft is seeded from the record's read (`GET /api/events/:eventId/beo`) once, when the
 *     window opens (PART_ROUTES.md 14.3);
 *   - the Save sends **only the Event part** (`PUT …/beo/parts/event`, PART_ROUTES.md 4), with the
 *     Event part's version, and only the fields that changed: a field left out is not changed, and
 *     no field of another part is ever in the body (D2, R1);
 *   - **the package is applied at Save**, never before: choosing another package only changes the
 *     draft; the Save carries `package` (applied, changed, removed, or copied again) with the
 *     add-ons named by the package's own lines, so the server applies it and the add-ons in one
 *     transaction (`applyPackageSnapshot`, risk C1);
 *   - **add-ons** keep today's count, price and billing on the BEO (D11 A); the **"Other extra
 *     (type its price)"** line (M4) takes a name and a price typed on the party (D10 A). No other
 *     money is typed in this window;
 *   - **Move all** (D25 A): when the start moves, the window asks "Move the whole plan by
 *     +60 min?". Move all moves the end in the draft (the person sees it) and the Save carries
 *     `movePlan` with the minutes the start moved and the versions of Food & Drinks and the
 *     Programme the window read; Only the start sends no move.
 */
import { beoPackageAllowanceOf } from "@shared/beoPackageLine";
import { isSocksArrangement, SOCKS_NOTE_MAX } from "@shared/beoGuestsSocks";
import { bahtOfSatang } from "@shared/tillBilling";
import { needsStartTimeLine, START_TIME_NOT_A_TIME } from "@shared/eventStartTime";
import type { PartVersions } from "../useWindowDraft";
import { BEO_HOST_GROUPS, beoHostKey, type BeoSupportingHosts, type BeoSupportingHostNames } from "@shared/beoSupportingHosts";

// ─── What the window reads ──────────────────────────────────────────────────

/** A line of the party's package snapshot (`GET /beo`'s `packageSnapshot.items`). */
export interface SnapshotItemRead {
  id: string;
  sourceTemplateLineItemId?: string | null;
  label?: string | null;
  qty?: number | null;
  unitPrice?: number | null;
  billable?: boolean | null;
  included?: boolean | null;
  sortOrder?: number | null;
}

/** A line of a package in Settings (`GET /api/beo/birthday-packages/:id`'s `lineItems`). */
export interface PackageLineRead {
  id: string;
  label?: string | null;
  qtyDefault?: number | null;
  defaultUnitPrice?: number | null;
  billableByDefault?: boolean | null;
  included?: boolean | null;
  nameTypedPerParty?: boolean | null;
  sortOrder?: number | null;
}

/** A package of the park (`GET /api/beo/birthday-packages`). */
export interface PackageRead {
  id: string;
  name?: string | null;
  isActive?: boolean | null;
  kidsIncluded?: number | null;
  adultsIncluded?: number | null;
  includedSummary?: string | null;
  updatedAt?: string | null;
}

/** The Event part of `GET /api/events/:eventId/beo`, as far as the window reads it. */
export interface EventRead {
  eventType?: string | null;
  eventDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  childName?: string | null;
  kidTurningAge?: number | null;
  numChildren?: number | null;
  numAdults?: number | null;
  expectedExtraKids?: number | null;
  expectedExtraAdults?: number | null;
  socksArrangement?: string | null;
  socksNote?: string | null;
  bookingName?: string | null;
  whatsappPhoneRaw?: string | null;
  color?: string | null;
  locationText?: string | null;
  location?: { name?: string | null } | null;
  partyHost?: {
    assignmentMode?: string | null;
    assignedEmployeeId?: string | null;
    assignedUserId?: string | null;
    assignedRoleId?: string | null;
    backupEmployeeId?: string | null;
    backupUserId?: string | null;
    supportingHosts?: BeoSupportingHosts | null;
    supportingHostNames?: BeoSupportingHostNames;
  } | null;
  packageSnapshot?: {
    templateId?: string | null;
    packageName?: string | null;
    templateUpdatedAtAtApply?: string | null;
    kidsIncluded?: number | null;
    adultsIncluded?: number | null;
    includedSummary?: string | null;
    items?: readonly SnapshotItemRead[] | null;
  } | null;
  partVersions?: PartVersions | null;
}

// ─── The draft ──────────────────────────────────────────────────────────────

/**
 * One add-on row as typed: only the rows the person touched are held, and of a row only the fields
 * they changed (the rest read as stored), so "Load the newest" after a refusal shows another
 * person's change to the row's other fields and the Save never sends them back as they were.
 */
export interface AddOnDraft {
  qty?: string;
  /** Baht, as typed ("1,500"). */
  price?: string;
  billable?: boolean;
  /** The typed name: only on the "Other extra" line. */
  label?: string;
}

export interface EventDraft {
  child: string;
  turns: string;
  date: string;
  start: string;
  end: string;
  room: string;
  kids: string;
  adults: string;
  xKids: string;
  xAdults: string;
  /** "birthday_parent" | "guests" | "other" | "" (not set). */
  socks: string;
  socksNote: string;
  booking: string;
  phone: string;
  colour: string;
  /** "employee:<id>", "user:<id>", "role:<id>", or "" (no host). */
  host: string;
  host2: string;
  supportingHosts: BeoSupportingHosts;
  /** The package's template id, or "" for none. A change is applied at Save. */
  pkg: string;
  /** Copy the same package again at Save (it changed in Settings since it was applied). */
  reapply: boolean;
  /** The add-on rows the person changed, by the party's line id, or "t:<package line id>" after a package change. */
  addOns: Record<string, AddOnDraft>;
  /** "Move all" chosen for the start's move (D25): the rest of the plan moves with it at Save. */
  moveAll: boolean;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const countText = (value: unknown): string => (typeof value === "number" && Number.isFinite(value) ? String(value) : "");

/** "14:00" from a stored "14:00" or "14:00:00"; the stored words otherwise. */
export function clockText(value: unknown): string {
  const raw = text(value);
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : raw;
}

/** A time as typed, read as HH:MM ("1500", "9.30", "9:30" → "15:00", "09:30"); null when it is no time of day. */
export function typedClockOf(value: string): string | null {
  const raw = value.trim().replace(/[.h]/, ":");
  const m = /^(\d{1,2}):?(\d{2})$/.exec(raw);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const minuteOfClock = (clock: string | null): number | null => {
  if (!clock) return null;
  const [h, m] = clock.split(":").map(Number);
  return h! * 60 + m!;
};

/** The room as the print and the calendar preview read it: the typed room, else the park's room it names. */
export function roomOf(beo: EventRead): string {
  return text(beo.locationText) || text(beo.location?.name);
}

/** The host as the window names it: "employee:<id>", "user:<id>", "role:<id>", or "". */
export function hostKeyOf(host: EventRead["partyHost"]): string {
  if (!host) return "";
  if (host.assignmentMode === "ROLE" && host.assignedRoleId) return `role:${host.assignedRoleId}`;
  if (host.assignedEmployeeId) return `employee:${host.assignedEmployeeId}`;
  if (host.assignedUserId) return `user:${host.assignedUserId}`;
  if (host.assignedRoleId) return `role:${host.assignedRoleId}`;
  return "";
}

export function secondHostKeyOf(host: EventRead["partyHost"]): string {
  if (host?.backupEmployeeId) return `employee:${host.backupEmployeeId}`;
  if (host?.backupUserId) return `user:${host.backupUserId}`;
  return "";
}

/** A host key as the route takes it: `{ type, id }`, or null for none. */
export function hostOfKey(key: string): { type: "employee" | "user" | "role"; id: string } | null {
  const m = /^(employee|user|role):(.+)$/.exec(key);
  return m ? { type: m[1] as "employee" | "user" | "role", id: m[2]! } : null;
}

/** The Event window's draft from the read of the moment it opens (seeded once). */
export function eventDraftOf(beo: EventRead): EventDraft {
  return {
    child: text(beo.childName),
    turns: countText(beo.kidTurningAge),
    date: text(beo.eventDate).slice(0, 10),
    start: clockText(beo.startTime),
    end: clockText(beo.endTime),
    room: roomOf(beo),
    kids: countText(beo.numChildren),
    adults: countText(beo.numAdults),
    xKids: countText(beo.expectedExtraKids),
    xAdults: countText(beo.expectedExtraAdults),
    socks: isSocksArrangement(beo.socksArrangement) ? beo.socksArrangement : "",
    socksNote: text(beo.socksNote),
    booking: text(beo.bookingName),
    phone: text(beo.whatsappPhoneRaw),
    colour: text(beo.color),
    host: hostKeyOf(beo.partyHost),
    host2: secondHostKeyOf(beo.partyHost),
    supportingHosts: beo.partyHost?.supportingHosts ?? {},
    pkg: text(beo.packageSnapshot?.templateId),
    reapply: false,
    addOns: {},
    moveAll: false,
  };
}

/** The draft's fields in the words a person knows them by ("Your changes are on top: start, kids"). */
export const EVENT_FIELD_WORDS: Readonly<Record<keyof EventDraft, string>> = {
  child: "birthday child",
  turns: "age",
  date: "date",
  start: "start",
  end: "end",
  room: "room",
  kids: "kids",
  adults: "adults",
  xKids: "extra kids expected",
  xAdults: "extra adults expected",
  socks: "socks",
  socksNote: "socks note",
  booking: "booking name",
  phone: "WhatsApp number",
  colour: "calendar colour",
  host: "party host",
  host2: "second host",
  supportingHosts: "birthday hosts",
  pkg: "package",
  reapply: "package copied again",
  addOns: "add-ons and extras",
  moveAll: "moving the whole plan",
};

// ─── Money as typed (only the add-ons' prices and the Other extra's, D10, D11) ─────

/** "1,500" or "1500.50" baht as satang; null when it is no amount. */
export function satangOfBaht(typed: string): number | null {
  const raw = typed.replace(/[฿,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const satang = Math.round(Number(raw) * 100);
  return Number.isSafeInteger(satang) && satang <= 100_000_000 ? satang : null;
}

/** Satang as the window shows a price to change: "1,500", "1,500.50". */
export function bahtTextOf(satang: number | null | undefined): string {
  return bahtOfSatang(Number(satang) || 0).replace("฿", "");
}

// ─── The package and its add-ons ────────────────────────────────────────────

/** One add-on row as the window shows it: the line, as stored (or as the package starts it), with the person's changes. */
export interface AddOnRow {
  /** The draft's key: the party's line id, or "t:<package line id>" after a package change. */
  key: string;
  /** The line's name as stored or typed. */
  label: string;
  qty: string;
  price: string;
  billable: boolean;
  /** The "Other extra (type its price)" line (M4, D10): its name and price are typed on the party. */
  typed: boolean;
  /** Not bought: count 0. */
  unused: boolean;
}

/** The draft with one add-on row changed: the fields changed are held over what the row held of the person's before. */
export function addOnChangeOf(draft: EventDraft, key: string, change: AddOnDraft): EventDraft {
  return { ...draft, addOns: { ...draft.addOns, [key]: { ...(draft.addOns[key] ?? {}), ...change } } };
}

/** The add-on lines of the package as the party holds it now (the snapshot), or as the chosen package starts them. */
export function addOnRowsOf(input: {
  draft: EventDraft;
  seed: EventDraft;
  snapshotItems: readonly SnapshotItemRead[];
  /** The lines of the package the draft names, in Settings (to know the typed line, and to start a package chosen in the window). */
  packageLines: readonly PackageLineRead[] | null;
}): AddOnRow[] {
  const { draft, seed, snapshotItems, packageLines } = input;
  const fresh = draft.pkg !== seed.pkg || draft.reapply;
  const typedLines = new Set((packageLines ?? []).filter((l) => l.nameTypedPerParty).map((l) => l.id));
  const rows: AddOnRow[] = [];
  if (!draft.pkg) return rows;
  if (fresh) {
    for (const line of [...(packageLines ?? [])].filter((l) => !l.included).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))) {
      const key = `t:${line.id}`;
      const typed = !!line.nameTypedPerParty;
      const held = draft.addOns[key];
      const base = { qty: countText(line.qtyDefault ?? 0) || "0", price: bahtTextOf(line.defaultUnitPrice), billable: line.billableByDefault !== false, label: text(line.label) };
      const row = { ...base, ...(held ?? {}) };
      rows.push({ key, label: row.label, qty: row.qty, price: row.price, billable: row.billable, typed, unused: (Number(row.qty) || 0) === 0 });
    }
    return rows;
  }
  for (const item of [...snapshotItems].filter((i) => !i.included).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))) {
    const typed = !!item.sourceTemplateLineItemId && typedLines.has(item.sourceTemplateLineItemId);
    const held = draft.addOns[item.id];
    const base = { qty: countText(item.qty ?? 0) || "0", price: bahtTextOf(item.unitPrice), billable: item.billable !== false, label: text(item.label) };
    const row = { ...base, ...(held ?? {}) };
    rows.push({ key: item.id, label: row.label, qty: row.qty, price: row.price, billable: row.billable, typed, unused: (Number(row.qty) || 0) === 0 });
  }
  return rows;
}

/** What the package includes, for the line under the picker: "12 kids + 4 adults · Included: play, programme, cake". */
export function packageLineWordsOf(pkg: { kidsIncluded?: number | null; adultsIncluded?: number | null; includedSummary?: string | null } | null | undefined): string | null {
  if (!pkg) return null;
  const allowance = beoPackageAllowanceOf(pkg);
  const included = text(pkg.includedSummary);
  const words = [allowance, included ? `Included: ${included}` : ""].filter(Boolean).join(" · ");
  return words || null;
}

/** "The package includes 12 kids + 4 adults. 2 kids beyond the package, priced at the POS." (C-Overview's guests hint). */
export function guestsHintOf(draft: EventDraft, pkg: { kidsIncluded?: number | null; adultsIncluded?: number | null } | null | undefined): string | null {
  if (!pkg) return null;
  const allowance = beoPackageAllowanceOf(pkg);
  if (!allowance) return null;
  const kids = Number(draft.kids) || 0;
  const adults = Number(draft.adults) || 0;
  const beyond: string[] = [];
  if (typeof pkg.kidsIncluded === "number" && kids > pkg.kidsIncluded) beyond.push(`${kids - pkg.kidsIncluded} ${kids - pkg.kidsIncluded === 1 ? "kid" : "kids"}`);
  if (typeof pkg.adultsIncluded === "number" && adults > pkg.adultsIncluded) beyond.push(`${adults - pkg.adultsIncluded} ${adults - pkg.adultsIncluded === 1 ? "adult" : "adults"}`);
  const more = beyond.length ? ` ${beyond.join(" and ")} beyond the package, priced at the POS.` : "";
  return `The package includes ${allowance}.${more}`;
}

// ─── D25: the start moved ───────────────────────────────────────────────────

/** "+60 min", "−30 min" (a minus sign, as the boards write it). */
export const signedMinutes = (minutes: number): string => `${minutes > 0 ? "+" : "−"}${Math.abs(minutes)} min`;

/** How far the start moved from `base` (both times of day); null when either is no time or it did not move. */
export function startMoveOf(base: string, start: string): number | null {
  const a = minuteOfClock(typedClockOf(base));
  const b = minuteOfClock(typedClockOf(start));
  if (a === null || b === null || a === b) return null;
  return b - a;
}

/** The end moved with the plan; null when it is no time or would pass midnight. */
export function shiftedClockOf(clock: string, minutes: number): string | null {
  const at = minuteOfClock(typedClockOf(clock));
  if (at === null) return null;
  const moved = at + minutes;
  if (moved < 0 || moved >= 24 * 60) return null;
  return `${String(Math.floor(moved / 60)).padStart(2, "0")}:${String(moved % 60).padStart(2, "0")}`;
}

// ─── The Save ───────────────────────────────────────────────────────────────

/** Why the draft cannot be sent, in the editor's words; null when it can. */
export function eventRefusalOf(draft: EventDraft, eventType: string | null | undefined, rows: readonly AddOnRow[]): string | null {
  const start = typedClockOf(draft.start);
  if (!draft.start.trim()) return needsStartTimeLine(eventType);
  if (!start) return START_TIME_NOT_A_TIME;
  if (draft.end.trim()) {
    const end = typedClockOf(draft.end);
    if (!end) return "The end time must be a time such as 17:00, or empty.";
    if (minuteOfClock(end)! <= minuteOfClock(start)!) return "End time must be after start time";
  }
  if (draft.date.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(draft.date.trim())) return "The date is a day such as 2026-12-12.";
  for (const [value, what, max] of [
    [draft.turns, "The age", 120],
    [draft.kids, "The number of kids", 9999],
    [draft.adults, "The number of adults", 9999],
    [draft.xKids, "The extra kids expected", 999],
    [draft.xAdults, "The extra adults expected", 999],
  ] as const) {
    if (value.trim() && (!/^\d+$/.test(value.trim()) || Number(value) > max)) return `${what} is a whole number from 0 to ${max.toLocaleString("en-US")}, or empty.`;
  }
  if (draft.socks === "other" && draft.socksNote.length > SOCKS_NOTE_MAX) return `The socks note is at most ${SOCKS_NOTE_MAX} characters.`;
  for (const row of rows) {
    if (row.unused && !(row.key in draft.addOns)) continue;
    if (!/^\d+$/.test(row.qty.trim()) || Number(row.qty) > 9999) return `The count of "${row.label || "an add-on"}" is a whole number from 0 to 9,999.`;
    if (satangOfBaht(row.price) === null) return `The price of "${row.label || "an add-on"}" is an amount in baht, such as 500.`;
    if (row.typed && !row.unused && !row.label.trim()) return "Type the extra's name.";
  }
  return null;
}

const countOrNull = (value: string): number | null => (value.trim() ? Number(value.trim()) : null);
const textOrNull = (value: string): string | null => (value.trim() ? value.trim() : null);

/**
 * The body of `PUT /api/events/:eventId/beo/parts/event` (PART_ROUTES.md 4): the Event part's
 * version and only what changed; null when nothing did. Never a field of another part.
 */
export function eventBodyOf(input: {
  draft: EventDraft;
  seed: EventDraft;
  versions: PartVersions;
  eventType: string | null | undefined;
  rows: readonly AddOnRow[];
  /** The rows as the package starts them (after a package change) or as stored: what an add-on's change is measured against. */
  baseRows: readonly AddOnRow[];
}): Record<string, unknown> | null {
  const { draft, seed, versions, eventType, rows, baseRows } = input;
  const event: Record<string, unknown> = {};
  const birthday = (eventType ?? "birthday") === "birthday";
  const differs = (key: keyof EventDraft) => draft[key] !== seed[key];
  if (birthday && differs("child")) event.childName = textOrNull(draft.child);
  if (birthday && differs("turns")) event.kidTurningAge = countOrNull(draft.turns);
  if (differs("date") && draft.date.trim()) event.eventDate = draft.date.trim();
  const clockNow = (value: string) => typedClockOf(value) ?? value.trim();
  if (clockNow(draft.start) !== clockNow(seed.start)) event.startTime = clockNow(draft.start);
  if (clockNow(draft.end) !== clockNow(seed.end)) event.endTime = typedClockOf(draft.end);
  if (differs("room")) event.locationText = textOrNull(draft.room);
  if (differs("kids")) event.numChildren = countOrNull(draft.kids);
  if (differs("adults")) event.numAdults = countOrNull(draft.adults);
  if (differs("xKids")) event.expectedExtraKids = countOrNull(draft.xKids);
  if (differs("xAdults")) event.expectedExtraAdults = countOrNull(draft.xAdults);
  if (differs("socks")) event.socksArrangement = draft.socks || null;
  if (differs("socksNote") || (differs("socks") && draft.socks !== "other" && seed.socksNote)) event.socksNote = draft.socks === "other" ? textOrNull(draft.socksNote) : null;
  if (differs("booking")) event.bookingName = textOrNull(draft.booking);
  if (differs("phone")) event.whatsappPhoneRaw = textOrNull(draft.phone);
  if (eventType === "studio_event" && differs("colour")) event.color = textOrNull(draft.colour);

  const body: Record<string, unknown> = { version: versions.event ?? "" };
  if (Object.keys(event).length > 0) body.event = event;
  if (differs("host")) body.partyHost = hostOfKey(draft.host);
  if (differs("host2")) {
    const second = hostOfKey(draft.host2);
    body.secondHost = second && second.type !== "role" ? second : null;
  }
  if (birthday && differs("supportingHosts")) {
    const changes = Object.fromEntries(BEO_HOST_GROUPS.flatMap((group) => {
      const held = seed.supportingHosts[group] ?? [];
      const chosen = draft.supportingHosts[group] ?? [];
      const same = held.length === chosen.length && chosen.every((person, index) => beoHostKey(person) === beoHostKey(held[index]!));
      return same ? [] : [[group, chosen]];
    }));
    if (Object.keys(changes).length) body.supportingHosts = changes;
  }

  const fresh = draft.pkg !== seed.pkg || draft.reapply;
  if (draft.pkg !== seed.pkg) body.package = draft.pkg ? { templateId: draft.pkg } : null;
  else if (draft.reapply && draft.pkg) body.package = { templateId: draft.pkg, reapply: true };

  if (draft.pkg) {
    const addOns: Record<string, unknown>[] = [];
    for (const row of rows) {
      if (!(row.key in draft.addOns)) continue;
      const base = baseRows.find((b) => b.key === row.key);
      const change: Record<string, unknown> = {};
      const qty = Number(row.qty.trim()) || 0;
      const price = satangOfBaht(row.price) ?? 0;
      if (!base || qty !== (Number(base.qty) || 0)) change.qty = qty;
      if (!base || price !== (satangOfBaht(base.price) ?? 0)) change.unitPrice = price;
      if (!base || row.billable !== base.billable) change.billable = row.billable;
      if (row.typed && (!base || row.label.trim() !== base.label.trim()) && row.label.trim()) change.label = row.label.trim();
      if (Object.keys(change).length === 0) continue;
      addOns.push(fresh ? { templateLineId: row.key.slice(2), ...change } : { id: row.key, ...change });
    }
    if (addOns.length > 0) body.addOns = addOns;
  }

  if (draft.moveAll && "startTime" in event) {
    const minutes = startMoveOf(seed.start, draft.start);
    if (minutes !== null) body.movePlan = { minutes, foodVersion: versions.food ?? "", programmeVersion: versions.programme ?? "" };
  }
  return Object.keys(body).length > 1 ? body : null;
}

// ─── Rename (More, PART_ROUTES.md 14.4): the party's name, the Event part's `title` ───

/** Rename's draft: the party's name as typed. */
export interface RenameDraft {
  title: string;
}

/** The route's limit on a party's name (server/lib/beoPartBodies.ts). */
export const PARTY_NAME_MAX = 500;

/** What Rename refuses before sending, in words; null when it may be sent. */
export function renameRefusalOf(draft: RenameDraft): string | null {
  const name = draft.title.trim();
  if (!name) return "A party needs a name.";
  if (name.length > PARTY_NAME_MAX) return `The party's name is at most ${PARTY_NAME_MAX} characters.`;
  return null;
}

/** Rename's Save: the Event part's version and its name only (a field left out is not changed); null when the name is as it was. */
export function renameBodyOf({ draft, seed, versions }: { draft: RenameDraft; seed: RenameDraft; versions: PartVersions }): Record<string, unknown> | null {
  const name = draft.title.trim();
  return name === seed.title.trim() ? null : { version: versions.event ?? "", event: { title: name } };
}
