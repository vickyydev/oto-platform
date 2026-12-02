import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { beoRecordReadKey, useRecord, type RecordDraft } from "../RecordContext";
import { RECORD_PART_INFO, type BeoRead } from "../recordModel";
import { posWordsOf } from "../paneModel";
import type { WindowBanner } from "./windowBanner";
import { useWindowDraft, windowDraftKey, type PartVersions, type WindowDraftState } from "../useWindowDraft";

/**
 * SCRUM-1095 (BEO redesign story C, the frame every window shares; BUILD_PLAN.md 4.4, 2.1, R1;
 * PART_ROUTES.md 2, 3, 14.2, 14.3): WHAT AN EDIT WINDOW DOES, WHATEVER ITS PART.
 *
 *   - **Opens** from the part's Edit (the record's `edit(part)`), seeded once from the record's
 *     read with the part's version (useWindowDraft.ts); a draft the device kept is offered back.
 *   - **Saves only its part** through the part's route, with the version it opened with, and
 *     only what changed (the window's `bodyOf`); nothing is saved without Save.
 *   - **A refusal keeps the typing.** `409 BEO_PART_CHANGED` shows the server's words as they are
 *     ("Changed by ZZ TEST Host A at 15:40") with **Load the newest**, which reads the part again
 *     and puts the person's own changes back on top, listed; any other refusal shows its words.
 *     The draft stays on screen and on the device in every case. A 503 from the POS that cannot
 *     say which lines are paid (TILL_VERIFICATION_UNAVAILABLE) is said in the POS's words.
 *   - **A question before sending**, when the window has one (`askBeforeSave`: Food & Drinks asks
 *     today's additional-bill question on a settled party): nothing is sent until it is answered
 *     yes; no keeps the typing and says the Save was cancelled.
 *   - **After a Save** the record's read takes the versions the Save left and reads the party
 *     again (`refresh()`), so the part shows what was stored; the device's copy goes; the window
 *     closes with the toast ("Saved.").
 *   - **Closing** (×, Cancel, Esc) with unsaved changes asks the leave question (Stay / Close
 *     without saving / Save and close). The record knows of the draft while there is one
 *     (`setDraft`), so its own leave question (the browser's Back) can save or drop it too.
 *
 * Each window (windows/EventWindow.tsx, and the later Food & Drinks, Notes and Programme
 * windows) gives only what is its own: how its draft is read from the BEO, what its Save sends,
 * what it refuses before sending, and the words for its fields.
 */

/** A part that has an edit window and a route of its own. */
export type WindowPart = "event" | "food" | "notes" | "programme";

export interface PartWindowSpec<D extends object> {
  part: WindowPart;
  /** The window's draft from the record's read (taken once, when the window opens). */
  seedOf: (beo: BeoRead & Record<string, unknown>) => D;
  /** The Save's body from the draft (with the versions it opened with); null when there is nothing to send. */
  bodyOf: (args: { draft: D; seed: D; versions: PartVersions }) => Record<string, unknown> | null;
  /** The window's own refusal in words, before anything is sent; null when it may be sent. `seed`: what the window opened on (or loaded). */
  refusalOf?: (draft: D, seed: D) => string | null;
  /** The part's route (PUT). */
  path: string;
  /** The toast after a Save ("Saved.", "Saved. The POS uses this plan now."). */
  savedWords: string;
  /** The toast from the route's answer, when it says more than "Saved." (Food & Drinks: the paid lines kept, the additional bill). */
  savedWordsOf?: (answer: Record<string, unknown> | null) => string;
  /**
   * A question the window asks before the Save is sent, or null to send at once (Food & Drinks:
   * today's additional-bill question on a settled party, SCRUM-1001). Asked on each press of
   * Save; "yes" sends it, "no" sends nothing and keeps the typing.
   */
  askBeforeSave?: (args: { draft: D; seed: D; body: Record<string, unknown> }) => SaveQuestion | null;
  /** A changed field's words, for "Your changes are on top: start, kids". */
  fieldWords: (key: string) => string;
  /**
   * The name the device keeps this window's draft under, when it is not the part's own (More's
   * Rename saves the Event part through its route but is not the Event window: its draft must never
   * be offered back to the Event window, nor the Event window's to it).
   */
  draftName?: "rename";
  /**
   * SCRUM-1096 (D4): the versions the window opens with, when its part is not read from the BEO (the
   * Programme opens on its own list, `GET …/beo/programme`, which answers every part's version read
   * before its rows). Without it, the BEO read's `partVersions`.
   */
  versionsOf?: () => PartVersions;
  /**
   * SCRUM-1096 (D4): "Load the newest" for a window whose part is not read from the BEO: the newest
   * draft's starting point and versions, or null when they could not be read. Without it, the BEO is
   * read again and seeded through `seedOf`.
   */
  loadNewestOf?: () => Promise<{ seed: D; versions: PartVersions } | null>;
  /**
   * SCRUM-1096 (D4): a refusal the window answers itself (the Programme's same moment and "Already in
   * the plan", PART_ROUTES.md 13.6), as `askBeforeSave` asks its own question: true when the window
   * took it (the frame then shows nothing of its own); false leaves it to the frame.
   */
  onRefused?: (answer: Record<string, unknown> | null, status: number) => boolean;
  /** The window closes (the record forgets it). */
  onClose: () => void;
}

/** A question asked before a Save is sent: its words, its two answers, and what is said when the answer is no. */
export interface SaveQuestion {
  words: string;
  yes: string;
  no: string;
  /** "Save cancelled before billing." */
  cancelled: string;
}

/** The banner across the top of the body (windowBanner.ts: its words, kind and tone). */
export type { WindowBanner } from "./windowBanner";

export interface PartWindowController<D extends object> extends Omit<WindowDraftState<D>, "loadNewest"> {
  part: WindowPart;
  saving: boolean;
  loading: boolean;
  banner: WindowBanner | null;
  /** The leave question is asked (Cancel with unsaved changes). */
  asking: boolean;
  /** Save: resolves true when it went through (the window then closes). */
  save: () => Promise<boolean>;
  /** ×, Cancel, Esc: closes, or asks first when there are unsaved changes. */
  requestClose: () => void;
  stay: () => void;
  discardAndClose: () => void;
  saveAndClose: () => Promise<void>;
  /** After a refusal: the newest part with the person's changes on top. */
  loadNewest: () => Promise<void>;
  setBanner: (banner: WindowBanner | null) => void;
  /** The question asked before the Save is sent (`askBeforeSave`), while it waits for its answer. */
  question: SaveQuestion | null;
  /** The answer: yes sends the Save; no sends nothing and says so, the typing kept. */
  answerQuestion: (yes: boolean) => void;
}

const PART_LABELS: Record<string, string> = { event: "Event", food: "Food & Drinks", notes: "Notes", programme: "Programme" };

export function usePartWindow<D extends object>(spec: PartWindowSpec<D>): PartWindowController<D> {
  const { eventId, beo, setDraft, refresh, toast } = useRecord();
  const { user } = useAuth();
  const specRef = useRef(spec);
  specRef.current = spec;
  // Seeded once from the read of this moment (the hook keeps its first values).
  const [opening] = useState(() => ({ seed: spec.seedOf(beo), versions: { ...(spec.versionsOf ? spec.versionsOf() : beo.partVersions ?? {}) } as PartVersions }));
  const draftState = useWindowDraft<D>({ storageKey: windowDraftKey(user?.id, eventId, spec.draftName ?? spec.part), seed: opening.seed, versions: opening.versions });
  const stateRef = useRef(draftState);
  stateRef.current = draftState;

  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<WindowBanner | null>(null);
  const [asking, setAsking] = useState(false);
  const [question, setQuestion] = useState<SaveQuestion | null>(null);
  /** The question was answered yes for this press of Save. */
  const answeredYes = useRef(false);
  const label = PART_LABELS[spec.part] ?? RECORD_PART_INFO[spec.part].label;

  const close = useCallback(() => {
    setDraft(specRef.current.part, null);
    specRef.current.onClose();
  }, [setDraft]);

  const save = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const { draft, seed, versions, dirty } = stateRef.current;
    const s = specRef.current;
    // Nothing typed: the window just closes (a draft of before still waiting for its answer stays on the device).
    if (!dirty) {
      close();
      return true;
    }
    const refused = s.refusalOf?.(draft, seed) ?? null;
    if (refused) {
      setBanner({ kind: "error", words: refused });
      return false;
    }
    const body = s.bodyOf({ draft, seed, versions });
    if (!body) {
      // Typed, but nothing that changes the part ("14.00" for 14:00): its copy on the device goes too.
      if (!stateRef.current.offer) stateRef.current.forget();
      close();
      return true;
    }
    // A question before sending (the additional bill on a settled party): asked, and nothing sent until it is answered yes.
    const ask = answeredYes.current ? null : s.askBeforeSave?.({ draft, seed, body }) ?? null;
    answeredYes.current = false;
    if (ask) {
      setQuestion(ask);
      return false;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      let res: Response;
      try {
        res = await fetch(s.path, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "include" });
      } catch {
        setBanner({ kind: "error", words: "The Save did not reach the app. Your changes are kept on this device: try again.", tone: "amber" });
        return false;
      }
      const answer = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok) {
        stateRef.current.forget();
        // The versions the Save left at once, then the party read again: the part shows what was stored.
        const left = answer?.partVersions;
        if (left && typeof left === "object") {
          queryClient.setQueryData(beoRecordReadKey(eventId), (old: unknown) => (old && typeof old === "object" ? { ...(old as Record<string, unknown>), partVersions: left } : old));
        }
        setBanner(null);
        close();
        toast(s.savedWordsOf?.(answer) ?? s.savedWords);
        await refresh();
        return true;
      }
      // A refusal the window answers itself (the Programme's same moment): its own offer, the typing kept.
      if (s.onRefused) {
        setBanner(null);
        if (s.onRefused(answer, res.status)) return false;
      }
      const words = typeof answer?.error === "string" ? answer.error : typeof answer?.message === "string" ? answer.message : `The ${label} was not saved. Try again.`;
      if (answer?.code === "TILL_VERIFICATION_UNAVAILABLE") {
        // The POS could not say which lines are paid (SCRUM-1002): its words, as the record says the POS.
        setBanner({ kind: "error", words: `${posWordsOf(words)} Nothing was saved; your changes are still here.` });
      } else if (res.status === 409 && answer?.code === "BEO_PART_CHANGED") {
        const other = typeof answer.part === "string" && answer.part !== s.part ? `${PART_LABELS[answer.part] ?? answer.part}: ` : "";
        setBanner({ kind: "refused", words: `${other}${words}. Nothing was saved; your changes are still here.` });
      } else {
        setBanner({ kind: "error", words });
      }
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [close, eventId, label, refresh, toast]);

  const discard = useCallback(() => {
    stateRef.current.forget();
  }, []);

  // The record knows of the draft while there is one (its part reads "Changed"; its leave question can save or drop it).
  const saveRef = useRef(save);
  saveRef.current = save;
  const recordDraft = useMemo<RecordDraft>(() => ({ save: () => saveRef.current(), discard: () => discard() }), [discard]);
  useEffect(() => {
    setDraft(spec.part, draftState.dirty ? recordDraft : null);
  }, [draftState.dirty, recordDraft, setDraft, spec.part]);
  useEffect(() => () => setDraft(specRef.current.part, null), [setDraft]);

  const requestClose = useCallback(() => {
    if (stateRef.current.dirty) {
      setAsking(true);
      return;
    }
    close();
  }, [close]);

  const discardAndClose = useCallback(() => {
    setAsking(false);
    stateRef.current.forget();
    close();
  }, [close]);

  const saveAndClose = useCallback(async () => {
    const ok = await save();
    if (ok) setAsking(false);
    else setAsking(false);
  }, [save]);

  const loadNewest = useCallback(async () => {
    setLoading(true);
    try {
      let newest: { seed: D; versions: PartVersions } | null;
      const own = specRef.current.loadNewestOf;
      if (own) {
        newest = await own();
      } else {
        await queryClient.refetchQueries({ queryKey: beoRecordReadKey(eventId), exact: true });
        const fresh = queryClient.getQueryData<BeoRead & Record<string, unknown>>(beoRecordReadKey(eventId));
        newest = fresh ? { seed: specRef.current.seedOf(fresh), versions: { ...(fresh.partVersions ?? {}) } } : null;
      }
      if (!newest) {
        setBanner({ kind: "error", words: `The newest ${label} could not be read. Your changes are still here: try again.`, tone: "amber" });
        return;
      }
      const kept = stateRef.current.loadNewest(newest.seed, newest.versions);
      const fields = [...new Set(kept.map((key) => specRef.current.fieldWords(key)))];
      setBanner({
        kind: "loaded",
        words: fields.length
          ? `The newest ${label} is loaded, with your changes on top: ${fields.join(", ")}. Check them, then Save.`
          : `The newest ${label} is loaded.`,
      });
    } catch {
      setBanner({ kind: "error", words: `The newest ${label} could not be read. Your changes are still here: try again.`, tone: "amber" });
    } finally {
      setLoading(false);
    }
  }, [eventId, label]);

  const answerQuestion = useCallback((yes: boolean) => {
    const asked = question;
    setQuestion(null);
    if (!yes) {
      if (asked) setBanner({ kind: "error", words: `${asked.cancelled} Your changes are still here.`, tone: "neutral" });
      return;
    }
    answeredYes.current = true;
    void saveRef.current();
  }, [question]);

  return {
    ...draftState,
    part: spec.part,
    saving,
    loading,
    banner,
    asking,
    question,
    answerQuestion,
    save,
    requestClose,
    stay: () => setAsking(false),
    discardAndClose,
    saveAndClose,
    loadNewest,
    setBanner,
  };
}
