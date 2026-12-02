import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BeoEventEditor } from "../beo-event-editor";
import { BeoDayOfView } from "../beo-day-of-view";
import { BEO_RECORD_CSS } from "./recordStyles";
import { RECORD_TONES_CSS } from "./recordTones";
import { RecordHeader, type MoreItem } from "./RecordHeader";
import { SummaryBar } from "./SummaryBar";
import { PartList } from "./PartList";
import { LeaveQuestion } from "./LeaveQuestion";
import { RecordQuestionDialog } from "./RecordQuestionDialog";
import { ChangeParkDialog } from "./ChangeParkDialog";
import { FamilySendHost } from "./FamilySendHost";
import { RecordPane } from "./panes";
import { PhoneRecord } from "./PhoneRecord";
import { useRecordLayout } from "./useRecordLayout";
import { useRecordReads } from "./useRecordReads";
import { RECORD_PART_INFO, attentionOf, firstPartOf, headerOf, markersOf, summaryOf, type RecordPart } from "./recordModel";
import { RecordContext, beoRecordReadKey, type OutsideAction, type RecordContextValue, type RecordDraft, type RecordQuestion } from "./RecordContext";
import { RECORD_WINDOWS, windowOpensOn, type RecordWindowFocus } from "./windows";
import { RenameWindow } from "./windows/RenameWindow";
import { hasStoredDraft } from "./useWindowDraft";
import { opensInSteps } from "@shared/beoSteps";
import { BeoSteps } from "./steps/BeoSteps";
import { STEPS_CSS } from "./steps/stepsStyles";

/**
 * SCRUM-1094 (BEO redesign story B, B1 to B3; BUILD_PLAN.md 4.1 to 4.3, MINIMAL_BRIEF.md 2.6 to
 * 2.9 and 3.C; boards/C-Overview.dc.html): THE BEO RECORD.
 *
 * A full-screen page over the Events calendar (16 px in from each edge over the dimmed calendar,
 * which keeps its month, park filter and search underneath). The five key facts on top; the
 * parts on the left with one marker each; the chosen part read-only on the right. Nothing is
 * edited on the record itself: each part's "Edit" opens that part's one-Save window (story C,
 * windows/index.tsx), and today's side-sheet editor (R9) for a part with no window yet; More
 * keeps "Edit in the older BEO form" until K4. After a reload, a window whose draft the device
 * kept opens again and offers it back (useWindowDraft.ts).
 *
 * C4: what leaves the saved BEO (Print, the kitchen sheet, the PDF, the menu link, a payment link)
 * goes through `beforeOutside`, which asks "Save first?" while a window holds unsaved changes. More
 * holds Rename (a small window saving the Event part's name), Change park and Archive… for managers.
 *
 * Mounted by the Events page only while the park's `beo_record_view` switch is on
 * (shared/beoRecordView.ts); off, the page opens the side sheet exactly as before.
 *
 * B6: drawn as the board for its width (useRecordLayout.ts): wide, a landscape tablet, an upright
 * tablet (the parts a strip of tabs, the key facts on two short lines) and a phone, which has its
 * own overview page and one page per part (PhoneRecord.tsx; D3: only the notes and the allergy
 * are changed on a phone; Event, the menus, the programme and money say "changed on a tablet or
 * computer").
 */

const MANAGER_ROLES = ["global_admin", "operator_admin", "admin", "manager"];

export interface BeoRecordProps {
  eventId: string;
  /** Close the record (×, Esc, Back, the leave question): the page takes its address back. */
  onClose: () => void;
  /** The page's route guard for the browser's Back (useRecordRoute.setGuard). */
  setGuard: (guard: (() => boolean) | null) => void;
  /** The inbox's Create BEO asked for AI Fill (`fill=inbox`): today's editor opens over the record and runs it. */
  autoFill?: "inbox" | null;
  onAutoFillTaken?: () => void;
  /** Panes in place of the record's own for some parts (panes/index.tsx); the checks use it. */
  panes?: Partial<Record<RecordPart, ComponentType>>;
  /**
   * SCRUM-1101: the record itself even for a party whose steps are open (as a phone and a person who
   * does not change BEOs see it). No screen passes it; the checks of the record's own parts and windows
   * on a new party's data use it.
   */
  recordOnly?: boolean;
}

export function BeoRecord({ eventId, onClose, setGuard, autoFill = null, onAutoFillTaken, panes, recordOnly = false }: BeoRecordProps) {
  const { user } = useAuth();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canEdit = MANAGER_ROLES.includes(user?.role ?? "");

  // ─── Today's side-sheet editor and Day-of view, over the record (R9) ───
  // The inbox's AI Fill is asked once: taken here as the record opens, so a later record never runs it again.
  const [olderForm, setOlderForm] = useState<{ autoFill: "inbox" | "paste" | null } | null>(autoFill ? { autoFill } : null);
  const [dayOf, setDayOf] = useState(false);

  const layout = useRecordLayout();
  // While today's editor is open over the record, the record's read of the BEO is held still: the
  // editor reads the BEO under the same key and fills its whole form again from every new read, so
  // a read taken when the window comes back would wipe what was typed there (useRecordReads `live`).
  const { beoRead, reads, activitiesSettled } = useRecordReads(eventId, { live: olderForm === null });
  const beo = beoRead.data ?? null;

  // ─── Drafts of the edit windows (story C), the leave question ───
  const [drafts, setDrafts] = useState<Partial<Record<RecordPart, RecordDraft>>>({});
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const changed = useMemo(() => new Set(Object.keys(drafts) as RecordPart[]), [drafts]);
  const dirty = changed.size > 0;
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);

  const setDraft = useCallback((part: RecordPart, draft: RecordDraft | null) => {
    setDrafts((was) => {
      if (draft) return { ...was, [part]: draft };
      if (!(part in was)) return was;
      const next = { ...was };
      delete next[part];
      return next;
    });
  }, []);

  /** ×, Esc, the browser's Back: through the leave question when a window holds unsaved changes. */
  const requestClose = useCallback(() => {
    if (Object.keys(draftsRef.current).length > 0) {
      setAsking(true);
      return;
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    setGuard(() => {
      if (Object.keys(draftsRef.current).length === 0) return true;
      setAsking(true);
      return false;
    });
    return () => setGuard(null);
  }, [setGuard]);

  const discardAndClose = () => {
    setAsking(false);
    // "Close without saving": each window forgets the copy it kept on this device too.
    for (const draft of Object.values(draftsRef.current)) draft?.discard?.();
    setDrafts({});
    draftsRef.current = {};
    onClose();
  };
  const saveAndClose = async () => {
    setSaving(true);
    try {
      for (const draft of Object.values(draftsRef.current)) {
        if (!draft || !(await draft.save())) return;
      }
      setAsking(false);
      setDrafts({});
      draftsRef.current = {};
      onClose();
    } finally {
      setSaving(false);
    }
  };

  // ─── C4: a question over everything, and "Save first?" before what leaves the saved BEO ───
  const [question, setQuestion] = useState<(RecordQuestion & { answer: (id: string | null) => void }) | null>(null);
  const ask = useCallback(
    (asked: RecordQuestion) => new Promise<string | null>((resolve) => setQuestion({ ...asked, answer: resolve })),
    [],
  );
  const answerQuestion = (id: string | null) => {
    const asked = question;
    setQuestion(null);
    asked?.answer(id);
  };
  const beforeOutside = useCallback(
    async (action: OutsideAction): Promise<boolean> => {
      const held = Object.keys(draftsRef.current) as RecordPart[];
      if (held.length === 0) return true;
      const parts = held.map((p) => RECORD_PART_INFO[p].label).join(" and ");
      const answer = await ask(
        action.kind === "print"
          ? {
              title: "Save first?",
              words: `The print shows the saved BEO. Your changes to ${parts} are not saved yet, so they are not in it.`,
              answers: [
                { id: "cancel", label: "Cancel" },
                { id: "saved", label: "Print the saved version" },
                { id: "save", label: "Save and print", primary: true },
              ],
            }
          : {
              title: "Save first?",
              words: `${action.what} works from the saved BEO, so the family never gets an old plan. Your changes to ${parts} are not saved yet.`,
              answers: [
                { id: "cancel", label: "Cancel" },
                { id: "save", label: "Save and continue", primary: true },
              ],
            },
      );
      if (answer === "saved") return true;
      if (answer !== "save") return false;
      // Each window saves as its own Save does; a refused one stays open with its typing and its words.
      for (const draft of Object.values(draftsRef.current)) {
        if (!draft || !(await draft.save())) return false;
      }
      return true;
    },
    [ask],
  );
  /** A print or a download: at once with nothing unsaved (the browser's own click still holds), else after "Save first?". */
  const outside = useCallback(
    (action: OutsideAction, go: () => void) => {
      if (Object.keys(draftsRef.current).length === 0) {
        go();
        return;
      }
      void beforeOutside(action).then((ok) => {
        if (ok) go();
      });
    },
    [beforeOutside],
  );

  // ─── The part shown: the first with a mark when the record opens, else Event ───
  const markers = useMemo(() => (reads ? markersOf(reads, changed) : null), [reads, changed]);
  const [part, setPart] = useState<RecordPart | null>(null);
  useEffect(() => {
    // Once the activities are read (or could not be), so a Programme mark is counted before the choice.
    if (part === null && markers && beoRead.isSuccess && activitiesSettled) setPart(firstPartOf(markers));
  }, [part, markers, beoRead.isSuccess, activitiesSettled]);
  const shown: RecordPart = part ?? "event";
  // A phone opens on its own overview (boards/C-Phone) and shows one part at a time.
  const [phoneView, setPhoneView] = useState<RecordPart | "home">("home");
  const phone = layout === "phone";
  const goTo = useCallback((to: RecordPart) => {
    setPart(to);
    setPhoneView(to);
  }, []);

  // ─── A short line at the foot ───
  const [toastWords, setToastWords] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toast = useCallback((words: string) => {
    setToastWords(words);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastWords(null), 4000);
  }, []);
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  const autoFillTaken = useRef(false);
  useEffect(() => {
    if (!autoFill || autoFillTaken.current) return;
    autoFillTaken.current = true;
    onAutoFillTaken?.();
  }, [autoFill, onAutoFillTaken]);

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: beoRecordReadKey(eventId) }),
      queryClient.invalidateQueries({ queryKey: ["/api/admin/events"] }),
    ]);
  }, [eventId]);

  // ─── SCRUM-1101 (story I): a new party opens in its steps until they are finished (R2) ───
  // While today's AI Fill review is open over the steps no step is drawn under it; when it closes the
  // party is read again and the step is drawn afresh from what the review stored (I3).
  const [stepsHeld, setStepsHeld] = useState(false);
  const [stepsGeneration, setStepsGeneration] = useState(0);
  // A party booked from the inbox opens on Event once its review window closes: the chat's values are
  // checked step by step (BUILD_PLAN.md 4.7; story J ticks them in place later).
  const stepsStartAt = useRef<"event" | null>(autoFill === "inbox" ? "event" : null);

  const heldSince = useRef(0);

  /** Today's editor closes: the record reads the party afresh (what it saved, what changed elsewhere meanwhile). */
  const closeOlderForm = useCallback(() => {
    setOlderForm(null);
    heldSince.current = Date.now();
    setStepsHeld(true);
    void refresh();
  }, [refresh]);
  // The steps go on once that read is in (or could not be made): the step shown is drawn afresh from it.
  useEffect(() => {
    if (!stepsHeld || beoRead.isFetching) return;
    if (beoRead.dataUpdatedAt < heldSince.current && beoRead.errorUpdatedAt < heldSince.current) return;
    setStepsGeneration((n) => n + 1);
    setStepsHeld(false);
  }, [stepsHeld, beoRead.isFetching, beoRead.dataUpdatedAt, beoRead.errorUpdatedAt]);

  // ─── Story C: each part's edit window (windows/index.tsx), one open at a time ───
  const [openWindow, setOpenWindow] = useState<RecordPart | null>(null);
  const [windowFocus, setWindowFocus] = useState<RecordWindowFocus | null>(null);
  const edit = useCallback(
    (part: RecordPart, focus?: RecordWindowFocus) => {
      if (!canEdit) return;
      if (windowOpensOn(part, layout)) {
        setOpenWindow(part);
        setWindowFocus(focus ?? null);
        return;
      }
      // A phone changes the notes and the allergy only, each in its own sheet (D3): nothing else opens
      // there, and today's whole form neither (it changes menus and money).
      if (layout === "phone") return;
      // A part with no window yet: today's editor, over the record (R9).
      setOlderForm({ autoFill: null });
    },
    [canEdit, layout],
  );
  // A reload in the middle of an edit: the window whose draft this device kept opens again and offers it back.
  const reopened = useRef(false);
  useEffect(() => {
    if (reopened.current || !beo || !canEdit || olderForm !== null) return;
    reopened.current = true;
    // In a new party's steps the step itself offers the draft back (its window is the step).
    if (!recordOnly && opensInSteps(beo, canEdit) && layout !== "phone") return;
    const kept = (Object.keys(RECORD_WINDOWS) as RecordPart[]).find((part) => windowOpensOn(part, layout) && hasStoredDraft(user?.id, eventId, part));
    if (kept) setOpenWindow(kept);
  }, [beo, canEdit, olderForm, layout, user?.id, eventId, recordOnly]);
  const OpenWindow = openWindow ? RECORD_WINDOWS[openWindow] ?? null : null;
  const closeWindow = useCallback(() => setOpenWindow(null), []);

  // ─── More: Rename, Change park, Archive… (managers; not on a phone, D3) ───
  const [renaming, setRenaming] = useState(false);
  const [changingPark, setChangingPark] = useState(false);
  const archive = async () => {
    const answer = await ask({
      title: "Archive this party?",
      words: "It leaves the Events calendar and board. \"Show archived events\" on the Events page brings it back.",
      answers: [
        { id: "cancel", label: "Cancel" },
        { id: "archive", label: "Archive", primary: true },
      ],
    });
    if (answer !== "archive") return;
    try {
      await apiRequest("POST", `/api/admin/events/${encodeURIComponent(eventId)}/archive`, { archived: true });
    } catch (err) {
      toast(err instanceof Error && err.message.trim() ? err.message.trim() : "The party was not archived. Try again.");
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ["/api/admin/events"] });
    onClose();
  };

  const context: RecordContextValue | null = useMemo(
    () =>
      beo && reads
        ? { eventId, beo, reads, attention: attentionOf(reads), canEdit, layout, mode: "record", edit, goTo, setDraft, refresh, toast, ask, beforeOutside }
        : null,
    [eventId, beo, reads, canEdit, layout, edit, goTo, setDraft, refresh, toast, ask, beforeOutside],
  );

  const words = reads ? headerOf(reads) : null;
  const cells = reads ? summaryOf(reads) : null;
  const notYours = beoRead.error?.status === 404;
  const readFailed = !!beoRead.error && !notYours;
  // A phone opens the record (D3: Event, the menus and the programme are changed on a tablet or computer).
  const inSteps = !recordOnly && !!beo && opensInSteps(beo, canEdit) && !phone;

  /**
   * More's "Open as a record" (BUILD_PLAN.md 4.7: "skips the rest"): what a step holds unsaved is saved
   * first (a refusal stays on the step with its words), then the steps are finished and the record opens.
   */
  const [skipping, setSkipping] = useState(false);
  const openAsRecord = async () => {
    if (skipping) return;
    setSkipping(true);
    try {
      for (const draft of Object.values(draftsRef.current)) {
        if (!draft || !(await draft.save())) return;
      }
      try {
        await apiRequest("POST", `/api/events/${encodeURIComponent(eventId)}/beo/steps/finish`, {});
      } catch (err) {
        toast(err instanceof Error && err.message.trim() ? err.message.trim() : "The steps were not finished. Try again.");
        return;
      }
      await refresh();
      toast("The steps are finished. The party's record is open.");
    } finally {
      setSkipping(false);
    }
  };

  // C4: a print works from the saved BEO; with a window's changes unsaved it asks "Save first?".
  const print = () => outside({ kind: "print" }, () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/pdf`, "_blank"));
  // SCRUM-1098 (F3, V3): the Kitchen sheet, large type for the pass, from the Staff BEO's kitchen builder.
  const printKitchen = () => outside({ kind: "print" }, () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/kitchen-pdf`, "_blank"));
  const download = async () => {
    if (!(await beforeOutside({ kind: "print" }))) return;
    const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/beo/pdf`, { credentials: "include" });
    if (!res.ok) {
      toast("The PDF could not be made. Try again.");
      return;
    }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = "BEO.pdf";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
  // The More menu (MINIMAL_BRIEF.md 2.7, boards/C-Overview): AI Fill (story G, SCRUM-1099; PART_ROUTES
  // 19.7) opens today's editor with AI Fill: on a party booked from the inbox it reads the chat as the
  // inbox's Create BEO does, else the editor's paste box opens; "Open the chat" waits; the kitchen sheet is
  // F's (SCRUM-1098), first of its group as the brief orders it; Rename,
  // Change park and Archive… are story C's (managers), last. "Open in POS" is left out (D35). A
  // phone's More (boards/C-Phone) holds the Day-of view and the PDF: the older form changes menus
  // and money, which a phone does not (D3).
  const parkName = typeof beo?.branch?.name === "string" && beo.branch.name.trim() ? beo.branch.name.trim() : null;
  const moreItems: MoreItem[] = !beo
    ? []
    : inSteps
      ? [
          // A new party's steps (boards/B-NewParty's More: AI Fill, then the park; nothing to print yet). "Open
          // as a record" skips the rest (BUILD_PLAN.md 4.7). "Discard this new party…" is not built: it would
          // delete a party, which waits for the owner.
          { id: "ai-fill", label: "AI Fill", group: 1, onSelect: () => setOlderForm({ autoFill: beo.inboxConversationId ? "inbox" : "paste" }) },
          { id: "open-as-record", label: "Open as a record", group: 2, onSelect: () => void openAsRecord() },
          { id: "change-park", label: parkName ? `Change park · ${parkName}` : "Change park", group: 3, onSelect: () => setChangingPark(true) },
        ]
    : phone
      ? [
          { id: "day-of", label: "Day-of view", group: 2, onSelect: () => setDayOf(true) },
          { id: "download", label: "Download PDF", group: 2, onSelect: () => void download() },
        ]
      : [
          ...(canEdit
            ? [
                { id: "ai-fill", label: "AI Fill", group: 1, onSelect: () => setOlderForm({ autoFill: beo.inboxConversationId ? "inbox" : "paste" }) },
                { id: "older-form", label: "Edit in the older BEO form", group: 1, onSelect: () => setOlderForm({ autoFill: null }) },
              ]
            : []),
          { id: "kitchen-sheet", label: "Print the kitchen sheet", group: 2, onSelect: printKitchen },
          { id: "download", label: "Download PDF", group: 2, onSelect: () => void download() },
          { id: "day-of", label: "Day-of view", group: 2, onSelect: () => setDayOf(true) },
          ...(canEdit
            ? [
                { id: "rename", label: "Rename", group: 3, onSelect: () => setRenaming(true) },
                { id: "change-park", label: parkName ? `Change park · ${parkName}` : "Change park", group: 3, onSelect: () => setChangingPark(true) },
                { id: "archive", label: "Archive…", group: 3, onSelect: () => void archive() },
              ]
            : []),
        ];

  const dialogLabel = words?.dialogLabel ?? (notYours ? "BEO not available" : "BEO");

  return (
    <>
      <DialogPrimitive.Root open onOpenChange={(open) => { if (!open) requestClose(); }}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="beo-rec-scrim" data-testid="beo-record-scrim" />
          <DialogPrimitive.Content
            ref={frameRef}
            tabIndex={-1}
            className="beo-rec br-frame"
            aria-describedby={undefined}
            // The record itself takes the focus as it opens (not its first button, which would show a ring on ×).
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              frameRef.current?.focus({ preventScroll: true });
            }}
            onEscapeKeyDown={(e) => {
              e.preventDefault();
              requestClose();
            }}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            data-testid="beo-record"
            data-event-id={eventId}
          >
            <style>{BEO_RECORD_CSS}</style>
            <style>{RECORD_TONES_CSS}</style>
            {inSteps ? <style>{STEPS_CSS}</style> : null}
            <DialogPrimitive.Title className="sr-only">{dialogLabel}</DialogPrimitive.Title>
            {notYours ? (
              <>
                <RecordHeader words={null} dirty={false} moreItems={[]} onPrint={null} onClose={onClose} />
                <div className="br-message" role="alert" data-testid="beo-record-not-yours">
                  <h2 className="br-h2">This party is not available to you</h2>
                  <div style={{ marginTop: 24 }}>
                    <button type="button" className="br-ob" onClick={onClose} data-testid="beo-record-back">Back</button>
                  </div>
                </div>
              </>
            ) : readFailed ? (
              <>
                <RecordHeader words={null} dirty={false} moreItems={[]} onPrint={null} onClose={onClose} />
                <div className="br-message" role="alert" data-testid="beo-record-read-failed">
                  <h2 className="br-h2">
                    {beoRead.error?.status === 401 ? "Your sign-in has ended. Open the OTO App from the launcher again." : "The BEO could not be read."}
                  </h2>
                  <div style={{ marginTop: 24, display: "flex", justifyContent: "center", gap: 8 }}>
                    <button type="button" className="br-qb" onClick={onClose}>Back</button>
                    <button type="button" className="br-ob" onClick={() => void beoRead.refetch()}>Try again</button>
                  </div>
                </div>
              </>
            ) : !context || !words || !cells || !markers ? (
              <>
                <RecordHeader words={null} dirty={false} moreItems={[]} onPrint={null} onClose={requestClose} />
                <p className="br-message br-mu" role="status" data-testid="beo-record-loading">Opening the BEO…</p>
              </>
            ) : (
              <RecordContext.Provider value={context}>
                {inSteps ? (
                  // SCRUM-1101 (story I): the header as the record's, with no Print (boards/B-NewParty).
                  <>
                    <RecordHeader words={words} dirty={dirty} moreItems={moreItems} onPrint={null} onClose={requestClose} />
                    <BeoSteps
                      paused={olderForm !== null || stepsHeld}
                      generation={stepsGeneration}
                      startAt={stepsStartAt.current}
                      onFinished={() => setPart(null)}
                      heldDraft={() => Object.values(draftsRef.current).find((draft): draft is RecordDraft => !!draft) ?? null}
                    />
                  </>
                ) : (
                  <>
                    {phone ? (
                      <PhoneRecord words={words} cells={cells} markers={markers} moreItems={moreItems} dirty={dirty} view={phoneView} onView={setPhoneView} onClose={requestClose} panes={panes} />
                    ) : (
                      <>
                        <RecordHeader words={words} dirty={dirty} moreItems={moreItems} onPrint={print} onClose={requestClose} />
                        <SummaryBar cells={cells} onGo={setPart} layout={layout} />
                        <div className="br-body-row">
                          <PartList current={shown} markers={markers} onGo={setPart} />
                          <div className="br-pane">
                            <RecordPane part={shown} panes={panes} />
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
                {toastWords ? <div role="status" className="br-toast">{toastWords}</div> : null}
                {OpenWindow && !inSteps ? <OpenWindow key={openWindow} onClose={closeWindow} focus={windowFocus} /> : null}
                <FamilySendHost />{/* SCRUM-1116: a window's send to the family, asked first */}
                {renaming && !OpenWindow ? <RenameWindow onClose={() => setRenaming(false)} /> : null}
                <ChangeParkDialog
                  open={changingPark}
                  eventId={eventId}
                  branchId={typeof beo?.branchId === "string" ? beo.branchId : null}
                  onCancel={() => setChangingPark(false)}
                  onMoved={(name) => {
                    setChangingPark(false);
                    toast(`The party is at ${name} now.`);
                    void refresh();
                  }}
                />
              </RecordContext.Provider>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <LeaveQuestion open={asking} saving={saving} onStay={() => setAsking(false)} onDiscard={discardAndClose} onSave={() => void saveAndClose()} />
      <RecordQuestionDialog question={question} onAnswer={answerQuestion} />

      {/* R9: today's side-sheet editor, reachable from the record until story C replaces it. */}
      <Sheet open={olderForm !== null} onOpenChange={(open) => { if (!open) closeOlderForm(); }}>
        <SheetContent side="right" className="w-full sm:max-w-2xl p-0 overflow-hidden" data-testid="beo-record-older-form">
          <SheetTitle className="sr-only">BEO editor</SheetTitle>
          <SheetDescription className="sr-only">The party's Banquet Event Order, to read and change.</SheetDescription>
          {olderForm ? (
            <BeoEventEditor
              eventId={eventId}
              autoFill={olderForm.autoFill}
              onAutoFillTaken={() => setOlderForm((was) => (was ? { autoFill: null } : was))}
              onClose={closeOlderForm}
              onSave={() => {
                void queryClient.invalidateQueries({ queryKey: ["/api/admin/events"] });
              }}
            />
          ) : null}
        </SheetContent>
      </Sheet>
      <Sheet open={dayOf} onOpenChange={setDayOf}>
        <SheetContent side="right" className="w-full sm:max-w-md p-0 overflow-hidden" data-testid="beo-record-day-of">
          <SheetTitle className="sr-only">BEO day-of view</SheetTitle>
          <SheetDescription className="sr-only">The party's Banquet Event Order for the day itself.</SheetDescription>
          {dayOf ? <BeoDayOfView eventId={eventId} onClose={() => setDayOf(false)} /> : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
