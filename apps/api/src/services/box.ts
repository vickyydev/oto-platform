import { counterDayInstructions } from './trading-day-stop';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { verify as verifyArgon2 } from '@node-rs/argon2';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import {
  box,
  boxCommand,
  boxHeartbeat,
  branch,
  device,
  printJob,
  printTemplate,
  receiptSeries,
  station,
  stationDevice,
  syncCursor,
  type Db,
} from '@oto/db';
import { businessDate, newId, parseDayStart } from '@oto/shared';
import {
  BOX_CLOCK_SKEW_ERROR,
  BOX_HEARTBEAT_STALE_ERROR,
  createBoxAgent,
  memoryCredentialStore,
  type BoxAgent,
  type BoxClockSkewDetails,
  type BoxHeartbeatStaleDetails,
  type BoxCommandHandout,
  type BoxCommandKind,
  type BoxCommandResultRequest,
  type BoxCommandResultResponse,
  type BoxConfigBundle,
  type BoxConfigDevice,
  type BoxConfigStation,
  type BoxHeartbeatAck,
  type BoxHeartbeatRequest,
  type BoxRegisterRequest,
  type BoxRegisterResponse,
} from '@oto/box-agent';
import type { Env } from '../env';
import { boxStoreFor } from '../lib/box-store';
import { AppError } from '../lib/errors';
import { usableSigningKeys } from '../lib/signing-keys';
import { audit } from './audit';
import { currentBandKey } from './bands';
import { gateMessagesForBox } from './gate-messages';
import { processRoles } from './jobs';
import { recordRun, scrubDetail } from './ops';
import {
  afterTerminalSettled,
  lockAttemptOfTerminalCommand,
  readStationsSellingReadiness,
  settleEndedTerminalCommand,
  settleExpiredTerminalCommands,
  type TerminalSettled,
} from './payments/terminal';
import { registerProductBarcodeHandler } from './scanning-product';
import {
  boxOutboxState,
  closeCursorEpoch,
  normaliseSyncPublicKey,
  recordSyncKey,
  retireSyncKeys,
} from './sync';
import { limitPrincipal } from './throttle';
import { withTx, type Exec, type OpContext, type Tx } from './tx';

/**
 * The cloud side of a box (S2-04).
 *
 * A box is a Raspberry Pi standing in a shopping mall that anybody can walk up
 * to, unplug and carry home. Everything in this file is written from that
 * assumption:
 *
 *   - **A box credential authenticates exactly one box.** Every query below
 *     takes its box id from the credential and never from the request body, so
 *     a stolen box can talk about itself and about nothing else: its own
 *     config, its own devices, its own commands. It cannot read a member, a
 *     sale, an account or another counter's printer, and it holds no key that
 *     signs anything.
 *   - **Refusal is a local decision, and it takes effect immediately.** Marking
 *     the box `disabled` (`PATCH /boxes/:id`) and issuing a fresh claim code
 *     (`POST /boxes/:id/claim-code`) both DROP `secret_hash` as they go, so the
 *     stolen Pi is refused at the very next request it makes rather than at
 *     whatever future moment somebody else completes a registration. Until
 *     S2-04's second half that was not true: both wrote one field and left the
 *     credential live, and this comment said otherwise.
 *   - **Replay is assumed.** A heartbeat, a claim code and a command result
 *     can all arrive twice — captured on the wire, or retried because the
 *     answer was lost — and each has its own defence below, at the point it
 *     would do damage.
 *
 * What a box legitimately learns from its config bundle is the wiring of its
 * own counter: device addresses on the park's LAN, printer protocols, and the
 * TID and MID of the terminals plugged into it. It needs all of those to drive
 * them. None is a credential, and a box taken off site is disabled from the
 * Console before it is worth anything.
 */

// --- Settings ---------------------------------------------------------------

/**
 * Read from the process rather than from `env.ts`, in the same way and for the
 * same reason as `SLOW_REQUEST_MS` in `plugins/telemetry.ts`: the env schema is
 * shared with the deploy blueprint and the boot guard, and it is where these
 * belong once the fleet settles. The defaults below are the working values for
 * one branch with a handful of boxes, and every one of them is a deployment
 * decision rather than a constant — hence the names.
 */
export interface BoxSettings {
  heartbeatIntervalS: number;
  staffOfflineSignIn: boolean;
  /** Silence longer than this makes a box offline. Three missed beats. */
  offlineAfterS: number;
  minAgentVersion: string;
  /** Beyond this the box's clock is not trusted and its heartbeat is refused. */
  maxClockSkewS: number;
  claimCodeTtlS: number;
  /**
   * How long a queued command stays worth running. A test print aimed at a box
   * that was offline all week must not fire when it finally wakes up, so it
   * expires instead — swept hourly by `job:housekeeping.retention`, and again
   * by the poll itself for the box that is actually asking.
   */
  commandTtlS: number;
  heartbeatRetentionDays: number;
  /** Per-IP, per-route: the park's boxes all share one public address. */
  ipRateMax: number;
  /** Per box, per minute, across every box route. */
  boxRateMax: number;
  /** Which seeded box the in-process agent takes over, and where the api is. */
  agentBranchCode: string;
  agentSlot: string;
  agentApiUrl: string | null;
}

function num(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function boxSettings(): BoxSettings {
  return {
    heartbeatIntervalS: num('BOX_HEARTBEAT_INTERVAL_S', 60),
    staffOfflineSignIn: process.env.STAFF_OFFLINE_SIGN_IN !== 'false',
    offlineAfterS: num('BOX_OFFLINE_AFTER_S', 180),
    minAgentVersion: process.env.BOX_MIN_AGENT_VERSION || '0.1.0',
    maxClockSkewS: num('BOX_MAX_CLOCK_SKEW_S', 900),
    claimCodeTtlS: num('BOX_CLAIM_CODE_TTL_S', 3600),
    commandTtlS: num('BOX_COMMAND_TTL_S', 3600),
    heartbeatRetentionDays: num('BOX_HEARTBEAT_RETENTION_DAYS', 14),
    ipRateMax: num('BOX_RATE_LIMIT_IP_MAX', 600),
    boxRateMax: num('BOX_RATE_LIMIT_MAX', 240),
    agentBranchCode: process.env.BOX_AGENT_BRANCH_CODE || 'hkt-central',
    agentSlot: process.env.BOX_AGENT_SLOT || 'virtual-1',
    agentApiUrl: process.env.BOX_AGENT_API_URL || null,
  };
}

// --- Secrets and codes ------------------------------------------------------

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * Both halves are hex of the same length, so the only thing a comparison can
 * leak is timing — which this removes. The length guard is separate because
 * `timingSafeEqual` throws on a mismatch rather than answering false.
 */
function hashesMatch(a: string | null, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/** 256 bits. Machine-to-machine, never typed by anybody, so it is long. */
function mintSecret(): string {
  return randomBytes(32).toString('hex');
}

/**
 * A claim code is read out loud — over the phone, off a screen, onto a sticker
 * taped to a Pi — so it drops the characters people confuse (I, L, O, U, 0, 1)
 * and is grouped for reading. Fifty bits of entropy is not a lot on its own,
 * which is why it is single-use, expires within the hour, and sits behind the
 * same throttle as a sign-in attempt.
 */
const CLAIM_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export function mintClaimCode(): string {
  let code = '';
  for (let i = 0; i < 10; i += 1) code += CLAIM_ALPHABET[randomInt(CLAIM_ALPHABET.length)];
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Spaces, dashes and case are how it was read out, not part of the secret. */
export function normaliseClaimCode(raw: string): string {
  return raw.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}

// --- Authentication ---------------------------------------------------------

export interface BoxAuth {
  boxId: string;
  operatorId: string;
  branchId: string;
  name: string;
  slot: string;
  role: string;
  status: string;
  currentEpoch: number;
  /**
   * The public half this box signs its events with, SPKI PEM, or null while it
   * has not handed one over (S2-05). Carried on the credential so a heartbeat
   * can tell "the same key again" from "a key we have never seen" without a
   * second read on the hottest path this surface has.
   */
  syncPublicKey: string | null;
  /** The newest heartbeat we accepted, which is the replay watermark. */
  lastStatus: Record<string, unknown> | null;
}

const UNAUTHORIZED = () =>
  new AppError(401, 'BOX_UNAUTHORIZED', 'This box credential is not valid');

/**
 * The same `BoxAuth` a credential produces, built from a row that has already
 * been loaded and permission-checked (S2-05).
 *
 * The sync service takes a `BoxAuth` because everything it does is scoped to
 * one box, and that is true whether the box itself is pushing or an
 * administrator is replaying something on its behalf from the Console. Building
 * the same value from a loaded row keeps one scoping rule rather than two —
 * what this does NOT do is authenticate anything, which is why it is named for
 * where it came from.
 */
export function boxAuthFromRow(row: typeof box.$inferSelect): BoxAuth {
  return {
    boxId: row.id,
    operatorId: row.operatorId,
    branchId: row.branchId,
    name: row.name,
    slot: row.slot,
    role: row.role,
    status: row.status,
    currentEpoch: row.currentEpoch,
    syncPublicKey: row.syncPublicKey,
    lastStatus: (row.lastStatus ?? null) as Record<string, unknown> | null,
  };
}

/**
 * `Authorization: Bearer <boxId>.<secret>`.
 *
 * The box id travels in the clear so the lookup is one indexed read on the
 * primary key rather than a scan for a matching hash; the secret is what is
 * checked. An unknown box and a wrong secret give the same answer, because
 * telling a caller which of the two it got is telling it which box ids exist.
 */
export async function authenticateBox(
  db: Db,
  header: string | undefined,
  ctx: { ip: string; log?: FastifyBaseLogger; requestId?: string },
): Promise<BoxAuth> {
  const settings = boxSettings();
  /**
   * Every refusal on this surface used to be one indistinguishable
   * `BOX_UNAUTHORIZED` with nothing written down, so a stolen Pi hammering
   * after being disabled, a captured credential being probed and a claim code
   * being guessed all looked identical (S2-04 review, F4). Registration was
   * already audited with the source address; this follows it.
   *
   * What is recorded is the box id PRESENTED — unverified by definition, which
   * is why the row says `presented` — the reason, and the address. Never the
   * secret, never a prefix of it, and never its length: a length is a
   * measurement of a secret, and measurements accumulate.
   */
  const deny = async (
    reason: 'malformed' | 'unknown_box' | 'archived' | 'bad_secret' | 'disabled',
    presented: { boxId: string | null; operatorId?: string; branchId?: string },
    error: AppError = UNAUTHORIZED(),
  ): Promise<never> => {
    try {
      await audit.record(db, {
        actorAccountId: null,
        operatorId: presented.operatorId ?? null,
        branchId: presented.branchId ?? null,
        action: 'box.auth_denied',
        entityType: 'box',
        entityId: presented.boxId ?? 'unknown',
        after: { reason, ip: ctx.ip, presentedBoxId: presented.boxId },
        requestId: ctx.requestId ?? null,
      });
    } catch (err) {
      // Recording a refusal must never replace the refusal.
      ctx.log?.error({ err, reason }, 'box denial audit could not be written');
    }
    ctx.log?.warn(
      { reason, boxId: presented.boxId, ip: ctx.ip, reqId: ctx.requestId },
      'box credential refused',
    );
    /**
     * WHICH BUCKET A REFUSED BOX SPENDS (SCRUM-376).
     *
     * Counted only on failure, so an honest box heartbeating every minute
     * never approaches either of these and somebody working through box ids
     * does. (They do not bound the audit rows above — those are written
     * before this runs, deliberately: the refusal that tripped the ceiling is
     * the one worth having in the trail.)
     *
     * When the request NAMED a box — a box id that parsed, with a wrong or
     * stale secret — the count belongs on that box id, exactly as the sign-in
     * throttle counts a guess on `phone:<phone>`. That is the identity being
     * attacked, and it is the one thing the caller cannot change without
     * starting again against a different box. It is also what keeps one
     * mall's second box working while somebody hammers its neighbour.
     *
     * The address bucket stays beside it, because a caller presenting
     * malformed rubbish names nothing and there is nothing else to count it
     * against. Its ceiling is sized for an address a whole park shares rather
     * than for one machine: the measurement on 23 Sep 2026
     * (docs/qa/TRUST_PROXY_REWRITE_MEASUREMENT_2026-09-23.md) found an
     * address on this platform is a shared proxy fleet or a mall NAT and
     * never one caller. A box reaches `/box/v1/*` directly rather than
     * through a site rewrite, so the address here is at least the park's own —
     * which is why this is raised rather than abandoned.
     *
     * The order matters: the named bucket is spent FIRST, so once a box has
     * been hammered shut the attempts that bounce off it stop spending the
     * park's shared allowance as well. A stolen Pi cannot take the branch's
     * other boxes down with it.
     */
    /*
     * SCRUM-386 — only a box that EXISTS opens a bucket of its own (a wrong
     * secret, archived, disabled). An id that resolved to nothing names no box
     * being attacked, and keying on it let a caller open one row per invented
     * id; it spends the address bucket alone.
     */
    if (presented.boxId && reason !== 'unknown_box') {
      await limitPrincipal(db, `box-auth:${presented.boxId}`, 30, 300);
    }
    await limitPrincipal(db, `box-auth-addr:${ctx.ip}`, 300, 300);
    throw error;
  };

  const raw = typeof header === 'string' ? header.trim() : '';
  const bearer = /^Bearer\s+(.+)$/i.exec(raw)?.[1];
  const separator = bearer ? bearer.indexOf('.') : -1;
  if (!bearer || separator <= 0) return deny('malformed', { boxId: null });
  const boxId = bearer.slice(0, separator);
  const secret = bearer.slice(separator + 1);
  // Shaped like a uuid and long enough to be a secret, before a query runs:
  // anything else is somebody probing, and probing should not cost a read.
  if (!/^[0-9a-f-]{36}$/i.test(boxId) || secret.length < 32) {
    return deny('malformed', { boxId: null });
  }

  const [row] = await db.select().from(box).where(eq(box.id, boxId)).limit(1);
  if (!row) return deny('unknown_box', { boxId });
  if (row.archivedAt) {
    return deny('archived', { boxId, operatorId: row.operatorId, branchId: row.branchId });
  }
  if (!hashesMatch(row.secretHash, sha256Hex(secret))) {
    return deny('bad_secret', { boxId, operatorId: row.operatorId, branchId: row.branchId });
  }
  if (row.status === 'disabled') {
    /**
     * Reachable only for a box disabled before S2-04's revocation fix, or one
     * whose secret was restored by hand: disabling now drops `secret_hash`, so
     * a disabled box fails the check above and gets a 401 it knows how to act
     * on. Kept because the status is still the more informative answer where
     * the credential genuinely is this box's — and because the agent must not
     * be the only thing standing between a disabled box and service.
     */
    return deny(
      'disabled',
      { boxId, operatorId: row.operatorId, branchId: row.branchId },
      new AppError(403, 'BOX_DISABLED', 'This box has been taken out of service'),
    );
  }

  // One bucket for everything this box does. Generous — a box polls for
  // commands every few seconds — and still a ceiling, so a box stuck in a
  // retry loop cannot turn itself into the api's largest caller.
  await limitPrincipal(db, `box:${boxId}`, settings.boxRateMax, 60);

  return {
    boxId: row.id,
    operatorId: row.operatorId,
    branchId: row.branchId,
    name: row.name,
    slot: row.slot,
    role: row.role,
    status: row.status,
    currentEpoch: row.currentEpoch,
    syncPublicKey: row.syncPublicKey,
    lastStatus: (row.lastStatus ?? null) as Record<string, unknown> | null,
  };
}

// --- Registration -----------------------------------------------------------

export interface RegisterContext extends OpContext {
  ip: string;
}

/**
 * Redeem a claim code for the box's own secret.
 *
 * **Single use, and what that costs.** The hash is nulled the moment it is
 * redeemed, and the secret is returned once and never stored in readable form.
 * So a registration whose ANSWER is lost on the way back — a dropped response
 * from Render to Phuket — leaves a box with no credential and a code that no
 * longer works. That is a deliberate trade rather than an oversight: the
 * alternative is either storing the secret so it can be handed out again, or
 * leaving a redeemed code alive for a window, and both turn a one-time
 * credential into a reusable one. The recovery is an administrator issuing a
 * new claim code, which takes seconds and is exactly what the Console shows a
 * box as needing: `registered_at` null and `status` unclaimed.
 */
/** The most a box may ask its series to move: ten days of the fastest selling. A guard, not a rule. */
const RECEIPT_MARGIN_LIMIT = 100_000;

/** What a `reset_store` result says, read defensively: it comes from a box. */
function restoredReceiptMargin(result: unknown): number {
  const margin = (result as { receiptMargin?: unknown } | null | undefined)?.receiptMargin;
  return typeof margin === 'number' && Number.isSafeInteger(margin) && margin > 0
    ? Math.min(margin, RECEIPT_MARGIN_LIMIT)
    : 0;
}

/** Every sale series on this box's stations, including one that has not issued a number yet. */
async function moveReceiptSeriesOn(tx: Tx, auth: BoxAuth, margin: number): Promise<void> {
  const stations = await tx
    .select({ id: station.id, prefix: station.codePrefix, branchId: station.branchId })
    .from(station)
    .where(and(eq(station.boxId, auth.boxId), isNull(station.archivedAt)));
  for (const held of stations) {
    if (!held.prefix) continue;
    await tx
      .insert(receiptSeries)
      .values({
        id: newId(),
        operatorId: auth.operatorId,
        branchId: held.branchId,
        stationId: held.id,
        series: held.prefix,
        kind: 'sale',
        nextSeq: 1 + margin,
      })
      .onConflictDoUpdate({
        target: [receiptSeries.stationId, receiptSeries.series, receiptSeries.kind],
        set: { nextSeq: sql`${receiptSeries.nextSeq} + ${margin}` },
      });
  }
}

export async function registerBox(
  db: Db,
  input: BoxRegisterRequest,
  ctx: RegisterContext,
): Promise<BoxRegisterResponse> {
  const settings = boxSettings();
  const normalised = normaliseClaimCode(input.claimCode);
  const claimHash = sha256Hex(normalised);

  /**
   * Counted per code rather than per IP: the thing being guessed is the code,
   * and a box registers from whatever address its mall connection has today.
   * The key is the hash, so nothing derived from the code itself is written
   * into the throttle table.
   */
  await limitPrincipal(db, `box-claim:${claimHash.slice(0, 16)}`, 10, 900);

  const [candidate] = await db
    .select()
    .from(box)
    .where(and(eq(box.claimCodeHash, claimHash), isNull(box.archivedAt)))
    .limit(1);

  if (!candidate) {
    /**
     * A claim-code miss NAMES NOTHING (SCRUM-376), so the address is all
     * there is to count it against — the code is the whole credential and a
     * wrong one identifies no box. The ceiling is raised to match what an
     * address on this platform actually is: a mall's NAT shared by every box
     * and till in the park, never one machine. The per-code bucket above is
     * the tight one, and it is the one guarding the thing being guessed.
     */
    await limitPrincipal(db, `box-claim-miss:${ctx.ip}`, 200, 900);
    throw new AppError(
      401,
      'BOX_CLAIM_INVALID',
      'That claim code is not recognised, or it has already been used',
    );
  }
  if (input.expectedBoxId && input.expectedBoxId !== candidate.id) {
    // Before anything is spent: the store this claim is for belongs to another box.
    throw new AppError(
      409,
      'BOX_CLAIM_OTHER_BOX',
      'That claim code belongs to a different box from the store on this machine',
    );
  }
  if (candidate.claimCodeExpiresAt && candidate.claimCodeExpiresAt <= new Date()) {
    // Cleared as well as refused: an expired code left in the column is a
    // credential sitting in the database that nothing will ever honour.
    await db
      .update(box)
      .set({ claimCodeHash: null, claimCodeExpiresAt: null })
      .where(and(eq(box.id, candidate.id), eq(box.claimCodeHash, claimHash)));
    throw new AppError(401, 'BOX_CLAIM_EXPIRED', 'That claim code has expired — ask for a new one');
  }
  if (candidate.status === 'disabled') {
    throw new AppError(403, 'BOX_DISABLED', 'This box has been taken out of service');
  }

  const secret = mintSecret();
  /**
   * The sync keypair's public half, when the agent minted one (S2-05).
   *
   * Registration is its ordinary door: a box generates the pair at first start
   * and hands over the half the cloud needs to VERIFY its events. Optional,
   * because an agent older than the sync core still has to be able to register
   * — and a box with no key here simply cannot push until it presents one on a
   * heartbeat or through `/box/v1/sync/key`.
   */
  const syncKey = input.syncPublicKey ? normaliseSyncPublicKey(input.syncPublicKey) : null;

  return withTx(db, ctx, 'box.register', async (tx) => {
    const updated = await tx
      .update(box)
      .set({
        secretHash: sha256Hex(secret),
        ...(syncKey
          ? {
              syncPublicKey: syncKey.pem,
              syncKeyAlgorithm: input.syncKeyAlgorithm ?? 'ed25519',
              syncKeyRegisteredAt: new Date(),
            }
          : {}),
        claimCodeHash: null,
        claimCodeExpiresAt: null,
        registeredAt: new Date(),
        agentVersion: input.agentVersion,
        hostname: input.hostname ?? candidate.hostname,
        /**
         * Registered is not the same as alive. The first heartbeat is what
         * makes a box online, and until it arrives `offline` is the honest
         * answer — the Console must be able to show a box that registered and
         * then never said another word.
         */
        status: candidate.status === 'unclaimed' ? 'offline' : candidate.status,
      })
      // Still conditioned on the code: two registrations racing on the same
      // code must not both mint a secret, and the loser has to be told.
      .where(and(eq(box.id, candidate.id), eq(box.claimCodeHash, claimHash)))
      .returning();

    let row = updated[0];
    if (!row) {
      throw new AppError(
        409,
        'BOX_CLAIM_CONSUMED',
        'That claim code was used a moment ago — ask for a new one',
      );
    }

    /**
     * SCRUM-447 — A BOX REGISTERED AGAIN ONTO A STORE THAT KEEPS NO JOURNAL
     * FOR IT gets a fresh journal epoch.
     *
     * Its current epoch is the one an earlier store sealed under, and a new
     * store starting there seals at addresses this platform already holds
     * (refused, or filed as replays). So when the box has registered before
     * and its store says it keeps no journal for it (`journalsKept`), the
     * epoch moves on here, in the registration's own transaction, and the old
     * epoch's cursor is closed exactly as a store reset closes it — whatever
     * the set-aside store still held comes back as `epoch_regressed`, set
     * aside for a person, never applied on the new journal.
     *
     * Only on the box's word: an agent that does not send `journalsKept`, or
     * a store that names this box (the virtual box on every redeploy, a Pi
     * whose credential file was lost but whose store was not), keeps its
     * epoch and its journal as before.
     */
    let journalFresh = false;
    if (input.journalsKept && !input.journalsKept.includes(row.id)) {
      const usedBefore =
        candidate.registeredAt !== null ||
        (
          await tx
            .select({ id: syncCursor.id })
            .from(syncCursor)
            .where(and(eq(syncCursor.boxId, row.id), eq(syncCursor.journalEpoch, row.currentEpoch)))
            .limit(1)
        ).length > 0;
      if (usedBefore) {
        const previousEpoch = row.currentEpoch;
        const [minted] = await tx
          .update(box)
          .set({ currentEpoch: sql`${box.currentEpoch} + 1` })
          .where(and(eq(box.id, row.id), eq(box.currentEpoch, previousEpoch)))
          .returning();
        // The epoch moved under this registration (a reset completing in the
        // same instant): the box is not told an epoch is fresh that may not be.
        if (!minted) {
          throw new AppError(
            409,
            'BOX_EPOCH_MOVED',
            'This box’s journal changed while it registered — ask for a new claim code',
          );
        }
        await closeCursorEpoch(tx, row.id, previousEpoch);
        row = minted;
        journalFresh = true;
      }
    }

    /**
     * Onto the ring as well as into the column (S2-07a).
     *
     * This is the door the virtual box comes through on every boot, and the
     * ring exists for what happens on the boot AFTER this one: the key written
     * here is the one that will have signed whatever is still queued when the
     * box restarts. Recorded here or it is not recorded at all.
     */
    if (syncKey) {
      await recordSyncKey(tx, {
        boxId: row.id,
        publicKeyPem: syncKey.pem,
        algorithm: input.syncKeyAlgorithm ?? 'ed25519',
        epoch: row.currentEpoch,
      });
    }

    await audit.record(tx, {
      // No person did this: a machine redeemed a code a person issued. Who
      // issued it is on the `box.claim_code_issue` row.
      actorAccountId: null,
      operatorId: row.operatorId,
      branchId: row.branchId,
      action: 'box.register',
      entityType: 'box',
      entityId: row.id,
      before: {
        status: candidate.status,
        registeredAt: candidate.registeredAt?.toISOString() ?? null,
        epoch: candidate.currentEpoch,
      },
      after: {
        slot: row.slot,
        role: row.role,
        hostname: row.hostname,
        agentVersion: row.agentVersion,
        epoch: row.currentEpoch,
        journalFresh,
        // The fingerprint, never the key itself: the public half is public and
        // is still noise in an audit row, and the fingerprint is what a person
        // compares against what the box says it holds.
        syncKeyFingerprint: syncKey?.fingerprint ?? null,
        ip: ctx.ip,
      },
      requestId: ctx.requestId,
    });

    return {
      boxId: row.id,
      secret,
      name: row.name,
      slot: row.slot,
      role: row.role,
      branchId: row.branchId,
      operatorId: row.operatorId,
      epoch: row.currentEpoch,
      ...(journalFresh ? { journalFresh: true } : {}),
      heartbeatIntervalS: settings.heartbeatIntervalS,
      minSupportedAgentVersion: settings.minAgentVersion,
    };
  });
}

/**
 * Issue a claim code for a box and return it once.
 *
 * The plaintext is returned to the caller and never logged, never audited and
 * never stored: the row keeps its hash and its expiry, which is everything
 * needed to honour it and nothing needed to use it.
 *
 * **Issuing a code also drops the box's live secret, and that is the point.**
 * The Console puts this button next to a box somebody is worried about, and an
 * administrator pressing the only control available to them when a Pi has
 * walked out of the mall believes it cut that Pi off. Now it does. The cost is
 * that re-claiming a HEALTHY box takes it off the air until it registers
 * again, which is seconds and is what was being asked for anyway — of the four
 * reasons to issue a code (first setup, recovery after a lost registration
 * answer, swapping the hardware in a slot, cutting off a stolen box) three
 * have no working secret to lose and the fourth wants it gone.
 */
export async function issueClaimCode(
  exec: Exec,
  boxId: string,
  opts: { ttlSeconds?: number; issuedByAccountId?: string | null; requestId?: string | null } = {},
): Promise<{ code: string; expiresAt: Date }> {
  const settings = boxSettings();
  const code = mintClaimCode();
  const expiresAt = new Date(Date.now() + (opts.ttlSeconds ?? settings.claimCodeTtlS) * 1000);
  const updated = await exec
    .update(box)
    .set({
      claimCodeHash: sha256Hex(normaliseClaimCode(code)),
      claimCodeExpiresAt: expiresAt,
      secretHash: null,
    })
    .where(and(eq(box.id, boxId), isNull(box.archivedAt)))
    .returning({ id: box.id, operatorId: box.operatorId, branchId: box.branchId, slot: box.slot });
  const row = updated[0];
  if (!row) throw new AppError(404, 'BOX_NOT_FOUND', 'No such box');
  await audit.record(exec, {
    actorAccountId: opts.issuedByAccountId ?? null,
    operatorId: row.operatorId,
    branchId: row.branchId,
    action: 'box.claim_code_issue',
    entityType: 'box',
    entityId: row.id,
    after: { slot: row.slot, expiresAt: expiresAt.toISOString(), secretRevoked: true },
    requestId: opts.requestId ?? null,
  });
  return { code, expiresAt };
}

// --- Heartbeat --------------------------------------------------------------

interface DeviceRow {
  id: string;
  kind: string;
  label: string;
  address: string | null;
}

export async function recordHeartbeat(
  db: Db,
  auth: BoxAuth,
  input: BoxHeartbeatRequest,
  ctx: OpContext,
  env?: Pick<Env, 'STAFF_OFFLINE_SIGN_IN'>,
): Promise<BoxHeartbeatAck> {
  const settings = boxSettings();
  const receivedAt = new Date();
  const reportedAt = new Date(input.reportedAt);
  const clockOffsetMs = reportedAt.getTime() - receivedAt.getTime();

  /**
   * Two rules, doing two different jobs.
   *
   * The skew bound says the box's clock is too far out to be worth recording
   * at all; refusing is also what stops a box banking a far-future timestamp
   * and locking itself out of the monotonic rule below for as long as that
   * timestamp stands. Fifteen minutes is generous for a machine that is
   * supposed to run NTP, and short enough that a box that got it wrong
   * recovers on its own.
   *
   * The refusal carries this side's time in its details (SCRUM-402), because
   * it is the one answer a box whose clock is hours out is sure to get: the
   * box measures itself against it exactly as it would against an accepted
   * heartbeat's `serverTime`, and its next heartbeat reports the platform's
   * time and is accepted. A Pi that came back from a power cut with no clock
   * battery and no NTP used to be refused here for good, and showed offline.
   */
  if (Math.abs(clockOffsetMs) > settings.maxClockSkewS * 1000) {
    const details: BoxClockSkewDetails = {
      serverTime: receivedAt.toISOString(),
      clockOffsetMs,
      maxClockSkewS: settings.maxClockSkewS,
    };
    throw new AppError(
      400,
      BOX_CLOCK_SKEW_ERROR,
      `This box's clock is ${Math.round(clockOffsetMs / 1000)}s from the server's — measure it against serverTime in the details and report again`,
      details,
    );
  }
  /**
   * And the monotonic rule is the replay defence: a heartbeat captured off the
   * wire and sent again would otherwise keep a box that has been unplugged
   * looking alive, which is the one lie this whole table exists to catch.
   *
   * This refusal says what time it is and where the watermark stands
   * (SCRUM-402), because a box that corrects its clock meets it after every
   * restart: it left the watermark on the platform's time, and a new process
   * reports from a floor of nothing — its raw clock, after a reboot, a few
   * minutes behind. Told nothing, it was refused on every heartbeat until
   * real time passed the watermark, and shown offline. Told this, it measures
   * itself against `serverTime`, reports after the watermark, and is accepted
   * on its next heartbeat. The defence loses nothing: a replayed heartbeat is
   * refused as before, and learns only a time its own box sent.
   */
  const watermark = readWatermark(auth.lastStatus);
  if (watermark !== null && reportedAt.getTime() <= watermark) {
    const details: BoxHeartbeatStaleDetails = {
      serverTime: receivedAt.toISOString(),
      lastAcceptedReportedAt: new Date(watermark).toISOString(),
    };
    throw new AppError(
      409,
      BOX_HEARTBEAT_STALE_ERROR,
      'A heartbeat at or before the last one accepted from this box — report after lastAcceptedReportedAt in the details',
      details,
    );
  }

  const owned = (await db
    .select({ id: device.id, kind: device.kind, label: device.label, address: device.address })
    .from(device)
    .where(and(eq(device.boxId, auth.boxId), isNull(device.archivedAt)))) as DeviceRow[];
  const byId = new Map(owned.map((d) => [d.id, d]));
  const byAddress = new Map(owned.filter((d) => d.address).map((d) => [d.address!, d]));

  const matched: Array<{ row: DeviceRow; report: (typeof input.devices)[number] }> = [];
  const discovered: Array<Record<string, unknown>> = [];
  for (const report of input.devices) {
    // By id first, then by the address the box found it on. Both lookups are
    // over devices of THIS box only, so a report can never reach another
    // counter's printer however it is addressed.
    const row = (report.id ? byId.get(report.id) : undefined) ?? (report.address ? byAddress.get(report.address) : undefined);
    if (row) matched.push({ row, report });
    else {
      discovered.push({
        deviceAddress: report.address ?? null,
        kind: report.kind ?? null,
        model: report.model ?? null,
        reachability: report.reachability,
      });
    }
  }

  /**
   * The outbox, from whichever side can see it (S2-05).
   *
   * A Pi keeps its queue in a SQLite file we cannot reach, so what it reports
   * is the only source and it wins. The virtual box's store IS this database,
   * so where the box says nothing, `edge.box_outbox` answers — which is what
   * makes "toggle offline, create three members, restart the api, the depth is
   * still three" demonstrable without the agent having to remember to report.
   *
   * The AGE matters as much as the depth: a depth of three that is four hours
   * old is a broken sync path, and a depth of three that is four seconds old is
   * a busy counter. Only the age separates them, and it is what the watchdog's
   * `sync.stale` rule reads.
   */
  const ourView = await boxOutboxState(db, auth.boxId);
  const outboxDepth = input.outboxDepth ?? ourView.depth;
  const oldestUnackedAgeS =
    input.oldestUnackedS ??
    (ourView.oldestCreatedAt
      ? Math.max(0, Math.round((receivedAt.getTime() - ourView.oldestCreatedAt.getTime()) / 1000))
      : null);

  /**
   * A box handing over a public key it has and we have not (S2-05).
   *
   * The ordinary path is registration, and this is the one a box that
   * registered BEFORE the sync core still has: its claim code is spent, so
   * `/register` is closed to it for ever, and without this channel it could
   * never hand over a key and every batch it sent would be refused. Written
   * only when it differs, so the common case is a comparison and no write.
   */
  if (input.syncPublicKey) {
    try {
      const { pem, fingerprint } = normaliseSyncPublicKey(input.syncPublicKey);
      if (pem !== auth.syncPublicKey) {
        const rotated = auth.syncPublicKey !== null;
        await withTx(db, ctx, 'box.sync_key', async (tx) => {
          await tx
            .update(box)
            .set({ syncPublicKey: pem, syncKeyRegisteredAt: receivedAt })
            .where(eq(box.id, auth.boxId));
          // The third door, and the ring has to hear about it for the same
          // reason as the other two: the key being replaced here is the one
          // that signed whatever the box has not yet pushed.
          await recordSyncKey(tx, {
            boxId: auth.boxId,
            publicKeyPem: pem,
            epoch: auth.currentEpoch,
          });
          await audit.record(tx, {
            actorAccountId: null,
            operatorId: auth.operatorId,
            branchId: auth.branchId,
            action: rotated ? 'box.sync_key_rotate' : 'box.sync_key_register',
            entityType: 'box',
            entityId: auth.boxId,
            after: { keyFingerprint: fingerprint, slot: auth.slot, via: 'heartbeat' },
            requestId: ctx.requestId,
          });
        });
        auth.syncPublicKey = pem;
      }
    } catch (err) {
      // A key we cannot read must not cost the box its heartbeat: it would
      // then look offline as well as unable to sync, which is one fault
      // reported as two.
      ctx.log?.warn({ err, boxId: auth.boxId }, 'a box presented an unreadable sync public key');
    }
  }

  /**
   * The box's clock as the BOX measured it, where it says (SCRUM-402).
   *
   * An agent that corrects its clock sends a `reportedAt` that is already the
   * platform's time, so the difference computed above is what the correction
   * left over plus the time on the wire — near zero for a Pi whose own clock
   * is twelve hours out. What that Pi measured is what Health and the
   * Console's drawer have to show, so a declared measurement is the
   * `clockOffsetMs` recorded, with when the box took it. Where the box
   * declares none — nothing measured since it booted, when its `reportedAt` IS
   * its raw clock — or is an agent too old to say, this side's computation
   * stands, as it always did, taken now.
   */
  const declaredOffsetMs = input.clock?.offsetMs ?? null;
  const recordedOffsetMs = declaredOffsetMs ?? clockOffsetMs;
  const clockMeasuredAt =
    declaredOffsetMs !== null && input.clock?.measuredAt
      ? input.clock.measuredAt
      : receivedAt.toISOString();

  const lastStatus = scrubDetail({
    ...(input.stoppedDays && outboxDepth === 0 && ourView.depth === 0 ? { stoppedDays: input.stoppedDays } : {}),
    reportedAt: reportedAt.toISOString(),
    receivedAt: receivedAt.toISOString(),
    clockOffsetMs: recordedOffsetMs,
    /** `box` when the box declared it, `platform` when it is this side's computation. */
    clockMeasuredBy: declaredOffsetMs !== null ? 'box' : 'platform',
    clockMeasuredAt,
    agentVersion: input.agentVersion,
    uptimeS: input.uptimeS ?? null,
    tempC: input.tempC ?? null,
    outboxDepth,
    oldestUnackedAgeS,
    configVersion: input.configVersion ?? null,
    offline: input.offline ?? false,
    devices: matched.map(({ row, report }) => ({
      id: row.id,
      kind: row.kind,
      label: row.label,
      reachability: report.reachability,
      paperStatus: report.paperStatus ?? 'unknown',
      lastError: report.lastError ?? null,
      /**
       * A scanner the box reads itself (SCRUM-700): whether it sees the
       * cradle, has it open, and when the last code came through — what the
       * Console's device panel shows beside the row. Only when the box sent
       * it, and only on a row of THIS box's, like the rest of the report.
       */
      ...(report.scanner ? { scanner: report.scanner } : {}),
    })),
    /** Addresses the box can see that no device row claims — a wizard hint. */
    discovered,
    leases: input.leases,
    errors: input.errors,
    /**
     * What the booth on this box is doing, when there is one (S2-07a).
     *
     * Stored whole, under the key the box sent it under, and **only when it
     * sent one**: the block is absent from every till's heartbeat, and putting
     * an object of nulls here would give the Health page a booth to report on
     * for a box that has none. The agent's own rule is the same one — a box
     * whose bundle names no station of kind `booth` sends no block rather than
     * a block full of nulls.
     *
     * Nothing in it names a person. `rostered` is a boolean (today's roster
     * names somebody) and never who (SCRUM-694; an older agent's retired
     * `staffSignedIn` is a boolean too), and `dailyCapsReached` holds
     * `booth.booth_prize` ids, which are
     * configuration. That is what lets it sit on `box.last_status`, which the
     * Console reads over somebody's shoulder in a back office.
     */
    ...(input.booth ? { booth: input.booth } : {}),
    /**
     * The offline copies the box is holding (SCRUM-323), when it reports any.
     *
     * Stored whole under the key the box sent it under, for the same reason the
     * booth block is: two timestamps and a count, nothing that names a person
     * or quotes a record. It is the only way the Console can say how old a
     * box's cache is — `last_cache_applied_at` lives in the box's OWN store,
     * and a Pi's store is on the Pi.
     */
    ...(input.cache ? { cache: input.cache } : {}),
    ...(input.storage ? { storage: input.storage } : {}),
  }) as Record<string, unknown>;

  await withTx(db, ctx, 'box.heartbeat', async (tx) => {
    await tx.insert(boxHeartbeat).values({
      id: newId(),
      boxId: auth.boxId,
      receivedAt,
      reportedAt,
      clockOffsetMs: asPgInteger(recordedOffsetMs),
      agentVersion: input.agentVersion,
      uptimeS: input.uptimeS ?? null,
      tempC: input.tempC ?? null,
      outboxDepth,
      payload: lastStatus as never,
    });

    for (const { row, report } of matched) {
      await tx
        .update(device)
        .set({
          reachability: report.reachability,
          paperStatus: report.paperStatus ?? 'unknown',
          lastError: report.lastError ?? null,
          lastSeenAt: receivedAt,
        })
        // The box id is in the WHERE and comes from the credential: the scope
        // is enforced by the statement, not only by the lookup above.
        .where(and(eq(device.id, row.id), eq(device.boxId, auth.boxId)));
    }

    await tx
      .update(box)
      .set({
        lastHeartbeatAt: receivedAt,
        lastStatus: lastStatus as never,
        agentVersion: input.agentVersion,
        // The watchdog decides `offline`; a box saying anything at all is
        // what decides `online`. `disabled` is a person's decision and is
        // never moved by a machine.
        status: auth.status === 'disabled' ? auth.status : 'online',
      })
      .where(eq(box.id, auth.boxId));
  });

  const bundle = await configBundle(db, auth, env);
  const pending = await countPendingCommands(db, auth.boxId);

  /**
   * The box reporting a config version it has applied, where the last one we
   * saw was different, is the only moment anybody can say "this box is now
   * running what it was told to". It belongs in `ops_run` rather than in the
   * audit log: nobody changed a record, a machine finished a job.
   */
  const previous = typeof auth.lastStatus?.configVersion === 'string' ? auth.lastStatus.configVersion : null;
  if (input.configVersion && input.configVersion !== previous) {
    await recordRun(db, {
      kind: 'device',
      name: 'device:box.config.applied',
      outcome: 'ok',
      startedAt: receivedAt,
      detail: {
        boxId: auth.boxId,
        slot: auth.slot,
        from: previous,
        to: input.configVersion,
        current: bundle.configVersion,
        stale: input.configVersion !== bundle.configVersion,
      },
      operatorId: auth.operatorId,
      branchId: auth.branchId,
      requestId: ctx.requestId ?? null,
    });
  }

  return {
    receivedAt: receivedAt.toISOString(),
    serverTime: receivedAt.toISOString(),
    clockOffsetMs,
    configVersion: bundle.configVersion,
    minSupportedAgentVersion: settings.minAgentVersion,
    heartbeatIntervalS: settings.heartbeatIntervalS,
    commandsPending: pending,
    epoch: auth.currentEpoch,
    devicesMatched: matched.length,
    devicesUnknown: discovered.length,
    dayStops: await counterDayInstructions(db, auth.operatorId, auth.branchId),
  };
}

/**
 * `box_heartbeat.clock_offset_ms` is a Postgres `integer`: about ±24 days in
 * milliseconds. A box booted from a card that never synced can measure itself
 * months out (SCRUM-402), and a heartbeat must not fail for saying so: the
 * number stays whole on `box.last_status` and in the row's payload, and the
 * column takes null.
 */
const PG_INTEGER_MAX = 2_147_483_647;

function asPgInteger(ms: number): number | null {
  return Number.isInteger(ms) && Math.abs(ms) <= PG_INTEGER_MAX ? ms : null;
}

function readWatermark(lastStatus: Record<string, unknown> | null): number | null {
  const reported = lastStatus?.reportedAt;
  if (typeof reported !== 'string') return null;
  const ms = Date.parse(reported);
  return Number.isFinite(ms) ? ms : null;
}

// --- Config bundle ----------------------------------------------------------

/**
 * Everything one box needs to run its counter, as one document with one
 * version over it.
 *
 * The version is a hash of the document rather than a counter, so it moves
 * when anything the box can see moves — a device's address, a payment route,
 * the branch's opening hours, the minimum agent version — and not only when
 * somebody remembers to increment a column. `station.config_version` is still
 * there and still shown: that is the number a person reads on the Console,
 * and this is the one a machine compares.
 */
export async function configBundle(db: Db, auth: BoxAuth, env?: Pick<Env, 'STAFF_OFFLINE_SIGN_IN'>): Promise<BoxConfigBundle> {
  const settings = boxSettings();

  const [branchRow] = await db.select().from(branch).where(eq(branch.id, auth.branchId)).limit(1);
  if (!branchRow) throw new AppError(404, 'BRANCH_NOT_FOUND', 'This box is not attached to a branch');

  const stationRows = await db
    .select()
    .from(station)
    .where(and(eq(station.boxId, auth.boxId), isNull(station.archivedAt)))
    .orderBy(asc(station.name));

  const assignments = stationRows.length
    ? await db
        .select({
          stationId: stationDevice.stationId,
          role: stationDevice.role,
          device,
        })
        .from(stationDevice)
        .innerJoin(device, eq(stationDevice.deviceId, device.id))
        .where(
          and(
            // Belt and braces: the join could only reach a device of another
            // box through a bad assignment, and a bad assignment must not
            // become a config bundle that reaches across counters.
            eq(device.boxId, auth.boxId),
            isNull(device.archivedAt),
            or(...stationRows.map((s) => eq(stationDevice.stationId, s.id))),
          ),
        )
        .orderBy(asc(stationDevice.role))
    : [];

  const devicesByStation = new Map<string, BoxConfigDevice[]>();
  for (const row of assignments) {
    const list = devicesByStation.get(row.stationId) ?? [];
    list.push({
      id: row.device.id,
      role: row.role,
      kind: row.device.kind,
      label: row.device.label,
      transport: row.device.transport,
      address: row.device.address,
      model: row.device.model,
      protocol: row.device.protocol,
      serialNumber: row.device.serialNumber,
      terminalId: row.device.terminalId,
      merchantId: row.device.merchantId,
      /**
       * The per-unit facts nothing about the model implies (S2-06): whether
       * this XP-80 is 576 or 512 dots per line, what band stock is loaded on
       * this 4B-2082A. The adapter re-lays a receipt out per device from
       * these, and `GS v 0` discards anything wider than the head without an
       * error, so a wrong number here loses the price column in silence.
       */
      settings: row.device.settings ?? undefined,
    });
    devicesByStation.set(row.stationId, list);
  }

  const readiness = await readStationsSellingReadiness(db, auth.operatorId, stationRows);
  const stations: BoxConfigStation[] = stationRows.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    codePrefix: s.codePrefix,
    capabilities: (s.capabilities ?? []) as string[],
    configVersion: s.configVersion,
    paymentRouting: s.paymentRouting ?? null,
    readiness: readiness.get(s.id),
    offlineWalletCapSatang: s.offlineWalletCapSatang,
    accessScope: s.accessScope,
    devices: devicesByStation.get(s.id) ?? [],
  }));

  // Public halves only, and only the ones still worth verifying against: a
  // retired key is dropped from the bundle once nothing it signed can still
  // be in a visitor's pocket. The rule lives in `usableSigningKeys` because
  // the offline-unlock path needs the same answer and once had its own.
  const signingKeys = await usableSigningKeys(db, { operatorId: auth.operatorId });

  const printTemplates = (
    await db
      .select()
      .from(printTemplate)
      .where(and(eq(printTemplate.branchId, branchRow.id), isNull(printTemplate.archivedAt)))
      .orderBy(asc(printTemplate.type))
  ).map((t) => ({
    id: t.id,
    type: t.type,
    name: t.name,
    showLogo: t.showLogo,
    headerText: t.headerText,
    footerText: t.footerText,
    fields: (t.fields ?? {}) as Record<string, boolean | undefined>,
    version: t.version,
  }));

  /**
   * OD-13 — THE PARK'S BAND KEY, to counter and gate boxes only.
   *
   * A counter with no internet mints the bands of the sales it takes, and a
   * gate checks them, with the same HMAC key the platform mints and checks
   * with — the same format both ways, so the gate cannot tell an offline band
   * from an online one. A box that runs only booths sells nothing and admits
   * nobody, so it is never sent the key (`boxCacheRole`). This document is
   * fetched over the box's own credential and never logged; a Pi writes it
   * with the credential's own permissions (`fileConfigCache`).
   */
  const role = await boxCacheRole(db, auth);
  const bandKey = role === 'counter' ? currentBandKey() : null;

  /**
   * SCRUM-1078 — the park's own gate wording, to a box that runs a gate, and
   * only once the park has changed something: a park nobody has edited sends
   * nothing, so its box keeps the built-in wording and this document — and its
   * version — are exactly what they were before. A change in the Console moves
   * `configVersion`, so the box pulls it on its next refresh, as a print
   * template does. An older box ignores the field.
   */
  const gateMessages = stationRows.some((s) => s.kind === 'gate')
    ? await gateMessagesForBox(db, branchRow.id)
    : null;

  // A newly commissioned till learns any active stop before its first offline sale.
  // Serialize that first configuration with the same business day's signature.
  const dayStops = stationRows.some(s => s.kind === 'till') ? await db.transaction(async tx => {
    const date = businessDate(new Date(), branchRow.timezone, parseDayStart(branchRow.businessDayStart));
    await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext(${'end_of_day:' + auth.branchId + ':' + date}))`);
    return counterDayInstructions(tx, auth.operatorId, auth.branchId);
  }) : undefined;
  const body = {
    ...(dayStops ? { dayStops } : {}),
    box: {
      id: auth.boxId,
      name: auth.name,
      slot: auth.slot,
      role: auth.role,
      epoch: auth.currentEpoch,
      status: auth.status,
    },
    branch: {
      id: branchRow.id,
      code: branchRow.code,
      name: branchRow.name,
      /**
       * A box restored from its credential file never re-registers — its claim
       * code is spent — so the config bundle is the only place it can learn
       * which operator it belongs to, and it needs that to stamp a station
       * session row (S2-05).
       */
      operatorId: branchRow.operatorId,
      timezone: branchRow.timezone,
      openingHours: branchRow.openingHours ?? null,
      businessDayStart: branchRow.businessDayStart,
    },
    stations,
    /**
     * The branch's print templates (S2-06).
     *
     * They ride the config bundle because that is what makes "toggle a field,
     * run a test print, see the change" work with no redeploy: they are part
     * of the hash below, so an edit changes `configVersion`, the next
     * heartbeat's ack differs from what the box has applied, and the box
     * pulls. A template cached anywhere else would be a second copy with its
     * own staleness.
     *
     * Archived rows are left out rather than sent with a flag: a box has no
     * use for a template nobody can pick, and `printFieldOn` reads an absent
     * template as "print every applicable field", which is the safe direction.
     */
    printTemplates,
    signingKeys,
    staffOfflineSignIn: env?.STAFF_OFFLINE_SIGN_IN ?? settings.staffOfflineSignIn,
    ...(bandKey ? { bandKey } : {}),
    ...(gateMessages ? { gateMessages } : {}),
    heartbeatIntervalS: settings.heartbeatIntervalS,
    minSupportedAgentVersion: settings.minAgentVersion,
  };

  return { configVersion: sha256Hex(JSON.stringify(body)).slice(0, 16), ...body };
}

// --- What a box's offline cache is for ---------------------------------------

/**
 * What a box's offline cache has to serve, read off the stations it drives
 * (SCRUM-412). `cacheScopesOffered` in `sync.ts` turns the answer into scopes.
 *
 * `booth_only` — every live station on the box is a booth. A booth reads its
 * wheel and today's roster with no internet, and no staff at all: nobody signs
 * in at a booth since SCRUM-694, so its `staff` scope is served empty (which
 * also takes any hash an older release left off the Pi). It sells nothing,
 * looks nobody up and unlocks no till, so a box like this is not sent the
 * operator's members, the branch's prices, its bookings and bands, or anybody
 * who works at a counter.
 *
 * `counter` — anything with a till, a kiosk, a gate or a display on it, alone
 * or beside a booth. It is sent what every box was sent before this existed,
 * which already carries the booth's data when there is a booth.
 *
 * **Decided by the stations, not by `box.role`.** The role is what somebody
 * chose when the box was added and can be edited freely; a station is what
 * actually runs there, and a till moved onto a "booth" box needs the till's
 * cache from its first pull. The role is read in one case only: a box with no
 * live station yet. The Console adds a booth box before its booth — the Pi
 * has to report its devices first — and a box declared `booth` gets the
 * booth's answer in that window instead of the member list, which would
 * otherwise stay on its disk after the booth arrived: a box replaces the
 * scopes a pull carries and keeps the ones it does not. Any other box with no
 * station keeps the full answer, as before.
 */
export type BoxCacheRole = 'booth_only' | 'counter';

export async function boxCacheRole(
  db: Db,
  auth: Pick<BoxAuth, 'boxId' | 'role'>,
): Promise<BoxCacheRole> {
  const kinds = await db
    .selectDistinct({ kind: station.kind })
    .from(station)
    .where(and(eq(station.boxId, auth.boxId), isNull(station.archivedAt)));
  if (kinds.length === 0) return auth.role === 'booth' ? 'booth_only' : 'counter';
  return kinds.every((k) => k.kind === 'booth') ? 'booth_only' : 'counter';
}

// --- Commands ---------------------------------------------------------------

async function countPendingCommands(db: Db, boxId: string): Promise<number> {
  const rows = await db.execute<{ pending: string }>(
    sql`select count(*)::text as pending from edge.box_command
        where box_id = ${boxId} and state = 'queued'
          and (expires_at is null or expires_at > now())`,
  );
  return Number(rows.rows[0]?.pending ?? 0);
}

/**
 * Snake case, because this one is read straight off the driver: the claim below
 * has to be a single `update … returning`, which Drizzle's query builder cannot
 * express with `for update skip locked` in its subquery.
 */
interface RawCommandRow extends Record<string, unknown> {
  id: string;
  kind: BoxCommandKind;
  payload: unknown;
  action_id: string | null;
  attempts: number;
  expires_at: Date | null;
  created_at: Date;
}

/**
 * Hand out the oldest queued commands for this box, and mark them taken in the
 * same statement.
 *
 * `for update skip locked` rather than a read followed by a write: two polls
 * arriving together — the heartbeat's follow-up and the timer's — must not
 * both be handed the same test print. `attempts` is incremented rather than
 * assumed to be one, so a box stuck taking a command it never finishes shows
 * up as a number climbing instead of as silence.
 *
 * `kinds` narrows what may be claimed (SCRUM-328). An offline box polls for
 * `go_online` alone — it is the one command that can reach a box that has
 * stopped listening to everything else — and the filter is here, on the claim,
 * so that everything it did not ask for stays `queued` rather than being
 * handed to a box that would not run it. Absent means every kind.
 */
export async function pollCommands(
  db: Db,
  auth: BoxAuth,
  max: number,
  kinds?: readonly BoxCommandKind[],
  ctx: OpContext = {},
): Promise<BoxCommandHandout[]> {
  const polled = await db.transaction(async (tx) => {
    // A test print queued for a box that was offline all week must not fire
    // when it finally wakes up. Expiring them here rather than in a sweep
    // means it is true at the only moment it matters. Deliberately not
    // narrowed by `kinds`: a command is out of time whatever this poll came
    // for, and leaving stale rows queued because an offline box asked for
    // something else is how the late test print survives to fire.
    const expired = await tx.execute<ExpiredCommandRow>(
      sql`update edge.box_command set state = 'expired', finished_at = now(), updated_at = now()
          where box_id = ${auth.boxId} and state = 'queued'
            and expires_at is not null and expires_at <= now()
          returning id, kind, claimed_at, payload->>'printJobId' as print_job_id`,
    );
    await closeUncollectedPrintJobs(tx, expired.rows);
    /**
     * `sql.param`, not the array on its own: an array interpolated bare into a
     * template is flattened into one placeholder per element, which is a
     * different query and not a valid one under `any(…::text[])`. This binds
     * the whole list as a single array parameter.
     */
    const onlyKinds = kinds?.length ? sql` and kind = any(${sql.param([...kinds])}::text[])` : sql``;
    /**
     * THE ORDER IS SET BY THE FINAL SELECT, NOT BY THE SUBQUERY. Do not fold
     * this back into a bare `update … returning`.
     *
     * The inner `order by` only decides WHICH rows the `limit` takes, the
     * oldest ones. It says nothing about the order the rows come back in.
     * Postgres plans `where id in (subquery)` as a join, and neither plan it
     * picks here keeps the subquery's order: a HashAggregate over the ids
     * then a primary-key lookup, or a hash semi-join. `returning` emits rows
     * in the order the update visited them, which is hash order of the ids
     * and effectively random. EXPLAIN shows this; an ordered test that
     * passes once proves nothing.
     *
     * The box runs a poll's commands one after another, in the order it is
     * handed them. So without the outer `order by`, a `config_apply` queued
     * ahead of a `test_print` (SCRUM-472) could run second, and the box would
     * print the template as it was before the save. The same goes for any two
     * commands queued for one box in sequence.
     *
     * A data-modifying CTE with an ordered select over it is the one place the
     * order can be guaranteed. It is done in SQL rather than by sorting in JS
     * because `created_at` has microsecond precision and a JS `Date` keeps
     * milliseconds. `id` breaks a tie, in the claim as well as the handout, so
     * the same queue always gives the same batch in the same order.
     */
    const claimed = await tx.execute<RawCommandRow>(
      sql`with claimed as (
            update edge.box_command
               set state = 'running', claimed_at = now(), attempts = attempts + 1, updated_at = now()
             where id in (
               select id from edge.box_command
                where box_id = ${auth.boxId} and state = 'queued'
                  and (expires_at is null or expires_at > now())${onlyKinds}
                order by created_at, id
                limit ${max}
                for update skip locked
             )
         returning id, kind, payload, action_id, attempts, expires_at, created_at
          )
          select id, kind, payload, action_id, attempts, expires_at, created_at
            from claimed
           order by created_at, id`,
    );
    return {
      expiredTerminal: expired.rows.filter((row) => row.kind === 'terminal_sale').map((row) => row.id),
      handout: claimed.rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        payload: row.payload ?? null,
        actionId: row.action_id,
        attempts: row.attempts,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        createdAt: new Date(row.created_at).toISOString(),
      })),
    };
  });
  /**
   * SCRUM-979 — a card SALE or VOID that ran out of time in this box's queue
   * settles its payment now, not when somebody next reads it: a SALE frees its
   * sale, a refund's VOID falls back to cash. After the transaction above, not
   * in it: that statement holds the commands' locks, and the attempt's lock
   * has to be taken before a command's (`settleExpiredTerminalCommands`).
   */
  if (polled.expiredTerminal.length) await settleExpiredTerminalCommands(db, ctx, polled.expiredTerminal);
  return polled.handout;
}

/**
 * Record what the box made of a command.
 *
 * Replay matters here more than anywhere else on this surface: a box whose
 * acknowledgement was lost retries, and `reset_store` mints a new journal
 * epoch. The exactly-once property is not a check-then-write — it is the
 * `where state = 'running'` on the update. A second result finds nothing to
 * move, reads the row back and answers `replayed`, and the epoch is minted in
 * the same transaction as the state change or not at all.
 */
export async function completeCommand(
  db: Db,
  auth: BoxAuth,
  commandId: string,
  input: BoxCommandResultRequest,
  ctx: OpContext,
): Promise<BoxCommandResultResponse> {
  const [existing] = await db
    .select()
    .from(boxCommand)
    .where(and(eq(boxCommand.id, commandId), eq(boxCommand.boxId, auth.boxId)))
    .limit(1);
  // Scoped to this box: a command of another box is simply not found, which
  // is also the right answer to somebody probing for command ids.
  if (!existing) throw new AppError(404, 'BOX_COMMAND_NOT_FOUND', 'No such command for this box');

  if (existing.state !== 'running') {
    if (existing.state === 'queued') {
      throw new AppError(
        409,
        'BOX_COMMAND_NOT_CLAIMED',
        'This command has not been handed out — poll for it first',
      );
    }
    return { id: existing.id, state: existing.state, replayed: true, epoch: auth.currentEpoch };
  }

  const finishedAt = new Date();
  const outcome = await withTx(db, ctx, `box.command.${existing.kind}`, async (tx) => {
    // SCRUM-972 — the attempt's lock first, in the read-time recovery's order.
    await lockAttemptOfTerminalCommand(tx, auth.operatorId, existing);
    const updated = await tx
      .update(boxCommand)
      .set({
        state: input.state,
        finishedAt,
        result: (input.result ?? null) as never,
        errorCode: input.errorCode ?? null,
        errorMessage: input.errorMessage ?? null,
      })
      .where(and(eq(boxCommand.id, commandId), eq(boxCommand.state, 'running')))
      .returning({ id: boxCommand.id, state: boxCommand.state });
    if (!updated[0]) return { replayed: true as const, epoch: auth.currentEpoch, settled: null };
    /**
     * SCRUM-972 / SCRUM-979 — a terminal command settles its attempt in this
     * transaction: a SALE the box proves it never sent frees the sale now,
     * one that may have reached the terminal waits for a person, and one the
     * box acknowledged with the terminal's answer on it takes that answer when
     * the result post never landed. Never a second SALE or VOID. In a
     * savepoint: what the box did is recorded whatever the settlement meets,
     * and the read-time net and the payments sweep try the settlement again.
     */
    let settled: TerminalSettled | null = null;
    if (existing.kind === 'terminal_sale') {
      try {
        settled = await tx.transaction((sp) => settleEndedTerminalCommand(sp, ctx, auth.operatorId, existing.id));
      } catch (err) {
        ctx.log?.error({ err, commandId: existing.id }, 'a terminal command could not settle its payment');
      }
    }

    let epoch = auth.currentEpoch;
    if (existing.kind === 'reset_store' && input.state === 'succeeded') {
      const bumped = await tx
        .update(box)
        .set({ currentEpoch: sql`${box.currentEpoch} + 1` })
        .where(eq(box.id, auth.boxId))
        .returning({ currentEpoch: box.currentEpoch });
      epoch = bumped[0]?.currentEpoch ?? auth.currentEpoch;
      /**
       * The old journal's cursor row is CLOSED, never deleted (S2-05): it is
       * what makes a batch replayed from the wiped store recognisable as a
       * regression rather than as a set of sequence numbers that happen to
       * collide with live ones. Closing it in the same transaction as the
       * epoch bump is what keeps the two from ever disagreeing.
       */
      await closeCursorEpoch(tx, auth.boxId, auth.currentEpoch);
      /**
       * And the ring goes with the journal (S2-07a).
       *
       * A push verifies against any key this box has not had retired, which is
       * what lets a restart with a full outbox sync. A store reset says the
       * opposite: the queue is gone and nothing sealed before this moment is
       * expected again, so every old key is closed and only the one the box is
       * registered with now stays — it is still signing with it, and retiring
       * that would refuse its next push rather than its last one.
       */
      const retiredKeys = await retireSyncKeys(tx, {
        boxId: auth.boxId,
        reason: 'store_reset',
        keepPublicKeyPem: auth.syncPublicKey,
      });
      /**
       * SCRUM-719 — A RESTORED BOX'S NUMBERS. Sales made after the copy the box
       * came back from may be lost to the platform and still in a guest's hand,
       * and this series has never heard of them. The box moved its own counters
       * on when it was restored; this moves the platform's, so the first online
       * sale after the reset does not print one of those numbers.
       */
      const receiptMargin = restoredReceiptMargin(input.result);
      if (receiptMargin > 0) await moveReceiptSeriesOn(tx, auth, receiptMargin);
      await audit.record(tx, {
        actorAccountId: existing.requestedByAccountId ?? null,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        action: 'box.epoch_reset',
        entityType: 'box',
        entityId: auth.boxId,
        before: { epoch: auth.currentEpoch },
        after: { epoch, commandId: existing.id, actionId: existing.actionId, retiredKeys, ...(receiptMargin > 0 ? { receiptMargin } : {}) },
        requestId: ctx.requestId,
      });
    }
    return { replayed: false as const, epoch, settled };
  });

  // SCRUM-979 — the terminal answer's run and write-backs, as the result route writes them.
  if (!outcome.replayed) await afterTerminalSettled(db, ctx.log, outcome.settled);

  if (!outcome.replayed) {
    /**
     * `recordRun` reads a thrown value's code and message and nothing else, so
     * an `AppError` is the cheapest honest carrier for what the box reported;
     * the status on it is never looked at.
     */
    await recordRun(db, {
      kind: 'device',
      name: `device:box.${existing.kind}`,
      outcome: input.state === 'succeeded' ? 'ok' : 'failed',
      startedAt: existing.claimedAt ?? existing.createdAt,
      finishedAt,
      detail: { boxId: auth.boxId, slot: auth.slot, commandId: existing.id, result: input.result ?? null },
      error:
        input.state === 'failed'
          ? new AppError(
              502,
              input.errorCode ?? 'BOX_COMMAND_FAILED',
              input.errorMessage ?? 'The box reported a failure',
            )
          : undefined,
      operatorId: auth.operatorId,
      branchId: auth.branchId,
      actionId: existing.actionId,
      requestId: ctx.requestId ?? null,
    });
  }

  return {
    id: existing.id,
    state: outcome.replayed ? existing.state : input.state,
    replayed: outcome.replayed,
    epoch: outcome.epoch,
  };
}

// --- What the watchdog and the retention sweep call -------------------------

export interface SilentBox {
  id: string;
  name: string;
  slot: string;
  branchId: string;
  operatorId: string;
  lastHeartbeatAt: Date | null;
  timezone: string;
  openingHours: unknown;
  /** False when the branch has never said when it opens — see `withinOpeningHours`. */
  duringOpeningHours: boolean;
}

/**
 * Move boxes that have stopped saying anything from `online` to `offline`.
 *
 * A box that has crashed cannot tell anybody it is down, so the silence is the
 * whole signal and something has to go looking for it. This is the seam the
 * watchdog job calls; it decides only what is true and leaves raising the
 * alert to the caller, because whether a silent box is worth waking somebody
 * for depends on whether the park is open — which is a branch's business hours,
 * not a fleet fact.
 */
export async function markSilentBoxesOffline(db: Db, offlineAfterS?: number): Promise<SilentBox[]> {
  const seconds = offlineAfterS ?? boxSettings().offlineAfterS;
  const transitioned = await db.execute<{ id: string }>(
    sql`update core.box set status = 'offline', updated_at = now()
         where status = 'online' and archived_at is null
           and (last_heartbeat_at is null or last_heartbeat_at < now() - ${`${seconds} seconds`}::interval)
     returning id`,
  );
  if (transitioned.rows.length === 0) return [];
  const ids = transitioned.rows.map((r) => r.id);
  const rows = await db
    .select({
      id: box.id,
      name: box.name,
      slot: box.slot,
      branchId: box.branchId,
      operatorId: box.operatorId,
      lastHeartbeatAt: box.lastHeartbeatAt,
      timezone: branch.timezone,
      openingHours: branch.openingHours,
    })
    .from(box)
    .innerJoin(branch, eq(box.branchId, branch.id))
    .where(or(...ids.map((id) => eq(box.id, id))));
  const at = new Date();
  return rows.map((row) => ({
    ...row,
    duringOpeningHours: withinOpeningHours(row.openingHours, row.timezone, at),
  }));
}

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * Is the park open right now, per the branch's own clock?
 *
 * Null opening hours mean nobody has said yet, and that is answered `false` —
 * "do not raise" rather than "raise all night". Guessing the other way would
 * page somebody at three in the morning about a box that is off because the
 * park is shut.
 */
export function withinOpeningHours(openingHours: unknown, timezone: string, at: Date): boolean {
  if (!openingHours || typeof openingHours !== 'object') return false;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(at);
  const read = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = read('weekday').slice(0, 3).toLowerCase();
  if (!WEEKDAY_KEYS.includes(weekday as (typeof WEEKDAY_KEYS)[number])) return false;
  const day = (openingHours as Record<string, unknown>)[weekday];
  if (!day || typeof day !== 'object') return false;
  const { open, close } = day as { open?: unknown; close?: unknown };
  if (typeof open !== 'string' || typeof close !== 'string') return false;
  const nowHm = `${read('hour').padStart(2, '0')}:${read('minute').padStart(2, '0')}`;
  // A close time earlier than the open time is a day that runs past midnight;
  // the park does not have one today, but a late party would.
  return close > open ? nowHm >= open && nowHm < close : nowHm >= open || nowHm < close;
}

/**
 * Delete heartbeats older than the retention window.
 *
 * One row a minute per box is around half a million a year each, so this table
 * is a retention problem from the day it exists. `box.last_heartbeat_at` and
 * `box.last_status` answer "is this box well right now" without touching it,
 * which is what makes throwing the history away after two weeks cheap.
 */
/**
 * Mark queued commands nobody came back for as `expired`.
 *
 * `pollCommands` does this too, but only for the box that is asking — which is
 * exactly the box that will never ask again. A test print queued for a Pi that
 * died on Monday sat `queued` for ever and showed as pending on the Devices
 * page indefinitely; this is the sweep that closes it. `box_command_expires_idx`
 * exists for this statement, and until now had no reader at all.
 *
 * It EXPIRES and never deletes. `box_command`'s restricting foreign key is what
 * makes "a box is archived, never deleted" a fact the database enforces rather
 * than a habit, and a retention sweep that emptied this table would quietly
 * hand that guarantee back. Commands are queued by a person pressing a button,
 * so the table grows at human pace and has no retention problem to solve —
 * unlike `box_heartbeat`, which arrives on a timer and is swept beside this.
 */
export async function expireStaleCommands(db: Db, ctx: OpContext = {}): Promise<number> {
  const result = await db.transaction(async (tx) => {
    const rows = await tx.execute<ExpiredCommandRow>(
      sql`update edge.box_command
             set state = 'expired', finished_at = now(), updated_at = now()
           where state = 'queued' and expires_at is not null and expires_at <= now()
       returning id, kind, claimed_at, payload->>'printJobId' as print_job_id`,
    );
    await closeUncollectedPrintJobs(tx, rows.rows);
    /**
     * SCRUM-1208 — and any job left `queued` behind a command that expired
     * uncollected before jobs were closed with it (or on a box the station has
     * since left): the same end state, so none waits for ever.
     */
    await tx.execute(
      sql`update edge.print_job pj
             set status = 'failed', error_code = ${COMMAND_EXPIRED}, error_message = ${COMMAND_EXPIRED_MESSAGE},
                 finished_at = now(), updated_at = now()
           where pj.status = 'queued'
             and exists (
               select 1 from edge.box_command c
                where c.box_id = pj.box_id and c.kind = 'test_print' and c.state = 'expired'
                  and c.claimed_at is null and c.payload->>'printJobId' = pj.id::text
             )`,
    );
    return rows;
  });
  /**
   * SCRUM-979 — a card SALE or VOID among them settles its payment now, each
   * in a transaction of its own after this statement (the attempt's lock comes
   * before a command's): a refund's VOID falls back to cash, a SALE frees its
   * sale, without anybody reading either.
   */
  const terminal = result.rows.filter((row) => row.kind === 'terminal_sale').map((row) => row.id);
  if (terminal.length) await settleExpiredTerminalCommands(db, ctx, terminal);
  return result.rowCount ?? result.rows.length;
}

/** The code a print job carries when its command ran out of time before any box collected it. */
export const COMMAND_EXPIRED = 'COMMAND_EXPIRED';
const COMMAND_EXPIRED_MESSAGE = 'the box never collected it';

interface ExpiredCommandRow extends Record<string, unknown> {
  id: string;
  kind: string;
  claimed_at: unknown;
  print_job_id: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SCRUM-1208 — a print job whose `test_print` expired before any box came
 * for it will never print. Left `queued`, History said "Waiting — not printed
 * yet" for ever and a kitchen or bar ticket lost this way never reached the
 * missed-prep notice. It is closed `failed` with `COMMAND_EXPIRED` in the
 * expiry's own transaction, as the box's report of a failure would close it.
 * Only a job still `queued`: one the box already answered for keeps its answer.
 */
async function closeUncollectedPrintJobs(tx: Pick<Db, 'update'>, rows: readonly ExpiredCommandRow[]): Promise<void> {
  const ids = rows
    .filter((row) => row.kind === 'test_print' && !row.claimed_at && row.print_job_id && UUID_RE.test(row.print_job_id))
    .map((row) => row.print_job_id as string);
  if (ids.length === 0) return;
  const now = new Date();
  await tx
    .update(printJob)
    .set({
      status: 'failed',
      errorCode: COMMAND_EXPIRED,
      errorMessage: COMMAND_EXPIRED_MESSAGE,
      finishedAt: now,
      updatedAt: now,
    })
    .where(and(inArray(printJob.id, ids), eq(printJob.status, 'queued')));
}

export async function purgeOldBoxHeartbeats(db: Db, retentionDays?: number): Promise<number> {
  const days = retentionDays ?? boxSettings().heartbeatRetentionDays;
  const result = await db.execute(
    sql`delete from edge.box_heartbeat where received_at < now() - ${`${days} days`}::interval`,
  );
  return result.rowCount ?? 0;
}

// --- The virtual box --------------------------------------------------------

let runningVirtualBox: BoxAgent | null = null;
let runningTestVirtualBox: BoxAgent | null = null;
let virtualBoxGeneration = 0;

/**
 * Every box agent running inside THIS process, by box id.
 *
 * Usually one — the virtual box `startVirtualBox` brings up — but not
 * necessarily: a demo can run two, and a test drives its own. The distinction
 * matters to S2-06, because a printer simulator's output is held in the agent
 * that owns it and can only be read from the process the agent is in. A
 * Raspberry Pi's simulators are reached through commands and its own log, and
 * a preview is never pushed up the telemetry wire: a rendered receipt carries
 * a member's name and what they bought.
 */
const inProcessBoxes = new Map<string, BoxAgent>();

/** The handle the Console's test controls reach the in-process box through. */
export function virtualBoxAgent(): BoxAgent | null {
  return runningVirtualBox;
}

/** The agent for this box if it is running here, or null if it is elsewhere. */
export function inProcessBox(boxId: string): BoxAgent | null {
  return inProcessBoxes.get(boxId) ?? null;
}

/**
 * Register an agent as running here.
 *
 * Called by `startVirtualBox`, and by a test that drives an agent against this
 * api — which is the same claim, made by the same kind of process.
 */
export function attachInProcessBox(agent: BoxAgent): void {
  if (agent.state.boxId) inProcessBoxes.set(agent.state.boxId, agent);
}

export function detachInProcessBox(agent: BoxAgent): void {
  if (agent.state.boxId) inProcessBoxes.delete(agent.state.boxId);
}

/**
 * Give the seeded virtual box a claim code so the in-process agent can
 * register against it.
 *
 * This is the api doing, for a box it hosts itself, what an administrator does
 * on the Console for a Pi — so it is fenced the same way a Console action would
 * be, and then some: it will only ever touch a box whose role is `virtual`. A
 * real box's claim code always comes from a person.
 */
export async function provisionVirtualBox(
  db: Db,
  log: FastifyBaseLogger,
): Promise<{ boxId: string; claimCode: string } | null> {
  const settings = boxSettings();
  const [row] = await db
    .select({ id: box.id, role: box.role, slot: box.slot })
    .from(box)
    .innerJoin(branch, eq(box.branchId, branch.id))
    .where(
      and(
        eq(branch.code, settings.agentBranchCode),
        eq(box.slot, settings.agentSlot),
        isNull(box.archivedAt),
      ),
    )
    .limit(1);

  if (!row) {
    log.warn(
      { branchCode: settings.agentBranchCode, slot: settings.agentSlot },
      'no virtual box row for this deployment — the edge role has nothing to run',
    );
    return null;
  }
  if (row.role !== 'virtual') {
    log.error(
      { boxId: row.id, role: row.role },
      'refusing to provision a box that is not virtual — a real box is claimed by a person',
    );
    return null;
  }
  const { code } = await issueClaimCode(db, row.id, { ttlSeconds: 300 });
  return { boxId: row.id, claimCode: code };
}

export interface VirtualBoxOptions {
  db: Db;
  env: Env;
  log: FastifyBaseLogger;
  /** The port this process is listening on; the agent talks to it over loopback. */
  port: number;
}

/** The optional rehearsal box belongs to the primary box's exact park and branch. */
async function provisionTestVirtualBox(db: Db, primaryBoxId: string, slot: string): Promise<string | null> {
  return db.transaction(async tx => {
    const [primary] = await tx.select({ operatorId: box.operatorId, branchId: box.branchId })
      .from(box).where(eq(box.id, primaryBoxId)).limit(1).for('share');
    if (!primary) return null;
    const [row] = await tx.select({ id: box.id, name: box.name, role: box.role, status: box.status })
      .from(box).where(and(eq(box.operatorId, primary.operatorId), eq(box.branchId, primary.branchId),
        eq(box.slot, slot), isNull(box.archivedAt))).limit(1).for('update');
    if (!row || row.id === primaryBoxId || row.role !== 'virtual' || row.status === 'disabled'
      || !row.name.startsWith('ZZ TEST ')) return null;
    return (await issueClaimCode(tx, row.id, { ttlSeconds: 300 })).code;
  });
}

/**
 * Start the in-process box, if this process carries the `edge` role.
 *
 * **Where its identity lives, and why a redeploy does not disturb it.** The
 * box IS the `core.box` row found by branch code and slot — not a file, not a
 * container, not anything Render rebuilds. So a "Manual deploy" finds the same
 * row: the same box id, the same journal epoch, the same `last_status` and the
 * whole heartbeat history behind it. What the deploy does change is the
 * credential, because the agent keeps its secret in memory and a new process
 * has no memory: it mints itself a claim code, registers, and gets a fresh
 * secret. That is the right way round. A secret that survived a redeploy would
 * have to be written somewhere, and there is nowhere on a Render container to
 * write it that is both durable and private.
 *
 * Started from `index.ts` rather than from `buildApp`, for the same reason the
 * job runner is: the test suite builds an app per file, and an agent started
 * there would mean every one of them registering a box and firing timers.
 *
 * The `edge` role is single-instance by the same contract that keeps `jobs`
 * single-instance (see `services/jobs.ts`): two instances would each mint a
 * claim code, and the second would win.
 */
export async function startVirtualBox(opts: VirtualBoxOptions): Promise<BoxAgent | null> {
  const { db, env, log } = opts;
  if (!processRoles(env).includes('edge')) {
    log.info('virtual box not started — PROCESS_ROLES does not name edge');
    return null;
  }
  const generation = ++virtualBoxGeneration;
  const agent = await startHostedVirtualBox(opts,
    async () => (await provisionVirtualBox(db, log))?.claimCode ?? null, `virtual-${env.DEPLOY_ENV}`, generation);
  runningVirtualBox = agent;
  const testSlot = process.env.BOX_AGENT_TEST_SLOT?.trim();
  if (testSlot) {
    // Both start inside index.ts's existing lease and stop before it is released.
    // This option never repoints the primary slot and is unavailable on production.
    if (!env.OPS_TEST_CONTROLS || env.DEPLOY_ENV !== 'staging'
      || !/^zz-test-[a-z0-9-]{1,80}$/.test(testSlot) || testSlot === boxSettings().agentSlot) {
      log.warn('test virtual box not started — a dedicated staging test slot and test controls are required');
    } else if (agent?.state.boxId) {
      const primaryBoxId = agent.state.boxId;
      runningTestVirtualBox = await startHostedVirtualBox(opts,
        () => provisionTestVirtualBox(db, primaryBoxId, testSlot), `virtual-${env.DEPLOY_ENV}-test`, generation);
      if (!runningTestVirtualBox && generation === virtualBoxGeneration) {
        log.warn('test virtual box not started — no eligible ZZ TEST virtual box in the primary branch');
      }
    }
  }
  return generation === virtualBoxGeneration ? agent : null;
}

async function startHostedVirtualBox(opts: VirtualBoxOptions,
  claimCode: () => Promise<string | null>, hostname: string, generation: number): Promise<BoxAgent | null> {
  const { db, log, port } = opts;
  const settings = boxSettings();
  const apiBaseUrl = settings.agentApiUrl ?? `http://127.0.0.1:${port}`;
  const agent = createBoxAgent({
    apiBaseUrl,
    credentials: memoryCredentialStore(),
    hostname,
    log: log.child({ module: 'virtual-box' }),
    heartbeatIntervalMs: settings.heartbeatIntervalS * 1000,
    claimCode,
    /**
     * With a store this stops being a reporter and becomes the system of
     * action (S2-05): a durable outbox, station session documents, and an
     * offline flag that survives a redeploy. Without one the agent still
     * registers, heartbeats and runs commands — that was the S2-04 box — but
     * every fact it caused would live in this process's memory and die with
     * it, so "three things queued" could not survive a Render restart and the
     * offline demo would be a claim rather than a demonstration.
     *
     * The same store object the station-session routes write through, on the
     * pool this process already holds.
     */
    store: boxStoreFor(db),
    /**
     * The argon2id verifier this box checks passwords with. The station
     * bridge's offline till unlock uses it (it is the bridge's default when
     * `bridge.verifyPassword` is absent); the booth verifies nothing since
     * SCRUM-694. A Raspberry Pi passes the same function.
     */
    booth: { verifySecret: (hash, secret) => verifyArgon2(hash, secret) },
    /**
     * How this box checks band codes (S2-11). The key lives in this process
     * (`configureBandKey` at boot), so the virtual box reads it directly; a
     * Raspberry Pi till would need the key provisioned, which is recorded as
     * S2-24 work. Without this line every band scan answers "cannot check".
     */
    bands: { key: currentBandKey },
  });
  try {
    await agent.start();
  } catch (err) {
    // A virtual box that cannot start is a demo that cannot be shown; it is
    // not a reason for the api in front of a branch to fall over.
    log.error({ err }, 'virtual box failed to start');
    agent.stop();
    return null;
  }
  if (!agent.state.boxId || generation !== virtualBoxGeneration) {
    agent.stop();
    return null;
  }
  attachInProcessBox(agent);
  // The shop's barcodes (S2-09b) on the box's OWN scanner, so a code the box
  // reads itself — its scanner, or the Console's simulator, which reaches it as
  // a command — resolves against the catalogue exactly as one sent to the scan
  // route does. Null when the box could not register yet; the station channel
  // registers it once the scanner exists (`services/station-scans.ts`).
  const scanner = agent.scanner();
  if (scanner) registerProductBarcodeHandler(scanner, db);
  return agent;
}

/** Stop the in-process box on shutdown. */
export function stopVirtualBox(): void {
  // A start still awaiting the network must not reattach after the lease was lost.
  virtualBoxGeneration += 1;
  runningTestVirtualBox?.stop();
  if (runningTestVirtualBox) detachInProcessBox(runningTestVirtualBox);
  runningTestVirtualBox = null;
  runningVirtualBox?.stop();
  if (runningVirtualBox) detachInProcessBox(runningVirtualBox);
  runningVirtualBox = null;
}
