import type { SaleReprintKind } from '@oto/shared';
import type { ApiSaleBand, ApiSalePrintJob } from '@/api/history';
import {
  jobStateOf,
  REPRINT_LOOKBACK_MS,
  type JobState,
  type JobStateView,
  type PrinterLike,
  type PrintJobLike,
} from './printingState';
import { platformPrintOutcome } from './salePrinting';

/**
 * SCRUM-1208 — WHAT HAPPENED TO ONE SALE'S PAPER, IN WORDS.
 *
 * A band printer with its cover open, or its band off the black mark, takes a
 * band job and prints nothing, and cannot say so. The payment confirmation
 * screen shows, for each kind of thing a sale sent to a printer — its child
 * bands, its adult bands, its receipt — the same four states the Printing
 * panel shows (`jobStateOf`), read from the same place (the station's printing
 * read), with "Print again" beside them. These are its rules, with no React in
 * them so a test can read every case.
 */

/** The kinds of a sale's paper this screen follows, each reprinted by the sale's own reprint kind. */
export type SalePrintGroupKind = Extract<SaleReprintKind, 'kids_bands' | 'adult_bands' | 'receipt'>;

export const SALE_PRINT_GROUP_LABEL: Record<SalePrintGroupKind, string> = {
  kids_bands: 'Child bands',
  adult_bands: 'Adult bands',
  receipt: 'Receipt',
};

/** The button under each kind, in the words staff use at the counter. */
export const PRINT_AGAIN_LABEL: Record<SalePrintGroupKind, string> = {
  kids_bands: 'Bands did not come out? Print again',
  adult_bands: 'Bands did not come out? Print again',
  receipt: 'Receipt did not come out? Print again',
};

/** A print job with what it printed: a band (its id), or the sale (its receipt). */
export interface SubjectJobLike extends PrintJobLike {
  subjectType: string | null;
  subjectId: string | null;
}

export interface SalePrintGroup {
  kind: SalePrintGroupKind;
  label: string;
  /** How many bands (or receipts) this row is about: the newest job of each. */
  items: number;
  /** The row's state: the one needing attention first (Waiting, Not printed, Sent not confirmed, Printed). */
  state: JobState;
  /** The words of the first newest job in that state. */
  view: JobStateView;
  /** How many of the newest jobs are in each state. */
  counts: Record<JobState, number>;
}

/** The order a row's state is chosen in: what staff must act on first. */
const FIRST: readonly JobState[] = ['waiting', 'not_printed', 'sent_unconfirmed', 'printed'];

export interface SalePrintInput {
  saleId: string;
  kidBandIds: readonly string[];
  adultBandIds: readonly string[];
  /** The ids of jobs this sale is known to have made (its own read, its reprints' answers). */
  knownJobIds: ReadonlySet<string>;
  jobs: readonly SubjectJobLike[];
  printers: readonly PrinterLike[];
}

function groupOf(job: SubjectJobLike, input: SalePrintInput, kids: Set<string>, adults: Set<string>): SalePrintGroupKind | null {
  if (job.subjectType === 'band' && job.subjectId) {
    if (kids.has(job.subjectId)) return 'kids_bands';
    if (adults.has(job.subjectId)) return 'adult_bands';
  }
  const known = input.knownJobIds.has(job.id);
  if (job.kind === 'receipt') {
    return (job.subjectType === 'sale' && job.subjectId === input.saleId) || known ? 'receipt' : null;
  }
  if (!known) return null;
  if (job.kind === 'kids_wristband') return 'kids_bands';
  if (job.kind === 'adult_wristband') return 'adult_bands';
  return null;
}

/**
 * The sale's paper by kind. Each band (and the receipt) counts once, by its
 * newest job: a band printed again is judged by the copy, not the original.
 */
export function salePrintGroups(input: SalePrintInput): SalePrintGroup[] {
  const kids = new Set(input.kidBandIds);
  const adults = new Set(input.adultBandIds);
  const printerOf = new Map(input.printers.map((p) => [p.deviceId, p]));
  const newest = new Map<SalePrintGroupKind, Map<string, SubjectJobLike>>();
  for (const job of input.jobs) {
    const kind = groupOf(job, input, kids, adults);
    if (!kind) continue;
    const key = kind === 'receipt' ? 'receipt' : job.subjectType === 'band' && job.subjectId ? job.subjectId : job.id;
    const byKey = newest.get(kind) ?? new Map<string, SubjectJobLike>();
    newest.set(kind, byKey);
    const held = byKey.get(key);
    if (!held || Date.parse(job.queuedAt) >= Date.parse(held.queuedAt)) byKey.set(key, job);
  }
  const out: SalePrintGroup[] = [];
  for (const kind of ['kids_bands', 'adult_bands', 'receipt'] as const) {
    const jobs = [...(newest.get(kind)?.values() ?? [])];
    if (jobs.length === 0) continue;
    const views = jobs.map((job) => jobStateOf(job, job.deviceId ? printerOf.get(job.deviceId) : undefined));
    const counts: Record<JobState, number> = { waiting: 0, sent_unconfirmed: 0, printed: 0, not_printed: 0 };
    for (const v of views) counts[v.state] += 1;
    const state = FIRST.find((s) => counts[s] > 0)!;
    out.push({
      kind,
      label: SALE_PRINT_GROUP_LABEL[kind],
      items: jobs.length,
      state,
      view: views.find((v) => v.state === state)!,
      counts,
    });
  }
  return out;
}

/** The confirmation screen reads again every few seconds while anything is still waiting. */
export function salePrintWaiting(groups: readonly SalePrintGroup[]): boolean {
  return groups.some((g) => g.counts.waiting > 0);
}

/** "2 of 3 waiting · 1 sent, not confirmed" — the row's counts when they differ; empty when all agree. */
export function salePrintCounts(group: SalePrintGroup): string {
  if (group.items <= 1 || group.counts[group.state] === group.items) return '';
  return FIRST.filter((s) => group.counts[s] > 0)
    .map((s) => `${group.counts[s]} ${s === 'sent_unconfirmed' ? 'sent, not confirmed' : s === 'not_printed' ? 'not printed' : s}`)
    .join(' · ');
}

/**
 * History's reprint list reads the sale again by itself while one of its
 * copies is Waiting, or was Sent, not confirmed within the last ten minutes
 * (the reprint window's own look-back): after that nothing the box reports
 * will change it, and the list stops asking.
 */
export function reprintsAwaitingPrinter(jobs: readonly (PrintJobLike & { reprintOf: string | null })[], now: number): boolean {
  return jobs.some((job) => {
    if (job.reprintOf === null) return false;
    const state = jobStateOf(job).state;
    if (state === 'waiting') return true;
    return state === 'sent_unconfirmed' && now - Date.parse(job.queuedAt) <= REPRINT_LOOKBACK_MS;
  });
}

/** One reprint kind's answer (`POST /sales/:id/reprints`): its jobs and the platform's notes. */
export interface ReprintAnswerLike {
  jobs: readonly ApiSalePrintJob[];
  notes: readonly string[];
}

/**
 * SCRUM-1210 — HISTORY'S REPRINT BANNER SAYS WHAT HAPPENED TO EACH ITEM.
 *
 * At a till with no receipt printer the banner said "Sent 1 item to the
 * printer" while the reprint list beside it said "Not printed". An item counts
 * as sent only where one of its jobs was handed to a printer (`jobStateOf`: not
 * Not printed); what was not printed is said with its reason, in the platform's
 * own sentences (`platformPrintOutcome`). A mix says both; nothing sent is the
 * alert, as on the payment screen's Print again.
 */
export function reprintFlash(answers: readonly ReprintAnswerLike[]): { text: string; tone: 'ok' | 'bad' } {
  const sent = answers.filter((answer) => answer.jobs.some((job) => jobStateOf(job).state !== 'not_printed')).length;
  const notPrinted = [...new Set(answers.flatMap((answer) => platformPrintOutcome(answer.jobs, answer.notes).notPrinted))];
  if (sent === 0) return { text: notPrinted.join(' ') || 'Nothing was sent to the printer.', tone: 'bad' };
  return {
    text: [
      `Sent ${sent} item${sent > 1 ? 's' : ''} to the printer — not confirmed yet. Printing in the header shows whether ${sent > 1 ? 'they' : 'it'} came out.`,
      ...notPrinted,
    ].join(' '),
    tone: 'ok',
  };
}

/**
 * SCRUM-1210 — each band's print state on the sale's card, from the sale's own
 * jobs: its newest job (a band printed again is judged by the copy, as on the
 * payment screen), or the job the band names. No job, no state.
 */
export function bandPrintStates(
  bands: readonly Pick<ApiSaleBand, 'id' | 'printedJobId'>[],
  jobs: readonly ApiSalePrintJob[],
): Map<string, { job: ApiSalePrintJob; view: JobStateView }> {
  const out = new Map<string, { job: ApiSalePrintJob; view: JobStateView }>();
  for (const band of bands) {
    let newest: ApiSalePrintJob | undefined;
    for (const job of jobs) {
      const mine = (job.subjectType === 'band' && job.subjectId === band.id) || job.id === band.printedJobId;
      if (mine && (!newest || Date.parse(job.queuedAt) >= Date.parse(newest.queuedAt))) newest = job;
    }
    if (newest) out.set(band.id, { job: newest, view: jobStateOf(newest) });
  }
  return out;
}
