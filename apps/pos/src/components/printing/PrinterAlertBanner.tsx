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
 * and a reprint with nothing on the till's screen saying so. This alert says
 * which printer, what is wrong in plain words, and what to check at the
 * machine. It reads the box's heartbeat, through the platform, and goes away
 * by itself on the read after the printer reports ready again.
 *
 * SCRUM-1213 — it is a card in the Settings window's "Needs attention"
 * section, and each printer in a fault adds one to the red count on the
 * Settings button. The till's top row reads the printers once
 * (`useStationPrinters`) for the count and hands the same answer to this card.
 */
const POLL_MS = 20_000;

/** This station's printers as the box last reported them; null until read. `enabled` false reads nothing. */
export function useStationPrinters(enabled = true): ApiStationPrinter[] | null {
  const { station } = useStation();
  const stationId = enabled ? (station?.stationId ?? null) : null;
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
        // Silent, as the header's light was: the link card already says the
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

  return printers;
}

export interface PrinterFaultRow {
  printer: ApiStationPrinter;
  fault: PrinterFault;
}

/** Each printer that needs attention, with what is wrong and what to check. */
export function printerFaults(printers: ApiStationPrinter[] | null): PrinterFaultRow[] {
  return (printers ?? [])
    .map((p) => ({ printer: p, fault: printerFaultOf(p) }))
    .filter((f): f is PrinterFaultRow => f.fault !== null);
}

export function PrinterAlertBanner({
  printers,
  onOpenPrinting = openPrinting,
}: {
  /** The top row's read; left out, the card reads the printers itself. */
  printers?: ApiStationPrinter[] | null;
  /** Opens the Printing panel; the Settings window closes itself first. */
  onOpenPrinting?: () => void;
} = {}) {
  const own = useStationPrinters(printers === undefined);
  const faults = printerFaults(printers === undefined ? own : printers);
  if (faults.length === 0) return null;

  return (
    <div
      role="alert"
      data-testid="printer-alert"
      className="flex items-start gap-3 rounded-xl border px-4 py-3 text-sm bg-destructive/15 text-destructive dark:text-red-300 border-destructive/30"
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
        onClick={onOpenPrinting}
        className="shrink-0 rounded-md border border-current/30 px-3 h-11 text-sm font-semibold hover:bg-destructive/10"
      >
        Open printing
      </button>
    </div>
  );
}
