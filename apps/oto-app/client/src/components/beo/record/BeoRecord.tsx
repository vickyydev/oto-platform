import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { queryClient } from "@/lib/queryClient";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BeoEventEditor } from "../beo-event-editor";
import { BeoDayOfView } from "../beo-day-of-view";
import { TILL_BILLING_LIVE_MS, depositRequestKey, tillBillingQueryOptions } from "../beo-till-billing";
import type { TillBillingReading } from "@shared/tillBilling";
import type { PartyDepositReading } from "@shared/partyDeposit";
import { BEO_RECORD_CSS } from "./recordStyles";
import { RecordHeader, type MoreItem } from "./RecordHeader";
import { SummaryBar } from "./SummaryBar";
import { PartList } from "./PartList";
import { LeaveQuestion } from "./LeaveQuestion";
import { RecordPane } from "./panes";
import {
  attentionOf,
  firstPartOf,
  headerOf,
  markersOf,
  summaryOf,
  type ActivityRead,
  type BeoRead,
  type RecordPart,
  type RecordReads,
} from "./recordModel";
import { RecordContext, beoActivitiesKey, beoRecordReadKey, eventStatusesKey, type RecordContextValue, type RecordDraft } from "./RecordContext";

/**
 * SCRUM-1094 (BEO redesign story B, B1 to B3; BUILD_PLAN.md 4.1 to 4.3, MINIMAL_BRIEF.md 2.6 to
 * 2.9 and 3.C; boards/C-Overview.dc.html): THE BEO RECORD.
 *
 * A full-screen page over the Events calendar (16 px in from each edge over the dimmed calendar,
 * which keeps its month, park filter and search underneath). The five key facts on top; the
 * parts on the left with one marker each; the chosen part read-only on the right. Nothing is
 * edited on the record itself: each part's "Edit" opens today's side-sheet editor in story B
 * (R9), and story C's one-Save windows from then on.
 *
 * Mounted by the Events page only while the park's `beo_record_view` switch is on
 * (shared/beoRecordView.ts); off, the page opens the side sheet exactly as before.
 */

/** Why the BEO could not be read. */
class BeoReadError extends Error {
  constructor(readonly status: number) {
    super(status === 404 ? "This party is not available to you" : "The BEO could not be read");
  }
}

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

  const beoRead = useQuery<BeoRead & Record<string, unknown>, BeoReadError>({
    queryKey: beoRecordReadKey(eventId),
    queryFn: async () => {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}/beo`, { credentials: "include" });
      if (!res.ok) throw new BeoReadError(res.status === 403 ? 404 : res.status);
      return res.json();
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
  });
  // The POS's money and the deposit request are read live, as every BEO screen reads them
  // (beo-till-billing.tsx): afresh on opening, when the window comes back, once a minute. Only
  // for a party this person may open.
  const readable = beoRead.isSuccess;
  const till = useQuery<TillBillingReading>({ ...tillBillingQueryOptions(eventId), enabled: readable });
  const deposit = useQuery<PartyDepositReading>({
    queryKey: depositRequestKey(eventId),
    enabled: readable,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: TILL_BILLING_LIVE_MS,
  });
  const activities = useQuery<ActivityRead[]>({ queryKey: beoActivitiesKey(eventId), enabled: readable, staleTime: 0, refetchOnMount: "always", retry: false });
  const statuses = useQuery<{ value: string; name: string }[]>({ queryKey: eventStatusesKey, enabled: readable, retry: false });

  // ─── The clock, so "Saved 15:42" turns into "Saved 22 Nov, 15:42" past midnight ───
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const beo = beoRead.data ?? null;
  const reads: RecordReads | null = useMemo(
    () =>
      beo
        ? {
            beo,
            till: till.data ?? null,
            deposit: deposit.data ?? null,
            statuses: statuses.data ?? null,
            activities: Array.isArray(activities.data) ? activities.data : null,
            now,
          }
        : null,
    [beo, till.data, deposit.data, statuses.data, activities.data, now],
  );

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
    if (part === null && markers && beoRead.isSuccess && (activities.isFetched || activities.isError)) setPart(firstPartOf(markers));
  }, [part, markers, beoRead.isSuccess, activities.isFetched, activities.isError]);
  const shown: RecordPart = part ?? "event";

  // ─── A short line at the foot ───
  const [toastWords, setToastWords] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const toast = useCallback((words: string) => {
    setToastWords(words);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastWords(null), 4000);
  }, []);
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  // ─── Today's side-sheet editor and Day-of view, over the record (R9) ───
  // The inbox's AI Fill is asked once: taken here as the record opens, so a later record never runs it again.
  const [olderForm, setOlderForm] = useState<{ autoFill: "inbox" | null } | null>(autoFill ? { autoFill } : null);
  const [dayOf, setDayOf] = useState(false);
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

  const edit = useCallback(
    (_part: RecordPart) => {
      if (!canEdit) return;
      // Story B: today's editor, over the record. Story C opens the part's own window here.
      setOlderForm({ autoFill: null });
    },
    [canEdit],
  );

  const context: RecordContextValue | null = useMemo(
    () =>
      beo && reads
        ? { eventId, beo, reads, attention: attentionOf(reads), canEdit, edit, goTo: setPart, setDraft, refresh, toast }
        : null,
    [eventId, beo, reads, canEdit, edit, setDraft, refresh, toast],
  );

  const words = reads ? headerOf(reads) : null;
  const cells = reads ? summaryOf(reads) : null;
  const notYours = beoRead.error?.status === 404;
  const readFailed = !!beoRead.error && !notYours;

  const print = () => window.open(`/api/events/${encodeURIComponent(eventId)}/beo/pdf`, "_blank");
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
  // "Open the chat" come with story G, the kitchen sheet with F, Rename, Change park and Archive
  // with C. "Open in POS" is left out (D35).
  const moreItems: MoreItem[] = beo
    ? [
        ...(canEdit ? [{ id: "older-form", label: "Edit in the older BEO form", group: 1, onSelect: () => setOlderForm({ autoFill: null }) }] : []),
        { id: "download", label: "Download PDF", group: 2, onSelect: () => void download() },
        { id: "day-of", label: "Day-of view", group: 2, onSelect: () => setDayOf(true) },
      ]
    : [];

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
                <RecordHeader words={words} dirty={dirty} moreItems={moreItems} onPrint={print} onClose={requestClose} />
                <SummaryBar cells={cells} onGo={setPart} />
                <div className="br-body-row">
                  <PartList current={shown} markers={markers} onGo={setPart} />
                  <div className="br-pane">
                    <RecordPane part={shown} panes={panes} />
                  </div>
                </div>
                {toastWords ? <div role="status" className="br-toast">{toastWords}</div> : null}
              </RecordContext.Provider>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <LeaveQuestion open={asking} saving={saving} onStay={() => setAsking(false)} onDiscard={discardAndClose} onSave={() => void saveAndClose()} />

      {/* R9: today's side-sheet editor, reachable from the record until story C replaces it. */}
      <Sheet open={olderForm !== null} onOpenChange={(open) => { if (!open) setOlderForm(null); }}>
        <SheetContent side="right" className="w-full sm:max-w-2xl p-0 overflow-hidden" data-testid="beo-record-older-form">
          <SheetTitle className="sr-only">BEO editor</SheetTitle>
          <SheetDescription className="sr-only">The party's Banquet Event Order, to read and change.</SheetDescription>
          {olderForm ? (
            <BeoEventEditor
              eventId={eventId}
              autoFill={olderForm.autoFill}
              onAutoFillTaken={() => setOlderForm((was) => (was ? { autoFill: null } : was))}
              onClose={() => setOlderForm(null)}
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
