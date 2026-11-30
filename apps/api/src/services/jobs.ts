import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import type { Logger } from 'pino';
import { opsExpectation, opsLast, type AlertSeverity, type Db } from '@oto/db';
import type { Env } from '../env';
import { purgeExpiredIdempotencyKeys } from '../plugins/idempotency';
import { ROLLUP_DAILY_JOB, ROLLUP_HOURLY_JOB, runDailyRollupJob, runHourlyRollupJob } from './analytics-rollup';
import { ROLLUP_BOOTH_JOB, runBoothRollupJob } from './analytics-booth';
import { BENEFIT_ROLLOVER_JOB, runBenefitRolloverJob } from './analytics-benefits';
import { BOOTH_DUTY_JOB, runMorningBoothDutySync } from './booth-duty';
import { EVENTS_CACHE_REFRESH_JOB, runEventsCacheRefresh } from './events';
import { NANNY_DUTY_JOB, runMorningNannyDutySync } from './nanny-duty';
import {
  expireStaleCommands,
  markSilentBoxesOffline,
  purgeOldBoxHeartbeats,
  withinOpeningHours,
} from './box';
import { purgeExpiredHandoffTokens } from './handoff';
import { purgeExpiredThrottles } from './throttle';
import { OCCUPANCY_JOB, runOccupancyJob } from './occupancy';
import { PARTY_SLIPS_JOB, runPartySlipsJob } from './party-slips';
import { JobFailedError } from './job-failure';
import { buildOtoAppDirectory, buildOtoAppJobsClient } from './otoapp-directory';
import { buildNoticeSender } from './sms';
import { OTOAPP_EMPLOYEE_SYNC_JOB, runOtoAppEmployeeSync } from './otoapp-employee-sync';
import {
  OTOAPP_ATTENTION_JOB,
  OTOAPP_MIDNIGHT_JOB,
  OTOAPP_NO_SHOW_JOB,
  OTOAPP_PRESENCE_JOB,
  OTOAPP_RECONCILE_JOB,
  runOtoAppNightJob,
} from './otoapp-jobs';
import { buildInboxChannels, type InboxChannels } from './inbox/channels';
import { INBOX_SEND_INTERVAL_S, INBOX_SEND_JOB, runInboxSendJob } from './inbox/send';
import { INBOX_AI_INTERVAL_S, INBOX_AI_JOB, runInboxAiJob } from './inbox/ai-engine';
import {
  HANDOVER_ESCALATION_INTERVAL_S,
  HANDOVER_ESCALATION_JOB,
  runHandoverEscalationJob,
  type HandoverNoticeDeps,
} from './inbox/handover-notice';
import { deliverAssignmentNotices } from './inbox/assignment-notice';
import { buildInboxAiRuntime, type InboxAiRuntime } from './inbox/ai-runtime';
import { buildTranscriptionRuntime, type TranscriptionRuntime } from './inbox/transcription';
import { INBOX_TRANSCRIBE_INTERVAL_S, INBOX_TRANSCRIBE_JOB, runInboxTranscribeJob } from './inbox/voice-notes';
import { PARTY_DEPOSIT_FOLLOW_UP_INTERVAL_S, PARTY_DEPOSIT_FOLLOW_UP_JOB, runPartyDepositFollowUpJob } from './party-deposit';
import { flagPendingPayments, gatewayFor, pollPendingAttempts } from './payments/gateway';
import { PRINT_RETENTION_DAYS, purgeOldPrintJobs } from './print';
import { HELD_SALES_MIDNIGHT_JOB, runHeldSalesMidnight } from './sale-holds';
import {
  buildAlertChannels,
  fleetHealth,
  purgeOldOpsRuns,
  purgeResolvedAlerts,
  raiseAlert,
  recordRun,
  resolveAlert,
  type AlertChannel,
} from './ops';
// SCRUM-644 (Q25): fingerprint mutes and recipients, consulted before any delivery.
import { deliverRoutedAlert } from './alert-routing';
import { displayConditions } from './screen-presence';
import {
  purgeOldStationEvents,
  purgeOldSyncAnomalies,
  purgeOldSyncChanges,
  purgeOldSyncEvents,
  syncSettings,
} from './sync';
import { runStockDailyJob, STOCK_DAILY_JOB } from './stock';
import type { FileStorage } from './files';
import { purgeOldDisplayPhotos } from './display-consent-photo';
import { INBOX_RETENTION_JOB, retentionConfigOf, runInboxRetention } from './inbox/privacy';
import { closeAbandoned } from './assistant/engine';
import { runAssistantPurge } from './assistant/views';
import { runWalletExpiryJob, runWalletLiabilityJob } from './wallet';
import { overviewForScopeOf } from './console';
import { createConsoleDigestSender, runConsoleDigest, type DigestSender } from './console-digest';
import { runSuiteExpirySweep, SUITE_CONTROL_EXPIRY_JOB } from './suite-flags';
import { buildIntegrationExpiryJobs } from './integration-expiry';
import { buildReleaseFeedJobs } from './release-feed';

/** S2-14a round 3 — the wallet day-end jobs, named once (the runner, the tests, the Health page). */
export const WALLET_EXPIRY_JOB = 'job:wallet.expiry';
export const WALLET_LIABILITY_JOB = 'job:wallet.liability';

/**
 * The job runner and the watchdog (S2-03).
 *
 * **Why this and not pg-boss.** pg-boss is a queue: jobs with payloads,
 * retries, priorities, dead letters, a managed `pgboss` schema and a migration
 * step of its own that every deploy must run and that this repository's
 * expand/contract rule (CONTRIBUTING.md) does not cover. What this ticket
 * actually needs is a handful of periodic sweeps that must not run twice —
 * there is no payload, no retry policy and no queue. The whole mechanism below
 * is a timer, an advisory lock and a row, and it is small enough to read in one
 * sitting, which is worth more here than a feature set nothing uses yet. When
 * something genuinely queue-shaped arrives — gateway status polling with
 * back-off, a webhook outbox — that is a queue, and it can be added behind the
 * same `JobDefinition` seam without moving any of this.
 *
 * **What stops two instances running one schedule twice.** Not the lock: a
 * lock is only held while a process lives, so it says nothing about whether a
 * tick already happened. The schedule lives in `ops_last.last_started_at` — a
 * row — and the advisory lock exists to make the read-and-claim of that row a
 * single decision. An instance that loses the race finds the tick claimed and
 * stands down. A process that dies mid-job leaves the claim standing and the
 * job simply runs again at its next interval, which is the right answer for a
 * sweep and is documented rather than clever.
 *
 * The api carries `jobs` in `PROCESS_ROLES` today, which is also why
 * `render.yaml` keeps autoscaling commented out: a second instance is safe as
 * far as this file is concerned, but not as far as the rest of the edge role
 * is.
 */

/** Ours, so a lock here can never collide with another tool's advisory lock. */
const LOCK_NAMESPACE = 0x070a;

/** Named once: `/ready` reports this job's age, and the watchdog is it. */
export const WATCHDOG_JOB = 'job:watchdog';
/** SCRUM-591 — the internal assistant's ask-log retention (plan §D.3, G4). */
export const ASSISTANT_PURGE_JOB = 'job:assistant.purge';
/** SCRUM-637: one exclusive sweep, with durable branch/day delivery receipts. */
export const CONSOLE_DIGEST_JOB = 'job:console.digest';

/**
 * Timers drift, and a tick arriving a few milliseconds early must not be
 * skipped and then wait a whole interval. A job is due at 90% of its interval,
 * which is far enough below one tick to be forgiving and far enough above half
 * that two instances cannot interleave into double the rate.
 */
const DUE_TOLERANCE = 0.9;

/**
 * The advisory lock a schedule is claimed under, as Postgres's two-integer
 * form. Exported because the only honest way to test "an instance that cannot
 * take the lock stands down" is for the test to take that exact lock.
 */
export function scheduleLockId(name: string): [namespace: number, key: number] {
  return [LOCK_NAMESPACE, createHash('sha256').update(name).digest().readInt32BE(0)];
}

/**
 * An exclusive job's run lock (S2-17b round 3). Ours, beside the others in
 * this api (`0x070a` the schedule claim … `0x0710` an operator's employee
 * copy), and deliberately not the schedule claim's: that one is
 * transaction-scoped and released the moment the tick is claimed, this one is
 * held for the run. Exported so a test can hold it and watch a run stand down.
 */
const EXCLUSIVE_LOCK_NAMESPACE = 0x0711;

export function exclusiveRunLockId(name: string): [namespace: number, key: number] {
  return [EXCLUSIVE_LOCK_NAMESPACE, createHash('sha256').update(name).digest().readInt32BE(0)];
}

/** node-postgres under Drizzle, narrowed to what holding a lock needs. */
interface LockPool {
  connect(): Promise<{
    query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
    release(err?: Error | boolean): void;
  }>;
}

/**
 * Take an exclusive job's run lock on a connection of its own, or answer null
 * when another run holds it. Session-level, not transaction-level: it has to
 * outlive the statements of the run and of the record, and a long run must
 * not sit idle inside a transaction (`idle_in_transaction_session_timeout`
 * would end it). The returned release unlocks and hands the connection back;
 * a connection that cannot unlock is destroyed, which releases it anyway.
 */
async function holdExclusiveRun(db: Db, name: string): Promise<(() => Promise<void>) | null> {
  const pool = (db as { $client?: unknown }).$client as LockPool | undefined;
  if (!pool || typeof pool.connect !== 'function') {
    throw new Error(`${name} is exclusive and needs a node-postgres pool to hold its run lock`);
  }
  const client = await pool.connect();
  const [namespace, key] = exclusiveRunLockId(name);
  try {
    const { rows } = await client.query('select pg_try_advisory_lock($1::int4, $2::int4) as locked', [namespace, key]);
    if (!rows[0]?.locked) {
      client.release();
      return null;
    }
  } catch (err) {
    client.release(err as Error);
    throw err;
  }
  return async () => {
    try {
      await client.query('select pg_advisory_unlock($1::int4, $2::int4)', [namespace, key]);
      client.release();
    } catch (err) {
      client.release(err as Error);
    }
  };
}

export interface JobContext {
  db: Db;
  env: Env;
  log: FastifyBaseLogger;
  /** When the tick was claimed. Jobs use this rather than a fresh clock read. */
  now: Date;
}

export interface JobResult {
  /** Scrubbed and written to `ops_run.detail` — counts, not contents. */
  detail?: Record<string, unknown>;
}

export interface JobDefinition {
  /** `job:` prefixed, and the same string in `ops_run`, `ops_last` and the alert key. */
  name: string;
  /** One line for the Health page. */
  description: string;
  intervalSeconds: number;
  /** How late counts as missed. Defaults to one interval, at least 60 s. */
  graceSeconds?: number;
  /** How loudly the watchdog complains when this one stops running. */
  severity?: AlertSeverity;
  /**
   * Never two runs at once, anywhere — not even when forced (S2-17b round 3,
   * H8).
   *
   * The tick claim below keeps the SCHEDULE single: two instances make one
   * claim per interval. But "Run now" and Retry force past the due check, so
   * a press beside a running tick, or on two instances, starts a second run.
   * For a sweep that is harmless. For a job that reads "already done today?"
   * from its own runs and then does the day's work, it is the race between
   * the read and the record that lets one night run twice. An exclusive job
   * holds a session-level advisory lock on a connection of its own from
   * before it starts until after its run is recorded, so the next run always
   * reads the last one's record; one that cannot take it answers `locked`.
   */
  exclusive?: boolean;
  run(ctx: JobContext): Promise<JobResult | void>;
}

export type JobOutcome = 'ok' | 'failed' | 'locked' | 'not_due' | 'disabled';

export interface JobDeps {
  db: Db;
  env: Env;
  log: FastifyBaseLogger;
  channels: AlertChannel[];
  /** Object storage, for the jobs that delete files (the inbox retention); null where none is configured. */
  fileStorage?: FileStorage | null;
  /**
   * The api's inbox channel map (`app.inboxChannels`), so the send job speaks
   * through the same adapters the routes do — the simulator keeps what it
   * accepted in memory. Absent (a test, a runner built alone), a map of its
   * own is built from the env.
   */
  inboxChannels?: InboxChannels;
  /**
   * The customer assistant's runtime (`app.inboxAi`, SCRUM-590): its switch,
   * caps and model client, shared with the routes so a test's fake client is
   * the one `job:inbox.ai` asks. Absent, one is built from the env.
   */
  inboxAi?: InboxAiRuntime;
  /**
   * SCRUM-824: the voice-note transcription runtime `job:inbox.transcribe`
   * asks — the api's `app.inboxTranscription`, the one its ingest files a
   * note `pending` or `off` by. Absent, one is built from the env (always
   * `off` under tests).
   */
  inboxTranscription?: TranscriptionRuntime;
  /** Tests inject a capturing sender; the configured destination stays private. */
  consoleDigestSender?: DigestSender;
  /**
   * SCRUM-823: the OTO App's bell and the notice sender an inbox hand-over
   * tells a person through. Absent, both are built from the env: the
   * directory from `OTOAPP_DIRECTORY_URL` and `OTOAPP_DIRECTORY_KEY`, the
   * sender `buildNoticeSender` (a log line, never a message, on every
   * deployment), with `pingLive: false` so a logged ping is never recorded as
   * a person told. Tests inject a capturing pair.
   */
  handoverNotices?: HandoverNoticeDeps;
}

const consoleDigestConfigured = (env: Env): boolean =>
  env.CONSOLE_DIGEST_ENABLED === true && Boolean(env.ALERT_WEBHOOK_URL);

// --- The watchdog -----------------------------------------------------------

export interface WatchdogSummary extends Record<string, unknown> {
  expectations: number;
  missing: number;
  failing: number;
  /** Live boxes examined, and how many of them this pass moved to `offline`. */
  boxes: number;
  boxesSilenced: number;
  /**
   * Live paired customer displays examined (SCRUM-771) — those on a virtual
   * box, which the platform hears; one on a Pi box reads the box — and whether
   * that read answered.
   */
  displays: number;
  displaysEvaluated: boolean;
  /** Unread supporting evidence forbids every fallback-derived fleet effect. */
  fleetAvailability: 'ok' | 'failed' | 'denied';
  fleetEvaluated: boolean;
  opened: number;
  resolved: number;
}

/**
 * The one check that can notice a silence.
 *
 * Everything else in the observability design records what happened. This
 * compares what SHOULD have happened (`ops_expectation`) with what last did
 * (`ops_last`) and raises for the difference — which is how a sweep that
 * stopped being scheduled, or a box that stopped calling home, becomes visible
 * at all. It also raises for the opposite case, a job that runs faithfully and
 * fails every time, once it has failed `ALERT_FAILURE_THRESHOLD` times in a
 * row: one failure is noise, three is a pattern.
 *
 * Alerts are deduped, auto-resolved on recovery and flap-suppressed by
 * `raiseAlert`; this function decides only what is true right now.
 */
export async function runWatchdog(deps: JobDeps): Promise<WatchdogSummary> {
  const { db, env, log, channels } = deps;
  const now = new Date();
  const flapWindowSeconds = env.ALERT_FLAP_WINDOW_S;

  const expectations = await db.select().from(opsExpectation).where(eq(opsExpectation.enabled, true));
  const lasts = await db.select().from(opsLast);
  const byName = new Map(lasts.map((l) => [l.name, l]));

  const summary: WatchdogSummary = {
    expectations: expectations.length,
    missing: 0,
    failing: 0,
    boxes: 0,
    boxesSilenced: 0,
    displays: 0,
    displaysEvaluated: false,
    fleetAvailability: 'ok',
    fleetEvaluated: false,
    opened: 0,
    resolved: 0,
  };

  const open = async (
    key: string,
    category: string,
    severity: AlertSeverity,
    subject: string,
    summaryLine: string,
    detail: Record<string, unknown>,
    /** A job belongs to nobody; a box belongs to a branch of an operator. */
    scope?: { operatorId: string; branchId: string },
  ): Promise<void> => {
    const raised = await raiseAlert(
      db,
      { key, category, severity, subject, summary: summaryLine, detail, ...scope },
      { flapWindowSeconds },
    );
    // Only a genuinely new condition is delivered. A repeat is the same
    // condition still being true, and a reopen inside the flap window is a
    // condition oscillating — sending either would train whoever receives
    // these to stop reading them.
    if (raised.outcome === 'opened') {
      summary.opened += 1;
      await deliverRoutedAlert(
        db,
        channels,
        { alertId: raised.id, key, category, severity, subject, summary: summaryLine, event: 'opened' },
        log,
      );
    }
  };

  /**
   * `clear` is how a condition stops being true, in its own words. A job that
   * ran again has recovered, and that is the default; a box that is still
   * silent at 21:05 has not, and writing "recovered" on that row would be a lie
   * in the one record somebody reads back after an incident.
   */
  const close = async (
    key: string,
    category: string,
    subject: string,
    clear?: { category: string; reason: string; summary: string },
  ): Promise<void> => {
    const resolved = await resolveAlert(db, key, clear?.reason ?? 'recovered');
    if (!resolved) return;
    summary.resolved += 1;
    if (resolved.wasNotified) {
      await deliverRoutedAlert(
        db,
        channels,
        {
          alertId: resolved.id,
          key,
          category: clear?.category ?? category,
          severity: 'info',
          subject,
          summary: clear?.summary ?? `${subject} has recovered`,
          event: 'resolved',
        },
        log,
      );
    }
  };

  /**
   * Only declared expectations are alerted on, in both directions.
   *
   * The temptation is to alert on any `ops_last` row failing repeatedly, which
   * would catch a broken route too — but a route only reaches `ops_last` when
   * it FAILS, so nothing would ever bring its failure count back to zero and
   * the alert would never resolve. Repeated failures of undeclared things are
   * shown on the Failures page, grouped by fingerprint, where they belong.
   * Declaring an expectation is how something asks to be alerted on.
   */
  for (const expectation of expectations) {
    // Conditional registration leaves historical expectations intact. Turning
    // this digest off is not a missed run or a recovered delivery; its existing
    // alert history says explicitly why those exact conditions no longer apply.
    if (expectation.name === CONSOLE_DIGEST_JOB && !consoleDigestConfigured(env)) {
      const clear = { category: 'ops.disabled', reason: 'digest_disabled', summary: 'The branch digest is disabled or has no destination' };
      await close(`ops.missing:${CONSOLE_DIGEST_JOB}`, 'ops.missing', CONSOLE_DIGEST_JOB, clear);
      await close(`ops.failing:${CONSOLE_DIGEST_JOB}`, 'ops.failing', CONSOLE_DIGEST_JOB, clear);
      continue;
    }
    if (expectation.mutedUntil && expectation.mutedUntil > now) continue;
    const last = byName.get(expectation.name);
    /**
     * The baseline when nothing has ever succeeded is the expectation's own
     * creation, not the process start: a job registered three days ago that
     * has never once run is exactly the failure this table exists to catch,
     * and restarting the service must not keep resetting its deadline.
     */
    const since = last?.lastOkAt ?? expectation.createdAt;
    const dueBy = since.getTime() + (expectation.intervalSeconds + expectation.graceSeconds) * 1000;
    const key = `ops.missing:${expectation.name}`;
    if (now.getTime() > dueBy) {
      summary.missing += 1;
      const overdueS = Math.round((now.getTime() - dueBy) / 1000);
      await open(
        key,
        'ops.missing',
        expectation.severity,
        expectation.name,
        `${expectation.name} has not succeeded since ${since.toISOString()} (${overdueS}s past its deadline)`,
        {
          expectedEverySeconds: expectation.intervalSeconds,
          graceSeconds: expectation.graceSeconds,
          lastOkAt: last?.lastOkAt?.toISOString() ?? null,
          lastOutcome: last?.lastOutcome ?? null,
          overdueSeconds: overdueS,
        },
      );
    } else {
      await close(key, 'ops.missing', expectation.name);
    }

    /**
     * The other half: something that runs faithfully and fails every time.
     * The missing rule would eventually catch it too — it has no recent
     * success — but an hourly sweep would take an hour to say so, and this
     * says it after three attempts and names the error code, which is the
     * part someone can act on.
     */
    const failKey = `ops.failing:${expectation.name}`;
    if (last && last.consecutiveFailures >= env.ALERT_FAILURE_THRESHOLD) {
      summary.failing += 1;
      await open(
        failKey,
        'ops.failing',
        expectation.severity,
        expectation.name,
        `${expectation.name} has failed ${last.consecutiveFailures} times in a row (${last.errorCode ?? 'unknown'})`,
        {
          consecutiveFailures: last.consecutiveFailures,
          errorCode: last.errorCode,
          fingerprint: last.fingerprint,
          lastFailedAt: last.lastFailedAt?.toISOString() ?? null,
          lastOkAt: last.lastOkAt?.toISOString() ?? null,
        },
      );
    } else {
      await close(failKey, 'ops.failing', expectation.name);
    }
  }

  /**
   * The customer displays (SCRUM-771): the box's offline rule pointed at a
   * screen, raised and cleared through the same `open` and `close` — so the
   * same dedupe, flap suppression, mutes and routing — and only while the park
   * is open (`evaluateDisplay`). Read before the boxes and on their own: a
   * display read that fails says nothing about a box, and the box rules below
   * must run whatever it answered. A failed read evaluates nothing, so it
   * neither raises nor closes.
   */
  try {
    const screens = await displayConditions(db, now.getTime());
    summary.displays = screens.displays;
    for (const c of screens.conditions) {
      const scope = { operatorId: c.operatorId, branchId: c.branchId };
      if (c.active) await open(c.key, c.category, c.severity, c.subject, c.summary, c.detail, scope);
      else await close(c.key, c.category, c.subject, c.clear);
    }
    summary.displaysEvaluated = true;
  } catch (err) {
    log.warn({ err }, 'watchdog display presence skipped: the displays could not be read');
  }

  /**
   * And then the fleet, which is the same check pointed at a machine in a mall
   * rather than at a sweep in this process.
   *
   * Two steps, in this order and for different reasons. `markSilentBoxesOffline`
   * writes the FACT — a box that has not called home within
   * `BOX_OFFLINE_AFTER_S` is offline — unconditionally, whatever the hour,
   * because the Devices page, the station picker and the config bundle all read
   * that column and none of them cares what time it is. `fleetHealth` then
   * makes the JUDGEMENT, and that one does care: a silent box is only raised
   * while the park is open.
   *
   * Every condition comes back evaluated, true and false alike, so a rule that
   * has stopped being true closes itself here without anybody pressing
   * anything — and it is the same evaluation the Health page renders, so the
   * page and the alert cannot tell two different stories about one box.
   */
  const silenced = await markSilentBoxesOffline(db);
  summary.boxesSilenced = silenced.length;
  if (silenced.length > 0) {
    log.warn(
      { boxes: silenced.map((b) => ({ slot: b.slot, duringOpeningHours: b.duringOpeningHours })) },
      'boxes moved to offline after silence',
    );
  }

  const fleet = await fleetHealth({ db }, now.getTime(), (availability) => {
    // A refusal is more specific than a failed or timed-out read.
    if (summary.fleetAvailability !== 'denied') summary.fleetAvailability = availability;
  });
  summary.boxes = fleet.boxes.length;
  if (summary.fleetAvailability !== 'ok') {
    // Fallback counts are not recovery evidence, nor evidence of a new fault.
    log.warn({ availability: summary.fleetAvailability }, 'watchdog fleet effects skipped because supporting evidence was unread');
    return summary;
  }
  summary.fleetEvaluated = true;
  for (const c of fleet.conditions) {
    const scope = { operatorId: c.operatorId, branchId: c.branchId };
    if (c.active) await open(c.key, c.category, c.severity, c.subject, c.summary, c.detail, scope);
    else await close(c.key, c.category, c.subject, c.clear);
  }

  return summary;
}

// --- The jobs that exist today ---------------------------------------------

/**
 * Two of these three sweeps have existed since S2-01b and S2-02 and have never
 * once run: `purgeExpiredIdempotencyKeys` and `purgeExpiredHandoffTokens` were
 * written, exported, tested — and scheduled by nothing. That is the shape of
 * silent failure this whole ticket is about, which is why they are the first
 * things registered here.
 */
export function buildDefaultJobs(deps: JobDeps): JobDefinition[] {
  /**
   * RESOLVING THE GATEWAY IS WHAT ANNOUNCES IT, and this is where a boot first
   * needs it: the poller below cannot be described without knowing which
   * `QrPayment` is live. `gatewayFor` memoises, so this is also the only time
   * the line is logged — "payment gateway: …", naming the provider and, when a
   * credential is unset, naming the VARIABLE and never its value
   * (`PAYMENT_GATEWAY.md:786-788`). A deployment quietly running a pretend
   * gateway therefore says so in its first few log lines, and a PRODUCTION
   * deployment never gets this far: `assertProductionSafe` refuses the boot.
   */
  gatewayFor(deps.env, deps.log);

  const digestSender = consoleDigestConfigured(deps.env)
    ? deps.consoleDigestSender ?? (deps.env.NODE_ENV === 'test'
      ? undefined
      : createConsoleDigestSender(deps.env.ALERT_WEBHOOK_URL))
    : undefined;
  const digestJobs: JobDefinition[] = digestSender ? [{
    name: CONSOLE_DIGEST_JOB,
    description: 'Posts the shared status summary for each live park from 05:00 park time (never before its business-day start); ambiguous delivery is held for review',
    intervalSeconds: deps.env.ROLLUP_INTERVAL_S,
    exclusive: true,
    run: async ({ db, env, now }) => ({ detail: { ...await runConsoleDigest(db, {
      enabled: env.CONSOLE_DIGEST_ENABLED,
      now,
      sender: digestSender,
      snapshot: (source, scope) => overviewForScopeOf(source, { ...scope, pendingMinutes: env.PAYMENT_PENDING_MIN }),
    }) } }),
  }] : [];

  return [
    {
      name: WATCHDOG_JOB,
      description: 'Compares what should have run with what did, and raises alerts',
      intervalSeconds: deps.env.WATCHDOG_INTERVAL_S,
      /**
       * One missed tick is a busy minute; five is the watchdog itself being
       * down, which nothing else in the system can report — `/ready` answers
       * that from `ops_last`, and the external pinger answers it when the
       * whole process is gone.
       */
      graceSeconds: deps.env.WATCHDOG_INTERVAL_S * 4,
      severity: 'critical',
      run: async () => ({ detail: await runWatchdog(deps) }),
    },
    {
      name: 'job:housekeeping.idempotency',
      description: 'Deletes idempotency keys whose replay window has passed',
      intervalSeconds: deps.env.HOUSEKEEPING_INTERVAL_S,
      run: async ({ db }) => ({ detail: { deleted: await purgeExpiredIdempotencyKeys(db) } }),
    },
    {
      name: 'job:housekeeping.handoff',
      description: 'Deletes hand-off tokens whose 60-second window has passed',
      intervalSeconds: deps.env.HOUSEKEEPING_INTERVAL_S,
      run: async ({ db }) => ({ detail: { deleted: await purgeExpiredHandoffTokens(db) } }),
    },
    {
      name: 'job:housekeeping.retention',
      description:
        'Ages out operational runs, resolved alerts, box heartbeats, the sync ledger, the change feed, station telemetry, the print record, spent sign-in throttles and the customer displays\' copies of photos, and expires stale box commands',
      intervalSeconds: deps.env.HOUSEKEEPING_INTERVAL_S,
      run: async ({ db, log, now }) => {
        const sync = syncSettings();
        return {
          detail: {
            ...(await legacySweeps(db, deps.env, log)),
            /**
             * The sync core's four windows (S2-05). The reasoning behind each
             * is on its table in `packages/db/src/schema/sync.ts`; what matters
             * here is what is NOT swept — `edge.sync_cursor`, which is what
             * keeps a replayed year-old batch recognisable after its ledger row
             * has gone, and `edge.sync_quarantine`, which is small by
             * construction and whose growth is itself the signal.
             */
            syncEventsDeleted: await purgeOldSyncEvents(db, sync.eventRetentionDays),
            syncAnomaliesDeleted: await purgeOldSyncAnomalies(db, sync.eventRetentionDays),
            syncChangesDeleted: await purgeOldSyncChanges(db, sync.changeRetentionDays),
            stationEventsDeleted: await purgeOldStationEvents(db, sync.stationEventRetentionDays),
            /**
             * The print record (S2-06), ninety days by `queued_at`. Every
             * question this table answers — did it print, why is the queue
             * stuck, which printer eats paper — is asked within days; the ones
             * asked in a year are asked of the sale and of the audit log,
             * neither of which is swept.
             */
            printJobsDeleted: await purgeOldPrintJobs(db, PRINT_RETENTION_DAYS),
            /**
             * SCRUM-1088 — a customer display's copy of a photo (the family's
             * form photo, or one staff asked the display to take) is a hand-over:
             * the till collects it within a minute and keeps its own. A day on,
             * it goes, with any copy nobody collected.
             */
            displayPhotosDeleted: await purgeOldDisplayPhotos(db, deps.fileStorage ?? null, now, log),
          },
        };
      },
    },
    /**
     * THE INQUIRY POLLER (S2-10a) — the safety net under the payment webhook.
     *
     * "The poller and the webhook write through the same idempotent 'mark
     * paid' service, so whichever arrives first wins and the second is a
     * no-op" (`PAYMENT_GATEWAY.md:674-684`). The webhook is the fast path;
     * this is the one that has to work when the fast path does not — a
     * notification that never arrived, a deploy that was restarting when it
     * did, 2C2P answering `9999` to itself. The acceptance for this ticket
     * proves it by suppressing the webhook entirely.
     *
     * ITS INTERVAL IS THE DOCUMENT'S DIAL, and a deployment should turn it.
     * `PGW_INQUIRY_INTERVAL_S` defaults to three seconds, which is right for a
     * QR on a display in front of a guest and expensive as a global tick: one
     * `ops_run` row per tick is about 29,000 rows a day against roughly 8,600
     * at ten seconds, on a table that already prunes itself at
     * `OPS_RUN_RETENTION_DAYS`. The per-attempt back-off inside
     * `pollPendingAttempts` is what actually decides how often a given QR is
     * asked about, so raising this to ten costs at most seven seconds on the
     * ONE case where the webhook failed — which is why staging sets it in
     * `render.yaml` rather than running the local default.
     */
    {
      name: 'job:payments.inquiry',
      description: 'Asks the payment gateway about every QR still waiting, and settles the ones that were paid',
      intervalSeconds: deps.env.PGW_INQUIRY_INTERVAL_S,
      /**
       * A minute, not one interval. Three seconds of grace on a three-second
       * job would raise an alert on any busy tick, and what this expectation
       * is really watching for is the poller having stopped altogether.
       */
      graceSeconds: 60,
      run: async ({ db, env, log, now }) => ({
        detail: await pollPendingAttempts(db, env, log, now),
      }),
    },
    /**
     * `job:payments.pending` — NO TENDER WITH AN UNKNOWN OUTCOME IS LEFT
     * SILENT.
     *
     * A DIFFERENT DIAL FROM THE POLLER'S, and the plan is emphatic that the
     * two are not the same thing: `PGW_INQUIRY_MAX_MIN` (thirty) is when this
     * platform stops ASKING the gateway, and `PAYMENT_PENDING_MIN` (ten) is
     * when it stops waiting quietly and puts the attempt on the Failures page.
     * Ten minutes is a guest who has left the counter; half an hour is a
     * family who has left the mall.
     *
     * It covers the card terminal's `unknown` as well as the gateway's
     * pending states, deliberately: a tender that never came back from a
     * terminal is the same failure as one that never came back from a gateway,
     * and the rule is about the sale, not about the instrument.
     */
    {
      name: 'job:payments.pending',
      description: 'Flags payment attempts with no outcome on the Failures page, clears the flag when they are answered, and ends unpaid booking holds that have run out',
      intervalSeconds: 60,
      run: async ({ db, env, log, now }) => ({ detail: await flagPendingPayments(db, env, now, log) }),
    },
    /**
     * `job:sales.held_midnight` — A HELD SALE NOBODY CAME BACK FOR (SCRUM-774).
     *
     * Every five minutes: each held sale whose calendar day has ended in its
     * branch's timezone — calendar midnight, the owner's day end for Held
     * sales (since SCRUM-1010 also the moment the business day turns) — is
     * voided as "not collected" when no
     * money was taken on it, and flagged for the manager (an alert per
     * branch, and the End of Day's refusal) when part of it was paid. A
     * part-paid sale is never voided by the platform (`services/sale-holds.ts`).
     */
    {
      name: HELD_SALES_MIDNIGHT_JOB,
      description:
        'Voids held sales still waiting at midnight in their branch as not collected, and flags part-paid ones for the manager',
      intervalSeconds: 300,
      run: async ({ db, env, log, now }) => ({ detail: await runHeldSalesMidnight(db, env, now, log, deps.channels) }),
    },
    /**
     * `job:booth.duty_sync` — THE DAY'S BOOTH STAFF, AT THE BRANCH'S OPEN
     * (SCRUM-473, plan D4).
     *
     * A five-minute tick that does the work once per booth per trading day:
     * the first tick at which the branch is open and the booth has no sync
     * recorded for today reads the OTO App's schedule and writes the day's
     * roster (`runMorningBoothDutySync` in `services/booth-duty.ts`). Every
     * other tick finds nothing due and costs one query per booth. "Sync now"
     * in the Console is the same sync on demand, and a booth synced that way
     * is not synced again by this job the same day.
     */
    {
      name: BOOTH_DUTY_JOB,
      description: "Reads the OTO App's schedule at each branch's open and writes the day's booth staff",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({
        detail: await runMorningBoothDutySync(db, now, withinOpeningHours),
      }),
    },
    /**
     * `job:nanny.duty_sync` — THE DAY'S NANNIES, AT THE BRANCH'S OPEN
     * (SCRUM-699).
     *
     * The booth roster's tick, per branch: the first tick at which a live
     * branch is open and has no nanny sync recorded for today reads the OTO
     * App's schedule and writes the day's nanny shifts
     * (`runMorningNannyDutySync` in `services/nanny-duty.ts`), which is what
     * the till's "On shift" reads. "Sync now" on the Console's Care page is
     * the same sync on demand, and a branch synced that way is not synced
     * again by this job the same day.
     */
    {
      name: NANNY_DUTY_JOB,
      description: "Reads the OTO App's schedule at each branch's open and writes the day's nanny shifts",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({
        detail: await runMorningNannyDutySync(db, now, withinOpeningHours),
      }),
    },
    /**
     * `job:parties.slips` — A PARTY'S KITCHEN AND BAR SLIPS AT ITS SLIP TIME
     * (SCRUM-805; birthday plan §5, the owner's decision 3).
     *
     * Every minute: each live branch's parties of its trading day whose slip
     * time (the BEO's, 11:00 when it names none) has passed on the park's clock
     * and which have no run recorded for the day print their kitchen slip and
     * bar slip once, to the printers of the station the branch names — or are
     * recorded "no printer" until the park names one (`services/party-slips.ts`).
     * The schedule's claim keeps one instance per tick; a transaction lock on
     * each party's day and its record keep one run, whatever runs beside it.
     *
     * SCRUM-861 — the same tick looks at each party whose slips printed today
     * and, where the plan has changed since, sends the affected stations a
     * VOID slip and an UPDATED slip, once per change (`printPartySlipChanges`).
     */
    {
      name: PARTY_SLIPS_JOB,
      description:
        "Prints each party's kitchen and bar slips once at its slip time, from the OTO App's set menu and bar plan, to the printers of the station each park names, records no printer where none is named, and sends a VOID and an UPDATED slip when a printed party's plan changes",
      intervalSeconds: 60,
      run: async ({ db, now }) => ({ detail: await runPartySlipsJob(db, now) }),
    },
    /**
     * `job:occupancy.facts` — THE HEAD COUNT, KEPT (S2-12 round 4).
     *
     * Every five minutes, for each branch with a gate: the live occupancy
     * projection at the current quarter-hour and the two hours before it,
     * upserted into `analytics.fact_occupancy_15min` (recomputed rather than
     * appended, so a passage from a gate box that was offline corrects the
     * buckets it belongs to); then the day-end clear of the trading days that
     * have ended — a week back, so a job that was down across a boundary still
     * closes the days it missed — which audits any group the gate still
     * counted inside at the boundary (`services/occupancy.ts`). Five minutes
     * so every quarter-hour is sampled at least twice.
     */
    {
      name: OCCUPANCY_JOB,
      description:
        "Writes each gate branch's head count per quarter-hour and records the groups still counted inside when a trading day ends",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({ detail: await runOccupancyJob(db, now) }),
    },
    /**
     * `job:wallet.expiry` — THE BRANCH'S DAY ENDS, ITS CREDIT EXPIRES (S2-14a
     * round 3, plan §2.5).
     *
     * Every five minutes, for each live branch, the trading days that have
     * ENDED — a week back, as the occupancy day-end does, so a job that was
     * down across a boundary still closes the days it missed: every wallet
     * whose credit's expiry (recorded from the branch's `wallet_policy` when it
     * was granted — same day, N days, never) has passed loses what it held
     * through that day, as an `expire` entry keyed by branch, date and wallet
     * (`expireWalletsForDay` in `services/wallet.ts`). A rerun writes nothing
     * new. A counter cannot spend credit in the minutes between the boundary
     * and this tick: the spend checks the expiry's clock as well as the status.
     */
    {
      name: WALLET_EXPIRY_JOB,
      description: "Expires each branch's wallet credit at the end of its trading day, by the branch's wallet policy",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({ detail: await runWalletExpiryJob(db, now) }),
    },
    /**
     * `job:wallet.liability` — THE OFFICE'S DAILY STORED-VALUE FACT (round 3).
     *
     * After the expiry above (array order is run order in `runDue`), each live
     * branch's ended days are recomputed from the ledger into
     * `analytics.fact_wallet_liability_daily` — granted, spent, refunded back,
     * expired, reactivated, outstanding — and upserted only when a figure
     * moved, so a quiet tick writes nothing and a late offline spend corrects
     * the day it belongs to. outstanding(D) = outstanding(D-1) + granted -
     * spent + refunded - expired + reactivated, exactly (wallet-r3-figures).
     */
    {
      name: WALLET_LIABILITY_JOB,
      description: "Writes each branch's daily wallet liability (granted, spent, refunded, expired, outstanding) from the ledger",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({ detail: await runWalletLiabilityJob(db, now) }),
    },
    /**
     * `job:stock.daily` — THE OFFICE'S DAILY STOCK FACT AND THE SLIDING
     * REORDER POINT (S2-14b round 4, plan §2.5).
     *
     * Every five minutes, for each live branch, the trading days that have
     * ENDED — a week back, as the wallet jobs do — recomputed from the stock
     * ledger into `analytics.fact_stock_daily` per size (opening, sold,
     * refunded, received, transferred, adjusted, counted, closing, value) and
     * upserted only where a figure moved, so a quiet tick writes nothing and a
     * late offline sale corrects the day it belongs to; closing = opening +
     * the day's movements, sign-exact (`stockDayFacts`). Then the branch's
     * low-stock attention is re-read whole: the 30-day usage window behind the
     * trend reorder point (OD-27) slides with the date, not with a movement.
     */
    {
      name: STOCK_DAILY_JOB,
      description: "Writes each branch's daily stock fact per size from the ledger and re-reads its low-stock alerts as the 30-day usage window slides",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({ detail: await runStockDailyJob(db, now) }),
    },
    /**
     * `job:rollup.daily` — THE DAY'S FIGURES, KEPT (S2-15b round 2, plan
     * docs/progress/plans/analytics/PLAN.md §8).
     *
     * Every `ROLLUP_INTERVAL_S`: today at every live branch, written as a
     * provisional `analytics.daily_summary` row under formula version 1 (the
     * prototype's Performance rule); every day a late fact marked in
     * `analytics.dirty_date` — a refund of an old sale, a box sale synced
     * days late — recomputed; and every provisional day that has since ended
     * rewritten without the flag. A row is written only when its figures
     * moved, a frozen legacy day never, and each branch-day under its own
     * lock (`services/analytics-rollup.ts`). Then the calendar
     * (`analytics.dim_date`) is brought up to date with the branch holidays.
     */
    {
      name: ROLLUP_DAILY_JOB,
      description:
        "Rolls each branch's trading days into the daily summary: today as provisional, every day a late fact marked, and each day once it has ended",
      intervalSeconds: deps.env.ROLLUP_INTERVAL_S,
      run: async ({ db, now }) => ({ detail: await runDailyRollupJob(db, now) }),
    },
    /**
     * `job:rollup.hourly` — the same money buckets per wall-clock hour, after
     * the daily rollup (array order is run order in `runDue`): today, and every
     * day the daily rollup recomputed, into `analytics.hourly_summary`.
     */
    {
      name: ROLLUP_HOURLY_JOB,
      description: "Rolls each branch's trading days into the hourly summary: today, and every day the daily rollup recomputed",
      intervalSeconds: deps.env.ROLLUP_INTERVAL_S,
      run: async ({ db, now }) => ({ detail: await runHourlyRollupJob(db, now) }),
    },
    /**
     * `job:rollup.booth` — THE BOOTH'S DAY (S2-15b round 5, plan §5, §8):
     * today at every live branch, and every day a booth fact marked (a spin
     * filed, its voucher linked, a booth voucher redeemed — migration 0065),
     * into `analytics.fact_booth_daily` per booth, staff account and prize
     * (null for every SCRUM-694 spin; the report's By staff reads the slip's
     * roster label from the spins). The `#debug` distribution run never
     * reaches it.
     */
    {
      name: ROLLUP_BOOTH_JOB,
      description: "Rolls each branch's booth spins and vouchers into the booth fact: today, and every day a booth fact marked",
      intervalSeconds: deps.env.ROLLUP_INTERVAL_S,
      run: async ({ db, now }) => ({ detail: await runBoothRollupJob(db, now) }),
    },
    /**
     * `job:benefit.period_rollover` — THE STAFF BENEFITS' PREVIOUS PERIOD,
     * CLOSED (S2-21 round 4, benefits PLAN §5).
     *
     * Every five minutes, as the other day-end jobs: each live branch's
     * trading days that have ENDED — a week back, and any still provisional
     * however old — rewritten final into `analytics.fact_benefit_daily`
     * (`runBenefitRolloverJob` in `services/analytics-benefits.ts`). The daily
     * rollup above writes the same rows as the day goes, and its sweep of
     * ended days may close one first; this is the day start's close whatever
     * the daily summary holds, so the first tick after a branch's day turns
     * over closes yesterday and, on the first of a month, the month's staff
     * credit period.
     * It is NOT what makes a new day's coffees or a new month's credit count
     * from zero — a period is a key, and a new key has never been counted
     * under — and registering it writes the expectation the watchdog raises
     * `ops.missing` from on the Health page when it stops.
     */
    {
      name: BENEFIT_ROLLOVER_JOB,
      description:
        "Closes each branch's staff benefit figures at its day start: every ended trading day, a week back and any still provisional, rewritten final into the benefits fact",
      intervalSeconds: 300,
      run: async ({ db, now }) => ({ detail: await runBenefitRolloverJob(db, now) }),
    },
    /**
     * `job:events.cache_refresh` — TODAY'S EVENTS FOR THE BOXES (S2-20 E1,
     * events-kiosk PLAN §5, §10, hazard H19).
     *
     * On the rollup cadence: every live branch's `events` cache item — its
     * events on its business day, a camp on every day of its range, each with
     * its children and the day's check-ins — built from the OTO App's views
     * exactly as a box is served it (`runEventsCacheRefresh` in
     * `services/events.ts`). A box's pull leaves that scope out rather than
     * failing over another app's fault, so this is where a broken seam is
     * loud: the job fails and the watchdog raises it, and registering the job
     * wrote the expectation that raises `ops.missing` when it stops.
     */
    {
      name: EVENTS_CACHE_REFRESH_JOB,
      description:
        "Builds each branch's events for today — a camp on every day of its range — from the OTO App for its boxes' offline copy, and fails when the OTO App's events cannot be read",
      intervalSeconds: deps.env.ROLLUP_INTERVAL_S,
      run: async ({ db, now }) => ({ detail: await runEventsCacheRefresh(db, now) }),
    },
    /**
     * `job:otoapp.employee_sync` — THE OTO APP'S STAFF, COPIED (S2-17b round
     * 2, PLAN section 5; conflict C13).
     *
     * Every fifteen minutes, and at once from Health's "Copy the OTO App's
     * staff now": the app's employee view into `core.employee` per park group's
     * operator — created, adopted, updated, archived on LEFT or gone with the
     * person's benefit cards revoked, restored on a rehire
     * (`runOtoAppEmployeeSync` in `services/otoapp-employee-sync.ts`). A second
     * run with nothing changed in the app writes nothing. Registering it wrote
     * the expectation the watchdog raises `ops.missing` from when it stops
     * (H7); a deployment without the OTO App runs it as a no-op that says so.
     */
    {
      name: OTOAPP_EMPLOYEE_SYNC_JOB,
      description:
        "Copies the OTO App's staff into the platform's employee list per park group's operator: new people, changes, leavers archived with their benefit cards revoked, and rehires restored",
      intervalSeconds: 900,
      run: async ({ db, now }) => ({ detail: await runOtoAppEmployeeSync(db, now) }),
    },
    /**
     * `job:inbox.retention` — THE INBOX'S RETENTION PURGES, BUILT AND OFF
     * (S2-19 I2g, SCRUM-586; plan §3.6, owner Q19).
     *
     * Daily: handled threads past their period lose their words, media and
     * timeline in place; old media go; old webhook payloads are nulled
     * (`runInboxRetention` in `services/inbox/privacy.ts`). EACH PURGE REFUSES
     * while its period is unset — `INBOX_CONVERSATION_RETENTION_DAYS`,
     * `INBOX_MEDIA_RETENTION_DAYS`, `INBOX_WEBHOOK_PAYLOAD_RETENTION_DAYS` — and
     * the run's detail says `refused` with the variable's name, which the
     * jobs snapshot carries as `lastOutcome: 'refused'` and `waitingOn`
     * (`jobRegister`, SCRUM-594), so the Health page shows a purge that is
     * off as off rather than as quiet.
     */
    {
      name: INBOX_RETENTION_JOB,
      description:
        'Applies the Inbox retention periods: handled threads past their period lose their text, media and timeline in place, old media are deleted, old webhook payloads are nulled; each purge refuses while its period is unset',
      intervalSeconds: 86_400,
      exclusive: true,
      run: async ({ db, env, log, now }) => ({
        detail: await runInboxRetention(db, retentionConfigOf(env), {
          log,
          now,
          storage: deps.fileStorage ?? null,
        }),
      }),
    },
    /**
     * `job:inbox.send` — THE INBOX'S SEND SWEEPER (S2-19 I2f, SCRUM-585; plan
     * §3.5; `services/inbox/send.ts`).
     *
     * Every thirty seconds: each queued outbound message that is due — never
     * tried, its back-off over, or its claim's five-minute lease run out —
     * sent through its channel, oldest first. A reply is normally sent the
     * moment it commits; this is what sends the ones that could not be (a
     * retryable refusal, a crash between the commit and the send, the demo
     * seed's out-of-hours lines). Only QUEUED rows are ever sent: a sent
     * message is never sent again. Counts only in the run's detail.
     */
    {
      name: INBOX_SEND_JOB,
      description:
        'Sends every queued inbox message that is due — a retry after a rate limit or an unreachable channel, or one whose send was interrupted — and marks failed the ones the channel refused for good',
      intervalSeconds: INBOX_SEND_INTERVAL_S,
      graceSeconds: 300,
      run: async ({ db, log, now }) => ({
        detail: await runInboxSendJob(db, { channels: inboxChannelsOf(deps), storage: deps.fileStorage ?? null, log }, now),
      }),
    },
    /**
     * `job:inbox.ai` — THE CUSTOMER ASSISTANT'S TURN ENGINE (SCRUM-590; plan
     * `docs/progress/plans/inbox-ai-build/PLAN.md` §A.2; `services/inbox/ai-engine.ts`).
     *
     * Every five seconds: each due turn claimed under a lease, decided by the
     * model with no transaction open, and committed under the thread lock
     * after re-checking that no person acted and no newer message arrived;
     * then the assistant's queued lines whose typing time is over are sent.
     * With `INBOX_AI_ENABLED` off a due turn is cancelled, never decided.
     * Counts only in the run's detail.
     */
    {
      name: INBOX_AI_JOB,
      description:
        "Runs the Inbox customer assistant's due turns — decides each with the model, then answers, hands over to a person or stays silent — and sends its paced replies as they fall due",
      intervalSeconds: INBOX_AI_INTERVAL_S,
      graceSeconds: 120,
      run: async ({ db, log, now }) => ({
        detail: await runInboxAiJob(
          db,
          { runtime: inboxAiOf(deps), channels: inboxChannelsOf(deps), storage: deps.fileStorage ?? null, log, notices: handoverNoticesOf(deps) },
          now,
        ),
      }),
    },
    /**
     * `job:inbox.transcribe` — A CUSTOMER'S VOICE NOTES, TRANSCRIBED (SCRUM-824;
     * `services/inbox/voice-notes.ts`).
     *
     * Every fifteen seconds: a batch of pending voice notes claimed under a
     * lease, each read back from storage and sent to the transcription
     * provider; the words written to the message, or the note marked too long
     * or could not be read (the first ask and two retries). With no provider
     * configured each note is marked not transcribed, as before. Counts only
     * in the run's detail; never the words.
     */
    {
      name: INBOX_TRANSCRIBE_JOB,
      description:
        "Transcribes customers' voice notes in the Inbox so the assistant, Book Date and the BEO fill read them like typed words; marks the ones too long or unreadable for a person, and every one not transcribed while no provider is configured",
      intervalSeconds: INBOX_TRANSCRIBE_INTERVAL_S,
      graceSeconds: 300,
      run: async ({ db, log, now }) => ({
        detail: await runInboxTranscribeJob(db, { runtime: inboxTranscriptionOf(deps), storage: deps.fileStorage ?? null, log }, now),
      }),
    },
    /**
     * `job:inbox.handover_escalation` — A HAND-OVER TELLS A PERSON (SCRUM-823;
     * `services/inbox/handover-notice.ts`).
     *
     * Every minute: the hand-over notices still to send go (the birthday
     * manager on duty, through the OTO App's bell and a WhatsApp or Telegram
     * ping that the notice sender only logs, recorded `PING_NOT_LIVE`); then
     * every Birthdays & Events advice hand-over nobody has picked up fifteen
     * minutes after it — no person acted on the thread at all — is escalated
     * ONCE to the park's GM contact. Counts only in the detail.
     *
     * SCRUM-1089: and the bells a conversation seated on a person still owes
     * (`services/inbox/assignment-notice.ts`), through the same door — the
     * safety net behind the action routes' own send and the assistant's tick,
     * and the only sender for a new conversation's routing and the deposit
     * sweep. Their counts ride in the detail as `assignments`.
     */
    {
      name: HANDOVER_ESCALATION_JOB,
      description:
        "Sends the inbox's advice hand-over notices to the birthday manager on duty, tells the GM once when nobody has picked up such a hand-over within fifteen minutes, and sends the bells of conversations seated on a person",
      intervalSeconds: HANDOVER_ESCALATION_INTERVAL_S,
      graceSeconds: 300,
      run: async ({ db, now }) => {
        const notices = handoverNoticesOf(deps);
        const sweep = await runHandoverEscalationJob(db, notices, now);
        const assignments = await deliverAssignmentNotices(db, { directory: notices.directory, log: notices.log }, now);
        return { detail: { ...sweep, assignments } };
      },
    },
    /**
     * `job:party.deposit_follow_up` — A DEPOSIT ASKED FROM THE BEO, FOLLOWED
     * UP (SCRUM-825; `services/party-deposit.ts`).
     *
     * Every minute: each open deposit request unpaid
     * `PARTY_DEPOSIT_REMINDER_MIN` after it was made gets ONE reminder from
     * the assistant in the family's chat; each still unpaid
     * `PARTY_DEPOSIT_HANDOVER_MIN` after the reminder is handed to the
     * birthday manager — the holding line, the assistant standing back, the
     * bell through the OTO App's directory. Counts only in the detail.
     */
    {
      name: PARTY_DEPOSIT_FOLLOW_UP_JOB,
      description:
        "Reminds a family once about a party deposit still unpaid after the reminder window, and hands the conversation to the birthday manager when it is still unpaid after the second window",
      intervalSeconds: PARTY_DEPOSIT_FOLLOW_UP_INTERVAL_S,
      graceSeconds: 300,
      run: async ({ db, env, log, now }) => ({
        detail: await runPartyDepositFollowUpJob(
          db,
          env,
          { sender: { channels: inboxChannelsOf(deps), storage: deps.fileStorage ?? null }, directory: handoverNoticesOf(deps).directory, log },
          now,
        ),
      }),
    },
    /**
     * `job:assistant.purge` — THE ASK-LOG'S RETENTION (SCRUM-591; plan
     * docs/progress/plans/internal-assistant-build/PLAN.md §D.3, owner G4).
     *
     * Daily: every ask past its `purge_after` (asked + 90 days, set on the row
     * when it is written) is deleted, its tool calls with it. The audit rows,
     * which hold no text, stay. An ask left `asking` for an hour — its
     * process went away mid-ask — is closed as failed first. Counts only.
     */
    {
      name: ASSISTANT_PURGE_JOB,
      description:
        "Deletes the internal assistant's asks past their retention (90 days) with their tool calls, and closes any ask left running by a restart",
      intervalSeconds: 86_400,
      exclusive: true,
      run: async ({ db, now }) => ({
        detail: await runAssistantPurge(db, now, (row) => closeAbandoned(db, row, null)),
      }),
    },
    /**
     * `job:suite_control.expiry` — SCRUM-643 (S2-23 release controls).
     *
     * Bookkeeping for switches and maintenance windows that have run out.
     * Enforcement never waits for it: an expired override already resolves to
     * its safe fallback at read time. This removes the spent row only if it
     * is unchanged since it was read (a later edit survives), writes the
     * audit row and sends the auto-revert alert through the configured
     * channels; it also expires unanswered two-admin approvals.
     */
    {
      name: SUITE_CONTROL_EXPIRY_JOB,
      description:
        'Reverts kill switches and maintenance windows whose expiry has passed, with an audit row and an alert, and expires unanswered second approvals',
      intervalSeconds: SUITE_CONTROL_EXPIRY_INTERVAL_S,
      graceSeconds: 300,
      run: async ({ db, now }) => ({
        detail: await runSuiteExpirySweep(db, {
          channels: deps.channels, flapWindowSeconds: deps.env.ALERT_FLAP_WINDOW_S, log: deps.log,
        }, now),
      }),
    },
    ...buildOtoAppNightJobs(deps),
    ...digestJobs,
    ...buildIntegrationExpiryJobs(deps), // SCRUM-645 / Q26: the credential expiry watch
    ...buildReleaseFeedJobs(deps), // SCRUM-672: off until RELEASE_FEED_RENDER_API_KEY is set
  ];
}

/** SCRUM-643: how often spent switches are reverted and alerted on (reads already ignore them). */
export const SUITE_CONTROL_EXPIRY_INTERVAL_S = 60;

/** SCRUM-824: the transcription runtime the runner was given; otherwise one built from the env, once. */
const ownTranscription = new WeakMap<JobDeps, TranscriptionRuntime>();
function inboxTranscriptionOf(deps: JobDeps): TranscriptionRuntime {
  if (deps.inboxTranscription) return deps.inboxTranscription;
  let built = ownTranscription.get(deps);
  if (!built) {
    built = buildTranscriptionRuntime(deps.env, deps.log);
    ownTranscription.set(deps, built);
  }
  return built;
}

/** The routes' assistant runtime when the runner was given it; otherwise one built from the env, once. */
const ownInboxAi = new WeakMap<JobDeps, InboxAiRuntime>();
function inboxAiOf(deps: JobDeps): InboxAiRuntime {
  if (deps.inboxAi) return deps.inboxAi;
  let built = ownInboxAi.get(deps);
  if (!built) {
    built = buildInboxAiRuntime(deps.env);
    ownInboxAi.set(deps, built);
  }
  return built;
}

/** SCRUM-823: the injected bell and sender, or one pair built from the env, once. */
const ownHandoverNotices = new WeakMap<JobDeps, HandoverNoticeDeps>();
function handoverNoticesOf(deps: JobDeps): HandoverNoticeDeps {
  if (deps.handoverNotices) return deps.handoverNotices;
  let built = ownHandoverNotices.get(deps);
  if (!built) {
    built = {
      directory: buildOtoAppDirectory(deps.env, deps.log),
      sender: buildNoticeSender(deps.log as unknown as Logger),
      // `buildNoticeSender` writes a log line on every deployment and delivers
      // to nobody: the ping is recorded skipped (PING_NOT_LIVE), never sent,
      // until a WhatsApp or Telegram sender that delivers replaces it here.
      pingLive: false,
      log: deps.log,
    };
    ownHandoverNotices.set(deps, built);
  }
  return built;
}

/** The routes' channel map when the runner was given it; otherwise one built from the env, once. */
const ownInboxChannels = new WeakMap<JobDeps, InboxChannels>();
function inboxChannelsOf(deps: JobDeps): InboxChannels {
  if (deps.inboxChannels) return deps.inboxChannels;
  let built = ownInboxChannels.get(deps);
  if (!built) {
    built = buildInboxChannels({
      env: deps.env,
      // A console account never carries a reply, so the send job never sends through it.
      consoleSender: () => ({
        send: () => Promise.reject(new Error('the send job has no console sender: a console account cannot reply')),
      }),
    });
    ownInboxChannels.set(deps, built);
  }
  return built;
}

/**
 * THE OTO APP'S NIGHT WORK (S2-17b round 3, PLAN section 5 "The app's jobs on
 * the platform runner"; `services/otoapp-jobs.ts`).
 *
 * The app's three in-process batches, run here once the app is switched to
 * `OTOAPP_JOBS=platform`, one park group at a time through its directory job
 * endpoint. The two daily batches tick every five minutes and run each park
 * group's batch once per Bangkok date, at the first tick past its hour; a
 * failed park group runs again at the next tick. Registering them wrote the
 * expectations the watchdog raises `ops.missing` from when they stop, and a
 * run that keeps failing raises `ops.failing`. A deployment with no OTO App
 * night work configured runs each as a no-op that says so. Round 4b adds the
 * app's two Attention timers on the same terms: the engine every six hours
 * and the no-show check every ten minutes within 07:00-22:00 Bangkok.
 *
 * Exported for the tests, which build these with a clock and an app of their
 * own.
 */
export function buildOtoAppNightJobs(
  deps: Pick<JobDeps, 'env' | 'log'>,
  opts: { client?: ReturnType<typeof buildOtoAppJobsClient>; clock?: () => Date } = {},
): JobDefinition[] {
  const client = opts.client ?? buildOtoAppJobsClient(deps.env, deps.log);
  const at = (now: Date) => (opts.clock ? opts.clock() : now);
  return [
    {
      name: OTOAPP_MIDNIGHT_JOB,
      description:
        "Runs the OTO App's 00:01 batch for each park group that handed it to the platform — guests still checked in are checked out, missing clock-outs are closed at midnight, the day's recurring tasks are made — once per Bangkok date, and again at the next tick when it fails",
      intervalSeconds: 300,
      exclusive: true,
      run: async ({ db, now }) => ({ detail: await runOtoAppNightJob({ db, client }, 'midnight', at(now)) }),
    },
    {
      name: OTOAPP_RECONCILE_JOB,
      description:
        "Runs the OTO App's 03:00 batch for each park group — presence repaired, leavers moved to Left and their OTO App logins limited to My pay (their other suite roles withdrawn), old availability records cleared — once per Bangkok date, and lists on Failures each leaver whose platform account may still reach more than My pay",
      intervalSeconds: 300,
      exclusive: true,
      run: async ({ db, now }) => ({ detail: await runOtoAppNightJob({ db, client }, 'reconcile', at(now)) }),
    },
    {
      name: OTOAPP_PRESENCE_JOB,
      description:
        "Runs the OTO App's presence check for each park group every six hours: stuck clock-ins counted, and presence that disagrees with the clock-in record repaired",
      intervalSeconds: 6 * 3600,
      exclusive: true,
      run: async ({ db, now }) => ({ detail: await runOtoAppNightJob({ db, client }, 'presence', at(now)) }),
    },
    /**
     * S2-17b round 4b — Attention, resumed. The engine's full reconciliation
     * every six hours, and the no-show check every ten minutes from 07:00 to
     * 22:00 Bangkok (outside those hours a tick runs nothing and says so, which
     * keeps the expectation fed all night). Each per park group, under the
     * same exclusive run lock and the app's per-park-group lock as the night
     * batches; what each run raised is kept in its detail (`alerts`).
     */
    {
      name: OTOAPP_ATTENTION_JOB,
      description:
        "Runs the OTO App's Attention engine for each park group every six hours: every rule over every employee, new alerts raised and alerts no rule raises any more resolved, each park group's alerts its own",
      intervalSeconds: 6 * 3600,
      exclusive: true,
      run: async ({ db, now }) => ({ detail: await runOtoAppNightJob({ db, client }, 'attention', at(now)) }),
    },
    {
      name: OTOAPP_NO_SHOW_JOB,
      description:
        "Runs the OTO App's no-show check for each park group every ten minutes from 07:00 to 22:00 Bangkok time: a No-show alert for each person scheduled today not clocked in 30 minutes after their shift began, resolved once they clock in",
      intervalSeconds: 600,
      exclusive: true,
      run: async ({ db, now }) => ({ detail: await runOtoAppNightJob({ db, client }, 'no_show', at(now)) }),
    },
  ];
}

/** The sweeps that existed before the sync core, unchanged. */
async function legacySweeps(db: Db, env: Env, log?: FastifyBaseLogger): Promise<Record<string, number>> {
  return {
    runsDeleted: await purgeOldOpsRuns(db, env.OPS_RUN_RETENTION_DAYS),
    alertsDeleted: await purgeResolvedAlerts(db, env.OPS_RUN_RETENTION_DAYS),
          /**
           * A row a minute per box, forever, is around half a million a year
           * each — so `edge.box_heartbeat` is a retention problem from the day
           * it exists rather than later. "Is this box well right now" is
           * answered from `box.last_status` and never touches this table, which
           * is what makes throwing its history away after two weeks cheap.
           */
    heartbeatsDeleted: await purgeOldBoxHeartbeats(db),
    /**
     * Not a delete. `pollCommands` expires only for the box that is asking,
     * which is never the box that died with work queued for it, so a test print
     * aimed at a dead Pi showed as pending for ever. This closes those; nothing
     * is removed, because `box_command`'s restricting foreign key is what makes
     * "a box is archived, never deleted" a database fact.
     */
    commandsExpired: await expireStaleCommands(db, log ? { log } : {}),
    /** Sign-in, code and rate-limit buckets whose window or cooldown is over (SCRUM-386). */
    throttlesDeleted: await purgeExpiredThrottles(db),
  };
}

// --- The runner -------------------------------------------------------------

export interface JobRunner {
  /** False unless `PROCESS_ROLES` names `jobs`; every method is then a no-op. */
  readonly enabled: boolean;
  readonly jobs: JobDefinition[];
  start(): Promise<void>;
  stop(): Promise<void>;
  /** One pass over every job, running the ones that are due. */
  runDue(): Promise<Record<string, JobOutcome>>;
  /** Run one job now. `force` skips the due check — the console's "Run now". */
  runJob(name: string, opts?: { force?: boolean }): Promise<JobOutcome>;
  /**
   * Seconds since the watchdog last succeeded, or null if it never has.
   *
   * `/ready` reports this, and that is the answer to "who watches the
   * watchdog": nothing inside this process can raise an alert about the thing
   * that raises alerts, so the age is published instead and the external
   * pinger notices when it stops moving. It reads the row rather than a
   * counter in memory, so it is still true on an instance that does not carry
   * the jobs role.
   */
  watchdogAgeSeconds(): Promise<number | null>;
}

export interface JobRunnerOptions {
  db: Db;
  env: Env;
  log: FastifyBaseLogger;
  /** Defaults to the jobs above; tests and later tickets add their own. */
  jobs?: JobDefinition[];
  /** Defaults to what `ALERT_CHANNELS` asks for. */
  channels?: AlertChannel[];
  /** Object storage for the jobs that delete files; null or absent where none is configured. */
  fileStorage?: FileStorage | null;
  /** The api's inbox channel map, for the send job (`JobDeps.inboxChannels`). */
  inboxChannels?: InboxChannels;
  /** The api's assistant runtime, for `job:inbox.ai` (`JobDeps.inboxAi`). */
  inboxAi?: InboxAiRuntime;
  /** The api's transcription runtime, the one its ingest files voice notes by (`JobDeps.inboxTranscription`). */
  inboxTranscription?: TranscriptionRuntime;
}

export function processRoles(env: Env): string[] {
  return env.PROCESS_ROLES.split(',')
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
}

export function createJobRunner(opts: JobRunnerOptions): JobRunner {
  const { db, env } = opts;
  const log = opts.log.child({ module: 'jobs' });
  // Built here rather than on first use: a channel name with no implementation
  // must stop the process at boot, not on the night it is first needed.
  const channels = opts.channels ?? buildAlertChannels(env.ALERT_CHANNELS, log);
  const jobs =
    opts.jobs ??
    buildDefaultJobs({
      db,
      env,
      log,
      channels,
      fileStorage: opts.fileStorage ?? null,
      ...(opts.inboxChannels ? { inboxChannels: opts.inboxChannels } : {}),
      ...(opts.inboxAi ? { inboxAi: opts.inboxAi } : {}),
      ...(opts.inboxTranscription ? { inboxTranscription: opts.inboxTranscription } : {}),
    });
  const enabled = processRoles(env).includes('jobs');

  const timers = new Map<string, NodeJS.Timeout>();
  /** In-process guard: a job that overruns its interval must not overlap itself. */
  const running = new Set<string>();

  const graceOf = (job: JobDefinition): number =>
    job.graceSeconds ?? Math.max(60, job.intervalSeconds);

  /**
   * Registering a job is the same act as promising it will run, so it writes
   * the expectation the watchdog measures it against. `enabled` and
   * `muted_until` are deliberately left alone on conflict: those are decisions
   * a person made on the Console, and a deploy must not quietly undo them.
   */
  async function registerExpectations(): Promise<void> {
    for (const job of jobs) {
      await db
        .insert(opsExpectation)
        .values({
          name: job.name,
          kind: 'job',
          description: job.description,
          intervalSeconds: job.intervalSeconds,
          graceSeconds: graceOf(job),
          severity: job.severity ?? 'warning',
        })
        .onConflictDoUpdate({
          target: opsExpectation.name,
          set: {
            kind: sql`excluded.kind`,
            description: sql`excluded.description`,
            intervalSeconds: sql`excluded.interval_seconds`,
            graceSeconds: sql`excluded.grace_seconds`,
            severity: sql`excluded.severity`,
            updatedAt: new Date(),
          },
        });
    }
  }

  /**
   * Decide, once, whether this instance runs this tick — and write the
   * decision down before releasing the lock, so the answer survives the
   * process that made it.
   */
  async function claimTick(job: JobDefinition, force: boolean): Promise<Date | 'locked' | 'not_due'> {
    const [namespace, key] = scheduleLockId(job.name);
    return db.transaction(async (tx) => {
      const lock = await tx.execute<{ locked: boolean }>(
        sql`select pg_try_advisory_xact_lock(${namespace}::int4, ${key}::int4) as locked`,
      );
      if (!lock.rows[0]?.locked) return 'locked';

      const [last] = await tx
        .select({ lastStartedAt: opsLast.lastStartedAt })
        .from(opsLast)
        .where(eq(opsLast.name, job.name))
        .limit(1);

      const now = new Date();
      if (!force && last) {
        const elapsed = now.getTime() - last.lastStartedAt.getTime();
        if (elapsed < job.intervalSeconds * 1000 * DUE_TOLERANCE) return 'not_due';
      }

      await tx
        .insert(opsLast)
        .values({
          name: job.name,
          kind: 'job',
          lastOutcome: 'running',
          lastStartedAt: now,
        })
        .onConflictDoUpdate({
          target: opsLast.name,
          set: { lastOutcome: sql`excluded.last_outcome`, lastStartedAt: sql`excluded.last_started_at`, updatedAt: now },
        });
      return now;
    });
  }

  async function runJob(name: string, options: { force?: boolean } = {}): Promise<JobOutcome> {
    const job = jobs.find((j) => j.name === name);
    if (!job) throw new Error(`No job named ${name}`);
    if (!enabled) return 'disabled';
    if (running.has(job.name)) return 'locked';

    const claim = await claimTick(job, options.force ?? false);
    if (claim === 'locked' || claim === 'not_due') return claim;

    running.add(job.name);
    let release: (() => Promise<void>) | null = null;
    const startedAt = claim;
    try {
      if (job.exclusive) {
        release = await holdExclusiveRun(db, job.name);
        // Another run — forced, or on another instance — is still going, and
        // it records its own outcome.
        if (!release) return 'locked';
      }
      const result = await job.run({ db, env, log, now: startedAt });
      await recordRun(db, {
        kind: 'job',
        name: job.name,
        outcome: 'ok',
        startedAt,
        detail: result?.detail,
      });
      return 'ok';
    } catch (err) {
      /**
       * On the pool, after whatever the job did has rolled back — the same
       * rule as the failure audit row in `services/tx.ts`. A record of an
       * attempt that dies with the transaction that failed is no record.
       *
       * A job that failed having finished part of its work says what it
       * finished (`JobFailedError`), and that goes on the failed run too.
       */
      try {
        await recordRun(db, {
          kind: 'job',
          name: job.name,
          outcome: 'failed',
          startedAt,
          error: err,
          ...(err instanceof JobFailedError ? { detail: err.detail } : {}),
        });
      } catch (recordErr) {
        // Never let the record of a failure replace the failure itself.
        log.error({ err: recordErr, job: job.name }, 'job failure could not be recorded');
      }
      log.error({ err, job: job.name }, 'job failed');
      return 'failed';
    } finally {
      // After the record, so the next run of an exclusive job reads it.
      if (release) await release();
      running.delete(job.name);
    }
  }

  async function runDue(): Promise<Record<string, JobOutcome>> {
    const outcomes: Record<string, JobOutcome> = {};
    // Sequential on purpose: these share one small pool, and a sweep that
    // waits a second behind another is nobody's problem.
    for (const job of jobs) {
      outcomes[job.name] = await runJob(job.name);
    }
    return outcomes;
  }

  return {
    enabled,
    jobs,
    async start() {
      if (!enabled) {
        log.info({ roles: processRoles(env) }, 'job runner idle — this process does not carry the jobs role');
        return;
      }
      await registerExpectations();
      // One pass at boot, still subject to the due check: a deploy every ten
      // minutes must not run the hourly sweeps six times an hour, and a
      // deploy after an outage should catch up immediately.
      await runDue();
      for (const job of jobs) {
        const timer = setInterval(() => {
          void runJob(job.name).catch((err) => log.error({ err, job: job.name }, 'job tick failed'));
        }, job.intervalSeconds * 1000);
        // A pending timer must never be the reason the process cannot exit.
        timer.unref();
        timers.set(job.name, timer);
      }
      log.info({ jobs: jobs.map((j) => j.name) }, 'job runner started');
    },
    async stop() {
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
    },
    runDue,
    runJob,
    async watchdogAgeSeconds() {
      const [row] = await db
        .select({ lastOkAt: opsLast.lastOkAt })
        .from(opsLast)
        .where(eq(opsLast.name, WATCHDOG_JOB))
        .limit(1);
      if (!row?.lastOkAt) return null;
      return Math.max(0, Math.round((Date.now() - row.lastOkAt.getTime()) / 1000));
    },
  };
}
