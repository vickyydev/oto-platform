import { useCallback, useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useStation } from '@/station/StationContext';
import { useOperator } from '@/auth/OperatorContext';
import { printApi, type ApiPanelJob, type ApiPanelPrinter } from '@/api/platform';
import { printJobLabel } from '@/lib/refundReceiptPrint';
import { isBandPrinter, jobStateOf, printerFaultOf, type JobState } from '@/lib/printingState';
import { OPEN_PRINTING_EVENT } from '@/lib/openPrinting';
import { printAgainRefusal } from '@/lib/printAgainRefusal';
import { useReprintGuard } from './ReprintGuard';

/**
 * SCRUM-1208 — THE TILL'S PRINTING PANEL.
 *
 * Opened from the printer alert and from the header's printer button: each
 * printer of this station with its state in words, and its jobs of the last
 * hour with theirs — Waiting, Sent not confirmed, Printed, Not printed. Two
 * actions, both behind the reprint permission: "Print again" for one job
 * (which asks first, as History's reprint does), and "Clear waiting jobs" for
 * a printer, which clears only what the box has not taken yet. A job the box
 * already holds on a printer in a fault cannot be withdrawn from the till —
 * the box has no way to be told — and the panel says so.
 */
const POLL_MS = 5_000;

const TONE: Record<JobState, string> = {
  waiting: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
  sent_unconfirmed: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
  printed: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  not_printed: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30',
};

function printerStateWords(p: ApiPanelPrinter): { text: string; bad: boolean } {
  const fault = printerFaultOf(p);
  if (fault) return { text: fault.problem, bad: true };
  if (p.reachability === 'unknown' && p.paperStatus === 'unknown') return { text: 'Not checked yet', bad: false };
  // SCRUM-1231 — a band the box reported printed reads Printed; what a band
  // printer cannot tell is said here, on its own line, not on every band.
  if (!p.confirms) {
    return isBandPrinter(p)
      ? { text: 'Ready — cannot tell if the roll is empty or the cover is open', bad: false }
      : { text: 'Ready — does not confirm what it prints', bad: false };
  }
  if (p.paperStatus === 'low') return { text: 'Ready — paper low', bad: false };
  return { text: 'Ready', bad: false };
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function PrintingPanel() {
  const { station } = useStation();
  const stationId = station?.stationId ?? null;
  const { can, locked } = useOperator();
  const mayReprint = can('pos:print:reprint');
  const [open, setOpen] = useState(false);
  const [printers, setPrinters] = useState<ApiPanelPrinter[]>([]);
  const [jobs, setJobs] = useState<ApiPanelJob[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const { guard, dialog } = useReprintGuard(stationId);

  useEffect(() => {
    const show = () => {
      setNote(null);
      setConfirmClear(null);
      setOpen(true);
    };
    window.addEventListener(OPEN_PRINTING_EVENT, show);
    return () => window.removeEventListener(OPEN_PRINTING_EVENT, show);
  }, []);

  const read = useCallback(async () => {
    if (!stationId) return;
    try {
      const answer = await printApi.stationPrinting(stationId);
      setPrinters(answer.printers);
      setJobs(answer.jobs);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'The printers could not be read.');
    }
  }, [stationId]);

  // Read while open, every few seconds, so Waiting turns to what the box
  // reported by itself; SCRUM-1231: not while the till is locked.
  useEffect(() => {
    if (!open || locked) return;
    void read();
    const timer = setInterval(() => void read(), POLL_MS);
    return () => clearInterval(timer);
  }, [open, locked, read]);

  const clear = async (p: ApiPanelPrinter) => {
    if (!stationId) return;
    setBusy(true);
    setNote(null);
    try {
      const { cleared, heldByBox } = await printApi.clearWaiting(stationId, p.deviceId);
      const parts = [
        cleared.length > 0
          ? `Cleared ${cleared.length} job${cleared.length === 1 ? '' : 's'} that had not been sent.`
          : 'Nothing could be cleared — no job was still waiting to be sent.',
      ];
      if (heldByBox > 0) {
        parts.push(
          `${heldByBox} job${heldByBox === 1 ? ' is' : 's are'} already at the box and cannot be cleared from the till: ${
            heldByBox === 1 ? 'it' : 'they'
          } will print if ${p.label} is ready again within about ten minutes of being sent; after that the box stops trying and ${
            heldByBox === 1 ? 'it shows' : 'they show'
          } as Not printed.`,
        );
      }
      setNote({ text: parts.join(' '), bad: false });
    } catch (err) {
      setNote({ text: err instanceof Error ? err.message : 'The jobs could not be cleared.', bad: true });
    } finally {
      setBusy(false);
      setConfirmClear(null);
      void read();
    }
  };

  const printAgain = (job: ApiPanelJob, p: ApiPanelPrinter) =>
    guard([p.role], () => {
      setBusy(true);
      setNote(null);
      void printApi
        .reprintJob(job.id, 'Printed again from the Printing panel')
        .then(() => setNote({ text: `${printJobLabel(job)} sent to ${p.label} again.`, bad: false }))
        .catch((err: unknown) =>
          setNote({ text: printAgainRefusal(err, 'It could not be sent again.'), bad: true }),
        )
        .finally(() => {
          setBusy(false);
          void read();
        });
    });

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="printing-panel">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-primary" />
              Printing
            </DialogTitle>
            <DialogDescription>
              This station’s printers and what happened to its prints in the last hour.
            </DialogDescription>
          </DialogHeader>

          {!stationId && <p className="text-sm text-muted-foreground">Pick a station first.</p>}
          {loadError && <p className="text-sm text-destructive">{loadError}</p>}
          {note && (
            <p
              className={`text-sm rounded-md border px-3 py-2 ${
                note.bad ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-emerald-500/30 bg-emerald-500/10'
              }`}
            >
              {note.text}
            </p>
          )}

          <div className="space-y-4">
            {stationId && printers.length === 0 && !loadError && (
              <p className="text-sm text-muted-foreground">No printers are assigned to this station.</p>
            )}
            {printers.map((p) => {
              const state = printerStateWords(p);
              const fault = printerFaultOf(p);
              const mine = jobs.filter((j) => j.deviceId === p.deviceId);
              const views = mine.map((j) => ({ job: j, view: jobStateOf(j, p) }));
              const waiting = views.filter((v) => v.view.state === 'waiting').length;
              return (
                <div key={p.deviceId} className="rounded-lg border p-3 space-y-2" data-testid="printing-printer">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{p.label}</div>
                      <div
                        className={`inline-block mt-1 rounded px-2 py-0.5 text-xs font-semibold border ${
                          state.bad
                            ? 'bg-destructive/10 text-destructive border-destructive/30'
                            : 'bg-muted text-muted-foreground border-transparent'
                        }`}
                      >
                        {state.text}
                      </div>
                      {fault && <div className="text-xs text-muted-foreground mt-1">{fault.check}</div>}
                    </div>
                    {mayReprint && waiting > 0 && confirmClear !== p.deviceId && (
                      <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmClear(p.deviceId)}>
                        Clear waiting jobs
                      </Button>
                    )}
                  </div>

                  {confirmClear === p.deviceId && (
                    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm space-y-2">
                      <div>
                        Clear the {waiting} waiting job{waiting === 1 ? '' : 's'} on {p.label}? Only jobs not yet
                        sent to the box are cleared; a job the box already holds cannot be cleared from the till and
                        will still print if the printer is ready again soon.
                      </div>
                      <div className="flex gap-2 justify-end">
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmClear(null)}>
                          Cancel
                        </Button>
                        <Button size="sm" variant="destructive" disabled={busy} onClick={() => void clear(p)}>
                          Clear waiting jobs
                        </Button>
                      </div>
                    </div>
                  )}

                  {views.length === 0 ? (
                    <div className="text-xs text-muted-foreground">Nothing printed here in the last hour.</div>
                  ) : (
                    <div className="space-y-1">
                      {views.map(({ job, view }) => (
                        <div key={job.id} className="flex items-center gap-2 text-sm" data-testid="printing-job">
                          <span className="text-xs text-muted-foreground w-12 shrink-0">{time(job.queuedAt)}</span>
                          <span className="min-w-0 truncate flex-1">
                            {printJobLabel(job)}
                            {job.reprintOf ? ' (copy)' : ''}
                          </span>
                          <span className={`shrink-0 rounded border px-2 py-0.5 text-xs font-semibold ${TONE[view.state]}`} title={view.text}>
                            {view.label}
                          </span>
                          <span className="hidden md:inline text-xs text-muted-foreground max-w-[220px] truncate" title={view.reason}>
                            {view.reason}
                          </span>
                          {mayReprint && view.state !== 'waiting' && (
                            <Button size="sm" variant="ghost" className="h-7 px-2" disabled={busy} onClick={() => void printAgain(job, p)}>
                              Print again
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
      {dialog}
    </>
  );
}
