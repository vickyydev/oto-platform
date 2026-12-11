import { createHash, createPublicKey, verify as verifyDetached, type KeyObject } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import {
  account,
  employee,
  band,
  bandEvent,
  booking,
  bookingRedemption,
  box,
  boxOutbox,
  boxSyncKey,
  branch,
  operator,
  branchHoliday,
  branchTaxConfig,
  child,
  device,
  deviceCredential,
  discountDefinition,
  member,
  memberAlias,
  memberTierVerification,
  modifierGroup,
  modifierOption,
  partySettlement,
  paymentAttempt,
  paymentMethod,
  product,
  productCategory,
  productModifierGroup,
  receiptSeries,
  role,
  sale,
  roleAssignment,
  rolePermission,
  station,
  staffToken,
  stationDevice,
  syncAnomaly,
  syncChange,
  syncCursor,
  syncEvent,
  syncQuarantine,
  taxOverride,
  ticketPackage,
  tier,
  visit,
  visitChild,
  type Db,
  type SyncAnomalyKind,
  type SyncChangeOp,
  type SyncChangeScope,
  type SyncClockTrust,
  type SyncQuarantineReason,
  type SyncQuarantineStatus,
} from '@oto/db';
import {
  BOOKING_REDEEMED_FACT,
  SYNC_QUARANTINE_REASONS,
  BOOKING_EVENT_PASSES_ONLINE_ONLY,
  GATE_EVENT_TYPE,
  GateEventPayloadSchema,
  OfflineBookingRedeemedSchema,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  PAID_ONLINE_TENDER_CODE,
  bandShortCode,
  OFFLINE_POLICY,
  OfflineChildCreatedSchema,
  OfflineChildUpdatedSchema,
  OfflineMemberCreatedSchema,
  OfflineMemberTierChangedSchema,
  OfflineMemberUpdatedSchema,
  OfflineVisitCreatedSchema,
  OfflineVisitChildrenAddedSchema,
  SYNC_EVENT_SCHEMA_VERSION,
  TIER_APPROVAL_EVIDENCE,
  tierConfirmationProblem,
  SyncEventEnvelopeSchema,
  businessDate,
  canonicalSyncBytes,
  newId,
  normalizePhone,
  formatTHB,
  fractionalMoneyRefusal,
  parseDayStart,
  type BusinessDateSource,
  type SyncEventEnvelope,
  type SyncEventOutcome,
  type SyncEventResult,
  type SyncPullResponse,
  type SyncPushResponse,
} from '@oto/shared';
import { scrubText } from '@oto/telemetry';
import { z } from 'zod';
import { AppError } from '../lib/errors';
import { pgErrorOf } from '../lib/scrub';
import type { BranchReach } from './access-control';
import { audit } from './audit';
import { withBandGateDetails } from './band-gate-details';
import { startStayOnEntry } from './gate-checkin';
import { childChangeWritten } from './child-change';
import {
  childAuditView,
  childGuardedInOperator,
  childOfMember,
  childrenByMemberThroughFamilies,
  ensureFamilyFor,
  familyProfilesMode,
  type FamilyProfilesMode,
} from './family';
import { addVisitChildren } from './visit-children';
import { readStationsSellingReadiness } from './payments/terminal';
/**
 * The redemption a booking travels with (SCRUM-304). `services/bookings.ts`
 * imports `recordChange` from here, so this pair is a cycle — the same
 * function-level one `./ops` and this file already have, and used the same way:
 * inside a call, never while either module is still being evaluated.
 */
import {
  linesOf,
  loadRedemptions,
  redeemBooking,
  REDEEMABLE_STATUS,
  type BookingRow,
  type StoredRedemption,
} from './bookings';
/**
 * S2-12 round 5 — a booking a box redeemed offline is filed exactly as the
 * counter's online redemption files it: priced from the lines the family paid
 * for, never from today's list. Function-level, as the imports above.
 */
import { priceBasisOfBooking } from './booking-redemption';
import { commitSale, finaliseSale, type ActorContext, type CommitSaleInput } from './sale';
/**
 * The money a box took while it was cut off (S2-10a, Slice G). It lives beside
 * the cash tender's own service rather than here, because a replayed sale is
 * priced, numbered and audited by exactly the code the counter uses — this file
 * owns the envelope, not the sale.
 */
import {
  OfflinePaymentPayloadSchema,
  OfflineSalePayloadSchema,
  replayOfflineSale,
  replayOfflineTender,
  type ReplayOutcome,
  type ReplayScope,
} from './payments/offline';
import { decodeCursor, encodeCursor, errorInfo, raiseAlert, recordRun, scrubDetail } from './ops';
import { raiseOfflinePromoAlerts } from './promo-codes';
import { BOOTH_HANDLERS, boothCacheItems } from './sync-booth';
/**
 * S2-13 round 4 — check-in, the board and release taken at a box with the
 * link down: their facts' handlers and the `checkin` cache scope, in a file of
 * their own as the booth's are.
 */
import { CHECKIN_HANDLERS, checkinCacheItem } from './sync-checkin';
import { WALLET_HANDLERS, walletCacheItem } from './sync-wallet';
import { EVENT_HANDLERS } from './sync-events';
import { stockCacheItem, withStockOversold } from './sync-stock';
/** S2-20 E1 — the branch's events on its business day, read from the OTO App. */
import { eventsCacheItem } from './events';
import { benefitsCacheItem } from './benefit-credentials';
import { describeRegressedPaidFact, type RegressedPaidFact } from './sync-epoch-regressed';
import { atBranch } from '../lib/staff-scope';
import { lastTokenByAccountOnBox, revokedStaffTokenIds } from './staff-token';
import { TIER_REVOKED_EVIDENCE_TYPE } from './member-tier';
import { grantCovers, type EffectivePermission } from './permissions';
import { withTx, type Exec, type OpContext, type Tx } from './tx';
/**
 * What a box's cache is for (SCRUM-412). `./box` imports from this file too, so
 * the pair is a cycle of the same function-level kind as the ones above:
 * `boxCacheRole` is only ever called inside a request.
 */
import { boxCacheRole, type BoxAuth, type BoxCacheRole } from './box';

/**
 * The cloud half of the box sync core (S2-05).
 *
 * `services/box.ts` is how a box says it is alive and asks what it should be.
 * This file is how it hands over FACTS — a member created at a counter with no
 * internet, a visit confirmed, later a sale — and how it gets back the records
 * the cloud owns. It is the one place in the platform where a machine standing
 * in a shopping mall writes into the park's money and member records, so
 * everything below is written from four assumptions rather than from the happy
 * path:
 *
 *  1. **A batch WILL arrive twice.** Not rarely: a mall's link drops mid-request
 *     and the box, which never saw an answer, sends the same two hundred events
 *     again. That has to be cheap and it has to change nothing. The cost is one
 *     row read — `edge.sync_cursor` holds the high-water mark — and one integer
 *     comparison per event. The ledger's `UNIQUE (box_id, journal_epoch,
 *     box_seq)` is the backstop under it, and the backstop is the database's,
 *     not a check-then-write in this file.
 *  2. **The same id does not mean the same event.** Same id AND same
 *     `payload_hash` is a duplicate and is dropped without a word. Same id and a
 *     DIFFERENT hash is two different facts wearing one identity — a box that
 *     regenerated an event after a crash, a half-written payload — and it is
 *     quarantined rather than resolved by picking one, because picking one
 *     silently loses a sale.
 *  3. **A wiped store looks exactly like a live one.** "Reset store" mints epoch
 *     N+1 and restarts the box's sequence at 1, so without the epoch in the key
 *     every sequence number would be ambiguous and a replayed batch from the old
 *     journal would land on top of live rows. The epoch is the fence, and an
 *     epoch older than `core.box.current_epoch` is refused rather than applied.
 *  4. **One bad event must not cost the other 199.** Each event applies inside
 *     its own SAVEPOINT. A handler that throws rolls back its own work, the
 *     event goes to quarantine, and the batch carries on — which is what makes
 *     "event 3 of 5 is poison, 1, 2, 4 and 5 apply exactly once" true.
 *
 * **What the hash is for and what the signature is for, since they look alike.**
 * `payload_hash` is IDENTITY: is this re-sent event the same event? It protects
 * against accidental divergence and against nothing an attacker does, because
 * anyone who can rewrite the payload can recompute the hash. `sig` is
 * PROVENANCE: did this come from that box? It is Ed25519 over the same
 * canonical bytes, verified once, at push, against any key that box is still
 * trusted to have signed with — see "The keyring" below, which is why that is a
 * set rather than the one column it used to be.
 * Both bytes come from `canonicalSyncBytes` in `@oto/shared`, which is the only
 * definition of them — `JSON.stringify` is not a contract, and two ends
 * disagreeing about key order would make every re-send look like a conflict.
 */

// --- Settings ---------------------------------------------------------------

/**
 * Read from the process for the same reason `boxSettings` is: these are
 * deployment decisions with working defaults, and `env.ts` is shared with the
 * deploy blueprint and the boot guard. They are named in `env.ts` so the
 * Integrations page can say whether a deployment set them.
 */
export interface SyncSettings {
  /** How long a ledger row is kept. The sale it created is never pruned. */
  eventRetentionDays: number;
  /** A box away longer than this takes a whole cache bundle, not a month of deltas. */
  changeRetentionDays: number;
  /** Station telemetry: the tape of one till's afternoon, a month later. */
  stationEventRetentionDays: number;
  /**
   * A box that is calling home but whose oldest unacked event is older than
   * this is not syncing, which is a different and quieter fault than a box that
   * has gone silent — and the one with money behind it.
   */
  staleAfterS: number;
}

function num(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export function syncSettings(): SyncSettings {
  return {
    eventRetentionDays: num('SYNC_EVENT_RETENTION_DAYS', 365),
    changeRetentionDays: num('SYNC_CHANGE_RETENTION_DAYS', 30),
    stationEventRetentionDays: num('STATION_EVENT_RETENTION_DAYS', 30),
    staleAfterS: num('SYNC_STALE_AFTER_S', 300),
  };
}

/**
 * Past this, the box's own `clock_trust` is overruled and the trading day is
 * resolved from our clock. The same minute `evaluateBox` calls a drifted clock
 * on the Health page, so a box the page says is drifting is a box whose events
 * say they were re-dated.
 */
const CLOCK_TOLERANCE_MS = 60_000;

/**
 * The cache bundle's own version, distinct from the event envelope's.
 *
 * It belongs beside `SYNC_EVENT_SCHEMA_VERSION` in `@oto/shared`; it is here
 * because that package was being written by another hand while this was, and
 * moving it is a one-line change the next time it is open.
 */
export const CACHE_BUNDLE_SCHEMA_VERSION = 1;

/** Applies per scope, so one enormous scope cannot starve the others. */
const CACHE_DEFAULT_LIMIT = 1_000;
const CACHE_MAX_LIMIT = 5_000;

// --- Keys -------------------------------------------------------------------

/**
 * The box's public half, as it was registered.
 *
 * Two accepted shapes, because a Pi's agent and a test both have to produce one
 * without a conversion step: a PEM SPKI document, or base64 of the raw 32-byte
 * Ed25519 key. The raw form is wrapped in the fixed SPKI prefix rather than
 * parsed, because for Ed25519 that prefix is a constant.
 */
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function parseSyncPublicKey(value: string): KeyObject {
  const trimmed = value.trim();
  if (trimmed.startsWith('-----BEGIN')) return createPublicKey(trimmed);
  const raw = Buffer.from(trimmed, 'base64');
  if (raw.length !== 32) {
    throw new AppError(
      400,
      'SYNC_KEY_INVALID',
      'An Ed25519 public key is a PEM document or 32 raw bytes in base64',
    );
  }
  return createPublicKey({
    key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
    format: 'der',
    type: 'spki',
  });
}

export const SyncKeyRegisterSchema = z.object({
  /** PEM SPKI, or base64 of the raw 32 bytes. */
  publicKey: z.string().min(40).max(2_000),
  algorithm: z.literal('ed25519').default('ed25519'),
});
export type SyncKeyRegisterInput = z.infer<typeof SyncKeyRegisterSchema>;

export interface SyncKeyRegisterResponse {
  /** The fingerprint, so a person can compare what the box holds with what we do. */
  keyFingerprint: string;
  algorithm: string;
  registeredAt: string;
  /** True when this replaced a different key rather than confirming the same one. */
  rotated: boolean;
}

/**
 * The one place a public key is read, normalised and fingerprinted.
 *
 * There are three doors a key can arrive through, and they exist for three
 * different situations rather than out of indecision:
 *
 *   - **registration**, which is the ordinary one — a box mints a keypair at
 *     first start and presents the public half with its claim code;
 *   - **the heartbeat**, because a box that registered before S2-05 has a spent
 *     claim code and no way back through `/register`, and this is the only
 *     channel it still has;
 *   - **`POST /box/v1/sync/key`**, the explicit one, which is what a rotation
 *     uses and what a person reaches for when something has gone wrong.
 *
 * All three normalise here, so there is exactly one definition of what a stored
 * key looks like and one fingerprint a person can compare across a screen.
 * Normalising through the crypto library rather than storing the bytes as sent
 * also means a key that cannot be parsed is refused NOW, by a caller who can
 * act on it, instead of quarantining every event the box sends from then on.
 */
export function normaliseSyncPublicKey(value: string): { pem: string; fingerprint: string } {
  const pem = parseSyncPublicKey(value).export({ format: 'pem', type: 'spki' }).toString();
  return { pem, fingerprint: sha256Hex(pem).slice(0, 16) };
}

// --- The keyring ------------------------------------------------------------

/**
 * Why a box has SEVERAL keys the cloud will verify against, and not one.
 *
 * A box signs an event the moment it queues it. The signature is checked once,
 * at push — which can be hours later, across a restart, on a connection that
 * did not exist when the bytes were sealed. So the key that signed a queued
 * event and the key the box holds now are two different questions, and they
 * only have the same answer while nothing has rotated.
 *
 * Something rotates every deploy. The cloud virtual box keeps its secret and
 * its keypair in memory — deliberately: there is nowhere in a container worth
 * writing them — so every boot registers again and presents a fresh public
 * half. A box that queued three vouchers, lost its link, and was restarted
 * comes back holding three events signed by a key the cloud has already
 * overwritten. Verified against the current key alone, all three are
 * `signature_invalid`: the Console shows nothing synced while three families
 * walk around with printed vouchers the platform has never heard of. A Pi
 * keeps its key on disk and does not hit this, which is exactly why it went
 * unnoticed — the machine that hits it is the one the demo runs on.
 *
 * **Re-signing on the box is not the alternative.** An agent that re-signed
 * its own queue under a new key would be a re-imaged box putting its signature
 * on facts it did not originate, which is the one thing the signature exists
 * to prevent. The ring keeps old bytes verifiable without anything ever
 * re-attesting to them.
 *
 * **What the ring is not.** It is not a defence against whoever holds the box
 * secret: that secret is the root of trust, and anyone with it can register a
 * key of their own and sign whatever they like. Retiring a key stops bytes
 * sealed in the past from applying; it does not stop a box from being a box.
 */

/** One key a push may check a signature against. */
interface BoxSyncKey {
  /** The ring row, or null for a registered key no door has recorded yet. */
  id: string | null;
  /** SHA-256 of the stored PEM, lower-case hex — `core.box_sync_key.fingerprint`. */
  fingerprint: string;
  key: KeyObject;
}

/**
 * How many of a box's live keys one push will try.
 *
 * The ring is read newest first, so these are the 32 most recently registered
 * keys that have not been retired. An event signed by anything older than that
 * is quarantined as `signature_invalid` exactly as before — the bound is real
 * and this is what it costs.
 *
 * It is here because verification is per event and the ring is per box: a batch
 * is at most `SYNC_PUSH_MAX_EVENTS` (200) events, so an unbounded ring on a box
 * that has booted ten thousand times would be two million Ed25519 checks for
 * one batch of rubbish. 200 × 32 is the ceiling instead, and only a batch where
 * every event fails against every key reaches it: the key that verified an event
 * is moved to the front, so after the first event of an ordinarily-signed batch
 * the rest cost one check each.
 *
 * 32 boots is the number to argue with if this is ever wrong. What it costs is
 * an event that was queued more than 32 rotations ago and never delivered —
 * which is a box that has been failing to sync for as long as those rotations
 * took, with `sync.stale` standing on it the whole time if it is calling home
 * and `offline` if it is not.
 */
const SYNC_KEYRING_LIMIT = 32;

/**
 * Add a key to a box's ring. Idempotent on `(box_id, fingerprint)`.
 *
 * Called from every door a key can arrive through — registration, the
 * heartbeat, `POST /box/v1/sync/key` — because the ring's whole value is
 * holding the PREVIOUS key, and the previous key is only ever captured at the
 * moment it is presented. A door that writes `core.box.sync_public_key` without
 * calling this loses that key the next time the box rotates.
 *
 * `publicKeyPem` must be the normalised PEM — what `normaliseSyncPublicKey`
 * returns and what the column stores. The fingerprint is SHA-256 of exactly
 * those bytes, which is what `0012_booth.sql` backfilled with, so a key already
 * on record and the same key presented again land on one row.
 */
export async function recordSyncKey(
  exec: Exec,
  input: { boxId: string; publicKeyPem: string; algorithm?: string | null; epoch?: number | null },
): Promise<string> {
  const fingerprint = sha256Hex(input.publicKeyPem);
  await exec
    .insert(boxSyncKey)
    .values({
      id: newId(),
      boxId: input.boxId,
      publicKey: input.publicKeyPem,
      algorithm: input.algorithm ?? 'ed25519',
      fingerprint,
      registeredEpoch: input.epoch && input.epoch > 0 ? input.epoch : 1,
    })
    /**
     * A box presenting the same key again is the ordinary case — the heartbeat
     * offers it on every beat — so this is a no-op rather than a second row.
     * It also does NOT revive a retired key: un-retiring on the box's own word
     * would undo a person's decision that a key was compromised.
     */
    .onConflictDoNothing({ target: [boxSyncKey.boxId, boxSyncKey.fingerprint] });
  return fingerprint;
}

/**
 * Retire a box's old keys. Returns how many rows this actually closed.
 *
 * The caller is `reset_store`: the control that wipes the box's journal and
 * mints epoch N+1. That gesture means everything the box was holding is gone,
 * so nothing sealed under an old key is expected ever again, and a key left
 * live past it only widens what a stolen private half could still get applied.
 *
 * **`keepPublicKeyPem` is not a softening of that.** A box keeps its keypair
 * across a store reset: the agent's handler drops its cached config and takes
 * the new journal epoch from the acknowledgement, and never touches the
 * credential the private half lives in. Retiring the key it is still signing
 * with would therefore refuse its very next push rather than its last one. The
 * key that stays is the one the box is registered with now; the ring is what
 * goes.
 */
export async function retireSyncKeys(
  exec: Exec,
  input: { boxId: string; reason: string; keepPublicKeyPem?: string | null },
): Promise<number> {
  const keep = input.keepPublicKeyPem ? sha256Hex(input.keepPublicKeyPem) : null;
  const rows = await exec
    .update(boxSyncKey)
    .set({ retiredAt: new Date(), retiredReason: input.reason })
    .where(
      and(
        eq(boxSyncKey.boxId, input.boxId),
        isNull(boxSyncKey.retiredAt),
        ...(keep ? [sql`${boxSyncKey.fingerprint} <> ${keep}`] : []),
      ),
    )
    .returning({ id: boxSyncKey.id });
  return rows.length;
}

/**
 * Every key this push may accept, newest first.
 *
 * Two sources, and the second one is the awkward half:
 *
 *   - the RING — live rows, newest `SYNC_KEYRING_LIMIT` first;
 *   - `core.box.sync_public_key`, the key the box is registered with right now.
 *
 * The column is in the set because it is the authority on the box's current
 * identity and a door that forgot to call `recordSyncKey` must not take the box
 * offline. It is left OUT in exactly one case: when the ring holds that same
 * fingerprint RETIRED. Otherwise "retired" would mean nothing for the key a box
 * is presenting, and a person who retired a compromised key would be told it
 * was done while the next batch still applied.
 *
 * That second read only happens when the current key is not among the live
 * rows, which is the unusual case; the ordinary push does one indexed read.
 */
async function loadSyncKeys(
  exec: Exec,
  boxId: string,
  currentPem: string | null,
  log?: OpContext['log'],
): Promise<BoxSyncKey[]> {
  const live = await exec
    .select({
      id: boxSyncKey.id,
      publicKey: boxSyncKey.publicKey,
      fingerprint: boxSyncKey.fingerprint,
    })
    .from(boxSyncKey)
    .where(and(eq(boxSyncKey.boxId, boxId), isNull(boxSyncKey.retiredAt)))
    .orderBy(desc(boxSyncKey.registeredAt))
    .limit(SYNC_KEYRING_LIMIT);

  const keys: BoxSyncKey[] = [];
  for (const row of live) {
    try {
      keys.push({
        id: row.id,
        fingerprint: row.fingerprint,
        key: parseSyncPublicKey(row.publicKey),
      });
    } catch (err) {
      /**
       * Every door normalises through `parseSyncPublicKey` before storing, so
       * this is a row nothing on this path wrote. Skipped rather than thrown:
       * one unreadable row must not cost a box every other key it has.
       */
      log?.warn({ err, boxId, keyId: row.id }, 'a stored box signing key could not be parsed');
    }
  }

  if (currentPem) {
    const fingerprint = sha256Hex(currentPem);
    const held = keys.findIndex((k) => k.fingerprint === fingerprint);
    if (held > 0) {
      // Newest-first is a good guess at which key signed the batch; the key the
      // box is registered with now is a better one.
      keys.unshift(...keys.splice(held, 1));
    } else if (held < 0) {
      const [retired] = await exec
        .select({ id: boxSyncKey.id, retiredAt: boxSyncKey.retiredAt })
        .from(boxSyncKey)
        .where(and(eq(boxSyncKey.boxId, boxId), eq(boxSyncKey.fingerprint, fingerprint)))
        .limit(1);
      if (retired?.retiredAt) {
        log?.warn(
          { boxId, keyId: retired.id },
          'this box is registered with a key that has been retired; its events will not verify against it',
        );
      } else {
        keys.unshift({ id: retired?.id ?? null, fingerprint, key: parseSyncPublicKey(currentPem) });
      }
    }
  }
  return keys;
}

/**
 * Record the public half of the keypair a box signs its events with.
 *
 * The box's bearer secret is what authenticates this call, so the secret is the
 * root of trust and the keypair hangs off it. That ordering matters: a box
 * whose secret has been revoked cannot register a key, and re-issuing a claim
 * code (which drops the secret) therefore cuts off both at once.
 *
 * **What rotation costs, now that it costs less.** The previous key goes onto
 * the ring above rather than being overwritten, so events already queued under
 * it still verify and still apply. What a rotation does NOT survive is a store
 * reset, which retires the ring, or 32 further rotations — see
 * `SYNC_KEYRING_LIMIT`.
 */
export async function registerSyncKey(
  db: Db,
  auth: BoxAuth,
  input: SyncKeyRegisterInput,
  ctx: OpContext,
): Promise<SyncKeyRegisterResponse> {
  const { pem: normalised, fingerprint } = normaliseSyncPublicKey(input.publicKey);

  const [current] = await db
    .select({ existing: box.syncPublicKey })
    .from(box)
    .where(eq(box.id, auth.boxId))
    .limit(1);
  const rotated = Boolean(current?.existing) && current?.existing !== normalised;
  const registeredAt = new Date();

  await withTx(db, ctx, 'box.sync_key', async (tx) => {
    await tx
      .update(box)
      .set({
        syncPublicKey: normalised,
        syncKeyAlgorithm: input.algorithm,
        syncKeyRegisteredAt: registeredAt,
      })
      .where(eq(box.id, auth.boxId));
    // In the same transaction as the column: a key that became current without
    // reaching the ring is a key the next rotation loses for good.
    await recordSyncKey(tx, {
      boxId: auth.boxId,
      publicKeyPem: normalised,
      algorithm: input.algorithm,
      epoch: auth.currentEpoch,
    });
    await audit.record(tx, {
      // A machine presented its own key. Who put the machine there is on the
      // `box.register` row above it.
      actorAccountId: null,
      operatorId: auth.operatorId,
      branchId: auth.branchId,
      action: rotated ? 'box.sync_key_rotate' : 'box.sync_key_register',
      entityType: 'box',
      entityId: auth.boxId,
      // The public half is public, and the fingerprint is what a person reads
      // off a screen to compare two machines.
      after: { algorithm: input.algorithm, keyFingerprint: fingerprint, slot: auth.slot },
      requestId: ctx.requestId,
    });
  });

  return {
    keyFingerprint: fingerprint,
    algorithm: input.algorithm,
    registeredAt: registeredAt.toISOString(),
    rotated,
  };
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

// --- What a box may say, and what the cloud does with it ---------------------

/** The rows a handler wants that are the same for every event in a batch. */
export interface BatchScope {
  auth: BoxAuth;
  timezone: string;
  dayStartMinutes: number;
  /** Stations of THIS box. An event naming any other station is refused. */
  stationIds: Set<string>;
  /**
   * The POOL, beside the transaction a handler is writing through.
   *
   * It exists for one kind of write: an ALERT. One of them — the booth's code
   * collision — is raised by a handler immediately before it throws, and the
   * handler's savepoint is undone the moment it does, taking any row written
   * on the transaction handle with it. An alert about a refusal has to outlive
   * the refusal, which is the same reasoning `withTx` applies to the failure
   * audit row it writes after a rollback on a separate connection.
   *
   * The other alerts a handler raises are on paths that succeed, and those
   * would sit happily inside the transaction; they go here too because
   * `raiseAlert` takes the pool handle, and the cost is small and one-way — a
   * condition that stands even though the batch it was noticed in later failed
   * is an alert somebody looks at twice, not a fact that was lost.
   *
   * It is not a general escape hatch. A handler's own work belongs in the
   * transaction it was given, or a refused event leaves half of itself behind.
   */
  db: Db;
  /**
   * The push's logger, for a write a handler makes best-effort and must not
   * fail its event over: an offline sale's promo alert (SCRUM-401).
   */
  log?: OpContext['log'];
  /**
   * SCRUM-1024 — `crm.family_profiles` for the box's operator, read once for
   * the whole batch (plan step F3), so every fact in it reads a member's
   * children the same way: `child.created`'s sibling check, `child.updated`'s
   * owner check, `visit.created`'s and `visit.children_added`'s saved
   * children (the latter through `addVisitChildren`, shared with the till's
   * route) and the registration replay in `sync-checkin.ts`.
   */
  familyMode: FamilyProfilesMode;
}

export interface PreparedEvent {
  envelope: SyncEventEnvelope;
  canonical: string;
  computedHash: string;
  clockTrust: SyncClockTrust;
  businessDate: string;
  businessDateSource: BusinessDateSource;
  receivedAt: Date;
  occurredAt: Date;
}

/**
 * Enough of an event to file it and to name it in the answer.
 *
 * A well-formed envelope supplies all of it. A malformed one supplies whatever
 * is still legible, which is why everything but the three columns
 * `edge.sync_quarantine` insists on is nullable: an envelope the cloud cannot
 * parse still has to land somewhere a person can find it, and it still has to
 * be acknowledged by id and sequence or the box will send it again for ever.
 */
interface EventAddress {
  eventId: string;
  journalEpoch: number;
  boxSeq: number;
  type: string | null;
  schemaVersion: number | null;
  occurredAt: Date | null;
  payloadHash: string | null;
  sig: string | null;
  actionId: string | null;
  /** The value exactly as it arrived, so "replay" means replay, not reconstruct. */
  raw: unknown;
  /**
   * False when the id or the sequence had to be invented. Such an event cannot
   * be acknowledged individually — there is nothing to acknowledge it BY — so
   * it is filed and counted but never moves the high-water mark.
   */
  addressable: boolean;
}

/** What an applied handler wants recorded beside the ledger row. */
export interface ApplyResult {
  entityType: string;
  entityId: string;
  anomalies?: Array<{
    kind: SyncAnomalyKind;
    relatedEventId?: string | null;
    detail?: Record<string, unknown>;
  }>;
  changes?: ChangeInput[];
}

/**
 * What one kind of fact does to the cloud.
 *
 * Exported so that a ticket's handlers can live in their own file and be
 * registered here — `sync-booth.ts` is the first — rather than growing this
 * one by a module per sprint. A handler file imports this as a TYPE only, so
 * registration costs an import and a spread and puts no runtime cycle through
 * the file every push runs.
 */
export interface EventHandler {
  /** What a payload of this type must look like before anything is written. */
  schema: z.ZodTypeAny;
  apply(tx: Tx, scope: BatchScope, event: PreparedEvent, payload: never): Promise<ApplyResult>;
}

/**
 * A refusal that carries the quarantine reason with it, so the classification
 * happens where the knowledge is rather than being inferred from a message.
 */
class RefuseEvent extends Error {
  constructor(
    readonly reason: SyncQuarantineReason,
    readonly errorCode: string,
    message: string,
    readonly existingPayloadHash?: string | null,
  ) {
    super(message);
    this.name = 'RefuseEvent';
  }
}

// --- The Sprint 1 cargo, as box-originated facts -----------------------------
//
// The ticket rewrites member and visit creation as events on purpose: the
// ledger is proved with cargo whose rules are already settled and already
// tested, before the first sale goes near it.
//
// Every handler below follows the same three rules:
//   - the tenancy comes from the CREDENTIAL, never from the payload. A box
//     writes into its own operator and its own branch or it writes nothing;
//   - the audit row carries `source_event_id` and `action_id`, so one action id
//     ties the till line, the box log and this row together (the ticket's last
//     acceptance criterion);
//   - what the cloud now owns is published to `sync_change`, so the OTHER box
//     at the branch learns about it without anybody thinking to tell it.

/**
 * The member, child and visit payloads are declared ONCE, in `@oto/shared`
 * (`station-bridge.ts`), because since offline plan Round 3 a counter box
 * PRODUCES them (`@oto/box-agent` `station-bridge.ts`) and this file applies
 * them: two copies would be two descriptions of one wire. Each carries an
 * optional `offlineFresh`, stamped by the box on a fact made under a fresh
 * offline sign-in (OD-6) and written onto the audit row here.
 */
const MemberCreatedSchema = OfflineMemberCreatedSchema;
const MemberUpdatedSchema = OfflineMemberUpdatedSchema;
const ChildCreatedSchema = OfflineChildCreatedSchema;
const ChildUpdatedSchema = OfflineChildUpdatedSchema;

/**
 * A takeover, as the box queues it. Every field is what the audit row shows:
 * which lease was displaced, whose it was, and which one replaced it.
 */
const StationTakeoverSchema = z.object({
  displacedLeaseId: z.string().uuid(),
  displacedHolderKind: z.string().max(32).nullish(),
  displacedAccountId: z.string().uuid().nullish(),
  newLeaseId: z.string().uuid(),
  newHolderKind: z.string().max(32).nullish(),
  newAccountId: z.string().uuid().nullish(),
  takeoverCount: z.number().int().min(0).optional(),
});

const VisitCreatedSchema = OfflineVisitCreatedSchema;

/**
 * THE ALIAS RULE (offline plan §2.6, OD-7).
 *
 * A member merged at sync keeps its id as an alias of the survivor
 * (`crm.member_alias`, written by `member.created` below), so every later fact
 * the second counter queued under that id — a child, a visit, a sale, an edit —
 * lands on the survivor instead of waiting in quarantine for a member that was
 * never written. An id that is not an alias is its own answer.
 */
async function survivingMemberId(tx: Exec, operatorId: string, memberId: string): Promise<string> {
  const [alias] = await tx
    .select({ memberId: memberAlias.memberId })
    .from(memberAlias)
    .where(and(eq(memberAlias.aliasMemberId, memberId), eq(memberAlias.operatorId, operatorId)))
    .limit(1);
  return alias?.memberId ?? memberId;
}

/** What the audit row says about a fact made under a fresh offline sign-in (OD-6). */
function freshMark(payload: { offlineFresh?: boolean }): { offlineFresh?: true } {
  return payload.offlineFresh ? { offlineFresh: true } : {};
}

/** The member row a box's cache needs, and nothing a box has no use for. */
function memberChange(row: typeof member.$inferSelect, extra?: Record<string, unknown>): unknown {
  return {
    id: row.id,
    phone: row.phone,
    nickname: row.nickname,
    name: row.name,
    tierCode: row.tierCode,
    preferredChannel: row.preferredChannel,
    /** OD-7: children from two counters are waiting for staff to confirm them. */
    childrenReviewSince: row.childrenReviewSince?.toISOString() ?? null,
    ...extra,
  };
}

function childChange(row: typeof child.$inferSelect): unknown {
  return {
    id: row.id,
    memberId: row.memberId,
    name: row.name,
    dateOfBirth: row.dateOfBirth,
    ageYears: row.ageYears,
    allergies: row.allergies,
    medicalNotes: row.medicalNotes,
    medicalAlert: row.medicalAlert,
    dietary: row.dietary,
    foodRestrictions: row.foodRestrictions,
  };
}

/**
 * The booking row a box's cache needs — and the shape a redemption travels in
 * (SCRUM-305).
 *
 * One function for both, because a box learns about a booking two ways: from
 * the `bookings` scope of a cache bundle, and from a `sync_change` delta. Two
 * shapes would mean a box whose copy depended on which door the news came
 * through, and the door depends on nothing but timing.
 *
 * `status` and `payload.redemption` are what make "this one has been used"
 * answerable with no internet. Before this, a counter redemption wrote no delta
 * at all: a box that had cached the booking went on believing it unredeemed,
 * and the guard against a second family on one payment lived only in the cloud.
 *
 * `payload` travels whole — it is what `POST /public/bookings` priced and what
 * `bookingView` in `services/bookings.ts` reads back — so the till's own view
 * can be rebuilt on the box. It carries the customer's phone and the name they
 * gave, which the bundle's doctrine allows for the same reason the member list
 * is there: a counter with no internet still has to recognise who is standing
 * at it. It carries no payment instrument and no wallet.
 *
 * **The redemption is passed in, not read off the payload** (SCRUM-304). It
 * lives in `pos.booking_redemption` now, and the wire keeps the shape a box
 * already parses: `payload.redemption`, the same five ids and instant as
 * before. The block is written into the copy here and REMOVED where there is no
 * redemption row, so a pre-SCRUM-304 payload block that the migration left in
 * place cannot tell a box a booking was claimed when the table says it was not.
 * The table is the one answer; this is only how it travels.
 */
export function bookingChange(
  row: typeof booking.$inferSelect,
  redemption: StoredRedemption | null,
): unknown {
  const raw = row.payload;
  const bag =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? { ...(raw as Record<string, unknown>) }
      : null;
  let payload: Record<string, unknown> | null = bag;
  if (redemption) payload = { ...(bag ?? {}), redemption };
  else if (bag) delete bag.redemption;
  return {
    id: row.id,
    branchId: row.branchId,
    memberId: row.memberId,
    reference: row.reference,
    bookingDate: row.bookingDate,
    // Older boxes refuse every status except paid: no ordinary bands for a supervised booking.
    // S2-20 E5 — nor for one carrying event passes: their check-in reads the OTO
    // App, and their money is filed with the tickets on one sale only the
    // platform makes, so the box sends the family to a counter with the link up.
    status:
      row.status === 'paid' && typeof bag?.registrationId === 'string'
        ? 'supervised_online_only'
        : row.status === 'paid' && Array.isArray(bag?.eventPasses) && bag.eventPasses.length > 0
          ? BOOKING_EVENT_PASSES_ONLINE_ONLY
          : row.status,
    totalSatang: row.totalSatang,
    createdAt: row.createdAt.toISOString(),
    /** The lines, the tier, the name and phone, and the redemption once there is one. */
    payload,
  };
}

// --- A booking redeemed at a box with no internet (S2-12 round 5) -------------
//
// The box claims the booking in its own redemption log, commits the sale from
// the lines the family paid for with the paid-online tender, prints and bands
// it, and queues two facts in this order: `sale.finalised` (its cart naming the
// booking) and `booking.redeemed`. The FIRST of them to reach the cloud with its
// sale writes the redemption: the booking's row lock, the paid-only predicate
// and the unique `booking_redemption` row (`redeemBooking`), then the sale
// shaped as the counter's online redemption shapes it — the booking on it, the
// paid-online tender, the booking's own price basis — with the box's number
// and the bands on the family's wrists.
//
// SINGLE USE ACROSS TWO BOXES IS NOT MADE SAFE OFFLINE (OD-A9). A second
// redemption of the same booking — another box's, or one made after the
// counter online already issued it — is NEVER APPLIED BLIND: its events are
// quarantined (`conflict`) and an alert names both redemptions, so a person
// decides what the second family was handed.

/** The marker a box puts on the cart of a sale that redeems a booking. */
const BookingSaleMarkSchema = z.object({
  cart: z.object({
    bookingId: z.string().uuid().nullish(),
    bookingRedemptionId: z.string().uuid().nullish(),
  }),
});

/** The redemption already on a booking, and the sale that issued it — what the alert names first. */
interface FirstRedemption {
  redeemedAt: string | null;
  stationId: string | null;
  accountId: string | null;
  saleId: string | null;
  boxId: string | null;
  /** `cloud` when the counter redeemed it online, `box` when a box filed it from offline. */
  origin: string | null;
  receiptNumber: string | null;
}

async function firstRedemptionOf(tx: Tx, bookingId: string): Promise<FirstRedemption | null> {
  const [row] = await tx
    .select()
    .from(bookingRedemption)
    .where(eq(bookingRedemption.bookingId, bookingId))
    .limit(1);
  const [issued] = await tx
    .select({ id: sale.id, boxId: sale.boxId, origin: sale.origin, receiptNumber: sale.receiptNumber })
    .from(sale)
    .where(eq(sale.bookingId, bookingId))
    .orderBy(asc(sale.createdAt))
    .limit(1);
  if (!row && !issued) return null;
  return {
    redeemedAt: row?.redeemedAt.toISOString() ?? null,
    stationId: row?.stationId ?? null,
    accountId: row?.accountId ?? null,
    saleId: issued?.id ?? null,
    boxId: issued?.boxId ?? null,
    origin: issued?.origin ?? null,
    receiptNumber: issued?.receiptNumber ?? null,
  };
}

/**
 * THE SECOND REDEMPTION, named beside the first and held for a person. Raised
 * on the pool before the refusal is thrown, so it outlives the savepoint the
 * refusal rolls back; `critical`, because it is two families through the gate
 * on one payment.
 */
async function refuseSecondRedemption(
  scope: BatchScope,
  event: PreparedEvent,
  row: BookingRow,
  first: FirstRedemption | null,
  second: { saleId: string; redeemedAt: string; receiptNumber: string | null; redemptionId: string | null },
): Promise<never> {
  const boxName = `${scope.auth.name} (${scope.auth.slot})`;
  const firstWhere = first?.boxId && first.origin === 'box'
    ? first.boxId === scope.auth.boxId
      ? 'on this same box'
      : `on box ${first.boxId}`
    : 'at a counter online';
  const detail = {
    bookingId: row.id,
    reference: row.reference,
    first: first ?? { redeemedAt: null },
    second: {
      boxId: scope.auth.boxId,
      stationId: event.envelope.stationId ?? null,
      actorAccountId: event.envelope.actorAccountId ?? null,
      saleId: second.saleId,
      redemptionId: second.redemptionId,
      redeemedAt: second.redeemedAt,
      receiptNumber: second.receiptNumber,
      eventId: event.envelope.eventId,
    },
  };
  try {
    await raiseAlert(
      scope.db,
      {
        key: `booking.redeemed_twice:${row.id}`,
        category: 'booking.redeemed_twice',
        severity: 'critical',
        subject: `Booking ${row.reference}`,
        summary:
          `Booking ${row.reference} was redeemed twice: first ${firstWhere}` +
          (first?.redeemedAt ? ` at ${first.redeemedAt}` : '') +
          (first?.receiptNumber ? ` (sale ${first.receiptNumber})` : '') +
          `, then again offline on ${boxName} at ${second.redeemedAt}` +
          (second.receiptNumber ? ` (sale ${second.receiptNumber})` : '') +
          '. The second was not applied — it is held in quarantine for a person to look at.',
        detail,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
      },
      { flapWindowSeconds: 0 },
    );
  } catch (err) {
    scope.log?.error(
      { err, bookingId: row.id },
      'a second redemption of a booking could not be alerted; its quarantine row names it',
    );
  }
  throw new RefuseEvent(
    'conflict',
    'SYNC_BOOKING_REDEEMED_TWICE',
    `Booking ${row.reference} was already redeemed ${firstWhere}; this box's redemption of it was not applied`,
  );
}

/**
 * A BOX REDEMPTION HELD FOR A PERSON for a reason other than a second
 * redemption (SCRUM-477): the booking is not paid here — cancelled or expired
 * online after the box took its copy — or the sum the box filed is not the
 * sum the booking was paid at. Either way a family holds bands the ledger has
 * no sale for, so it is `critical` like the double redemption, and raised on
 * the pool before the refusal is thrown for the reason `refuseSecondRedemption`
 * gives. Before this both refusals quarantined the event and told nobody.
 */
async function refuseQuarantinedRedemption(
  scope: BatchScope,
  event: PreparedEvent,
  row: BookingRow,
  refusal: { code: 'SYNC_BOOKING_NOT_PAID' | 'BOOKING_TOTAL_DRIFT'; message: string },
  second: { saleId: string; redeemedAt: string; receiptNumber: string | null; redemptionId: string | null },
): Promise<never> {
  const boxName = `${scope.auth.name} (${scope.auth.slot})`;
  const detail = {
    bookingId: row.id,
    reference: row.reference,
    code: refusal.code,
    status: row.status,
    paidSatang: row.totalSatang,
    second: {
      boxId: scope.auth.boxId,
      stationId: event.envelope.stationId ?? null,
      actorAccountId: event.envelope.actorAccountId ?? null,
      saleId: second.saleId,
      redemptionId: second.redemptionId,
      redeemedAt: second.redeemedAt,
      receiptNumber: second.receiptNumber,
      eventId: event.envelope.eventId,
    },
  };
  try {
    await raiseAlert(
      scope.db,
      {
        key: `booking.redemption_quarantined:${row.id}`,
        category: 'booking.redemption_quarantined',
        severity: 'critical',
        subject: `Booking ${row.reference}`,
        summary:
          `Booking ${row.reference} was redeemed offline on ${boxName} at ${second.redeemedAt}` +
          (second.receiptNumber ? ` (sale ${second.receiptNumber})` : '') +
          `, and the platform could not file it: ${refusal.message}. ` +
          'The family holds the bands; the sale and the redemption are held in quarantine for a person to look at.',
        detail,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
      },
      { flapWindowSeconds: 0 },
    );
  } catch (err) {
    scope.log?.error(
      { err, bookingId: row.id, code: refusal.code },
      'a quarantined box redemption could not be alerted; its quarantine row names it',
    );
  }
  throw new RefuseEvent('conflict', refusal.code, refusal.message);
}

/** The booking a box names, inside the credential's operator, locked for the claim. */
async function lockedBooking(tx: Tx, scope: BatchScope, bookingId: string): Promise<BookingRow> {
  const [row] = await tx
    .select()
    .from(booking)
    .where(and(eq(booking.id, bookingId), eq(booking.operatorId, scope.auth.operatorId)))
    .for('update')
    .limit(1);
  if (!row) {
    throw new RefuseEvent('poison', 'SYNC_BOOKING_UNKNOWN', 'That booking is not one of this park’s');
  }
  if (row.branchId !== scope.auth.branchId) {
    throw new RefuseEvent(
      'poison',
      'SYNC_BOOKING_NOT_OURS',
      'That booking is for another branch than the box that redeemed it',
    );
  }
  return row;
}

/** The gateway invoice that paid the booking, for the tender's reconciliation (as online). */
async function onlineInvoiceOf(tx: Tx, bookingId: string): Promise<string | null> {
  const [paid] = await tx
    .select({ invoiceNo: paymentAttempt.invoiceNo })
    .from(paymentAttempt)
    .where(
      and(
        sql`${paymentAttempt.payload} ->> 'bookingId' = ${bookingId}`,
        isNull(paymentAttempt.saleId),
        inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]),
      ),
    )
    .orderBy(desc(paymentAttempt.createdAt))
    .limit(1);
  return paid?.invoiceNo ?? null;
}

/**
 * The sale a box committed for a booking it redeemed offline.
 *
 * FIRST ARRIVAL CLAIMS. The booking is taken `FOR UPDATE`; a booking already
 * redeemed — by another box, or at a counter online — refuses this sale into
 * quarantine with an alert naming both. Otherwise, in the event's savepoint:
 * the claim (`redeemBooking`, with the band codes the family holds and the
 * counter's own instant), the sale committed against the booking at the prices
 * it was PAID at, the box's journal columns, the paid-online tender that
 * closes it under the number the box printed, and then the replay's own half —
 * the box's bands recorded as they are and the audit row naming the event.
 */
async function applyBoxBookingSale(
  tx: Tx,
  scope: BatchScope,
  event: PreparedEvent,
  payload: z.infer<typeof OfflineSalePayloadSchema>,
  mark: { bookingId: string; redemptionId: string | null },
): Promise<ApplyResult> {
  const replay = replayScope(scope, event);
  // S2-12 closing audit — a booking's redemption is settled by the money the
  // family paid online, and by nothing else: this path files the sale under
  // the paid-online tender and drops the box's tenders. A sale that names a
  // booking and carries any other money (cash, a card) is not a redemption the
  // box's `booking.redeem` wrote, and filing it here would erase that money.
  // Held for a person, whole — never applied blind.
  const foreign = payload.tenders.filter((t) => t.methodCode !== PAID_ONLINE_TENDER_CODE);
  if (foreign.length > 0) {
    throw new RefuseEvent(
      'conflict',
      'SYNC_BOOKING_SALE_TENDER',
      `A sale naming a booking carries ${foreign.map((t) => `${t.methodCode} ${formatTHB(t.amountSatang)}`).join(', ')}; a redemption is paid online only, so it was not applied`,
    );
  }
  const row = await lockedBooking(tx, scope, mark.bookingId);
  const withoutMoney = { ...payload, tenders: [] };

  // This sale again (a replay of the event, or under a new envelope): the
  // redemption was written with it the first time. The replay's own half is
  // idempotent on every key, so it answers as the first did.
  const [existing] = await tx
    .select({ id: sale.id, bookingId: sale.bookingId })
    .from(sale)
    .where(eq(sale.id, payload.saleId))
    .limit(1);
  if (existing) {
    if (existing.bookingId !== row.id) {
      throw new RefuseEvent('conflict', 'SYNC_SALE_ID_TAKEN', 'That sale id already names another sale');
    }
    return { ...saleApplied(await replayOfflineSale(tx, replay, withoutMoney)), entityType: 'sale' };
  }

  const first = await firstRedemptionOf(tx, row.id);
  /** This box's redemption, as every refusal below names it. */
  const boxSide = {
    saleId: payload.saleId,
    redeemedAt: replay.occurredAt.toISOString(),
    receiptNumber: payload.receipt?.number ?? null,
    redemptionId: mark.redemptionId,
  };
  if (first || row.status === 'redeemed') {
    return refuseSecondRedemption(scope, event, row, first, boxSide);
  }
  if (row.status !== REDEEMABLE_STATUS) {
    // The box's copy said paid and the platform's does not: never filed blind.
    return refuseQuarantinedRedemption(
      scope,
      event,
      row,
      {
        code: 'SYNC_BOOKING_NOT_PAID',
        message: `Booking ${row.reference} is ${row.status} here, so the box's redemption of it was not applied`,
      },
      boxSide,
    );
  }
  if (payload.cart.expectedTotalSatang !== row.totalSatang) {
    return refuseQuarantinedRedemption(
      scope,
      event,
      row,
      {
        code: 'BOOKING_TOTAL_DRIFT',
        message: `Booking ${row.reference} was paid ${formatTHB(row.totalSatang)}, and the box filed ${formatTHB(payload.cart.expectedTotalSatang)}`,
      },
      boxSide,
    );
  }

  // 1. THE CLAIM, at the counter's own instant, with the bands the family holds.
  const bandCodes = payload.bands
    .map((b) => bandShortCode(b.code))
    .filter((c): c is string => !!c);
  const claimed = await redeemBooking(tx, {
    bookingId: row.id,
    operatorId: scope.auth.operatorId,
    actorAccountId: replay.actorAccountId,
    stationId: replay.stationId,
    bandCodes,
    now: replay.occurredAt,
  });

  // 2. THE SALE, at the prices the family paid (`priceBasisOfBooking`, as online).
  const lines = linesOf(claimed).filter((l) => l.packageId && (l.kids > 0 || l.adults > 0));
  const bag = (claimed.payload ?? {}) as Record<string, unknown>;
  const tier = typeof bag.tier === 'string' && bag.tier ? bag.tier : 'tourist';
  const rateMode = bag.rateMode === 'weekend' ? 'weekend' : 'weekday';
  const socksId = payload.cart.socks?.addOnId ?? null;
  const [socks] = socksId
    ? await tx
        .select({ id: product.id })
        .from(product)
        .where(and(eq(product.id, socksId), eq(product.operatorId, scope.auth.operatorId)))
        .limit(1)
    : [];
  const actor: ActorContext = {
    accountId: replay.actorAccountId,
    operatorId: scope.auth.operatorId,
    branchId: claimed.branchId,
  };
  const memberId = claimed.memberId
    ? await survivingMemberId(tx, scope.auth.operatorId, claimed.memberId)
    : null;
  const input: CommitSaleInput = {
    id: payload.saleId,
    stationId: replay.stationId,
    branchId: claimed.branchId,
    memberId,
    visitId: payload.cart.visitId ?? null,
    bookingId: claimed.id,
    lines: payload.cart.lines,
    ...(payload.cart.socks ? { socks: payload.cart.socks } : {}),
    note: payload.cart.note ?? `Online booking ${claimed.reference}`,
    actionId: replay.actionId,
    occurredAt: replay.occurredAt.toISOString(),
    expectedTotalSatang: claimed.totalSatang,
  };
  try {
    await tx.transaction((sp) =>
      commitSale(sp, actor, input, replay.occurredAt, {
        priceBasis: priceBasisOfBooking(tier, rateMode, lines, socks?.id ?? null),
        printing: 'skip',
        catalogueVersion: payload.catalogueVersion ?? null,
      }),
    );
  } catch (err) {
    if (err instanceof AppError && (err.code === 'SALE_TOTAL_MISMATCH' || err.code === 'SALE_LINE_PRICE_MISMATCH')) {
      return refuseQuarantinedRedemption(
        scope,
        event,
        row,
        {
          code: 'BOOKING_TOTAL_DRIFT',
          message: `Booking ${claimed.reference} was paid ${formatTHB(claimed.totalSatang)}, and the platform would file the box's sale at a different sum`,
        },
        boxSide,
      );
    }
    throw err;
  }

  // 3. THE BOX'S COLUMNS, while the sale is still open (`pos.sale_freeze`).
  await tx
    .update(sale)
    .set({
      origin: 'box',
      boxId: scope.auth.boxId,
      boxSeq: replay.boxSeq,
      sourceEventId: replay.eventId,
      ...(payload.staffTokenJti ? { staffTokenJti: payload.staffTokenJti } : {}),
    })
    .where(eq(sale.id, payload.saleId));

  // 4. SETTLED AS PAID ONLINE, under the number the box printed when it is free.
  const tenderActionId = payload.tenders[0]?.actionId ?? `paid-online:${payload.saleId}`;
  await finaliseSale(
    tx,
    actor,
    payload.saleId,
    {
      onlineTender: {
        bookingId: claimed.id,
        bookingReference: claimed.reference,
        onlineInvoiceNo: await onlineInvoiceOf(tx, claimed.id),
      },
      actionId: tenderActionId,
      printing: 'skip',
      adoptReceipt: payload.receipt ?? null,
    },
    replay.occurredAt,
  );
  // The tender was recorded with the box's link down, and the attempt says so
  // — as a cash tender replayed from a box does (`replayOfflineTender`). The
  // flag alone (SCRUM-477): the money is the booking's, settled above.
  await tx
    .update(paymentAttempt)
    .set({ offline: true })
    .where(
      and(eq(paymentAttempt.saleId, payload.saleId), eq(paymentAttempt.methodCode, PAID_ONLINE_TENDER_CODE)),
    );

  // 5. The box's bands, and the audit row that names the event.
  const outcome = await replayOfflineSale(tx, replay, {
    ...withoutMoney,
    cart: { ...payload.cart, memberId },
  });
  await audit.record(tx, {
    actorAccountId: replay.actorAccountId,
    operatorId: scope.auth.operatorId,
    branchId: claimed.branchId,
    action: 'booking.redeem.offline',
    entityType: 'booking',
    entityId: claimed.id,
    before: { status: row.status },
    after: {
      reference: claimed.reference,
      saleId: payload.saleId,
      receiptNumber: outcome.receiptNumber,
      boxId: scope.auth.boxId,
      stationId: replay.stationId,
      redemptionId: mark.redemptionId,
      redeemedAt: replay.occurredAt.toISOString(),
      totalSatang: claimed.totalSatang,
      tender: PAID_ONLINE_AUDIT,
      bandCodes,
    },
    requestId: null,
    actionId: replay.actionId,
    sourceEventId: replay.eventId,
  });
  return saleApplied(outcome);
}

const PAID_ONLINE_AUDIT = 'paid_online';

const HANDLERS: Record<string, EventHandler> = {
  /**
   * A member created at a counter, possibly with no internet.
   *
   * **The merge is the interesting half.** A family arrives, gives the same
   * phone number at Reception Till 1 and at Counter 2, and both boxes are
   * offline — so each mints its own member with its own id, and both are right.
   * At sync the operator's unique phone is what decides: the first to arrive
   * survives, the second is recorded as a merge naming BOTH event ids, and the
   * surviving member is published to the change feed carrying
   * `mergedFromMemberId` so the second box can repoint the sale it is holding.
   *
   * The alternative — refusing the second — would throw away a fact somebody
   * typed, and picking by timestamp would make the answer depend on two clocks
   * agreeing, which is the thing this whole file assumes they do not.
   */
  'member.created': {
    schema: MemberCreatedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof MemberCreatedSchema>) {
      const phone = normalizePhone(payload.phone);
      if (!phone) {
        throw new RefuseEvent('poison', 'SYNC_PHONE_INVALID', 'The phone number is not usable');
      }
      const operatorId = scope.auth.operatorId;

      const [byId] = await tx
        .select()
        .from(member)
        .where(and(eq(member.id, payload.memberId), eq(member.operatorId, operatorId)))
        .limit(1);
      if (byId) {
        // Already here — created through the HTTP route with the same
        // client-minted id, or applied before the ledger was swept. Nothing to
        // do, and emphatically not a conflict.
        return { entityType: 'member', entityId: byId.id };
      }

      // A live member only (SCRUM-273): an archived one no longer holds the
      // phone, so a box's new member is created rather than merged into a
      // record nobody can find.
      const [byPhone] = await tx
        .select()
        .from(member)
        .where(
          and(eq(member.operatorId, operatorId), eq(member.phone, phone), isNull(member.archivedAt)),
        )
        .limit(1);

      if (byPhone) {
        // Which event created the survivor. The audit row is the index into
        // that, and it outlives the ledger row it points at.
        const [origin] = await tx
          .select({ sourceEventId: sql<string | null>`source_event_id` })
          .from(sql`core.audit_log`)
          .where(sql`entity_type = 'member' and entity_id = ${byPhone.id} and action = 'member.create'`)
          .orderBy(sql`created_at asc`)
          .limit(1);

        await audit.record(tx, {
          actorAccountId: event.envelope.actorAccountId ?? null,
          operatorId,
          branchId: scope.auth.branchId,
          action: 'member.merge',
          entityType: 'member',
          entityId: byPhone.id,
          before: { memberId: payload.memberId },
          after: { mergedIntoMemberId: byPhone.id, boxId: scope.auth.boxId, ...freshMark(payload) },
          requestId: null,
          actionId: event.envelope.actionId ?? null,
          sourceEventId: event.envelope.eventId,
        });

        /**
         * The discarded id keeps working (OD-7): the children, visits and
         * sales the second counter recorded under it land on the survivor.
         * Idempotent, because an id is merged once, into one survivor.
         */
        await tx
          .insert(memberAlias)
          .values({
            aliasMemberId: payload.memberId,
            operatorId,
            memberId: byPhone.id,
            sourceEventId: event.envelope.eventId,
          })
          .onConflictDoNothing();

        return {
          entityType: 'member',
          entityId: byPhone.id,
          anomalies: [
            {
              kind: 'merge',
              relatedEventId: origin?.sourceEventId ?? null,
              detail: {
                survivingMemberId: byPhone.id,
                discardedMemberId: payload.memberId,
                boxId: scope.auth.boxId,
              },
            },
          ],
          changes: [
            {
              scope: 'members',
              entityType: 'member',
              entityId: byPhone.id,
              payload: memberChange(byPhone, { mergedFromMemberId: payload.memberId }),
            },
          ],
        };
      }

      const [created] = await tx
        .insert(member)
        .values({
          id: payload.memberId,
          operatorId,
          phone,
          nickname: payload.nickname.trim(),
          name: payload.name ?? null,
          preferredChannel: payload.preferredChannel ?? null,
          createdVia: payload.createdVia,
        })
        .returning();

      await audit.record(tx, {
        actorAccountId: event.envelope.actorAccountId ?? null,
        operatorId,
        branchId: scope.auth.branchId,
        action: 'member.create',
        entityType: 'member',
        entityId: created!.id,
        after: { nickname: created!.nickname, createdVia: created!.createdVia, ...freshMark(payload) },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });

      return {
        entityType: 'member',
        entityId: created!.id,
        changes: [
          {
            scope: 'members',
            entityType: 'member',
            entityId: created!.id,
            payload: memberChange(created!),
          },
        ],
      };
    },
  },

  'member.updated': {
    schema: MemberUpdatedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof MemberUpdatedSchema>) {
      // An edit made under a merged id is an edit of the survivor (OD-7).
      const memberId = await survivingMemberId(tx, scope.auth.operatorId, payload.memberId);
      const [before] = await tx
        .select()
        .from(member)
        .where(and(eq(member.id, memberId), eq(member.operatorId, scope.auth.operatorId)))
        .limit(1);
      if (!before) {
        // The box is ahead of us: it edited a member whose creation has not
        // arrived. Quarantined rather than dropped, because the create is
        // probably in the next batch and a person can replay this afterwards.
        throw new RefuseEvent('apply_failed', 'SYNC_MEMBER_ABSENT', 'No such member here yet');
      }
      const patch: Partial<typeof member.$inferInsert> = {};
      if (payload.nickname !== undefined) patch.nickname = payload.nickname.trim();
      if (payload.name !== undefined) patch.name = payload.name ?? null;
      if (payload.email !== undefined) patch.email = payload.email ?? null;
      if (payload.notes !== undefined) patch.notes = payload.notes ?? null;
      if (payload.preferredChannel !== undefined) {
        patch.preferredChannel = payload.preferredChannel ?? null;
      }
      const [after] = await tx
        .update(member)
        .set(patch)
        .where(eq(member.id, memberId))
        .returning();

      await audit.record(tx, {
        actorAccountId: event.envelope.actorAccountId ?? null,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
        action: 'member.update',
        entityType: 'member',
        entityId: memberId,
        before,
        after: { ...after, ...freshMark(payload) },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });

      return {
        entityType: 'member',
        entityId: memberId,
        changes: [
          {
            scope: 'members',
            entityType: 'member',
            entityId: memberId,
            payload: memberChange(after!),
          },
        ],
      };
    },
  },

  /**
   * A tier changed at a counter with no internet (offline plan OD-11).
   *
   * An upgrade on a checked document, or a downgrade by somebody holding
   * `pos:member:tier_downgrade` — the permission was checked on the box from
   * its cached copy, as it is checked online by the route. The evidence and
   * the tier move together here exactly as `POST /members/:id/tier-verification`
   * and `revokeTierVerification` move them: a member never holds a discounted
   * tier with no document behind it. The verification row's id is the box's,
   * so a fact that arrives twice files one row.
   */
  'member.tier_changed': {
    schema: OfflineMemberTierChangedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof OfflineMemberTierChangedSchema>) {
      const operatorId = scope.auth.operatorId;
      const memberId = await survivingMemberId(tx, operatorId, payload.memberId);
      const [m] = await tx
        .select()
        .from(member)
        .where(and(eq(member.id, memberId), eq(member.operatorId, operatorId)))
        .for('update')
        .limit(1);
      if (!m) {
        throw new RefuseEvent('apply_failed', 'SYNC_MEMBER_ABSENT', 'No such member here yet');
      }
      // Read after locking the member: an online commit racing this replay wins once.
      const [existing] = await tx.select().from(memberTierVerification)
        .where(eq(memberTierVerification.id, payload.verificationId)).limit(1);
      if (existing) {
        if (existing.memberId !== m.id ||
            (existing.evidenceType === TIER_REVOKED_EVIDENCE_TYPE) !== (payload.direction === 'downgrade')) {
          throw new RefuseEvent('poison', 'ID_IN_USE', 'That verification id already names another record');
        }
        return { entityType: 'member_tier_verification', entityId: existing.id };
      }
      const actorAccountId = event.envelope.actorAccountId ?? null;

      let toTier: string;
      let evidence: { type: string; expiresAt: Date | null; note: string | null };
      let action: 'member.tier_verify' | 'member.tier_revoke';
      if (payload.direction === 'upgrade') {
        const [target] = await tx
          .select({ code: tier.code })
          .from(tier)
          .where(and(eq(tier.operatorId, operatorId), eq(tier.code, payload.toTier)))
          .limit(1);
        if (!target) {
          throw new RefuseEvent('poison', 'SYNC_TIER_UNKNOWN', `Unknown tier "${payload.toTier}"`);
        }
        // SCRUM-772: a rate confirmed at the till with no document is the Thai
        // rate only, with no expiry and no note — the route's rule, here too.
        if (payload.evidenceType === TIER_APPROVAL_EVIDENCE) {
          const problem = tierConfirmationProblem(payload);
          if (problem) throw new RefuseEvent('poison', 'SYNC_TIER_EVIDENCE', problem);
        }
        toTier = target.code;
        evidence = {
          type: payload.evidenceType,
          expiresAt: payload.evidenceExpiresAt
            ? new Date(`${payload.evidenceExpiresAt}T00:00:00Z`)
            : null,
          note: payload.note ?? null,
        };
        action = 'member.tier_verify';
      } else {
        const [baseline] = await tx
          .select({ code: tier.code })
          .from(tier)
          .where(and(eq(tier.operatorId, operatorId), eq(tier.isDefault, true), isNull(tier.archivedAt)))
          .limit(1);
        if (!baseline) {
          throw new RefuseEvent(
            'apply_failed',
            'SYNC_TIER_NO_BASELINE',
            'This operator has no baseline tier configured, so there is no rate to put this member back on',
          );
        }
        // Already at the baseline: the counter's decision stands and there is
        // nothing to take back, so nothing is written.
        if (m.tierCode === baseline.code) return { entityType: 'member', entityId: m.id };
        toTier = baseline.code;
        evidence = { type: TIER_REVOKED_EVIDENCE_TYPE, expiresAt: null, note: payload.reason };
        action = 'member.tier_revoke';
      }

      await tx.insert(memberTierVerification).values({
        id: payload.verificationId,
        memberId: m.id,
        fromTier: m.tierCode,
        toTier,
        evidenceType: evidence.type,
        evidenceExpiresAt: evidence.expiresAt,
        verifiedByAccountId: actorAccountId,
        branchId: scope.auth.branchId,
        note: evidence.note,
      });
      const [after] = await tx
        .update(member)
        .set({ tierCode: toTier })
        .where(eq(member.id, m.id))
        .returning();
      await audit.record(tx, {
        actorAccountId,
        operatorId,
        branchId: scope.auth.branchId,
        action,
        entityType: 'member_tier_verification',
        entityId: payload.verificationId,
        before: { tierCode: m.tierCode },
        after: {
          memberId: m.id,
          toTier,
          evidenceType: evidence.type,
          ...(payload.direction === 'upgrade'
            ? { evidenceExpiresAt: payload.evidenceExpiresAt ?? null }
            : { reason: payload.reason }),
          boxId: scope.auth.boxId,
          ...freshMark(payload),
        },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });
      return {
        entityType: 'member_tier_verification',
        entityId: payload.verificationId,
        changes: [
          { scope: 'members', entityType: 'member', entityId: m.id, payload: memberChange(after!) },
        ],
      };
    },
  },

  'child.created': {
    schema: ChildCreatedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof ChildCreatedSchema>) {
      // A child recorded under a merged id belongs to the survivor (OD-7).
      const memberId = await survivingMemberId(tx, scope.auth.operatorId, payload.memberId);
      const viaAlias = memberId !== payload.memberId;
      // The guardian proves the tenancy: a child is only reachable through a
      // member of this box's own operator, exactly as on the HTTP route.
      const [guardian] = await tx
        .select({ id: member.id, childrenReviewSince: member.childrenReviewSince })
        .from(member)
        .where(and(eq(member.id, memberId), eq(member.operatorId, scope.auth.operatorId)))
        .limit(1);
      if (!guardian) {
        throw new RefuseEvent('apply_failed', 'SYNC_MEMBER_ABSENT', 'No such member here yet');
      }
      const [existing] = await tx
        .select()
        .from(child)
        .where(eq(child.id, payload.childId))
        .limit(1);
      if (existing) return { entityType: 'child', entityId: existing.id };

      /**
       * Children are never merged automatically (OD-7). A child arriving
       * through an alias onto a survivor that already has children is kept as
       * its own record, and the member is flagged for staff to confirm who is
       * who at the next visit — so no allergy note disappears into a guess.
       */
      let flagged: typeof member.$inferSelect | null = null;
      if (viaAlias && !guardian.childrenReviewSince) {
        // SCRUM-1024 (step F3) — the survivor's own children by the batch's
        // switch: `child.member_id` at `off` (the very condition), the
        // survivor's families otherwise; the member's state not asked, as before.
        const [sibling] = await tx
          .select({ id: child.id })
          .from(child)
          .where(
            and(
              childOfMember(scope.familyMode, { operatorId: scope.auth.operatorId, memberId, memberLive: false }),
              isNull(child.archivedAt),
            ),
          )
          .limit(1);
        if (sibling) {
          const [marked] = await tx
            .update(member)
            .set({ childrenReviewSince: event.occurredAt })
            .where(eq(member.id, memberId))
            .returning();
          flagged = marked ?? null;
        }
      }

      // SCRUM-1024 — the child lands in the (surviving) member's family; nothing reads it yet.
      const { familyId } = await ensureFamilyFor(tx, { operatorId: scope.auth.operatorId, memberId, source: 'sync',
        context: { accountId: event.envelope.actorAccountId ?? null, branchId: scope.auth.branchId, stationId: event.envelope.stationId ?? null } });
      const [created] = await tx
        .insert(child)
        .values({
          id: payload.childId,
          memberId,
          familyId,
          name: payload.name.trim(),
          dateOfBirth: payload.dateOfBirth ?? null,
          ageYears: payload.ageYears ?? null,
          allergies: payload.allergies ?? null,
          medicalNotes: payload.medicalNotes ?? null,
          medicalAlert: payload.medicalAlert ?? Boolean(payload.allergies),
          dietary: payload.dietary ?? null,
          foodRestrictions: payload.foodRestrictions ?? null,
          notes: payload.notes ?? null,
          consentRecordedAt: event.occurredAt,
        })
        .returning();

      await audit.record(tx, {
        actorAccountId: event.envelope.actorAccountId ?? null,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
        action: 'child.create',
        entityType: 'child',
        entityId: created!.id,
        // Not the allergy text: an audit row is read on a Console page, and
        // what changed is enough to answer "who added this child and when".
        after: {
          memberId,
          medicalAlert: created!.medicalAlert,
          ...(viaAlias ? { recordedUnderMemberId: payload.memberId } : {}),
          ...(flagged ? { childrenReviewFlagged: true } : {}),
          ...freshMark(payload),
        },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });

      return {
        entityType: 'child',
        entityId: created!.id,
        changes: [
          {
            scope: 'members',
            entityType: 'child',
            entityId: created!.id,
            payload: childChange(created!),
          },
          ...(flagged
            ? [
                {
                  scope: 'members' as const,
                  entityType: 'member',
                  entityId: flagged.id,
                  payload: memberChange(flagged),
                },
              ]
            : []),
        ],
      };
    },
  },

  'child.updated': {
    schema: ChildUpdatedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof ChildUpdatedSchema>) {
      const [before] = await tx.select().from(child).where(eq(child.id, payload.childId)).limit(1);
      if (!before) {
        throw new RefuseEvent('apply_failed', 'SYNC_CHILD_ABSENT', 'No such child here yet');
      }
      // SCRUM-1024 (step F3) — the owner check by the batch's switch, as the
      // till's edit reads it: at `off` the child's own member in this
      // operator; otherwise a live guardian of the child's family inside this
      // operator. The member's state is not asked, as it never was here.
      const [guardian] = scope.familyMode === 'off'
        ? await tx
          .select({ id: member.id })
          .from(member)
          .where(and(eq(member.id, before.memberId), eq(member.operatorId, scope.auth.operatorId)))
          .limit(1)
        : await tx
          .select({ id: child.id })
          .from(child)
          .where(and(eq(child.id, before.id), childGuardedInOperator({ operatorId: scope.auth.operatorId, memberLive: false })))
          .limit(1);
      if (!guardian) {
        throw new RefuseEvent('poison', 'SYNC_CHILD_NOT_OURS', 'That child belongs elsewhere');
      }
      const patch: Partial<typeof child.$inferInsert> = {};
      if (payload.name !== undefined) patch.name = payload.name.trim();
      if (payload.dateOfBirth !== undefined) patch.dateOfBirth = payload.dateOfBirth ?? null;
      if (payload.ageYears !== undefined) patch.ageYears = payload.ageYears ?? null;
      if (payload.allergies !== undefined) {
        patch.allergies = payload.allergies ?? null;
        patch.medicalAlert = payload.medicalAlert ?? Boolean(payload.allergies);
      }
      if (payload.medicalNotes !== undefined) patch.medicalNotes = payload.medicalNotes ?? null;
      if (payload.medicalAlert !== undefined) patch.medicalAlert = payload.medicalAlert;
      if (payload.dietary !== undefined) patch.dietary = payload.dietary ?? null;
      if (payload.foodRestrictions !== undefined) {
        patch.foodRestrictions = payload.foodRestrictions ?? null;
      }
      if (payload.notes !== undefined) patch.notes = payload.notes ?? null;
      patch.lastConfirmedAt = event.occurredAt;

      /**
       * SCRUM-1060 — the till gave this change the action id it sent online
       * too. Already written under it (the online write whose answer was
       * lost, or this fact's twin): applied once, nothing published again.
       * The action id already naming a different change to this child is
       * poison: kept in quarantine, never applied or acked as written.
       */
      const seen = await childChangeWritten(tx, { operatorId: scope.auth.operatorId, childId: payload.childId,
        actionId: event.envelope.actionId, change: patch });
      if (seen === 'other') {
        throw new RefuseEvent('poison', 'ID_IN_USE', 'That action id already names another change to this child');
      }
      if (seen === 'written') {
        return { entityType: 'child', entityId: payload.childId };
      }

      const [after] = await tx
        .update(child)
        .set(patch)
        .where(eq(child.id, payload.childId))
        .returning();

      await audit.record(tx, {
        actorAccountId: event.envelope.actorAccountId ?? null,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
        action: 'child.update',
        entityType: 'child',
        entityId: payload.childId,
        before: childAuditView(before),
        after: { ...childAuditView(after), ...freshMark(payload) },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });

      return {
        entityType: 'child',
        entityId: payload.childId,
        changes: [
          {
            scope: 'members',
            entityType: 'child',
            entityId: payload.childId,
            payload: childChange(after!),
          },
        ],
      };
    },
  },

  'visit.children_added': {
    schema: OfflineVisitChildrenAddedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof OfflineVisitChildrenAddedSchema>) {
      const memberId = await survivingMemberId(tx, scope.auth.operatorId, payload.memberId);
      try {
        const answer = await addVisitChildren(tx, {
          ...payload,
          memberId,
          operatorId: scope.auth.operatorId,
          branchId: scope.auth.branchId,
          familyMode: scope.familyMode,
          now: event.occurredAt,
          actor: { actorAccountId: event.envelope.actorAccountId ?? null,
            actionId: event.envelope.actionId ?? null, sourceEventId: event.envelope.eventId },
          auditAfter: { boxId: scope.auth.boxId, ...freshMark(payload) },
        });
        const [m] = await tx.select().from(member).where(eq(member.id, memberId)).limit(1);
        return { entityType: 'visit', entityId: answer.id,
          changes: m ? [{ scope: 'members' as const, entityType: 'member', entityId: m.id, payload: memberChange(m) }] : [] };
      } catch (err) {
        if (err instanceof AppError) throw new RefuseEvent(
          err.code === 'ID_IN_USE' ? 'poison' : 'apply_failed', err.code, err.message);
        throw err;
      }
    },
  },

  'visit.created': {
    schema: VisitCreatedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof VisitCreatedSchema>) {
      const [existing] = await tx.select().from(visit).where(eq(visit.id, payload.visitId)).limit(1);
      if (existing) return { entityType: 'visit', entityId: existing.id };

      // A visit recorded under a merged id is the survivor's (OD-7).
      if (payload.memberId) {
        payload = {
          ...payload,
          memberId: await survivingMemberId(tx, scope.auth.operatorId, payload.memberId),
        };
      }

      if (payload.memberId) {
        const [guardian] = await tx
          .select({ id: member.id })
          .from(member)
          .where(
            and(eq(member.id, payload.memberId), eq(member.operatorId, scope.auth.operatorId)),
          )
          .limit(1);
        if (!guardian) {
          throw new RefuseEvent('apply_failed', 'SYNC_MEMBER_ABSENT', 'No such member here yet');
        }
      }

      /**
       * SCRUM-361 — the children `POST /visits` would accept, and no others.
       *
       * A `visit_child` row is the record that this child WAS in the park that
       * day. This path wrote one for every id the payload carried: the member
       * was checked against the operator, the children against nothing. So a
       * visit queued on a box could put another member's child, or a child the
       * guardian has asked to be taken off the saved list, on a visit — the
       * outcome SCRUM-337's archive and SCRUM-356's check on the route exist to
       * prevent, reached through the door that was still open behind them.
       *
       * The predicate is the route's: every named child is this member's own
       * and unarchived. Which way an id fails it — another member's, archived,
       * or not on this cloud at all — is not separated, for the reason the
       * route gives: nothing that can be done about it differs between them,
       * and all three say the same thing about the event, that the list it was
       * built from is not the list the cloud holds.
       *
       * Filed as `apply_failed` rather than `poison`: the payload is well
       * formed, and one of the ways to fail this is a `child.created` that has
       * not landed yet, which a replay of the quarantined event can still fix.
       *
       * The whole event is refused rather than the failing ids dropped. Half a
       * visit is a worse record than none: it would read as a day a child was
       * here without the rest of the party, filed by a box, with nobody told.
       */
      if (payload.childIds.length > 0) {
        if (!payload.memberId) {
          throw new RefuseEvent(
            'poison',
            'SYNC_VISIT_CHILD_NO_MEMBER',
            'Children on a visit need the member they are saved against',
          );
        }
        // Distinct, because the insert below tolerates a repeated id with
        // `onConflictDoNothing` and a repeat must not become a refusal.
        const named = [...new Set(payload.childIds)];
        // SCRUM-1024 (step F3) — "this member's own" by the batch's switch:
        // `child.member_id` at `off` (the very condition), the member's
        // families otherwise; the member's state not asked, as before. So a
        // visit an old box filed under a second parent's id, for the family's
        // children, is taken at `read` and refused at `off`, as today.
        const saved = await tx
          .select({ id: child.id })
          .from(child)
          .where(
            and(
              inArray(child.id, named),
              childOfMember(scope.familyMode, {
                operatorId: scope.auth.operatorId,
                memberId: payload.memberId,
                memberLive: false,
              }),
              isNull(child.archivedAt),
            ),
          );
        if (saved.length !== named.length) {
          throw new RefuseEvent(
            'apply_failed',
            'SYNC_VISIT_CHILD_NOT_SAVED',
            "One or more children are not on this member's saved list",
          );
        }
      }

      await tx.insert(visit).values({
        id: payload.visitId,
        operatorId: scope.auth.operatorId,
        // From the credential. A box cannot record a visit at another branch.
        branchId: scope.auth.branchId,
        memberId: payload.memberId ?? null,
        visitDate: payload.visitDate,
        status: payload.status,
        createdByAccountId: event.envelope.actorAccountId ?? null,
      });
      for (const childId of payload.childIds) {
        await tx
          .insert(visitChild)
          .values({ visitId: payload.visitId, childId, confirmedAt: event.occurredAt })
          .onConflictDoNothing();
      }

      await audit.record(tx, {
        actorAccountId: event.envelope.actorAccountId ?? null,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
        action: 'visit.create',
        entityType: 'visit',
        entityId: payload.visitId,
        after: {
          memberId: payload.memberId ?? null,
          children: payload.childIds.length,
          ...freshMark(payload),
        },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });

      /**
       * Staff confirmed who is visiting, which is the confirmation OD-7's flag
       * was waiting for: a merged family's children have been looked at by a
       * person. Cleared, and the member republished so every box stops asking.
       */
      if (payload.memberId && payload.childIds.length > 0) {
        const [cleared] = await tx
          .update(member)
          .set({ childrenReviewSince: null })
          .where(and(eq(member.id, payload.memberId), sql`${member.childrenReviewSince} is not null`))
          .returning();
        if (cleared) {
          return {
            entityType: 'visit',
            entityId: payload.visitId,
            changes: [
              { scope: 'members', entityType: 'member', entityId: cleared.id, payload: memberChange(cleared) },
            ],
          };
        }
      }

      return { entityType: 'visit', entityId: payload.visitId };
    },
  },

  /**
   * A manager took a live station away from the till that was holding it.
   *
   * Not a business record like the four above — nothing about the park changes
   * — but the ticket asks for it by name, and for a good reason: displacing a
   * colleague mid-sale is precisely the thing somebody asks about a week
   * later, and the answer has to survive the box having been offline when it
   * happened. That is why it travels as a fact rather than being written where
   * the button was pressed: the box that took the station may not have had the
   * internet at the time, and an audit trail with holes in it on exactly the
   * days the link was bad is worth very little.
   *
   * The station is checked against the credential's own stations by
   * `prepareEvent`, so a box cannot report a takeover at somebody else's
   * counter.
   */
  'station.takeover': {
    schema: StationTakeoverSchema,
    async apply(tx, scope, event, payload: z.infer<typeof StationTakeoverSchema>) {
      const stationId = event.envelope.stationId;
      if (!stationId) {
        throw new RefuseEvent('poison', 'SYNC_STATION_MISSING', 'A takeover names no station');
      }
      // Who did it. The box refuses to mint one of these without an account,
      // and the cloud refuses to file one that arrives without a name anyway:
      // an audit row reading "somebody took the till" answers nothing.
      const actorAccountId = event.envelope.actorAccountId ?? null;
      if (!actorAccountId) {
        throw new RefuseEvent(
          'actor_unknown',
          'SYNC_TAKEOVER_ANONYMOUS',
          'A takeover has to name the account that took the station',
        );
      }
      await recordStationTakeover(tx, {
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
        stationId,
        actorAccountId,
        payload,
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });
      return { entityType: 'station', entityId: stationId };
    },
  },

  /**
   * A SALE TAKEN WITH NO INTERNET (S2-10a, Slice G).
   *
   * The first money to travel this way, and the reason the ledger was built
   * with members and visits first: the rules below are the same three every
   * handler above follows — the tenancy from the credential, the audit row
   * naming the event, the refusal filed whole — applied to the one kind of fact
   * where getting it wrong costs the park money rather than a duplicated
   * record.
   *
   * WHAT IS CHECKED HERE AND WHAT IS CHECKED IN `payments/offline.ts`: this is
   * the door, and a door's job is identity. The station comes off the envelope
   * (the push loop has already refused one that is not on this box —
   * `SYNC_STATION_NOT_ON_BOX`, inside each event's own savepoint), the operator
   * and branch come off the credential, and the account that took the money
   * must be named. What the sale IS — the price, the tenders, the receipt
   * number — belongs to the service, which is the same one the counter uses.
   */
  'sale.finalised': {
    schema: OfflineSalePayloadSchema,
    async apply(tx, scope, event, payload: z.infer<typeof OfflineSalePayloadSchema>) {
      // S2-12 round 5 — the sale a box committed for a booking it redeemed
      // offline: filed as the counter's online redemption files one.
      const mark = BookingSaleMarkSchema.safeParse(event.envelope.payload);
      if (mark.success && mark.data.cart.bookingId) {
        return applyBoxBookingSale(tx, scope, event, payload, {
          bookingId: mark.data.cart.bookingId,
          redemptionId: mark.data.cart.bookingRedemptionId ?? null,
        });
      }
      const replay = {
        ...replayScope(scope, event),
        // OD-8: asked only when today's prices disagree with the box's.
        catalogueVersion: () =>
          catalogueVersionOf(tx, scope.auth.operatorId, scope.auth.branchId as string),
      };
      // A sale rung up under a merged member's id is the survivor's (OD-7).
      const memberId = payload.cart.memberId
        ? await survivingMemberId(tx, scope.auth.operatorId, payload.cart.memberId)
        : null;
      const outcome = await replayOfflineSale(
        tx,
        replay,
        memberId && memberId !== payload.cart.memberId
          ? { ...payload, cart: { ...payload.cart, memberId } }
          : payload,
      );
      // SCRUM-401 — a promo code filed at the value the till applied, where the
      // park's definition says otherwise today: flagged, never refused, because
      // the money was taken. On the pool, as every alert a handler raises, and
      // best-effort: an alert that cannot be written is logged, never thrown, so
      // it cannot quarantine the sale it is about.
      await raiseOfflinePromoAlerts(
        scope.db,
        {
          operatorId: scope.auth.operatorId,
          branchId: scope.auth.branchId,
          boxName: `${scope.auth.name} (${scope.auth.slot})`,
        },
        outcome,
        scope.log,
      );
      const boxName = `${scope.auth.name} (${scope.auth.slot})`;
      const saleName = outcome.receiptNumber ?? outcome.saleId;
      // OD-8 — filed at the box's price because the catalogue had moved on.
      if (outcome.priceFiledAsTaken) {
        const priced = outcome.priceFiledAsTaken;
        await raiseSaleAlert(scope, {
          key: `sale.offline_price:${outcome.saleId}`,
          category: 'sale.offline_price',
          subject: `Offline sale ${saleName} (${boxName})`,
          summary:
            `Offline sale ${saleName} was filed at ${formatTHB(priced.boxTotalSatang)}, the price the counter took it at from an older price list` +
            (priced.platformTotalSatang === null
              ? '; today’s prices would not sell it as it was rung up.'
              : `; today’s prices would have charged ${formatTHB(priced.platformTotalSatang)}.`),
          detail: { saleId: outcome.saleId, receiptNumber: outcome.receiptNumber, ...priced },
        });
      }
      /**
       * OD-9 — WHO IS THE ACTOR ON A FACT THAT SYNCS HOURS LATER? The account
       * that unlocked the box session, whose shift token the fact names.
       * Expiry since then does not matter. A token revoked BEFORE the sale
       * happened is still applied — a sale that happened is filed, not lost —
       * and raises a `revoked_actor` anomaly with an alert.
       */
      const revoked = await revokedBefore(tx, payload.staffTokenJti ?? null, replay.occurredAt);
      if (revoked) {
        await raiseSaleAlert(scope, {
          key: `sale.revoked_actor:${outcome.saleId}`,
          category: 'sale.revoked_actor',
          subject: `Offline sale ${saleName} (${boxName})`,
          summary: `Offline sale ${saleName} was taken on a shift token that had been revoked before the sale; it was filed, and needs a person to look at it.`,
          detail: {
            saleId: outcome.saleId,
            receiptNumber: outcome.receiptNumber,
            actorAccountId: replay.actorAccountId,
            staffTokenJti: revoked.jti,
            revokedAt: revoked.revokedAt.toISOString(),
            occurredAt: replay.occurredAt.toISOString(),
          },
        });
      }
      const applied = saleApplied(outcome);
      return revoked
        ? {
            ...applied,
            anomalies: [
              ...(applied.anomalies ?? []),
              {
                kind: 'revoked_actor' as const,
                detail: {
                  saleId: outcome.saleId,
                  actorAccountId: replay.actorAccountId,
                  staffTokenJti: revoked.jti,
                  revokedAt: revoked.revokedAt.toISOString(),
                  reason: revoked.reason,
                },
              },
            ],
          }
        : applied;
    },
  },

  /**
   * MONEY AGAINST A SALE THE CLOUD ALREADY HOLDS.
   *
   * The second half of a split tender, a terminal that answered after the sale
   * was pushed, a PAX QR the guest paid later. Separate from `sale.finalised`
   * because it genuinely happens later — and it is refused when its sale has
   * not arrived rather than filed against nothing; see `replayOfflineTender`,
   * which is where that rule is written down and why.
   */
  'payment.recorded': {
    schema: OfflinePaymentPayloadSchema,
    async apply(tx, scope, event, payload: z.infer<typeof OfflinePaymentPayloadSchema>) {
      const replay = replayScope(scope, event);
      const outcome = await replayOfflineTender(tx, replay, payload);
      return saleApplied(outcome);
    },
  },

  /**
   * A BOOKING REDEEMED AT A BOX WITH NO INTERNET (S2-12 round 5; OD-A9).
   *
   * Its sale travels ahead of it as `sale.finalised`, and whichever of the two
   * reaches here first with the sale writes the redemption
   * (`applyBoxBookingSale`). So this fact, arriving after its own sale, finds
   * the redemption already there and linked to that sale: it is applied once,
   * and every replay — the same envelope, or the same fact under a new one —
   * answers the same without writing again.
   *
   * A booking redeemed by ANOTHER sale — a second box's, or the counter's
   * online — is the case this handler exists for: quarantined with an alert
   * naming both, never applied blind. A sale that has not arrived yet (its
   * event is behind this one, or was itself held) is `apply_failed`, held to
   * replay once it has — as money that reaches the cloud before its sale is.
   */
  [BOOKING_REDEEMED_FACT]: {
    schema: OfflineBookingRedeemedSchema,
    async apply(tx, scope, event, payload: z.infer<typeof OfflineBookingRedeemedSchema>) {
      const replay = replayScope(scope, event);
      const row = await lockedBooking(tx, scope, payload.bookingId);
      const [own] = await tx
        .select({ id: sale.id, bookingId: sale.bookingId, operatorId: sale.operatorId })
        .from(sale)
        .where(eq(sale.id, payload.saleId))
        .limit(1);
      if (own && own.operatorId !== scope.auth.operatorId) {
        throw new RefuseEvent('poison', 'SYNC_SALE_NOT_OURS', 'That sale belongs to another park');
      }
      const first = await firstRedemptionOf(tx, row.id);
      const ours = !!own && own.bookingId === row.id;
      if (first && ours && first.saleId === own!.id) {
        // Applied with its sale. Nothing more to write.
        return { entityType: 'booking', entityId: row.id };
      }
      if (first || row.status === 'redeemed') {
        return refuseSecondRedemption(scope, event, row, first, {
          saleId: payload.saleId,
          redeemedAt: payload.redeemedAt,
          receiptNumber: payload.receiptNumber ?? null,
          redemptionId: payload.redemptionId,
        });
      }
      if (!own) {
        throw new RefuseEvent(
          'apply_failed',
          'SYNC_SALE_ABSENT',
          `The sale that redeemed booking ${row.reference} is not here yet, so the redemption waits for it`,
        );
      }
      if (own.bookingId !== row.id) {
        throw new RefuseEvent(
          'conflict',
          'SYNC_SALE_NOT_BOOKING',
          `That sale does not redeem booking ${row.reference}`,
        );
      }
      // The sale is here, linked, and no redemption was written with it (a
      // sale filed before this round's handler): the claim is written now.
      if (row.status !== REDEEMABLE_STATUS) {
        return refuseQuarantinedRedemption(
          scope,
          event,
          row,
          {
            code: 'SYNC_BOOKING_NOT_PAID',
            message: `Booking ${row.reference} is ${row.status} here, so the box's redemption of it was not applied`,
          },
          {
            saleId: payload.saleId,
            redeemedAt: payload.redeemedAt,
            receiptNumber: payload.receiptNumber ?? null,
            redemptionId: payload.redemptionId,
          },
        );
      }
      await redeemBooking(tx, {
        bookingId: row.id,
        operatorId: scope.auth.operatorId,
        actorAccountId: replay.actorAccountId,
        stationId: replay.stationId,
        bandCodes: payload.bandCodes,
        // The skew-checked instant (`replayScope`), never the box's raw clock.
        now: replay.occurredAt,
      });
      await audit.record(tx, {
        actorAccountId: replay.actorAccountId,
        operatorId: scope.auth.operatorId,
        branchId: row.branchId,
        action: 'booking.redeem.offline',
        entityType: 'booking',
        entityId: row.id,
        before: { status: row.status },
        after: {
          reference: row.reference,
          saleId: payload.saleId,
          receiptNumber: payload.receiptNumber ?? null,
          boxId: scope.auth.boxId,
          stationId: replay.stationId,
          redemptionId: payload.redemptionId,
          redeemedAt: payload.redeemedAt,
          bandCodes: payload.bandCodes,
          ...freshMark(payload),
        },
        requestId: null,
        actionId: replay.actionId,
        sourceEventId: replay.eventId,
      });
      return { entityType: 'booking', entityId: row.id };
    },
  },

  /**
   * THE GATE'S JOURNAL (S2-12 round 2; plan §2.5): one fact per outcome a
   * gate box reached about a band — a credited passage in or out, a refusal
   * at the reader, an open nobody passed, an alarm after an open.
   *
   * IDEMPOTENT ON THE BOX'S OWN ID. `eventId` is minted on the box and IS the
   * `pos.band_event` row's id, so a replay (the same fact again after an
   * unacknowledged push, a store restored, the Console's "Replay last batch")
   * writes nothing the second time and answers as the first did. The ledger
   * drops a repeated envelope already; this is the net under it for a fact
   * that arrives under a new envelope.
   *
   * The band must be ours: a band at another operator is poison, and a band
   * not here YET — minted on a box whose sale has not arrived — is held in
   * quarantine to replay, as a member edit ahead of its create is.
   *
   * No change is published: the occupancy projection that reads these rows
   * is round 4's. Reverse and tailgating raise an alert per gate station.
   */
  [GATE_EVENT_TYPE]: {
    schema: GateEventPayloadSchema,
    async apply(tx, scope, event, payload: z.infer<typeof GateEventPayloadSchema>) {
      const stationId = event.envelope.stationId;
      if (!stationId) {
        throw new RefuseEvent('poison', 'SYNC_STATION_MISSING', 'A gate event names no station');
      }
      const [existing] = await tx
        .select({ id: bandEvent.id, bandId: bandEvent.bandId })
        .from(bandEvent)
        .where(eq(bandEvent.id, payload.eventId))
        .limit(1);
      if (existing) {
        if (existing.bandId !== payload.bandId) {
          throw new RefuseEvent('conflict', 'SYNC_GATE_EVENT_ID_TAKEN', 'That gate event id names another band');
        }
        return { entityType: 'band', entityId: payload.bandId };
      }
      const [row] = await tx
        .select({ id: band.id, operatorId: band.operatorId, branchId: band.branchId })
        .from(band)
        .where(eq(band.id, payload.bandId))
        .limit(1);
      if (!row) {
        throw new RefuseEvent('apply_failed', 'SYNC_BAND_ABSENT', 'No such band here yet');
      }
      if (row.operatorId !== scope.auth.operatorId) {
        throw new RefuseEvent('poison', 'SYNC_BAND_NOT_OURS', 'That band belongs to another operator');
      }
      const detail: Record<string, unknown> = {
        clockTrusted: event.clockTrust === 'trusted',
        direction: payload.direction,
        side: payload.side,
        occurredAt: payload.occurredAt,
        ...(payload.reason ? { reason: payload.reason } : {}),
        ...(payload.alarm ? { alarm: payload.alarm } : {}),
        ...(payload.exitWithoutEntry ? { exitWithoutEntry: true } : {}),
        ...(payload.revoked ? { revoked: true } : {}),
        ...(payload.inferred ? { inferred: true } : {}),
        ...(payload.personInLane ? { personInLane: true } : {}),
        ...(payload.offline ? { offline: true } : {}),
        ...(row.branchId !== scope.auth.branchId ? { otherBranch: true } : {}),
        sourceEventId: event.envelope.eventId,
      };
      await tx
        .insert(bandEvent)
        .values({
          id: payload.eventId,
          bandId: payload.bandId,
          kind: payload.kind,
          stationId,
          boxId: scope.auth.boxId,
          detail,
          createdAt: event.occurredAt,
        })
        .onConflictDoNothing({ target: bandEvent.id });
      if (event.clockTrust === 'trusted') await startStayOnEntry(tx, scope.auth, { ...payload, occurredAt: event.occurredAt.toISOString() });
      await audit.record(tx, {
        actorAccountId: null,
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
        action: `gate.${payload.kind}`,
        entityType: 'band',
        entityId: payload.bandId,
        before: null,
        after: { ...detail, stationId, boxId: scope.auth.boxId, bandEventId: payload.eventId },
        requestId: null,
        actionId: event.envelope.actionId ?? null,
        sourceEventId: event.envelope.eventId,
      });
      if (payload.kind === 'alarm' && payload.alarm) {
        await raiseSaleAlert(scope, {
          key: `gate.${payload.alarm}:${stationId}`,
          category: `gate.${payload.alarm}`,
          subject: stationId,
          summary:
            payload.alarm === 'reverse'
              ? 'Someone went the wrong way through the gate after it opened'
              : 'Someone followed a guest through the gate',
          detail: { stationId, boxId: scope.auth.boxId, direction: payload.direction, side: payload.side },
        });
      }
      return { entityType: 'band', entityId: payload.bandId };
    },
  },

  /**
   * The Lucky Wheel's three facts (S2-07a) — `booth.spin_recorded`,
   * `promo.voucher_issued`, `booth.voucher_printed`, named as the booth module
   * in `@oto/box-agent` queues them. They live in `sync-booth.ts` because what
   * they file is a whole subsystem's worth of rules, and nothing about them
   * changes what a push does.
   */
  ...BOOTH_HANDLERS,
  ...CHECKIN_HANDLERS,
  /** S2-14a round 4 — `wallet.spent`: credit a box took offline under the cap (`sync-wallet.ts`). */
  ...WALLET_HANDLERS,
  /**
   * S2-20 E3 — `event.checked_in` and `event.checked_out`: a child checked in
   * or out at an event with the link down, bands and all (`sync-events.ts`).
   */
  ...EVENT_HANDLERS,
};

/**
 * The identity half of a money event, taken from the credential and the
 * envelope and never from the payload.
 *
 * WHICH INSTANT THE SALE HAPPENED AT is decided here rather than in the
 * service, because the evidence is here: `prepareEvent` has already weighed the
 * box's own reported clock offset and chosen the basis the trading day was
 * computed from. Using anything else would put the sale on one day and its
 * `business_date` on another.
 */
function replayScope(scope: BatchScope, event: PreparedEvent): ReplayScope {
  const stationId = event.envelope.stationId;
  if (!stationId) {
    throw new RefuseEvent(
      'poison',
      'SYNC_STATION_MISSING',
      'A sale has to name the station it was rung up at',
    );
  }
  // The same line `station.takeover` holds, for a stronger reason: a money row
  // nobody can be named on is the row an investigation is looking for. Since
  // S2-20 K1, `pos.sale.created_by_account_id` is nullable for a sale a paired
  // device rang up (the kiosk, named by `device_credential_id`), and
  // `sale_actor_check` refuses a sale with neither; a box replay has no
  // device credential, so it must name the account.
  const actorAccountId = event.envelope.actorAccountId ?? null;
  if (!actorAccountId) {
    throw new RefuseEvent(
      'actor_unknown',
      'SYNC_SALE_ANONYMOUS',
      'A sale has to name the account that took the money',
    );
  }
  if (!scope.auth.branchId) {
    throw new RefuseEvent(
      'poison',
      'SYNC_BOX_NO_BRANCH',
      'This box is not at a branch, so it cannot record a sale',
    );
  }
  return {
    operatorId: scope.auth.operatorId,
    branchId: scope.auth.branchId,
    boxId: scope.auth.boxId,
    stationId,
    actorAccountId,
    occurredAt:
      event.businessDateSource === 'received_at' ? event.receivedAt : event.occurredAt,
    boxSeq: event.envelope.boxSeq,
    eventId: event.envelope.eventId,
    actionId: event.envelope.actionId ?? null,
  };
}

/**
 * A shift token revoked BEFORE the fact it signed happened (OD-9), or null.
 * Revoked afterwards, or never, is an ordinary actor.
 */
async function revokedBefore(
  tx: Tx,
  jti: string | null,
  occurredAt: Date,
): Promise<{ jti: string; revokedAt: Date; reason: string | null } | null> {
  if (!jti) return null;
  const [row] = await tx
    .select({ revokedAt: staffToken.revokedAt, reason: staffToken.revokedReason })
    .from(staffToken)
    .where(eq(staffToken.jti, jti))
    .limit(1);
  if (!row?.revokedAt || row.revokedAt.getTime() >= occurredAt.getTime()) return null;
  return { jti, revokedAt: row.revokedAt, reason: row.reason ?? null };
}

/**
 * An alert about a sale a box filed, on the pool as every alert a handler
 * raises, and best-effort: an alert that cannot be written is logged, never
 * thrown, so it cannot quarantine the sale it is about.
 */
async function raiseSaleAlert(
  scope: BatchScope,
  alert: {
    key: string;
    category: string;
    subject: string;
    summary: string;
    detail: Record<string, unknown>;
  },
): Promise<void> {
  try {
    await raiseAlert(
      scope.db,
      {
        ...alert,
        severity: 'warning',
        operatorId: scope.auth.operatorId,
        branchId: scope.auth.branchId,
      },
      { flapWindowSeconds: 0 },
    );
  } catch (err) {
    scope.log?.error(
      { err, key: alert.key },
      "an offline sale's alert could not be raised; its audit row names what happened",
    );
  }
}

/**
 * What a replayed sale leaves behind, as the ledger records it.
 *
 * The anomaly is the one thing worth flagging without refusing (OD-4): the
 * box printed a receipt number the ledger could not file the sale under —
 * already used in the station's series, or the platform had numbered this
 * sale itself before the box's copy arrived — so it was filed under the next
 * free one. Nothing is wrong with the ledger's number, and it can never be a
 * duplicate, but somebody holding the first is going to ask about it.
 */
function saleApplied(outcome: ReplayOutcome): ApplyResult {
  return {
    entityType: 'sale',
    entityId: outcome.saleId,
    ...(outcome.receiptDiffers
      ? {
          anomalies: [
            {
              kind: 'receipt_collision' as const,
              detail: {
                saleId: outcome.saleId,
                boxReceiptNumber: outcome.receiptDiffers.box,
                receiptNumber: outcome.receiptDiffers.ledger,
                finalised: outcome.finalised,
              },
            },
          ],
        }
      : {}),
  };
}

/**
 * What a takeover records, wherever it was decided.
 *
 * Shared by the handler above and by the station-session service, which writes
 * it directly when the claim was made against an api instance that is not
 * hosting that box's agent — there is no ledger to travel through in that
 * case, because the fact has already arrived where it was going. One function
 * so the two cannot produce two different-looking rows for one event.
 */
export async function recordStationTakeover(
  exec: Exec,
  input: {
    operatorId: string;
    branchId: string | null;
    stationId: string;
    actorAccountId: string;
    payload: z.infer<typeof StationTakeoverSchema>;
    requestId: string | null;
    actionId: string | null;
    sourceEventId?: string | null;
  },
): Promise<void> {
  await audit.record(exec, {
    actorAccountId: input.actorAccountId,
    operatorId: input.operatorId,
    branchId: input.branchId,
    action: 'station.takeover',
    entityType: 'station',
    entityId: input.stationId,
    // The lease that was displaced and who was standing behind it, because
    // "who lost the sale" is half of the question this row is read for.
    before: {
      leaseId: input.payload.displacedLeaseId,
      holderKind: input.payload.displacedHolderKind ?? null,
      accountId: input.payload.displacedAccountId ?? null,
    },
    after: {
      leaseId: input.payload.newLeaseId,
      holderKind: input.payload.newHolderKind ?? null,
      accountId: input.payload.newAccountId ?? null,
      takeoverCount: input.payload.takeoverCount ?? null,
    },
    requestId: input.requestId,
    actionId: input.actionId,
    sourceEventId: input.sourceEventId ?? null,
  });
}

/** What the cloud knows how to apply today, for the OpenAPI description. */
export const SYNC_EVENT_TYPES = Object.keys(HANDLERS).sort();

// --- The change feed --------------------------------------------------------

export interface ChangeInput {
  scope: SyncChangeScope;
  entityType: string;
  entityId: string;
  op?: SyncChangeOp;
  payload?: unknown;
  version?: number | null;
  /** Null (the default) means every box at the branch. */
  boxId?: string | null;
  /** Null means operator-wide — a system role, a signing key. */
  branchId?: string | null;
}

/**
 * Publish one cloud-owned record to the boxes that hold a copy of it.
 *
 * Called inside the transaction that made the change, so a member that exists
 * and a delta that says so commit together. A delta written afterwards, on the
 * pool, would be a second thing to go wrong — and the box would find out about
 * a member it can already be asked for.
 *
 * Deletes carry no payload, which the database also enforces: a delta that says
 * "forget this" has nothing to say about what it looked like.
 */
export async function recordChange(
  exec: Exec,
  scope: { operatorId: string; branchId?: string | null },
  change: ChangeInput,
): Promise<void> {
  const op = change.op ?? 'upsert';
  await exec.insert(syncChange).values({
    operatorId: scope.operatorId,
    branchId: change.branchId === undefined ? (scope.branchId ?? null) : change.branchId,
    boxId: change.boxId ?? null,
    scope: change.scope,
    op,
    entityType: change.entityType,
    entityId: change.entityId,
    version: change.version ?? null,
    payload: (op === 'delete' ? null : (scrubForBox(change.payload) ?? null)) as never,
  });
}

/**
 * A change payload reaches a machine in a mall, so it is trimmed to what that
 * machine needs — which the handlers above already do field by field. This is
 * the guard against a handler that grows a field nobody looked at: anything
 * that is not a plain object is refused rather than published.
 */
function scrubForBox(payload: unknown): unknown {
  if (payload === null || payload === undefined) return null;
  if (typeof payload !== 'object' || Array.isArray(payload)) {
    throw new AppError(500, 'SYNC_CHANGE_PAYLOAD', 'A change payload must be an object');
  }
  return payload;
}

// --- Push -------------------------------------------------------------------

export interface PushInput {
  /**
   * `unknown`, not `SyncEventEnvelope[]`, and the type is the contract: the
   * route validates the BATCH and this function validates each event, so that
   * one malformed envelope is a quarantined event rather than a 400 that
   * refuses the other hundred and ninety-nine every time they are re-sent.
   */
  events: unknown[];
  cursorSeq?: number;
}

export interface PushOptions {
  /**
   * Where this batch came from, which changes two things and nothing else.
   *
   *   `box`               an ordinary push. Every rule applies.
   *   `replay`            the box's own batch re-sent from the ledger — its
   *                       bytes, its hashes, its signatures — so every rule
   *                       applies here too, and the expected answer is
   *                       `applied=0 duplicates=N`.
   *   `quarantine_replay` one event a PERSON chose to put back. The cursor
   *                       shortcut is skipped for it: the cursor moved past
   *                       this event when it was filed, so treating it as a
   *                       replay would drop the very thing somebody just asked
   *                       to apply. The ledger's own keys still decide whether
   *                       it is genuinely a duplicate.
   *   `injected`          the staging test control minting a deliberately bad
   *                       event. There is no box private key in this process,
   *                       so the signature step is skipped and the quarantine
   *                       row says the event was injected.
   *   `injected_replay`   somebody pressing Replay on one of those. It is both
   *                       of the two above at once — unsigned, because it never
   *                       was a fact a box sealed, and deliberate, because a
   *                       person asked for it — and neither alone describes it.
   *
   * Three questions are asked of this value and nothing else is: may the
   * signature step be skipped, is this news about where the box has got to, and
   * does the quarantine row say the event was injected. They are named below as
   * `unsigned` and `fromQuarantine` so each rule reads as the question it is
   * answering rather than as a list of sources.
   */
  source?: 'box' | 'replay' | 'quarantine_replay' | 'injected' | 'injected_replay';
  /** The account that pressed a test control, for the `ops_run`. */
  actorAccountId?: string | null;
}

/**
 * Apply a batch of facts from one box.
 *
 * The shape of the whole function is: take the cursor row's lock, walk the
 * events in journal order applying each under its own SAVEPOINT, move the
 * cursor, commit — and only then record the run and raise whatever the batch
 * turned up. Alerts and the `ops_run` are deliberately outside the transaction:
 * the record of what happened must outlive a rollback, which is the same rule
 * `services/tx.ts` states for the failure audit row.
 */
export async function pushEvents(
  db: Db,
  auth: BoxAuth,
  input: PushInput,
  ctx: OpContext,
  opts: PushOptions = {},
): Promise<SyncPushResponse> {
  const source = opts.source ?? 'box';
  /** A seal the cloud minted itself and therefore cannot verify. */
  const unsigned = source === 'injected' || source === 'injected_replay';
  /** One filed event a person put back, rather than news from the box. */
  const fromQuarantine = source === 'quarantine_replay' || source === 'injected_replay';
  const startedAt = new Date();
  const batchId = newId();

  const [boxRow] = await db
    .select({
      syncPublicKey: box.syncPublicKey,
      syncKeyAlgorithm: box.syncKeyAlgorithm,
      currentEpoch: box.currentEpoch,
    })
    .from(box)
    .where(eq(box.id, auth.boxId))
    .limit(1);
  if (!boxRow) throw new AppError(404, 'BOX_NOT_FOUND', 'No such box');

  /**
   * No key, no batch — and nothing is quarantined for it.
   *
   * Refusing the whole push rather than filing two hundred events as
   * `signature_invalid` is the difference between a recoverable state and a
   * pile of rows somebody has to replay by hand: there is nothing wrong with
   * the events, only with what the cloud is holding about the box. The box
   * registers its key and sends the same batch again, which costs nothing
   * because the cursor makes a replay cheap.
   *
   * "No key" now means the whole set is empty — the ring holds nothing live and
   * the box is registered with nothing this push may use.
   */
  let keys: BoxSyncKey[] = [];
  if (!unsigned) {
    keys = await loadSyncKeys(db, auth.boxId, boxRow.syncPublicKey, ctx.log);
    if (keys.length === 0) {
      throw new AppError(
        409,
        'SYNC_KEY_UNKNOWN',
        boxRow.syncPublicKey
          ? // It has a key and the set is still empty, so that key is retired.
            // Presenting it again would not help — a retired row is not revived
            // — and a person needs to hear which of the two states this is.
            'Every signing key this box has presented has been retired — register a new one at POST /box/v1/sync/key'
          : 'This box has not registered a signing key — POST /box/v1/sync/key first',
      );
    }
  }
  /**
   * What verified something in this batch. Fingerprints rather than rows,
   * because the current key may have no ring row; the ones that do are stamped
   * after the walk, which is how a key nothing signs with becomes visible.
   */
  const verifiedFingerprints = new Set<string>();

  const [branchRow] = await db
    .select({ timezone: branch.timezone, businessDayStart: branch.businessDayStart })
    .from(branch)
    .where(eq(branch.id, auth.branchId))
    .limit(1);
  if (!branchRow) {
    throw new AppError(404, 'BRANCH_NOT_FOUND', 'This box is not attached to a branch');
  }

  const stations = await db
    .select({ id: station.id })
    .from(station)
    .where(eq(station.boxId, auth.boxId));
  const scope: BatchScope = {
    auth,
    timezone: branchRow.timezone,
    dayStartMinutes: parseDayStart(branchRow.businessDayStart),
    stationIds: new Set(stations.map((s) => s.id)),
    db,
    log: ctx.log,
    familyMode: await familyProfilesMode(db, auth.operatorId),
  };

  const epoch = boxRow.currentEpoch;
  const results: SyncEventOutcome[] = [];
  const anomalies: Array<{
    kind: SyncAnomalyKind;
    eventId: string | null;
    relatedEventId?: string | null;
    actionId?: string | null;
    detail?: Record<string, unknown>;
  }> = [];
  const quarantined: Array<{
    reason: SyncQuarantineReason;
    eventId: string;
    /** SCRUM-486 — set on an `epoch_regressed` fact that carries a sale's money. */
    paid?: RegressedPaidFact['detail'];
  }> = [];
  /**
   * Sequences counted as duplicates on the cursor's word alone, with no row
   * anywhere to back it up. Never silent: see where it is filled, and the alert
   * it raises after the transaction.
   */
  const droppedWithoutRecord: number[] = [];
  /** Positions the cloud can claim but the mark could not walk to, for the run record. */
  const markHeldFor: number[] = [];
  let applied = 0;
  let duplicates = 0;
  let cursorSeq = 0;
  /**
   * The first action id the batch carries, for the `ops_run`. Read from the
   * parsed events rather than from `input.events[0]`, which is now `unknown`
   * and may not be an envelope at all.
   */
  let batchActionId: string | null = null;
  /**
   * Nothing is `rejected` today, and that is the design rather than an
   * omission: an event the cloud will not apply is FILED — whole, replayable,
   * with a reason — so every refusal is `quarantined`. The count stays in the
   * answer because the shared contract has it and because a later rule might
   * genuinely drop an event on the floor; the day one does, this stops being a
   * constant and somebody has to say why.
   */
  const rejected = 0;

  await db.transaction(async (tx) => {
    /**
     * One row per (box, epoch), taken FOR UPDATE.
     *
     * This is what serialises two pushes from the same box — the ordinary
     * retry racing the original — so the high-water mark cannot be read by
     * both and written by both. Everything downstream can then reason about
     * one batch at a time.
     */
    await tx
      .insert(syncCursor)
      .values({ id: newId(), boxId: auth.boxId, journalEpoch: epoch })
      .onConflictDoNothing({ target: [syncCursor.boxId, syncCursor.journalEpoch] });
    const [cursorRow] = await tx
      .select()
      .from(syncCursor)
      .where(and(eq(syncCursor.boxId, auth.boxId), eq(syncCursor.journalEpoch, epoch)))
      .for('update')
      .limit(1);
    /**
     * The mark as it stands. It does NOT move while the batch is walked — see
     * `accountFor` — so every event in this batch is judged against the same
     * frontier, whatever order they arrive in.
     */
    const startMark = cursorRow?.lastBoxSeq ?? 0;
    let lastEventId = cursorRow?.lastEventId ?? null;

    /**
     * What the cloud already holds ABOVE the mark, read before the batch runs.
     *
     * **The ledger is the authority on what the box has delivered, for as long
     * as it keeps the rows; the cursor is what still answers when it does not.**
     * The two are not interchangeable — the ledger is swept on a retention clock
     * and the cursor never is, which is the whole reason `classifyReplay` exists
     * — but
     * above the mark, where nothing has been swept, the ledger is the better
     * witness and the mark is derived from it. The mark used to be
     * computed from this batch alone, and that is what froze it: a batch that
     * could not step over a hole left the mark behind, and every batch after it
     * — dealing only with its own positions — had no way to notice that the
     * hole had since been filled. `[@1, truncated, @3, @4, @5]` left the mark on
     * 1; the re-send of @2 moved it to 2; and @6, @7 and everything after moved
     * it nowhere, with 1..7 all sitting in the ledger.
     *
     * Deriving it from what the ledger holds heals by construction: fill the
     * hole and the next push walks the run the query returns, rather than the
     * one position this batch happened to carry. It does not heal in one step —
     * the query stops at `mark + MARK_WINDOW`, so a run reaching further above
     * the mark than that is claimed over as many pushes as it takes rather than
     * all at once. And it heals only on a PUSH: nothing
     * here runs on a timer, so a box that fills a hole and then goes quiet
     * leaves the mark where it is until it sends something.
     *
     * What it still costs is a mark that stalls while a hole is genuinely open —
     * a box that has lost journal positions, which is what "Reset store" is for.
     * Its events still apply and are still acknowledged one by one in `results`,
     * so nothing is lost and the queue still drains. That draining is exactly
     * why the oldest-unacked watchdog cannot see this: `sync.stale` reads an age
     * computed from queued and sending rows, and an emptying queue has none. The
     * rule that does see it is `sync.cursor_stalled` in `evaluateBox`, which
     * COUNTS the ledger rows standing above this mark on the box's current epoch
     * — the number of stranded facts, deliberately not `max(box_seq) - mark`,
     * which would report a million for one event sealed a million ahead. It
     * closes itself when that count reaches zero, which is where filling the
     * hole leads — a window per push — and a store reset mints an epoch it does
     * not read.
     */
    const held = await loadHeldPositions(tx, auth, epoch, startMark);
    /**
     * Positions the mark may CLAIM. Seeded from the ledger and from the filed
     * events whose position the box has genuinely finished with, then added to
     * by this batch through `accountFor`.
     */
    const sealed = held.sealed;
    /**
     * Positions the cloud holds ANYTHING for, claimable or not — an injected
     * event, a row whose identity had to be invented. A gap is measured against
     * this rather than against `sealed`, because "the box skipped a position" is
     * a claim about facts that never arrived, and one that did arrive and was
     * refused is not one of those.
     */
    const known = held.known;
    /**
     * The highest position the cloud held ANYTHING for BEFORE this batch — the
     * whole epoch, not just the window. What stops a gap being re-reported on
     * every push; see the gap check below.
     */
    const headBefore = held.head;

    /**
     * Account for a position, or decline to.
     *
     * A refused event DOES account for its position: being refused is a way of
     * being dealt with — it is filed whole in a table a person works through —
     * and a box whose answer was lost in flight needs the cursor to retire it
     * rather than send it for ever.
     *
     * Three kinds are `known` without being `sealed`, each for its own reason.
     * An event whose identity had to be invented was never acknowledged under an
     * id the box holds, so the box will send that position again and the mark
     * must leave it alone. An INJECTED event was minted in the cloud by a test
     * control and the box will itself mint that very sequence next. And anything
     * FROM QUARANTINE is one filed event a person put back: its position was
     * dealt with when it was filed — or deliberately was not, for an injected
     * one — so re-pushing it says nothing new about where the box has got to.
     * That last one is what made "Inject poison event" followed by "Replay"
     * swallow the box's next real fact: the injection carefully left the mark
     * alone and the replay moved it to the very sequence the box was about to
     * use.
     *
     * The first two are exclusions `loadHeldPositions` applies again to the rows
     * it reads back, so a position filed by an earlier batch is treated the same
     * way it was when it was filed. The third is a property of this push rather
     * than of any row, so it has nothing to apply.
     */
    const accountFor = (boxSeq: number, addressable: boolean): void => {
      if (boxSeq > 0) known.add(boxSeq);
      if (!addressable || source === 'injected' || fromQuarantine) return;
      sealed.add(boxSeq);
    };

    /**
     * The frontier as this batch walks it, which is a different question from
     * the mark: it is what a gap is measured against, and a gap is about the
     * order the box sent things in rather than about what may be claimed. It
     * steps over everything the cloud already holds, so a batch that starts
     * above a filed position is not reporting that position missing.
     */
    let walked = startMark;
    const absorbKnown = (): void => {
      while (known.has(walked + 1)) walked += 1;
    };
    absorbKnown();
    /**
     * Positions this batch stepped past that the cloud holds nothing for, as far
     * as it looked. Collected here and filed as one anomaly at the end.
     */
    const missing = new Set<number>();
    let gapWitness: { eventId: string; actionId: string | null; boxSeq: number } | null = null;

    for (const raw of input.events) {
      /**
       * Parsed HERE, one at a time, rather than by the route's schema. See
       * `SyncPushRequestSchema`: a zod array fails whole, and a batch that
       * fails whole is a batch that can never be re-sent successfully.
       */
      const envelopeParse = SyncEventEnvelopeSchema.safeParse(raw);
      const address = envelopeParse.success
        ? addressOf(envelopeParse.data)
        : salvageAddress(raw, epoch);
      batchActionId ??= address.actionId;
      const outcome: SyncEventOutcome = {
        eventId: address.eventId,
        boxSeq: address.boxSeq,
        result: 'applied',
      };
      // Read before the checks below use it, so a gap is measured against what
      // this batch had reached rather than against what it reaches later.
      const walkedBefore = walked;
      if (address.addressable) {
        walked = Math.max(walked, address.boxSeq);
        absorbKnown();
      }

      // --- The epoch, first, because it decides whether the rest means anything.
      if (address.journalEpoch !== epoch) {
        /**
         * SCRUM-486 — already applied on its own epoch? A push the platform
         * applied whose answer was lost leaves the box holding the event, and
         * a reset that runs before the re-send puts it on a replaced epoch.
         * It is in the ledger already — its sale, its money, its stock
         * movement — so it is answered as the duplicate it is, before anything
         * files it as money a person must record by hand (and records twice).
         * Not accounted on THIS epoch's cursor: its position is the old one's.
         */
        if (await appliedOnItsOwnEpoch(tx, auth, address)) {
          duplicates += 1;
          outcome.result = 'duplicate';
          results.push(outcome);
          continue;
        }
        const ahead = address.journalEpoch > epoch;
        outcome.result = 'quarantined';
        outcome.reason = 'epoch_regressed';
        outcome.errorCode = ahead ? 'SYNC_EPOCH_AHEAD' : 'SYNC_EPOCH_REGRESSED';
        /**
         * SCRUM-486 — a fact that carries a sale's money is never only "a batch
         * from an old epoch": it is money out of the ledger and, for the sale
         * itself, goods off the shelf that the stock level still counts. The
         * row is set aside as every regressed event is, and says which.
         */
        const paid = await describeRegressedPaidFact(tx, auth.operatorId, address.type, address.raw);
        const why = ahead
          ? `This box sent epoch ${address.journalEpoch}; the cloud has it on ${epoch}`
          : `A batch from epoch ${address.journalEpoch}, which was replaced by ${epoch} when the store was reset`;
        await fileQuarantine(tx, auth, address, {
          reason: 'epoch_regressed',
          errorCode: outcome.errorCode,
          errorMessage: paid ? `${why}. ${paid.message}` : why,
          batchId,
          alertKey: `sync.epoch_regressed:${auth.boxId}`,
        });
        anomalies.push({
          kind: 'epoch_regressed',
          eventId: address.eventId,
          actionId: address.actionId,
          detail: {
            sentEpoch: address.journalEpoch,
            currentEpoch: epoch,
            boxSeq: address.boxSeq,
            ...(paid ? { paid: paid.detail } : {}),
          },
        });
        // A paid fact the ledger already holds is noted on its row and anomaly
        // but is not money out of the ledger: not counted, not critical.
        quarantined.push({
          reason: 'epoch_regressed',
          eventId: address.eventId,
          ...(paid && !paid.detail.inLedger ? { paid: paid.detail } : {}),
        });
        results.push(outcome);
        continue;
      }

      /**
       * --- Already dealt with? The cursor answers in one integer.
       *
       * Asked of the ADDRESS rather than of a parsed envelope, and before the
       * envelope is judged, so that a malformed event coming round again is a
       * duplicate too. It was filed the first time and the mark moved past it;
       * refusing it afresh on every retry would file the same broken event once
       * a minute and bury the Failures tab under it.
       *
       * Two exceptions. An event whose identity had to be invented has no
       * position to compare, so there is nothing the cursor can say about it. A
       * person replaying one filed event is the other: its position was dealt
       * with when it was filed — or, for an injected one, deliberately was not —
       * and either way this shortcut would answer about the past rather than
       * about the thing they just asked to apply. The ledger is asked directly
       * instead, which is slower and is exactly right for a single deliberate
       * act.
       *
       * The comparison is against `startMark`, the frontier as this batch found
       * it, and not against a mark rising as the batch is walked. A batch is one
       * answer about one frontier: if an earlier element could move the line the
       * later ones are judged against, a single bad sequence would sweep the
       * good events standing behind it, which is exactly the fault the walk at
       * the end of this loop exists to prevent.
       */
      const belowWatermark = address.addressable && address.boxSeq <= startMark && !fromQuarantine;
      const deliberateReplay = address.addressable && fromQuarantine;
      if (belowWatermark || deliberateReplay) {
        const verdict = await classifyReplay(tx, auth, address, epoch, {
          // A deliberate replay is asking whether this was ever APPLIED. It is
          // in quarantine by definition — that is where the person found it —
          // so reading quarantine here would answer "already dealt with" about
          // the very row they are putting back.
          consultQuarantine: !deliberateReplay,
        });
        if (verdict === 'absent') {
          if (belowWatermark) {
            /**
             * Below the mark, and yet the cloud holds no record of it at all:
             * no ledger row, no quarantine row.
             *
             * The mark only passes a position by applying an event there or by
             * filing one, so every position under it should have a row in one
             * of those two tables. Exactly two things break that. The ledger's
             * retention sweep, which is ordinary and is the whole reason the
             * cursor is never swept — an event older than the window has
             * nothing left to compare hashes against and must still be
             * recognised as a replay. And a mark that has run ahead of the
             * ledger, which is not ordinary and is precisely the shape of a
             * fact a till recorded being counted a duplicate and dropped.
             *
             * From here the two are indistinguishable, so the safer of the two
             * readings still wins — applying a year-old sale a second time is
             * the worse mistake — but it is no longer done without a word. The
             * anomaly and the alert below are what turn "three facts vanished
             * with no signal" into "three facts vanished and here is the row
             * naming the box, the sequence and the mark that was ahead of it".
             */
            anomalies.push({
              kind: 'late_arrival',
              eventId: address.eventId,
              actionId: address.actionId,
              detail: {
                boxSeq: address.boxSeq,
                mark: startMark,
                droppedWithoutRecord: true,
              },
            });
            droppedWithoutRecord.push(address.boxSeq);
            duplicates += 1;
            outcome.result = 'duplicate';
            results.push(outcome);
            continue;
          }
        } else if (verdict === 'duplicate') {
          duplicates += 1;
          outcome.result = 'duplicate';
          results.push(outcome);
          continue;
        } else {
          outcome.result = 'quarantined';
          outcome.reason = 'conflict';
          outcome.errorCode = 'SYNC_CONFLICT';
          await fileQuarantine(tx, auth, address, {
            reason: 'conflict',
            errorCode: 'SYNC_CONFLICT',
            errorMessage:
              'An event with this identity is already recorded with different content — two facts are wearing one id',
            existingPayloadHash: verdict.existingPayloadHash,
            batchId,
            alertKey: `sync.quarantine:${auth.boxId}`,
          });
          anomalies.push({
            kind: 'duplicate_replay',
            eventId: address.eventId,
            actionId: address.actionId,
            detail: { boxSeq: address.boxSeq, conflict: true },
          });
          quarantined.push({ reason: 'conflict', eventId: address.eventId });
          results.push(outcome);
          continue;
        }
      }

      /**
       * --- Is it an envelope at all?
       *
       * Everything below reads its contents, so this is where a shape that
       * cannot be read stops. A failure here is `poison` like any other
       * malformed event: filed whole, alertable, replayable from the Console
       * once whatever produced it is fixed — and the batch carries on to the
       * next one, which is the whole reason the events are validated singly.
       */
      if (!envelopeParse.success) {
        outcome.result = 'quarantined';
        outcome.reason = 'poison';
        outcome.errorCode = address.addressable
          ? 'SYNC_ENVELOPE_INVALID'
          : 'SYNC_ENVELOPE_UNADDRESSABLE';
        await fileQuarantine(tx, auth, address, {
          reason: 'poison',
          errorCode: outcome.errorCode,
          errorMessage: envelopeIssues(envelopeParse.error, address.addressable),
          batchId,
          alertKey: `sync.quarantine:${auth.boxId}`,
          injected: unsigned,
        });
        quarantined.push({ reason: 'poison', eventId: address.eventId });
        results.push(outcome);
        accountFor(address.boxSeq, address.addressable);
        continue;
      }
      const envelope = envelopeParse.data;

      /**
       * A gap means the box lost facts it had already minted — a corrupted
       * store, a queue migrated wrongly. The event is still applied: refusing
       * would wedge the box for ever behind events that no longer exist, and
       * the sales that were lost are not recovered by also losing the ones
       * that survived.
       *
       * **What is missing is measured against the cloud's rows, not against the
       * cursor.** The old test was `boxSeq > walkedBefore + 1` with `walked`
       * seeded from the mark, so one hole made every later batch report the
       * positions BEHIND it missing for ever — real rows read
       * `{missing 3, expectedBoxSeq 3, receivedBoxSeq 6}` while 3, 4, 5, 6 and 7
       * were all in the ledger. A position the cloud holds a row for is not
       * missing, however that row got there, so `known` is what the step is
       * judged against and `absorbKnown` walks over it.
       *
       * **And only positions above `headBefore`, which is read WITHOUT the
       * window.** A position below the highest one the cloud already holds
       * anything for is not news: the batch that first reached past it is the
       * batch that had the chance to say so. That is what files a lost run once
       * rather than once per push, and it holds at any distance from the mark
       * because of how the two fit together — every position reported here is
       * below the `boxSeq` of an event that leaves this push holding a row at
       * that `boxSeq`, applied to the ledger or filed in quarantine or
       * recognised as a duplicate of a ledger row already there, so the head the
       * NEXT push reads stands above it and the check skips it. `headBefore`
       * used to stop at `mark + MARK_WINDOW`, which held for a hole inside the
       * window and for nothing past it: a box that lost 1..1000 and then pushed
       * @1001, @1002, @1003 in perfect order filed the same thousand positions
       * three times, and would have gone on filing them for ever.
       *
       * The CEILING is still that window, and it is a different limit meaning a
       * different thing. A box that jumps thousands of positions in one go has
       * the first thousand named and the rest neither named nor examined, now or
       * on any later push — `lookedUpTo` on the row says how far the look went,
       * so a position above it is recorded as unexamined rather than as present.
       * The ceiling is measured from the mark, so while the mark is held at a
       * hole the ceiling is held with it, and a SECOND hole opening more than
       * `MARK_WINDOW` above the mark is not reported here at all. What covers a
       * box in that state is `sync.cursor_stalled`, which is open the whole time
       * the first hole is.
       *
       * It records an anomaly and does NOT raise an alert. A standing hole is a
       * live condition and it has one now — `sync.cursor_stalled` in
       * `evaluateBox`, which is true while the cursor is behind the ledger and
       * stops being true when the hole is filled or the store is reset. This row
       * is what one batch saw and is not the same question: a hole whose
       * position DID reach the cloud, in a row that could not be applied, opens
       * that condition and records nothing here, because nothing is missing.
       */
      if (!fromQuarantine) {
        const ceiling = Math.min(envelope.boxSeq - 1, startMark + MARK_WINDOW);
        for (let seq = walkedBefore + 1; seq <= ceiling; seq += 1) {
          if (known.has(seq) || seq <= headBefore) continue;
          missing.add(seq);
          gapWitness ??= {
            eventId: envelope.eventId,
            actionId: envelope.actionId ?? null,
            boxSeq: envelope.boxSeq,
          };
        }
      }

      const prepared = prepareEvent(envelope, scope);
      let refusal: RefuseEvent | null = null;

      try {
        // The SAVEPOINT. One bad event rolls back its own work and nothing
        // else's — which is what makes a batch of two hundred worth sending.
        await tx.transaction(async (sp) => {
          const verifiedBy = assertEnvelopeUsable(prepared, keys, unsigned);
          if (verifiedBy) {
            verifiedFingerprints.add(verifiedBy);
            /**
             * Move the key that worked to the front. A batch is one box's
             * queue and is normally signed end to end by one key, so after the
             * first event the rest cost a single check each whatever order the
             * ring came back in — which is what keeps `SYNC_KEYRING_LIMIT`
             * from being paid on every event of an ordinary push.
             */
            const at = keys.findIndex((k) => k.fingerprint === verifiedBy);
            if (at > 0) keys.unshift(...keys.splice(at, 1));
          }
          if (envelope.stationId && !scope.stationIds.has(envelope.stationId)) {
            throw new RefuseEvent(
              'poison',
              'SYNC_STATION_NOT_ON_BOX',
              'That station is not on this box',
            );
          }
          const handler = HANDLERS[envelope.type];
          if (!handler) {
            throw new RefuseEvent(
              'unknown_type',
              'SYNC_TYPE_UNKNOWN',
              `This api does not know how to apply "${envelope.type}"`,
            );
          }
          const parsed = handler.schema.safeParse(envelope.payload);
          if (!parsed.success) {
            /**
             * SCRUM-294 — a fraction of a satang is refused BY NAME. The box's
             * own door refuses one (`MONEY_FRACTIONAL`), so a fact carrying
             * one is a box on an older build or a bug, and the person reading
             * the quarantine needs the rule, not "custom". Never rounded: a
             * rounded amount is money nobody quoted. Poison, like any payload
             * that cannot be applied as it stands — the fact keeps its bytes.
             */
            const fractional = fractionalMoneyRefusal(parsed.error);
            if (fractional) {
              throw new RefuseEvent('poison', 'SYNC_MONEY_FRACTIONAL', fractional.slice(0, 400));
            }
            throw new RefuseEvent(
              'poison',
              'SYNC_PAYLOAD_INVALID',
              // The issues, not the values: a payload is a member's phone.
              parsed.error.issues
                .map((i) => `${i.path.join('.') || '(root)'}: ${i.code}`)
                .join('; ')
                .slice(0, 400),
            );
          }

          /**
           * S2-14b round 3 — a fact that can close a box's sale has taken its
           * stock at finalise (`takeStockForSale`, once per sale line); a line
           * filed short of the record is raised once as `stock_oversold`
           * (`sync-stock.ts`). Nothing for any other fact.
           */
          const result = await withStockOversold(
            sp,
            scope,
            prepared,
            envelope.type,
            parsed.data,
            await handler.apply(sp, scope, prepared, parsed.data as never),
          );

          await sp.insert(syncEvent).values({
            eventId: envelope.eventId,
            boxId: auth.boxId,
            journalEpoch: epoch,
            boxSeq: envelope.boxSeq,
            type: envelope.type,
            schemaVersion: envelope.schemaVersion,
            occurredAt: prepared.occurredAt,
            receivedAt: prepared.receivedAt,
            clockTrust: prepared.clockTrust,
            clockOffsetMs: envelope.clockOffsetMs ?? null,
            businessDate: prepared.businessDate,
            businessDateSource: prepared.businessDateSource,
            operatorId: auth.operatorId,
            branchId: auth.branchId,
            stationId: envelope.stationId ?? null,
            actorKind: envelope.actorKind,
            actorAccountId: envelope.actorAccountId ?? null,
            actorCredentialId: envelope.actorCredentialId ?? null,
            actionId: envelope.actionId ?? null,
            payload: envelope.payload as never,
            payloadHash: envelope.payloadHash,
            sig: envelope.sig,
            sigAlg: envelope.sigAlg,
            batchId,
          });

          for (const change of result.changes ?? []) {
            await recordChange(sp, { operatorId: auth.operatorId, branchId: auth.branchId }, change);
          }
          for (const a of result.anomalies ?? []) {
            anomalies.push({
              kind: a.kind,
              eventId: envelope.eventId,
              relatedEventId: a.relatedEventId ?? null,
              actionId: envelope.actionId ?? null,
              detail: a.detail,
            });
          }
          /**
           * Filed only when the two clocks name DIFFERENT trading days
           * (SCRUM-438). Which clock dated the row is already on the row —
           * `business_date_source` says `received_at` whether or not this is
           * filed, and that choice is unchanged. The anomaly is for a day's
           * takings that MOVED because of it, which is the one thing a person
           * reading the record needs explained. A Pi that has just rebooted
           * sends `untrusted` on every event until it has measured its clock,
           * and that clock is nearly always near enough: a row for each of
           * those said "we used our clock" a few times per reboot and buried
           * the anomalies that carry a fact.
           */
          if (prepared.businessDateSource === 'received_at') {
            const fromOccurredAt = businessDate(
              prepared.occurredAt,
              scope.timezone,
              scope.dayStartMinutes,
            );
            if (fromOccurredAt !== prepared.businessDate) {
              anomalies.push({
                kind: 'clock_recomputed',
                eventId: envelope.eventId,
                actionId: envelope.actionId ?? null,
                detail: {
                  clockTrust: prepared.clockTrust,
                  clockOffsetMs: envelope.clockOffsetMs ?? null,
                  // Both candidates, so a day's takings that look wrong are
                  // explainable from the row months later.
                  fromOccurredAt,
                  fromReceivedAt: prepared.businessDate,
                },
              });
            }
          }
        });
      } catch (err) {
        refusal = classifyFailure(err);
      }

      if (refusal) {
        const r: RefuseEvent = refusal;
        /**
         * A unique violation on the journal is not always a conflict.
         *
         * Above the mark nothing asked the ledger whether it had seen this
         * event — the cursor shortcut is what usually answers that — so an
         * honest re-send reaches the insert and the index refuses it. A box
         * re-sends whenever it is unsure, and it is unsure whenever an answer
         * was lost on the way back, so this is ordinary weather rather than a
         * corner. Now that the mark can legitimately sit behind the sequences a
         * box is sending, the ledger is asked directly: the same id at the same
         * position with the same hash is the re-send it looks like, and parking
         * it on the Failures tab as a conflict would put a person in front of a
         * fact that is already safely applied.
         */
        if (r.errorCode === 'SYNC_EVENT_ID_TAKEN' || r.errorCode === 'SYNC_JOURNAL_TAKEN') {
          const verdict = await classifyReplay(tx, auth, address, epoch, {
            consultQuarantine: false,
          });
          if (verdict === 'duplicate') {
            duplicates += 1;
            outcome.result = 'duplicate';
            results.push(outcome);
            accountFor(address.boxSeq, address.addressable);
            continue;
          }
        }
        outcome.result = 'quarantined';
        outcome.reason = r.reason;
        outcome.errorCode = r.errorCode;
        await fileQuarantine(tx, auth, address, {
          reason: r.reason,
          errorCode: r.errorCode,
          errorMessage: r.message,
          existingPayloadHash: r.existingPayloadHash ?? null,
          batchId,
          alertKey: `sync.quarantine:${auth.boxId}`,
          injected: unsigned,
        });
        quarantined.push({ reason: r.reason, eventId: envelope.eventId });
        results.push(outcome);
        accountFor(address.boxSeq, address.addressable);
        continue;
      }

      applied += 1;
      accountFor(envelope.boxSeq, true);
      lastEventId = envelope.eventId;
      outcome.businessDate = prepared.businessDate;
      outcome.businessDateSource = prepared.businessDateSource;
      results.push(outcome);
    }

    /**
     * The walk. One step per position the cloud can claim, stopping at the
     * first hole — which is the whole rule, and the reason the mark could not be
     * computed until every element had been seen.
     *
     * It normally stops at the very first position it looks at, because the
     * common case is a mark already sitting at the head of the journal: nothing
     * was loaded above it, and the only positions in `sealed` are the ones this
     * batch just dealt with. Bounded without needing to be told: `sealed` holds
     * at most `MARK_WINDOW` loaded positions plus one per element of the batch,
     * so this loop runs at most that many times.
     */
    let mark = startMark;
    while (sealed.has(mark + 1)) mark += 1;
    for (const seq of sealed) if (seq > mark) markHeldFor.push(seq);
    markHeldFor.sort((a, b) => a - b);
    cursorSeq = mark;

    /**
     * One row for the batch, rather than one per event. The positions are what
     * an investigation needs; the first event that stepped past one of them is
     * where to start reading.
     *
     * Filtered against `known` once more, now that the whole batch has been
     * seen: a damaged queue row is the one input that arrives out of journal
     * order, so a position can be stepped over by one element and filed by
     * another later in the same batch, and the answer must not depend on which
     * of the two the box happened to put first.
     */
    const seqs = [...missing].filter((seq) => !known.has(seq)).sort((a, b) => a - b);
    if (seqs.length > 0 && gapWitness) {
      anomalies.push({
        kind: 'sequence_gap',
        eventId: gapWitness.eventId,
        actionId: gapWitness.actionId,
        detail: {
          /** How many were found, which is not the same as how many there are. */
          missing: seqs.length,
          missingBoxSeqs: seqs.slice(0, 20),
          expectedBoxSeq: seqs[0],
          receivedBoxSeq: gapWitness.boxSeq,
          /**
           * The highest position the cloud held anything for on this epoch
           * before this batch — ledger or quarantine, at any distance.
           */
          knownBoxSeq: headBefore,
          /** How far above the mark this looked. Past it, nothing was examined. */
          lookedUpTo: startMark + MARK_WINDOW,
        },
      });
    }

    await tx
      .update(syncCursor)
      .set({
        lastBoxSeq: mark,
        lastEventId,
        eventsApplied: sql`${syncCursor.eventsApplied} + ${applied}`,
        eventsDuplicate: sql`${syncCursor.eventsDuplicate} + ${duplicates}`,
        eventsQuarantined: sql`${syncCursor.eventsQuarantined} + ${quarantined.length}`,
        lastPushAt: startedAt,
      })
      .where(and(eq(syncCursor.boxId, auth.boxId), eq(syncCursor.journalEpoch, epoch)));

    /**
     * Stamp the keys that actually verified something in this batch.
     *
     * One statement per batch, not per event, and only for keys that have a
     * ring row — the current key may not have one, and a read path is not where
     * to start writing rows. Inside the transaction on purpose: a batch that
     * rolls back did not verify anything the park keeps, and the stamp should
     * roll back with it.
     */
    if (verifiedFingerprints.size > 0) {
      const ids: string[] = [];
      for (const k of keys) if (k.id && verifiedFingerprints.has(k.fingerprint)) ids.push(k.id);
      if (ids.length > 0) {
        await tx
          .update(boxSyncKey)
          .set({ lastVerifiedAt: startedAt })
          .where(inArray(boxSyncKey.id, ids));
      }
    }

    for (const a of anomalies) {
      await tx.insert(syncAnomaly).values({
        id: newId(),
        boxId: auth.boxId,
        eventId: a.eventId,
        relatedEventId: a.relatedEventId ?? null,
        kind: a.kind,
        detail: scrubDetail(a.detail ?? {}) as never,
        actionId: a.actionId ?? null,
      });
    }
  });

  /**
   * One `ops_run` per batch, with the counts. `duplicates` on a replayed batch
   * is the number the acceptance criterion reads — `applied=0 duplicates=N` is
   * how the ledger proves it is idempotent — so it is a first-class count here
   * rather than something to be inferred from the absence of others.
   */
  await recordRun(db, {
    id: batchId,
    kind: 'sync',
    name: 'sync:push',
    outcome: quarantined.length > 0 ? 'failed' : 'ok',
    startedAt,
    detail: {
      boxId: auth.boxId,
      slot: auth.slot,
      epoch,
      events: input.events.length,
      applied,
      duplicates,
      quarantined: quarantined.length,
      rejected,
      cursorSeq,
      source,
      /** What the box thought its own high-water mark was, when it said. */
      boxCursorSeq: input.cursorSeq ?? null,
      /**
       * Positions the cloud can claim — from this batch or from an earlier one —
       * that the mark could not walk to, because something between them and the
       * mark is missing. The fingerprint of a box sending sequences a gapless
       * journal could not have reached from here: a damaged queue row, or a
       * store that has lost part of its journal. The events themselves were
       * still applied or still filed; what did not happen is the cursor claiming
       * the positions in between. The standing condition is
       * `sync.cursor_stalled`; this is what one batch saw.
       */
      markHeldFor: markHeldFor.length > 0 ? markHeldFor.slice(0, 20) : undefined,
    },
    error:
      quarantined.length > 0
        ? new AppError(
            422,
            'SYNC_QUARANTINED',
            `${quarantined.length} event(s) could not be applied: ${[
              ...new Set(quarantined.map((q) => q.reason)),
            ].join(', ')}`,
          )
        : undefined,
    operatorId: auth.operatorId,
    branchId: auth.branchId,
    actionId: batchActionId,
    requestId: ctx.requestId ?? null,
  });

  /**
   * The loudest thing this file can say, and the reason it says it.
   *
   * Counting an event a duplicate on the cursor's word, with no ledger row and
   * no quarantine row to back the word up, is the only way a fact a till
   * recorded can leave this function without being written down somewhere. It
   * has a legitimate cause — the ledger's retention sweep — and it had an
   * illegitimate one, a mark thrown ahead by a single bad sequence, which is
   * what the ceiling above now prevents. Neither is something to find out about
   * from a row count months later, so this alert stands whichever it was, and
   * the anomaly beside it names the sequence and the mark that was ahead of it.
   */
  if (droppedWithoutRecord.length > 0) {
    await raiseAlert(
      db,
      {
        key: `sync.dropped_without_record:${auth.boxId}`,
        category: 'sync.dropped_without_record',
        severity: 'critical',
        subject: `${auth.name} (${auth.slot})`,
        summary: `${droppedWithoutRecord.length} event(s) from ${auth.name} were counted duplicates with nothing recorded for them — the sync cursor is ahead of the ledger, or they are older than its retention window`,
        detail: {
          boxId: auth.boxId,
          epoch,
          batchId,
          cursorSeq,
          boxSeqs: droppedWithoutRecord.slice(0, 20),
        },
        operatorId: auth.operatorId,
        branchId: auth.branchId,
      },
      { flapWindowSeconds: 0 },
    );
  }

  if (quarantined.length > 0) {
    const epochRegressed = quarantined.filter((q) => q.reason === 'epoch_regressed').length;
    if (epochRegressed > 0) {
      /**
       * SCRUM-486 — paid facts among them make it money out of the ledger and
       * goods the stock level still counts: critical, and said in the summary,
       * so nobody reads it as a harmless replay. Each row on Failures names
       * its sale, its money and its goods.
       */
      const paid = quarantined
        .filter((q) => q.reason === 'epoch_regressed' && q.paid)
        .map((q) => q.paid!);
      const paidSatang = paid.reduce((sum, p) => sum + p.takenSatang, 0);
      await raiseAlert(
        db,
        {
          key: `sync.epoch_regressed:${auth.boxId}`,
          category: 'sync.epoch_regressed',
          severity: paid.length > 0 ? 'critical' : 'warning',
          subject: `${auth.name} (${auth.slot})`,
          summary:
            paid.length > 0
              ? `${auth.name} sent ${epochRegressed} event(s) from a journal epoch the cloud has replaced, ${paid.length} of them PAID (${formatTHB(paidSatang)}): set aside on Failures > Quarantine, not in the ledger, their goods not taken off the stock level — each row says what to record by hand`
              : `${auth.name} sent ${epochRegressed} event(s) from a journal epoch the cloud has replaced — a replay from a store that was reset`,
          detail: {
            boxId: auth.boxId,
            epoch,
            count: epochRegressed,
            ...(paid.length > 0
              ? { paidCount: paid.length, paidSatang, paidSaleIds: [...new Set(paid.map((p) => p.saleId))].slice(0, 20) }
              : {}),
          },
          operatorId: auth.operatorId,
          branchId: auth.branchId,
        },
        { flapWindowSeconds: 0 },
      );
    }
    const others = quarantined.length - epochRegressed;
    if (others > 0) {
      await raiseAlert(
        db,
        {
          key: `sync.quarantine:${auth.boxId}`,
          category: 'sync.quarantine',
          severity: 'warning',
          subject: `${auth.name} (${auth.slot})`,
          summary: `${others} event(s) from ${auth.name} could not be applied and are waiting on Failures > Quarantine`,
          detail: {
            boxId: auth.boxId,
            batchId,
            reasons: [...new Set(quarantined.map((q) => q.reason))],
          },
          operatorId: auth.operatorId,
          branchId: auth.branchId,
        },
        { flapWindowSeconds: 0 },
      );
    }
  }

  return {
    applied,
    duplicates,
    quarantined: quarantined.length,
    rejected,
    results,
    cursorSeq,
    epoch,
    batchId,
    serverTime: new Date().toISOString(),
  };
}

/**
 * Resolve the clock, and say which clock won.
 *
 * A Pi has no clock battery, so `occurred_at` can be hours out on a box that
 * came up after a power cut — and on a park that closes after midnight a wrong
 * timestamp silently moves a sale into the wrong trading day. `occurred_at` is
 * kept exactly as sent whatever happens; what changes is which of the two
 * clocks the business date is derived from, and `business_date_source` says so
 * on the row itself.
 */
function prepareEvent(envelope: SyncEventEnvelope, scope: BatchScope): PreparedEvent {
  const receivedAt = new Date();
  const occurredAt = new Date(envelope.occurredAt);
  /**
   * The box's id goes back into the bytes before they are hashed or verified.
   *
   * It is in `SYNC_CANONICAL_FIELDS` and it is not a field of the envelope, so
   * it has to be put back from somewhere, and the credential the push arrived
   * on is the only honest source: the body cannot name a box. Canonicalising
   * without it writes a null into the slot the box filled with a uuid, and
   * then nothing a real box sends ever hashes to what it carries.
   */
  const canonical = canonicalSyncBytes({ ...envelope, boxId: scope.auth.boxId });
  const offset = envelope.clockOffsetMs ?? 0;
  /**
   * The box's own verdict, overruled downwards when the offset it reported is
   * outside the tolerance. A box that says `trusted` while its clock is ten
   * minutes out is not lying — it simply has not measured recently — and the
   * cloud has the measurement.
   */
  const clockTrust: SyncClockTrust =
    envelope.clockTrust !== 'trusted'
      ? envelope.clockTrust
      : Math.abs(offset) > CLOCK_TOLERANCE_MS
        ? 'skewed'
        : 'trusted';
  const source: BusinessDateSource = clockTrust === 'trusted' ? 'occurred_at' : 'received_at';
  const basis = source === 'occurred_at' ? occurredAt : receivedAt;
  return {
    envelope,
    canonical,
    computedHash: sha256Hex(canonical),
    clockTrust,
    businessDate: businessDate(basis, scope.timezone, scope.dayStartMinutes),
    businessDateSource: source,
    receivedAt,
    occurredAt,
  };
}

/**
 * The two checks that are about the envelope rather than about its contents:
 * does it hash to what it claims, and did the box we think it came from sign it.
 *
 * Hash first, because it is free and because a mismatch means the envelope is
 * internally inconsistent — there is nothing to verify a signature against.
 *
 * Returns the fingerprint of the key that verified it, or null when there was
 * nothing to verify. Which key it was is worth knowing: it is how the ring's
 * `last_verified_at` gets written, and therefore how a key that nothing signs
 * with any more becomes visible as one.
 */
function assertEnvelopeUsable(
  prepared: PreparedEvent,
  /** Newest first, current key first of all. Empty only when `unsigned`. */
  keys: BoxSyncKey[],
  /**
   * True for the test controls' own events, which the cloud minted and cannot
   * verify because it holds only the public half of the box's key. Decided by
   * the CALLER from the push's source and never from anything in the envelope:
   * a box that could reach this by writing an agreed string into `sig` would be
   * a box that never has to sign anything.
   */
  unsigned: boolean,
): string | null {
  const { envelope } = prepared;
  if (envelope.schemaVersion > SYNC_EVENT_SCHEMA_VERSION) {
    throw new RefuseEvent(
      'schema_too_new',
      'SYNC_SCHEMA_TOO_NEW',
      `This event is schema version ${envelope.schemaVersion}; this api reads up to ${SYNC_EVENT_SCHEMA_VERSION}`,
    );
  }
  if (prepared.computedHash !== envelope.payloadHash) {
    throw new RefuseEvent(
      'poison',
      'SYNC_HASH_MISMATCH',
      'The envelope does not hash to the value it carries — it was changed after it was sealed',
    );
  }
  if (unsigned || keys.length === 0) return null;
  const message = Buffer.from(prepared.canonical, 'utf8');
  const sig = Buffer.from(envelope.sig, 'base64');
  for (const candidate of keys) {
    let ok = false;
    try {
      ok = verifyDetached(null, message, candidate.key, sig);
    } catch {
      // A malformed signature is a failed verification, not a server fault.
      ok = false;
    }
    if (ok) return candidate.fingerprint;
  }
  throw new RefuseEvent(
    'signature_invalid',
    'SYNC_SIGNATURE_INVALID',
    keys.length === 1
      ? 'The signature does not verify against this box’s registered key'
      : `The signature does not verify against any of this box’s ${keys.length} live signing keys`,
  );
}

/**
 * How far above the mark one push may look.
 *
 * The walk reads positions out of the ledger rather than out of the batch, so it
 * needs a ceiling or a box carrying a year-old hole would read a year of
 * sequences on every push. A batch is at most `SYNC_PUSH_MAX_EVENTS` (200)
 * events, so a thousand is five batches of headroom: a hole filled several
 * batches later is absorbed in one step, and a hole that is never filled reads
 * at most a thousand index entries per push — see the cost note on
 * `loadHeldPositions` for the whole of it. Past the ceiling the cloud does not
 * enumerate and does not claim: the mark catches up a window at a time, and
 * `sync.cursor_stalled` says it is behind while it does.
 *
 * The one question that DOES reach past it is `HeldPositions.head`, which asks
 * for a single row off the top of each table rather than a range. Neither of
 * those two reads costs more for a distant head than for a near one — see the
 * cost note on `loadHeldPositions` — and together they are what stops a hole
 * below the window being reported as news on every push for ever.
 */
const MARK_WINDOW = 1_000;

/** Positions above the mark, and what the cloud may say about each of them. */
interface HeldPositions {
  /** Positions the mark may claim: applied, or filed under the id the box sent. */
  sealed: Set<number>;
  /** Positions the cloud holds anything at all for. What a gap is measured against. */
  known: Set<number>;
  /**
   * The highest position the cloud holds ANYTHING for on this epoch — ledger or
   * quarantine — or the mark itself when it holds nothing above it.
   *
   * Read without the window, unlike `sealed` and `known`. That is the whole
   * difference between this and the version before it, and the fault it fixes:
   * a head that stopped at `mark + MARK_WINDOW` could not see a ledger row at
   * 1001 above a mark stuck on 0, so the gap check below had nothing to
   * recognise 1..1000 as already-reported by, and filed them again on every
   * push for ever. The positions it may CLAIM still stop at the window; only
   * the question "has this already been said" reaches past it.
   */
  head: number;
}

/**
 * Read what the cloud holds above the mark, in one bounded window, and how far
 * up this epoch it holds anything at all.
 *
 * **Cost.** Four reads per push, two of them windowed and two of them one row
 * each. The windowed ledger read is an index-only range scan on
 * `sync_event_journal_unique` over at most `MARK_WINDOW` rows, and in the
 * ordinary case — a mark sitting at the head of the journal — it returns none;
 * the head read is the same index walked backwards for a single row. The
 * quarantine pair has no index on the position, so each is a scan of this box's
 * quarantine rows for this epoch; that table is small by construction, and the
 * watchdog's "quarantine non-empty" rule is what says so long before its size is
 * a question. At a park doing 5,000 events a day, where the agent flushes every
 * five seconds, that is of the order of ten thousand small reads a day against
 * an index and a table of tens of rows.
 *
 * Two kinds of filed row are `known` without being `sealed`, and both exclusions
 * exist to stop the mark retiring a position the box is going to send again:
 *
 *   - an event the test controls INJECTED, which the box never minted and whose
 *     sequence it is about to use;
 *   - an event whose identity had to be invented, because the id in the answer
 *     is then not one the box can match against its queue — it never retires the
 *     row, and re-sends it whole. `payload->>'eventId'` is the id the box
 *     actually sent: `fileQuarantine` writes the raw element as the payload and
 *     `salvageAddress` mints `event_id` only when it could not read one, so the
 *     two agree exactly when the identity came off the wire.
 */
async function loadHeldPositions(
  tx: Tx,
  auth: BoxAuth,
  epoch: number,
  mark: number,
): Promise<HeldPositions> {
  const ceiling = mark + MARK_WINDOW;
  const applied = await tx
    .select({ boxSeq: syncEvent.boxSeq })
    .from(syncEvent)
    .where(
      and(
        eq(syncEvent.boxId, auth.boxId),
        eq(syncEvent.journalEpoch, epoch),
        gt(syncEvent.boxSeq, mark),
        lte(syncEvent.boxSeq, ceiling),
      ),
    )
    .orderBy(asc(syncEvent.boxSeq))
    .limit(MARK_WINDOW);

  const filed = await tx
    .select({
      boxSeq: syncQuarantine.boxSeq,
      eventId: syncQuarantine.eventId,
      sig: syncQuarantine.sig,
      errorMessage: syncQuarantine.errorMessage,
      /** Null where the element was not even an object, which is not an identity. */
      sentEventId: sql<
        string | null
      >`case when jsonb_typeof(${syncQuarantine.payload}) = 'object' then ${syncQuarantine.payload}->>'eventId' else null end`,
    })
    .from(syncQuarantine)
    .where(
      and(
        eq(syncQuarantine.boxId, auth.boxId),
        eq(syncQuarantine.journalEpoch, epoch),
        gt(syncQuarantine.boxSeq, mark),
        lte(syncQuarantine.boxSeq, ceiling),
      ),
    )
    .limit(MARK_WINDOW);

  /**
   * The two heads, each one row off the top of what the cloud holds for this
   * box on this epoch.
   *
   * Quarantine is read as well as the ledger because a refused event has no
   * ledger row — that is what being refused means — and the position it stands
   * at was still reached. A head from the ledger alone would forget a box whose
   * far-ahead event was refused, and start filing the hole underneath it afresh
   * on every retry, which is the same fault in a smaller place.
   *
   * The epoch filter is what makes a store reset start the question over: a
   * reset mints a new epoch, and nothing filed under the old one answers for
   * the new one's numbering.
   */
  const [ledgerHead] = await tx
    .select({ boxSeq: syncEvent.boxSeq })
    .from(syncEvent)
    .where(and(eq(syncEvent.boxId, auth.boxId), eq(syncEvent.journalEpoch, epoch)))
    .orderBy(desc(syncEvent.boxSeq))
    .limit(1);
  const [filedHead] = await tx
    .select({ boxSeq: syncQuarantine.boxSeq })
    .from(syncQuarantine)
    .where(and(eq(syncQuarantine.boxId, auth.boxId), eq(syncQuarantine.journalEpoch, epoch)))
    .orderBy(desc(syncQuarantine.boxSeq))
    .limit(1);

  const sealed = new Set<number>();
  const known = new Set<number>();
  for (const row of applied) {
    sealed.add(row.boxSeq);
    known.add(row.boxSeq);
  }
  for (const row of filed) {
    known.add(row.boxSeq);
    if (wasInjected(row)) continue;
    if (row.sentEventId !== row.eventId) continue;
    sealed.add(row.boxSeq);
  }
  // `mark` floors it: a mark at the head of a swept journal holds nothing above
  // itself, and a head BELOW the mark would make the check under it meaningless.
  const head = Math.max(mark, ledgerHead?.boxSeq ?? 0, filedHead?.boxSeq ?? 0);
  return { sealed, known, head };
}

/**
 * SCRUM-486 — whether an event sent on an epoch other than the box's current
 * one is a fact this ledger already applied AT THAT VERY ADDRESS: the same
 * event id, from this box, on the epoch and sequence it names, with the same
 * content. Only then is it a re-send rather than news. An id the ledger holds
 * with other content, or at another address, is not vouched for here and goes
 * on to be set aside like any other regressed event.
 */
async function appliedOnItsOwnEpoch(tx: Tx, auth: BoxAuth, address: EventAddress): Promise<boolean> {
  if (!address.addressable || !address.payloadHash) return false;
  const [held] = await tx
    .select({
      boxId: syncEvent.boxId,
      journalEpoch: syncEvent.journalEpoch,
      boxSeq: syncEvent.boxSeq,
      payloadHash: syncEvent.payloadHash,
    })
    .from(syncEvent)
    .where(eq(syncEvent.eventId, address.eventId))
    .limit(1);
  return (
    !!held &&
    held.boxId === auth.boxId &&
    held.journalEpoch === address.journalEpoch &&
    held.boxSeq === address.boxSeq &&
    held.payloadHash === address.payloadHash
  );
}

/**
 * An event at or below the high-water mark: is it the same event coming round
 * again, or a different one wearing its id?
 *
 * The ledger row may be gone — it is swept after a year and the cursor is not —
 * and that case is still a duplicate, which is the whole reason the cursor
 * exists. What is NOT a duplicate is a ledger row with this id and a different
 * hash, or a different id sitting at this journal position.
 *
 * `absent` is the answer that means "no record of it anywhere", and the caller
 * treats it as the serious answer it is, so quarantine is read here too: an
 * event that was refused has no ledger row — that is what being refused means —
 * and calling it unrecorded would make the ordinary case of a box re-sending a
 * batch that contained one bad event raise an alarm on every retry.
 */
async function classifyReplay(
  tx: Tx,
  auth: BoxAuth,
  address: EventAddress,
  epoch: number,
  opts: { consultQuarantine: boolean },
): Promise<'duplicate' | 'absent' | { existingPayloadHash: string | null }> {
  const [byId] = await tx
    .select({ payloadHash: syncEvent.payloadHash, boxSeq: syncEvent.boxSeq })
    .from(syncEvent)
    .where(eq(syncEvent.eventId, address.eventId))
    .limit(1);
  if (byId) {
    if (byId.payloadHash === address.payloadHash && byId.boxSeq === address.boxSeq) {
      return 'duplicate';
    }
    return { existingPayloadHash: byId.payloadHash };
  }
  const [bySeq] = await tx
    .select({ eventId: syncEvent.eventId, payloadHash: syncEvent.payloadHash })
    .from(syncEvent)
    .where(
      and(
        eq(syncEvent.boxId, auth.boxId),
        eq(syncEvent.journalEpoch, epoch),
        eq(syncEvent.boxSeq, address.boxSeq),
      ),
    )
    .limit(1);
  if (bySeq && bySeq.eventId !== address.eventId) {
    return { existingPayloadHash: bySeq.payloadHash };
  }
  if (opts.consultQuarantine) {
    const [filed] = await tx
      .select({ id: syncQuarantine.id })
      .from(syncQuarantine)
      .where(
        and(
          eq(syncQuarantine.boxId, auth.boxId),
          eq(syncQuarantine.journalEpoch, epoch),
          eq(syncQuarantine.eventId, address.eventId),
        ),
      )
      .limit(1);
    // Filed is dealt with, whatever became of it afterwards. A replayed or
    // discarded row is still a decision somebody took about this event, and
    // re-sending it is still a retry rather than news.
    if (filed) return 'duplicate';
  }
  /**
   * Nothing left to compare against, in either table. What that MEANS depends
   * on why we are asking: under the high-water mark it is a swept replay, or a
   * mark that has run ahead of the ledger, and the caller tells both apart from
   * neither by saying so out loud; for an event a person is deliberately
   * replaying it is the opposite — this has never been applied — so it goes
   * through.
   */
  return 'absent';
}

/**
 * What a thrown value means for quarantine.
 *
 * A `RefuseEvent` already knows. Everything else is the database saying no, and
 * the two that matter are worth telling apart: a foreign key on the actor means
 * the box attributed a sale to somebody this cloud has never heard of, which a
 * person has to look at; a unique violation on the journal means two facts
 * reached one position.
 */
/** SCRUM-1024: a member's first family names the event's account before the audit row does. */
const FAMILY_ACTOR_FKS = new Set(['family_created_by_account_id_account_id_fk', 'family_guardian_added_by_account_id_account_id_fk']);

function classifyFailure(err: unknown): RefuseEvent {
  if (err instanceof RefuseEvent) return err;
  const pg = pgErrorOf(err);
  const constraint = typeof pg?.constraint === 'string' ? pg.constraint : '';
  if (pg?.code === '23503' && (constraint.includes('actor') || FAMILY_ACTOR_FKS.has(constraint))) {
    return new RefuseEvent(
      'actor_unknown',
      'SYNC_ACTOR_UNKNOWN',
      'The account or device credential this event names does not exist here',
    );
  }
  if (pg?.code === '23505' && constraint.includes('journal')) {
    return new RefuseEvent(
      'conflict',
      'SYNC_JOURNAL_TAKEN',
      'Another event already holds this journal position',
    );
  }
  if (pg?.code === '23505' && constraint.includes('sync_event_pkey')) {
    return new RefuseEvent('conflict', 'SYNC_EVENT_ID_TAKEN', 'That event id is already recorded');
  }
  const info = errorInfo(err);
  /**
   * S2-13 round 4 — a handler in its own file (`sync-checkin.ts`) cannot
   * throw `RefuseEvent` without a runtime cycle through this one, so it names
   * the finer reason on its `AppError` (`details.quarantineReason`): a release
   * that conflicts with one recorded online is a `conflict`, as the booking
   * double is, not an `apply_failed` a replay would fix.
   */
  const named = err instanceof AppError ? (err.details as { quarantineReason?: unknown } | undefined)?.quarantineReason : undefined;
  if (typeof named === 'string' && (SYNC_QUARANTINE_REASONS as readonly string[]).includes(named)) {
    return new RefuseEvent(named as SyncQuarantineReason, info.code, info.message);
  }
  return new RefuseEvent('apply_failed', info.code, info.message);
}

/** A parsed envelope always knows where it lives. */
function addressOf(envelope: SyncEventEnvelope): EventAddress {
  return {
    eventId: envelope.eventId,
    journalEpoch: envelope.journalEpoch,
    boxSeq: envelope.boxSeq,
    type: envelope.type,
    schemaVersion: envelope.schemaVersion,
    occurredAt: new Date(envelope.occurredAt),
    payloadHash: envelope.payloadHash,
    sig: envelope.sig,
    actionId: envelope.actionId ?? null,
    raw: envelope,
    addressable: true,
  };
}

/**
 * Read an identity out of something that is not an envelope.
 *
 * The box writes `event_id`, `journal_epoch` and `box_seq` as NOT NULL columns,
 * so a real box cannot produce a row without them; what reaches here instead is
 * a half-written queue row, a proxy that truncated a body, or something that is
 * not a box at all. Whatever it is, taking the three fields that ARE legible
 * lets the event be filed under its own identity and acknowledged by it, which
 * is the difference between the box retiring the row and re-sending it for
 * ever. Where even those are unreadable the id is minted so nothing is dropped
 * silently, and `addressable` says the mark must not move for it.
 */
function salvageAddress(raw: unknown, epoch: number): EventAddress {
  const o = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const positiveInt = (v: unknown): number | null =>
    typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
  const text = (v: unknown, max: number): string | null =>
    typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null;

  const eventId = typeof o.eventId === 'string' && UUID_PATTERN.test(o.eventId) ? o.eventId : null;
  const boxSeq = positiveInt(o.boxSeq);
  const occurredAt = typeof o.occurredAt === 'string' ? new Date(o.occurredAt) : null;

  return {
    eventId: eventId ?? newId(),
    // The current epoch when it cannot be read, so the event is refused for
    // being malformed rather than for a regression it never claimed.
    journalEpoch: positiveInt(o.journalEpoch) ?? epoch,
    boxSeq: boxSeq ?? 0,
    type: text(o.type, 64),
    schemaVersion: positiveInt(o.schemaVersion),
    occurredAt: occurredAt && !Number.isNaN(occurredAt.getTime()) ? occurredAt : null,
    payloadHash: text(o.payloadHash, 64),
    sig: text(o.sig, 512),
    actionId: text(o.actionId, 64),
    // A null would violate `sync_quarantine.payload`'s NOT NULL, and an empty
    // object at least records that the batch carried something unreadable here.
    raw: raw ?? {},
    addressable: eventId !== null && boxSeq !== null,
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Why an envelope would not parse, as field names and zod codes.
 *
 * The issues and never the values: a sync payload is a member's phone number,
 * and this message is read on a Console page by whoever is on shift.
 */
function envelopeIssues(error: z.ZodError | undefined, addressable: boolean): string {
  // Optional because the caller reaches this from `!envelope` rather than from
  // `!parsedEnvelope.success`, and the two are the same fact only to a reader.
  // An unparsed envelope always has issues; saying so rather than asserting it
  // keeps a future caller from finding out with a crash inside a batch.
  const issues = (error?.issues ?? [])
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.code}`)
    .join('; ')
    .slice(0, 400);
  const preface = addressable
    ? 'This is not a valid sync envelope'
    : 'This is not a valid sync envelope, and it carries no id or sequence to acknowledge it by';
  return `${preface} — ${issues}`;
}

/**
 * The sentence that says a quarantine row came from the test controls rather
 * than from a box. Written here and only here — a box has no way to put text in
 * `error_message`, which is what makes it the half of `wasInjected` that cannot
 * be forged from the wire.
 */
const INJECTED_MARKER = 'injected from the Console test controls — not a real box fault';

/**
 * What an injected event carries where a signature would be.
 *
 * There is no box private key in this process — that is the point of a keypair
 * — so `injectPoisonEvent` cannot sign what it mints. This sentinel goes in the
 * slot so the row is legible to whoever reads it. It is NOT what makes the push
 * skip verification; the push skips verification because it was told its source
 * is `injected`.
 */
export const INJECTED_EVENT_SIG = 'injected-from-the-console-test-controls';

/**
 * Was this quarantine row minted by the test controls rather than sent by a box?
 *
 * It decides whether Replay skips the signature, so it has to be a question a
 * box cannot answer for itself. The marker is the half that does that work: it
 * is written by `fileQuarantine` when the push's source was `injected`, and a
 * box has no way to put text into `error_message` — every message a refusal
 * before the payload check produces is a fixed string. The sentinel in `sig` is
 * checked beside it because an event carrying it could not have been verified
 * against any key, so the two together describe exactly one origin.
 *
 * This belongs in a column on `edge.sync_quarantine`. It is read out of two text
 * fields because adding one is a migration, and this is not the change that
 * should carry it.
 */
function wasInjected(row: { sig: string | null; errorMessage: string | null }): boolean {
  return row.sig === INJECTED_EVENT_SIG && (row.errorMessage ?? '').includes(INJECTED_MARKER);
}

/** File a refused event whole, so "replay" means replay and not reconstruct. */
async function fileQuarantine(
  tx: Tx,
  auth: BoxAuth,
  address: EventAddress,
  info: {
    reason: SyncQuarantineReason;
    errorCode: string;
    errorMessage: string;
    existingPayloadHash?: string | null;
    batchId: string;
    alertKey: string;
    injected?: boolean;
  },
): Promise<void> {
  const values = {
    boxId: auth.boxId,
    eventId: address.eventId,
    journalEpoch: address.journalEpoch,
    boxSeq: address.boxSeq,
    type: address.type,
    schemaVersion: address.schemaVersion,
    reason: info.reason,
    status: 'open' as const,
    errorCode: info.errorCode,
    errorMessage: info.injected ? `${info.errorMessage} (${INJECTED_MARKER})` : info.errorMessage,
    // The envelope as it was sent, personal data and all. It has to be, to be
    // replayable — which is why the list route below never returns it.
    payload: address.raw as never,
    payloadHash: address.payloadHash,
    existingPayloadHash: info.existingPayloadHash ?? null,
    sig: address.sig,
    occurredAt: address.occurredAt,
    actionId: address.actionId,
    batchId: info.batchId,
    alertKey: info.alertKey,
  };

  /**
   * One open row per event, refreshed rather than repeated.
   *
   * Replay puts an event back through this same door, and an event that is
   * still refused arrives back here. Filing a second row for it means somebody
   * who presses Replay twice on one bad event is looking at three rows for it,
   * none of them more true than the others, and the watchdog's "quarantine
   * non-empty" count grows with the pressing rather than with the fault. There
   * is no unique index to upsert against — the same event id may legitimately
   * be filed again under a different epoch after a store reset — so the open
   * row for this epoch is looked up and updated.
   *
   * `received_at` is deliberately left alone: it is when this event first came
   * back refused, which is the question an investigation opens with. The latest
   * attempt is named by `batch_id`.
   */
  const [existing] = await tx
    .select({ id: syncQuarantine.id })
    .from(syncQuarantine)
    .where(
      and(
        eq(syncQuarantine.boxId, auth.boxId),
        eq(syncQuarantine.eventId, address.eventId),
        eq(syncQuarantine.journalEpoch, address.journalEpoch),
        eq(syncQuarantine.status, 'open'),
      ),
    )
    .limit(1);
  if (existing) {
    await tx.update(syncQuarantine).set(values).where(eq(syncQuarantine.id, existing.id));
    return;
  }
  await tx.insert(syncQuarantine).values({ id: newId(), ...values });
}

// --- Pull -------------------------------------------------------------------

export interface PullQuery {
  cursorSeq: number;
  limit: number;
  scopes?: SyncChangeScope[];
}

/**
 * The cloud-authoritative traffic, in the other direction.
 *
 * A box takes the changes addressed to its branch, plus the operator-wide ones,
 * plus the ones addressed to it by name. It never sees another branch's
 * catalogue or another box's station config, and the WHERE below is what
 * enforces that rather than a filter applied afterwards.
 *
 * `seq` is a bigserial, which means two concurrent inserts can commit out of
 * order and a reader that has passed a number could miss the row that lands
 * behind it. That is survivable here and would not be in the ledger: every row
 * is an idempotent upsert or delete keyed by entity, so a box that rewinds its
 * cursor a little re-applies harmlessly. Which is also why the cloud honours
 * whatever cursor it is given rather than insisting on its own.
 */
export async function pullChanges(
  db: Db,
  auth: BoxAuth,
  query: PullQuery,
): Promise<SyncPullResponse> {
  /**
   * The same offer as the cache bundle (SCRUM-412). The feed is the bundle's
   * increments, and a member row does not become something a booth needs by
   * arriving one change at a time: a box that runs only booths is handed the
   * changes in its own scopes and in no other, whatever it asks for. A box
   * with a till is narrowed only by what it asked, as before.
   */
  const role = await boxCacheRole(db, auth);
  const offered = cacheScopesOffered(role);
  const asked: readonly SyncChangeScope[] | undefined = query.scopes?.length
    ? query.scopes
    : undefined;
  // `checkin` (S2-13 round 4), `wallets` (S2-14a round 4), `stock` (S2-14b
  // round 3), `events` (S2-20 E1) and `benefits` (S2-21 round 2) are cache scopes only: never
  // written to the change feed, so a feed narrowed to one of them is narrowed
  // to nothing of it.
  const feedOnly = (names: readonly string[]): SyncChangeScope[] =>
    names.filter(
      (name): name is SyncChangeScope =>
        name !== 'checkin' &&
        name !== 'wallets' &&
        name !== 'stock' &&
        name !== 'events' &&
        name !== 'benefits',
    );
  const scopes =
    role === 'counter'
      ? asked && feedOnly(asked)
      : feedOnly((asked ?? offered).filter((name) => (offered as readonly string[]).includes(name)));
  const where = and(
    eq(syncChange.operatorId, auth.operatorId),
    or(isNull(syncChange.branchId), eq(syncChange.branchId, auth.branchId)),
    or(isNull(syncChange.boxId), eq(syncChange.boxId, auth.boxId)),
    gt(syncChange.seq, query.cursorSeq),
    // An empty list is `false` here, never "no filter": a booth box that asks
    // only for scopes it is not offered is handed nothing.
    scopes ? inArray(syncChange.scope, [...scopes]) : undefined,
  );

  const rows = await db
    .select()
    .from(syncChange)
    .where(where)
    .orderBy(asc(syncChange.seq))
    .limit(query.limit);

  const cursorSeq = rows.length > 0 ? rows[rows.length - 1]!.seq : query.cursorSeq;

  // Where the box has got to, on the same row as its push position: a store
  // reset mints a new epoch AND throws the cache away, so both reset together.
  await db
    .update(syncCursor)
    .set({ pullCursorSeq: cursorSeq, lastPullAt: new Date() })
    .where(
      and(
        eq(syncCursor.boxId, auth.boxId),
        eq(syncCursor.journalEpoch, auth.currentEpoch),
        lt(syncCursor.pullCursorSeq, cursorSeq),
      ),
    );

  return {
    changes: rows.map((r) => ({
      seq: r.seq,
      scope: r.scope,
      op: r.op,
      entityType: r.entityType,
      entityId: r.entityId,
      version: r.version,
      schemaVersion: r.schemaVersion,
      payload: r.payload ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
    // A full page may not be the last one, and a short page always is.
    hasMore: rows.length === query.limit,
    cursorSeq,
    serverTime: new Date().toISOString(),
  };
}

// --- The cache bundle -------------------------------------------------------

export const CACHE_SCOPES = [
  'catalogue',
  'members',
  'staff',
  'deny_list',
  'bookings',
  'bands',
  'station_config',
  'receipt_series',
  /**
   * The booth's published wheel (S2-07a): one item per booth-kind station on
   * the box, carrying the highest `booth.booth_config_version` published for
   * it. Built by `boothCacheItems` in `sync-booth.ts`.
   */
  'booth',
  /**
   * S2-13 round 4 — the branch's check-in board as one item: the families in
   * the park or awaiting check-in (and today's collected), their pickup lists,
   * today's releases, the supervision config and the nanny roster with its
   * shifts. Built by `checkinCacheItem` in `sync-checkin.ts`. Volatile.
   */
  'checkin',
  /**
   * S2-14a round 4 — the branch's spendable wallets as balance SNAPSHOTS with
   * the policy's offline cap, keys as digests only. Built by
   * `walletCacheItem` in `sync-wallet.ts`. Volatile.
   */
  'wallets',
  /**
   * S2-14b round 3 — the branch's stock LEVEL SNAPSHOTS per stocked size and
   * per place, with this box's filed offline sales of each. Built by
   * `stockCacheItem` in `sync-stock.ts`. Volatile, and never part of the
   * `catalogue` scope: a sale moves it and must not move the price list's
   * version (OD-8).
   */
  'stock',
  /**
   * S2-20 E1 — the branch's events on its business day (a camp on every day
   * of its range), each with its children and the day's check-in state, read
   * from the OTO App: what a counter checks a child in and prints bands from
   * with the link down. One item, built by `eventsCacheItem` in `events.ts`.
   * Volatile.
   */
  'events',
  /**
   * S2-21 round 2 — staff benefits with the link down: the `benefit_qr` public
   * keys, the revocation list, and each person's comp and standing percent by
   * trading day; the quotas stay in the cloud. One item, built by
   * `benefitsCacheItem` in `benefit-credentials.ts`. ADMINISTERED, not
   * volatile: a revocation is somebody's decision, so it moves the bundle's
   * version and every box takes it on its next refresh rather than on a tick
   * of its own. Not offered to a box that runs only booths.
   */
  'benefits',
] as const;
export type CacheScope = (typeof CACHE_SCOPES)[number];

/**
 * The scopes the bundle's VERSION does not stand for (SCRUM-322).
 *
 * Everything else in `CACHE_SCOPES` moves when somebody administers something —
 * a price is published, a person is hired, a wheel is changed — which is what an
 * `If-None-Match` is really asking about. `receipt_series` does not: since the
 * mark became real (SCRUM-275) it carries `next_seq - 1` for every station on
 * the box, so it moves on every finalised sale. While the version was a hash
 * over every scope, a box that was SELLING changed its own etag every few
 * minutes, and its sixty-second refresh then took a full 200 — the branch's
 * whole member page, and all nine `edge.box_cache` rows rewritten — instead of
 * the 304 this route was built to answer. An idle box was unaffected, which is
 * why nothing showed it.
 *
 * **What the split costs, stated plainly.** A 304 now means "nothing
 * administered has moved" and NOT "your receipt mark is current". The agent
 * therefore reads `?scopes=receipt_series` on its own on every tick, with no
 * validator — a few hundred bytes, and only that row written (`syncCache` in
 * `@oto/box-agent`). An agent that does not make that tick learns the mark only
 * when something administered changes, so the two halves belong in one change.
 */
export const CACHE_VOLATILE_SCOPES = [
  'receipt_series',
  /**
   * S2-11 — since bands are minted inside sale finalisation, every ticket sale
   * moves this scope exactly as it moves the receipt mark, and for the same
   * reason it may not move the etag: a selling box would otherwise take a full
   * 200 after every family through the door. A box learns the day's new bands
   * on its own tick (`?scopes=receipt_series,bands`), and a band it has not
   * seen yet still verifies offline — its code is signed and names its row
   * (`verifyBandCode` in `@oto/shared`).
   */
  'bands',
  /**
   * S2-13 round 4 — every check-in, edit and release moves the board, so the
   * `checkin` scope may not move the etag either; the agent reads it on its
   * own tick (`?scopes=checkin`, `pullCheckinScope` in `@oto/box-agent`).
   */
  'checkin',
  /**
   * S2-14a round 4 — every grant and spend moves a balance, so the snapshots
   * may not move the etag; the agent reads them on its own tick
   * (`?scopes=wallets`, `pullWalletScope` in `@oto/box-agent`).
   */
  'wallets',
  /**
   * S2-14b round 3 — every sale anywhere in the branch moves a level, so the
   * stock snapshot may not move the etag; the agent reads it on its own tick
   * (`?scopes=stock`, `pullStockScope` in `@oto/box-agent`).
   */
  'stock',
  /**
   * S2-20 E1 — every check-in at any counter, or in the OTO App, moves the
   * day's events, so they may not move the etag; the agent reads them on its
   * own tick (`?scopes=events`, `pullEventsScope` in `@oto/box-agent`).
   */
  'events',
] as const satisfies readonly CacheScope[];

function isVolatileScope(name: string): boolean {
  return (CACHE_VOLATILE_SCOPES as readonly string[]).includes(name);
}

/**
 * What a box that runs only booths is sent (SCRUM-412): its wheels and today's
 * roster (the `booth` scope), the deny-list, and the `staff` scope with nobody
 * in it — nobody signs in at a booth since SCRUM-694, so a booth box reads no
 * staff at all. The staff scope is still served, empty, because an empty
 * scope REPLACES the one the box holds and so purges any password or PIN
 * hash an older release left on the Pi. In `CACHE_SCOPES` order, so the
 * version of a booth box's bundle is hashed over the same order on every ask.
 *
 * `receipt_series` is not in it: a booth mints voucher codes, not receipt
 * numbers. The agent's every-tick `?scopes=receipt_series` is answered with no
 * scope at all, which it reads as nothing to write.
 */
export const BOOTH_ONLY_CACHE_SCOPES = [
  'staff',
  'deny_list',
  'booth',
] as const satisfies readonly CacheScope[];

/**
 * The scopes a box is offered, by what it is for (`boxCacheRole` in `box.ts`).
 *
 * The platform decides and the box asks: the cache bundle and the change feed
 * both serve what a box asks for AND is offered. Every agent asks for
 * everything, so it is sent exactly its role's answer; an older one naming a
 * scope outside its role is not sent that scope, the same way the route drops a
 * scope name it has never heard of.
 */
export function cacheScopesOffered(role: BoxCacheRole): readonly CacheScope[] {
  return role === 'booth_only' ? BOOTH_ONLY_CACHE_SCOPES : CACHE_SCOPES;
}

/**
 * Whether a bundle's version stands for anything that bundle contains.
 *
 * False for an answer made of volatile scopes alone — `?scopes=receipt_series`
 * — whose version is then a hash over an empty set and would match every other
 * such answer. The route sends no validator at all for one of those, rather than
 * an etag that would 304 a mark that has in fact moved.
 */
export function bundleVersionCovers(bundle: CacheBundle): boolean {
  return Object.keys(bundle.scopes).some((name) => !isVolatileScope(name));
}

export interface CacheQuery {
  scopes?: CacheScope[];
  /** The bundle version this agent can read. A newer bundle is refused. */
  supportedSchemaVersion?: number;
  limit?: number;
  /** Only with exactly one scope: paging one scope is unambiguous, paging eight is not. */
  cursor?: string;
}

export interface CacheBundle {
  schemaVersion: number;
  /** One hash over everything below; the box applies whole or not at all. */
  bundleVersion: string;
  generatedAt: string;
  /**
   * Where `sync_change` stood when this was built. A box that applies the
   * bundle sets its pull cursor here and never re-applies a delta the bundle
   * already contains — which is the whole reason a bundle and a feed can
   * coexist without fighting.
   */
  cursorSeq: number;
  scopes: Record<string, { items: unknown[]; nextCursor: string | null }>;
  /** Scopes cut off at the limit, so the box knows to ask for them alone. */
  truncated: string[];
}

/**
 * THE `catalogue` SCOPE'S ONE ITEM, with a version of its own (offline plan
 * §2.3, OD-8). A function of its own since Round 4, because the offline replay
 * asks for the same version: a sale priced offline names the catalogue it was
 * priced from, and a sale from an OLDER one is filed at the price it was taken.
 */
export async function catalogueCacheItem(
  db: Exec,
  operatorId: string,
  branchId: string,
): Promise<Record<string, unknown> & { version: string }> {
  const packages = await db
    .select()
    .from(ticketPackage)
    .where(and(eq(ticketPackage.branchId, branchId), isNull(ticketPackage.archivedAt)))
    .orderBy(asc(ticketPackage.name));
  const categories = await db
    .select()
    .from(productCategory)
    .where(eq(productCategory.operatorId, operatorId))
    .orderBy(asc(productCategory.name));
  /**
   * This branch's items AND the operator-wide ones (branch null), which is
   * what the platform's own cart reads (`loadCatalogue` in `sale.ts`) and
   * what the menu shows. A box holding only the branch's rows could not
   * price an operator-wide item a till put on the order (offline plan §2.3).
   */
  const products = await db
    .select()
    .from(product)
    .where(
      and(
        eq(product.operatorId, operatorId),
        or(isNull(product.branchId), eq(product.branchId, branchId)),
        isNull(product.archivedAt),
      ),
    )
    .orderBy(asc(product.name));
  const tiers = await db
    .select()
    .from(tier)
    .where(eq(tier.operatorId, operatorId))
    .orderBy(asc(tier.code));
  const holidays = await db
    .select()
    .from(branchHoliday)
    .where(eq(branchHoliday.branchId, branchId))
    .orderBy(asc(branchHoliday.startsOn));
  const [taxConfig] = await db
    .select()
    .from(branchTaxConfig)
    .where(eq(branchTaxConfig.branchId, branchId))
    .limit(1);
  const overrides = await db
    .select()
    .from(taxOverride)
    .where(eq(taxOverride.branchId, branchId));
  /**
   * What a local quote lacks without them (offline plan §2.3, Round 3):
   * the modifier groups and options an item offers and the library groups
   * it links, the tenders the park takes, the promotion definitions, and
   * the branch's receipt header. Each is read with the same scope the
   * platform's own cart reads it with (`resolveItemLines`, `readMenu`).
   */
  const productIds = products.map((p) => p.id);
  const modifierGroups = await db
    .select()
    .from(modifierGroup)
    .where(and(eq(modifierGroup.operatorId, operatorId), isNull(modifierGroup.archivedAt)))
    .orderBy(asc(modifierGroup.sortOrder), asc(modifierGroup.name));
  const modifierOptions = modifierGroups.length
    ? await db
        .select()
        .from(modifierOption)
        .where(
          and(
            inArray(
              modifierOption.modifierGroupId,
              modifierGroups.map((g) => g.id),
            ),
            isNull(modifierOption.archivedAt),
          ),
        )
        .orderBy(asc(modifierOption.sortOrder), asc(modifierOption.name))
    : [];
  const modifierLinks = productIds.length
    ? await db
        .select({
          productId: productModifierGroup.productId,
          modifierGroupId: productModifierGroup.modifierGroupId,
          sortOrder: productModifierGroup.sortOrder,
        })
        .from(productModifierGroup)
        .where(
          and(
            eq(productModifierGroup.operatorId, operatorId),
            inArray(productModifierGroup.productId, productIds),
          ),
        )
        .orderBy(asc(productModifierGroup.productId), asc(productModifierGroup.sortOrder))
    : [];
  const paymentMethods = await db
    .select({
      code: paymentMethod.code,
      label: paymentMethod.label,
      kind: paymentMethod.kind,
      enabled: paymentMethod.enabled,
      sortOrder: paymentMethod.sortOrder,
    })
    .from(paymentMethod)
    .where(and(eq(paymentMethod.operatorId, operatorId), isNull(paymentMethod.archivedAt)))
    .orderBy(asc(paymentMethod.sortOrder), asc(paymentMethod.code));
  const promotions = await db
    .select({
      id: discountDefinition.id,
      branchId: discountDefinition.branchId,
      code: discountDefinition.code,
      label: discountDefinition.label,
      kind: discountDefinition.kind,
      valueBp: discountDefinition.valueBp,
      valueSatang: discountDefinition.valueSatang,
      freeProductId: discountDefinition.freeProductId,
      target: discountDefinition.target,
      validFrom: discountDefinition.validFrom,
      validUntil: discountDefinition.validUntil,
      stackable: discountDefinition.stackable,
      active: discountDefinition.active,
    })
    .from(discountDefinition)
    .where(
      and(
        eq(discountDefinition.operatorId, operatorId),
        or(isNull(discountDefinition.branchId), eq(discountDefinition.branchId, branchId)),
        isNull(discountDefinition.archivedAt),
      ),
    )
    .orderBy(asc(discountDefinition.code));
  const [header] = await db
    .select({ name: branch.name, address: branch.address, country: branch.country, legalName: branch.legalName, taxBranchNumber: branch.taxBranchNumber, taxId: branch.taxId })
    .from(branch)
    .where(eq(branch.id, branchId))
    .limit(1);
  // The seller's name the receipt's tax-invoice header prints beside the
  // branch's (offline plan §2.5): a box printing a receipt with no internet
  // has nowhere else to read it.
  const [seller] = await db
    .select({ name: operator.name })
    .from(operator)
    .where(eq(operator.id, operatorId))
    .limit(1);
  const item = {
    packages,
    categories,
    products,
    tiers,
    holidays,
    taxConfig: taxConfig ?? null,
    overrides,
    modifierGroups,
    modifierOptions,
    modifierLinks,
    paymentMethods,
    promotions,
    receiptHeader: header ? { ...header, operatorName: seller?.name ?? null } : null,
  };
  // One item, because the catalogue is applied as a unit: half a price list
  // is worse than none. It carries a version of its OWN (OD-8): the bundle's
  // is hashed over every administered scope together, and a sale priced
  // offline has to name the price list it was priced from, not the staff
  // list beside it.
  return { ...item, version: sha256Hex(JSON.stringify(item)).slice(0, 16) };
}

/** The version `catalogueCacheItem` would ship a box of this branch now (OD-8). */
export async function catalogueVersionOf(db: Exec, operatorId: string, branchId: string): Promise<string> {
  return (await catalogueCacheItem(db, operatorId, branchId)).version;
}

/**
 * Everything one box needs to keep its counter working with no internet.
 *
 * **What it does NOT carry, and why.** A box is a Raspberry Pi standing in a
 * shopping mall that anybody can unplug and walk out with, so the bundle is
 * sized to what a counter must DO without the internet and to nothing else:
 *
 *   - **no other branch, and no other operator.** Everything is scoped by the
 *     credential's own branch;
 *   - **no sales history, no payments, no audit log, no reporting.** A box acts;
 *     it does not answer questions about the past. A stolen Pi must not be a
 *     copy of the business;
 *   - **no payment instruments, and of wallets only SNAPSHOTS.** The old "no
 *     wallet balances" rule is widened deliberately and no further (S2-14a
 *     round 4, plan `wallet/PLAN.md` §2.6): the `wallets` scope carries each
 *     spendable wallet's balance, status and expiry, the policy's offline cap,
 *     and its keys as DIGESTS — never a voucher QR or a band code. A box
 *     spends from it only under the cap, and an overdraft is found at sync;
 *   - **no member notes, email or tier evidence.** Staff notes are free text and
 *     can say anything; the till's identify step does not read them;
 *   - **of staff, only what an offline unlock needs** — the account id, the
 *     argon2id hash and the status. Not a phone, not an employee record, not a
 *     role assignment;
 *   - **no private keys.** The signing keys in the config bundle are public
 *     halves, and this adds nothing to them;
 *   - **on a box that runs only booths, no scope a booth does not read**
 *     (SCRUM-412): its wheels, the deny-list and the people on its own booths,
 *     and none of the rest — see `cacheScopesOffered` and `boxCacheRole`.
 *
 * What it DOES carry that is personal is the branch's members and their
 * children, including allergy and medical alerts — because a till with no
 * internet still has to warn the kitchen. Those fields are staff-only (R-58):
 * the box redacts them on the way to the customer display, once, so no screen
 * is trusted to hide anything. A box that runs only booths is sent none of
 * them.
 */
export async function cacheBundle(
  db: Db,
  auth: BoxAuth,
  query: CacheQuery,
): Promise<CacheBundle> {
  const role = await boxCacheRole(db, auth);
  const offered = cacheScopesOffered(role);
  const asked = query.scopes?.length ? query.scopes : offered;
  const limit = Math.min(query.limit ?? CACHE_DEFAULT_LIMIT, CACHE_MAX_LIMIT);
  // Judged on the question rather than the answer: a cursor beside one named
  // scope is a page of that scope, whether or not this box is offered it.
  if (query.cursor && asked.length !== 1) {
    throw new AppError(
      400,
      'CACHE_CURSOR_AMBIGUOUS',
      'A cursor pages one scope — ask for that scope on its own',
    );
  }
  /**
   * Only what this box is offered, whatever it asked for (SCRUM-412). A box
   * that runs only booths and asks for `members` — an agent from before this
   * rule, or anything else holding its credential — gets an answer without
   * it, exactly as it would for a scope name this api has never heard of.
   *
   * A new array, never the caller's: the deny-list pairing below appends.
   */
  const wanted = asked.filter((name) => offered.includes(name));
  /**
   * The staff list never travels without the deny-list (S2-06).
   *
   * `?scopes=staff` was answerable on its own, and a box that asked that way
   * held a list of who may work at the counter with nothing saying whose
   * access had since been withdrawn — permanently, because nothing ever
   * corrected it. The two are one answer to one question and are served
   * together; the agent enforces the same pairing on its side (`planCacheApply`
   * in `@oto/box-agent`), because neither end may be the only place a rule
   * like this lives.
   *
   * **Unconditional, a cursor included.** This carried an exemption for a
   * cursor, on the reasoning that a cursor continues a pull whose first page
   * already carried the deny-list. That was never true of THIS scope: `staff`
   * is `put` with no `cursorOf`, so its `nextCursor` is always null and no
   * staff cursor is ever minted. A cursor arriving beside `scopes=staff` is
   * therefore a string this endpoint did not issue and does not read — and it
   * was enough to get the staff list served on its own. The append runs after
   * the one-scope check above, so pairing never turns a request that check
   * allowed into an ambiguous one.
   */
  if (wanted.includes('staff') && !wanted.includes('deny_list')) {
    wanted.push('deny_list');
  }

  const scopes: CacheBundle['scopes'] = {};
  const truncated: string[] = [];
  const operatorId = auth.operatorId;
  const branchId = auth.branchId;

  /**
   * `rowsRead` is how many rows the database returned for a scope whose query
   * carried the limit — the only kind of scope that can be cut short. A scope
   * assembled as a whole unit passes nothing and is never truncated, however
   * many items it happens to hold.
   *
   * The test used to be `items.length === limit`, which called a scope that
   * FITTED a scope that was CUT: `?scopes=staff&limit=1` reported the deny-list
   * truncated, because the deny-list is exactly one item by construction and
   * that one item is the whole of it. The agent does not apply a truncated
   * scope, and since S2-06 it does not apply `staff` without `deny_list`
   * either — so a deny-list falsely called short took offline unlock away from
   * that box.
   */
  const put = (
    name: string,
    items: unknown[],
    opts: { rowsRead?: number; cursorOf?: (last: unknown) => string } = {},
  ): void => {
    const cut = opts.rowsRead === limit;
    if (cut) truncated.push(name);
    scopes[name] = {
      items,
      nextCursor: cut && opts.cursorOf ? opts.cursorOf(items[items.length - 1]) : null,
    };
  };

  for (const scope of wanted) {
    if (scope === 'catalogue') {
      put('catalogue', [await catalogueCacheItem(db, operatorId, branchId)]);
      continue;
    }

    if (scope === 'checkin') {
      // One item, applied whole, like the catalogue: half a board is a child
      // the counter cannot find at pickup.
      put('checkin', [await checkinCacheItem(db, operatorId, branchId, new Date(), auth.boxId)]);
      continue;
    }

    if (scope === 'wallets') {
      // One item, applied whole: balances, the cap, this box's filed spends.
      put('wallets', [await walletCacheItem(db, auth)]);
      continue;
    }

    if (scope === 'benefits') {
      // One item, applied whole: half a revocation list is a revoked QR
      // admitted.
      put('benefits', [await benefitsCacheItem(db, operatorId, branchId)]);
      continue;
    }

    if (scope === 'stock') {
      // One item, applied whole: every counted size and place, this box's filed sales.
      put('stock', [await stockCacheItem(db, auth)]);
      continue;
    }

    if (scope === 'events') {
      /**
       * One item, applied whole: half a day's events is a child the counter
       * cannot find at the door.
       *
       * Read from ANOTHER APP's views, so a failure there must not cost the
       * box the rest of its cache: a view an app release broke, or the
       * post-import grants missing, leaves this scope out of the answer — the
       * box keeps the copy it last pulled — and every other scope is served.
       * The failure is not swallowed: `job:events.cache_refresh` builds the
       * same item on its own clock, fails on the same fault, and the watchdog
       * raises it.
       */
      const item = await eventsCacheItem(db, auth, new Date()).catch(() => null);
      if (item) put('events', [item]);
      continue;
    }

    if (scope === 'members') {
      const after = query.cursor ?? '';
      const rows = await db
        .select()
        .from(member)
        .where(
          and(
            eq(member.operatorId, operatorId),
            isNull(member.archivedAt),
            after ? gt(member.id, after) : undefined,
          ),
        )
        .orderBy(asc(member.id))
        .limit(limit);
      /**
       * SCRUM-1024 (step F3) — each member's children by the switch, read
       * once for this bundle: at `off` by `child.member_id`, exactly as
       * before; otherwise the live children of the member's families, nested
       * under every parent on the family. Each child keeps its fields and its
       * `memberId` ("first saved under"); the item gains no field, so the
       * bundle's shape and version do not change while each family has one
       * guardian, and a box on any release reads it as it always has.
       */
      const familyMode = await familyProfilesMode(db, operatorId);
      const byMember = new Map<string, unknown[]>();
      if (familyMode === 'off') {
        const children = rows.length
          ? await db
              .select()
              .from(child)
              .where(
                and(
                  inArray(
                    child.memberId,
                    rows.map((m) => m.id),
                  ),
                  isNull(child.archivedAt),
                ),
              )
          : [];
        for (const c of children) {
          const list = byMember.get(c.memberId) ?? [];
          list.push(childChange(c));
          byMember.set(c.memberId, list);
        }
      } else {
        const nested = await childrenByMemberThroughFamilies(
          db,
          { operatorId, memberIds: rows.map((m) => m.id), memberLive: true },
          isNull(child.archivedAt),
        );
        for (const [memberId, list] of nested) byMember.set(memberId, list.map(childChange));
      }
      /**
       * The ids merged into each member (OD-7), so a counter that signed a
       * family up under one of them files what it records next under the
       * survivor, and shows the children it recorded offline under it.
       */
      const aliases = rows.length
        ? await db
            .select({ aliasMemberId: memberAlias.aliasMemberId, memberId: memberAlias.memberId })
            .from(memberAlias)
            .where(
              and(
                eq(memberAlias.operatorId, operatorId),
                inArray(
                  memberAlias.memberId,
                  rows.map((m) => m.id),
                ),
              ),
            )
        : [];
      const aliasesOf = new Map<string, string[]>();
      for (const a of aliases) {
        aliasesOf.set(a.memberId, [...(aliasesOf.get(a.memberId) ?? []), a.aliasMemberId]);
      }
      put(
        'members',
        rows.map((m) => ({
          ...(memberChange(m) as Record<string, unknown>),
          aliasIds: aliasesOf.get(m.id) ?? [],
          children: byMember.get(m.id) ?? [],
        })),
        { rowsRead: rows.length, cursorOf: (last) => (last as { id: string }).id },
      );
      continue;
    }

    if (scope === 'staff') {
      /**
       * Only accounts that may actually stand at a station on THIS box: a box
       * holds the unlock credentials of the people who work at its counter and
       * of nobody else.
       *
       * **Both halves of the picker's rule, which this had only one of.** A
       * station is either `all_staff` — open to everybody at the branch — or
       * `selected_staff`, with a named list. The join through `station_staff`
       * alone answered the second half and silently dropped the first, so a
       * box whose stations are all open to the branch cached NOBODY: the
       * bundle came back with an empty staff list, every box in the fleet
       * reported healthy, and the first thing to discover it would have been
       * reception unable to unlock a till during an outage. Reception Till 1
       * in the seed is exactly that station.
       *
       * `atBranch` is the same predicate `listBranchStaff` and the station
       * picker use, imported rather than restated — the two answers have to
       * agree, because a person the picker lets stand at a till and the bundle
       * does not cache is a person the till cannot let back in.
       *
       * **A box that runs only booths holds nobody** (SCRUM-412, SCRUM-694).
       * A booth station's access rule and its `station_staff` list answer who
       * sees it in the POS picker, which nobody at a booth uses, and nobody
       * signs in at a booth: the slip names today's roster, which rides on the
       * `booth` scope. So a booth-only box is served this scope with no rows,
       * which replaces what it holds and takes any old hash off the Pi. A box
       * with a till keeps the rule above whole; a booth on it adds nobody.
       */
      const boothOnly = role === 'booth_only';
      const [openStation] = boothOnly
        ? []
        : await db
            .select({ id: station.id })
            .from(station)
            .where(
              and(
                eq(station.boxId, auth.boxId),
                isNull(station.archivedAt),
                eq(station.accessScope, 'all_staff'),
              ),
            )
            .limit(1);

      const namedOnThisBox = sql`exists (
        select 1
          from core.station_staff ss
          join core.station st on st.id = ss.station_id
         where ss.account_id = ${account.id}
           and st.box_id = ${auth.boxId}
           and st.archived_at is null
      )`;

      const rows = await db
        .selectDistinct({
          id: account.id,
          passwordHash: account.passwordHash,
          status: account.status,
          mustChangePassword: account.mustChangePassword,
        })
        .from(account)
        .leftJoin(employee, eq(account.employeeId, employee.id))
        .where(
          and(
            eq(account.operatorId, operatorId),
            // Never somebody who cannot sign in anyway: caching a deactivated
            // account's hash puts a credential on a box for no reason, and
            // "dropped from the bundle" is what a box does with somebody who
            // has left. `atBranch` says the same thing for its own half.
            sql`${account.status} <> 'inactive'`,
            boothOnly
              ? sql`false`
              : openStation
                ? or(atBranch(branchId), namedOnThisBox)
                : namedOnThisBox,
          ),
        )
        .limit(limit);
      /**
       * When this box last minted a shift token for each of them (S2-06).
       *
       * It is what makes "seen on this box in the last thirty days" answerable
       * with no internet — the offline sign-in path — and it is a TIMESTAMP
       * rather than a name or a phone, so it adds nothing to what somebody
       * holding the disk learns. Read from `core.staff_token`, which is also
       * where the revocation lives, so recognition and revocation cannot
       * disagree.
       */
      const lastToken = await lastTokenByAccountOnBox(db, auth.boxId);
      const permissionsAt = await staffPermissionsAtBranch(
        db,
        operatorId,
        branchId,
        rows.map((a) => a.id),
      );
      put(
        'staff',
        rows.map((a) => ({
          accountId: a.id,
          // The argon2id hash, which is what an offline unlock verifies
          // against. Never a password.
          passwordHash: a.passwordHash,
          status: a.status,
          mustChangePassword: a.mustChangePassword,
          lastTokenAt: lastToken.get(a.id)?.issuedAt.toISOString() ?? null,
          lastTokenId: lastToken.get(a.id)?.jti ?? null,
          lastTokenRevoked: lastToken.get(a.id)?.revoked ?? false,
          managerEndedAt: lastToken.get(a.id)?.managerEndedAt?.toISOString() ?? null,
          /**
           * What this account may do at THIS branch (offline plan §2.3, OD-11):
           * the permission strings its grants cover here, resolved exactly as
           * the platform's guard resolves them. A counter with no internet
           * decides a discount, a tier change or a member create from this and
           * nothing else. It is a list of verbs, not a role or a name.
           */
          permissions: permissionsAt.get(a.id) ?? [],
        })),
        // One row per person, so the rows read ARE the items — but the count
        // that decides "cut short" is the one the LIMIT applied to.
        { rowsRead: rows.length },
      );
      continue;
    }

    if (scope === 'deny_list') {
      /**
       * Who must NOT be let in, which is the half that has to be right. An
       * account the cloud has deactivated is refused offline from the moment
       * the box next pulls, and the box drops cached staff who are not in the
       * latest bundle (S2-06).
       */
      const rows = await db
        .select({ id: account.id, status: account.status })
        .from(account)
        .where(and(eq(account.operatorId, operatorId), sql`${account.status} <> 'active'`))
        .limit(limit);
      /**
       * Ordinary sign-out and station-change revocations remain for the token's
       * own life. Manager/account revocations remain through OD-6's thirty-day
       * recognition window. The staff record separately carries the account's
       * manager-end time, so omitting a token cannot bypass that decision.
       * An offline box learns these decisions only on its next successful pull.
       */
      /**
       * Bands stopped on purpose, NAMED (S2-12 round 2). The `bands` scope
       * carries active bands only, so a gate cannot read absence as revoked —
       * a band printed after its last pull is absent too. This list is what
       * lets it refuse a revoked band with no internet. `replaced` is a stop
       * as well: the lost band a new one took over from. Bounded by the
       * `bands` scope's own window: a band older than that is unknown to the
       * gate's copy anyway, and refused as such offline (OD-A5). The kind
       * rides along so the gate can tell a refunded adult leaving (let out,
       * OD-A4) from a kid's band (never operates the gate); `gateAccess` with
       * it, since the gate checks that flag (SCRUM-494).
       */
      const stoppedBands = await db
        .select({ id: band.id, kind: band.kind, gateAccess: band.gateAccess })
        .from(band)
        .where(
          and(
            eq(band.branchId, branchId),
            inArray(band.status, ['revoked', 'replaced']),
            sql`${band.createdAt} >= now() - interval '36 hours'`,
          ),
        )
        .orderBy(asc(band.id));
      put(
        'deny_list',
        [
          {
            revokedAccountIds: rows.map((r) => r.id),
            revokedTokenIds: await revokedStaffTokenIds(db, operatorId),
            revokedBands: stoppedBands,
          },
        ],
        /**
         * One item always, so the item count says nothing about completeness —
         * what can be cut short is the account query above, and a deny-list
         * missing the people it was cut off before is the one list in this
         * bundle that must never be applied half-read. The revoked token ids
         * beside it are bounded by token life/recognition time, not by a LIMIT.
         */
        { rowsRead: rows.length },
      );
      continue;
    }

    if (scope === 'bookings') {
      // Today and tomorrow only: a box needs the bookings it might redeem, not
      // the diary. `business_date` decides "today" at the branch, not UTC.
      const rows = await db
        .select()
        .from(booking)
        .where(
          and(
            eq(booking.branchId, branchId),
            isNull(booking.archivedAt),
            sql`${booking.bookingDate} >= current_date - 1 and ${booking.bookingDate} <= current_date + 1`,
          ),
        )
        .orderBy(asc(booking.bookingDate))
        .limit(limit);
      // Their redemptions, from the table that holds them since SCRUM-304 — one
      // query for the page, and the same source the counter's own reads use.
      const redemptions = await loadRedemptions(
        db,
        rows.map((r) => r.id),
      );
      // Through the same shaper the redemption delta uses, so the two agree by
      // construction rather than by inspection (SCRUM-305).
      put(
        'bookings',
        rows.map((r) => bookingChange(r, redemptions.get(r.id) ?? null)),
        { rowsRead: rows.length },
      );
      continue;
    }

    if (scope === 'bands') {
      /**
       * The branch's bands still in play: active, and issued in the last
       * thirty-six hours. A band admits for one visit, so a gate needs today's
       * — and yesterday evening's, for a box whose clock is behind — not every
       * band the park ever printed, which is the diary the bookings scope also
       * declines to send.
       */
      const rows = await db
        .select()
        .from(band)
        .where(
          and(
            eq(band.branchId, branchId),
            eq(band.status, 'active'),
            or(
              sql`${band.createdAt} >= now() - interval '36 hours'`,
              // SCRUM-1200 — a party's settlement banded ahead of the party's
              // day: its bands are sent until that day has passed.
              sql`${band.saleId} in (select ${partySettlement.saleId} from ${partySettlement} where ${partySettlement.partyDate} >= (now() - interval '36 hours')::date and ${partySettlement.releasedAt} is null)`,
            ),
          ),
        )
        .orderBy(asc(band.id))
        .limit(limit);
      // SCRUM-68 — each with its ticket, stay and play end for the gate.
      put('bands', await withBandGateDetails(db, rows), {
        rowsRead: rows.length,
        cursorOf: (last) => (last as { id: string }).id,
      });
      continue;
    }

    if (scope === 'station_config') {
      const stations = await db
        .select()
        .from(station)
        .where(and(eq(station.boxId, auth.boxId), isNull(station.archivedAt)))
        .orderBy(asc(station.name));
      const readiness = await readStationsSellingReadiness(db, operatorId, stations);
      const assignments = stations.length
        ? await db
            .select({ stationId: stationDevice.stationId, role: stationDevice.role, device })
            .from(stationDevice)
            .innerJoin(device, eq(stationDevice.deviceId, device.id))
            .where(
              and(
                eq(device.boxId, auth.boxId),
                isNull(device.archivedAt),
                inArray(
                  stationDevice.stationId,
                  stations.map((s) => s.id),
                ),
              ),
            )
        : [];
      /**
       * The paired customer displays, as the HASH of each one's credential
       * (offline plan §2.3, OD-10). A display reaches its box through the
       * bridge with the bearer it was paired under, and the box compares
       * hashes: the credential itself is never on the box, so a stolen card
       * yields none. Revoked and unpaired credentials are left out.
       */
      const displays = stations.length
        ? await db
            .select({
              id: deviceCredential.id,
              stationId: deviceCredential.stationId,
              secretHash: deviceCredential.secretHash,
              label: deviceCredential.label,
            })
            .from(deviceCredential)
            .where(
              and(
                eq(deviceCredential.operatorId, operatorId),
                eq(deviceCredential.kind, 'display'),
                inArray(
                  deviceCredential.stationId,
                  stations.map((s) => s.id),
                ),
                isNull(deviceCredential.revokedAt),
                sql`${deviceCredential.pairedAt} is not null`,
                sql`${deviceCredential.secretHash} is not null`,
              ),
            )
            // SCRUM-1041 — a station may have up to three: in the order they were paired.
            .orderBy(asc(deviceCredential.pairedAt), asc(deviceCredential.id))
        : [];
      put(
        'station_config',
        stations.map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.kind,
          codePrefix: s.codePrefix,
          paymentRouting: s.paymentRouting ?? null,
          readiness: readiness.get(s.id),
          capabilities: s.capabilities ?? [],
          accessScope: s.accessScope,
          configVersion: s.configVersion,
          offlineWalletCapSatang: s.offlineWalletCapSatang,
          devices: assignments
            .filter((a) => a.stationId === s.id)
            .map((a) => ({ id: a.device.id, role: a.role, kind: a.device.kind })),
          /**
           * SCRUM-1041 — with its name from the Console, so a till on this box
           * lists its displays by the names staff gave them (the box already
           * reads it; without one it says "Customer display").
           */
          displays: displays
            .filter((d) => d.stationId === s.id)
            .map((d) => ({ id: d.id, credentialHash: d.secretHash, ...(d.label ? { name: d.label } : {}) })),
          /**
           * How stale this counter's copies may grow (OD-5, OD-6). The plan's
           * defaults until the owner's two catalogue numbers have a Console
           * setting to live in; delivered here so the box and the till read
           * one value.
           */
          offlinePolicy: OFFLINE_POLICY,
        })),
      );
      continue;
    }

    /**
     * The booth's published wheel (S2-07a) — one item per booth on this box,
     * built by `sync-booth.ts`. Assembled as whole documents, so nothing here
     * carries the limit and the scope is never truncated: a wheel is applied
     * whole or not at all, and half a prize list is a wheel whose odds do not
     * add up.
     */
    if (scope === 'booth') {
      put('booth', await boothCacheItems(db, auth));
      continue;
    }

    /**
     * receipt_series — the number each of this box's stations continues FROM
     * when it is cut off, so two boxes cannot mint the same receipt.
     *
     * This shipped `highWaterMark: 0` for every station, with a note saying the
     * money path would fill it. The money path landed (S2-09a) and this did
     * not, and the consequence is not a wrong report: two boxes started from 0
     * both mint `T1-000001`, `sale_receipt_number_unique` refuses the second
     * one when it reaches the cloud, and offline that means the money was taken
     * at the counter and the sale is quarantined. It is filled here (SCRUM-275).
     *
     * **From `pos.receipt_series`, which is where the number comes from.**
     * `allocateReceipt` in `services/sale.ts` locks that row, hands out
     * `next_seq` and writes `next_seq + 1` in the same transaction as the sale,
     * so the row is the allocator's own mark: it can never be behind a number
     * that is on paper. `pos.sale.receipt_seq` is the same fact written a second
     * time, and reading both and taking the larger would make the mark depend on
     * two things staying in step rather than on the one that issues it. The
     * obligation that keeps that true belongs to the box-origin path S2-12 will
     * write: a sale that arrives from a box carrying its own number must
     * advance this row past it, exactly as `pos.receipt_series`' own comment
     * says.
     *
     * `next_seq` is the number that will be issued NEXT and starts at 1, so the
     * highest already issued is one less — and a station with no row has issued
     * nothing, which is the only honest 0 left here.
     *
     * A plain read, outside any transaction, like every other scope in this
     * bundle: the mark only ever moves forward, so a sale finalised between the
     * two statements below can make it fresher and never staler.
     *
     * Named rather than left as the fall-through, which is what it was until
     * `booth` joined the vocabulary: an unhandled scope reaching the end of
     * this loop used to build a receipt series and `put` it under the receipt
     * series' name, so `?scopes=booth` would have answered with somebody
     * else's payload and a full bundle would have built the same list twice.
     * An unhandled scope still contributes nothing, which the agent reads as
     * "not present" and skips.
     */
    if (scope === 'receipt_series') {
      const stations = await db
        .select({ id: station.id, codePrefix: station.codePrefix, name: station.name })
        .from(station)
        .where(and(eq(station.boxId, auth.boxId), isNull(station.archivedAt)))
        .orderBy(asc(station.name));
      const marks = stations.length
        ? await db
            .select({
              stationId: receiptSeries.stationId,
              series: receiptSeries.series,
              nextSeq: receiptSeries.nextSeq,
            })
            .from(receiptSeries)
            .where(
              and(
                inArray(
                  receiptSeries.stationId,
                  stations.map((s) => s.id),
                ),
                eq(receiptSeries.kind, 'sale'),
              ),
            )
        : [];
      /**
       * Keyed on the station AND the series, not on the station alone. The
       * series name is the station's `code_prefix` and the printed number
       * carries it, so a station whose prefix was changed starts a new series
       * at 1 rather than continuing the old one's numbering under a new name —
       * and the old series keeps its own mark for the numbers it issued.
       */
      const byStationSeries = new Map(marks.map((m) => [`${m.stationId}:${m.series}`, m.nextSeq]));
      put(
        'receipt_series',
        stations.map((s) => {
          const nextSeq = s.codePrefix
            ? byStationSeries.get(`${s.id}:${s.codePrefix}`)
            : undefined;
          return {
            stationId: s.id,
            prefix: s.codePrefix,
            /** The highest number this series has issued. 0 means it has issued none. */
            highWaterMark: nextSeq === undefined ? 0 : Math.max(0, Number(nextSeq) - 1),
          };
        }),
      );
      continue;
    }
  }

  const [head] = await db
    .select({ seq: sql<number>`coalesce(max(${syncChange.seq}), 0)::bigint` })
    .from(syncChange);

  /**
   * The version is hashed over the ADMINISTERED scopes only — see
   * `CACHE_VOLATILE_SCOPES`. `scopes` is built in `wanted` order and filtering
   * preserves it, so a full bundle hashes the same eight documents in the same
   * order every time. The value moved once, when this landed: every box's held
   * etag stopped matching and took one full pull, after which a selling box
   * pays a 304 a minute like an idle one.
   */
  const versioned = Object.fromEntries(
    Object.entries(scopes).filter(([name]) => !isVolatileScope(name)),
  );
  const body = { schemaVersion: CACHE_BUNDLE_SCHEMA_VERSION, scopes: versioned };
  return {
    schemaVersion: CACHE_BUNDLE_SCHEMA_VERSION,
    bundleVersion: sha256Hex(JSON.stringify(body)).slice(0, 16),
    generatedAt: new Date().toISOString(),
    cursorSeq: Number(head?.seq ?? 0),
    scopes,
    truncated,
  };
}

/**
 * Every permission each account holds at one branch, as the platform's guard
 * would resolve it there (`hasPermission` with the branch as the target).
 *
 * One query for the whole staff page rather than one per person, and the
 * covering rule is the guard's own (`grantCovers`), so the box and the
 * platform cannot disagree about what somebody may do at this counter.
 */
async function staffPermissionsAtBranch(
  db: Db,
  operatorId: string,
  branchId: string,
  accountIds: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (accountIds.length === 0) return out;
  const grants = await db
    .select({
      accountId: roleAssignment.accountId,
      permission: rolePermission.permission,
      scopeType: roleAssignment.scopeType,
      scopeId: roleAssignment.scopeId,
      roleName: role.name,
    })
    .from(roleAssignment)
    .innerJoin(role, eq(roleAssignment.roleId, role.id))
    .innerJoin(rolePermission, eq(rolePermission.roleId, role.id))
    .where(inArray(roleAssignment.accountId, [...accountIds]));
  const target = { operatorId, branchId };
  const held = new Map<string, Set<string>>();
  for (const grant of grants) {
    if (!grantCovers(grant as EffectivePermission, target)) continue;
    const set = held.get(grant.accountId) ?? new Set<string>();
    set.add(grant.permission);
    held.set(grant.accountId, set);
  }
  for (const [accountId, set] of held) out.set(accountId, [...set].sort());
  return out;
}

/**
 * A box too old to read the bundle this api would build gets a refusal and an
 * alert, not a document it will half-apply.
 *
 * The failure this prevents is the quiet one: an agent that does not recognise
 * a field silently drops it, and a counter then runs on a price list missing
 * whatever was added last week. Better to say so, loudly, to somebody who can
 * update the box.
 */
export async function assertBundleReadable(
  db: Db,
  auth: BoxAuth,
  supported: number | undefined,
): Promise<void> {
  if (supported === undefined || supported >= CACHE_BUNDLE_SCHEMA_VERSION) return;
  await raiseAlert(
    db,
    {
      key: `sync.bundle_unsupported:${auth.boxId}`,
      category: 'sync.bundle_unsupported',
      severity: 'warning',
      subject: `${auth.name} (${auth.slot})`,
      summary: `${auth.name} reads cache bundles up to version ${supported}; this api builds version ${CACHE_BUNDLE_SCHEMA_VERSION} — the box needs updating before it can cache anything`,
      detail: { boxId: auth.boxId, supported, built: CACHE_BUNDLE_SCHEMA_VERSION },
      operatorId: auth.operatorId,
      branchId: auth.branchId,
    },
    { flapWindowSeconds: 0 },
  );
  throw new AppError(
    409,
    'CACHE_SCHEMA_TOO_NEW',
    `This api builds cache bundles at schema version ${CACHE_BUNDLE_SCHEMA_VERSION}, which this agent cannot read`,
  );
}

// --- What Health and the watchdog read --------------------------------------

export interface BoxSyncFacts {
  boxId: string;
  /** Queued or sending, from the box's own store where that store is ours. */
  outboxDepth: number;
  /** The age of the oldest thing still waiting, in seconds. */
  oldestUnackedAgeS: number | null;
  quarantineOpen: number;
  epochRegressedOpen: number;
  lastPushAt: Date | null;
  lastBoxSeq: number;
}

/**
 * The outbox as the CLOUD can see it.
 *
 * On a Pi the outbox is a SQLite table and this returns nothing, which is
 * correct — the box reports its own depth on the heartbeat and that is the only
 * honest source for hardware we cannot reach. On the virtual box the store IS
 * this database: `startVirtualBox` hands the agent a `SqlBoxStore` over this
 * pool (`lib/box-store.ts`), so every fact it queues is a row in
 * `edge.box_outbox` and nothing about the queue lives in the process's memory.
 * That is what makes "toggle offline, create three members, restart the api,
 * the depth is still three" a thing anybody can watch happen on Render rather
 * than a claim about what would happen.
 */
export async function boxOutboxState(
  exec: Exec,
  boxId: string,
): Promise<{ depth: number; oldestCreatedAt: Date | null }> {
  /**
   * An aggregate is not a column, so nothing decodes it on its own: the `pg`
   * session Drizzle sets up hands `timestamptz` back as its wire text, and a
   * `min()` merely TYPED as a Date reached both readers' `.getTime()` as a
   * string (SCRUM-475 — every station-link poll with anything queued). Mapped
   * through the column's own decoder it is the same Date every `created_at`
   * row arrives as; an empty queue's `null` passes the decoder untouched.
   */
  const oldest: SQL<Date | null> = sql`min(${boxOutbox.createdAt})`.mapWith(boxOutbox.createdAt);
  const [row] = await exec
    .select({ depth: sql<number>`count(*)::int`, oldest })
    .from(boxOutbox)
    .where(and(eq(boxOutbox.boxId, boxId), sql`${boxOutbox.state} in ('queued','sending','failed')`));
  return { depth: row?.depth ?? 0, oldestCreatedAt: row?.oldest ?? null };
}

// --- Quarantine, from the Console -------------------------------------------

export interface QuarantineRow {
  id: string;
  boxId: string;
  boxName: string;
  slot: string;
  eventId: string;
  journalEpoch: number;
  boxSeq: number;
  type: string | null;
  schemaVersion: number | null;
  reason: string;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  payloadHash: string | null;
  /** On a `conflict`: the hash of the event already stored under this id. */
  existingPayloadHash: string | null;
  occurredAt: string | null;
  receivedAt: string;
  actionId: string | null;
  batchId: string | null;
  /** What the watchdog raised its alert under; also what groups these rows. */
  alertKey: string | null;
  resolvedAt: string | null;
  resolvedByAccountId: string | null;
  resolutionNote: string | null;
  replayedEventId: string | null;
}

export interface QuarantinePage {
  events: QuarantineRow[];
  nextCursor: string | null;
  /**
   * Open across the WHOLE table for this operator — every reason, every box —
   * because the Console shows it as the tab's badge and "quarantine non-empty"
   * is a watchdog rule. The length of one filtered page is a different number
   * and would make the badge disagree with the alert. Counted on the first page
   * only: it is a property of the table, not of the page, and paging does not
   * change it.
   */
  openCount: number | null;
}

/**
 * The Failures > Quarantine tab.
 *
 * **The payload is not here, on purpose.** A quarantined `member.created`
 * carries a phone number and a child's allergy note, because it has to be
 * replayable as sent. This page is read by whoever is on call, on a screen in a
 * back office, and what they need is which box, which event, why, and the two
 * buttons — none of which is the payload. The Console's row type has an
 * optional `payload` and draws "The ledger kept no payload for this one." when
 * it is absent, which is the honest thing for it to say.
 *
 * **Nor is a person's name.** `resolved_by_account_id` is returned and the name
 * behind it is not: who discarded an event is a question for the audit log,
 * which is guarded by its own permission. `resolution_note` IS returned,
 * because a discard without its reason is not a decision — swept through
 * `scrubText` first, since it is free text a member of staff typed and free
 * text is exactly where a phone number ends up.
 */
export async function listQuarantine(
  db: Db,
  q: {
    operatorId: string;
    /**
     * The caller's branch reach, computed from their GRANTS and never from
     * the session. Its four siblings on the Failures page took this already;
     * this one did not, and a two-branch proof found Chalong's manager reading
     * Floresta's refused events by name. A reach of no branches is a real
     * answer — nothing — and not a missing filter.
     */
    reach?: BranchReach;
    status?: SyncQuarantineStatus;
    reason?: SyncQuarantineReason;
    boxId?: string;
    cursor?: string;
    limit: number;
  },
): Promise<QuarantinePage> {
  const reachClause =
    !q.reach || q.reach.kind === 'operator'
      ? undefined
      : q.reach.branchIds.length === 0
        ? sql`false`
        : inArray(box.branchId, q.reach.branchIds);
  const clauses = [
    eq(box.operatorId, q.operatorId),
    reachClause,
    q.status ? eq(syncQuarantine.status, q.status) : undefined,
    q.reason ? eq(syncQuarantine.reason, q.reason) : undefined,
    q.boxId ? eq(syncQuarantine.boxId, q.boxId) : undefined,
  ];
  if (q.cursor) {
    const c = decodeCursor(q.cursor);
    // Row-wise on the sort key; `id` is a UUIDv7, so rows sharing a received
    // time still have a total order and none is skipped or served twice.
    clauses.push(
      sql`(${syncQuarantine.receivedAt}, ${syncQuarantine.id}) < (${c.at}::timestamptz, ${c.tiebreak}::uuid)`,
    );
  }

  const rows = await db
    .select({
      q: syncQuarantine,
      boxName: box.name,
      slot: box.slot,
    })
    .from(syncQuarantine)
    .innerJoin(box, eq(syncQuarantine.boxId, box.id))
    .where(and(...clauses))
    .orderBy(desc(syncQuarantine.receivedAt), desc(syncQuarantine.id))
    .limit(q.limit);

  const events: QuarantineRow[] = rows.map((r) => ({
    id: r.q.id,
    boxId: r.q.boxId,
    boxName: r.boxName,
    slot: r.slot,
    eventId: r.q.eventId,
    journalEpoch: r.q.journalEpoch,
    boxSeq: r.q.boxSeq,
    type: r.q.type,
    schemaVersion: r.q.schemaVersion,
    reason: r.q.reason,
    status: r.q.status,
    errorCode: r.q.errorCode,
    errorMessage: r.q.errorMessage,
    payloadHash: r.q.payloadHash,
    existingPayloadHash: r.q.existingPayloadHash,
    occurredAt: r.q.occurredAt?.toISOString() ?? null,
    receivedAt: r.q.receivedAt.toISOString(),
    actionId: r.q.actionId,
    batchId: r.q.batchId,
    alertKey: r.q.alertKey,
    resolvedAt: r.q.resolvedAt?.toISOString() ?? null,
    resolvedByAccountId: r.q.resolvedByAccountId,
    resolutionNote: r.q.resolutionNote === null ? null : scrubText(r.q.resolutionNote),
    replayedEventId: r.q.replayedEventId,
  }));

  let openCount: number | null = null;
  if (!q.cursor) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(syncQuarantine)
      .innerJoin(box, eq(syncQuarantine.boxId, box.id))
      .where(and(eq(box.operatorId, q.operatorId), eq(syncQuarantine.status, 'open')));
    openCount = row?.count ?? 0;
  }

  const last = events[events.length - 1];
  return {
    events,
    // A short page is the last page; a full one may not be.
    nextCursor: events.length === q.limit && last ? encodeCursor(last.receivedAt, last.id) : null,
    openCount,
  };
}

/**
 * Put a quarantined event back through the door it was refused at.
 *
 * It goes through `pushEvents` rather than being inserted directly, so a replay
 * is held to every rule a first attempt was: the signature is verified again,
 * the epoch is checked again, and an event that is still poison is still poison.
 * The only thing that has changed is whatever the person fixed in between — an
 * account that now exists, an api that now knows the type.
 *
 * Two things a replay must not do, both learnt the hard way. It must not move
 * the high-water mark: the mark dealt with this event when it was filed, and
 * moving it again lands it on the sequence the box is about to mint, which is
 * how pressing Inject and then Replay used to swallow a till's next real fact.
 * And it must not file a second row when the answer is the same as last time —
 * see `fileQuarantine` — so pressing the button twice leaves one row, not three.
 */
export async function replayQuarantined(
  db: Db,
  auth: BoxAuth,
  quarantineId: string,
  ctx: OpContext,
  actorAccountId: string,
): Promise<{
  result: SyncEventResult;
  outcome: SyncEventOutcome;
  message: string;
  /** The refusal on its own, for a caller that writes its own lead. Null when it was filed. */
  explanation: string | null;
}> {
  const [row] = await db
    .select()
    .from(syncQuarantine)
    .where(and(eq(syncQuarantine.id, quarantineId), eq(syncQuarantine.boxId, auth.boxId)))
    .limit(1);
  if (!row) throw new AppError(404, 'QUARANTINE_NOT_FOUND', 'No such quarantined event');
  if (row.status !== 'open') {
    throw new AppError(409, 'QUARANTINE_CLOSED', `That event has already been ${row.status}`);
  }

  const envelope = row.payload as SyncEventEnvelope;
  /**
   * An injected row goes back through the door the way it came in: unsigned.
   *
   * It never was a fact a box sealed, so holding it to a signature check
   * answers every press with `signature_invalid` — a complaint about a seal
   * that never existed, standing in front of the failure the control was
   * pressed to demonstrate. Replayed as injected, it is refused for its
   * payload, which is the true thing about it, the row it already has is
   * refreshed rather than duplicated, and it stays open for Discard. That is
   * what the button can honestly promise for an event that was never real: it
   * goes back through, and it comes back with the real reason.
   */
  const injected = wasInjected(row);
  const response = await pushEvents(db, auth, { events: [envelope] }, ctx, {
    source: injected ? 'injected_replay' : 'quarantine_replay',
    actorAccountId,
  });
  const outcome = response.results[0]!;
  const filed = outcome.result === 'applied' || outcome.result === 'duplicate';
  const code = outcome.errorCode ?? outcome.reason ?? 'quarantined';
  /**
   * Why it was refused a second time, WITHOUT the "Refused again" lead.
   *
   * The Console writes that half itself — `Quarantine.tsx` renders `Refused
   * again: ${errorMessage}` — so a value carrying it too reads "Refused again:
   * Refused again: …". Null when the event went in, because there is then
   * nothing to explain.
   */
  const explanation = filed
    ? null
    : injected
      ? `${code}. This event was injected from the test controls and cannot be applied — its payload is not a member. Discard it.`
      : `${code}. It is still open, with the reason updated.`;
  const message =
    outcome.result === 'applied'
      ? 'Applied. The event is in the ledger and the records it makes exist.'
      : outcome.result === 'duplicate'
        ? 'Already in the ledger — nothing was applied twice.'
        : `Refused again: ${explanation}`;

  if (filed) {
    await withTx(db, ctx, 'sync.quarantine_replay', async (tx) => {
      await tx
        .update(syncQuarantine)
        .set({
          status: 'replayed',
          resolvedAt: new Date(),
          resolvedByAccountId: actorAccountId,
          replayedEventId: envelope.eventId,
        })
        .where(and(eq(syncQuarantine.id, quarantineId), eq(syncQuarantine.status, 'open')));
      await audit.record(tx, {
        actorAccountId,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        action: 'sync.quarantine_replay',
        entityType: 'sync_quarantine',
        entityId: quarantineId,
        before: { reason: row.reason, status: 'open' },
        after: { status: 'replayed', result: outcome.result },
        requestId: ctx.requestId,
        actionId: row.actionId,
        sourceEventId: envelope.eventId,
      });
    });
  }

  return { result: outcome.result, outcome, message, explanation };
}

/** Decide not to apply it, with a reason. A discard with no reason is not a decision. */
export async function discardQuarantined(
  db: Db,
  auth: BoxAuth,
  quarantineId: string,
  note: string,
  ctx: OpContext,
  actorAccountId: string,
): Promise<{ ok: true }> {
  const [row] = await db
    .select()
    .from(syncQuarantine)
    .where(and(eq(syncQuarantine.id, quarantineId), eq(syncQuarantine.boxId, auth.boxId)))
    .limit(1);
  if (!row) throw new AppError(404, 'QUARANTINE_NOT_FOUND', 'No such quarantined event');
  if (row.status !== 'open') {
    throw new AppError(409, 'QUARANTINE_CLOSED', `That event has already been ${row.status}`);
  }
  await withTx(db, ctx, 'sync.quarantine_discard', async (tx) => {
    await tx
      .update(syncQuarantine)
      .set({
        status: 'discarded',
        resolvedAt: new Date(),
        resolvedByAccountId: actorAccountId,
        resolutionNote: note,
      })
      .where(and(eq(syncQuarantine.id, quarantineId), eq(syncQuarantine.status, 'open')));
    await audit.record(tx, {
      actorAccountId,
      operatorId: auth.operatorId,
      branchId: auth.branchId,
      action: 'sync.quarantine_discard',
      entityType: 'sync_quarantine',
      entityId: quarantineId,
      before: { reason: row.reason, status: 'open' },
      after: { status: 'discarded', note },
      requestId: ctx.requestId,
      actionId: row.actionId,
      sourceEventId: row.eventId,
    });
  });
  return { ok: true };
}

// --- Retention --------------------------------------------------------------
//
// Four windows, and the reasoning behind each is on its table in
// `packages/db/src/schema/sync.ts`. What matters here: DEDUPE DOES NOT DEPEND ON
// ANY OF THEM. `sync_cursor` is never swept, so an event older than the ledger's
// window has no row left to compare hashes against and is still recognisably a
// replay, because its sequence is still at or below the high-water mark.
//
// It is no longer a quiet one. A replay the push can find no record of — neither
// in the ledger nor in quarantine — is still dropped, and now says so with a
// `late_arrival` anomaly and a `sync.dropped_without_record` alert, because from
// inside the push a swept row and a mark that has run ahead of the ledger look
// identical and only one of them is harmless. A box re-sending something older
// than a year is rare enough to be worth a person's minute.

export async function purgeOldSyncEvents(db: Db, retentionDays: number): Promise<number> {
  const result = await db.execute(
    sql`delete from edge.sync_event where received_at < now() - ${`${retentionDays} days`}::interval`,
  );
  return result.rowCount ?? 0;
}

export async function purgeOldSyncAnomalies(db: Db, retentionDays: number): Promise<number> {
  const result = await db.execute(
    sql`delete from edge.sync_anomaly where detected_at < now() - ${`${retentionDays} days`}::interval`,
  );
  return result.rowCount ?? 0;
}

export async function purgeOldSyncChanges(db: Db, retentionDays: number): Promise<number> {
  const result = await db.execute(
    sql`delete from edge.sync_change where created_at < now() - ${`${retentionDays} days`}::interval`,
  );
  return result.rowCount ?? 0;
}

export async function purgeOldStationEvents(db: Db, retentionDays: number): Promise<number> {
  const result = await db.execute(
    sql`delete from edge.station_event where received_at < now() - ${`${retentionDays} days`}::interval`,
  );
  return result.rowCount ?? 0;
}

/**
 * Close the cursor rows of epochs a box has left behind.
 *
 * The row itself is kept for ever — it is what makes a replay from the old
 * journal recognisable rather than ambiguous — and `closed_at` is what says the
 * box has moved on. Called where the epoch is minted, which is the only place
 * that knows.
 */
export async function closeCursorEpoch(exec: Exec, boxId: string, epoch: number): Promise<void> {
  await exec
    .update(syncCursor)
    .set({ closedAt: new Date() })
    .where(
      and(
        eq(syncCursor.boxId, boxId),
        eq(syncCursor.journalEpoch, epoch),
        isNull(syncCursor.closedAt),
      ),
    );
}

// --- The staging test controls ----------------------------------------------

/**
 * Re-send the newest batch this box pushed, exactly as it was sent.
 *
 * The envelopes come out of the ledger — the box's own bytes, its own hashes,
 * its own signatures — so this is a genuine replay rather than a reconstruction,
 * and it is verified like any other push. The answer is the acceptance
 * criterion: `applied=0 duplicates=N`, one member row, and the cursor exactly
 * where it was.
 */
export async function replayLastBatch(
  db: Db,
  auth: BoxAuth,
  ctx: OpContext,
): Promise<SyncPushResponse> {
  const [newest] = await db
    .select({ batchId: syncEvent.batchId })
    .from(syncEvent)
    .where(and(eq(syncEvent.boxId, auth.boxId), sql`${syncEvent.batchId} is not null`))
    .orderBy(desc(syncEvent.receivedAt))
    .limit(1);
  if (!newest?.batchId) {
    throw new AppError(
      409,
      'SYNC_NO_BATCH',
      'This box has not pushed anything yet — there is no batch to replay',
    );
  }
  const rows = await db
    .select()
    .from(syncEvent)
    .where(and(eq(syncEvent.boxId, auth.boxId), eq(syncEvent.batchId, newest.batchId)))
    .orderBy(asc(syncEvent.boxSeq));

  const events: SyncEventEnvelope[] = rows.map((r) => ({
    eventId: r.eventId,
    journalEpoch: r.journalEpoch,
    boxSeq: r.boxSeq,
    type: r.type,
    schemaVersion: r.schemaVersion,
    occurredAt: r.occurredAt.toISOString(),
    clockTrust: r.clockTrust,
    clockOffsetMs: r.clockOffsetMs ?? undefined,
    stationId: r.stationId,
    actorKind: r.actorKind,
    actorAccountId: r.actorAccountId,
    actorCredentialId: r.actorCredentialId,
    actionId: r.actionId,
    payload: r.payload as Record<string, unknown>,
    payloadHash: r.payloadHash,
    sig: r.sig,
    sigAlg: r.sigAlg as SyncEventEnvelope['sigAlg'],
  }));

  return pushEvents(db, auth, { events }, ctx, { source: 'replay' });
}

/**
 * Make one event go wrong on purpose, so the quarantine path can be watched
 * doing its job.
 *
 * **It skips the signature check, and the row says so.** There is no box
 * private key in this process to sign with — that is the point of a keypair —
 * so the alternative would be an event quarantined as `signature_invalid`,
 * which demonstrates the wrong thing. What lands instead is a real `poison`:
 * a known type whose payload does not validate, filed whole, alertable,
 * replayable and discardable like any other. The quarantine row carries
 * "injected from the Console test controls" in its message so nobody reads it
 * back six months later as a box fault.
 *
 * **It must not cost the box anything.** This is a button on a demo, and the
 * two ways it could wedge the box it is aimed at are both about the sequence
 * number it borrows. It sits at `lastBoxSeq + 1` — adjacent, so no fabricated
 * gap and no anomaly claiming a million events went missing — and `pushEvents`
 * does not move the high-water mark for an injected event, because the box has
 * no such event and will itself mint that very sequence next. A mark moved past
 * it would make the box's next real fact land below the watermark, be counted a
 * duplicate, and be dropped for ever. Replaying one is held to the same rule by
 * the `injected_replay` source, which is the other half of the same promise:
 * the first press of Replay used to do exactly what the injection was careful
 * not to.
 *
 * Both gates of `OPS_TEST_CONTROLS` stand in front of it, and `assertProductionSafe`
 * refuses to boot a production deployment with that flag set.
 */
export async function injectPoisonEvent(
  db: Db,
  auth: BoxAuth,
  ctx: OpContext,
  actorAccountId: string,
): Promise<SyncPushResponse> {
  const [cursorRow] = await db
    .select({ lastBoxSeq: syncCursor.lastBoxSeq })
    .from(syncCursor)
    .where(
      and(eq(syncCursor.boxId, auth.boxId), eq(syncCursor.journalEpoch, auth.currentEpoch)),
    )
    .limit(1);

  const envelope: SyncEventEnvelope = {
    eventId: newId(),
    journalEpoch: auth.currentEpoch,
    /** The next position, not a distant one: see the note above. */
    boxSeq: (cursorRow?.lastBoxSeq ?? 0) + 1,
    type: 'member.created',
    schemaVersion: SYNC_EVENT_SCHEMA_VERSION,
    occurredAt: new Date().toISOString(),
    clockTrust: 'trusted',
    stationId: null,
    actorKind: 'system',
    actorAccountId: null,
    actorCredentialId: null,
    actionId: `inject-${Date.now()}`,
    // A member with no phone and no nickname: a known type the cloud will try
    // to apply and whose payload cannot possibly be one.
    payload: { poison: true, injectedBy: actorAccountId },
    payloadHash: '',
    sig: INJECTED_EVENT_SIG,
    sigAlg: 'ed25519',
  };
  // Hashed like any other envelope — with the box id put back, the way the
  // push recomputes it — so the quarantine row is internally consistent and the
  // failure it demonstrates is the payload, not the seal.
  envelope.payloadHash = sha256Hex(canonicalSyncBytes({ ...envelope, boxId: auth.boxId }));

  return pushEvents(db, auth, { events: [envelope] }, ctx, {
    source: 'injected',
    actorAccountId,
  });
}
