import { foldStepWords } from "@shared/beoTimeline";
import { PROGRAMME_ROW_WORDS } from "@shared/beoProgramme";
import { apiRequest } from "./queryClient";

/**
 * LOAD INTO EDITOR WRITES THE PROGRAMME, NOT TYPED ROWS (SCRUM-1099, BEO redesign story G, G4;
 * BUILD_PLAN 2.5; D22, D23, D28).
 *
 * Load into Editor is the fallback that fills the form from the free-text read of the team's
 * message. Until now it posted that read's timed steps at once as typed timeline rows (the side
 * sheet's `POST …/beo/timeline`), the duplicate rows the sales team reported (P12). The server now
 * answers the read's steps and shows put in their place by the review's own rules (`placed`,
 * `placedFromFill`): a time an empty field takes, the shows (an outside company's marked, with its
 * note), the chat's own moments, and its words on the moments the BEO makes. Load into Editor fills
 * the form's fields as before and holds the rest for the form's Save (BUILD_PLAN 2.5 retires its
 * direct posting; the review's finding), which writes it through the programme's one Save
 * (`PUT …/beo/programme`, story D): new activities with ids minted here, and words only on a moment
 * that has none. An activity the plan holds by the same name is not sent again, so a second press or
 * a second Load adds nothing. Pure but for `writeLoadedProgramme`.
 */

/** What the server answers beside the free-text read (`placed`). */
export interface FillPlaced {
  times: Partial<Record<"setupReadyBy" | "kidsFoodTime" | "adultsFoodTime" | "barServiceTime" | "cakeTime", string>>;
  shows: Array<{ name: string; time: string | null; outsideCompany: boolean; note: string | null }>;
  /** SCRUM-1127: `note`, the rest of a long name the read gave (absent when none). */
  activities: Array<{ name: string; time: string; note?: string | null }>;
  stepWords: Array<{ key: string; words: string }>;
}

/** The programme as `GET …/beo/programme` answers it, as far as this reads it. */
export interface LoadedProgrammeRead {
  version: string;
  programme: {
    rows: ProgrammeRowRead[];
    hidden: ProgrammeRowRead[];
    untimed: ProgrammeRowRead[];
  };
}
interface ProgrammeRowRead {
  origin: string;
  members?: Array<{ key: string; words?: string | null }>;
  activity?: { name: string } | null;
}

/** The body of the one Save, and what was left out (and why), in words for the toast. */
export interface LoadedProgramme {
  body: {
    version: string;
    activities?: Array<{ id: string; name: string; time: string; note?: string; outsideCompany?: boolean; keepAsActivity: true }>;
    words?: Array<{ key: string; words: string }>;
  } | null;
  added: { activities: number; words: number };
  /** Shows with no time yet: a new activity needs its time; staff add it in the Programme. */
  untimed: string[];
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function loadedProgrammeOf(read: LoadedProgrammeRead, placed: FillPlaced, mint: () => string): LoadedProgramme {
  const rows = [...read.programme.rows, ...read.programme.hidden, ...read.programme.untimed];
  const held = new Set(rows.flatMap((r) => (r.activity?.name ? [foldStepWords(r.activity.name)] : [])));
  const activities: NonNullable<NonNullable<LoadedProgramme["body"]>["activities"]> = [];
  const untimed: string[] = [];
  const add = (name: string, time: string | null, extra: { note?: string; outsideCompany?: boolean }) => {
    const said = name.replace(/\s+/g, " ").trim().slice(0, 200);
    const folded = foldStepWords(said);
    if (!said || held.has(folded)) return;
    if (!time || !TIME.test(time)) {
      untimed.push(said);
      return;
    }
    held.add(folded);
    activities.push({ id: mint(), name: said, time, ...extra, keepAsActivity: true });
  };
  for (const s of placed.shows) {
    add(s.name, s.time, { ...(s.outsideCompany ? { outsideCompany: true } : {}), ...(s.note?.trim() ? { note: s.note.trim().slice(0, 500) } : {}) });
  }
  for (const a of placed.activities) add(a.name, a.time, a.note?.trim() ? { note: a.note.trim().slice(0, 500) } : {});
  // Words only on a moment the BEO makes on this party that has none yet (a manager's words are never overwritten).
  const empty = new Map<string, boolean>();
  for (const r of rows) {
    if (r.origin !== "beo") continue;
    for (const m of r.members ?? []) empty.set(m.key, !m.words?.trim());
  }
  const words = placed.stepWords
    .filter((w) => empty.get(w.key) === true && w.words.trim())
    .map((w) => ({ key: w.key, words: w.words.trim().slice(0, 500) }));
  const body = activities.length > 0 || words.length > 0
    ? { version: read.version, ...(activities.length > 0 ? { activities } : {}), ...(words.length > 0 ? { words } : {}) }
    : null;
  return { body, added: { activities: activities.length, words: words.length }, untimed };
}

/** The toast's line for what the programme took. */
export function loadedProgrammeWords(loaded: Pick<LoadedProgramme, "added" | "untimed">, skippedWords: string[] = []): string | null {
  const parts: string[] = [];
  const { activities, words } = loaded.added;
  if (activities > 0) parts.push(`${activities} ${activities === 1 ? "activity" : "activities"}`);
  if (words > 0) parts.push(`words on ${words} ${words === 1 ? "moment" : "moments"}`);
  const lines = parts.length > 0 ? [`Added to the programme: ${parts.join(" and ")}.`] : [];
  if (loaded.untimed.length > 0) lines.push(`No time yet for ${loaded.untimed.join(", ")}: add it in the Programme with its time.`);
  if (skippedWords.length > 0) lines.push(`Not added: the words for ${skippedWords.join(", ")} (the moment is not on this party's programme yet, or has words of the team's).`);
  return lines.length > 0 ? lines.join(" ") : null;
}

/**
 * SCRUM-1099 (the review's finding): what Load into Editor holds for the form's Save, a second Load's
 * joined to the first's: an activity the plan or an earlier entry holds by name is left out by the one
 * Save (`loadedProgrammeOf`), and a moment keeps the first Load's words.
 */
export function placedTogether(held: FillPlaced | null, next: FillPlaced): FillPlaced {
  if (!held) return next;
  return {
    times: { ...held.times, ...next.times },
    shows: [...held.shows, ...next.shows],
    activities: [...held.activities, ...next.activities],
    stepWords: [...held.stepWords, ...next.stepWords.filter((w) => !held.stepWords.some((h) => h.key === w.key))],
  };
}

/** The Load's toast line for what waits for the form's Save; null when nothing does. */
export function placedForSaveWords(placed: FillPlaced): string | null {
  const parts: string[] = [];
  const acts = new Set([...placed.shows, ...placed.activities].map((a) => foldStepWords(a.name))).size;
  const words = new Set(placed.stepWords.map((w) => w.key)).size;
  if (acts > 0) parts.push(`${acts} ${acts === 1 ? "activity" : "activities"}`);
  if (words > 0) parts.push(`words on ${words} ${words === 1 ? "moment" : "moments"}`);
  return parts.length > 0 ? `The programme takes ${parts.join(" and ")} when you save.` : null;
}

/** Reads the programme, sends the one Save, and answers the toast's line (null when nothing was sent or said). */
export async function writeLoadedProgramme(eventId: string, placed: FillPlaced): Promise<string | null> {
  const read = (await (await apiRequest("GET", `/api/events/${encodeURIComponent(eventId)}/beo/programme`)).json()) as LoadedProgrammeRead;
  const loaded = loadedProgrammeOf(read, placed, () => crypto.randomUUID());
  const sent = new Set((loaded.body?.words ?? []).map((w) => w.key));
  const skipped = placed.stepWords.filter((w) => w.words.trim() && !sent.has(w.key)).map((w) => PROGRAMME_ROW_WORDS[w.key] ?? w.key);
  if (loaded.body) await apiRequest("PUT", `/api/events/${encodeURIComponent(eventId)}/beo/programme`, loaded.body);
  return loadedProgrammeWords(loaded, skipped);
}
