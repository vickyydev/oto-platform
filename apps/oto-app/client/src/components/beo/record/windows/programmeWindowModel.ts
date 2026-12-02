import {
  PARTY_END_KEY,
  PROGRAMME_ROW_WORDS,
  programmeTimeFromOfKey,
  type BeoProgramme,
  type BeoProgrammeRow,
} from "@shared/beoProgramme";
import { momentOfKey, sameMomentOf } from "@shared/beoSameMoment";
import { foldStepWords } from "@shared/beoTimeline";
import {
  ACTIVITY_NOTE_MAX,
  ACTIVITY_PEOPLE_MAX,
  activityPeopleWords,
  type ActivityPersonEntry,
  type ActivityPersonType,
} from "@shared/beoActivityPeople";
import type { TillBillingReading } from "@shared/tillBilling";
import {
  isBilledShow,
  madeRowSourcesOf,
  posShowAmountOf,
  programmeMarkToneOf,
  programmeNotSetOf,
  PROGRAMME_STATE_TONES,
  repeatWords,
  type ProgrammeWords,
} from "../programmeRead";
import type { PartVersions } from "../useWindowDraft";
import { typedClockOf } from "./eventWindowModel";

/**
 * SCRUM-1096 (BEO redesign story D, D4; BUILD_PLAN.md 4.5, 4.4, 2.2, D22 to D26, D28; PART_ROUTES.md
 * 13.3 and 13.6; boards/C-Programme "the Programme window", C-Tablet, C-TabletUpright): WHAT THE
 * PROGRAMME WINDOW HOLDS AND SENDS. Pure, so the checks hold it without a browser.
 *
 *   - The window opens on the ONE list (`GET …/beo/programme`), with the Programme part's version
 *     and every part's version read before its rows. Its draft holds what a person changes: the
 *     activities by their own ids, the words on each row the BEO makes key by key (a joined row's
 *     members, never the joined words), which rows are hidden, a new time of a row the BEO makes,
 *     and the older typed rows removed.
 *   - A new activity takes an id made on the device the moment it appears (`crypto.randomUUID()`),
 *     kept in the draft and on the device, so Enter and a click, a double press or a second Save
 *     send the same id and the server stores it once.
 *   - The Save sends the Programme part only (PART_ROUTES.md 13.3): its version and only what
 *     changed; a new time of a row the BEO makes goes in `times` with the Food & Drinks version
 *     (it is a new time of its field, D23); never a deposit, a price or a field of another part.
 *   - One moment, entered once (D3): an activity named like a row the BEO makes at the same minute
 *     ("Birthday cake" at the cake's 16:00) is offered to that row as words; one named like another
 *     activity at its minute is "Already in the plan".
 *   - A show on the POS bill (D26 B) keeps its name and its charge: it is not renamed or removed
 *     here. An activity added by hand is never charged.
 *   - SCRUM-1127: each row's second line comes in pieces with their tones (`subParts`), as the
 *     part tones them (programmeRead.ts): an outside company's mark neutral, a show on the POS bill
 *     green, a likely repeat amber, an activity with no time or no name an amber "Not set"; the rest
 *     plain words. The chosen moment's line the same (`chosenSourceOf`).
 */

// ─── What the window reads ──────────────────────────────────────────────────

/** `GET /api/events/:eventId/beo/programme` as answered (PART_ROUTES.md 13.1). */
export interface ProgrammeAnswer {
  version: string;
  partVersions: PartVersions;
  programme: BeoProgramme;
}

/** A person on an activity, as the list answers them (`activity.people`) or as picked here (no stored target yet). */
export interface PersonDraft {
  type: ActivityPersonType;
  id: string;
  /** The stored target (`beo_assignment_targets.id`); "" for one picked in this window. */
  targetId: string;
  label: string;
  count: number | null;
  /** The person an older activity named before (its `assignment_target_id`), left as it is. */
  kept?: boolean;
}

export interface ActivityDraft {
  id: string;
  name: string;
  /** As typed ("1500" reads 15:00); "" when it has no time. */
  time: string;
  note: string;
  outsideCompany: boolean;
  people: PersonDraft[];
  /** D3: kept as its own activity although it reads like a row the BEO makes at its minute. */
  keepAsActivity?: boolean;
  /** Made in this window (a new activity needs its time). */
  isNew?: boolean;
}

export interface ProgrammeDraft {
  /** Every activity, stored and new, by its own id. */
  activities: Record<string, ActivityDraft>;
  /** Stored activities taken off the programme. */
  removed: Record<string, boolean>;
  /** Words on a row the BEO makes, by one of its keys (a joined row: one entry per member). */
  words: Record<string, string>;
  /** Hidden from the timeline and the print, by key (rows the BEO makes and activities). */
  hidden: Record<string, boolean>;
  /** The time of a row the BEO makes whose time is a Food & Drinks field, by key, as typed. */
  times: Record<string, string>;
  /** Older typed rows removed (D24), by their id. */
  removedRows: Record<string, boolean>;
}

/** Each field's words in "Your changes are on top: …". */
export const PROGRAMME_FIELD_WORDS: Readonly<Record<string, string>> = {
  activities: "activities",
  removed: "activities removed",
  words: "words on the timeline",
  hidden: "rows hidden or shown",
  times: "times",
  removedRows: "older rows removed",
};

/** The route's limits (server/lib/beoProgrammeBody.ts), said before anything is sent. */
export const PROGRAMME_NAME_MAX = 200;
export const PROGRAMME_WORDS_MAX = 500;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const ACT = "entertainment::";
/** The activity a key names ("entertainment::<id>"), else null. */
export const activityIdOfKey = (key: string): string | null => (key.startsWith(ACT) ? key.slice(ACT.length) : null);
const allRowsOf = (p: BeoProgramme): BeoProgrammeRow[] => [...p.rows, ...p.hidden, ...p.untimed];
/** A row the BEO makes whose every key takes its time from a Food & Drinks field (re-timed here, D23). */
const timedFromFood = (row: Pick<BeoProgrammeRow, "keys">): boolean => row.keys.every((k) => programmeTimeFromOfKey(k) === "food");

/** The minute of a time as typed; null when it is no time of day. */
export function minuteOfTyped(value: string): number | null {
  const clock = typedClockOf(value);
  if (!clock) return null;
  const [h, m] = clock.split(":").map(Number);
  return h! * 60 + m!;
}

/** The draft the window opens with: everything as the list answers it. */
export function programmeDraftOf(answer: ProgrammeAnswer): ProgrammeDraft {
  const draft: ProgrammeDraft = { activities: {}, removed: {}, words: {}, hidden: {}, times: {}, removedRows: {} };
  const hiddenKeys = new Set(answer.programme.hidden.flatMap((r) => r.keys));
  for (const row of allRowsOf(answer.programme)) {
    if (row.activity) {
      const a = row.activity;
      draft.activities[a.id] = {
        id: a.id,
        name: a.name,
        time: a.time ?? "",
        note: a.note ?? "",
        outsideCompany: !!a.outsideCompany,
        people: (a.people ?? []).map((p) => ({ type: p.type, id: p.id, targetId: p.targetId, label: p.label, count: p.count ?? null, ...(p.kept ? { kept: true } : {}) })),
      };
      draft.hidden[row.key] = hiddenKeys.has(row.key);
      continue;
    }
    if (row.origin !== "beo") continue;
    for (const m of row.members) draft.words[m.key] = m.words ?? "";
    for (const key of row.keys) {
      draft.hidden[key] = hiddenKeys.has(key);
      if (programmeTimeFromOfKey(key) === "food") draft.times[key] = row.time ?? "";
    }
  }
  return draft;
}

// ─── The rows the window lists ──────────────────────────────────────────────

export interface WindowMember {
  key: string;
  /** The key's own row's words ("Drinks", "Kids' menu served"). */
  label: string;
  /** The words a person put on it (the draft's). */
  words: string;
}

export interface WindowRow {
  /** The row's own key: a row the BEO makes, its first key; an activity "entertainment::<id>"; an older typed row "row:<id>"; a show on the bill with no activity "show:<id>". */
  key: string;
  keys: string[];
  origin: BeoProgrammeRow["origin"];
  /** The activity it is (stored or new); null otherwise. */
  activityId: string | null;
  /** The older typed row's id. */
  typedRowId: string | null;
  /** The time shown, as typed in the draft ("" when none). */
  time: string;
  /** The minute it sorts at (the typed time when it is one, else the time it was read with). */
  minute: number | null;
  /** Its time may be typed here: an activity, a row the BEO makes from a Food & Drinks field. */
  timeEdit: boolean;
  /** "start" or "end": its time is the party's, changed in Event. */
  locked: "start" | "end" | null;
  /** The row's words ("Guests arrive", "Food and drinks: kids' menu, bar", "Magician"). */
  label: string;
  /** What the BEO says beside it (the cake: "Own cake: Candles"). */
  detail: string | null;
  /** The second line, as the board writes it: hidden, the BEO's words, the words added, where it comes from; an activity's money mark and note. */
  sub: string;
  /** SCRUM-1127: `sub` in pieces, each with its tone (null: plain words); `sub` is their words joined by " · ". */
  subParts: ProgrammeWords[];
  /** SCRUM-1127: the party's end: its time plain, where every other time is in strong ink. */
  end: boolean;
  /** Who runs it: an activity's people, "Outside company"; "" for a row the BEO makes (it holds words, not a person). */
  who: string;
  hidden: boolean;
  /** A row the BEO makes (grey). */
  made: boolean;
  /** Where a row the BEO makes comes from ("Bar time, in Food & Drinks"). */
  source: string | null;
  /** A show the POS charges (D26 B): its name and charge are not changed here; the POS's amount when it names the line. */
  billed: { amount: string | null } | null;
  outsideCompany: boolean;
  /** D24: an older typed row that looks like a repeat of a row the BEO makes. */
  repeatOf: { key: string; label: string } | null;
  /** A row the BEO makes: its members' words, key by key. */
  members: WindowMember[];
  /** Made in this window, not saved yet. */
  isNew: boolean;
}

const KIND_ORDER = { party: 0, food: 1, activity: 2, other: 3 } as const;

/** The money and who mark of an activity, in the board's words. */
function activityMark(billed: { amount: string | null } | null, outside: boolean): string {
  if (billed) return `On the POS bill${billed.amount ? ` ${billed.amount}` : ""}`;
  return outside ? "Outside company · not on the POS bill" : "Added by hand · not charged";
}

/**
 * SCRUM-1127: the activity's mark with its tone: on the POS bill green, an outside company's neutral;
 * "Added by hand · not charged" plain (nothing is billed, and nothing waits on a person).
 */
function activityMarkPart(billed: { amount: string | null } | null, outside: boolean): ProgrammeWords {
  const words = activityMark(billed, outside);
  return { words, tone: billed || outside ? programmeMarkToneOf({ outsideCompany: !billed && outside, billed: !!billed, repeat: false }) : null };
}

const plain = (words: string | null | undefined): ProgrammeWords[] => (words ? [{ words, tone: null }] : []);
const wordsOfParts = (parts: readonly ProgrammeWords[]): string => parts.map((p) => p.words).join(" · ");

/**
 * An older typed row's line: its likely repeat in amber first (D24; what waits on a person leads, so a
 * line cut short at its end still shows it), then "Typed on the timeline".
 */
function typedParts(repeatOf: { label: string } | null): ProgrammeWords[] {
  return [...(repeatOf ? [{ words: repeatWords(repeatOf), tone: PROGRAMME_STATE_TONES.repeat }] : []), { words: "Typed on the timeline", tone: null }];
}

/**
 * SCRUM-1127: the chosen moment's line under its title, toned as its row: a row the BEO makes, where
 * it comes from (quiet); an older typed row, its line; a show on the POS bill green; an outside
 * company's neutral; an activity added by hand plain.
 */
export function chosenSourceOf(row: Pick<WindowRow, "made" | "source" | "origin" | "subParts" | "billed">, activity: Pick<ActivityDraft, "outsideCompany"> | null): ProgrammeWords[] {
  if (row.made) return plain(`Made by the BEO · ${row.source ?? "from its own times"}`);
  if (row.origin === "typed") return row.subParts;
  return [activityMarkPart(row.billed, !!activity?.outsideCompany)];
}

/**
 * The list the window shows: every row of the programme as the draft holds it, in time order (a
 * row hidden stays in its place, marked, to be shown again; an activity removed, an older row removed
 * or a row whose time was taken away is gone; a new activity is in its place).
 */
export function windowRowsOf(answer: ProgrammeAnswer, draft: ProgrammeDraft, till?: TillBillingReading | null): WindowRow[] {
  const out: Array<{ row: WindowRow; kind: number; at: number }> = [];
  const p = answer.programme;
  const read = allRowsOf(p);
  const seen = new Set<string>();
  read.forEach((row, at) => {
    const kind = KIND_ORDER[row.kind] ?? 3;
    if (row.origin === "activity" && row.activity) {
      const a = draft.activities[row.activity.id];
      if (!a || draft.removed[a.id]) return;
      seen.add(a.id);
      out.push({ row: activityRow(a, row, draft, till), kind, at });
      return;
    }
    if (row.origin === "billed_show") {
      const billed = { amount: posShowAmountOf(till, row.billedShow?.name ?? row.label) };
      const subParts = [activityMarkPart(billed, false)];
      out.push({
        row: {
          key: row.key, keys: row.keys, origin: row.origin, activityId: null, typedRowId: null, time: "", minute: null, timeEdit: false, locked: null,
          label: row.label, detail: null, sub: wordsOfParts(subParts), subParts, end: false, who: "", hidden: false, made: false, source: null, billed,
          outsideCompany: false, repeatOf: null, members: [], isNew: false,
        },
        kind,
        at,
      });
      return;
    }
    if (row.origin === "typed") {
      const id = row.key.slice("row:".length);
      if (draft.removedRows[id]) return;
      if (!row.time && row.home !== "timeline") return;
      const subParts = typedParts(row.repeatOf);
      out.push({
        row: {
          key: row.key, keys: row.keys, origin: row.origin, activityId: null, typedRowId: id, time: row.time ?? "", minute: row.minuteOfDay, timeEdit: false, locked: null,
          label: row.label, detail: null, sub: wordsOfParts(subParts), subParts, end: false,
          who: "", hidden: false, made: false, source: "Typed on the timeline", billed: null, outsideCompany: false, repeatOf: row.repeatOf, members: [], isNew: false,
        },
        kind,
        at,
      });
      return;
    }
    // A row the BEO makes. One with no time of its own stays where its time is set (Food & Drinks).
    const food = timedFromFood(row);
    const time = food ? draft.times[row.keys[0]!] ?? row.time ?? "" : row.time ?? "";
    if (!text(time)) return;
    const minute = minuteOfTyped(time) ?? row.minuteOfDay;
    const hidden = row.keys.every((k) => !!draft.hidden[k]);
    const members = row.members.map((m) => ({ key: m.key, label: m.label, words: draft.words[m.key] ?? m.words ?? "" }));
    const added = members.map((m) => text(m.words)).filter(Boolean).join(" · ");
    const source = madeRowSourcesOf(row.keys);
    // A row the BEO makes stays quiet: its line is plain words, never a tint.
    const subParts = [...plain(hidden ? "Hidden from the print" : null), ...plain(row.detail), ...plain(added || null), ...plain(source)];
    out.push({
      row: {
        key: row.key, keys: row.keys, origin: row.origin, activityId: null, typedRowId: null, time, minute,
        timeEdit: food, locked: row.key === "guests_arrive" ? "start" : row.key === PARTY_END_KEY ? "end" : null,
        label: row.label, detail: row.detail,
        sub: wordsOfParts(subParts), subParts, end: row.key === PARTY_END_KEY,
        who: "", hidden, made: true, source, billed: null, outsideCompany: false, repeatOf: null, members, isNew: false,
      },
      kind,
      at,
    });
  });
  // New activities, made in this window.
  let at = read.length;
  for (const a of Object.values(draft.activities)) {
    if (seen.has(a.id) || draft.removed[a.id] || read.some((r) => r.activity?.id === a.id)) continue;
    out.push({ row: { ...activityRow(a, null, draft, till), isNew: true }, kind: KIND_ORDER.activity, at: at++ });
  }
  return out
    .sort((x, y) =>
      (x.row.minute ?? Number.POSITIVE_INFINITY) - (y.row.minute ?? Number.POSITIVE_INFINITY)
      || Number(x.row.key === PARTY_END_KEY) - Number(y.row.key === PARTY_END_KEY)
      || x.kind - y.kind
      || x.at - y.at)
    .map((x) => x.row);
}

function activityRow(a: ActivityDraft, read: BeoProgrammeRow | null, draft: ProgrammeDraft, till?: TillBillingReading | null): WindowRow {
  const key = `${ACT}${a.id}`;
  // A show on the POS bill keeps the name the bill knows it by (it is not renamed here).
  const billed = read && isBilledShow({ billedShow: read.billedShow, outsideCompany: a.outsideCompany })
    ? { amount: posShowAmountOf(till, read.billedShow!.name || read.label) }
    : null;
  const hidden = !!draft.hidden[key];
  const who = activityPeopleWords(a.people) || (a.outsideCompany ? "Outside company" : "");
  // An activity stored with no name (the side sheet's Add Act stores one at once) is said as every reader says it.
  const unnamed = read && !text(read.activity?.name) ? read.label : "New moment";
  // SCRUM-1127: what it lacks first (an amber "Not set": a line cut short at its end still shows it),
  // then the mark in its tone, then its note.
  const subParts: ProgrammeWords[] = [
    ...plain(hidden ? "Hidden from the print" : null),
    ...programmeNotSetOf({ name: a.name, time: a.time }).map((words) => ({ words, tone: PROGRAMME_STATE_TONES.notSet })),
    activityMarkPart(billed, a.outsideCompany),
    ...plain(text(a.note) || null),
  ];
  return {
    key, keys: [key], origin: "activity", activityId: a.id, typedRowId: null,
    time: a.time, minute: text(a.time) ? minuteOfTyped(a.time) ?? read?.minuteOfDay ?? null : null, timeEdit: true, locked: null,
    label: text(a.name) || unnamed, detail: null,
    sub: wordsOfParts(subParts), subParts, end: false,
    who, hidden, made: false, source: null, billed, outsideCompany: a.outsideCompany, repeatOf: null, members: [], isNew: false,
  };
}

/** "9 moments, 13:30 to 17:00": the window's count, every row listed, the times of those shown. */
export function windowCountOf(rows: readonly WindowRow[]): string {
  const minutes = rows.filter((r) => !r.hidden && r.minute !== null).map((r) => r.minute!);
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const span = minutes.length === 0 ? "" : `, ${clock(Math.min(...minutes))} to ${clock(Math.max(...minutes))}`;
  return `${rows.length} ${rows.length === 1 ? "moment" : "moments"}${span}`;
}

// ─── Adding a moment: one way in, no duplicates (D22, D3) ───────────────────

/** Who runs the new moment, as the Add row's picker names it: "employee:<id>", "user:<id>", "role:<id>", "outside", or "". */
export type AddWho = string;

export type AddOutcome =
  | { kind: "error"; words: string }
  | { kind: "already"; words: string }
  | { kind: "same"; key: string; label: string; time: string; words: string }
  | { kind: "added"; draft: ProgrammeDraft; id: string };

/** The same moment, at the person's typed minute, among the rows the BEO makes as the draft shows them (shared/beoSameMoment.ts). */
export function sameMomentInRows(rows: readonly WindowRow[], name: string, minute: number | null): { key: string; label: string; time: string } | null {
  const moments = rows
    .filter((r) => r.made && !r.hidden && r.minute !== null)
    .map((r) => ({ keys: r.keys, minuteOfDay: r.minute, label: r.label, time: typedClockOf(r.time) ?? r.time }));
  const hit = sameMomentOf(name, minute, moments);
  if (!hit) return null;
  const moment = momentOfKey(hit.key);
  // In a joined row, the member it names ("Drinks"), as the server words its refusal.
  const label = hit.row.keys.length > 1 && moment ? PROGRAMME_ROW_WORDS[moment] ?? hit.row.label : hit.row.label;
  return { key: hit.key, label, time: hit.row.time };
}

/**
 * An activity named like another at its minute (case, spacing and punctuation aside), by the
 * activity's own name as the route compares it (an activity stored with no name is said
 * "Entertainment" but named nothing, so it is never a twin).
 */
export function alreadyInPlan(rows: readonly WindowRow[], name: string, minute: number | null, except?: string, draft?: ProgrammeDraft): WindowRow | null {
  if (minute === null) return null;
  const folded = foldStepWords(name);
  const nameOf = (r: WindowRow) => (draft && r.activityId && draft.activities[r.activityId] ? draft.activities[r.activityId]!.name : r.label);
  return rows.find((r) => r.activityId && r.activityId !== except && r.minute === minute && foldStepWords(nameOf(r)) === folded) ?? null;
}

/** The people and the outside-company mark a picked "who" gives a new moment. */
export function whoOfPick(who: AddWho, names: (type: string, id: string) => string | null): { people: PersonDraft[]; outsideCompany: boolean } {
  if (who === "outside") return { people: [], outsideCompany: true };
  const [type, id] = who.split(":");
  if (!id || !["employee", "user", "role"].includes(type ?? "")) return { people: [], outsideCompany: false };
  const label = names(type!, id) ?? "Someone";
  return { people: [{ type: type as ActivityPersonType, id, targetId: "", label, count: type === "role" ? 1 : null }], outsideCompany: false };
}

/**
 * The Add row's press: the time and the words checked, then the moment checked against the plan
 * ("Already in the plan: 15:00 Magician. Nothing was added."; "This is already 'Cake moment' at
 * 16:00"), then the activity added under `id` (minted when the row began to be typed, so a second
 * press of the same row adds nothing new). `keep` answers "Keep as its own activity".
 */
export function addMoment(args: {
  draft: ProgrammeDraft;
  rows: readonly WindowRow[];
  id: string;
  time: string;
  name: string;
  who: AddWho;
  names: (type: string, id: string) => string | null;
  keep?: boolean;
}): AddOutcome {
  const clock = typedClockOf(args.time);
  const name = args.name.trim();
  if (!clock) return { kind: "error", words: "Type a time, for example 15:00." };
  if (!name) return { kind: "error", words: "Type what happens." };
  if (name.length > PROGRAMME_NAME_MAX) return { kind: "error", words: `What happens is at most ${PROGRAMME_NAME_MAX} characters.` };
  const minute = minuteOfTyped(clock);
  const twin = alreadyInPlan(args.rows, name, minute, args.id, args.draft);
  if (twin) return { kind: "already", words: `Already in the plan: ${typedClockOf(twin.time) ?? twin.time} ${twin.label}. Nothing was added.` };
  if (!args.keep) {
    const same = sameMomentInRows(args.rows, name, minute);
    if (same) return { kind: "same", ...same, words: name };
  }
  const who = whoOfPick(args.who, args.names);
  const activity: ActivityDraft = { id: args.id, name, time: clock, note: "", outsideCompany: who.outsideCompany, people: who.people, isNew: true, ...(args.keep ? { keepAsActivity: true } : {}) };
  return { kind: "added", id: args.id, draft: { ...args.draft, activities: { ...args.draft.activities, [args.id]: activity } } };
}

/** "photo zone, free play, Birthday song": the words of the row's member, then the name the person typed. */
export const wordsWithAdded = (existing: string | null | undefined, added: string): string => {
  const was = text(existing);
  const more = added.trim();
  return was ? `${was}, ${more}` : more;
};

/** "Add these words to 'Cake moment'": no new row; the words go on the member the moment names. */
export function addWordsToMoment(draft: ProgrammeDraft, key: string, added: string, dropActivity?: string): ProgrammeDraft {
  const activities = { ...draft.activities };
  if (dropActivity) delete activities[dropActivity];
  return { ...draft, activities, words: { ...draft.words, [key]: wordsWithAdded(draft.words[key], added) } };
}

// ─── Changing a row ─────────────────────────────────────────────────────────

/** A new time typed on a row: an activity's own; a row the BEO makes, each of its keys (a joined row moves as one). */
export function withRowTime(draft: ProgrammeDraft, row: Pick<WindowRow, "activityId" | "keys" | "timeEdit" | "made">, time: string): ProgrammeDraft {
  if (!row.timeEdit) return draft;
  if (row.activityId) {
    const a = draft.activities[row.activityId];
    return a ? { ...draft, activities: { ...draft.activities, [a.id]: { ...a, time } } } : draft;
  }
  const times = { ...draft.times };
  for (const key of row.keys) times[key] = time;
  return { ...draft, times };
}

/** Hide (or show) a row: each of its keys. */
export function withRowHidden(draft: ProgrammeDraft, row: Pick<WindowRow, "keys">, hidden: boolean): ProgrammeDraft {
  const next = { ...draft.hidden };
  for (const key of row.keys) next[key] = hidden;
  return { ...draft, hidden: next };
}

/** "Remove the time": a row the BEO makes leaves the timeline; its field has no time (D23). */
export const withRowTimeRemoved = (draft: ProgrammeDraft, row: Pick<WindowRow, "activityId" | "keys" | "timeEdit" | "made">): ProgrammeDraft =>
  withRowTime(draft, row, "");

/** An activity taken off: a stored one is marked removed, a new one simply goes. */
export function withActivityRemoved(draft: ProgrammeDraft, id: string, stored: boolean): ProgrammeDraft {
  if (stored) return { ...draft, removed: { ...draft.removed, [id]: true } };
  const activities = { ...draft.activities };
  delete activities[id];
  return { ...draft, activities };
}

export const withActivity = (draft: ProgrammeDraft, id: string, change: Partial<ActivityDraft>): ProgrammeDraft => {
  const a = draft.activities[id];
  return a ? { ...draft, activities: { ...draft.activities, [id]: { ...a, ...change } } } : draft;
};

/** "photos at the photo zone" on one key of a row the BEO makes. */
export const withWords = (draft: ProgrammeDraft, key: string, words: string): ProgrammeDraft => ({ ...draft, words: { ...draft.words, [key]: words } });

/** D24's "Remove this one": an older typed row removed at Save. */
export const withTypedRowRemoved = (draft: ProgrammeDraft, rowId: string): ProgrammeDraft => ({ ...draft, removedRows: { ...draft.removedRows, [rowId]: true } });

/** What "Hide or remove…" asks first, for a row the BEO makes whose time is still used (D23). */
export function hideQuestionOf(row: Pick<WindowRow, "keys" | "time">): string {
  const head = row.keys.length > 1 ? "" : (row.keys[0] ?? "").split("::")[0];
  const what: Record<string, string> = {
    setup_ready: "The setup is",
    bar_service: "The drinks are",
    kids_food: "The kids' menu is",
    adults_food: "The adults' menu is",
    cake: "The cake is",
  };
  return `${what[head ?? ""] ?? (row.keys.length > 1 ? "These are" : "This is")} still planned for ${typedClockOf(row.time) ?? row.time}. Hide the row on the print only, or remove the time?`;
}

// ─── The Save ───────────────────────────────────────────────────────────────

/** A person as the route takes them back: the person of before as it is, any other by kind and id. */
export const personEntryOf = (p: PersonDraft): ActivityPersonEntry =>
  p.kept && p.targetId ? { type: "kept", id: p.targetId } : { type: p.type, id: p.id, ...(p.type === "role" ? { count: p.count ?? 1 } : {}) };

const samePeople = (a: readonly PersonDraft[], b: readonly PersonDraft[]) =>
  JSON.stringify(a.map(personEntryOf)) === JSON.stringify(b.map(personEntryOf));

/** The Save's body (PART_ROUTES.md 13.3): the version and only what changed; null when nothing did. */
export function programmeBodyOf({ draft, seed, versions }: { draft: ProgrammeDraft; seed: ProgrammeDraft; versions: PartVersions }): Record<string, unknown> | null {
  const activities: Record<string, unknown>[] = [];
  for (const a of Object.values(draft.activities)) {
    if (draft.removed[a.id]) continue;
    const was = seed.activities[a.id];
    const clock = typedClockOf(a.time) ?? "";
    if (!was) {
      // Not in the list the window opened on: sent whole, under the id made on the device.
      activities.push({
        id: a.id,
        name: a.name.trim(),
        time: clock,
        ...(text(a.note) ? { note: text(a.note) } : {}),
        ...(a.outsideCompany ? { outsideCompany: true } : {}),
        ...(a.people.length > 0 ? { people: a.people.map(personEntryOf) } : {}),
        ...(a.keepAsActivity ? { keepAsActivity: true } : {}),
      });
      continue;
    }
    const change: Record<string, unknown> = {};
    if (a.name.trim() !== was.name.trim()) change.name = a.name.trim();
    if (clock !== (typedClockOf(was.time) ?? "")) change.time = clock;
    if (text(a.note) !== text(was.note)) change.note = text(a.note) || null;
    if (a.outsideCompany !== was.outsideCompany) change.outsideCompany = a.outsideCompany;
    if (!samePeople(a.people, was.people)) change.people = a.people.map(personEntryOf);
    if (Object.keys(change).length > 0) activities.push({ id: a.id, ...change });
  }
  const removeActivities = Object.keys(draft.removed).filter((id) => draft.removed[id] && !seed.removed[id] && !!seed.activities[id]);
  const removedKeys = new Set(removeActivities.map((id) => `${ACT}${id}`));
  const words = [...new Set([...Object.keys(draft.words), ...Object.keys(seed.words)])]
    .filter((key) => text(draft.words[key]) !== text(seed.words[key]))
    .map((key) => ({ key, words: text(draft.words[key]) || null }));
  const hideKeys = [...new Set([...Object.keys(draft.hidden), ...Object.keys(seed.hidden)])].filter((key) => !removedKeys.has(key));
  // A new activity is hidden by removing it: its key is not one of the stored list's yet.
  const stored = (key: string) => key in seed.hidden;
  const hide = hideKeys.filter((key) => stored(key) && !!draft.hidden[key] && !seed.hidden[key]);
  const show = hideKeys.filter((key) => stored(key) && !draft.hidden[key] && !!seed.hidden[key]);
  const times = [...new Set([...Object.keys(draft.times), ...Object.keys(seed.times)])]
    .filter((key) => (typedClockOf(draft.times[key] ?? "") ?? text(draft.times[key])) !== (typedClockOf(seed.times[key] ?? "") ?? text(seed.times[key])))
    .map((key) => ({ key, time: typedClockOf(draft.times[key] ?? "") ?? "" }));
  const removeRows = Object.keys(draft.removedRows).filter((id) => draft.removedRows[id] && !seed.removedRows[id]);

  const body: Record<string, unknown> = { version: versions.programme };
  if (activities.length > 0) body.activities = activities;
  if (removeActivities.length > 0) body.removeActivities = removeActivities;
  if (words.length > 0) body.words = words;
  if (removeRows.length > 0) body.removeRows = removeRows;
  if (hide.length > 0) body.hide = hide;
  if (show.length > 0) body.show = show;
  if (times.length > 0) {
    body.times = times;
    body.foodVersion = versions.food;
  }
  return Object.keys(body).length > 1 ? body : null;
}

/**
 * The window's own refusal before anything is sent, in words; null when it may be sent. With the
 * `seed` the window opened on, a stored activity is checked only in what the Save sends of it
 * (`programmeBodyOf`): an older activity stored with no name (the side sheet's Add Act stores one at
 * once), or a note longer than today's box, never blocks a Save that does not touch it, as the route
 * asks nothing of a field not sent.
 */
export function programmeRefusalOf(draft: ProgrammeDraft, labels: (key: string) => string = (key) => key, seed?: ProgrammeDraft): string | null {
  for (const a of Object.values(draft.activities)) {
    if (draft.removed[a.id]) continue;
    const was = seed?.activities[a.id];
    const sent = (field: "name" | "time" | "note" | "people") =>
      !was || (field === "name" ? a.name.trim() !== was.name.trim()
        : field === "time" ? (typedClockOf(a.time) ?? text(a.time)) !== (typedClockOf(was.time) ?? text(was.time))
          : field === "note" ? text(a.note) !== text(was.note)
            : !samePeople(a.people, was.people));
    const name = a.name.trim();
    const said = name || "this activity";
    if (sent("name") && !name) return "An activity has no name: type what happens, or remove it.";
    if (sent("name") && name.length > PROGRAMME_NAME_MAX) return `"${name.slice(0, 40)}…" is longer than ${PROGRAMME_NAME_MAX} characters.`;
    if (sent("time") && text(a.time) && !typedClockOf(a.time)) return `The time of "${said}" is not a time such as 15:00.`;
    if (a.isNew && !text(a.time)) return `"${said}" needs its time, for example 15:00.`;
    if (sent("note") && text(a.note).length > ACTIVITY_NOTE_MAX) return `The note for "${said}" is longer than ${ACTIVITY_NOTE_MAX} characters.`;
    if (sent("people") && a.people.length > ACTIVITY_PEOPLE_MAX) return `"${said}" names more than ${ACTIVITY_PEOPLE_MAX} people.`;
  }
  for (const [key, time] of Object.entries(draft.times)) {
    if (text(time) && !typedClockOf(time)) return `The time of "${labels(key)}" is not a time such as 15:00.`;
  }
  for (const [key, words] of Object.entries(draft.words)) {
    if (text(words).length > PROGRAMME_WORDS_MAX) return `The words on "${labels(key)}" are longer than ${PROGRAMME_WORDS_MAX} characters.`;
  }
  return null;
}

/** The answer of the route's two refusals of its own (PART_ROUTES.md 13.3), read from a 409. */
export type ProgrammeRefusal =
  | { kind: "same"; activityId: string; key: string; label: string; time: string; words: string; error: string }
  | { kind: "already"; activityId: string; error: string };

export function programmeRefusalOfAnswer(answer: Record<string, unknown> | null, status: number): ProgrammeRefusal | null {
  if (status !== 409 || !answer) return null;
  const error = typeof answer.error === "string" ? answer.error : "";
  const activityId = typeof answer.activityId === "string" ? answer.activityId : "";
  if (answer.code === "BEO_PROGRAMME_SAME_MOMENT" && activityId && typeof answer.key === "string") {
    return {
      kind: "same",
      activityId,
      key: answer.key,
      label: typeof answer.label === "string" ? answer.label : answer.key,
      time: typeof answer.time === "string" ? answer.time : "",
      words: typeof answer.words === "string" ? answer.words : "",
      error,
    };
  }
  if (answer.code === "BEO_PROGRAMME_ALREADY_IN_PLAN" && activityId) return { kind: "already", activityId, error };
  return null;
}
