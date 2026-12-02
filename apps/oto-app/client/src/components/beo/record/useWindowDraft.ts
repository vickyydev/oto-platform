import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RecordPart } from "./recordModel";

/**
 * SCRUM-1095 (BEO redesign story C, C4; BUILD_PLAN.md 4.4 and R1, PART_ROUTES.md 14.3): AN EDIT
 * WINDOW'S DRAFT, KEPT ON THE DEVICE.
 *
 * The rules, as story B's review wrote them for story C (PART_ROUTES.md 14.3) and as the plan
 * asks (4.4: "While a window is open its draft is kept on the device … a reload offers 'Restore
 * your unsaved changes from 15:42?'"):
 *
 *   - **Seeded once.** A window's draft is made from the read of the moment it opens (its fields
 *     and the versions of the parts it saves), and never again from a later read while it is
 *     open: the record reads the BEO afresh whenever the window comes back, and a draft re-seeded
 *     from that read would lose what was typed. A newer read is the Save's business (409), not
 *     the draft's.
 *   - **Kept on this device until Save or "Close without saving".** Every change is written to the
 *     browser's storage (wrapped in try/catch: a private window or a full storage keeps the draft
 *     in memory only, and nothing fails), under the person, the party and the part, with the
 *     versions and the read it was made from. A Save that went through, or closing without saving,
 *     removes it. A draft older than a week is not offered.
 *   - **A reload offers it back.** A window opened while the device holds a draft of its part
 *     offers "Restore your unsaved changes from 15:42?" (Restore / Discard). Restored, the draft
 *     comes back with the versions it was made from, so a part that moved since is refused at
 *     Save ("Changed by …") and never written over. Until the person answers, the draft held on
 *     the device is left as it is.
 *   - **"Load the newest" keeps the typing.** After a Save refused because the part moved, the
 *     window reads the newest part and puts the person's own changes back on top of it (each
 *     field they changed keeps their value; every other field takes the newest), and lists them
 *     to check before saving again (DESIGN.md 2.2: "the person's own changes are listed").
 *
 * Pure helpers (`mergeOwnChanges`, `changedKeysOf`, the storage) are exported for the checks.
 */

/** The versions of the parts a window saves, as `GET /api/events/:eventId/beo` answers `partVersions`. */
export type PartVersions = Partial<Record<"event" | "food" | "notes" | "programme", string>>;

/** What the device keeps of one window's draft. */
export interface StoredWindowDraft<D> {
  v: 1;
  /** When it was last typed in (an ISO moment): "Restore your unsaved changes from 15:42?". */
  at: string;
  /** The versions the draft was made from (sent with its Save). */
  versions: PartVersions;
  /** The part as it was read when the window opened. */
  seed: D;
  /** What was typed. */
  draft: D;
}

/** A draft older than this is not offered back. */
export const WINDOW_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Where the device keeps one window's draft: per person, party and part (or a window's own name: More's "rename"). */
export const windowDraftKey = (userId: string | null | undefined, eventId: string, part: RecordPart | "rename"): string =>
  `beo-window-draft:v1:${userId ?? "anyone"}:${eventId}:${part}`;

const storageOf = (): Storage | null => {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** The draft the device keeps under `key`, when it is one this app wrote and not older than a week. */
export function readStoredDraft<D>(key: string, now: Date = new Date()): StoredWindowDraft<D> | null {
  try {
    const raw = storageOf()?.getItem(key);
    if (!raw) return null;
    const held = JSON.parse(raw) as Partial<StoredWindowDraft<D>>;
    if (held?.v !== 1 || typeof held.at !== "string" || !held.draft || !held.seed || !held.versions) return null;
    const at = new Date(held.at).getTime();
    if (Number.isNaN(at) || now.getTime() - at > WINDOW_DRAFT_MAX_AGE_MS) return null;
    return held as StoredWindowDraft<D>;
  } catch {
    return null;
  }
}

export function writeStoredDraft<D>(key: string, value: StoredWindowDraft<D>): void {
  try {
    storageOf()?.setItem(key, JSON.stringify(value));
  } catch {
    /* A private window or a full storage: the draft stays in memory only. */
  }
}

export function removeStoredDraft(key: string): void {
  try {
    storageOf()?.removeItem(key);
  } catch {
    /* Nothing to remove where nothing could be kept. */
  }
}

/** Whether the device holds a draft of this part (the record reopens its window after a reload). */
export function hasStoredDraft(userId: string | null | undefined, eventId: string, part: RecordPart): boolean {
  return readStoredDraft(windowDraftKey(userId, eventId, part)) !== null;
}

// ─── Comparing and merging drafts (pure) ───────────────────────────────────────

const isPlain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** Two drafts' values alike (plain data: text, numbers, lists, objects). */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  if (isPlain(a) && isPlain(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) if (!sameValue(a[key], b[key])) return false;
    return true;
  }
  return false;
}

/** The draft's top-level fields that differ from what the window was seeded with. */
export function changedKeysOf<D extends object>(seed: D, draft: D): string[] {
  const s = seed as Record<string, unknown>;
  const d = draft as Record<string, unknown>;
  return [...new Set([...Object.keys(s), ...Object.keys(d)])].filter((key) => !sameValue(s[key], d[key]));
}

/**
 * A list of rows each known by an id of its own (a menu line, a setup task), so the person's
 * changes can be put on the newest list row by row. A row given an id by its place (a line of
 * before stored with none, "menu_held_0") is not known by it: its place may hold another dish in
 * the newest list.
 */
function rowsById(value: unknown): Array<Record<string, unknown> & { id: string }> | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  for (const row of value) {
    if (!isPlain(row) || typeof row.id !== "string" || !row.id || /_held_\d+$/.test(row.id) || seen.has(row.id)) return null;
    seen.add(row.id);
  }
  return value as Array<Record<string, unknown> & { id: string }>;
}

/**
 * The newest list with the person's own rows on top (the review of the lane: the whole list of
 * before put over the newest dropped the family's new choice or another person's new dish): a row
 * they changed keeps their fields over the newest row's; one they removed stays removed; one they
 * added is added; every other row is the newest, another person's new rows included, in the newest
 * order. A row they changed that another person removed comes back (their change on top).
 */
function mergeOwnRows(
  seed: Array<Record<string, unknown> & { id: string }>,
  draft: Array<Record<string, unknown> & { id: string }>,
  newest: Array<Record<string, unknown> & { id: string }>,
): unknown[] {
  const was = new Map(seed.map((row) => [row.id, row]));
  const mine = new Map(draft.map((row) => [row.id, row]));
  const out: unknown[] = [];
  const placed = new Set<string>();
  for (const row of newest) {
    const before = was.get(row.id);
    const own = mine.get(row.id);
    placed.add(row.id);
    if (before && !own) continue;
    out.push(before && own && !sameValue(own, before) ? mergeOwnChanges(before, own, row) : row);
  }
  for (const own of draft) {
    if (placed.has(own.id)) continue;
    const before = was.get(own.id);
    if (!before || !sameValue(own, before)) out.push(own);
  }
  return out;
}

/**
 * The newest part with the person's own changes on top: a field they changed (draft unlike seed)
 * keeps their value; every other field takes the newest. An object of records (an add-on's row by
 * its id) is merged one record at a time, and a list of rows with ids of their own (the menus' lines,
 * the setup tasks) one row at a time, so another person's change to another row is kept.
 */
export function mergeOwnChanges<D>(seed: D, draft: D, newest: D): D {
  if (!isPlain(seed) || !isPlain(draft) || !isPlain(newest)) return sameValue(draft, seed) ? newest : draft;
  const out: Record<string, unknown> = { ...newest };
  for (const key of new Set([...Object.keys(draft), ...Object.keys(seed), ...Object.keys(newest)])) {
    const mine = draft[key];
    const was = seed[key];
    if (sameValue(mine, was)) continue;
    const rows = [rowsById(was), rowsById(mine), rowsById(newest[key])] as const;
    out[key] = isPlain(mine) && isPlain(was) && isPlain(newest[key])
      ? mergeOwnChanges(was, mine, newest[key])
      : rows[0] && rows[1] && rows[2]
        ? mergeOwnRows(rows[0], rows[1], rows[2])
        : mine;
  }
  return out as D;
}

// ─── The hook ──────────────────────────────────────────────────────────────────

export interface WindowDraftState<D> {
  /** What the window shows and saves. */
  draft: D;
  /** The part as read when the window opened (or as loaded by "Load the newest"). */
  seed: D;
  /** The versions sent with the Save. */
  versions: PartVersions;
  /** The draft differs from its seed. */
  dirty: boolean;
  /** Change the draft (a patch, or a function of it). */
  update: (change: Partial<D> | ((draft: D) => D)) => void;
  /** A draft the device kept from before ("Restore your unsaved changes from 15:42?"); null when none. */
  offer: { at: string } | null;
  restore: () => void;
  discardOffer: () => void;
  /** After a refused Save: the newest part with the person's changes on top. Answers the fields they changed. */
  loadNewest: (newest: D, versions: PartVersions) => string[];
  /** Forget the device's copy (a Save went through, or the window closed without saving). */
  forget: () => void;
}

export function useWindowDraft<D extends object>({
  storageKey,
  seed: seedNow,
  versions: versionsNow,
}: {
  storageKey: string;
  /** The part as read now: taken once, when the window opens. */
  seed: D;
  versions: PartVersions;
}): WindowDraftState<D> {
  // Seeded once (PART_ROUTES.md 14.3): a later read never re-seeds an open window.
  const [held, setHeld] = useState(() => ({ seed: seedNow, draft: seedNow, versions: versionsNow }));
  const [stored, setStored] = useState(() => {
    const kept = readStoredDraft<D>(storageKey);
    return kept && !sameValue(kept.draft, kept.seed) ? kept : null;
  });
  const typedAt = useRef<string | null>(null);

  const dirty = useMemo(() => !sameValue(held.draft, held.seed), [held]);

  // Every change kept on the device, unless a draft of before waits for its answer (it is never written over unasked).
  useEffect(() => {
    if (stored) return;
    if (!dirty) {
      removeStoredDraft(storageKey);
      return;
    }
    writeStoredDraft<D>(storageKey, { v: 1, at: typedAt.current ?? new Date().toISOString(), versions: held.versions, seed: held.seed, draft: held.draft });
  }, [held, dirty, stored, storageKey]);

  const update = useCallback((change: Partial<D> | ((draft: D) => D)) => {
    typedAt.current = new Date().toISOString();
    setHeld((was) => ({ ...was, draft: typeof change === "function" ? change(was.draft) : { ...was.draft, ...change } }));
  }, []);

  // The latest of both, for the callbacks that answer at once (the updaters of state run later).
  const heldRef = useRef(held);
  heldRef.current = held;
  const storedRef = useRef(stored);
  storedRef.current = stored;

  const restore = useCallback(() => {
    const kept = storedRef.current;
    if (!kept) return;
    typedAt.current = kept.at;
    setHeld({ seed: kept.seed, draft: kept.draft, versions: kept.versions });
    setStored(null);
  }, []);

  const discardOffer = useCallback(() => {
    removeStoredDraft(storageKey);
    setStored(null);
  }, [storageKey]);

  const loadNewest = useCallback((newest: D, versions: PartVersions) => {
    const was = heldRef.current;
    const kept = changedKeysOf(was.seed, was.draft);
    setHeld({ seed: newest, draft: mergeOwnChanges(was.seed, was.draft, newest), versions });
    return kept;
  }, []);

  const forget = useCallback(() => {
    removeStoredDraft(storageKey);
    setStored(null);
  }, [storageKey]);

  return {
    draft: held.draft,
    seed: held.seed,
    versions: held.versions,
    dirty,
    update,
    offer: stored ? { at: stored.at } : null,
    restore,
    discardOffer,
    loadNewest,
    forget,
  };
}
