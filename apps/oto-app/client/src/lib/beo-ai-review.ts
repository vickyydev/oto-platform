import { partyDayOf } from "@shared/partyPackageTotal";
import {
  adultsFoldedAsKidsLineWords,
  adultsFoldedOnOwnMenuWords,
  adultsFoldedWords,
  adultsLinesRepeatKids,
  allergiesMerged,
  allergyLinesOf,
  allergySaidIn,
  foodNamesFor,
  laterLineWins,
  setMenuOptionOf,
  tillItemOf,
  type BeoAiAdultsMode,
  type BeoAiApproveBody,
  type BeoAiCakeMode,
  type BeoAiExtra,
  type BeoAiFrom,
  type BeoAiMenu,
  type BeoAiMenuLine,
  type BeoAiOrigin,
  type BeoAiPackage,
  type BeoAiReadLine,
  type BeoAiRequestKind,
  type BeoAiReview,
  type BeoAiSetMenuItem,
  type BeoAiStepKey,
  type BeoAiTotal,
} from "@shared/beoAiFill";
import { EXPECTED_EXTRA_MAX, type SocksArrangement } from "@shared/beoGuestsSocks";
import { paidLinesKeptWords, type BeoPaidLineKept } from "@shared/beoPaidLines";
import { PROGRAMME_ROW_WORDS } from "@shared/beoProgramme";
import { aiFillDateLine, type AiFillDateLine } from "./beo-ai-date";

/**
 * THE AI FILL'S REVIEW IN EDIT MODE (SCRUM-815), its state and what it sends.
 *
 * Create BEO's AI Fill proposes the BEO from the whole conversation, matched
 * to the park's catalogue (`BeoAiReview`). The review shows it as the BEO's
 * own sections, editable: every field starts at the proposal (the family's
 * values as defaults, the later line winning where two spoke — the team's
 * confirmation over the family's earlier lines) and carries its source; a
 * field the reviewer changes is theirs ("changed here"). A line the
 * catalogue lacks waits for a decision (keep it as a free line, or leave it
 * out) before "Approve and create" can be pressed; nothing is written before
 * it is. The date the confirmation names sits beside the booked one and is
 * applied only when ticked (SCRUM-814).
 *
 * SCRUM-827 — ONE PASS. The rest of the BEO (the title, the booking name and
 * location, the special requests, decoration and activities, the setup plan,
 * the POS box, the timeline's steps and the team) used to open in a second
 * preview after the approval. It is in this review now (`details`), each
 * field with its source, and Approve and create writes it all at once.
 * Nothing typed is overwritten (SCRUM-826's rule): a text field the BEO
 * already holds keeps its value, with the chat's offered beside it to take
 * with one press; only a field the reviewer leaves different from what the
 * BEO holds is sent. Pure, so the app's check holds it.
 */

export type BeoAiDecision = "keep" | "drop" | null;

/** A value, where it came from, and whether the reviewer changed it. */
export interface Reviewed<T> {
  value: T;
  from: BeoAiFrom | null;
  changed: boolean;
}

/**
 * SCRUM-827: a text field of the rest of the BEO. `held` is what the BEO
 * holds now (null when nothing), `chat` what the fill proposed (null when it
 * proposed nothing). The value starts at the held text when there is one,
 * else at the chat's; "Use the chat's" puts the chat's in.
 */
export interface ReviewText extends Reviewed<string> {
  held: string | null;
  /**
   * What the SAVED BEO holds (null when nothing): `held` is the form's live
   * text, typed but perhaps unsaved. Approve and create writes a value that
   * differs from the saved one — so text typed before the review is written
   * as it stands, not lost to the read-back — and never a saved value over
   * itself.
   */
  saved: string | null;
  chat: string | null;
  /** The line the chat's text is from (the latest, where several), and every line it came from (a joined field may hold the family's and the team's). */
  chatFrom: BeoAiFrom | null;
  froms: BeoAiFrom[];
}

export interface ReviewMenuLine {
  key: string;
  menu: BeoAiMenu;
  billing?: BeoAiMenuLine["billing"];
  fixedSetItem?: BeoAiMenuLine["fixedSetItem"];
  itemName: string;
  quantity: number;
  productCode: string | null;
  matchedName: string | null;
  notInMenu: boolean;
  chatPrice: number | null;
  from: BeoAiFrom | null;
  changed: boolean;
  /** A line the menu does not have: kept as a free line, or left out. Null until decided. */
  decision: BeoAiDecision;
  /** SCRUM-904: the chat's note on the dish ("no cheese"), written on its line; absent when none. */
  notes?: string;
  /**
   * SCRUM-946: the price written on the line, in baht for each item (the till
   * charges an EXTRA at it times the quantity): the chat's price when it names
   * one; null writes none. The reviewer may change it.
   */
  price: number | null;
  /**
   * Where the price shown came from: the chat, the till's weekday price for its item (SCRUM-944,
   * as the till menu's picker writes it), or the reviewer ("staff"); null with none.
   */
  priceFrom: "chat" | "till" | "staff" | null;
  /**
   * SCRUM-926: the catalogue's names of the options that share this line's
   * till code ("Fried rice (Veggie)", "Fried rice (Chicken)"…), present only
   * when there are several: `matchedName` is the one chosen, and a line with
   * none chosen waits for staff to choose it (`undecidedOptions`).
   */
  options?: string[];
  /**
   * SCRUM-958: the set menu's choice group an adults' line is a dish of: the
   * adults' own SET line of that dish (no price, not charged), its option
   * `matchedName`. Absent on every other line.
   */
  setMenuItemId?: string;
  /** SCRUM-958: the total the chat gives for several of the dish, named in the line's reason. */
  chatTotal?: { amount: number; quantity: number };
  /** SCRUM-1170: a bar line's table (the record's "who it is for"); absent: for everyone. */
  audience?: "kids" | "adults" | "everyone";
}

export interface ReviewEntertainment {
  key: string;
  /** Null on a line the entertainment menu does not have. */
  templateId: string | null;
  name: string;
  quantity: number;
  chatPrice: number | null;
  billable?: boolean;
  notInCatalogue: boolean;
  from: BeoAiFrom | null;
  changed: boolean;
  decision: BeoAiDecision;
  /** SCRUM-904: the show's time (HH:MM): approved, an Entertainment Act at that time too. */
  time?: string;
  /**
   * SCRUM-1099 (D28): a show the park's list does not have (the chat says an outside company runs
   * it, or the family books it): kept, it is an activity of the programme marked "Outside company",
   * with its time and `note`, never charged and never Special Requests text.
   */
  outsideCompany?: boolean;
  /** SCRUM-1099 (D28): the activity's note (the chat's other words about the show, "until 16:15"). */
  note?: string;
  /**
   * SCRUM-1099 (D27, D29): the time of the activity the BEO already holds by this name, when the
   * chat gives another ("AI suggests 16:00, now 15:00"); absent when none or the same.
   */
  heldTime?: string;
  /** SCRUM-1099: the person took the chat's time over the held one; until then the held time stays. */
  moveTime?: boolean;
  /**
   * SCRUM-1170: what a show of the park's list costs on this party in all, in baht, when the text
   * gives its own total for it and the list's price is "from" a price or one for each
   * ("Make & Take for 14 children: 1,400"); null where the list's price for one is the price.
   */
  total?: number | null;
  /** SCRUM-1170: the text's own total for the show, for the totals the review compares. */
  chatTotal?: { amount: number; quantity: number };
}

/**
 * SCRUM-1170: a charge of the text that is no dish, drink or show (entry tickets, a table
 * reservation, a cake service fee), for the Event's "Add-ons and extras" as a typed line with its
 * price. `total` is the line's own, in baht; null while the text gives it no price (it is then
 * kept in the notes for the team, unless a price is typed here).
 */
export interface ReviewExtra {
  key: string;
  name: string;
  quantity: number;
  unitPrice: number | null;
  total: number | null;
  note?: string;
  from: BeoAiFrom | null;
  changed: boolean;
}

/**
 * SCRUM-1099 (D22): a moment of the chat's own that no field holds (a piñata at 13:30), proposed as an
 * activity of the programme at its time; removed from the list when left out.
 */
export interface ReviewActivity {
  key: string;
  name: string;
  time: string;
  from: BeoAiFrom | null;
  changed: boolean;
  /** The time of the activity the BEO holds by this name, when it is another (offered, never applied silently). */
  heldTime?: string;
  moveTime?: boolean;
  /** SCRUM-1127: the activity's note (the rest of a long name the chat gave); absent when the chat gave none. */
  note?: string;
}

/**
 * SCRUM-1099 (D23): the chat's words on a moment the BEO makes ("photos at the photo zone" on Guests
 * arrive), written only where the moment has none (`held` names what it has).
 */
export interface ReviewStepWords {
  key: string;
  moment: BeoAiStepKey;
  time: string;
  words: string;
  from: BeoAiFrom | null;
  changed: boolean;
  /** The words a manager already put on the moment: they stay, and these are not written. */
  held: string | null;
}

export interface ReviewOtherLine {
  key: string;
  text: string;
  chatPrice: number | null;
  from: BeoAiFrom;
  decision: BeoAiDecision;
}

/** SCRUM-827: a setup task, a POS line item or a timeline step the chat gave; removed from the list when left out. */
export interface ReviewLine {
  key: string;
  label: string;
  /** A task's notes; a line item's kind ("included" | "extra"); a step's time (HH:MM). */
  extra: string;
  from: BeoAiFrom | null;
  changed: boolean;
  /** SCRUM-904: a POS line item's price in whole baht, only as the chat names it. */
  price?: number | null;
}

/** What AI Fill proposes for a BEO field that assigns somebody (server/lib/beoTeamProposals.ts). */
export type ReviewTeamMatch = { kind: "employee" | "department"; id: string; label: string };
export interface ReviewTeamProposal {
  asked: string;
  match: ReviewTeamMatch | null;
  why: "no_match" | "several" | "same_as_party_host" | "host_list_not_employees" | null;
  /** SCRUM-904: the chat's line that names them, with its words (the reason line under the row). */
  from?: BeoAiFrom | null;
}
export type ReviewTeamField = "partyHost" | "entertainmentHost" | "setupResponsible";
export type ReviewTeamProposals = Record<ReviewTeamField, ReviewTeamProposal | null>;

export const REVIEW_TEAM_FIELDS: Array<{ field: ReviewTeamField; label: string }> = [
  { field: "partyHost", label: "Party Host" },
  { field: "entertainmentHost", label: "Entertainment Host" },
  { field: "setupResponsible", label: "Setup Who" },
];

/** Why a name the message gave is not proposed, in the review's words. */
export function reviewTeamUnmatchedText(field: ReviewTeamField, why: ReviewTeamProposal["why"]): string {
  const typed = field === "setupResponsible";
  switch (why) {
    case "several":
      return typed
        ? "matches more than one person at this park: it goes in as typed text; pick the person in the form to link them."
        : "matches more than one person at this park: choose the host in the form.";
    case "same_as_party_host":
      return "is the same person as the party host: choose another in the form.";
    case "host_list_not_employees":
      return "this park group's host list is not its employees: choose the host in the form.";
    default:
      return typed
        ? "matches nobody at this park: it goes in as typed text."
        : "matches nobody at this park: choose the host in the form.";
  }
}

/** SCRUM-827: the rest of the BEO, as the review holds it. */
export interface ReviewDetails {
  title: ReviewText;
  bookingName: ReviewText;
  locationText: ReviewText;
  specialRequests: ReviewText;
  activities: ReviewText;
  decoration: ReviewText;
  setupReadyBy: ReviewText;
  setupResponsible: ReviewText;
  setupTasks: ReviewLine[];
  posName: ReviewText;
  posNotes: ReviewText;
  posItems: ReviewLine[];
  /**
   * Before SCRUM-1099: the chat's timed steps as typed rows. Always empty now (D22): a step of a
   * proposal from before the rule opens as an activity (`programmeActivities`).
   */
  timeline: ReviewLine[];
  /** SCRUM-1099 (D22): the chat's own moments, as activities of the programme. Optional: a state made before this rule holds none. */
  programmeActivities?: ReviewActivity[];
  /** SCRUM-1099 (D23): the chat's words on the moments the BEO makes. */
  stepWords?: ReviewStepWords[];
  /**
   * SCRUM-1099 (D8): the party's one Allergies box: what it holds, with the chat's allergies it does
   * not hold yet added under it. Approve and create adds them; nothing there is taken away.
   */
  allergies?: ReviewText;
  /** The people the message named, matched to the park's roster; assigned only where ticked. */
  team: { proposals: ReviewTeamProposals; accepted: ReviewTeamField[] };
  /** SCRUM-904: the family's WhatsApp number and the setup plan's notes, held text never overwritten. */
  whatsapp: ReviewText;
  setupNotes: ReviewText;
  /** SCRUM-1030: the kitchen plan's Kitchen Notes, held text never overwritten. */
  kitchenNotes: ReviewText;
}

export interface BeoAiReviewState {
  packageId: Reviewed<string | null>;
  /** Quantities of the chosen package's add-ons, by line id. */
  addOns: Record<string, Reviewed<number>>;
  setMenuId: Reviewed<string | null>;
  /**
   * The chosen options of each choice group, by the group's id (none: empty):
   * one for a group of one choice, any of its options for a group that takes several.
   */
  choices: Record<string, Reviewed<string[]>>;
  menuLines: ReviewMenuLine[];
  entertainment: ReviewEntertainment[];
  otherLines: ReviewOtherLine[];
  childName: Reviewed<string> | null;
  numChildren: Reviewed<number> | null;
  numAdults: Reviewed<number> | null;
  startTime: Reviewed<string> | null;
  endTime: Reviewed<string> | null;
  /**
   * SCRUM-787: `mode` null is a cake whose type the chat does not say: the BEO keeps its own.
   * SCRUM-904: how many cakes, whether it comes with the package and its price, present only as the chat says them.
   */
  cake: Reviewed<{ mode: BeoAiCakeMode | null; notes: string; time: string; quantity?: number; included?: boolean; price?: number }> | null;
  deposit: Reviewed<{ amount: number; paid: boolean; date: string }> | null;
  /**
   * SCRUM-814: the date the confirmation names beside the booked one; null when it names none.
   * SCRUM-904: the conversation's own date first (its words and its line), the ruling's read for a gap.
   */
  date: (AiFillDateLine & { from?: BeoAiFrom | null }) | null;
  /** SCRUM-904: the age the child turns, as the chat gives it. */
  childAge: Reviewed<number> | null;
  /** SCRUM-904: when the kids' and the adults' food is served, and when the bar serves the drinks. */
  kidsFoodTime: Reviewed<string> | null;
  adultsFoodTime: Reviewed<string> | null;
  barServiceTime: Reviewed<string> | null;
  /**
   * SCRUM-1031: the expected extra children and adults the family states, and the socks
   * arrangement (one of the editor's options; `note` with "other"); null where the chat gives
   * none. Optional: a state made before this rule holds none.
   */
  expectedExtraKids?: Reviewed<number> | null;
  expectedExtraAdults?: Reviewed<number> | null;
  socks?: Reviewed<{ arrangement: SocksArrangement | null; note: string }> | null;
  /**
   * SCRUM-1099 (D6): the adults' food as the chat says it (Own menu, Same as kids, No adults' food),
   * or null: not chosen, and the BEO's own mode stays. Optional: a state made before this rule.
   */
  adultsMode?: Reviewed<BeoAiAdultsMode | null>;
  /**
   * SCRUM-1099 (D6, D27; the review's finding): the chat's adults' food beside another the BEO holds
   * chosen already ("AI suggests Same as kids, now Own menu"): offered, never applied silently, since
   * turning "Own menu" off drops the adults' own dishes staff typed. `adultsMode` opens not chosen (the
   * BEO's stays) and takes the chat's only when the person ticks it.
   */
  adultsModeOffer?: { chat: BeoAiAdultsMode; held: BeoAiAdultsMode; from: BeoAiFrom | null };
  /** The read date replaces the booked one only when this is ticked (and they differ). */
  useDate: boolean;
  /** SCRUM-827: the rest of the BEO, in the same pass. */
  details: ReviewDetails;
  /** SCRUM-1170: the charges that are no dish, drink or show. Optional: a state made before this rule holds none. */
  extras?: ReviewExtra[];
  /**
   * SCRUM-1170: the deposit the text says was paid, where the party's park types its deposits:
   * Approve and create writes it as the party's deposit. Null where the POS takes deposits, or
   * the text names no amount (`BeoAiProposal.depositRead.notice` says what to do then).
   */
  typedDeposit?: Reviewed<{ amount: number; date: string }> | null;
  /** SCRUM-1170: the numbers of the text's lines the reviewer put in the notes for the team ("Put in notes"). */
  notedLines?: number[];
  bookedDate?: string | null;
}

/** SCRUM-827: what the BEO's form holds now of the rest, so nothing typed is overwritten. */
export interface ReviewHeld {
  title: string;
  bookingName: string;
  locationText: string;
  specialRequests: string;
  activities: string;
  decoration: string;
  setupReadyBy: string;
  setupResponsible: string;
  posName: string;
  posNotes: string;
  /** SCRUM-904: the family's WhatsApp number and the setup plan's notes (absent from a caller before this rule: nothing held). */
  whatsapp?: string;
  setupNotes?: string;
  /** SCRUM-1030: the kitchen plan's Kitchen Notes (absent from a caller before this rule: nothing held). */
  kitchenNotes?: string;
  /**
   * SCRUM-1099 (D8): the party's Allergies box. Absent: what the review was read with
   * (`BeoAiReview.held.allergies`), the box being no field of the side-sheet form.
   */
  allergies?: string;
}
export const NOTHING_HELD: ReviewHeld = {
  title: "",
  bookingName: "",
  locationText: "",
  specialRequests: "",
  activities: "",
  decoration: "",
  setupReadyBy: "",
  setupResponsible: "",
  posName: "",
  posNotes: "",
  whatsapp: "",
  setupNotes: "",
  kitchenNotes: "",
};

let seq = 0;
const key = (prefix: string) => `${prefix}_${++seq}`;
const fresh = <T>(value: T, from: BeoAiFrom | null): Reviewed<T> => ({ value, from, changed: false });
const asRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const sameText = (a: string, b: string) => a.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ") === b.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

export function savedReviewFieldsOf(data: unknown): ReviewHeld {
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const saved = asRecord(data);
  const sp = asRecord(saved?.setupPlan);
  const tasks = asRecord(sp?.setupTasks);
  const pd = asRecord(saved?.partyDetails);
  return {
    title: s(saved?.title),
    bookingName: s(saved?.bookingName) || s(saved?.parentName),
    locationText: s(saved?.locationText),
    specialRequests: s(saved?.specialRequests),
    activities: s(saved?.activities),
    decoration: s(saved?.decoration),
    setupReadyBy: s(sp?.readyBy) || s(tasks?.readyBy),
    setupResponsible: s(sp?.responsible) || s(tasks?.responsible),
    posName: s(pd?.packageName),
    posNotes: s(pd?.notes),
    whatsapp: s(saved?.whatsappPhoneRaw) || s(saved?.whatsappPhoneE164),
    setupNotes: s(sp?.setupNotes),
    kitchenNotes: s(asRecord(saved?.kitchenPlan)?.kitchenNotes),
  };
}

/** The saved fields used to place a programme step, keep a held final message and skip duplicate lines. */
export function recordFillBaseline(data: Record<string, unknown>) {
  const kitchen = asRecord(data.kitchenPlan);
  const menus = asRecord(kitchen?.menus);
  const setup = asRecord(data.setupPlan);
  const tasks = asRecord(setup?.setupTasks);
  return {
    event: {
      childName: data.childName, eventType: data.eventType, internalStaffNotes: data.internalStaffNotes,
      startTime: data.startTime, endTime: data.endTime, kidsFoodTime: menus?.kidsFoodTime,
      adultsFoodTime: menus?.adultsFoodTime, barServiceTime: asRecord(data.barPlan)?.serviceTime,
    },
    setupPlan: {
      readyBy: setup?.readyBy || tasks?.readyBy,
      simplifiedTasks: setup?.simplifiedTasks ?? tasks?.simplifiedTasks ?? setup?.setupTasks,
    },
    kitchenPlan: { cakeTime: kitchen?.cakeTime, cakeMode: kitchen?.cakeMode },
    partyDetails: { items: asRecord(data.partyDetails)?.items },
  };
}


/** SCRUM-827: a text field of the rest: the held value stands, else the chat's. */
function reviewText(
  held: string | undefined,
  chat: { value: string; from: BeoAiFrom } | null,
  froms: BeoAiFrom[] = chat ? [chat.from] : [],
  saved: string | undefined = held,
): ReviewText {
  const heldText = held?.trim() ? held.trim() : null;
  const savedText = saved?.trim() ? saved.trim() : null;
  const chatText = chat?.value.trim() ? chat.value.trim() : null;
  const value = heldText ?? chatText ?? "";
  // A held value the chat gives as well wears the chat's mark: it is that line's value.
  const isChats = chatText !== null && (heldText === null || sameText(heldText, chatText));
  return { value, from: isChats ? chat!.from : null, changed: false, held: heldText, saved: savedText, chat: chatText, chatFrom: chat?.from ?? null, froms };
}
/**
 * SCRUM-1099 (D8): the Allergies box as the review shows it: what the box holds, with each allergy
 * the chat names that it does not hold yet added under it ("merged, never overwritten"). Its mark is
 * the chat's latest line when the chat adds one; the value is what Approve and create adds.
 */
function allergiesText(held: string, chat: Array<{ text: string; from: BeoAiFrom }>, saved: string): ReviewText {
  const heldText = held.trim() ? held.trim() : null;
  // Each of the chat's allergies the box does not say yet (its lead-in aside), once, in the chat's order.
  const value = allergiesMerged(heldText, chat.map((r) => r.text.trim()).join("\n"));
  const added = chat.filter((r) => !allergySaidIn(heldText, r.text));
  const chatText = chat.length > 0 ? chat.map((r) => r.text.trim()).join("\n") : null;
  const latest = chat.length > 0 ? chat.reduce((a, r) => (laterLineWins(r.from, a) ? r.from : a), chat[0]!.from) : null;
  return {
    value,
    from: added.length > 0 ? latest : null,
    changed: false,
    held: heldText,
    saved: saved.trim() ? saved.trim() : null,
    chat: chatText,
    chatFrom: latest,
    froms: distinctFroms(chat.map((r) => r.from)),
  };
}

/**
 * SCRUM-946: the words a line says, in order, case and punctuation aside (a
 * Thai word keeps its marks), with the lead-in words before what it says left
 * out: "Allergy: Important: she is allergic to peanuts" says "she is allergic
 * to peanuts".
 */
const LEAD_IN = new Set(["allergy", "allergies", "important", "note", "notes", "nb", "please", "pls", "also", "and", "ps", "fyi", "btw", "attention", "reminder", "สำคัญ", "หมายเหตุ", "важно", "внимание", "также", "примечание"]);
const wordsOf = (t: string): string[] => t.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
export function saidWordsOf(line: string): string[] {
  const words = wordsOf(line);
  let at = 0;
  while (at < words.length - 1 && LEAD_IN.has(words[at]!)) at += 1;
  return words.slice(at);
}
/**
 * SCRUM-946: whether typed text already says a line — the line's words (its
 * lead-in aside) stand in the text in that order, whatever the case, the
 * punctuation or the lead-in either is written with (the 12 November proof:
 * "Allergy: Important: she is allergic to peanuts" was offered beside
 * "Allergy: she is allergic to peanuts").
 */
export function saysAlready(held: string, line: string): boolean {
  const said = saidWordsOf(line).join(" ");
  if (!said) return true;
  return ` ${wordsOf(held).join(" ")} `.includes(` ${said} `);
}

/** SCRUM-1099 (D8): an allergy is the Allergies box's, no longer Special Requests'. */
const HELD_OF_KIND: Record<BeoAiRequestKind, keyof ReviewHeld> = { special_request: "specialRequests", decoration: "decoration", activity: "activities", allergy: "allergies" };

type ChatRequest = BeoAiReview["proposal"]["details"]["requests"][number];
/**
 * SCRUM-904: the chat's requests a field holds, in the order it shows them.
 * SCRUM-1099 (D8, in place of the 12 November decision that put the allergies FIRST in Special
 * Requests): Special Requests holds the special requests only; the allergies are the Allergies
 * box's (`allergyRequestsOf`).
 */
export function requestsOfField(requests: ChatRequest[], kind: Exclude<BeoAiRequestKind, "allergy">): ChatRequest[] {
  if (kind !== "special_request") return requests.filter((r) => r.kind === kind);
  // A special request that only says an allergy again ("Also: one of the kids is lactose intolerant!")
  // is that allergy's, in the Allergies box: never a Special requests line as well.
  const allergies = requests.filter((r) => r.kind === "allergy");
  return requests.filter((r) => r.kind === "special_request" && !allergies.some((a) => saysAlready(a.text, r.text)));
}
/** SCRUM-1099 (D8): the chat's allergies, each in its own words, for the Allergies box. */
export function allergyRequestsOf(requests: ChatRequest[]): ChatRequest[] {
  return requests.filter((r) => r.kind === "allergy");
}
/**
 * SCRUM-904: a request's line as the field holds it. SCRUM-1099 (D8): an allergy is a line of the
 * Allergies box in its own words; the box needs no "Allergy:" in front of it.
 */
export const requestLineText = (r: Pick<ChatRequest, "kind" | "text">): string => r.text;

/** The chat's requests of one kind, joined one per line, with every line they came from. */
function requestsText(requests: BeoAiReview["proposal"]["details"]["requests"], kind: Exclude<BeoAiRequestKind, "allergy">): { value: string; from: BeoAiFrom } | null {
  const lines = requestsOfField(requests, kind);
  if (lines.length === 0) return null;
  return { value: lines.map(requestLineText).join("\n"), from: lines.reduce((a, r) => (laterLineWins(r.from, a) ? r.from : a), lines[0]!.from) };
}
const distinctFroms = (froms: BeoAiFrom[]): BeoAiFrom[] => {
  const out: BeoAiFrom[] = [];
  for (const f of froms) if (!out.some((o) => o.source === f.source)) out.push(f);
  return out;
};

/**
 * The review as it opens: the proposal, every field with its source. `fill`
 * is the free-text fill read beside it (its date, SCRUM-814, and the team the
 * message named), `bookedDate` the date the form holds, `held` what the
 * form holds of the rest and `saved` what the saved BEO holds of it — the
 * form's own when not given (SCRUM-827).
 */
export function initialReviewState(
  review: BeoAiReview,
  opts: { fill?: unknown; bookedDate?: string | null; held?: ReviewHeld; saved?: ReviewHeld } = {},
): BeoAiReviewState {
  const p = review.proposal;
  const addOns: BeoAiReviewState["addOns"] = {};
  for (const a of p.addOns) addOns[a.lineId] = fresh(a.quantity, a.from);
  // Every option the proposal gives a group; the group's source is its latest one's.
  const choices: BeoAiReviewState["choices"] = {};
  for (const c of p.setMenu?.choices ?? []) {
    const had = choices[c.itemId];
    choices[c.itemId] = had && !had.value.includes(c.option) ? fresh([...had.value, c.option], laterFrom(had.from, c.from)) : had ?? fresh([c.option], c.from);
  }
  const sourced = <T>(f: { value: T; from: BeoAiFrom } | undefined) => (f ? fresh(f.value, f.from) : null);
  const held = opts.held ?? NOTHING_HELD;
  // What the saved BEO holds; the form's live text when the caller gives no saved one.
  const saved = opts.saved ?? held;
  const d = p.details;
  // SCRUM-904: the family's number the chat gives is offered only when it is another number than the form's.
  const chatPhone = p.event.whatsapp && !samePhone(held.whatsapp ?? "", p.event.whatsapp.value) ? p.event.whatsapp : null;
  // SCRUM-946: a line that writes out the WhatsApp number the form holds, or the one the WhatsApp
  // row writes (the chat's, when the form holds none), is that number: never a Special requests
  // line as well. Another number the chat gives stays a request until the reviewer takes it for
  // the WhatsApp row (`withWhatsappRow`): never lost.
  const requests = requestsBesidePhones(d.requests, [held.whatsapp, held.whatsapp?.trim() ? held.whatsapp : chatPhone?.value]);
  const requestLine = (kind: Exclude<BeoAiRequestKind, "allergy">) => {
    const field = HELD_OF_KIND[kind];
    return reviewText(held[field], requestsText(requests, kind), distinctFroms(requestsOfField(requests, kind).map((r) => r.from)), saved[field]);
  };
  const text = (field: keyof ReviewHeld, chat: { value: string; from: BeoAiFrom } | null) => reviewText(held[field], chat, undefined, saved[field]);
  // SCRUM-1099 (D27): an activity the BEO holds by a name, and its time, for a chat time offered beside it.
  const heldActivities = review.held?.activities ?? [];
  const heldTimeOf = (name: string, time: string | undefined): { heldTime?: string } => {
    const at = heldActivities.find((a) => sameText(a.name, name))?.time ?? null;
    return at && time && at !== time ? { heldTime: at } : {};
  };
  const proposals = asRecord(asRecord(opts.fill)?.proposals);
  const teamProposals: ReviewTeamProposals = { partyHost: null, entertainmentHost: null, setupResponsible: null };
  for (const { field } of REVIEW_TEAM_FIELDS) {
    const t = asRecord(proposals?.[field]);
    if (t && typeof t.asked === "string") teamProposals[field] = t as unknown as ReviewTeamProposal;
  }
  return {
    packageId: fresh(p.package?.templateId ?? null, p.package?.from ?? null),
    addOns,
    setMenuId: fresh(p.setMenu?.templateId ?? null, p.setMenu?.from ?? null),
    choices,
    menuLines: p.menuLines.map((l) => {
      // SCRUM-926: the options sharing the line's code, for staff to choose where the chat does not say.
      const options = !l.notInMenu && l.productCode ? optionsOfCode(review, l.productCode, p.setMenu?.templateId ?? null) : [];
      return {
        key: key("menu"),
        menu: l.menu,
        itemName: l.itemName,
        quantity: l.quantity,
        productCode: l.productCode,
        matchedName: l.matchedName,
        notInMenu: l.notInMenu,
        chatPrice: l.chatPrice,
        ...(l.billing ? { billing: l.billing } : {}),
        ...(l.fixedSetItem ? { fixedSetItem: l.fixedSetItem } : {}),
        from: l.from,
        changed: false,
        // SCRUM-1170: a dish the POS menu lacks is kept as a typed line unless the reviewer leaves it out.
        decision: l.notInMenu ? ("keep" as const) : null,
        ...(l.notes ? { notes: l.notes } : {}),
        ...(options.length > 1 ? { options } : {}),
        // SCRUM-958: the adults' SET line of a set-menu dish, and a total the chat gives.
        ...(l.setMenuItemId ? { setMenuItemId: l.setMenuItemId } : {}),
        ...(l.chatTotal ? { chatTotal: l.chatTotal } : {}),
        ...(l.audience ? { audience: l.audience } : {}),
        // SCRUM-946: the chat's price is the line's, per item, as it will be written. SCRUM-944: else
        // the till's weekday price for a dish or drink the till sells, as its picker writes an EXTRA.
        ...priceOfLine(review, l),
      };
    }),
    entertainment: p.entertainment.map((e) => ({
      key: key("ent"),
      templateId: e.templateId,
      name: e.name,
      quantity: e.quantity,
      chatPrice: e.chatPrice,
      notInCatalogue: e.notInCatalogue,
      from: e.from,
      changed: false,
      // SCRUM-1170: a show the park's list lacks is kept as an activity unless the reviewer leaves it out.
      decision: e.notInCatalogue ? ("keep" as const) : null,
      ...(e.time ? { time: e.time } : {}),
      // SCRUM-1099 (D28): a show the park's list does not have is an activity with its note. SCRUM-1170:
      // marked "Outside company" only when the text says an outside company runs it.
      ...(e.notInCatalogue || e.outsideCompany ? { outsideCompany: outsideSaid(review, e) } : {}),
      ...(e.note ? { note: e.note } : {}),
      ...heldTimeOf(e.name, e.time),
      ...showTotalOf(review, e),
      ...((e.chatTotal || e.chatPrice !== null) && e.templateId ? { billable: (e.chatTotal?.amount ?? e.chatPrice ?? 0) > 0 } : {}),
      ...(e.chatTotal ? { chatTotal: e.chatTotal } : {}),
    })),
    // SCRUM-1170: a line the catalogue lacks is kept in the notes for the team unless left out.
    otherLines: p.otherLines.map((o) => ({ key: key("other"), text: o.text, chatPrice: o.chatPrice, from: o.from, decision: "keep" as const })),
    childName: sourced(p.event.childName),
    numChildren: sourced(p.event.numChildren),
    numAdults: sourced(p.event.numAdults),
    startTime: sourced(p.event.startTime),
    endTime: sourced(p.event.endTime),
    cake: p.cake
      ? fresh(
          {
            mode: p.cake.mode,
            notes: p.cake.notes ?? "",
            time: p.cake.time ?? "",
            ...(p.cake.quantity !== undefined ? { quantity: p.cake.quantity } : {}),
            ...(p.cake.included !== undefined ? { included: p.cake.included } : {}),
            ...(p.cake.price !== undefined ? { price: p.cake.price } : {}),
          },
          p.cake.from,
        )
      : null,
    deposit: p.deposit ? fresh({ amount: p.deposit.amount, paid: depositOpensPaid(review), date: p.deposit.date ?? "" }, p.deposit.from) : null,
    date: reviewDateLine(review, opts.fill, opts.bookedDate),
    // SCRUM-1099 (D6): only what the chat says; nothing said is not chosen. Another mode the BEO holds
    // chosen already stays: the chat's is offered beside it (the review's finding).
    ...adultsModeOpening(p.adultsMode, review.held?.adultsMode),
    useDate: false,
    childAge: sourced(p.event.childAge),
    kidsFoodTime: sourced(p.event.kidsFoodTime),
    adultsFoodTime: sourced(p.event.adultsFoodTime),
    barServiceTime: sourced(p.event.barServiceTime),
    // SCRUM-1031: the expected extra guests and the socks arrangement, as the chat gives them.
    expectedExtraKids: sourced(p.event.expectedExtraKids),
    expectedExtraAdults: sourced(p.event.expectedExtraAdults),
    socks: p.event.socks ? fresh({ arrangement: p.event.socks.value, note: p.event.socks.note ?? "" }, p.event.socks.from) : null,
    details: {
      title: text("title", d.title),
      bookingName: text("bookingName", d.bookingName),
      locationText: text("locationText", d.locationText),
      specialRequests: requestLine("special_request"),
      activities: requestLine("activity"),
      decoration: requestLine("decoration"),
      setupReadyBy: text("setupReadyBy", d.setup.readyBy),
      setupResponsible: text("setupResponsible", d.setup.responsible),
      setupTasks: d.setup.tasks.map((t) => ({ key: key("task"), label: t.itemLabel, extra: t.notes ?? "", from: t.from, changed: false })),
      posName: text("posName", d.pos.name),
      posNotes: text("posNotes", d.pos.notes),
      posItems: d.pos.items.map((i) => ({ key: key("pos"), label: i.description, extra: i.type, from: i.from, changed: false, ...(i.price !== undefined ? { price: i.price } : {}) })),
      // SCRUM-1099 (D22): no typed rows; a step of a proposal from before the rule is an activity.
      timeline: [],
      programmeActivities: [
        ...(d.activities ?? []).map((a) => ({ name: a.name, time: a.time, from: a.from, note: a.note })),
        ...d.timeline.map((t) => ({ name: t.label, time: t.time, from: t.from, note: undefined })),
      ].map(
        // SCRUM-1127: an activity's note rides with it, when the chat gave one.
        (a) => ({ key: key("activity"), name: a.name, time: a.time, from: a.from, changed: false, ...(a.note ? { note: a.note } : {}), ...heldTimeOf(a.name, a.time) }),
      ),
      // SCRUM-1099 (D23): the chat's words on the moments, beside the words a manager put there.
      stepWords: (d.stepWords ?? []).map((w) => ({
        key: key("words"), moment: w.key, time: w.time, words: w.words, from: w.from, changed: false, held: review.held?.stepWords?.[w.key] ?? null,
      })),
      allergies: allergiesText(
        held.allergies ?? review.held?.allergies ?? "",
        allergyRequestsOf(d.requests),
        saved.allergies ?? review.held?.allergies ?? "",
      ),
      team: { proposals: teamProposals, accepted: [] },
      whatsapp: text("whatsapp", chatPhone),
      setupNotes: text("setupNotes", d.setup.notes ?? null),
      // SCRUM-1030: the Kitchen Notes the chat gives, beside what the form holds.
      kitchenNotes: text("kitchenNotes", d.kitchenNotes ?? null),
    },
    extras: (p.extras ?? []).map((x) => reviewExtraOf(x)),
    bookedDate: opts.bookedDate,
    typedDeposit: p.depositRead?.typed && p.depositRead.amount !== null ? fresh({ amount: p.depositRead.amount, date: p.depositRead.date ?? "" }, p.depositRead.from) : null,
    notedLines: [],
  };
}

// --- SCRUM-1170: the account of the text's lines, and its totals beside what is filled ---------

/** The lines of a pasted confirmation no value came from and the read called nothing, less those put in the notes here. */
export function notPlacedLinesOf(review: Pick<BeoAiReview, "read">, state: Pick<BeoAiReviewState, "notedLines">): BeoAiReadLine[] {
  const noted = new Set(state.notedLines ?? []);
  return (review.read?.lines ?? []).filter((l) => !l.placed && !l.rest && !noted.has(l.n));
}

/**
 * The review's first line (point 6: nothing is lost silently). For a pasted confirmation every
 * line is accounted for: "Everything in the message was placed", or how many lines were not. A
 * conversation fills only what was agreed, so its talk is not counted line by line. Null from a
 * server before the rule.
 */
export function readHeadlineOf(review: Pick<BeoAiReview, "read">, state: Pick<BeoAiReviewState, "notedLines">): { tone: "ok" | "warn" | "plain"; words: string; detail: string } | null {
  const read = review.read;
  if (!read) return null;
  const took = `Read in ${read.seconds.toLocaleString("en", { maximumFractionDigits: 1 })} seconds.`;
  if (read.mode === "conversation") return { tone: "plain", words: "Read as a conversation: only what was agreed is filled", detail: `An offer or a question nobody answered is left out. ${took}` };
  const lines = read.lines.length;
  const open = notPlacedLinesOf(review, state).length;
  const noted = (state.notedLines ?? []).length;
  const counted = `${lines} line${lines === 1 ? "" : "s"} read. ${took}`;
  if (open === 0) return { tone: "ok", words: "Everything in the message was placed", detail: noted > 0 ? `${counted} ${noted} put in the notes for the team here.` : counted };
  return { tone: "warn", words: `${open} line${open === 1 ? " was" : "s were"} not placed`, detail: `${counted} Put each in the notes, or type it where it belongs.` };
}

/** "Put in notes": the line's own words go under the notes for the team (Special requests), and the line is accounted for. */
export function withLineInNotes(review: Pick<BeoAiReview, "read">, state: BeoAiReviewState, n: number): BeoAiReviewState {
  const line = review.read?.lines.find((l) => l.n === n);
  if (!line || (state.notedLines ?? []).includes(n)) return state;
  const field = state.details.specialRequests;
  const value = field.value.split("\n").some((held) => sameText(held, line.text)) ? field.value : [field.value.trim(), line.text].filter(Boolean).join("\n");
  return { ...state, notedLines: [...(state.notedLines ?? []), n], details: { ...state.details, specialRequests: { ...field, value, changed: true } } };
}

/** A total the text writes, beside the sum of the review's lines for it as they stand now. */
export interface ReviewTotal {
  of: BeoAiTotal["of"];
  label: string;
  /** The text's own figure, baht. */
  amount: number;
  /** The review's lines for it, added up as they stand; null when a line has no price, or nothing sums to it (the final total). */
  filled: number | null;
  differs: boolean;
  from: BeoAiFrom | null;
}

const TOTAL_LABELS: Record<BeoAiTotal["of"], string> = {
  kids_table: "Kids' table",
  adults_table: "Adults' table",
  menu: "Food and drinks",
  charges: "Charges that are not food",
  final: "Final total",
};

/**
 * SCRUM-1170: the text's own totals, each beside what the review holds for it NOW (so a count
 * the reviewer corrects is seen to agree): a table's total against that table's dishes and
 * drinks, the menu total against every dish and drink, the charges against the extras, the shows
 * and the package. A difference is shown, never corrected; the final total is shown as written
 * (it may net a credit).
 */
export function reviewTotalsOf(review: Pick<BeoAiReview, "proposal" | "catalogue">, state: BeoAiReviewState): ReviewTotal[] {
  const kept = state.menuLines.filter((l) => (!l.notInMenu || l.decision !== "drop") && !l.setMenuItemId && !l.billing);
  const lineAmount = (l: ReviewMenuLine): number | null =>
    typeof l.price === "number" ? l.price * l.quantity : l.chatTotal ? l.chatTotal.amount : null;
  const sum = (amounts: Array<number | null>): number | null =>
    amounts.length === 0 || amounts.some((a) => a === null) ? null : Math.round(amounts.reduce<number>((a, b) => a + (b ?? 0), 0) * 100) / 100;
  const table = (who: "kids" | "adults") => kept.filter((l) => l.menu === who || (l.menu === "bar" && l.audience === who));
  const shows = state.entertainment.filter((e) => !e.notInCatalogue || e.decision !== "drop");
  const pkg = packageOf(review, state.packageId.value);
  const day = partyDayOf(state.useDate ? state.date?.read : state.bookedDate);
  const packageCost = pkg ? ((day?.mode === "weekend" ? pkg.priceWeekend : null) ?? pkg.priceWeekday ?? pkg.basePrice) / 100 : null;
  const charges: Array<number | null> = [
    ...(state.extras ?? []).map((x) => x.total),
    ...(state.cake?.value.mode === "INTERNAL" && state.cake.value.included !== true && state.cake.value.price
      ? [state.cake.value.price * (state.cake.value.quantity ?? 1)]
      : []),
    ...shows.map((e) => e.billable === false ? 0 : e.total ?? e.chatTotal?.amount ?? (e.chatPrice !== null ? e.chatPrice * e.quantity : null)),
    ...(packageCost !== null ? [packageCost] : []),
    ...addOnLinesOf(pkg).map(line => (state.addOns[line.id]?.value ?? 0) * line.unitPrice / 100),
  ];
  const filledOf: Record<BeoAiTotal["of"], () => number | null> = {
    kids_table: () => sum(table("kids").map(lineAmount)),
    adults_table: () => sum(table("adults").map(lineAmount)),
    menu: () => sum(kept.map(lineAmount)),
    charges: () => sum(charges),
    final: () => null,
  };
  return (review.proposal.totals ?? []).map((t) => {
    const filled = filledOf[t.of]();
    return { of: t.of, label: TOTAL_LABELS[t.of], amount: t.amount, filled, differs: filled !== null && Math.abs(filled - t.amount) >= 0.005, from: t.from ?? null };
  });
}

/** "the lines filled add up to ฿3,311: the same" / "... ฿3,100: ฿211 less than the message says". */
export function reviewTotalWords(t: ReviewTotal): string {
  if (t.of === "final") return "shown as the message writes it; the POS works out the bill";
  if (t.filled === null) return "not compared: a line filled for it has no price";
  if (!t.differs) return `the lines filled add up to ${thb(t.filled)}: the same`;
  const apart = Math.round(Math.abs(t.filled - t.amount) * 100) / 100;
  return `the lines filled add up to ${thb(t.filled)}: ${thb(apart)} ${t.filled < t.amount ? "less" : "more"} than the message says. Check the lines; nothing was changed`;
}

/** SCRUM-1170: a charge of the read as the review opens it: its total the text's own, else the count times the price of one. */
function reviewExtraOf(x: BeoAiExtra): ReviewExtra {
  const total = x.total ?? (x.unitPrice !== null ? Math.round(x.unitPrice * x.quantity * 100) / 100 : null);
  return { key: key("extra"), name: x.name, quantity: x.quantity, unitPrice: x.unitPrice, total, ...(x.note ? { note: x.note } : {}), from: x.from ?? null, changed: false };
}

/**
 * SCRUM-1170: whether a show the park's list lacks opens marked "Outside company": only when the
 * read says the text names an outside company for it. A read from a server before the rule marks
 * every such show (it has no `read`), as the review did then.
 */
function outsideSaid(review: Pick<BeoAiReview, "read">, e: { outsideCompany?: true }): boolean {
  return review.read ? e.outsideCompany === true : true;
}

/** The quoted total covers the whole activity, including every participant. */
function showTotalOf(review: Pick<BeoAiReview, "catalogue">, e: BeoAiReview["proposal"]["entertainment"][number]): { total?: number } {
  if (!e.templateId || !e.chatTotal || !review.catalogue.entertainment.some(t => t.id === e.templateId)) return {};
  return { total: e.chatTotal.amount };
}

/**
 * SCRUM-926: the catalogue's names a till code carries (several when a set menu's options share it).
 * SCRUM-946: the party's own set menu's names for it (`setMenuId`), never another set menu's.
 */
export function optionsOfCode(review: Pick<BeoAiReview, "catalogue">, code: string, setMenuId?: string | null): string[] {
  return foodNamesFor(review.catalogue, code, setMenuId);
}

/** SCRUM-904: the same phone number, however it is written (+66 81…, 081…): the last nine digits. */
export function samePhone(a: string, b: string): boolean {
  const da = a.replace(/\D/g, "");
  const db = b.replace(/\D/g, "");
  if (!da || !db) return false;
  return da === db || (da.length >= 9 && db.length >= 9 && da.slice(-9) === db.slice(-9));
}

/**
 * SCRUM-946: whether a line of the chat writes out one of these phone numbers
 * (however it is written): such a line is the WhatsApp number the form holds
 * or offers, never a Special requests line of its own as well.
 */
export function namesPhone(text: string, phones: ReadonlyArray<string | null | undefined>): boolean {
  const known = phones.filter((p): p is string => !!p && p.replace(/\D/g, "").length >= 9);
  if (known.length === 0) return false;
  const runs = text.match(/\+?\d[\d\s().-]{6,}\d/g) ?? [];
  return runs.some((run) => run.replace(/\D/g, "").length >= 9 && known.some((p) => samePhone(run, p)));
}

/**
 * SCRUM-904: the party's date for the review's Date row — the conversation's
 * own (its words and its line) first, else the date the ruling message's read
 * gives (SCRUM-814) — beside the booked one, applied only when ticked.
 */
export function reviewDateLine(review: BeoAiReview, fill: unknown, bookedDate: string | null | undefined): (AiFillDateLine & { from?: BeoAiFrom | null }) | null {
  const chat = review.proposal.event.eventDate;
  if (chat) {
    const line = aiFillDateLine({ event: { eventDate: chat.value, eventDateText: chat.said } }, bookedDate);
    return line ? { ...line, from: chat.from } : null;
  }
  const line = aiFillDateLine(fill, bookedDate);
  return line ? { ...line, from: review.ruling } : null;
}

/** Compatibility review-state value; it never authorizes received-money writes.
 * The original proposal identifies an informational paid claim when approving.
 */
export function depositOpensPaid(review: BeoAiReview): boolean {
  const d = review.proposal.deposit;
  if (!d?.paid) return false;
  return !(review.ruling === null && d.from.source === "family");
}

/** SCRUM-904: the chat's notes on the options of one group a review sends, joined (undefined when none). */
function choiceNotesOf(review: BeoAiReview, groupId: string, options: string[]): string | undefined {
  const notes = (review.proposal.setMenu?.choices ?? []).filter((c) => c.itemId === groupId && options.includes(c.option) && c.notes).map((c) => c.notes!.trim());
  const joined = [...new Set(notes.filter(Boolean))].join(" · ");
  return joined || undefined;
}

/** Of two sources for one group, the one its mark shows: the later line's, whoever wrote it (`laterLineWins`, SCRUM-826). */
function laterFrom(a: BeoAiFrom | null, b: BeoAiFrom): BeoAiFrom {
  if (!a) return b;
  return laterLineWins(b, a) ? b : a;
}

/**
 * SCRUM-1099 (D6, D27; the review's finding): how the Adults' menu row opens. The chat's mode, unless
 * the BEO holds another mode chosen already (Own menu, Same as kids or No adults' food): then the row
 * opens not chosen, so nothing is sent and the BEO's stays, and the chat's is offered beside it.
 */
function adultsModeOpening(
  said: BeoAiReview["proposal"]["adultsMode"],
  held: NonNullable<BeoAiReview["held"]>["adultsMode"],
): Pick<BeoAiReviewState, "adultsMode" | "adultsModeOffer"> {
  if (!said) return { adultsMode: fresh<BeoAiAdultsMode | null>(null, null) };
  if (held && held !== "unset" && held !== said.value) {
    return { adultsMode: fresh<BeoAiAdultsMode | null>(null, null), adultsModeOffer: { chat: said.value, held, from: said.from } };
  }
  return { adultsMode: fresh<BeoAiAdultsMode | null>(said.value, said.from) };
}

/** SCRUM-1099 (D27, D29): the offer beside a chat time for an activity the BEO holds at another time. */
export const timeOfferWords = (chat: string, held: string): string => `AI suggests ${chat}, now ${held}`;
/** SCRUM-1099 (D6, D27): the offer beside the chat's adults' food when the BEO holds another. */
export const adultsModeOfferWords = (chat: BeoAiAdultsMode, held: BeoAiAdultsMode): string =>
  `AI suggests ${ADULTS_MODE_LABELS[chat]}, now ${ADULTS_MODE_LABELS[held]}`;
/** SCRUM-1099 (D23): the name of the moment a review row puts words on, as the programme names it. */
export const momentLabelOf = (key: string): string => PROGRAMME_ROW_WORDS[key] ?? key;
/** SCRUM-1099 (D6): the adults' food, in the words the record's Food & Drinks uses. */
export const ADULTS_MODE_LABELS: Record<BeoAiAdultsMode, string> = { own: "Own menu", same: "Same as kids", none: "No adults' food" };
/** SCRUM-1099 (D28): the line under a show the park's list does not have. */
export const OUTSIDE_SHOW_WORDS =
  "Not on the park's entertainment list: added to the programme as an activity marked Outside company, with its time and note. The park does not run it and the POS does not charge it.";
/** SCRUM-1099 (D28): the button that keeps such a show. */
export const OUTSIDE_SHOW_KEEP = "Add as an activity · Outside company";

/** What Approve and create writes, in the words the review says it (SCRUM-827: everything, in one pass). */
export const APPROVAL_WRITES =
  "the event's name and details, the counts, the times, the date when ticked, the package, the add-ons and extras, the kitchen plan, the allergies, the bar, the entertainment, the programme's activities and words, the setup plan, the POS box, the team you ticked and the deposit";

/**
 * SCRUM-843: the approval's answer as the review's result reads it — what it
 * could not write. The timeline's steps on a party with no start time yet
 * (SCRUM-827), and the deposit, kept as stored because it changed while the
 * review was open or would have gone below what the family paid through the chat.
 */
export interface ApproveAnswer {
  additionalBilling?: { status: "synced" | "plan_only" | "pending"; message: string };
  /** SCRUM-927: what the approval wrote, as the server counts it (absent from a server before this rule). */
  written?: Record<string, number | boolean>;
  notWritten?: {
    timeline?: { message: string; steps: Array<{ time: string; label: string }> };
    deposit?: { reason?: string; message: string; amountThb?: number; date?: string | null };
    /** SCRUM-1099 (D27): a chat time for an activity held at another time, not taken: the held time stays. */
    times?: Array<{ name: string; chat: string; held: string }>;
    /** SCRUM-1099 (D23): words for a moment that holds a manager's words: kept as they are. */
    stepWords?: Array<{ key: string; reason?: string }>;
  };
  /** SCRUM-1002 ruling 3: billed and paid lines the review would have lowered, kept as stored. */
  paidLinesKept?: BeoPaidLineKept[];
}

/**
 * SCRUM-927: the sections an approval wrote, in the review's words and the
 * form's order, from the server's own count (`written`): the toast names only
 * these, never a section the review did not fill.
 */
const WRITTEN_SECTIONS: Array<[string, (w: Record<string, number | boolean>) => boolean]> = [
  ["the event's details (name, counts, times)", (w) => w.event === true],
  ["the date", (w) => w.eventDate === true],
  ["the package", (w) => w.package === true],
  // SCRUM-1170: the charges that are no dish, drink or show, as the party's own extras.
  ["the add-ons and extras", (w) => Number(w.extras) > 0],
  ["the kitchen plan", (w) => w.setMenu === true || Number(w.kitchenLines) > 0 || Number(w.adultsKidsLinesCopied) > 0 || w.cake === true || w.foodTimes === true || w.kitchenNotes === true || w.adultsMode === true],
  // SCRUM-1099 (D8): the party's one Allergies box.
  ["the allergies", (w) => w.allergies === true],
  ["the bar", (w) => Number(w.barLines) > 0 || w.barServiceTime === true],
  ["the entertainment", (w) => Number(w.entertainment) > 0],
  // SCRUM-1099 (D22, D23, D28): the shows' activities, an outside company's among them, the chat's own moments and its words.
  [
    "the programme",
    (w) => ["entertainmentActs", "outsideShows", "typedShows", "activities", "activitiesAsWords", "stepWords", "timesMoved"].some((k) => Number(w[k]) > 0),
  ],
  ["the setup plan", (w) => w.setup === true],
  ["the POS box", (w) => w.pos === true],
  // Before SCRUM-1099 only: the chat's steps as typed rows (an answer from a server before story G).
  ["the timeline's steps", (w) => Number(w.timelineLines) > 0],
  ["the team you ticked", (w) => Number(w.team) > 0],
  ["the deposit", (w) => w.deposit === true],
];
export function writtenSectionsWords(written: Record<string, number | boolean>): string {
  const names = WRITTEN_SECTIONS.filter(([, wrote]) => wrote(written)).map(([name]) => name);
  if (names.length === 0) return "nothing new: the BEO already held what the review showed";
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/** The result's words after an approval: what was saved, then each thing that was not, and why. */
export function approvalResultWords(answer: ApproveAnswer): string {
  const missing = answer.notWritten?.timeline;
  const kept = answer.notWritten?.deposit;
  // A deposit that was kept is not among what was saved. SCRUM-927: with the server's count, only
  // the sections it wrote are named; a server before the rule is answered with the fixed words.
  const saved = answer.written
    ? writtenSectionsWords(answer.written)
    : kept ? APPROVAL_WRITES.replace(", the team you ticked and the deposit", " and the team you ticked") : APPROVAL_WRITES;
  const steps = missing
    ? ` Not written: ${missing.steps.length === 1 ? "the timeline's step" : `the timeline's ${missing.steps.length} steps`} (${missing.steps.map((s) => `${s.time} ${s.label}`).join(", ")}) — ${missing.message}. Set the start time, then add them to the Timeline.`
    : "";
  const deposit = kept ? ` Not written: the deposit — ${kept.message}.` : "";
  // SCRUM-1099 (D27): a time offered and not taken is said, never moved in silence.
  const times = (answer.notWritten?.times ?? []).map((t) => ` Not moved: ${t.name} stays at ${t.held} (the chat says ${t.chat}).`).join("");
  // SCRUM-1099 (D23): a manager's words on a moment are kept.
  const kepts = (answer.notWritten?.stepWords ?? []).map((w) => PROGRAMME_ROW_WORDS[w.key] ?? w.key);
  const wordsKept = kepts.length > 0 ? ` Kept: the words already on ${kepts.join(", ")}.` : "";
  // SCRUM-946: adults' lines folded into the kids' menu are said, never left unseen. SCRUM-958:
  // with the adults' menu their own all the same, said so (`adultsMenuOwn`).
  const folded = Number(answer.written?.adultsLinesFolded) || 0;
  const foldWords = answer.written?.adultsMenuOwn === true ? adultsFoldedOnOwnMenuWords(folded) : adultsFoldedWords(folded);
  // SCRUM-978: a repeat of a kids' line that is no set-menu dish, on the adults' own menu as that line.
  const copied = Number(answer.written?.adultsKidsLinesCopied) || 0;
  // SCRUM-1002 ruling 3: a paid line kept as billed is said, as after the BEO's Save.
  const paidKept = answer.paidLinesKept?.length ? ` ${paidLinesKeptWords(answer.paidLinesKept)}` : "";
  return `${answer.additionalBilling?.status === "pending" ? `${answer.additionalBilling.message} ` : ""}Saved: ${saved}.${folded > 0 ? ` ${foldWords}` : ""}${copied > 0 ? ` ${adultsFoldedAsKidsLineWords(copied)}` : ""}${steps}${deposit}${times}${wordsKept}${paidKept}`;
}

/**
 * SCRUM-946: what the review says before Approve and create when its adults'
 * lines only repeat the kids' menu, so Approve folds them away (the rule the
 * server applies, `adultsLinesRepeatKids`): the kids' list as the review will
 * write it — the set menu's lines and the review's kids' lines. Null when they
 * are the adults' own, or when the kids' list is the BEO's own (the review
 * names neither a set menu nor a kids' dish): the server decides, and its
 * toast says so.
 */
export function adultsFoldNoticeOf(review: Pick<BeoAiReview, "catalogue"> & Partial<Pick<BeoAiReview, "proposal" | "parentSelection" | "adultsDiffer">>, state: BeoAiReviewState): string | null {
  // SCRUM-958 (SCRUM-946's open point): the adults' lines the read folded before the review, said
  // while the review keeps the set menu they were folded against.
  const before = foldedBeforeReviewOf(review, state).length;
  const kept = state.menuLines.filter((l) => (!l.notInMenu || l.decision === "keep") && l.itemName.trim() && l.quantity > 0);
  // SCRUM-958: an adults' SET line of a set-menu dish is the adults' own menu, never folded.
  const setLines = kept.filter((l) => !!adultsSetLineGroupOf(review, state, l));
  const adults = kept.filter((l) => l.menu === "adults" && !setLines.includes(l));
  const repeat = adults.length > 0 && !adults.some((line) => line.billing) && adultsLinesRepeatOf(review, state, kept, adults);
  // The adults' menu is their own when a line of theirs is not the kids' menu repeated.
  const own = setLines.length > 0 || (adults.length > 0 && repeat === false);
  const n = before + (repeat === true ? adults.length : 0);
  if (n === 0) return null;
  return own || review.adultsDiffer === true ? adultsFoldedOnOwnMenuWords(n) : adultsFoldedWords(n);
}

/**
 * Whether the review's adults' lines only repeat the kids' menu (SCRUM-946's rule, the one the
 * server applies, `adultsLinesRepeatKids`); null when the kids' list is the BEO's own (the review
 * names neither a set menu nor a kids' dish): the server decides, and its toast says so.
 */
function adultsLinesRepeatOf(review: Pick<BeoAiReview, "catalogue">, state: BeoAiReviewState, kept: ReviewMenuLine[], adults: ReviewMenuLine[]): boolean | null {
  const nameOf = (l: ReviewMenuLine) => (l.notInMenu ? l.itemName.trim() : (l.matchedName ?? l.itemName).trim());
  const menu = state.setMenuId.value ? review.catalogue.setMenus.find((m) => m.id === state.setMenuId.value) : undefined;
  const kidsLines = kept.filter((l) => l.menu === "kids");
  if (!menu && kidsLines.length === 0) return null;
  const portions = (qty: number | null) => (typeof qty === "number" && Number.isInteger(qty) && qty > 0 ? qty : 1);
  const setLines = (menu?.items ?? []).flatMap((item) => {
    if (item.type === "always_included") return [{ itemName: item.label, quantity: portions(item.qty), source: "set_menu" }];
    const chosen = item.options.filter((o) => state.choices[item.id]?.value.includes(o));
    return chosen.map((o) => ({ itemName: o, quantity: chosen.length === 1 ? portions(item.qty) : 1, source: "set_menu" }));
  });
  const kids = [...setLines, ...kidsLines.map((l) => ({ itemName: nameOf(l), quantity: l.quantity }))];
  const own = (l: ReviewMenuLine) => (l.priceFrom === "chat" || l.priceFrom === "staff" ? l.price : null);
  return adultsLinesRepeatKids(
    kids,
    adults.map((l) => ({ itemName: nameOf(l), quantity: l.quantity, price: own(l), said: [l.itemName, l.notes].filter(Boolean).join(" ") })),
    state.numAdults?.value ?? null,
  );
}

type FoldedLine = NonNullable<BeoAiReview["proposal"]["adultsFolded"]>[number];
type FoldReview = Partial<Pick<BeoAiReview, "proposal" | "parentSelection">>;

/**
 * SCRUM-958: the adults' lines the read folded into the kids' set menu before the review
 * (`BeoAiProposal.adultsFolded`), while the review keeps that set menu; none once staff choose
 * another or none (the fold was decided against the proposed one). One that repeated the kids'
 * choice of a group is folded only while the kids' choice still holds its option (the lane's
 * reviews: staff changing the kids' pizza from Margherita to Hawaiian left the adults' Margherita
 * said to repeat it, and lost): else it is the adults' own line again (`withKidsChoice`).
 */
export function foldedBeforeReviewOf(review: FoldReview, state: Pick<BeoAiReviewState, "setMenuId" | "choices">): FoldedLine[] {
  const folded = review.proposal?.adultsFolded ?? [];
  const menu = review.proposal?.setMenu?.templateId ?? null;
  if (folded.length === 0 || menu === null || state.setMenuId.value !== menu) return [];
  return folded.filter((f) => foldHolds(review, state, f));
}

/** The kids' choice of a group as Approve and create writes it: the review's, else the one already recorded for this set menu. */
function kidsChoiceOf(review: FoldReview, state: Pick<BeoAiReviewState, "setMenuId" | "choices">, groupId: string): string[] {
  const chosen = state.choices[groupId]?.value ?? [];
  if (chosen.length > 0) return chosen;
  const parent = review.parentSelection;
  return parent && parent.templateId === state.setMenuId.value ? parent.choices.find((c) => c.itemId === groupId)?.options ?? [] : [];
}

/** A folded line still repeats the kids' menu: a dish the set menu always gives, or the kids' choice it named. */
const foldHolds = (review: FoldReview, state: Pick<BeoAiReviewState, "setMenuId" | "choices">, f: FoldedLine): boolean =>
  !f.itemId || !f.option || kidsChoiceOf(review, state, f.itemId).includes(f.option);

/** The review line a folded line is when its fold no longer holds (one key per folded line). */
const unfoldedKeyOf = (index: number) => `adults-folded-${index}`;

/**
 * SCRUM-958: a folded line as the adults' own SET line of its dish (point 1's shape: the set
 * menu's group, the option the chat named, no price), its reason the adults' words in the chat.
 * Null when the set menu no longer has that option.
 */
function unfoldedLineOf(review: Pick<BeoAiReview, "catalogue" | "proposal">, f: FoldedLine, index: number): ReviewMenuLine | null {
  const menuId = review.proposal.setMenu?.templateId ?? null;
  const group = choiceGroupsOf(review as BeoAiReview, menuId).find((g) => g.id === f.itemId);
  if (!group || !f.option || !group.options.includes(f.option)) return null;
  const code = group.optionProductCodes[f.option] ?? group.productCode ?? null;
  const names = code ? foodNamesFor(review.catalogue, code, menuId) : [];
  return {
    key: unfoldedKeyOf(index),
    menu: "adults",
    itemName: f.from.quote?.trim() || f.dish,
    quantity: 1,
    productCode: code,
    matchedName: names.find((n) => setMenuOptionOf(group, n) === f.option) ?? f.option,
    notInMenu: false,
    chatPrice: null,
    from: f.from,
    changed: false,
    decision: null,
    price: null,
    priceFrom: null,
    setMenuItemId: group.id,
  };
}

/**
 * SCRUM-958 (the lane's reviews): staff choose the kids' option of a set-menu group in the review.
 * An adults' line the read folded because it repeated the kids' choice of that group is the
 * adults' own again when the new choice leaves its option out — "the Margherita pizza for them
 * too" with the kids' pizza now Hawaiian is the adults' Margherita, their own SET line, its note
 * gone — and folded again (its line gone) when the choice holds the option once more.
 */
export function withKidsChoice(
  review: Pick<BeoAiReview, "catalogue" | "proposal"> & Partial<Pick<BeoAiReview, "parentSelection">>,
  state: BeoAiReviewState,
  groupId: string,
  options: string[],
): Pick<BeoAiReviewState, "choices" | "menuLines"> {
  const choices = { ...state.choices, [groupId]: edited(state.choices[groupId] ?? null, options) };
  const next = { setMenuId: state.setMenuId, choices };
  const menuId = review.proposal.setMenu?.templateId ?? null;
  let menuLines = state.menuLines;
  (review.proposal.adultsFolded ?? []).forEach((f, i) => {
    if (f.itemId !== groupId || !f.option) return;
    const key = unfoldedKeyOf(i);
    const present = menuLines.some((l) => l.key === key);
    if (foldHolds(review, next, f)) {
      if (present) menuLines = menuLines.filter((l) => l.key !== key);
    } else if (!present && menuId !== null && state.setMenuId.value === menuId) {
      const line = unfoldedLineOf(review, f, i);
      if (line) menuLines = [...menuLines, line];
    }
  });
  return { choices, menuLines };
}

/**
 * SCRUM-958: the set menu's choice group a review line is the adults' SET line of: an adults'
 * line marked so, on the set menu the review keeps. Undefined for every other line (moved to
 * the kids' list or the bar, or the set menu changed): such a line is sent as any other.
 */
export function adultsSetLineGroupOf(
  review: Pick<BeoAiReview, "catalogue">,
  state: Pick<BeoAiReviewState, "setMenuId">,
  line: Pick<ReviewMenuLine, "menu" | "setMenuItemId">,
): Extract<BeoAiSetMenuItem, { type: "choice_group" }> | undefined {
  if (!line.setMenuItemId || line.menu !== "adults" || !state.setMenuId.value) return undefined;
  return choiceGroupsOf(review as BeoAiReview, state.setMenuId.value).find((g) => g.id === line.setMenuItemId);
}

/**
 * SCRUM-958 (the lane's reviews): the portions the set menu gives for one choice of a group (its
 * `qty`, else 1), which an adults' SET line is written with (`resolveSetMenuLines`, as the
 * approval resolves it) whatever count the chat's line gave: shown, never typed.
 */
export const setMenuPortionsOf = (group: Pick<Extract<BeoAiSetMenuItem, { type: "choice_group" }>, "qty">): number =>
  typeof group.qty === "number" && Number.isInteger(group.qty) && group.qty > 0 ? group.qty : 1;

/** The sources whose marks the form wears after an approval: not a step's, nor the deposit's, that was not written. */
export function writtenSourcesOf(sources: BeoAiApproveBody["sources"], answer: ApproveAnswer): BeoAiApproveBody["sources"] {
  const noSteps = !!answer.notWritten?.timeline;
  const noDeposit = !!answer.notWritten?.deposit;
  return sources.filter((s) => !(noSteps && s.field.startsWith("timeline:")) && !(noDeposit && s.field === "deposit"));
}

/** A field the reviewer set: their value, marked as changed here. */
export function edited<T>(field: Reviewed<T> | null, value: T): Reviewed<T> {
  return { value, from: field?.from ?? null, changed: true };
}

/** SCRUM-827: a text field of the rest the reviewer typed into: theirs now. */
export function editedText(field: ReviewText, value: string): ReviewText {
  return { ...field, value, changed: true };
}

/** SCRUM-827: "Use the chat's" — the chat's text in place of the held one, with the chat's mark. */
export function useChatText(field: ReviewText): ReviewText {
  return { ...field, value: field.chat ?? field.value, changed: false, from: field.chatFrom ?? field.from };
}

/** Whether a text field of the rest shows the chat's text beside the held one, to take with one press. */
export const chatOffered = (field: ReviewText): boolean =>
  field.held !== null && field.chat !== null && !sameText(field.held, field.chat) && !sameText(field.value, field.chat);

/**
 * The words the offer is made in, by where the offered text is from: the
 * chat's lines say "The chat says …"; the park's default (the app's own
 * naming rule, nobody's line) and a template are named as such — never
 * called the chat's words.
 */
export function chatOfferWords(field: Pick<ReviewText, "chat" | "chatFrom">): { line: string; button: string } {
  const chat = field.chat ?? "";
  switch (field.chatFrom?.source) {
    case "default":
      return { line: `The park's default is "${chat}"`, button: "Use the park's default" };
    case "template":
      return { line: `The template gives "${chat}"`, button: "Use the template's" };
    default:
      return { line: `The chat says "${chat}"`, button: "Use the chat's" };
  }
}

/**
 * SCRUM-903 — the chat's words under a value, as the inbox's Book Date shows
 * them ("The chat says “…”", whose line it is): the quote the value carries,
 * the line's author and when it was written on the park's clock. Null when
 * the value carries no words of the chat's (the park's default, a template,
 * a line the model did not name).
 */
export interface ChatSays {
  quote: string;
  source: "team" | "family";
  /** "Thu 5 Nov 14:02", or null when the line's time is not known. */
  when: string | null;
}
export function chatSaysOf(from: BeoAiFrom | null | undefined, timeZone?: string): ChatSays | null {
  const quote = from?.quote?.trim();
  if (!from || !quote || (from.source !== "team" && from.source !== "family")) return null;
  return { quote, source: from.source, when: chatTimeOf(from.at, timeZone) };
}

/** The reason line's words, Book Date's: The chat says “…”. */
export const chatSaysWords = (says: Pick<ChatSays, "quote">) => `The chat says “${says.quote}”`;

/** "Thu 5 Nov 14:02": when a line was written, on the park's clock (the device's own when the zone is not known). */
export function chatTimeOf(at: string | null | undefined, timeZone?: string): string | null {
  if (!at) return null;
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) return null;
  const parts = (zone: string | undefined) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(when);
  let read: Intl.DateTimeFormatPart[];
  try {
    read = parts(timeZone);
  } catch {
    // A zone this device does not know: its own clock.
    read = parts(undefined);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => read.find((x) => x.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")} ${part("hour")}:${part("minute")}`;
}

/**
 * SCRUM-903: the chat's requests of one kind, each with its line: the reasons under Special requests, Activities and Decoration.
 * SCRUM-904: under Special requests, the allergies' lines first.
 */
export function requestFromsOf(
  review: BeoAiReview,
  kind: Exclude<BeoAiRequestKind, "allergy">,
  /**
   * SCRUM-946: the WhatsApp numbers the form holds and the WhatsApp row writes; a line writing one
   * out is not a request (nor its reason). Another number the chat gives stays a request.
   */
  phones: ReadonlyArray<string | null | undefined> = [],
): BeoAiFrom[] {
  return requestsOfField(requestsBesidePhones(review.proposal.details.requests, phones), kind).map((r) => r.from);
}

/** SCRUM-946: the chat's requests but those writing out one of these numbers (the WhatsApp row's own). */
export function requestsBesidePhones<R extends { text: string }>(requests: R[], phones: ReadonlyArray<string | null | undefined>): R[] {
  return requests.filter((r) => !namesPhone(r.text, phones));
}

/**
 * SCRUM-946 (the lane's reviews): the review's WhatsApp row changed, with the
 * Special requests row as it now stands. A chat line naming the number the
 * row writes is that number, not a request; one naming a number the row does
 * not write (the reviewer kept the form's, or went back to it) is a request
 * again, so the chat's other number is never lost. Only a Special requests
 * row the reviewer has not touched and the form held nothing for is rebuilt:
 * typed text is never replaced.
 */
export function withWhatsappRow(review: BeoAiReview, details: ReviewDetails, whatsapp: ReviewText): Partial<ReviewDetails> {
  const special = details.specialRequests;
  if (special.changed || special.held !== null) return { whatsapp };
  const requests = requestsBesidePhones(review.proposal.details.requests, [whatsapp.held, whatsapp.value]);
  const chat = requestsText(requests, "special_request");
  const froms = distinctFroms(requestsOfField(requests, "special_request").map((r) => r.from));
  return { whatsapp, specialRequests: reviewText(undefined, chat, froms, special.saved ?? undefined) };
}

/** SCRUM-903: the park's catalogue holds nothing to match: every item the chat names is a line to keep or leave out. */
export const catalogueIsEmpty = (review: Pick<BeoAiReview, "catalogue">): boolean =>
  review.catalogue.packages.length === 0 && review.catalogue.setMenus.length === 0 && review.catalogue.entertainment.length === 0;

/** What the small mark beside a field says. */
export function sourceOf(field: { from: BeoAiFrom | null; changed: boolean } | null): BeoAiOrigin | "staff" | null {
  if (!field) return null;
  if (field.changed || !field.from) return field.changed ? "staff" : null;
  return field.from.source;
}

/** Lines the catalogue lacks that still wait for a decision; Approve and create waits for none. */
export function undecidedLines(state: BeoAiReviewState): number {
  return (
    state.menuLines.filter((l) => l.notInMenu && l.decision === null).length +
    state.entertainment.filter((e) => e.notInCatalogue && e.decision === null).length +
    state.otherLines.filter((o) => o.decision === null).length
  );
}

/**
 * SCRUM-926: dish lines whose till code several options share and whose
 * option nobody has chosen yet (the chat does not say which: a Thai or a
 * Russian chat, plain "fried rice"); Approve and create waits for none, so
 * the kitchen is never sent an option the family did not name.
 */
export function undecidedOptions(state: BeoAiReviewState): number {
  return state.menuLines.filter((l) => !l.notInMenu && !l.fixedSetItem && l.billing !== "pending_price" && !!l.options && l.options.length > 1 && !(l.matchedName && l.options.includes(l.matchedName))).length;
}

export const packageOf = (review: Pick<BeoAiReview, "catalogue">, id: string | null): BeoAiPackage | undefined =>
  id ? review.catalogue.packages.find((p) => p.id === id) : undefined;

/** The chosen package's add-ons: the lines it does not include. */
export const addOnLinesOf = (pkg: BeoAiPackage | undefined) => (pkg ? pkg.lines.filter((l) => !l.included) : []);

export const choiceGroupsOf = (review: BeoAiReview, setMenuId: string | null) =>
  (review.catalogue.setMenus.find((m) => m.id === setMenuId)?.items ?? []).filter(
    (i): i is Extract<BeoAiSetMenuItem, { type: "choice_group" }> => i.type === "choice_group",
  );

/**
 * The catalogue's price beside the chat's, in baht: both shown, the
 * catalogue's kept; `differs` marks a chat price that is neither of the
 * catalogue's (a package has a weekday and a weekend price).
 */
export function priceBeside(chatPrice: number | null, catalogueSatang: Array<number | null>): {
  chat: number | null;
  catalogue: number[];
  differs: boolean;
} {
  const catalogue = [...new Set(catalogueSatang.filter((v): v is number => typeof v === "number").map((v) => Math.round(v) / 100))];
  return { chat: chatPrice, catalogue, differs: chatPrice !== null && catalogue.length > 0 && !catalogue.includes(chatPrice) };
}

/** "฿16,900" */
export const thb = (baht: number) => `฿${baht.toLocaleString("en", { maximumFractionDigits: 2 })}`;

/**
 * SCRUM-944: the price a dish line opens with, for each item: the chat's when it names one, else
 * the till's weekday price for the item the till sells (what the till's picker writes on an
 * EXTRA, SCRUM-905), else none.
 */
export function priceOfLine(
  review: Pick<BeoAiReview, "catalogue" | "read">,
  line: Pick<BeoAiReview["proposal"]["menuLines"][number], "chatPrice" | "productCode" | "notInMenu" | "setMenuItemId" | "billing">,
): Pick<ReviewMenuLine, "price" | "priceFrom"> {
  // SCRUM-958: the adults' SET line of a set-menu dish is part of the package: no price.
  if (line.setMenuItemId || line.billing) return { price: null, priceFrom: null };
  if (line.chatPrice !== null) return { price: line.chatPrice, priceFrom: "chat" };
  if (review.read?.mode === "confirmation") return { price: null, priceFrom: null };
  const till = line.notInMenu ? undefined : tillItemOf(review.catalogue, line.productCode);
  return till ? { price: Math.round(till.priceSatang) / 100, priceFrom: "till" } : { price: null, priceFrom: null };
}

/**
 * SCRUM-944: the till's item a review line is matched to, with its price in baht, for "Till ฿190"
 * beside the match; null when the line's code is not on the till's menu as read.
 */
export function tillMatchOf(review: Pick<BeoAiReview, "catalogue">, code: string | null | undefined): { code: string; name: string; price: number } | null {
  const till = tillItemOf(review.catalogue, code);
  return till ? { code: till.code, name: till.name, price: Math.round(till.priceSatang) / 100 } : null;
}

/** SCRUM-944: the review's header line when the till's menu was not read for the fill; null when it was (or the server is older). */
export function tillMenuUnreadWords(review: Pick<BeoAiReview, "tillMenu">): string | null {
  const t = review.tillMenu;
  if (!t || t.status === "ok") return null;
  return `The till's menu was not available${t.message ? ` (${t.message.replace(/[.\s]+$/, "")})` : ""}: dishes and drinks are matched to the set menus only, and none is marked "No longer on the till".`;
}

/**
 * SCRUM-946: the words beside a dish line's price in the review, as Approve
 * and create writes it: an EXTRA at that price for each item, where it came
 * from; with none, that none is written.
 */
export function menuLinePriceWords(line: Pick<ReviewMenuLine, "price" | "priceFrom" | "quantity">): string {
  if (typeof line.price !== "number" || !(line.price > 0)) return "No price is written on the line.";
  const from =
    line.priceFrom === "chat" ? " — the chat's price" : line.priceFrom === "till" ? " — the till's price" : line.priceFrom === "staff" ? " — changed here" : "";
  const total = line.quantity > 1 ? ` (${line.quantity} × ${thb(line.price)} = ${thb(Math.round(line.price * line.quantity * 100) / 100)})` : "";
  return `THB each, written on the line as an EXTRA${total}${from}.`;
}

/** The add-on, entertainment or package price the catalogue holds, in satang, for `priceBeside`. */
export const packagePrices = (pkg: BeoAiPackage) => [pkg.priceWeekday ?? pkg.basePrice, pkg.priceWeekend ?? pkg.basePrice];

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * SCRUM-827: the rest of the BEO as Approve and create sends it. A text field
 * is sent only when the reviewer leaves it different from what the SAVED BEO
 * holds: nothing typed is overwritten (the form's own text is what the field
 * starts at), text typed before the review and not yet saved is written as
 * it stands — the one Save, so the read-back after the approval does not
 * lose it — and a saved value is never written back over itself; a task,
 * line item or step is sent while it is still in its list; a team member
 * where ticked and matched.
 */
export function approveDetailsOf(
  state: BeoAiReviewState,
  note: (field: string, f: { from: BeoAiFrom | null; changed: boolean } | null) => void,
): NonNullable<BeoAiApproveBody["details"]> {
  const d = state.details;
  const out: NonNullable<BeoAiApproveBody["details"]> = {};
  const text = (field: Exclude<keyof ReviewHeld, "whatsapp" | "allergies">, into: keyof NonNullable<BeoAiApproveBody["details"]>) => {
    const f = d[field];
    const value = f.value.trim();
    if (!value) return;
    if (into === "setupReadyBy" && !TIME.test(value)) return;
    // A value the saved BEO holds already is not written back over itself; its source is
    // still recorded when it is the chat's or the park's own (the mark the form wears
    // afterwards). Unsaved typed text differs from the saved value and is written.
    const saved = f.saved !== null && sameText(value, f.saved);
    if (!saved) (out as Record<string, unknown>)[into] = value;
    if (!saved || (f.from && !f.changed)) note(into, f);
  };
  text("title", "title");
  text("bookingName", "bookingName");
  text("locationText", "locationText");
  text("specialRequests", "specialRequests");
  text("activities", "activities");
  text("decoration", "decoration");
  text("setupReadyBy", "setupReadyBy");
  text("setupResponsible", "setupResponsible");
  text("posName", "posName");
  text("posNotes", "posNotes");
  // SCRUM-904: the setup plan's notes, as any text field of the rest.
  text("setupNotes", "setupNotes");
  // SCRUM-1030: the Kitchen Notes, as any text field of the rest.
  text("kitchenNotes", "kitchenNotes");
  const tasks = d.setupTasks.filter((t) => t.label.trim());
  if (tasks.length > 0) {
    out.setupTasks = tasks.map((t, i) => {
      note(`setupTask:${i}`, t);
      return { itemLabel: t.label.trim(), notes: t.extra.trim() || null };
    });
  }
  const items = d.posItems.filter((i) => i.label.trim());
  if (items.length > 0) {
    out.posItems = items.map((i, n) => {
      note(`posItem:${n}`, i);
      // SCRUM-904: a price only where the chat (or the reviewer) names one.
      const price = typeof i.price === "number" && i.price >= 0 ? { price: Math.round(i.price) } : {};
      return { description: i.label.trim(), type: i.extra === "extra" ? "extra" : "included", ...price };
    });
  }
  // SCRUM-1099 (D22): no typed timeline row is sent any more. The chat's own moments are activities of
  // the programme at their time; a held activity's other time moves only where the person took the chat's.
  const activities = [...(d.programmeActivities ?? []), ...d.timeline.map((s) => ({ key: s.key, name: s.label, time: s.extra, from: s.from, changed: s.changed }))]
    .filter((a) => a.name.trim() && TIME.test(a.time));
  if (activities.length > 0) {
    out.programmeActivities = activities.map((a, i) => {
      note(`activity:${i}`, a);
      const said = "note" in a && typeof a.note === "string" ? a.note.trim().slice(0, 500) : undefined;
      return { name: a.name.trim().slice(0, 200), time: a.time, ...(said ? { note: said } : {}), ...("moveTime" in a && a.moveTime ? { moveTime: true as const } : {}) };
    });
  }
  // SCRUM-1099 (D23): the chat's words on a moment, only where the moment has no words of a manager's.
  const words = (d.stepWords ?? []).filter((w) => w.words.trim() && !w.held);
  if (words.length > 0) {
    out.stepWords = words.map((w) => {
      note(`stepWords:${w.moment}`, w);
      return { key: w.moment, words: w.words.trim().slice(0, 500) };
    });
  }
  // SCRUM-1099 (D8): the allergies added to the Allergies box: only the lines the saved box does not
  // hold (the server merges them under what it holds now, never replacing a line).
  const allergies = d.allergies;
  if (allergies && allergies.value.trim()) {
    const added = allergyLinesOf(allergies.value).filter((l) => !allergySaidIn(allergies.saved, l));
    if (added.length > 0) {
      out.allergies = added.join("\n").slice(0, 4000);
      note("allergies", allergies);
    }
  }
  const team: NonNullable<NonNullable<BeoAiApproveBody["details"]>["team"]> = {};
  for (const { field } of REVIEW_TEAM_FIELDS) {
    const proposal = d.team.proposals[field];
    if (!proposal?.match || !d.team.accepted.includes(field)) continue;
    team[field] = { kind: proposal.match.kind, id: proposal.match.id, label: proposal.match.label };
    // The name is the chat's: the line that named them (SCRUM-904), else the team's confirmation.
    note(`team:${field}`, { from: proposal.from ?? { source: "team", at: null, line: null }, changed: false });
  }
  if (Object.keys(team).length > 0) out.team = team;
  return out;
}

/**
 * What "Approve and create" sends: the BEO as the reviewer left it. Kept free
 * lines go in their own words; lines left out, a package of none and empty
 * fields are not sent. Each field's source rides along for the activity row.
 */
export function approveBodyOf(
  review: BeoAiReview,
  state: BeoAiReviewState,
  ids: { conversationId: string | null; messageId: string | null },
): BeoAiApproveBody {
  const sources: BeoAiApproveBody["sources"] = [];
  const note = (field: string, f: { from: BeoAiFrom | null; changed: boolean } | null) => {
    const source = sourceOf(f);
    if (source) sources.push({ field, source, at: f?.changed ? null : (f?.from?.at ?? null) });
  };

  const pkg = packageOf(review, state.packageId.value);
  note("package", pkg ? state.packageId : null);
  const addOns = addOnLinesOf(pkg).flatMap((line) => {
    const q = state.addOns[line.id];
    if (!q || !(q.value > 0)) return [];
    note(`addOn:${line.id}`, q);
    return [{ lineId: line.id, quantity: Math.round(q.value) }];
  });

  const groups = choiceGroupsOf(review, state.setMenuId.value);
  const choices = groups.flatMap((g) => {
    const c = state.choices[g.id];
    // The group's own options, in its own order; a group of one choice sends one.
    const options = g.options.filter((o) => c?.value.includes(o));
    if (!c || options.length === 0) return [];
    note(`choice:${g.id}`, c);
    const sent = g.allowMultiple ? options : options.slice(-1);
    // SCRUM-904: the chat's note on the dish chosen rides onto its line of the set menu.
    const notes = choiceNotesOf(review, g.id, sent);
    return [{ itemId: g.id, options: sent, ...(notes ? { notes } : {}) }];
  });
  const fixedQuantities = state.setMenuId.value === review.proposal.setMenu?.templateId
    ? state.menuLines.flatMap((line) => line.fixedSetItem && line.decision !== "drop" ? [{
        itemId: line.fixedSetItem.itemId, quantity: Math.round(line.quantity),
        ...(line.notes?.trim() ? { notes: line.notes.trim() } : {}),
      }] : [])
    : [];
  const setMenu = state.setMenuId.value ? { templateId: state.setMenuId.value, choices, ...(fixedQuantities.length ? { fixedQuantities } : {}) } : null;
  if (setMenu) note("setMenu", state.setMenuId);

  // A typed line keeps its identity on a second read even if its wording changes.
  // Two items on one source line have separate meanings and use the usual item matching.
  function lineKey(line: number | null | undefined, others: Array<{ from?: BeoAiFrom | null }>) {
    if (!review.read?.confirmationKey || !line || others.filter(o => o.from?.line === line).length !== 1) return {};
    const aliases = new Set([line]);
    for (const parent of aliases) {
      for (const r of review.read.lines) if (r.rest === "repeat" && r.of === parent) aliases.add(r.n);
    }
    return { confirmationLineKey: review.read.confirmationKey + "-" + Math.min(...aliases) };
  }
  const menuLines = state.menuLines
    .filter((l) => !l.fixedSetItem && (!l.notInMenu || l.decision === "keep"))
    .filter((l) => l.itemName.trim() && l.quantity > 0)
    .map((l, i) => {
      note(`menu:${i}`, l);
      // SCRUM-958: the adults' SET line of a set-menu dish: its group and the option shown, no price.
      const setGroup = adultsSetLineGroupOf(review, state, l);
      if (setGroup) {
        return {
          menu: l.menu,
          itemName: l.itemName.trim(),
          quantity: Math.round(l.quantity),
          productCode: l.notInMenu ? null : l.productCode,
          notes: l.notes?.trim() || null,
          setMenuItemId: setGroup.id,
          ...(l.matchedName ? { option: l.matchedName } : {}),
        };
      }
      return {
        menu: l.menu,
        itemName: l.itemName.trim(),
        quantity: Math.round(l.quantity),
        productCode: l.notInMenu || l.billing === "pending_price" ? null : l.productCode,
        ...(l.notInMenu || l.billing ? lineKey(l.from?.line, state.menuLines) : {}),
        ...(l.billing ? { billing: l.billing } : {}),
        // SCRUM-904: the chat's note on the dish, as the reviewer left it.
        notes: l.notes?.trim() || null,
        // SCRUM-926: the option shown, where options share the code, so the kitchen gets that one.
        ...(!l.notInMenu && l.billing !== "pending_price" && l.options && l.matchedName && l.options.includes(l.matchedName) ? { option: l.matchedName } : {}),
        // SCRUM-946: the price shown, for each item.
        ...(!l.billing && typeof l.price === "number" && Number.isFinite(l.price) && l.price > 0 ? { price: Math.round(l.price * 100) / 100 } : {}),
        // SCRUM-1170: a bar line's table, as the text's heading says it.
        ...(l.menu === "bar" && (l.audience === "kids" || l.audience === "adults") ? { audience: l.audience } : {}),
      };
    });
  // SCRUM-958: the adults' lines the read folded before the review, counted for the toast.
  // SCRUM-1097 (D6): one that names the kids' set-menu choice goes as the adults' SET line of that
  // choice, so an adults' Own menu holds it (the kids' set menu is no longer copied into theirs); the
  // approval counts it as folded all the same. The rest is a count, as before.
  const foldedLines = foldedBeforeReviewOf(review, state);
  for (const f of foldedLines) {
    if (f.itemId && f.option) menuLines.push({ menu: "adults", itemName: f.dish, quantity: 1, productCode: null, notes: null, setMenuItemId: f.itemId, option: f.option });
  }
  const foldedBefore = foldedLines.filter((f) => !(f.itemId && f.option)).length;

  const entertainment = state.entertainment
    .filter((e) => !e.notInCatalogue || e.decision === "keep")
    .filter((e) => (e.templateId || e.name.trim()) && e.quantity > 0)
    .map((e, i) => {
      note(`entertainment:${i}`, e);
      const t = e.templateId ? review.catalogue.entertainment.find((x) => x.id === e.templateId) : undefined;
      // SCRUM-904: a show with a time is an Entertainment Act at that time as well.
      const time = e.time && TIME.test(e.time) ? { time: e.time } : {};
      // SCRUM-1099 (D27): the chat's time over an activity held at another time, only where the person took it.
      const moved = e.heldTime && e.moveTime ? { moveTime: true as const } : {};
      if (!t) {
        // SCRUM-1099 (D28): a show the park's list does not have: an activity marked "Outside company", with its note.
        const showNote = e.note?.trim() ? e.note.trim().slice(0, 500) : null;
        // SCRUM-1170: marked "Outside company" only where the review says so; else an activity typed on the party.
        return { templateId: null, name: e.name.trim(), quantity: Math.round(e.quantity), notes: showNote, ...time, ...(e.outsideCompany ? { outsideCompany: true } : {}), ...moved };
      }
      // SCRUM-1170: what the show costs on this party in all, when it is not the list's price for one.
      const amount = e.total ?? (e.chatPrice !== null ? e.chatPrice * e.quantity : null);
      const total = amount !== null && Number.isFinite(amount) && amount >= 0 ? { total: Math.round(amount * 100) / 100 } : {};
      return { templateId: t.id, name: t.name.trim(), quantity: Math.round(e.quantity), notes: e.note?.trim().slice(0, 500) || null, ...time, ...moved, ...total, ...(e.billable !== undefined ? { billable: e.billable } : {}) };
    });

  // SCRUM-1170: the charges that are no dish, drink or show: a line with a price is one of the
  // party's own extras; one the text (and the reviewer) gives no price is kept in the notes for
  // the team in its own words, never dropped.
  const extras: NonNullable<BeoAiApproveBody["extras"]> = [];
  const unpricedExtras: string[] = [];
  (state.extras ?? []).filter((x) => x.name.trim() && x.quantity > 0).forEach((x, i) => {
    note(`extra:${i}`, x);
    if (typeof x.total === "number" && Number.isFinite(x.total) && x.total >= 0) {
      const unit = typeof x.unitPrice === "number" && Math.abs(x.unitPrice * x.quantity - x.total) < 0.005 ? x.unitPrice : x.quantity === 1 ? x.total : null;
      extras.push({ ...lineKey(x.from?.line, state.extras ?? []), name: x.name.trim().slice(0, 200), quantity: Math.round(x.quantity), unitPrice: unit, total: Math.round(x.total * 100) / 100, ...(x.note?.trim() ? { note: x.note.trim().slice(0, 500) } : {}) });
    } else {
      unpricedExtras.push(`${x.name.trim()}${x.quantity > 1 ? ` × ${x.quantity}` : ""}`.slice(0, 500));
    }
  });

  const otherLines = [
    ...state.otherLines.filter((o) => o.decision === "keep").map((o, i) => {
      note(`other:${i}`, { from: o.from, changed: false });
      return o.text;
    }),
    ...unpricedExtras,
  ];

  const event: BeoAiApproveBody["event"] = {};
  if (state.childName?.value.trim()) {
    event.childName = state.childName.value.trim();
    note("childName", state.childName);
  }
  for (const k of ["numChildren", "numAdults"] as const) {
    const f = state[k];
    if (f && Number.isInteger(f.value) && f.value >= 0) {
      event[k] = f.value;
      note(k, f);
    }
  }
  for (const k of ["startTime", "endTime"] as const) {
    const f = state[k];
    if (f && TIME.test(f.value)) {
      event[k] = f.value;
      note(k, f);
    }
  }
  // SCRUM-814: the date the confirmation names, only where it differs from the booked one and was ticked.
  // SCRUM-904: its mark is the line it came from (the conversation's own date, else the ruling's).
  if (state.date?.differs && state.useDate) {
    event.eventDate = state.date.read;
    note("eventDate", { from: state.date.from !== undefined ? state.date.from : review.ruling, changed: false });
  }
  if (review.finalMessage) event.internalStaffNotes = review.finalMessage;
  // SCRUM-904: the age the child turns, and the family's number where it is not the saved one.
  if (state.childAge && Number.isInteger(state.childAge.value) && state.childAge.value >= 0 && state.childAge.value <= 120) {
    event.kidTurningAge = state.childAge.value;
    note("kidTurningAge", state.childAge);
  }
  const phone = state.details.whatsapp;
  if (phone.value.trim() && !(phone.saved !== null && samePhone(phone.value, phone.saved))) {
    event.whatsappPhoneRaw = phone.value.trim();
    note("whatsapp", phone);
  }
  // SCRUM-1031: the expected extra guests and the socks arrangement, only where the chat (or the
  // reviewer) gives them; "Not set" sends none (the party keeps its own), and the note goes with
  // "Other / Custom" alone.
  for (const k of ["expectedExtraKids", "expectedExtraAdults"] as const) {
    const f = state[k];
    if (f && Number.isInteger(f.value) && f.value >= 0 && f.value <= EXPECTED_EXTRA_MAX) {
      event[k] = f.value;
      note(k, f);
    }
  }
  const socks = state.socks;
  if (socks?.value.arrangement) {
    event.socksArrangement = socks.value.arrangement;
    const socksNote = socks.value.note.trim();
    if (socks.value.arrangement === "other" && socksNote) event.socksNote = socksNote;
    note("socksArrangement", socks);
  }
  // SCRUM-904: when the food and the drinks are served, only where the chat (or the reviewer) gives a time.
  const service: NonNullable<BeoAiApproveBody["service"]> = {};
  for (const k of ["kidsFoodTime", "adultsFoodTime", "barServiceTime"] as const) {
    const f = state[k];
    if (f && TIME.test(f.value)) {
      service[k] = f.value;
      note(k, f);
    }
  }

  const c = state.cake?.value;
  const cakeDraft = c
    ? {
        mode: c.mode,
        notes: c.notes.trim() || null,
        time: TIME.test(c.time) ? c.time : null,
        // SCRUM-904: how many, whether it comes with the package and its price, only where given.
        ...(typeof c.quantity === "number" && Number.isInteger(c.quantity) && c.quantity >= 1 && c.quantity <= 20 ? { quantity: c.quantity } : {}),
        ...(typeof c.included === "boolean" ? { included: c.included } : {}),
        ...(typeof c.price === "number" && c.price >= 0 ? { price: Math.round(c.price) } : {}),
      }
    : null;
  // SCRUM-787: a cake whose type is not said is sent for its time and notes only; with neither, nothing.
  const cake =
    cakeDraft && (cakeDraft.mode || cakeDraft.notes || cakeDraft.time || cakeDraft.quantity !== undefined || cakeDraft.included !== undefined || cakeDraft.price !== undefined)
      ? cakeDraft
      : null;
  if (cake) {
    note("cake", state.cake);
    if (cake.mode === "INTERNAL" && cake.included !== true && cake.price && cake.price > 0) {
      const quantity = cake.quantity ?? 1;
      extras.push({
        ...lineKey(state.cake?.from?.line, state.extras ?? []),
        name: "Park birthday cake", quantity, unitPrice: cake.price, total: cake.price * quantity,
      });
    }
  }

  const deposit =
    state.deposit && state.deposit.value.amount > 0
      ? {
          amount: Math.round(state.deposit.value.amount),
          paid: review.proposal.deposit?.paid === true,
          date: /^\d{4}-\d{2}-\d{2}$/.test(state.deposit.value.date) ? state.deposit.value.date : null,
        }
      : null;
  if (deposit) note("deposit", state.deposit);
  // SCRUM-1170: the deposit the text says was paid, typed as the party's deposit where its park types them.
  const typed = state.typedDeposit?.value;
  const typedDeposit =
    typed && Number.isFinite(typed.amount) && typed.amount >= 1
      ? { amountThb: Math.round(typed.amount), date: /^\d{4}-\d{2}-\d{2}$/.test(typed.date) ? typed.date : null }
      : null;
  if (typedDeposit) note("typedDeposit", state.typedDeposit ?? null);

  // SCRUM-827: the rest of the BEO, in the same pass.
  const details = approveDetailsOf(state, note);
  // SCRUM-1099 (D6): the adults' food only where the chat (or the reviewer) chose it; not chosen sends nothing.
  const adultsMode = state.adultsMode?.value ?? null;
  if (adultsMode) note("adultsMode", state.adultsMode ?? null);

  return {
    conversationId: ids.conversationId,
    messageId: ids.messageId,
    ...(review.currentState ? { expectedState: review.currentState.version } : {}),
    package: pkg ? { templateId: pkg.id, addOns } : null,
    setMenu,
    menuLines,
    ...(foldedBefore > 0 ? { adultsFolded: foldedBefore } : {}),
    entertainment,
    ...(adultsMode ? { adultsMode } : {}),
    otherLines,
    event,
    ...(Object.keys(service).length > 0 ? { service } : {}),
    cake,
    // A deposit typed here is the one written; the chat's claim beside it would say the same.
    deposit: typedDeposit ? null : deposit,
    ...(typedDeposit ? { typedDeposit } : {}),
    ...(extras.length > 0 ? { extras } : {}),
    // SCRUM-843: the party's deposit as this review was read with, so one that moved since is kept.
    ...(review.oneDeposit ? { expectedDeposit: { amountThb: review.oneDeposit.amountThb, date: review.oneDeposit.date } } : {}),
    details,
    sources,
  };
}

/**
 * SCRUM-827: the sources the approval recorded, by the editor's field, for
 * the marks the form wears once the BEO opens filled: `team:partyHost` →
 * "team", and so on. "staff" is a value the reviewer changed.
 */
export type ApprovedMarks = Record<string, BeoAiOrigin | "staff">;
export function approvedMarksOf(sources: BeoAiApproveBody["sources"]): ApprovedMarks {
  const marks: ApprovedMarks = {};
  for (const s of sources) marks[s.field] = s.source;
  return marks;
}

/** The editor's sections, and the approved fields each one wears the "from the chat" chip for. */
export const APPROVED_SECTIONS: Record<string, (field: string) => boolean> = {
  // SCRUM-1031: the expected extra guests and the socks arrangement are Event Info's too.
  "event-info": (f) => ["title", "childName", "numChildren", "numAdults", "startTime", "endTime", "eventDate", "bookingName", "locationText", "specialRequests", "activities", "decoration", "kidTurningAge", "whatsapp", "expectedExtraKids", "expectedExtraAdults", "socksArrangement"].includes(f),
  // SCRUM-904: the shows approved are the Party Host section's Entertainment Acts too.
  // SCRUM-1099 (D22): the chat's own moments are activities too, beside the shows' acts.
  "party-host": (f) => f.startsWith("team:partyHost") || f.startsWith("team:entertainmentHost") || f.startsWith("entertainment:") || f.startsWith("activity:"),
  "birthday-package": (f) => f === "package" || f.startsWith("addOn:") || f.startsWith("entertainment:") || f.startsWith("extra:"),
  "party-details": (f) => f.startsWith("pos") || f === "deposit" || f === "typedDeposit",
  "setup-plan": (f) => f.startsWith("setup") || f === "team:setupResponsible",
  // SCRUM-1099 (D6, D8): the adults' food and the allergies are Food & Drinks'.
  "kitchen-plan": (f) => f === "setMenu" || f === "cake" || f.startsWith("choice:") || f.startsWith("menu:") || f === "kidsFoodTime" || f === "adultsFoodTime" || f === "barServiceTime" || f === "kitchenNotes" || f === "adultsMode" || f === "allergies",
  // SCRUM-1099 (D23): the words on the moments the timeline shows.
  timeline: (f) => f.startsWith("timeline:") || f.startsWith("stepWords:") || f.startsWith("activity:"),
};

/** The sections the approval filled, for the chip and for opening them. */
export function approvedSectionsOf(marks: ApprovedMarks): string[] {
  const fields = Object.keys(marks);
  return Object.entries(APPROVED_SECTIONS).filter(([, has]) => fields.some(has)).map(([section]) => section);
}
