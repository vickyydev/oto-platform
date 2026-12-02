import type { ActivityPerson } from "./beoActivityPeople";
import { beoClockOf, clockAtMinute } from "./beoClock";
import {
  beoMadeSteps,
  foldStepWords,
  sameTimelineStep,
  STEP_ADULTS_MENU,
  STEP_CAKE,
  STEP_GUESTS_ARRIVE,
  STEP_KIDS_MENU,
  STEP_SETUP_READY,
  type BeoMadeStep,
  type BeoTimelineActivity,
  type BeoTimelineKind,
  type BeoTimelineSource,
  type BeoUntimedHome,
} from "./beoTimeline";
import { sameMomentOf } from "./beoSameMoment";

/**
 * THE PROGRAMME: ONE LIST (SCRUM-1096, BEO redesign story D1; BUILD_PLAN.md 2.2, 4.3, 4.5; D22 to D26).
 *
 * The party's programme and its timeline are one list, in time order: the rows the BEO makes from
 * its own fields (setup ready, guests arrive, the drinks, the kids' and the adults' menus, the
 * cake, the party's end) and the activities people add (with who runs them, a note, and an
 * "Outside company" mark). A moment is entered once, so the list has no duplicates:
 *
 *   - "Party ends" is a row of the end time (`party_end`). It is shown, never stored and never
 *     ticked: the end time stores no step (SCRUM-1027);
 *   - words a manager adds to a row the BEO makes (`beo_timeline_step_words`, D23) are its `words`
 *     ("Guests arrive · photo zone, free play"); an activity's own note is its `words`;
 *   - food and drinks served at the same minute are one row ("15:30 Food and drinks: adults'
 *     menu, bar"); the stored rows the Day-of view ticks stay one per key (`ticks`);
 *   - a dish's own serving time has a stable key (`kids_food::grp:dessert`, shared/beoTimeline.ts),
 *     and the key of before ("kids_food::13:00") still finds its stored tick and its hidden state;
 *   - a row hidden from the timeline (`core_events.suppressed_timeline_sources`) is listed apart
 *     (`hidden`), so it can be shown again;
 *   - no new typed rows: older rows typed by hand still show (R23, D24 A), and one that reads like a
 *     row the BEO makes at the same minute (shared/beoSameMoment.ts) is marked `repeatOf`; one that
 *     says exactly what a row the BEO makes says at its minute is shown once, as before (SCRUM-1027);
 *   - a show on the POS bill (`beo_entertainment_selections`, written by AI approval, D26 B) marks
 *     the activity of its name; one with no activity is listed with no time.
 *
 * Today's readers (the print, the Day-of view, the editor's preview, the view-only page) still read
 * `buildBeoTimeline`; the record's Programme part and, in D5, those readers read this list
 * (GET /api/events/:eventId/beo/programme). The contract: PART_ROUTES.md section 13.
 */

/** The list's own words for the drinks' row (the approved list: "14:30 Drinks"). */
export const PROGRAMME_DRINKS = "Drinks";
export const STEP_PARTY_ENDS = "Party ends";
export const PARTY_END_KEY = "party_end";

export type BeoProgrammeOrigin = "beo" | "activity" | "typed" | "billed_show";
/** Where a row's time is changed: the Event window (start, end), Food & Drinks' field (re-timed from the Programme window too), the activity itself; null: not re-timed (an older typed row, a setup task). */
export type BeoProgrammeTimeFrom = "event" | "food" | "activity" | null;

export interface BeoProgrammeActivity extends BeoTimelineActivity {
  outsideCompany?: boolean | null;
  /** The activity's people as the window edits them (each with its kind, id and `kept` mark). */
  peopleEntries?: readonly ActivityPerson[] | null;
}

export interface BeoProgrammeSource extends BeoTimelineSource {
  activities?: readonly BeoProgrammeActivity[] | null;
  /** Words added to the rows the BEO makes, by the row's key (`beo_timeline_step_words`). */
  stepWords?: ReadonlyArray<{ sourceKey: string; words: string }> | null;
  /** The shows on the POS bill (`beo_entertainment_selections`). */
  billedShows?: ReadonlyArray<{ id: string; name: string; billable?: boolean | null }> | null;
}

/** One stored row the Day-of view ticks: a row the BEO makes by its key, an older typed row by its id. */
export interface BeoProgrammeTick {
  key: string;
  rowId: string | null;
  isCompleted: boolean;
}

/** One key of a row as its own row says it: a joined food row's words and label are made of these. */
export interface BeoProgrammeMember {
  key: string;
  /** The key's own row's words ("Drinks", "Kids' menu served"). */
  label: string;
  /** The key's own row's detail ("ZZ Dessert" for a group served at its own time); else null. */
  detail: string | null;
  /** The words added to this key's row alone (`beo_timeline_step_words`), or an activity's note; else null. */
  words: string | null;
}

export interface BeoProgrammeRow {
  /** A row the BEO makes: its key ("cake", "kids_food::grp:dessert"); a joined food row: its first row's; an activity: "entertainment::<id>"; an older typed row: "row:<id>"; a show on the bill with no activity: "show:<id>". */
  key: string;
  /** Every key the row stands for: one, or each food and drink row joined at the minute. Words, hide and re-timing act on these. */
  keys: string[];
  /** Each of `keys` as its own row says it, in the same order: the words a window edits and adds to, key by key (a joined row's `words` are these joined). */
  members: BeoProgrammeMember[];
  time: string | null;
  minuteOfDay: number | null;
  origin: BeoProgrammeOrigin;
  kind: BeoTimelineKind;
  label: string;
  /** What the BEO says beside it: the cake ("Own cake: Candles"), a group served at its own time ("Dessert"); else null. */
  detail: string | null;
  /** A row the BEO makes: the words a manager added to it; an activity: its note; else null. */
  words: string | null;
  person: string | null;
  people: string[];
  outsideCompany: boolean;
  /** D26 B: a show the POS charges (AI approval wrote it); its amount is the POS's (BUILD_PLAN 3.4). */
  billedShow: { id: string; name: string; billable: boolean } | null;
  timeFrom: BeoProgrammeTimeFrom;
  /** Where a row with no time is shown instead (shared/beoTimeline.ts). */
  home: BeoUntimedHome;
  /** D24: an older typed row that reads like a row the BEO makes at its minute: that row. */
  repeatOf: { key: string; label: string } | null;
  /** The stored rows the Day-of view ticks; none for "Party ends" and a show with no activity. */
  ticks: BeoProgrammeTick[];
  isCompleted: boolean;
  /** An activity as the Programme window edits it. */
  activity: { id: string; name: string; time: string | null; note: string | null; outsideCompany: boolean; people: ActivityPerson[] } | null;
}

export interface BeoProgramme {
  /** In time order. */
  rows: BeoProgrammeRow[];
  /** Rows the BEO makes that are hidden from the timeline, in time order. */
  hidden: BeoProgrammeRow[];
  /** Rows with no time, in the order they are made. */
  untimed: BeoProgrammeRow[];
}

const KIND_ORDER: Record<BeoTimelineKind, number> = { party: 0, food: 1, activity: 2, other: 3 };
const DAY = 24 * 60;
const minuteAt = (minute: number) => ((minute % DAY) + DAY) % DAY;
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The food and drink lists whose rows join at a shared minute, by the head of their keys. */
const FOOD_LIST_WORDS: Record<string, string> = { kids_food: "kids' menu", adults_food: "adults' menu", bar_service: "bar" };
const headOf = (key: string) => key.split("::")[0] ?? key;
/** A row of a food or drink list (its menu's time, or a dish's own) or an old service block: one that joins at a shared minute. */
const joinsAtMinute = (key: string) => headOf(key) in FOOD_LIST_WORDS || headOf(key) === "kitchen_service";

/** The list's words for a row the BEO makes. */
function labelOf(step: BeoMadeStep): string {
  const head = headOf(step.key);
  if (head === "bar_service") return PROGRAMME_DRINKS;
  return step.label;
}

/** Where the row of one key is re-timed (a joined row: each of its keys has its own). */
export function programmeTimeFromOfKey(key: string): BeoProgrammeTimeFrom {
  return timeFromOf(key);
}

/** Whether a key is a dish's or a drink's own serving time ("kids_food::grp:dessert"): the head of its key is its list's. */
export function isServingKey(key: string): boolean {
  return key.includes("::") && headOf(key) in FOOD_LIST_WORDS;
}

/** The list a key's row belongs to ("kids_food", "bar_service", …): the head of its key. */
export const programmeKeyHead = headOf;

/** Where a row the BEO makes is re-timed. */
function timeFromOf(key: string): BeoProgrammeTimeFrom {
  const head = headOf(key);
  if (key === "guests_arrive" || key === PARTY_END_KEY) return "event";
  if (key === "setup_ready" || key === "cake" || head in FOOD_LIST_WORDS) return "food";
  if (head === "entertainment") return "activity";
  return null;
}

/** A row of several food and drink rows at one minute: "Food and drinks: adults' menu, bar". */
function joinedLabel(rows: readonly BeoProgrammeRow[]): string {
  const parts = rows.map((row) => {
    const words = FOOD_LIST_WORDS[headOf(row.key)];
    if (!words) return row.label;
    return row.detail ? `${words} (${row.detail})` : words;
  });
  const drinks = rows.some((row) => headOf(row.key) === "bar_service");
  return `${drinks ? "Food and drinks" : "Food"}: ${parts.join(", ")}`;
}

/** The list's rows of one party, from the stored BEO. */
export function buildBeoProgramme(src: BeoProgrammeSource): BeoProgramme {
  const hiddenKeys = new Set(src.suppressedSources ?? []);
  const rows = [...(src.rows ?? [])];
  const storedAuto = new Map<string, { id: string; isCompleted?: boolean | null }>();
  for (const row of rows) if (row.isSystemGenerated && row.sourceKey) storedAuto.set(row.sourceKey, row);
  const words = new Map<string, string>();
  for (const w of src.stepWords ?? []) if (text(w.words)) words.set(w.sourceKey, text(w.words));
  const acts = new Map((src.activities ?? []).map((a) => [a.id, a] as const));
  const shows = [...(src.billedShows ?? [])];
  const showOf = (name: unknown) => {
    const folded = foldStepWords(name);
    const show = folded ? shows.find((s) => foldStepWords(s.name) === folded) : undefined;
    return show ? { id: show.id, name: show.name, billable: show.billable !== false } : null;
  };

  const madeRows: Array<{ row: BeoProgrammeRow; hidden: boolean; at: number; stepLabel: string }> = [];
  const untimed: BeoProgrammeRow[] = [];
  const made = beoMadeSteps(src);
  made.forEach((step, at) => {
    const isHidden = hiddenKeys.has(step.key) || (!!step.legacyKey && hiddenKeys.has(step.legacyKey));
    const stored = storedAuto.get(step.key) ?? (step.legacyKey ? storedAuto.get(step.legacyKey) : undefined) ?? null;
    const actId = step.key.startsWith("entertainment::") ? step.key.slice("entertainment::".length) : null;
    const act = actId ? acts.get(actId) ?? null : null;
    const ownWords = act ? text(act.notes) || null : words.get(step.key) ?? null;
    const row: BeoProgrammeRow = {
      key: step.key,
      keys: [step.key],
      members: [{ key: step.key, label: labelOf(step), detail: step.detail, words: ownWords }],
      time: step.clock?.time ?? null,
      minuteOfDay: step.clock?.minute ?? null,
      origin: act ? "activity" : "beo",
      kind: step.kind,
      label: labelOf(step),
      detail: step.detail,
      words: ownWords,
      person: step.person,
      people: step.people,
      outsideCompany: !!act?.outsideCompany,
      billedShow: act ? showOf(act.customName) : null,
      timeFrom: timeFromOf(step.key),
      home: step.home,
      repeatOf: null,
      ticks: [{ key: step.key, rowId: stored?.id ?? null, isCompleted: !!stored?.isCompleted }],
      isCompleted: !!stored?.isCompleted,
      activity: act
        ? { id: act.id, name: text(act.customName), time: beoClockOf(act.startTime)?.time ?? null, note: text(act.notes) || null, outsideCompany: !!act.outsideCompany, people: [...(act.peopleEntries ?? [])] }
        : null,
    };
    if (!step.clock) {
      // No time: not on the timeline, and nothing stored to tick. A hidden one is listed with the hidden, to be shown again.
      const untimedRow = { ...row, ticks: [], isCompleted: false };
      if (isHidden) madeRows.push({ row: untimedRow, hidden: true, at, stepLabel: step.label });
      else untimed.push(untimedRow);
      return;
    }
    madeRows.push({ row, hidden: isHidden, at, stepLabel: step.label });
  });

  // "Party ends": the end time's row, shown and never stored (SCRUM-1027: the end time stores no step).
  const end = beoClockOf(src.endTime);
  if (end) {
    madeRows.push({
      row: {
        key: PARTY_END_KEY, keys: [PARTY_END_KEY], members: [{ key: PARTY_END_KEY, label: STEP_PARTY_ENDS, detail: null, words: words.get(PARTY_END_KEY) ?? null }],
        time: end.time, minuteOfDay: end.minute, origin: "beo", kind: "party", label: STEP_PARTY_ENDS,
        detail: null, words: words.get(PARTY_END_KEY) ?? null, person: null, people: [], outsideCompany: false, billedShow: null,
        timeFrom: "event", home: "timeline", repeatOf: null, ticks: [], isCompleted: false, activity: null,
      },
      hidden: hiddenKeys.has(PARTY_END_KEY),
      at: made.length,
      stepLabel: STEP_PARTY_ENDS,
    });
  }

  // Food and drinks at one minute are one row; each stored row keeps its own tick.
  const shownMade = madeRows.filter((m) => !m.hidden);
  const groups: Array<{ members: BeoProgrammeRow[]; at: number }> = [];
  for (const m of shownMade) {
    const joins = m.row.origin === "beo" && joinsAtMinute(m.row.key);
    const same = joins ? groups.find((g) => joinsAtMinute(g.members[0]!.key) && g.members[0]!.origin === "beo" && g.members[0]!.minuteOfDay === m.row.minuteOfDay) : undefined;
    if (same) same.members.push(m.row);
    else groups.push({ members: [m.row], at: m.at });
  }
  const shownRows = groups.map(({ members, at }) => {
    if (members.length === 1) return { row: members[0]!, at };
    const ticks = members.flatMap((r) => r.ticks);
    const memberWords = members.map((r) => r.words).filter((w): w is string => !!w);
    const row: BeoProgrammeRow = {
      ...members[0]!,
      keys: members.flatMap((r) => r.keys),
      members: members.flatMap((r) => r.members),
      label: joinedLabel(members),
      detail: null,
      words: memberWords.length ? memberWords.join(" · ") : null,
      ticks,
      isCompleted: ticks.every((t) => t.isCompleted),
    };
    return { row, at };
  });

  // The older typed rows: shown, never given a time they do not have; a likely repeat is marked.
  const start = beoClockOf(src.startTime);
  const typed = rows
    .map((row, at) => ({ row, at }))
    .filter(({ row }) => !row.isSystemGenerated)
    .sort((a, b) => (a.row.sortOrder ?? 0) - (b.row.sortOrder ?? 0) || a.at - b.at)
    .map(({ row }) => row);
  const kept: BeoProgrammeRow[] = [];
  // A typed row is said once only when it says the BEO's own words for a row at its minute, as the
  // timeline of before compared them (SCRUM-1027: "Drinks Service"). The list's own words ("Drinks")
  // and "Party ends", a row the list adds, are not compared: an older typed row that says them was
  // shown (and ticked) before, so it stays shown, marked as a likely repeat below, until a person
  // removes one (BUILD_PLAN 1.2, D24 A: nothing is hidden without a person).
  const madeForSame = shownMade
    .filter((m) => m.row.key !== PARTY_END_KEY)
    .map((m) => ({ minuteOfDay: m.row.minuteOfDay ?? -1, label: m.stepLabel }));
  for (const row of typed) {
    const offset = Number(row.offsetFromStartMinutes);
    const timed = !!start && Number.isFinite(offset);
    const minute = timed ? minuteAt(start!.minute + offset) : null;
    const typedRow: BeoProgrammeRow = {
      key: `row:${row.id}`, keys: [`row:${row.id}`], members: [{ key: `row:${row.id}`, label: row.label, detail: null, words: null }],
      time: timed ? clockAtMinute(start!.minute + offset) : null, minuteOfDay: minute,
      origin: "typed", kind: "other", label: row.label, detail: null, words: null, person: null, people: [], outsideCompany: false,
      billedShow: null, timeFrom: null, home: "timeline", repeatOf: null,
      ticks: [{ key: `row:${row.id}`, rowId: row.id, isCompleted: !!row.isCompleted }], isCompleted: !!row.isCompleted, activity: null,
    };
    if (minute === null) {
      untimed.push(typedRow);
      continue;
    }
    // The same words at the same minute as a row the BEO makes, or as a row already kept: shown once (SCRUM-1027).
    if (madeForSame.some((m) => sameTimelineStep(m, { minuteOfDay: minute, label: row.label })) || kept.some((k) => sameTimelineStep({ minuteOfDay: k.minuteOfDay ?? -1, label: k.label }, { minuteOfDay: minute, label: row.label }))) continue;
    const repeat = sameMomentOf(row.label, minute, shownRows.map((s) => s.row).filter((r) => r.origin === "beo"));
    if (repeat) typedRow.repeatOf = { key: repeat.row.key, label: repeat.row.label };
    kept.push(typedRow);
  }

  // A show on the POS bill with no activity of its name: listed, with no time of its own.
  const named = new Set((src.activities ?? []).map((a) => foldStepWords(a.customName)).filter(Boolean));
  for (const show of shows) {
    if (named.has(foldStepWords(show.name))) continue;
    untimed.push({
      key: `show:${show.id}`, keys: [`show:${show.id}`], members: [{ key: `show:${show.id}`, label: show.name, detail: null, words: null }],
      time: null, minuteOfDay: null, origin: "billed_show", kind: "activity", label: show.name,
      detail: null, words: null, person: null, people: [], outsideCompany: false, billedShow: { id: show.id, name: show.name, billable: show.billable !== false },
      timeFrom: null, home: "entertainment", repeatOf: null, ticks: [], isCompleted: false, activity: null,
    });
  }

  const ordered = (list: Array<{ row: BeoProgrammeRow; at: number }>) =>
    list
      .sort((a, b) =>
        (a.row.minuteOfDay ?? 0) - (b.row.minuteOfDay ?? 0)
        || Number(a.row.key === PARTY_END_KEY) - Number(b.row.key === PARTY_END_KEY)
        || KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind]
        || a.at - b.at)
      .map(({ row }) => row);
  return {
    rows: ordered([...shownRows, ...kept.map((row, i) => ({ row, at: made.length + 1 + i }))]),
    hidden: ordered(madeRows.filter((m) => m.hidden).map((m) => ({ row: m.row, at: m.at }))),
    untimed,
  };
}

/** The rows the BEO makes as shown now (not hidden, with a time): what the same-moment guard compares a new activity with. */
export function programmeMomentRows(programme: BeoProgramme): BeoProgrammeRow[] {
  return programme.rows.filter((row) => row.origin === "beo");
}

/** Every row of the list: shown, hidden and with no time. */
export const programmeAllRows = (programme: BeoProgramme): BeoProgrammeRow[] => [...programme.rows, ...programme.hidden, ...programme.untimed];
const allRows = programmeAllRows;

/** The words of the row one key stands for, as its own row says them ("Drinks" in "Food and drinks: kids' menu, bar"); null when the list has no such key. */
export function programmeKeyLabel(programme: BeoProgramme, key: string): string | null {
  for (const row of allRows(programme)) {
    const member = row.members.find((m) => m.key === key);
    if (member) return member.label;
  }
  return null;
}

/** The keys words may be added to: every row the BEO makes on this party, shown, hidden or with no time ("Party ends" among them). An activity keeps its own note. */
export function programmeWordKeys(programme: BeoProgramme): Set<string> {
  return new Set(allRows(programme).filter((row) => row.origin === "beo").flatMap((row) => row.keys));
}

/** The keys that may be hidden from the timeline: every row the BEO makes and every activity (an older typed row is removed, not hidden). */
export function programmeHideKeys(programme: BeoProgramme): Set<string> {
  return new Set(allRows(programme).filter((row) => row.origin === "beo" || row.origin === "activity").flatMap((row) => row.keys));
}

/** A row in one line, as a reader prints it: "Guests arrive · photo zone, free play", "Magician · Outside company". */
export function programmeRowLine(row: Pick<BeoProgrammeRow, "label" | "detail" | "words" | "person" | "outsideCompany">): string {
  return [
    `${row.label}${row.detail ? `: ${row.detail}` : ""}`,
    row.words,
    row.outsideCompany ? "Outside company" : null,
    row.person,
  ].filter(Boolean).join(" · ");
}

/** The words the list uses for the rows the BEO makes, by key (for a reader that names a row by its key alone). */
export const PROGRAMME_ROW_WORDS: Record<string, string> = {
  setup_ready: STEP_SETUP_READY,
  guests_arrive: STEP_GUESTS_ARRIVE,
  bar_service: PROGRAMME_DRINKS,
  kids_food: STEP_KIDS_MENU,
  adults_food: STEP_ADULTS_MENU,
  cake: STEP_CAKE,
  [PARTY_END_KEY]: STEP_PARTY_ENDS,
};
