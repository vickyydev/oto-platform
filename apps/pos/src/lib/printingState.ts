import { PRINTED_ON_BOX, type PrintKind, type SaleReprintKind } from '@oto/shared';

/**
 * SCRUM-1208 — WHAT A PRINTER AND A PRINT JOB ARE DOING, IN WORDS.
 *
 * A kids' band printer that had lost the band's black mark printed nothing,
 * the box reported every band printed, and the till said "Sent 1 item to the
 * printer". These are the rules the till's printer banner, its Printing panel
 * and its reprint window share, kept here with no React in them so a test can
 * read every case.
 *
 * Everything is read from what the box reports through the platform: the
 * device's reachability, paper and last error, the job's own status and error
 * code, whether the box has taken the job (`dispatch`), and whether the
 * printer confirms what it prints (`confirms`, `GET /stations/:id/printing`).
 */

/** The slice of a printer these rules read. `family` and `confirms` are absent on the header's older read. */
export interface PrinterLike {
  deviceId: string;
  label: string;
  role: string;
  reachability: string;
  paperStatus: string;
  lastError: string | null;
  queued?: number;
  family?: 'band' | 'receipt';
  confirms?: boolean;
}

/** The slice of a print job these rules read. `dispatch` is absent on a sale's own read. */
export interface PrintJobLike {
  id: string;
  deviceId: string | null;
  role: string | null;
  kind: PrintKind;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  queuedAt: string;
  dispatch?: 'not_taken' | 'taken' | 'never_collected' | 'cancelled' | 'none';
}

export interface PrinterFault {
  /** What is wrong, in plain words: "No bands". */
  problem: string;
  /** What to check at the machine. */
  check: string;
}

const BAND_ROLES = new Set(['kids_band', 'adult_band', 'dropoff_band']);
const BAND_KINDS = new Set<PrintKind>(['kids_wristband', 'adult_wristband']);

/** Whether a printer prints bands: its family where the read carries it, its role where not. */
export function isBandPrinter(p: Pick<PrinterLike, 'role' | 'family'>): boolean {
  return p.family ? p.family === 'band' : BAND_ROLES.has(p.role);
}

const BAND_CHECK =
  'Check the bands are loaded and sit on the black mark, the cover is closed and the light is green.';

/**
 * The fault a printer reports, or null when it is ready.
 *
 * The same faults the header's light has always gone red for, with what to
 * check at the machine added. A band printer is always told the band checks:
 * a lost black mark, a band printer's commonest stop, shows as no bands.
 */
export function printerFaultOf(p: PrinterLike): PrinterFault | null {
  const band = isBandPrinter(p);
  const physical = (problem: string, receiptCheck: string): PrinterFault => ({
    problem,
    check: band ? BAND_CHECK : receiptCheck,
  });
  if (p.paperStatus === 'out' || p.lastError === 'PRINTER_PAPER_OUT') {
    return physical(band ? 'No bands' : 'Out of paper', 'Load a new paper roll and close the cover.');
  }
  if (p.reachability === 'unreachable' || p.lastError === 'PRINTER_UNREACHABLE') {
    return {
      problem: 'Not reachable',
      check: `Check the printer is switched on and its cable is plugged in.${band ? ` ${BAND_CHECK}` : ''}`,
    };
  }
  switch (p.lastError) {
    case 'PRINTER_COVER_OPEN':
    case 'PRINTER_HEAD_OPEN':
      return physical('Cover open', 'Close the printer’s cover firmly.');
    case 'PRINTER_PAPER_JAM':
    case 'PRINTER_CUTTER_ERROR':
      return physical('Jammed', 'Open the cover, clear the jammed paper and close it.');
    case 'PRINTER_OFFLINE':
      return physical('Off-line', 'Press the printer’s feed or pause button until its light is green.');
    case 'PRINTER_POWER_CYCLE':
      return physical('Stopped answering', 'Switch the printer off and on.');
    case 'PRINTER_SILENT_BEFORE_JOB':
      return physical('Stopped answering', 'Check the printer is on, has paper and its light is green.');
    case 'PRINTER_SILENT_AFTER_JOB':
      return physical('Did not confirm the last print', 'Check the last slip came out, and that the printer has paper.');
    case 'PRINTER_NOT_ANSWERING':
      // SCRUM-1208: a network band printer silent to the box's question (a fault, the cover, a pause).
      return physical('Not answering', 'Check the printer is on, has paper and its light is green.');
    case 'DEVICE_NO_ADDRESS':
      return { problem: 'Not set up — no address', check: 'Ask a manager to set its address in the Console.' };
    default:
      return null;
  }
}

export type JobState = 'waiting' | 'sent_unconfirmed' | 'printed' | 'not_printed';

export const JOB_STATE_LABEL: Record<JobState, string> = {
  waiting: 'Waiting',
  sent_unconfirmed: 'Sent, not confirmed',
  printed: 'Printed',
  not_printed: 'Not printed',
};

export interface JobStateView {
  state: JobState;
  label: string;
  /** Why, in plain words; empty where the label says it all. */
  reason: string;
  /** "Waiting — no bands", "Not printed — no printer for it here". */
  text: string;
}

const ERROR_WORDS: Record<string, string> = {
  PRINTER_PAPER_OUT: 'out of paper',
  PRINTER_COVER_OPEN: 'cover open',
  PRINTER_HEAD_OPEN: 'cover open',
  PRINTER_PAPER_JAM: 'jammed',
  PRINTER_CUTTER_ERROR: 'jammed',
  PRINTER_OFFLINE: 'printer off-line',
  PRINTER_UNREACHABLE: 'printer not reachable',
  PRINTER_SILENT_BEFORE_JOB: 'printer stopped answering',
  PRINTER_POWER_CYCLE: 'switch the printer off and on',
  PRINTER_NOT_ANSWERING: 'printer not answering',
  PRINTER_WRITE_FAILED: 'the printer closed during the job — part of it may have come out',
  DEVICE_GONE: 'the printer was removed from this station',
  RENDER_FAILED: 'it could not be laid out',
  DOCUMENT_UNAVAILABLE: 'the box could not fetch what to print',
  COMMAND_EXPIRED: 'the box never collected it',
};

/** A late first print the box refused because it had printed the sale itself while offline. */
export const PRINTED_ON_BOX_WORDS = 'at the counter while offline';

function view(state: JobState, reason: string): JobStateView {
  const label = JOB_STATE_LABEL[state];
  return { state, label, reason, text: reason ? `${label} — ${reason}` : label };
}

/** Whether a job prints a band: its printer's family where the read has one, its kind and role where not. */
function isBandJob(job: PrintJobLike, printer: PrinterLike | undefined): boolean {
  if (printer) return isBandPrinter(printer);
  return BAND_KINDS.has(job.kind) || (job.role !== null && BAND_ROLES.has(job.role));
}

/**
 * Whether a job the box reported printed reads Printed.
 *
 * SCRUM-1231 — a band the box reported printed IS Printed: at the counter on
 * 10 December every band came out and the box said so within seconds, while
 * the till said "Sent, not confirmed" for ever. A band printer cannot tell an
 * empty roll or an open cover after the job; that caution is on the printer's
 * own line in the Printing panel, and the true unknowns (the printer silent
 * after the job, or not answering) still read Sent, not confirmed.
 *
 * A slip printer keeps its rule: the panel's read says whether it confirms
 * (one that answered no status query does not); without that read, it does.
 */
function readsPrinted(job: PrintJobLike, printer: PrinterLike | undefined): boolean {
  if (isBandJob(job, printer)) return true;
  return printer?.confirms ?? true;
}

/**
 * One job's state, from the box's reports.
 *
 *  - WAITING: still `queued` — the box has not taken it, or holds it on a
 *    printer in a fault, or it is waiting its turn;
 *  - SENT, NOT CONFIRMED: the box sent it to a slip printer that does not
 *    confirm what it prints, or to a printer that stopped answering after
 *    taking it;
 *  - PRINTED: the box reported it printed — a band, or a slip on a printer
 *    that confirms;
 *  - NOT PRINTED: skipped, failed, cleared, or never collected, with why.
 */
export function jobStateOf(job: PrintJobLike, printer?: PrinterLike): JobStateView {
  const fault = printer ? printerFaultOf(printer) : null;
  switch (job.status) {
    case 'queued':
      if (job.dispatch === 'never_collected') return view('not_printed', 'the box never collected it');
      if (job.dispatch === 'cancelled') return view('not_printed', 'cleared at the till');
      if (job.dispatch === 'not_taken') {
        return view('waiting', fault ? `${fault.problem.toLowerCase()} · not sent yet` : 'not sent to the box yet');
      }
      if (job.errorCode && ERROR_WORDS[job.errorCode]) {
        const words = job.errorCode === 'PRINTER_PAPER_OUT' && printer && isBandPrinter(printer) ? 'no bands' : ERROR_WORDS[job.errorCode];
        return view('waiting', `${words} · the box holds it`);
      }
      if (fault) return view('waiting', fault.problem.toLowerCase());
      // A sale's own read does not say whether the box has taken it.
      return view('waiting', job.dispatch === 'taken' ? 'at the box' : 'not printed yet');
    case 'printed':
      return readsPrinted(job, printer)
        ? view('printed', '')
        : view('sent_unconfirmed', 'this printer does not confirm what it prints — check it came out');
    case 'failed':
      if (job.errorCode === 'PRINTER_SILENT_AFTER_JOB') {
        return view('sent_unconfirmed', 'the printer stopped answering after it — check it came out');
      }
      if (job.errorCode === 'PRINTER_NOT_ANSWERING') {
        // SCRUM-1208: failed either after the band went in, or after the box
        // held it until it gave up; checking the printer tells which.
        return view('sent_unconfirmed', 'the printer stopped answering — check whether it came out');
      }
      return view(
        'not_printed',
        (job.errorCode && ERROR_WORDS[job.errorCode]) || job.errorMessage || 'the printer refused it',
      );
    case 'skipped':
      // The box had already printed this sale from its own queue while offline.
      if (job.errorCode === PRINTED_ON_BOX) {
        return readsPrinted(job, printer)
          ? view('printed', PRINTED_ON_BOX_WORDS)
          : view('sent_unconfirmed', `${PRINTED_ON_BOX_WORDS} — check it came out`);
      }
      if (job.errorCode === 'CLEARED_AT_TILL') return view('not_printed', 'cleared at the till');
      if (job.errorCode === 'DEVICE_NO_ADDRESS') return view('not_printed', 'this printer has no address');
      if (job.errorCode === 'DEVICE_GONE') return view('not_printed', ERROR_WORDS.DEVICE_GONE!);
      return view('not_printed', 'no printer for it here');
    default:
      return view('not_printed', job.errorMessage ?? '');
  }
}

/** How long back the reprint window looks for jobs a printer has not confirmed. */
export const REPRINT_LOOKBACK_MS = 10 * 60 * 1000;

export interface ReprintCaution {
  printer: PrinterLike;
  fault: PrinterFault | null;
  /** Jobs still waiting on this printer. */
  waiting: number;
  /** Jobs of the last ten minutes sent to it and not confirmed. */
  unconfirmed: number;
}

/** The station roles a sale's reprint prints on (`ROLE_OF` in the api's `sale-printing.ts`). */
export const ROLES_OF_REPRINT: Record<SaleReprintKind, readonly string[]> = {
  receipt: ['receipt'],
  merch_receipt: ['receipt'],
  kids_bands: ['kids_band', 'dropoff_band'],
  adult_bands: ['adult_band'],
  prep: ['kitchen', 'bar'],
  missed_prep: ['kitchen', 'bar'],
};

/**
 * The reprint window's rule: ask first when a printer the reprint would use is
 * in a fault, or has jobs still waiting, or has jobs of the last ten minutes
 * it was sent and did not confirm. An empty answer prints at once, as before.
 * SCRUM-1231 — a band the box reported printed is Printed, so it is not
 * counted; a band the printer went silent after still is.
 */
export function reprintCautions(
  printers: readonly PrinterLike[],
  jobs: readonly PrintJobLike[],
  roles: readonly string[],
  now: Date,
): ReprintCaution[] {
  const out: ReprintCaution[] = [];
  for (const printer of printers) {
    if (!roles.includes(printer.role)) continue;
    const mine = jobs.filter((j) => j.deviceId === printer.deviceId);
    const states = mine.map((j) => ({ job: j, state: jobStateOf(j, printer).state }));
    const waiting = states.filter((s) => s.state === 'waiting').length;
    const unconfirmed = states.filter(
      (s) => s.state === 'sent_unconfirmed' && now.getTime() - Date.parse(s.job.queuedAt) <= REPRINT_LOOKBACK_MS,
    ).length;
    const fault = printerFaultOf(printer);
    if (fault || waiting > 0 || unconfirmed > 0) out.push({ printer, fault, waiting, unconfirmed });
  }
  return out;
}

/** The reprint window's sentences, one per printer. */
export function cautionSentence(c: ReprintCaution): string {
  const parts: string[] = [];
  if (c.fault) parts.push(`reports: ${c.fault.problem.toLowerCase()}`);
  if (c.waiting > 0) parts.push(`${c.waiting} job${c.waiting === 1 ? '' : 's'} still waiting`);
  if (c.unconfirmed > 0) {
    parts.push(`${c.unconfirmed} job${c.unconfirmed === 1 ? '' : 's'} in the last 10 minutes sent but not confirmed`);
  }
  return `${c.printer.label}: ${parts.join(' · ')}`;
}
