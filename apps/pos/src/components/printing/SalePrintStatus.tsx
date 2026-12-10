import { useCallback, useEffect, useRef, useState } from 'react';
import { Printer, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ApiError, NetworkError } from '@/api/client';
import { newActionId, reprintSale, type ApiSalePrintJob } from '@/api/history';
import { printApi, type ApiPanelJob, type ApiPanelPrinter } from '@/api/platform';
import { useOperator } from '@/auth/OperatorContext';
import { JOB_STATE_LABEL, ROLES_OF_REPRINT, jobStateOf, type JobState } from '@/lib/printingState';
import {
  PRINT_AGAIN_LABEL,
  reprintFlash,
  reprintNoteWords,
  salePrintCounts,
  salePrintGroups,
  salePrintWaiting,
  type SalePrintGroupKind,
  type SubjectJobLike,
} from '@/lib/salePrintStatus';
import { printAgainRefusal } from '@/lib/printAgainRefusal';
import { useReprintGuard } from './ReprintGuard';

/**
 * SCRUM-1208 — THE PAYMENT CONFIRMATION'S PRINTING ROWS.
 *
 * For each kind of paper the sale sent to a printer — child bands, adult
 * bands, the receipt — its honest state (Waiting, Sent not confirmed, Printed,
 * Not printed), read from the station's printing read the Printing panel uses
 * and read again every few seconds while anything is still waiting (SCRUM-1231:
 * a band the box reported printed reads Printed; the reading stops when
 * nothing waits, when the till locks, and when the screen closes). Under each,
 * "Bands did not come out? Print again" (or the receipt's), which reprints that
 * kind for this sale through the sale's own reprint, asking first where the
 * reprint window would (`useReprintGuard`).
 */
export const SALE_PRINT_POLL_MS = 4_000;

const TONE: Record<JobState, string> = {
  waiting: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
  sent_unconfirmed: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  printed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  not_printed: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

/** Whether a failed press is settled (a refusal in words) or may have reached the platform. */
const settled = (err: unknown) => err instanceof ApiError && err.status < 500 && err.code !== 'IDEMPOTENCY_IN_FLIGHT';

export interface SalePrintStatusProps {
  saleId: string;
  /** The station this till is at; without one, the sale's own read is shown and not read again. */
  stationId: string | null;
  /** `pos:print:reprint`: without it the rows show and the buttons do not. */
  mayReprint: boolean;
  kidBandIds: readonly string[];
  adultBandIds: readonly string[];
  /** The sale's own print jobs, from its read: the ids this sale made, and the fallback without a station. */
  saleJobs: readonly ApiSalePrintJob[];
}

export function SalePrintStatus({ saleId, stationId, mayReprint, kidBandIds, adultBandIds, saleJobs }: SalePrintStatusProps) {
  const [printers, setPrinters] = useState<ApiPanelPrinter[]>([]);
  const [stationJobs, setStationJobs] = useState<ApiPanelJob[] | null>(null);
  /** The jobs this screen's own reprints made, until the station's read lists them. */
  const [madeHere, setMadeHere] = useState<ApiSalePrintJob[]>([]);
  const [busy, setBusy] = useState<SalePrintGroupKind | null>(null);
  /**
   * The answer to the last Print again. SCRUM-1231: a sent one names the jobs
   * it handed to a printer, and its words follow them ("Printed again.").
   */
  const [note, setNote] = useState<{ text: string; bad: boolean; jobIds?: string[]; notes?: string[] } | null>(null);
  const { locked } = useOperator();
  /** One key per kind until a press has a definite answer: a lost answer is the same reprint again. */
  const keys = useRef(new Map<SalePrintGroupKind, string>());
  const { guard, dialog } = useReprintGuard(stationId);
  /**
   * Walk 2, X8 — the answer to Print again is drawn under the last row, which
   * on an iPad held sideways is below the confirmation's fold: it is scrolled
   * into view as it appears (`nearest`: not moved when already on screen).
   */
  const noteRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (note) noteRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [note]);

  const read = useCallback(async () => {
    if (!stationId) return;
    try {
      const answer = await printApi.stationPrinting(stationId);
      setPrinters(answer.printers);
      setStationJobs(answer.jobs);
    } catch {
      // The rows keep what they last showed; the link banner reports the platform.
    }
  }, [stationId]);

  useEffect(() => {
    setPrinters([]);
    setStationJobs(null);
    setMadeHere([]);
    setNote(null);
    keys.current.clear();
    void read();
  }, [saleId, read]);

  // The station's read, with the sale's own jobs it does not list (older, or another station's).
  const fromStation = new Set((stationJobs ?? []).map((j) => j.id));
  const ownJobs = [...saleJobs, ...madeHere];
  const jobs: SubjectJobLike[] = [...(stationJobs ?? []), ...ownJobs.filter((j) => !fromStation.has(j.id))];
  const groups = salePrintGroups({
    saleId,
    kidBandIds,
    adultBandIds,
    knownJobIds: new Set(ownJobs.map((j) => j.id)),
    jobs,
    printers,
  });
  const waiting = salePrintWaiting(groups);

  // SCRUM-1231 — a locked till keeps this screen under the lock: it does not read while locked.
  useEffect(() => {
    if (!waiting || !stationId || locked) return;
    const timer = setInterval(() => void read(), SALE_PRINT_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, stationId, locked, read]);

  const printAgain = (kind: SalePrintGroupKind) =>
    guard(ROLES_OF_REPRINT[kind], () => {
      const key = keys.current.get(kind) ?? newActionId();
      keys.current.set(kind, key);
      setBusy(kind);
      setNote(null);
      void reprintSale(saleId, kind, key)
        .then((answer) => {
          keys.current.delete(kind);
          setMadeHere((prev) => [...prev, ...answer.jobs]);
          // SCRUM-1210 — "sent" only for paper a printer was handed: a job skipped for want of a printer is not one.
          const flash = reprintFlash([answer]);
          // SCRUM-1231 — "Sent to the printer again." while it waits, "Printed again." once it has.
          const sentIds = answer.jobs.filter((j) => jobStateOf(j).state !== 'not_printed').map((j) => j.id);
          setNote(
            flash.tone === 'ok'
              ? { text: reprintNoteWords([], [], [], answer.notes), bad: false, jobIds: sentIds, notes: [...answer.notes] }
              : { text: flash.text, bad: true },
          );
        })
        .catch((err: unknown) => {
          if (settled(err)) keys.current.delete(kind);
          setNote({
            text:
              err instanceof NetworkError
                ? 'No connection to the platform, so nothing was sent to the printer. Press again to try.'
                : printAgainRefusal(err, 'It could not be sent again.'),
            bad: true,
          });
        })
        .finally(() => {
          setBusy(null);
          void read();
        });
    });

  if (groups.length === 0) return null;
  const noteText =
    note && !note.bad && note.jobIds ? reprintNoteWords(note.jobIds, jobs, printers, note.notes ?? []) : note?.text;

  return (
    <div className="bg-background border rounded-xl p-4 shrink-0 space-y-3" data-testid="sale-print-status">
      <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
        <Printer className="w-4 h-4" />
        Printing
      </div>
      {groups.map((group) => {
        const counts = salePrintCounts(group);
        return (
          <div key={group.kind} className="space-y-1.5" data-testid={`sale-print-${group.kind}`}>
            <div className="flex items-center gap-2 text-sm">
              <span className="font-medium min-w-0 flex-1 truncate">
                {group.label}
                {group.items > 1 ? ` ×${group.items}` : ''}
              </span>
              <span
                className={`shrink-0 rounded border px-2 py-0.5 text-xs font-semibold ${TONE[group.state]}`}
                data-testid="sale-print-state"
                title={group.view.text}
              >
                {JOB_STATE_LABEL[group.state]}
              </span>
            </div>
            {(group.view.reason || counts) && (
              <div className="text-xs text-muted-foreground" data-testid="sale-print-reason">
                {[group.view.reason, counts].filter(Boolean).join(' · ')}
              </div>
            )}
            {mayReprint && (
              <Button
                size="sm"
                variant="outline"
                // SCRUM-1208 — a finger's height on the counter's iPad minis (under 1280 wide).
                className="w-full gap-2 max-xl:h-10"
                disabled={busy !== null}
                onClick={() => void printAgain(group.kind)}
                data-testid={`sale-print-again-${group.kind}`}
              >
                <RotateCcw className="w-4 h-4" />
                {PRINT_AGAIN_LABEL[group.kind]}
              </Button>
            )}
          </div>
        );
      })}
      {note && (
        <p
          ref={noteRef}
          className={`text-sm rounded-md border px-3 py-2 ${
            note.bad ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-emerald-500/30 bg-emerald-500/10'
          }`}
          data-testid="sale-print-note"
        >
          {noteText}
        </p>
      )}
      {dialog}
    </div>
  );
}
