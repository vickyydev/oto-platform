import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BeoEventEditor } from "../beo-event-editor";
import { BeoDayOfView } from "../beo-day-of-view";
import { BEO_RECORD_CSS } from "./recordStyles";
import { RecordHeader, type MoreItem } from "./RecordHeader";
import { SummaryBar } from "./SummaryBar";
import { PartList } from "./PartList";
import { LeaveQuestion } from "./LeaveQuestion";
import { RecordPane } from "./panes";
import { PhoneRecord } from "./PhoneRecord";
import { useRecordLayout } from "./useRecordLayout";
import { useRecordReads } from "./useRecordReads";
import { attentionOf, firstPartOf, headerOf, markersOf, summaryOf, type RecordPart } from "./recordModel";
import { RecordContext, beoRecordReadKey, type RecordContextValue, type RecordDraft } from "./RecordContext";
import { RECORD_WINDOWS, windowOpensOn, type RecordWindowFocus } from "./windows";
import { hasStoredDraft } from "./useWindowDraft";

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
}

export function BeoRecord({ eventId, onClose, setGuard, autoFill = null, onAutoFillTaken, panes }: BeoRecordProps) {
  const { user } = useAuth();
  const frameRef = useRef<HTMLDivElement | null>(null);
  const canEdit = MANAGER_ROLES.includes(user?.role ?? "");

  // ─── Today's side-sheet editor and Day-of view, over the record (R9) ───
  // The inbox's AI Fill is asked once: taken here as the record opens, so a later record never runs it again.
  const [olderForm, setOlderForm] = useState<{ autoFill: "inbox" | null } | null>(autoFill ? { autoFill } : null);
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

  /** Today's editor closes: the record reads the party afresh (what it saved, what changed elsewhere meanwhile). */
  const closeOlderForm = useCallback(() => {
    setOlderForm(null);
    void refresh();
  }, [refresh]);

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
    const kept = (Object.keys(RECORD_WINDOWS) as RecordPart[]).find((part) => windowOpensOn(part, layout) && hasStoredDraft(user?.id, eventId, part));
    if (kept) setOpenWindow(kept);
  }, [beo, canEdit, olderForm, layout, user?.id, eventId]);
  const OpenWindow = openWindow ? RECORD_WINDOWS[openWindow] ?? null : null;
  const closeWindow = useCallback(() => setOpenWindow(null), []);

  const context: RecordContextValue | null = useMemo(
    () =>
      beo && reads
        ? { eventId, beo, reads, attention: attentionOf(reads), canEdit, layout, mode: "record", edit, goTo, setDraft, refresh, toast }
        : null,
    [eventId, beo, reads, canEdit, layout, edit, goTo, setDraft, refresh, toast],
  );

  const words = reads ? headerOf(reads) : null;
  const cells = reads ? summaryOf(reads) : null;
  const notYours = beoRead.error?.status === 404;
  const readFailed = !!beoRead.error && !notYours;

  const print = () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/pdf`, "_blank");
  // SCRUM-1098 (F3, V3): the Kitchen sheet, large type for the pass, from the Staff BEO's kitchen builder.
  const printKitchen = () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/kitchen-pdf`, "_blank");
  const download = async () => {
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
  // The More menu of story B (MINIMAL_BRIEF.md 2.7): what works on a read-only record. AI Fill and
  // "Open the chat" come with story G, Rename, Change park and Archive with C; the kitchen sheet is
  // F's (SCRUM-1098), first of its group as the brief orders it. "Open in POS" is left out (D35). A
  // phone's More (boards/C-Phone) holds the Day-of view and the PDF: the older form changes menus
  // and money, which a phone does not (D3).
  const moreItems: MoreItem[] = !beo
    ? []
    : phone
      ? [
          { id: "day-of", label: "Day-of view", group: 2, onSelect: () => setDayOf(true) },
          { id: "download", label: "Download PDF", group: 2, onSelect: () => void download() },
        ]
      : [
          ...(canEdit ? [{ id: "older-form", label: "Edit in the older BEO form", group: 1, onSelect: () => setOlderForm({ autoFill: null }) }] : []),
          { id: "kitchen-sheet", label: "Print the kitchen sheet", group: 2, onSelect: printKitchen },
          { id: "download", label: "Download PDF", group: 2, onSelect: () => void download() },
          { id: "day-of", label: "Day-of view", group: 2, onSelect: () => setDayOf(true) },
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
                {toastWords ? <div role="status" className="br-toast">{toastWords}</div> : null}
                {OpenWindow ? <OpenWindow key={openWindow} onClose={closeWindow} focus={windowFocus} /> : null}
              </RecordContext.Provider>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <LeaveQuestion open={asking} saving={saving} onStay={() => setAsking(false)} onDiscard={discardAndClose} onSave={() => void saveAndClose()} />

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
