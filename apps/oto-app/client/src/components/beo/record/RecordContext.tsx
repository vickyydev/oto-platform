import { createContext, useContext } from "react";
import type { AttentionItem, BeoRead, RecordPart, RecordReads } from "./recordModel";
import type { RecordLayout } from "./useRecordLayout";
import type { RecordWindowFocus } from "./windows";

/**
 * SCRUM-1094 (BEO redesign story B): what every part of the record reads, and the ways the
 * edit windows of story C mount on it (PART_ROUTES.md, "The record page: what story C mounts on").
 */

/** A window's unsaved draft: how to save it from the leave question ("Save and close"). */
export interface RecordDraft {
  /** Saves the window; resolves true when it was saved (the window then closes itself), false to stay. */
  save: () => Promise<boolean>;
  /**
   * SCRUM-1095: "Close without saving" drops the draft: the window forgets the copy it kept on the
   * device (useWindowDraft.ts), so a reload no longer offers it back.
   */
  discard?: () => void;
}

export interface RecordContextValue {
  eventId: string;
  /** `GET /api/events/:eventId/beo` as answered (story A's shape: partVersions, allergy, beoStepsDoneAt). */
  beo: BeoRead & Record<string, unknown>;
  /** Everything the record read, as `recordModel` takes it. */
  reads: RecordReads;
  /** Every reason a part needs attention: a pane puts the attention dot after the field it names (its `key`). */
  attention: readonly AttentionItem[];
  /** The person may change the BEO (the manager roles `requireManager` lets write). */
  canEdit: boolean;
  /**
   * Which board the record is drawn as (useRecordLayout.ts): "wide", "tablet", "upright" or
   * "phone". On a phone a part's page has its own header (PartHeading draws nothing there) and
   * only the notes and the allergy offer a way to change them (D3).
   */
  layout: RecordLayout;
  /**
   * "record": the BEO record over the Events calendar. "details": the same parts read-only on the
   * Party Details page (B7, BeoRecordReadOnly.tsx): no Edit, no money action, no family link made.
   * "steps": a new party's steps (SCRUM-1101, steps/BeoSteps.tsx): each window is a step, and on
   * Review each part's heading has a Change link (its `edit` goes to that part's step).
   */
  mode: "record" | "details" | "steps";
  /**
   * The way into a part's edit window: the pane's outline "Edit" button calls it. It opens the
   * part's window (windows/index.tsx, story C) and, for a part with no window yet, today's
   * side-sheet editor over the record (R9). `focus` names the field a way in asked for (on a phone the
   * kitchen notes' pencil opens their own sheet, boards/C-Phone).
   */
  edit: (part: RecordPart, focus?: RecordWindowFocus) => void;
  /** Show another part in the pane (the summary cells and the list do this). */
  goTo: (part: RecordPart) => void;
  /** A window reports its unsaved draft (or null once saved or cancelled): the list says "Changed", closing asks first. */
  setDraft: (part: RecordPart, draft: RecordDraft | null) => void;
  /** Read the BEO, its money and its activities again (after a Save, a Refresh). */
  refresh: () => Promise<void>;
  /** A short line at the foot of the record ("Saved. The POS uses this plan now."). */
  toast: (words: string) => void;
  /**
   * SCRUM-1095 (C4): a question over the record and over any open window (the record's own dialog,
   * as the leave question): resolves the id of the answer chosen, or null when it was closed.
   */
  ask: (question: RecordQuestion) => Promise<string | null>;
  /**
   * SCRUM-1095 (C4; DESIGN.md 2.2, MINIMAL_BRIEF.md 2.7): what reaches another system or prints works
   * from the SAVED BEO. While a window holds unsaved changes this asks "Save first?" (a print: "Save
   * and print" / "Print the saved version"; anything sent: "Save and continue"), saves each draft when
   * asked to, and resolves true when the action may go on; false when cancelled or a Save was refused
   * (the window keeps its typing and says why). With nothing unsaved it resolves true at once.
   */
  beforeOutside: (action: OutsideAction) => Promise<boolean>;
}

/** A question the record asks over everything (C4): its words and its answers, the main one coral. */
export interface RecordQuestion {
  title: string;
  words: string;
  answers: ReadonlyArray<{ id: string; label: string; primary?: boolean }>;
}

/** What is about to leave the saved BEO: a print (the Staff BEO, the kitchen sheet, the PDF), or something sent ("The menu link"). */
export type OutsideAction = { kind: "fill" } | { kind: "print" } | { kind: "send"; what: string };

export const RecordContext = createContext<RecordContextValue | null>(null);

/** The record a pane or window is inside. */
export function useRecord(): RecordContextValue {
  const value = useContext(RecordContext);
  if (!value) throw new Error("useRecord is used outside the BEO record");
  return value;
}

/** The query keys the record reads with: one invalidation of `beoRecordReadKey(id)` refreshes them all. */
export const beoRecordReadKey = (eventId: string) => ["/api/events", eventId, "beo"] as const;
export const beoActivitiesKey = (eventId: string) => ["/api/events", eventId, "beo", "entertainment-items"] as const;
/** SCRUM-1096 (D4): the programme as one list (`GET …/beo/programme`), under the BEO's prefix so a Save's `refresh()` reads it again. */
export const programmeReadKey = (eventId: string) => ["/api/events", eventId, "beo", "programme"] as const;
export const eventStatusesKey = ["/api/admin/event-statuses"] as const;
