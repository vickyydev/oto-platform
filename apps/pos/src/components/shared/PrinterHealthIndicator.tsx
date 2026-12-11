import { useEffect, useState } from 'react';
import { Printer, AlertTriangle } from 'lucide-react';
import { useStation } from '@/station/StationContext';
import { printApi, type ApiStationPrinter } from '@/api/platform';

/**
 * The red indicator in the station header (S2-06).
 *
 * PROJECT_CONTEXT §7.3 asks for it in so many words: "the station screen shows
 * a red indicator before staff notice a missing receipt". So this is not a
 * status page — it is the smallest thing that catches somebody's eye while
 * they are doing something else, and it is silent when every printer is well.
 *
 * **It reads the platform, not the box.** The box pings its printers on every
 * heartbeat and reports what they said; this reads the device rows that
 * heartbeat updated. Asking the box directly would look fresher and would show
 * nothing at all in the case that matters most — the box being unreachable —
 * because the thing that cannot answer is the thing being asked. The cost is
 * staleness: up to one heartbeat interval before the platform knows, plus up
 * to one poll below before this does.
 */
const POLL_MS = 30_000;

type Severity = 'ok' | 'warn' | 'bad';

/**
 * Faults that stop paper until a person goes to the machine, in the words
 * somebody at the counter would use.
 *
 * `reachability` and `paperStatus` are the two states the device row carries
 * in a column of their own; everything else the printer can be wrong about
 * arrives as `lastError`, the code of the last thing that stopped a job.
 * Without this list a cover left open after a paper change read as "1 job
 * waiting" and never said why — which is a staff member watching a queue grow
 * while the fix is under their hand.
 *
 * **What this does not cover.** `lastError` is set by a job that tried and was
 * refused, and it is re-set on every retry, so it holds for as long as a job
 * waits behind the fault and clears on the heartbeat after the fault is fixed.
 * A printer sitting idle with its cover open has nothing queued behind it and
 * reports nothing here: the box knows, but the heartbeat's device report
 * carries reachability, paper and the last error and no cover flag. So this is
 * honest about a fault that is holding paper up, which is when it matters, and
 * silent about one that is not yet.
 */
const BLOCKING_ERRORS: Record<string, string> = {
  PRINTER_COVER_OPEN: 'cover open',
  PRINTER_HEAD_OPEN: 'head open',
  PRINTER_PAPER_JAM: 'paper jam',
  PRINTER_PAPER_OUT: 'out of paper',
  PRINTER_OFFLINE: 'switched off-line',
  PRINTER_UNREACHABLE: 'not answering',
  // The box's two silences (SCRUM-429, SCRUM-431): a slip taken but never
  // confirmed, and a printer that answered once and has stopped answering.
  PRINTER_SILENT_AFTER_JOB: 'did not confirm the last print',
  PRINTER_SILENT_BEFORE_JOB: 'stopped answering',
  PRINTER_POWER_CYCLE: 'switch the printer off and on',
  // SCRUM-1208 — a network band printer silent to the box's question.
  PRINTER_NOT_ANSWERING: 'not answering — check the bands, cover and light',
  // SCRUM-899 — saved without the address the box prints to, so every job
  // for it is skipped; fixed in the Console, not at the machine.
  DEVICE_NO_ADDRESS: 'no address set',
};

/**
 * The sentence for one printer that cannot print, or null if it can.
 *
 * The empty string is checked here, at the reading end, rather than trusted to
 * the writing one: `device.last_error` is nullable free text, the route hands
 * it over as `z.string().nullable()` and the box's own report schema is
 * `z.string().max(200).optional()` with no minimum, so `''` is admissible the
 * whole way down however careful today's box happens to be. Written as
 * `(p.lastError && BLOCKING_ERRORS[p.lastError]) ?? null` it let one through —
 * `'' ?? null` is `''`, which is not null — and the header went red saying
 * "Receipt Printer 1: " with no reason after the colon.
 */
function faultOf(p: ApiStationPrinter): string | null {
  if (p.paperStatus === 'out') return 'out of paper';
  if (p.reachability === 'unreachable') return 'not answering';
  if (!p.lastError) return null;
  return BLOCKING_ERRORS[p.lastError] ?? null;
}

function severityOf(printers: ApiStationPrinter[]): Severity {
  if (printers.some((p) => faultOf(p) !== null)) return 'bad';
  if (printers.some((p) => p.paperStatus === 'low' || p.queued > 0)) return 'warn';
  return 'ok';
}

function describe(printers: ApiStationPrinter[]): string {
  const bad = printers
    .map((p) => ({ label: p.label, fault: faultOf(p), queued: p.queued }))
    .filter((p): p is { label: string; fault: string; queued: number } => p.fault !== null);
  if (bad.length > 0) {
    // The count goes with the fault rather than on its own, so the header says
    // why the queue is not moving instead of only that it is not.
    return bad
      .map((p) => `${p.label}: ${p.fault}${p.queued > 0 ? ` · ${p.queued} waiting` : ''}`)
      .join(' · ');
  }
  const low = printers.filter((p) => p.paperStatus === 'low');
  const waiting = printers.filter((p) => p.queued > 0);
  const parts: string[] = [];
  if (low.length > 0) parts.push(`${low.map((p) => p.label).join(', ')}: paper low`);
  if (waiting.length > 0) {
    const n = waiting.reduce((sum, p) => sum + p.queued, 0);
    parts.push(`${n} job${n === 1 ? '' : 's'} waiting`);
  }
  return parts.join(' · ');
}

export function PrinterHealthIndicator() {
  const { station } = useStation();
  const stationId = station?.stationId ?? null;
  const [printers, setPrinters] = useState<ApiStationPrinter[] | null>(null);

  useEffect(() => {
    if (!stationId) {
      setPrinters(null);
      return;
    }
    let live = true;
    const read = async (): Promise<void> => {
      try {
        const { printers: rows } = await printApi.stationPrinters(stationId);
        if (live) setPrinters(rows);
      } catch {
        /**
         * Deliberately silent. A till that cannot reach the platform already
         * says so in the link banner above this, and a second red thing saying
         * the same in different words is how a header stops being read.
         */
      }
    };
    void read();
    const timer = setInterval(() => void read(), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [stationId]);

  // Nothing to say: no station picked, nothing loaded yet, no printers on it,
  // or every printer well. The header stays as it was.
  if (!printers || printers.length === 0) return null;
  const severity = severityOf(printers);
  if (severity === 'ok') return null;

  const detail = describe(printers);
  return (
    <span
      role="status"
      title={detail}
      aria-label={`Printers: ${detail}`}
      /* `min-w-0` and NOT `shrink-0`. The header is one flex row: nav on the
         left, these indicators on the right. A chip that refuses to shrink
         takes its width out of the nav instead, and a reviewer caught the
         result — with a fault showing, the Check-in tab's label wrapped and
         was clipped to "Che". A cut navigation tab is a worse thing to show a
         person than a cut fault message, and the message is built so the cut
         falls in the right place: "Receipt Printer 1: cover open · 1 waiting"
         loses the count first and keeps the name of the fault. The whole
         sentence stays in the tooltip and the aria-label either way.
         Since SCRUM-505 the header's clusters keep their content width and
         the tabs have a floor of their own: a fault too long for the row now
         moves the actions onto a row of their own instead (`StationHeader`),
         so this chip is drawn whole up to its 220px. */
      className={`min-w-0 inline-flex items-center gap-1.5 rounded-md px-2 h-9 text-sm font-semibold ${
        severity === 'bad'
          ? 'bg-destructive/15 text-destructive'
          : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
      }`}
    >
      {severity === 'bad' ? (
        <AlertTriangle className="w-4 h-4 shrink-0" />
      ) : (
        <Printer className="w-4 h-4 shrink-0" />
      )}
      <span className="hidden xl:inline max-w-[220px] truncate font-normal">{detail}</span>
      <span className="xl:hidden">Printer</span>
    </span>
  );
}
