import { createContext, useContext } from "react";
import type { AttentionItem, BeoRead, RecordPart, RecordReads } from "./recordModel";

/**
 * SCRUM-1094 (BEO redesign story B): what every part of the record reads, and the ways the
 * edit windows of story C mount on it (PART_ROUTES.md, "The record page: what story C mounts on").
 */

/** A window's unsaved draft: how to save it from the leave question ("Save and close"). */
export interface RecordDraft {
  /** Saves the window; resolves true when it was saved (the window then closes itself), false to stay. */
  save: () => Promise<boolean>;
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
   * The way into a part's edit window: the pane's outline "Edit" button calls it. In story B it
   * opens today's side-sheet editor over the record (R9); story C makes it open the part's window.
   */
  edit: (part: RecordPart) => void;
  /** Show another part in the pane (the summary cells and the list do this). */
  goTo: (part: RecordPart) => void;
  /** A window reports its unsaved draft (or null once saved or cancelled): the list says "Changed", closing asks first. */
  setDraft: (part: RecordPart, draft: RecordDraft | null) => void;
  /** Read the BEO, its money and its activities again (after a Save, a Refresh). */
  refresh: () => Promise<void>;
  /** A short line at the foot of the record ("Saved. The POS uses this plan now."). */
  toast: (words: string) => void;
}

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
export const eventStatusesKey = ["/api/admin/event-statuses"] as const;
