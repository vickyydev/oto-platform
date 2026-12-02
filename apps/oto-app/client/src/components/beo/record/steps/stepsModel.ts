/**
 * SCRUM-1101 (BEO redesign story I, I1 and I2; BUILD_PLAN.md 4.7, D37; boards/B-NewParty.dc.html):
 * WHAT THE NEW PARTY'S STEPS SAY, worked out from what the record reads.
 *
 * Pure: the stepper's items (each part's label, its line under it, its ✓ or "1 open", Food &
 * Drinks' five parts while it is the step shown), the progress over the four parts, each step's
 * heading words, the footer's Back and primary action, the right-hand summary, and what the device
 * keeps of where the person is. The screens draw only what these answer, so the checks hold the
 * words without a browser.
 *
 * Where the board drew a party that does not exist yet ("Create the party", "Draft kept on this
 * device"), the plan is more specific (BUILD_PLAN.md 4.7, D37): New Event makes the party and Steps
 * opens on it; each step saves its own part as the person goes; Review's one action is **Finish**,
 * which stamps the steps done and opens the record. The words say so.
 */
import {
  FOOD_SUBS,
  STEP_PARTS,
  STEP_SEQUENCE,
  foodSubOf,
  isStepKey,
  partOfStep,
  stepAfter,
  stepBefore,
  stepsOfPart,
  type FoodSub,
  type StepKey,
  type StepPart,
} from "@shared/beoSteps";
import { PARTY_NEEDS_START_TIME, START_TIME_NOT_A_TIME, isStartTime } from "@shared/eventStartTime";
import { NO_QUOTE_WHY, RECORD_PART_INFO, clockOf, partyDayOf, summaryOf, timesOf, type AttentionItem, type RecordReads, type SummaryCell } from "../recordModel";
import type { RecordTone } from "../recordTones";
import { notesPaneOf, type PaneRead } from "../paneModel";

export type { FoodSub, StepKey, StepPart };

// ─── Each step's words (boards/B-NewParty) ───────────────────────────────────

export const FOOD_SUB_LABELS: Readonly<Record<FoodSub, string>> = {
  allergy: "Allergy and kitchen notes",
  kids: "Kids' set menu",
  adults: "Adults' food",
  barcake: "Bar and cake",
  setup: "Setup & table",
};

const FOOD_SUB_INTROS: Readonly<Record<FoodSub, string>> = {
  allergy: "What the kitchen must know before it cooks.",
  kids: "The kids' dishes, their serving time and the set menu's choices.",
  adults: "Its own menu. Nothing is copied from the kids' menu. Priced at the POS.",
  barcake: "Drinks for the bar and the cake moment. Their times make the programme's rows.",
  setup: "Printed for the setup team. The ready time is always in the programme.",
};

export interface StepHeading {
  /** "Step 1 of 4", "Step 2 of 4 · Food & Drinks, part 1 of 5", "Last step". */
  kicker: string;
  /** The part's dot colour (Review's ink). */
  dot: string;
  title: string;
  intro: string;
}

export function stepHeadingOf(step: StepKey): StepHeading {
  const sub = foodSubOf(step);
  if (sub) {
    return {
      kicker: `Step 2 of 4 · Food & Drinks, part ${FOOD_SUBS.indexOf(sub) + 1} of ${FOOD_SUBS.length}`,
      dot: RECORD_PART_INFO.food.dot!,
      title: FOOD_SUB_LABELS[sub],
      intro: FOOD_SUB_INTROS[sub],
    };
  }
  if (step === "event") {
    return { kicker: "Step 1 of 4", dot: RECORD_PART_INFO.event.dot!, title: "Event", intro: "Who the party is for, when and where, and who is coming. Each fact is typed once; the later steps and the programme use it." };
  }
  if (step === "programme") {
    return { kicker: "Step 3 of 4", dot: RECORD_PART_INFO.programme.dot!, title: "Programme", intro: "One list that follows the clock, made from the times you already typed. Choose a row for its time, who runs it and a note." };
  }
  if (step === "notes") {
    return { kicker: "Step 4 of 4", dot: RECORD_PART_INFO.notes.dot!, title: "Notes", intro: "Each box says who reads it. Allergies, kitchen and setup notes have their own boxes in Food & Drinks." };
  }
  return {
    kicker: "Last step",
    dot: "#1D1D1B",
    title: "Review",
    intro: "Everything for the new party on one page. Change any part with its Change link. Each step is saved already; Finish opens the party's record.",
  };
}

/** The step after this one, as the footer names it ("Next: Kids' set menu"). */
const NEXT_NAMES: Readonly<Record<Exclude<StepKey, "review">, string>> = {
  event: "Food & Drinks",
  "food.allergy": FOOD_SUB_LABELS.kids,
  "food.kids": FOOD_SUB_LABELS.adults,
  "food.adults": FOOD_SUB_LABELS.barcake,
  "food.barcake": FOOD_SUB_LABELS.setup,
  "food.setup": "Programme",
  programme: "Notes",
  notes: "Review",
};

export interface StepFooter {
  /** Back is offered (every step but the first). */
  back: StepKey | null;
  /** The one coral action: "Next: Food & Drinks", "Back to Review", "Finish". */
  primary: string;
  /** Where the primary action goes when the step saved (Review: none, it finishes). */
  to: StepKey | null;
  /** The footer's one quiet line. */
  hint: string;
}

/** The footer of a step: Back and the primary action (from Review's Change link: "Back to Review"). */
export function stepFooterOf(step: StepKey, fromReview: boolean): StepFooter {
  if (step === "review") return { back: stepBefore(step), primary: "Finish", to: null, hint: "Each step is saved. Finish opens the record." };
  if (fromReview) return { back: stepBefore(step), primary: "Back to Review", to: "review", hint: "" };
  return { back: stepBefore(step), primary: `Next: ${NEXT_NAMES[step]}`, to: stepAfter(step), hint: "" };
}

// ─── The stepper (left) ──────────────────────────────────────────────────────

/** Which of Food & Drinks' five parts an attention item belongs to (the record's keys, recordModel.attentionOf). */
export function foodSubOfAttention(key: string): FoodSub | null {
  if (key === "allergy") return "allergy";
  if (key === "adultsMode") return "adults";
  if (key.startsWith("choice:")) return "kids";
  if (key === "setupResponsible") return "setup";
  return null;
}

export interface StepperSub {
  step: StepKey;
  label: string;
  current: boolean;
  /** ✓: passed and nothing open. */
  done: boolean;
  /** "1 open": the attention items of this part of Food & Drinks. */
  open: number;
  openWords: string | null;
}

export interface StepperItem {
  step: StepKey;
  part: StepPart | "review";
  label: string;
  dot: string;
  /** The line under the label ("Sat 12 Dec · 12 kids + 10 adults", "Not started"). */
  sub: string;
  current: boolean;
  done: boolean;
  open: number;
  openWords: string | null;
  /** Food & Drinks' five parts, while it is the step shown. */
  subs: StepperSub[];
}

/** What the stepper reads beside the record's reads: the steps passed and the programme's moments. */
export interface StepperInput {
  reads: RecordReads;
  attention: readonly AttentionItem[];
  current: StepKey;
  passed: ReadonlySet<StepKey>;
  /** The one list's shown rows, as the Programme part reads them (null before the list is read). */
  programme?: { count: number; first: string | null; last: string | null } | null;
}

const openWordsOf = (count: number): string | null => (count > 0 ? `${count} open` : null);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Whether a part's steps are all passed (Food & Drinks: its five parts). */
export function partPassed(part: StepPart, passed: ReadonlySet<StepKey>): boolean {
  return stepsOfPart(part).every((step) => passed.has(step));
}

export function stepperOf({ reads, attention, current, passed, programme }: StepperInput): StepperItem[] {
  const { beo } = reads;
  const openOf = (part: StepPart) => attention.filter((item) => item.part === part).length;
  // A part is begun once a step of it is passed, or while it is the one shown (as the board marks a step seen).
  const begun = (part: StepPart) => partOfStep(current) === part || stepsOfPart(part).some((step) => passed.has(step));
  const lineOf = (part: StepPart): string => {
    if (part === "event") {
      const day = partyDayOf(beo.eventDate, false);
      const kids = Number(beo.numChildren) || 0;
      const adults = Number(beo.numAdults) || 0;
      return day ? `${day} · ${kids} kids + ${adults} adults` : "Not started";
    }
    if (part === "food") {
      const first = attention.find((item) => item.part === "food");
      if (first) return first.key === "allergy" ? "Allergy not asked yet" : first.key === "adultsMode" ? "Adults' food not chosen yet" : first.words;
      if (!begun("food")) return "Not started";
      const menus = beo.kitchenPlan?.menus && typeof beo.kitchenPlan.menus === "object" ? (beo.kitchenPlan.menus as Record<string, unknown>) : {};
      const kidsAt = clockOf(menus.kidsFoodTime);
      return beo.kitchenPlan?.foodRequired === false ? "No food for this party" : kidsAt ? `Kids' menu at ${kidsAt}` : "Checked";
    }
    if (part === "programme") {
      if (!begun("programme")) return "Not started";
      if (!programme || programme.count === 0) return "No moments yet";
      return programme.first && programme.last ? `${plural(programme.count, "moment", "moments")}, ${programme.first} to ${programme.last}` : plural(programme.count, "moment", "moments");
    }
    if (!begun("notes")) return "Not started";
    // The Notes part's own reader (paneModel.notesPaneOf), the one place the record reads the requests box.
    const { boxes } = notesPaneOf(beo as PaneRead);
    return boxes.requests.trim() ? "A note for the team" : boxes.finalMessage.trim() || boxes.reminders.length > 0 ? "Notes written" : "No notes yet";
  };
  const items: StepperItem[] = STEP_PARTS.map((part) => {
    const isCurrent = partOfStep(current) === part;
    const open = openOf(part);
    const subs: StepperSub[] =
      part === "food" && isCurrent
        ? FOOD_SUBS.map((sub) => {
            const step = `food.${sub}` as const;
            const subOpen = attention.filter((item) => item.part === "food" && foodSubOfAttention(item.key) === sub).length;
            return { step, label: FOOD_SUB_LABELS[sub], current: current === step, done: current !== step && passed.has(step) && subOpen === 0, open: subOpen, openWords: openWordsOf(subOpen) };
          })
        : [];
    const first = part === "food" ? (FOOD_SUBS.find((sub) => attention.some((item) => item.part === "food" && foodSubOfAttention(item.key) === sub)) ?? "allergy") : null;
    return {
      step: first ? (`food.${first}` as StepKey) : (part as StepKey),
      part,
      label: RECORD_PART_INFO[part].label,
      dot: RECORD_PART_INFO[part].dot!,
      sub: lineOf(part),
      current: isCurrent,
      done: !isCurrent && open === 0 && partPassed(part, passed),
      open,
      openWords: openWordsOf(open),
      subs,
    };
  });
  items.push({ step: "review", part: "review", label: "Review", dot: "#1D1D1B", sub: "Check, then finish", current: current === "review", done: false, open: 0, openWords: null, subs: [] });
  return items;
}

/** "2 of 4 parts done": a part passed with nothing open. */
export function progressOf(items: readonly StepperItem[], passed: ReadonlySet<StepKey>): { done: number; words: string } {
  const done = items.filter((item) => item.part !== "review" && item.open === 0 && partPassed(item.part as StepPart, passed)).length;
  return { done, words: `${done} of 4 parts done` };
}

// ─── The summary (right): the same facts on every step ───────────────────────

export interface StepsSummaryFact {
  id: "when" | "guests" | "allergy" | "money";
  label: string;
  value: string;
  sub: string;
  tone: RecordTone;
  /** Money: what the first figure is ("Deposit"; the board's "Deposit: none yet"), said inside its tile. */
  valueLabel?: string;
  /** Money: the second line ("Still to pay"), the POS's figure. */
  second?: { label: string; value: string; sub: string; tone: RecordTone };
}

/**
 * When, Guests, Allergy and the money from the POS (BUILD_PLAN.md 4.7). The party exists (New Event
 * made it), so the money is the POS's own reading, as the record's cells read it; the allergy is
 * the one value, never "all clear" (D8).
 */
export function stepsSummaryOf(reads: RecordReads): StepsSummaryFact[] {
  const cells = summaryOf(reads);
  const cell = (id: SummaryCell["id"]) => cells.find((c) => c.id === id)!;
  const { beo } = reads;
  const room = typeof beo.locationText === "string" && beo.locationText.trim() ? beo.locationText.trim() : beo.location?.name?.trim() || "Room not set";
  const when = cell("when");
  const guests = cell("guests");
  const allergy = cell("allergy");
  // The record's money cells point to its Money part for the POS's reason ("Why: see Money"); the steps have
  // no Money part, so the reason is said here, in the POS's own words.
  const till = reads.till;
  const reason = till && till.status === "ok" && till.billing.state === "no_quote" ? till.billing.noQuote?.message ?? "The POS cannot price this party yet" : null;
  const said = (c: SummaryCell): SummaryCell => (c.sub === NO_QUOTE_WHY && reason ? { ...c, sub: reason } : c);
  const deposit = said(cell("deposit"));
  const still = said(cell("still"));
  return [
    { id: "when", label: "When", value: partyDayOf(beo.eventDate) ?? "No date set", sub: [timesOf(beo.startTime, beo.endTime) ?? "No time set", room].join(" · "), tone: when.tone },
    { id: "guests", label: "Guests", value: guests.value, sub: guests.sub, tone: guests.tone },
    { id: "allergy", label: "Allergy", value: allergy.value, sub: allergy.sub, tone: allergy.tone },
    {
      id: "money",
      label: "Money · from the POS",
      valueLabel: "Deposit",
      value: deposit.value,
      sub: deposit.sub,
      tone: deposit.tone,
      second: { label: "Still to pay", value: still.value, sub: still.sub, tone: still.tone },
    },
  ];
}

// ─── Where the person is, kept on this device ────────────────────────────────

/** What the device keeps: the steps passed, per person and party (wrapped in try/catch: a private window keeps nothing). */
export const stepsProgressKey = (userId: string | null | undefined, eventId: string) => `beo-steps:v1:${userId ?? "anyone"}:${eventId}`;

const storageOf = (): Storage | null => {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

export function readStepsPassed(key: string): StepKey[] {
  try {
    const raw = storageOf()?.getItem(key);
    if (!raw) return [];
    const held = JSON.parse(raw) as { v?: unknown; passed?: unknown };
    if (held?.v !== 1 || !Array.isArray(held.passed)) return [];
    return held.passed.filter(isStepKey);
  } catch {
    return [];
  }
}

export function writeStepsPassed(key: string, passed: Iterable<StepKey>): void {
  try {
    const list = STEP_SEQUENCE.filter((step) => new Set(passed).has(step));
    storageOf()?.setItem(key, JSON.stringify({ v: 1, passed: list, at: new Date().toISOString() }));
  } catch {
    /* kept in memory only */
  }
}

export function forgetStepsPassed(key: string): void {
  try {
    storageOf()?.removeItem(key);
  } catch {
    /* nothing kept */
  }
}

// ─── New Event (D37) ─────────────────────────────────────────────────────────

/**
 * What New Event starts with (BUILD_PLAN.md 4.7, D37): where the park opens the record, no preset
 * start time and no preset 10 children and 5 adults (the start is asked, the guests are typed);
 * elsewhere exactly as before (14:00, 10 and 5, no start box).
 */
export function newEventStartOf(recordOn: boolean): { startTime: string; numChildren: number | null; numAdults: number | null } {
  return recordOn ? { startTime: "", numChildren: null, numAdults: null } : { startTime: "14:00", numChildren: 10, numAdults: 5 };
}

/**
 * Whether New Event asks as a park that opens the record (the start asked, no preset guests): the chosen
 * park's own switch; with no park chosen (all parks), whether any park opens the record, since the server
 * then makes the party at the person's first park, which may be one (the review of the lane). With no park
 * opening the record anywhere, exactly as before.
 */
export function newEventRecordOn(park: string | null | undefined, reading: { on: (park: string | null | undefined) => boolean; anyOn: boolean }): boolean {
  return park ? reading.on(park) : reading.anyOn;
}

/** New Event's own refusal before Create, where the park asks the start (the server's words, SCRUM-836). */
export function newEventStartRefusal(recordOn: boolean, startTime: string | null | undefined): string | null {
  if (!recordOn) return null;
  const typed = (startTime ?? "").trim();
  if (!typed) return PARTY_NEEDS_START_TIME;
  return isStartTime(typed) ? null : START_TIME_NOT_A_TIME;
}
