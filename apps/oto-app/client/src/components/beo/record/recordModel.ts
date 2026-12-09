import type { BeoSupportingHosts } from "@shared/beoSupportingHosts";
/**
 * SCRUM-1094 (BEO redesign story B, B2 and B3; BUILD_PLAN.md 4.1, 4.2, 4.6, 2.6):
 * WHAT THE RECORD SAYS, read from what the server answered.
 *
 * Pure: the header's two lines, the five key facts of the summary bar, the part list's
 * markers and the part the record opens on are all worked out here from the reads
 * (`GET /api/events/:eventId/beo` as story A left it, the POS's billing reading, the deposit
 * request's reading, the park's event statuses and the party's activities), so the checks
 * hold them without a browser and every screen reads them one way.
 *
 * Rules kept:
 *   - money is the POS's: the Deposit and Still to pay cells show the POS's figures as
 *     `GET /beo/till-billing` answers them (`tillFiguresOf`, `partyBillStateOf`), the
 *     same figures the POS's party page shows; when the POS cannot be reached they say so,
 *     never ฿0 (D31, 2.6); SCRUM-1167: a deposit the party holds is shown without a quote
 *     too, in a quote's words; only Still to pay then says why it has no figure;
 *   - the allergy is read only through the read's `allergy` (shared/beoAllergy.ts) and never
 *     says "all clear": with nothing recorded it says "Not recorded · Ask the family" (D8, 4.6);
 *   - a mark is a mark, never a block (4.2, R8).
 *
 * SCRUM-1116: each key fact and the party's status carry a `tone` (recordTones.ts: green settled,
 * amber waiting or needs a person, red an allergy recorded or refused, grey no information yet,
 * neutral a plain fact), decided here beside the words so every screen colours a fact one way.
 * The allergy with nothing recorded is amber, never green.
 */
import { adultsModeOf } from "@shared/kitchenAdults";
import { NO_ALLERGY_RECORDED, type BeoAllergy } from "@shared/beoAllergy";
import { bahtOfSatang, openAdditionalBillsOf, partyBillStateOf, tillFiguresOf, type TillBillingReading } from "@shared/tillBilling";
import { posDepositSatangOf, type PartyDepositReading, type PartyDepositRequest } from "@shared/partyDeposit";
import { PARTY_BOOKING_LABEL_WORDS, partyBookingLabelOf, guestOrdersPaidByLineOf } from "@shared/partyBookingLabel";
import type { RecordTone } from "./recordTones";

// ─── The parts ──────────────────────────────────────────────────────────────

export const RECORD_PARTS = ["event", "food", "programme", "notes", "money", "family"] as const;
export type RecordPart = (typeof RECORD_PARTS)[number];

export interface RecordPartInfo {
  id: RecordPart;
  /** The label in the part list and the pane's title (MINIMAL_BRIEF.md 2.8, exact). */
  label: string;
  /** The words a screen reader reads for the Edit button ("Edit Food and Drinks"). */
  spoken: string;
  /** The 8 px dot's colour: the four section colours; Money in ink-2; Family links none. */
  dot: string | null;
  /** The four parts that carry a marker; Money and Family links are read-only parts with none. */
  marked: boolean;
}

export const RECORD_PART_INFO: Readonly<Record<RecordPart, RecordPartInfo>> = {
  event: { id: "event", label: "Event", spoken: "Event", dot: "#C23E82", marked: true },
  food: { id: "food", label: "Food & Drinks", spoken: "Food and Drinks", dot: "#2C78C2", marked: true },
  programme: { id: "programme", label: "Programme", spoken: "Programme", dot: "#7A5CC8", marked: true },
  notes: { id: "notes", label: "Notes", spoken: "Notes", dot: "#A87800", marked: true },
  money: { id: "money", label: "Money", spoken: "Money", dot: "#4A433D", marked: false },
  family: { id: "family", label: "Family links", spoken: "Family links", dot: null, marked: false },
};

/** The list's two groups, split by a rule: the four parts, then Money and Family links. */
export const RECORD_PART_GROUPS: readonly (readonly RecordPart[])[] = [
  ["event", "food", "programme", "notes"],
  ["money", "family"],
];

// ─── The reads, as far as the record reads them ────────────────────────────

/** `GET /api/events/:eventId/beo`, as far as the frame reads it. Every field may be missing on an older party. */
export interface BeoRead {
  id: string;
  title?: string | null;
  eventType?: string | null;
  status?: string | null;
  branchId?: string | null;
  eventDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  childName?: string | null;
  kidTurningAge?: number | null;
  numChildren?: number | null;
  numAdults?: number | null;
  bookingName?: string | null;
  locationId?: string | null;
  locationText?: string | null;
  inboxConversationId?: string | null;
  /** SCRUM-1200: a party booked at a till: "B-1001", and the host's answer to who pays for what guests order during the party. */
  bookingNumber?: string | null;
  guestOrdersPaidBy?: string | null;
  beoStepsDoneAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  location?: { name?: string | null } | null;
  branch?: { name?: string | null; timezone?: string | null } | null;
  partyHost?: {
    assignedEmployeeId?: string | null;
    assignedUserId?: string | null;
    assignedRoleId?: string | null;
    resolvedUserId?: string | null;
    supportingHosts?: BeoSupportingHosts | null;
    updatedAt?: string | null;
  } | null;
  kitchenPlan?: {
    foodRequired?: boolean | null;
    menus?: unknown;
    setMenuEnabled?: boolean | null;
    setMenuTemplate?: { items?: unknown } | null;
    updatedAt?: string | null;
  } | null;
  barPlan?: { updatedAt?: string | null } | null;
  setupPlan?: {
    setupRequired?: boolean | null;
    setupResponsibleMode?: string | null;
    setupResponsibleUserId?: string | null;
    setupResponsibleRoleId?: string | null;
    setupResponsibleDepartmentId?: string | null;
    /** The editor's setup (`{ readyBy, responsible, responsibleId, responsibleType, simplifiedTasks }`), or an older plan's list. */
    setupTasks?: unknown;
    updatedAt?: string | null;
  } | null;
  billing?: { addOns?: unknown; updatedAt?: string | null; depositRequired?: boolean | null; depositAmount?: number | null; depositPaid?: boolean | null } | null;
  packageSnapshot?: { packageName?: string | null } | null;
  oneDeposit?: { amountThb?: number | null; date?: string | null } | null;
  allergy?: BeoAllergy | null;
  partVersions?: Partial<Record<"event" | "food" | "notes" | "programme", string>> | null;
}

/** An activity of the Programme (`GET /api/events/:eventId/beo/entertainment-items`), as far as the record reads it. */
export interface ActivityRead {
  id?: string;
  startTime?: string | null;
  customName?: string | null;
  notes?: string | null;
  /** SCRUM-1093 (M1, D28): run by an outside company, never charged. */
  outsideCompany?: boolean | null;
}

export interface RecordReads {
  beo: BeoRead;
  till?: TillBillingReading | null;
  deposit?: PartyDepositReading | null;
  /** The park group's event statuses (`GET /api/admin/event-statuses`): their names by value. */
  statuses?: readonly { value: string; name: string }[] | null;
  activities?: readonly ActivityRead[] | null;
  /** Now, for "Saved 15:42" (today) against "Saved 22 Nov, 15:42". */
  now: Date;
}

// ─── Dates and times ─────────────────────────────────────────────────────────

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CLOCK = /^([01]?\d|2[0-3]):([0-5]\d)(?::\d{2})?$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "14:00" from "14:00" or "14:00:00"; null when it is not a time. */
export function clockOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const m = CLOCK.exec(value.trim());
  return m ? `${m[1]!.padStart(2, "0")}:${m[2]}` : null;
}

const minuteOf = (clock: string | null): number | null => {
  if (!clock) return null;
  const [h, m] = clock.split(":").map(Number);
  return h! * 60 + m!;
};

/** A party's day as the record writes it: "Sat 12 Dec 2026" (long) or "Sat 12 Dec" (short). Null when it is not a day. */
export function partyDayOf(eventDate: unknown, withYear = true): string | null {
  if (typeof eventDate !== "string") return null;
  const m = DAY.exec(eventDate.trim().slice(0, 10));
  if (!m) return null;
  const at = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(at.getTime()) || at.getUTCDate() !== Number(m[3])) return null;
  const day = `${WEEKDAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  return withYear ? `${day} ${at.getUTCFullYear()}` : day;
}

/** "14:00–17:00" (an en dash), "14:00" with no end, null with no start. */
export function timesOf(startTime: unknown, endTime: unknown): string | null {
  const start = clockOf(startTime);
  if (!start) return null;
  const end = clockOf(endTime);
  return end ? `${start}–${end}` : start;
}

/** "3 h", "2 h 30 min", "45 min"; null when either time is missing or the end is not after the start. */
export function lengthOf(startTime: unknown, endTime: unknown): string | null {
  const a = minuteOf(clockOf(startTime));
  const b = minuteOf(clockOf(endTime));
  if (a === null || b === null || b <= a) return null;
  const h = Math.floor((b - a) / 60);
  const m = (b - a) % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

/** A moment on the park's clock: its day ("2026-12-02") and its words ("2 Dec", "15:42"). */
function parkClockOf(at: Date, timeZone: string): { day: string; short: string; clock: string; year: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  } catch {
    parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  return { day: `${year}-${get("month")}-${get("day")}`, short: `${day} ${MONTHS[month - 1]}`, clock: `${get("hour")}:${get("minute")}`, year };
}

const asDate = (value: unknown): Date | null => {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
};

const timeZoneOf = (beo: BeoRead): string => (typeof beo.branch?.timezone === "string" && beo.branch.timezone.trim() ? beo.branch.timezone.trim() : "Asia/Bangkok");

/** "15:42" when the moment is today on the park's clock; "22 Nov, 15:42" another day; "22 Nov 2025, 15:42" another year. */
export function parkMomentWords(at: Date, now: Date, timeZone: string): string {
  const then = parkClockOf(at, timeZone);
  const today = parkClockOf(now, timeZone);
  if (then.day === today.day) return then.clock;
  return then.year === today.year ? `${then.short}, ${then.clock}` : `${then.short} ${then.year}, ${then.clock}`;
}

/** "22 Nov" on the park's clock ("22 Nov 2025" in another year). */
function parkDayWords(at: Date, now: Date, timeZone: string): string {
  const then = parkClockOf(at, timeZone);
  return then.year === parkClockOf(now, timeZone).year ? then.short : `${then.short} ${then.year}`;
}

/** A stored day ("2026-11-23") as "23 Nov" (with its year when it is not this year's). */
function storedDayWords(value: unknown, now: Date, timeZone: string): string | null {
  if (typeof value !== "string") return null;
  const m = DAY.exec(value.trim().slice(0, 10));
  if (!m) return null;
  const year = Number(m[1]);
  const words = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}`;
  return year === parkClockOf(now, timeZone).year ? words : `${words} ${year}`;
}

const blank = (value: unknown): boolean => (typeof value === "string" ? value.trim() === "" : value === null || value === undefined);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ─── The header (4.2, MINIMAL_BRIEF.md 2.7) ──────────────────────────────────

const TYPE_WORDS: Readonly<Record<string, string>> = {
  birthday: "Birthday party",
  private_event: "Private event",
  school_group: "School group",
  studio_event: "One-off event",
  workshop: "Workshop",
  camp: "Camp",
};

/** The newest save of any part the read answers: the party, its plans, its billing, its host. */
export function lastSavedOf(beo: BeoRead): Date | null {
  const moments = [beo.updatedAt, beo.kitchenPlan?.updatedAt, beo.barPlan?.updatedAt, beo.setupPlan?.updatedAt, beo.billing?.updatedAt, beo.partyHost?.updatedAt]
    .map(asDate)
    .filter((at): at is Date => at !== null);
  if (moments.length === 0) return null;
  return new Date(Math.max(...moments.map((at) => at.getTime())));
}

export interface RecordHeaderWords {
  /** Line 1: the party's name ("ZZ TEST Mila turns 6"). */
  title: string;
  /** Line 1, after the name: "Sat 12 Dec 2026, 14:00–17:00". */
  when: string;
  /** Line 2's parts before the save state: "Birthday party", "Confirmed", "Booked from the inbox, 22 Nov". */
  status: string[];
  /** The kind of party, the first of `status` when known ("Birthday party"): a phone's line 2 leaves it out (C-Phone). */
  kind: string | null;
  /** SCRUM-1116: the party's status of `status` ("Confirmed") with its tone, drawn as a chip beside the kind. */
  state: { words: string; tone: RecordTone } | null;
  /** The rest of `status` after the kind and the state ("Booked from the inbox, 22 Nov"). */
  rest: string[];
  /** Line 2's last part: "Saved 15:42". */
  saved: string | null;
  /** The aria-label of the record's dialog. */
  dialogLabel: string;
}

/**
 * SCRUM-1116: the tone of a party's status, read from its value and the name the park gave it
 * (the park group names its own statuses): cancelled red (the party is off); tentative, pending,
 * an enquiry or on hold amber (a person confirms it); confirmed, upcoming, booked or completed
 * green (settled); anything else, "In progress" among them, neutral.
 */
export function partyStatusToneOf(value: string, words: string): RecordTone {
  const said = `${value} ${words}`.toLowerCase().replace(/[_-]+/g, " ");
  if (/\bcancel/.test(said)) return "red";
  if (/\b(tentative|pending|enquir|inquir|on hold|hold|waiting|draft|unconfirmed|not confirmed)/.test(said)) return "amber";
  if (/\b(confirmed|upcoming|booked|completed?|done)\b/.test(said)) return "green";
  return "neutral";
}

export function headerOf(reads: RecordReads): RecordHeaderWords {
  const { beo, now } = reads;
  const tz = timeZoneOf(beo);
  const title = !blank(beo.title) ? String(beo.title).trim() : "Party";
  const day = partyDayOf(beo.eventDate);
  const times = timesOf(beo.startTime, beo.endTime);
  const when = [day, times].filter(Boolean).join(", ") || "No date set";
  const status: string[] = [];
  const type = TYPE_WORDS[beo.eventType ?? ""];
  if (type) status.push(type);
  let state: RecordHeaderWords["state"] = null;
  // SCRUM-1200: a birthday not cancelled, completed or under way reads its booking label, derived
  // from the deposit paid (shared/partyBookingLabel.ts): "Pending deposit" amber, "Confirmed" green.
  // The stored status is not changed and every other party reads it as before.
  const label = partyBookingLabelOf({ eventType: beo.eventType, status: beo.status, depositThb: beo.oneDeposit?.amountThb });
  if (label) {
    const said = PARTY_BOOKING_LABEL_WORDS[label];
    status.push(said);
    state = { words: said, tone: label === "confirmed" ? "green" : "amber" };
  } else if (!blank(beo.status)) {
    const value = String(beo.status);
    const named = reads.statuses?.find((s) => s.value === value)?.name;
    const words = (named ?? value.replace(/_/g, " ")).trim();
    if (words) {
      const said = words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();
      status.push(said);
      state = { words: said, tone: partyStatusToneOf(value, words) };
    }
  }
  const rest: string[] = [];
  if (!blank(beo.bookingNumber)) rest.push(`Booking ${String(beo.bookingNumber).trim()}`);
  const depositRule = guestOrdersPaidByLineOf(beo.guestOrdersPaidBy);
  if (depositRule) rest.push(depositRule);
  const created = asDate(beo.createdAt);
  if (created) rest.push(beo.inboxConversationId ? `Booked from the inbox, ${parkDayWords(created, now, tz)}` : `Added ${parkDayWords(created, now, tz)}`);
  status.push(...rest);
  const savedAt = lastSavedOf(beo);
  return {
    title,
    when,
    status,
    kind: type ?? null,
    state,
    rest,
    saved: savedAt ? `Saved ${parkMomentWords(savedAt, now, tz)}` : null,
    dialogLabel: `BEO for ${title}`,
  };
}

// ─── The summary bar (4.2, MINIMAL_BRIEF.md 3.C) ─────────────────────────────

export type SummaryCellId = "when" | "guests" | "allergy" | "deposit" | "still";

export interface SummaryCell {
  id: SummaryCellId;
  label: string;
  value: string;
  sub: string;
  /** The part the cell jumps to. */
  part: RecordPart;
  /** The cell's accessible name: its words, then where it goes. */
  aria: string;
  /**
   * SCRUM-1116: the cell's light tint (recordTones.ts). When and Guests neutral; Allergy red when
   * recorded, amber when none is (never green); Deposit green paid, amber asked and unpaid or its
   * link expired or the BEO asks one, grey with no figure or none taken; Still to pay amber when
   * something is owed, green when nothing is, grey with no figure.
   */
  tone: RecordTone;
  /** The allergy cell's state: recorded (red) or none recorded (amber, never green). */
  allergyState?: "recorded" | "none_recorded";
  /** A money cell that has no figure from the POS. */
  noFigure?: boolean;
  /**
   * The same fact on two short lines for an upright tablet (boards/C-TabletUpright: "Sat 12 Dec" /
   * "14:00–17:00 · 3 h", "12 kids" / "10 adults", "23 Nov · link", "POS at 15:42"). Absent: as wide.
   */
  upright?: { value: string; sub: string };
  /** The phone's overview (boards/C-Phone: "14:00–17:00" / "Sat 12 Dec · Party Room A"). Absent: as wide. */
  phone?: { value: string; sub: string };
}

/** "Allergy · …" words for the summary and its cell: the first line, then the rest or where to read it. */
function allergyCellOf(allergy: BeoAllergy | null | undefined): Pick<SummaryCell, "value" | "sub" | "allergyState"> {
  if (!allergy || allergy.state !== "recorded" || !allergy.text) {
    return { value: "Not recorded", sub: "Ask the family", allergyState: "none_recorded" };
  }
  const lines = allergy.text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const [first, ...rest] = lines;
  return { value: first ?? allergy.text, sub: rest.length ? rest.join(" · ") : "See Food & Drinks", allergyState: "recorded" };
}

/** The deposit requests the reading holds, newest first. */
function depositRequestsOf(reading: PartyDepositReading | null | undefined): PartyDepositRequest[] {
  if (!reading || reading.status !== "ok") return [];
  const all = [reading.answer.current, ...reading.answer.history].filter((r): r is PartyDepositRequest => !!r);
  const seen = new Set<string>();
  return all.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

/**
 * SCRUM-1167 (B1 of the check at Robinson Chalong, 4 Dec): the deposit the party holds when the
 * platform answers with no figures (no quote, a park not linked, an event it never settles; a
 * platform not reached says "POS not reachable" instead, as before), in satang: the BEO's one
 * deposit (typed by a manager, or written back by the platform for a link paid or a deposit taken at
 * the POS), or what was paid by link and at the POS together when that is more (a write-back still
 * on its way: the platform's own figure reads the same, `depositWithFacts`). 0 with none.
 */
export function heldDepositSatangOf(beo: Pick<BeoRead, "oneDeposit">, deposit: PartyDepositReading | null | undefined): number {
  const typed = Math.max(0, Math.round(Number(beo.oneDeposit?.amountThb) || 0)) * 100;
  if (!deposit || deposit.status !== "ok") return typed;
  const byLink = depositRequestsOf(deposit).filter((r) => r.state === "paid").reduce((sum, r) => sum + r.amountSatang, 0);
  return Math.max(typed, byLink + posDepositSatangOf(deposit.answer));
}

/** The words for the POS not answering a money figure (2.6: "POS not reachable", never ฿0). */
export const POS_NOT_REACHABLE = "POS not reachable";
export const NOT_SETTLED_AT_THE_POS = "Not settled at the POS";
/** SCRUM-1116: a money cell with no quote points to Money, where the POS's reason is said whole. */
export const NO_QUOTE_WHY = "Why: see Money";

/**
 * The Deposit cell for a deposit of `depositSatang`: the POS's figure with a quote, the deposit the
 * party holds without one (SCRUM-1167). One set of words, so a party reads the same either way.
 */
function depositCellOf(reads: RecordReads, depositSatang: number): SummaryCell {
  const { beo, now } = reads;
  const tz = timeZoneOf(beo);
  const requests = depositRequestsOf(reads.deposit);
  const paidByLink = requests.find((r) => r.state === "paid");
  let depositValue: string;
  let depositSub: string;
  let depositShort: string | null = null;
  let depositTone: RecordTone;
  if (depositSatang > 0) {
    depositValue = `${bahtOfSatang(depositSatang)} paid`;
    const day = storedDayWords(beo.oneDeposit?.date, now, tz) ?? (paidByLink?.paidAt ? parkDayWords(new Date(paidAt(paidByLink)), now, tz) : null);
    // SCRUM-1100 (H1, D32 A): a deposit taken at the POS (cash or bank transfer) is named there.
    const atPos = reads.deposit?.status === "ok" && posDepositSatangOf(reads.deposit.answer) > 0;
    const how = [atPos ? "at the POS" : null, paidByLink ? "payment link" : null].filter(Boolean).join(" and ") || "recorded in the BEO";
    depositSub = [day, how].filter(Boolean).join(" · ");
    depositShort = [day, [atPos ? "POS" : null, paidByLink ? "link" : null].filter(Boolean).join(" and ") || "in the BEO"].filter(Boolean).join(" · ");
    depositTone = "green";
  } else {
    depositValue = "No deposit";
    const asked = requests.find((r) => r.state === "requested");
    const sentOn = asked ? asDate(asked.requestedAt) : null;
    // SCRUM-1116: the newest request ran out unpaid, or the BEO asks a deposit no link has asked for yet.
    const expired = !asked && requests[0]?.state === "expired";
    const billing = beo.billing ?? null;
    const beoAsks = billing?.depositRequired && !billing.depositPaid && typeof billing.depositAmount === "number" && billing.depositAmount > 0 ? billing.depositAmount : null;
    const sentWords = `Link sent${sentOn ? ` ${parkDayWords(sentOn, now, tz)}` : ""}`;
    depositSub = asked
      ? `${sentWords}, not paid yet`
      : expired
        ? "Link expired, not paid"
        : beoAsks !== null
          ? `The BEO asks ${bahtOfSatang(beoAsks * 100)}`
          : "None taken yet";
    // A narrow cell's shorter line (a tablet, an upright tablet: "Link sent 23 Nov").
    depositShort = asked ? sentWords : expired ? "Link expired" : beoAsks !== null ? `BEO asks ${bahtOfSatang(beoAsks * 100)}` : "None taken yet";
    depositTone = asked || expired || beoAsks !== null ? "amber" : "grey";
  }
  return {
    id: "deposit", label: "Deposit", value: depositValue, sub: depositSub, part: "money", aria: `Deposit: ${depositValue}${depositSub ? `, ${depositSub}` : ""}. Open Money`, tone: depositTone,
    ...(depositShort !== null ? { upright: { value: depositValue, sub: depositShort } } : {}),
  };
}

function moneyCellsOf(reads: RecordReads): [SummaryCell, SummaryCell] {
  const { beo, now } = reads;
  const tz = timeZoneOf(beo);
  const till = reads.till ?? null;
  const figures = tillFiguresOf(till);
  const readAt = till && till.status === "ok" ? asDate(till.readAt) : null;
  const fromPos = readAt ? `From the POS at ${parkMomentWords(readAt, now, tz)}` : "From the POS";

  if (!figures) {
    // SCRUM-1116: the POS's reason for no quote is long; the cells never cut it, they say where it
    // is said whole ("Why: see Money", the Money part's note), and a narrow cell says it shorter.
    const noQuote = till?.status === "ok" && till.billing.state === "no_quote";
    const [value, sub] = !till
      ? ["Reading the POS…", "From the POS"]
      : till.status === "not_a_party"
        ? [NOT_SETTLED_AT_THE_POS, "This event is not billed at the POS"]
        : noQuote
          ? ["No quote from the POS", NO_QUOTE_WHY]
          : [POS_NOT_REACHABLE, "Try again from Money"];
    const short = !till
      ? null
      : till.status === "not_a_party"
        ? { value: "Not at the POS", sub: "Not billed there" }
        : noQuote
          ? { value: "No POS quote", sub: NO_QUOTE_WHY }
          : null;
    const narrow = short ? { upright: short, phone: short } : {};
    const aria = (label: string) => `${label}: ${value}. ${noQuote && till?.status === "ok" ? (till.billing.noQuote?.message ?? "The POS cannot price this party yet") : sub}. Open Money`;
    // SCRUM-1167 (B1): a deposit the party holds is shown with no figures too, in the words it has
    // with a quote; only what is still to pay cannot be known. Before the POS answers, and when it
    // could not be reached (D31: never a figure of the app's own in its place), as before.
    const held = till && till.status !== "not_reachable" ? heldDepositSatangOf(beo, reads.deposit) : 0;
    return [
      held > 0
        ? depositCellOf(reads, held)
        : { id: "deposit", label: "Deposit", value, sub, part: "money", aria: aria("Deposit"), tone: "grey", noFigure: true, ...narrow },
      { id: "still", label: "Still to pay", value, sub, part: "money", aria: aria("Still to pay"), tone: "grey", noFigure: true, ...narrow },
    ];
  }

  // Deposit: the POS's figure (the party's one deposit, as the POS's party page shows it).
  const deposit = depositCellOf(reads, figures.depositSatang);

  // Still to pay: the quote's balance before the party is settled; the sale's outstanding and
  // every open additional bill after it, read as every BEO screen reads it (shared/tillBilling.ts
  // `partyBillStateOf`): never below nothing, as the POS's party page shows a deposit larger than
  // the bill (Outstanding ฿0, never "-฿2,975").
  const open = openAdditionalBillsOf(till);
  const outstanding = partyBillStateOf(till)?.outstandingSatang ?? 0;
  const stillValue = figures.kind === "sale" && outstanding <= 0 ? "Paid" : bahtOfSatang(outstanding);
  const stillSub = open.words ? `${open.words} · ${fromPos.charAt(0).toLowerCase()}${fromPos.slice(1)}` : fromPos;
  // An upright tablet's two short lines (C-TabletUpright: "23 Nov · link", "POS at 15:42").
  const stillShort = open.words ? open.words : readAt ? `POS at ${parkMomentWords(readAt, now, tz)}` : "From the POS";
  // SCRUM-1116: amber while something is owed, green when nothing is.
  const stillTone: RecordTone = outstanding > 0 ? "amber" : "green";

  return [
    deposit,
    { id: "still", label: "Still to pay", value: stillValue, sub: stillSub, part: "money", aria: `Still to pay: ${stillValue}, ${stillSub}. Open Money`, tone: stillTone, upright: { value: stillValue, sub: stillShort } },
  ];
}

const paidAt = (r: PartyDepositRequest): string => r.paidAt ?? r.requestedAt;

/** The room: the typed room, else the park's room it names; null with neither. */
function roomWordsOf(beo: BeoRead): string | null {
  if (!blank(beo.locationText)) return String(beo.locationText).trim();
  if (!blank(beo.location?.name)) return String(beo.location!.name).trim();
  return null;
}

export function summaryOf(reads: RecordReads): SummaryCell[] {
  const { beo } = reads;
  const shortDay = partyDayOf(beo.eventDate, false);
  const times = timesOf(beo.startTime, beo.endTime);
  const whenValue = [shortDay, times].filter(Boolean).join(", ") || "Not set";
  // The typed room first, as the Staff BEO and the calendar preview read it (the Event window writes it).
  const room = roomWordsOf(beo) ?? "Room not set";
  const length = lengthOf(beo.startTime, beo.endTime);
  const whenSub = [room, length].filter(Boolean).join(" · ");
  const kids = Number(beo.numChildren) || 0;
  const adults = Number(beo.numAdults) || 0;
  const guestsValue = `${plural(kids, "kid", "kids")} · ${plural(adults, "adult", "adults")}`;
  const pkg = !blank(beo.packageSnapshot?.packageName) ? String(beo.packageSnapshot!.packageName).trim() : "No package";
  const allergy = allergyCellOf(beo.allergy);
  const [deposit, still] = moneyCellsOf(reads);
  // The upright tablet's two short lines and the phone's overview (C-TabletUpright, C-Phone).
  const whenUpright = { value: shortDay ?? "Not set", sub: [times, length].filter(Boolean).join(" · ") || "No time set" };
  const roomShort = roomWordsOf(beo);
  const whenPhone = { value: times ?? "No time set", sub: [shortDay ?? "No date set", roomShort].filter(Boolean).join(" · ") };
  const guestsUpright = { value: plural(kids, "kid", "kids"), sub: plural(adults, "adult", "adults") };
  return [
    { id: "when", label: "When", value: whenValue, sub: whenSub, part: "event", aria: `When: ${whenValue}, ${whenSub}. Open Event`, tone: "neutral", upright: whenUpright, phone: whenPhone },
    { id: "guests", label: "Guests", value: guestsValue, sub: pkg, part: "event", aria: `Guests: ${guestsValue}, ${pkg}. Open Event`, tone: "neutral", upright: guestsUpright },
    // SCRUM-1116: red when an allergy is recorded; amber when none is ("Not recorded · Ask the family"), never green.
    { id: "allergy", label: "Allergy", ...allergy, part: "food", aria: `Allergy: ${allergy.value}. ${allergy.sub}. Open Food and Drinks`, tone: allergy.allergyState === "recorded" ? "red" : "amber" },
    deposit,
    still,
  ];
}

// ─── The markers (4.2, MINIMAL_BRIEF.md 2.9) ─────────────────────────────────

/** One reason a part needs attention. Marks are never blocks. */
export interface AttentionItem {
  part: RecordPart;
  /** A stable key a pane uses to put the attention dot after the field's label. */
  key: string;
  words: string;
}

export type PartMarker =
  /** ✓, "Complete". */
  | { kind: "done" }
  /** The attention dot and "1 open" / "2 open". */
  | { kind: "open"; count: number }
  /** The attention dot and "2 to check" (AI values not checked: story J). */
  | { kind: "to_check"; count: number }
  /** "Changed": a window's draft not saved (story C sets it). */
  | { kind: "changed" }
  /** Money and Family links: no marker. */
  | { kind: "none" };

/** The set menu's choice groups the kitchen plan holds no choice for (the family's choices not in). */
export function openMenuChoicesOf(kitchenPlan: BeoRead["kitchenPlan"]): string[] {
  if (!kitchenPlan || kitchenPlan.foodRequired === false || !kitchenPlan.setMenuEnabled) return [];
  const items = Array.isArray(kitchenPlan.setMenuTemplate?.items) ? (kitchenPlan.setMenuTemplate!.items as unknown[]) : [];
  const groups = items
    .map((raw) => (raw && typeof raw === "object" ? (raw as { id?: unknown; type?: unknown; label?: unknown }) : {}))
    .filter((g) => g.type === "choice_group" && typeof g.id === "string");
  if (groups.length === 0) return [];
  // Matched as the server matches them (server/lib/setMenuResolve.ts, setMenuChoicesOfKitchenPlan):
  // the set-menu lines of the kids' list when it holds one, else the adults'; a line of a group
  // by its groupId, or (saved before groupId) by the note "(<group>)".
  const menus = kitchenPlan.menus && typeof kitchenPlan.menus === "object" && !Array.isArray(kitchenPlan.menus) ? (kitchenPlan.menus as Record<string, unknown>) : {};
  type Line = { itemName?: unknown; notes?: unknown; source?: unknown; groupId?: unknown };
  const setLines = (list: unknown): Line[] =>
    Array.isArray(list) ? (list.filter((l) => l && typeof l === "object" && (l as Line).source === "set_menu") as Line[]) : [];
  const kids = setLines(menus.kids);
  const lines = kids.length > 0 ? kids : setLines(menus.adults);
  return groups
    .filter((group) => {
      const label = typeof group.label === "string" ? group.label : "";
      return !lines.some((line) => {
        const named = typeof line.itemName === "string" && line.itemName.trim().length > 0;
        if (!named) return false;
        const groupId = typeof line.groupId === "string" ? line.groupId.trim() : "";
        if (groupId) return groupId === group.id;
        return typeof line.notes === "string" && line.notes.trim() === `(${label})`;
      });
    })
    .map((group) => (typeof group.label === "string" && group.label.trim() ? group.label.trim() : "A choice"));
}

/**
 * Whether the setup plan names who sets up: the editor's "Who" (its words or the person it
 * picked, kept in `setupTasks`, as the Save and the Food & Drinks part route write it), or an
 * older plan's person, role or department columns.
 */
export function setupResponsibleSetOf(setup: BeoRead["setupPlan"]): boolean {
  if (!setup) return false;
  const tasks = setup.setupTasks && typeof setup.setupTasks === "object" && !Array.isArray(setup.setupTasks) ? (setup.setupTasks as Record<string, unknown>) : {};
  return !blank(tasks.responsible) || !blank(tasks.responsibleId)
    || !blank(setup.setupResponsibleUserId) || !blank(setup.setupResponsibleRoleId) || !blank(setup.setupResponsibleDepartmentId);
}

/** Every reason a part needs attention, in the order the parts are listed. */
export function attentionOf(reads: RecordReads): AttentionItem[] {
  const { beo } = reads;
  const items: AttentionItem[] = [];
  const add = (part: RecordPart, key: string, words: string) => items.push({ part, key, words });

  // Event: today's required values (UX_BRIEF.md 4.3): date, start, child, age, room, guests,
  // booking name, party host. A private event has no birthday child.
  const birthday = (beo.eventType ?? "birthday") === "birthday";
  if (!partyDayOf(beo.eventDate)) add("event", "eventDate", "Date not set");
  if (!clockOf(beo.startTime)) add("event", "startTime", "Start not set");
  if (birthday && blank(beo.childName)) add("event", "childName", "Birthday child not set");
  if (birthday && (beo.kidTurningAge === null || beo.kidTurningAge === undefined)) add("event", "kidTurningAge", "Age not set");
  if (blank(beo.locationId) && blank(beo.locationText)) add("event", "room", "Room not set");
  if (!(Number(beo.numChildren) > 0)) add("event", "numChildren", "Guests not set");
  if (blank(beo.bookingName)) add("event", "bookingName", "Booking name not set");
  const host = beo.partyHost;
  if (!host || (blank(host.assignedEmployeeId) && blank(host.assignedUserId) && blank(host.assignedRoleId) && blank(host.resolvedUserId) && !host.supportingHosts?.birthday?.length)) {
    add("event", "partyHost", "Party host not set");
  }

  // Food & Drinks: no allergy recorded; adults' food not chosen; a menu choice not made; an
  // empty printed field ("Who sets up: Not set", R8).
  if (!beo.allergy || beo.allergy.state !== "recorded") add("food", "allergy", "Allergy not asked yet");
  const food = beo.kitchenPlan?.foodRequired !== false;
  // A read with no word of the steps (a server from before story A) reads as an older party: never "not chosen".
  const steps = "beoStepsDoneAt" in beo ? { beoStepsDoneAt: beo.beoStepsDoneAt } : undefined;
  if (food && adultsModeOf(beo.kitchenPlan?.menus, steps) === "unset") {
    add("food", "adultsMode", "Adults' food not chosen");
  }
  for (const group of openMenuChoicesOf(beo.kitchenPlan)) add("food", `choice:${group}`, `${group}: not chosen yet`);
  const setup = beo.setupPlan;
  if (setup?.setupRequired !== false && !setupResponsibleSetOf(setup)) {
    add("food", "setupResponsible", "Who sets up: not set");
  }

  // Programme: an activity with no time cannot take its place in the list.
  for (const activity of reads.activities ?? []) {
    if (!clockOf(activity.startTime)) add("programme", `activity:${activity.id ?? ""}`, "An activity has no time");
  }
  return items;
}

/** One marker per part (2.9): ✓ when nothing is open; Money and Family links none. */
export function markersOf(reads: RecordReads, changed: ReadonlySet<RecordPart> = new Set()): Record<RecordPart, PartMarker> {
  const attention = attentionOf(reads);
  const out = {} as Record<RecordPart, PartMarker>;
  for (const part of RECORD_PARTS) {
    if (!RECORD_PART_INFO[part].marked) {
      out[part] = { kind: "none" };
      continue;
    }
    if (changed.has(part)) {
      out[part] = { kind: "changed" };
      continue;
    }
    const count = attention.filter((item) => item.part === part).length;
    out[part] = count > 0 ? { kind: "open", count } : { kind: "done" };
  }
  return out;
}

/** SCRUM-1116: a marker's tone: "1 open" and "2 to check" amber, ✓ green; "Changed" and none have no tint. */
export function markerToneOf(marker: PartMarker): RecordTone | null {
  if (marker.kind === "open" || marker.kind === "to_check") return "amber";
  if (marker.kind === "done") return "green";
  return null;
}

/** The marker's words: "1 open", "2 to check", "Changed"; null for ✓ and none. */
export function markerWords(marker: PartMarker): string | null {
  if (marker.kind === "open") return `${marker.count} open`;
  if (marker.kind === "to_check") return `${marker.count} to check`;
  if (marker.kind === "changed") return "Changed";
  return null;
}

/** The part list item's accessible name: "Food & Drinks, 1 open item", "Event, complete". */
export function markerSpoken(part: RecordPart, marker: PartMarker): string {
  const label = RECORD_PART_INFO[part].label;
  if (marker.kind === "open") return `${label}, ${marker.count} open ${marker.count === 1 ? "item" : "items"}`;
  if (marker.kind === "to_check") return `${label}, ${marker.count} to check`;
  if (marker.kind === "changed") return `${label}, changed, not saved`;
  if (marker.kind === "done") return `${label}, complete`;
  return label;
}

/** The part the record opens on: the first with a mark, else Event (MINIMAL_BRIEF.md 3.C). */
export function firstPartOf(markers: Record<RecordPart, PartMarker>): RecordPart {
  return RECORD_PARTS.find((part) => markers[part].kind === "open" || markers[part].kind === "to_check") ?? "event";
}

/** What the record says with nothing recorded, never "all clear" (re-exported for the panes). */
export { NO_ALLERGY_RECORDED };
