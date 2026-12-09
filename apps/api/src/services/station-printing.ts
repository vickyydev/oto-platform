import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import { boxCommand, device, printJob, station, type Db } from '@oto/db';
import type { PrintKind } from '@oto/shared';
import { audit } from './audit';
import { COMMAND_EXPIRED } from './box';
import { listStationPrinters, type StationPrinterHealth } from './print';
import { withTx, type OpContext } from './tx';

/**
 * SCRUM-1208 — THE TILL'S PRINTING PANEL: a station's printers and what
 * happened to the jobs it sent them.
 *
 * A kids' band printer that had lost the band's black mark printed nothing,
 * the box reported every band printed (that family stays silent when asked
 * its status in a fault, so the band went blind), and the till said "Sent 1
 * item to the printer". This read is what lets the till tell the four states
 * apart in words, and the clear below is the one thing the platform can do
 * about jobs a fixed printer should not now produce.
 *
 * **What the platform can see, and what it cannot.** A job's own row says
 * queued / printed / failed / skipped, and the box reports a held job as
 * still `queued` with the fault's code (`PRINTER_PAPER_OUT`, "has no bands
 * loaded"). Whether the box has TAKEN the job at all is the box command's
 * state: a `test_print` still `queued` is in the cloud and the box has not
 * collected it. What the platform does NOT get is the box's own
 * `statusUnknown` flag — the heartbeat's device report carries reachability,
 * paper and the last error, and a printer that took the connection and
 * answered no status query reaches the platform as reachable with its paper
 * `unknown` (`unansweredHealth` in `packages/box-agent/src/printing/
 * adapter.ts`). So `confirms` below is read from that, and from the printer's
 * family: a band printer's job result never says whether its status read
 * after the `PRINT` answered, so a band the box called printed is, from here,
 * sent and not confirmed. The till words that as it is.
 */

/** How long a job stays on the panel once it has finished. */
export const STATION_PRINTING_WINDOW_MS = 60 * 60 * 1000;
/** A job still waiting is shown however long it has waited, up to a day. */
const WAITING_WINDOW_MS = 24 * 60 * 60 * 1000;

/** The code a job cleared at the till carries, and the words it is shown with. */
export const CLEARED_AT_TILL = 'CLEARED_AT_TILL';

export interface StationPanelPrinter extends StationPrinterHealth {
  /** `band` for the label family (TSPL2), `receipt` for the slip family (ESC/POS). */
  family: 'band' | 'receipt';
  /**
   * Whether this printer, as the platform reads it, confirms what it prints.
   * False for a band printer, and for a slip printer that took the connection
   * and answered no status query (reachable, paper unknown, no error).
   */
  confirms: boolean;
}

/**
 * Whether the box has taken a job.
 *
 *  - `not_taken`: its command is still in the cloud — the box has not
 *    collected it, so it can still be cleared;
 *  - `taken`: the box has it (printing, held on a fault, or finished);
 *  - `never_collected`: its command expired before any box came for it —
 *    nothing will ever print it;
 *  - `cancelled`: cleared before it was sent;
 *  - `none`: no command at all — a job the till's own link prints, or one
 *    skipped for want of a printer.
 */
export type PrintDispatch = 'not_taken' | 'taken' | 'never_collected' | 'cancelled' | 'none';

export interface StationPanelJob {
  id: string;
  deviceId: string | null;
  deviceLabel: string | null;
  role: string | null;
  kind: PrintKind;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  reprintOf: string | null;
  subjectType: string | null;
  subjectId: string | null;
  attempts: number;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  dispatch: PrintDispatch;
}

/** The family the box prints a device with (`adapterFor` in `queue.ts`). */
export function printerFamilyOf(row: { kind: string; protocol: string | null }): 'band' | 'receipt' {
  return row.protocol === 'tspl2' || row.kind === 'band_printer' ? 'band' : 'receipt';
}

/** See `StationPanelPrinter.confirms`. */
export function printerConfirms(
  family: 'band' | 'receipt',
  reading: { reachability: string; paperStatus: string; lastError: string | null },
): boolean {
  if (family === 'band') return false;
  return !(reading.reachability === 'reachable' && reading.paperStatus === 'unknown' && !reading.lastError);
}

function dispatchOf(command: { state: string; claimedAt: Date | null } | undefined): PrintDispatch {
  if (!command) return 'none';
  if (command.state === 'queued') return 'not_taken';
  if (command.state === 'cancelled') return 'cancelled';
  if (command.state === 'expired' && !command.claimedAt) return 'never_collected';
  return 'taken';
}

/** The station's printers and its recent jobs, with whether the box has taken each. */
export async function stationPrinting(
  db: Db,
  stationRow: typeof station.$inferSelect,
  now: Date = new Date(),
): Promise<{ printers: StationPanelPrinter[]; jobs: StationPanelJob[] }> {
  const health = await listStationPrinters(db, stationRow.id);
  const families = health.length
    ? await db
        .select({ id: device.id, kind: device.kind, protocol: device.protocol })
        .from(device)
        .where(inArray(device.id, health.map((p) => p.deviceId)))
    : [];
  const familyOf = new Map(families.map((d) => [d.id, printerFamilyOf(d)]));
  const printers = health.map((p) => {
    const family = familyOf.get(p.deviceId) ?? 'receipt';
    return { ...p, family, confirms: printerConfirms(family, p) };
  });

  const rows = await db
    .select({ job: printJob, deviceLabel: device.label })
    .from(printJob)
    .leftJoin(device, eq(printJob.deviceId, device.id))
    .where(
      and(
        eq(printJob.stationId, stationRow.id),
        or(
          gte(printJob.queuedAt, new Date(now.getTime() - STATION_PRINTING_WINDOW_MS)),
          and(eq(printJob.status, 'queued'), gte(printJob.queuedAt, new Date(now.getTime() - WAITING_WINDOW_MS))),
          // A job closed because the box never collected it is older than the
          // window by then; it stays on the panel for the hour after it closed.
          and(
            eq(printJob.errorCode, COMMAND_EXPIRED),
            gte(printJob.finishedAt, new Date(now.getTime() - STATION_PRINTING_WINDOW_MS)),
          ),
        ),
      ),
    )
    .orderBy(desc(printJob.queuedAt))
    .limit(200);

  // Each job's own box: a job written before the station moved boxes keeps its command there.
  const commands = await commandsOf(db, rows.map((r) => r.job.boxId), rows.map((r) => r.job.id));
  return {
    printers,
    jobs: rows.map(({ job, deviceLabel }) => ({
      id: job.id,
      deviceId: job.deviceId,
      deviceLabel,
      role: job.role,
      kind: job.kind,
      status: job.status,
      errorCode: job.errorCode,
      errorMessage: job.errorMessage,
      reprintOf: job.reprintOf,
      subjectType: job.subjectType,
      subjectId: job.subjectId,
      attempts: job.attempts,
      queuedAt: job.queuedAt.toISOString(),
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
      dispatch: dispatchOf(commands.get(job.id)),
    })),
  };
}

/** The `test_print` command that carries each job, by job id. */
async function commandsOf(
  db: Pick<Db, 'select'>,
  boxIds: string[],
  jobIds: string[],
): Promise<Map<string, { id: string; state: string; claimedAt: Date | null }>> {
  const boxes = [...new Set(boxIds)];
  if (boxes.length === 0 || jobIds.length === 0) return new Map();
  const jobIdOf = sql<string>`${boxCommand.payload}->>'printJobId'`;
  const rows = await db
    .select({ id: boxCommand.id, state: boxCommand.state, claimedAt: boxCommand.claimedAt, jobId: jobIdOf })
    .from(boxCommand)
    .where(and(inArray(boxCommand.boxId, boxes), eq(boxCommand.kind, 'test_print'), inArray(jobIdOf, jobIds)));
  return new Map(rows.map((r) => [r.jobId, { id: r.id, state: r.state, claimedAt: r.claimedAt }]));
}

/**
 * "Clear waiting jobs" for one printer of this station.
 *
 * Clears ONLY what has not been sent: a job whose command the box has not
 * collected (the command is cancelled, so no poll can hand it out — the same
 * `state = 'queued'` guard the poll's claim uses, so whichever writes first
 * wins and a job is never both cleared and printed), and a job whose command
 * expired before any box came for it. Each is closed `skipped` with
 * `CLEARED_AT_TILL`.
 *
 * **A job the box has already taken is not cleared, and cannot be.** The box
 * protocol has no command that withdraws one print job from a box's queue —
 * a job held on a printer in a fault waits on the box's disk and prints when
 * the printer answers ready again, within the box's retry window (twenty
 * tries thirty seconds apart, `MAX_ATTEMPTS` in `queue.ts`), after which the
 * box reports it failed. The answer counts those as `heldByBox` so the till
 * can say so rather than pretend.
 */
export async function clearWaitingPrintJobs(
  db: Db,
  ctx: OpContext,
  actor: { accountId: string; operatorId: string },
  stationRow: typeof station.$inferSelect,
  deviceId: string,
  now: Date = new Date(),
): Promise<{ cleared: string[]; heldByBox: number }> {
  return withTx(db, ctx, 'print_job.clear_waiting', async (tx) => {
    const waiting = await tx
      .select({ id: printJob.id, boxId: printJob.boxId })
      .from(printJob)
      .where(and(eq(printJob.stationId, stationRow.id), eq(printJob.deviceId, deviceId), eq(printJob.status, 'queued')));
    // Nothing waiting is an answer, not a fault: two tills pressing it at once
    // see the second one clear nothing. No row changed, so no audit row either.
    if (waiting.length === 0) return { cleared: [], heldByBox: 0 };
    const ids = waiting.map((w) => w.id);
    const jobIdOf = sql<string>`${boxCommand.payload}->>'printJobId'`;
    // Each job's own box, not the station's box of today: a job written before
    // the station moved boxes has its command on the box it was written for.
    const onThisBox = and(
      inArray(boxCommand.boxId, [...new Set(waiting.map((w) => w.boxId))]),
      eq(boxCommand.kind, 'test_print'),
      inArray(jobIdOf, ids),
    );
    const cancelled = await tx
      .update(boxCommand)
      .set({
        state: 'cancelled',
        finishedAt: now,
        errorCode: CLEARED_AT_TILL,
        errorMessage: 'Cleared at the till before the box collected it',
        updatedAt: now,
      })
      .where(and(onThisBox, eq(boxCommand.state, 'queued')))
      .returning({ jobId: jobIdOf });
    const neverCollected = await tx
      .select({ jobId: jobIdOf })
      .from(boxCommand)
      .where(and(onThisBox, eq(boxCommand.state, 'expired'), isNull(boxCommand.claimedAt)));
    const clearable = [...new Set([...cancelled, ...neverCollected].map((c) => c.jobId))];
    const cleared = clearable.length
      ? (
          await tx
            .update(printJob)
            .set({
              status: 'skipped',
              errorCode: CLEARED_AT_TILL,
              errorMessage: 'Cleared at the till before it was sent',
              finishedAt: now,
              updatedAt: now,
            })
            .where(and(inArray(printJob.id, clearable), eq(printJob.status, 'queued')))
            .returning({ id: printJob.id })
        ).map((r) => r.id)
      : [];
    const heldByBox = ids.length - cleared.length;
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: stationRow.branchId,
      action: 'print_job.clear_waiting',
      entityType: 'device',
      entityId: deviceId,
      before: { stationId: stationRow.id, waiting: ids.length },
      after: { cleared, heldByBox },
      requestId: ctx.requestId,
    });
    return { cleared, heldByBox };
  });
}
