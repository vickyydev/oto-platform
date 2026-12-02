import { notesPaneOf, reminderLineOf, type NotesReminder, type PaneRead } from "../paneModel";
import type { PartVersions } from "../useWindowDraft";

/**
 * SCRUM-1095 (BEO redesign story C, C3; BUILD_PLAN.md 4.4 "Notes", D5, B27/R-10; PART_ROUTES.md 6;
 * boards/C-Overview "NOTES window", C-Tablet, C-TabletUpright, C-Phone "Edit the notes"): WHAT THE
 * NOTES WINDOW HOLDS AND SENDS. Pure, so the checks hold it without a browser.
 *
 *   - Three boxes, each saying who reads it: Requests and notes for the team (printed on the Staff
 *     BEO), Reminders (not billed: for the team, never on the POS bill), the Final message to the
 *     family (not printed).
 *   - The reminders are one box with one reminder a line, as the read pane lists them. A line left
 *     as it was keeps its stored reminder (its id, so the kind and any price an older line kept
 *     stay with it on the server); a new or changed line is a new reminder.
 *   - The Save sends the Notes part only: its version and only the boxes that changed. Never a
 *     field of another part, never a price (the route refuses one).
 */

export interface NotesDraft {
  /** "Requests and notes for the team" (printed). */
  requests: string;
  /** "Reminders (not billed)": one a line. */
  reminders: string;
  /** "Final message to the family" (not printed). */
  finalMessage: string;
  /** The reminders as stored when the window was seeded (never typed in): a line left as it was keeps its own. */
  stored: NotesReminder[];
}

/** Each box's words in "Your changes are on top: …". */
export const NOTES_FIELD_WORDS: Readonly<Record<string, string>> = {
  requests: "requests and notes for the team",
  reminders: "reminders",
  finalMessage: "final message to the family",
};

/** The route's limits (server/lib/beoPartBodies.ts), said before anything is sent. */
export const REMINDER_MAX = 500;
export const REMINDERS_MAX = 100;
export const NOTE_MAX = 8000;

/**
 * B27 / R-10: an amount typed into a note for the team. Whether it prints on the Staff BEO waits for
 * the owner (D16 says no money on the Staff BEO; on 19 Nov an agreed amount in a note was allowed),
 * so the window says so under the box and changes nothing (the boards draw it waiting). The
 * boards' own pattern: "฿7,290", "7290 baht", "7,290 THB".
 */
export const NOTE_AMOUNT = /฿\s?\d|\d[\d,.]*\s?(baht|thb)\b/i;
export const NOTE_AMOUNT_WORDS =
  "This note holds an amount. Whether an amount in a note prints on the Staff BEO is waiting for the owner's decision: the Staff BEO prints no money (D16), and on 19 Nov an agreed amount in a note was allowed.";

export const noteHoldsAmount = (words: string): boolean => NOTE_AMOUNT.test(words);

/** The draft from the record's read: the three boxes as stored (read once, by the Notes part's own reader). */
export function notesDraftOf(beo: PaneRead): NotesDraft {
  const { boxes } = notesPaneOf(beo);
  return {
    requests: boxes.requests,
    finalMessage: boxes.finalMessage,
    reminders: boxes.reminders.map(reminderLineOf).join("\n"),
    stored: boxes.reminders,
  };
}

/** The reminders' lines as typed: each trimmed, empty lines left out. */
export const reminderLinesOf = (typed: string): string[] =>
  typed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

const freshReminderId = (): string =>
  `reminder_${typeof globalThis.crypto?.randomUUID === "function" ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`}`;

/**
 * The whole list of reminders the route stores (PART_ROUTES.md 6): a line as stored keeps its
 * reminder (each stored one at most once); any other line is a new reminder with its words.
 */
export function remindersOf(typed: string, stored: readonly NotesReminder[], makeId: () => string = freshReminderId): Array<{ id: string; description: string; notes: string }> {
  const left = stored.filter((r) => r.id);
  return reminderLinesOf(typed).map((line) => {
    const at = left.findIndex((r) => reminderLineOf(r) === line);
    if (at >= 0) {
      const [kept] = left.splice(at, 1);
      return { id: kept!.id, description: kept!.description, notes: kept!.notes };
    }
    return { id: makeId(), description: line, notes: "" };
  });
}

const sameLines = (a: string, b: string): boolean => {
  const x = reminderLinesOf(a);
  const y = reminderLinesOf(b);
  return x.length === y.length && x.every((line, i) => line === y[i]);
};

/** What the window refuses before sending: the route's limits, in words. */
export function notesRefusalOf(draft: NotesDraft): string | null {
  if (draft.requests.trim().length > NOTE_MAX) return `The requests and notes for the team are at most ${NOTE_MAX.toLocaleString("en-US")} characters.`;
  if (draft.finalMessage.trim().length > NOTE_MAX) return `The final message to the family is at most ${NOTE_MAX.toLocaleString("en-US")} characters.`;
  const lines = reminderLinesOf(draft.reminders);
  if (lines.length > REMINDERS_MAX) return `The reminders are at most ${REMINDERS_MAX}, one a line.`;
  const long = lines.findIndex((line) => line.length > REMINDER_MAX);
  if (long >= 0) return `Reminder ${long + 1} is longer than ${REMINDER_MAX} characters. Put the rest on a line of its own.`;
  return null;
}

/**
 * The Save's body (PART_ROUTES.md 6): the Notes part's version and only the boxes that changed; null
 * when nothing would change (a space typed and taken away).
 */
export function notesBodyOf(
  { draft, seed, versions }: { draft: NotesDraft; seed: NotesDraft; versions: PartVersions },
  makeId?: () => string,
): Record<string, unknown> | null {
  const body: Record<string, unknown> = { version: versions.notes ?? "" };
  if (draft.requests.trim() !== seed.requests.trim()) body.requests = draft.requests.trim() || null;
  if (draft.finalMessage.trim() !== seed.finalMessage.trim()) body.finalMessage = draft.finalMessage.trim() || null;
  if (!sameLines(draft.reminders, seed.reminders)) body.reminders = remindersOf(draft.reminders, draft.stored, makeId);
  return Object.keys(body).length > 1 ? body : null;
}
