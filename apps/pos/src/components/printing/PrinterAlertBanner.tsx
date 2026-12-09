import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useStation } from '@/station/StationContext';
import { printApi, type ApiStationPrinter } from '@/api/platform';
import { printerFaultOf, type PrinterFault } from '@/lib/printingState';
import { openPrinting } from '@/lib/openPrinting';

/**
 * SCRUM-1208 — THE PRINTER ALERT ON THE TILL.
 *
 * The header's printer light is a chip a person can miss while serving. A
 * band printer that had lost the band's black mark swallowed a sale's bands
 * and a reprint with nothing on the till's screen saying so. This strip sits
 * under the header on every screen of the till, as the link and low-stock
 * strips do: which printer, what is wrong in plain words, and what to check at
 * the machine. It reads the same report the header's light reads (the box's
 * heartbeat, through the platform) and goes away by itself on the read after
 * the printer reports ready again.
 */
const POLL_MS = 20_000;

export function PrinterAlertBanner() {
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
        // Silent, as the header's light is: the link strip already says the
        // platform cannot be reached.
      }
    };
    void read();
    const timer = setInterval(() => void read(), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [stationId]);

  const faults = (printers ?? [])
    .map((p) => ({ printer: p, fault: printerFaultOf(p) }))
    .filter((f): f is { printer: ApiStationPrinter; fault: PrinterFault } => f.fault !== null);
  if (faults.length === 0) return null;

  return (
    <div
      role="alert"
      data-testid="printer-alert"
      className="shrink-0 flex items-start gap-3 px-6 py-2 text-sm border-b bg-destructive/15 text-destructive dark:text-red-300 border-destructive/30"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {faults.map(({ printer, fault }) => (
          <div key={printer.deviceId} className="min-w-0">
            <span className="font-semibold">
              {printer.label}: {fault.problem}
              {printer.queued > 0 ? ` · ${printer.queued} waiting` : ''}
            </span>
            <span className="font-normal opacity-90"> — {fault.check}</span>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={openPrinting}
        className="shrink-0 rounded-md border border-current/30 px-3 h-8 text-sm font-semibold hover:bg-destructive/10"
      >
        Open printing
      </button>
    </div>
  );
}
