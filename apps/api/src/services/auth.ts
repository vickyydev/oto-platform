import { hash, verify } from '@node-rs/argon2';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  account,
  authThrottle,
  branch,
  employee,
  operator,
  session as sessionTable,
  verificationCode,
  type Db,
} from '@oto/db';
import { newId, normalizePhone } from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { phoneHash } from '../lib/scrub';
import { reachCovers, seatReach } from './access-control';
import { resolveEffectivePermissions } from './permissions';
import { audit } from './audit';
import { withTx, type Exec } from './tx';
import { bumpWindow } from './throttle';
import { revokeStaffTokens } from './staff-token';
import { endImpersonationsForSession } from './impersonation';
import { otoAppPasswordForAdoption } from './oto-app-users';
import type { SmsSender } from './sms';
import { hashToken, newSessionToken } from '../plugins/session';
import { compareOtoAppPassword, equalizeOtoAppCompareCost } from '../lib/otoapp-password';

// --- Failure throttling (SCRUM-19, hardened in S2-01a) ---------------------
// Counters live in Postgres, not memory: a Render restart used to clear every
// cooldown, so an attacker only had to wait for a deploy. Keys are buckets —
// "phone:+66…", "ip:…", "unlock:<sessionId>", "code:<accountId>:<purpose>".

export async function throttleCheck(db: Db, keys: string[]): Promise<void> {
  const now = new Date();
  const rows = await db.select().from(authThrottle).where(inArray(authThrottle.key, keys));
  for (const r of rows) {
    if (r.lockedUntil && r.lockedUntil > now) {
      const seconds = Math.ceil((r.lockedUntil.getTime() - now.getTime()) / 1000);
      throw errors.tooMany(`Too many failed attempts. Try again in ${seconds}s.`);
    }
  }
}

/**
 * Count a failure against each bucket. Returns the buckets that went from
 * open to locked on THIS call — the transition, not the state, so a lockout
 * is recorded once rather than once per attempt that bounces off it.
 */
export async function throttleFail(
  db: Db,
  keys: string[],
  maxFailures: number,
  cooldownSeconds: number,
): Promise<string[]> {
  const now = new Date();
  const lockedNow: string[] = [];
  for (const key of keys) {
    // One statement, so two racing requests cannot both read "4 failures".
    const [row] = await db
      .insert(authThrottle)
      .values({ key, failures: 1, updatedAt: now })
      .onConflictDoUpdate({
        target: authThrottle.key,
        set: {
          failures: sql`case when ${authThrottle.lockedUntil} is not null and ${authThrottle.lockedUntil} <= now() then 1 else ${authThrottle.failures} + 1 end`,
          lockedUntil: sql`case when (case when ${authThrottle.lockedUntil} is not null and ${authThrottle.lockedUntil} <= now() then 1 else ${authThrottle.failures} + 1 end) >= ${maxFailures} then now() + ${`${cooldownSeconds} seconds`}::interval else ${authThrottle.lockedUntil} end`,
          updatedAt: now,
        },
      })
      .returning({ failures: authThrottle.failures, lockedUntil: authThrottle.lockedUntil });
    // Exactly at the threshold: the counter resets to 1 when a previous
    // cooldown expired, so this is the moment the bucket closed.
    if (row && row.failures === maxFailures && row.lockedUntil && row.lockedUntil > now) {
      lockedNow.push(key);
    }
  }
  return lockedNow;
}

export async function throttleClear(db: Exec, keys: string[]): Promise<void> {
  if (keys.length) await db.delete(authThrottle).where(inArray(authThrottle.key, keys));
}

/** Test hook: wipe throttle state between cases. */
export async function _resetThrottle(db: Db): Promise<void> {
  await db.delete(authThrottle);
}

// --- Verification codes (SCRUM-20/23) --------------------------------------

const CODE_TTL_MS = 10 * 60_000;

/**
 * HOW A SIX-DIGIT CODE IS STORED (SCRUM-347).
 *
 * It was `sha256(code)` — unsalted, unkeyed. A six-digit code is one of a
 * million, and a million SHA-256s take under half a second on a laptop, so the
 * stored hash WAS the code to anybody who could read `core.verification_code`:
 * a database export, a nightly backup, a read-only reporting connection. The
 * evidence pass for this ticket recovered a live setup code from its own hash
 * on staging and signed the throwaway account in with it.
 *
 * Codes now go through the same `hash()` the passwords use — argon2id, called
 * with no options, so the work factor is the one `setPassword`, the account
 * routes and the seed already write, and the sign-in timing equalisation in
 * `signIn` keeps describing the same parameters. The part that matters here is
 * the per-code random salt argon2 puts in the encoded string: a million
 * candidates at m=19456,t=2 is machine-weeks rather than half a second, and the
 * salt means that work cannot be done once and reused against every row.
 *
 * A keyed HMAC would have closed it too, and more cheaply. It was not taken:
 * the key is a new secret to provision on Render before the deploy, to keep out
 * of the repo, and to have a rotation story for. Argon2 needs none of those
 * because the salt travels in the row.
 *
 * WHAT IT COSTS: a salted hash is not a lookup key. `verifyCode` can no longer
 * find the row with `where code_hash = <hash>` — it reads the account's own
 * unconsumed codes and verifies the guess against each, which is why that list
 * is bounded (`CODE_CANDIDATES`).
 */

/**
 * The old storage — exactly 64 lowercase hex characters, which an argon2
 * encoded hash (`$argon2id$v=19$…`) can never be mistaken for.
 */
const LEGACY_SHA256 = /^[0-9a-f]{64}$/;

const legacySha256 = (code: string): Buffer => createHash('sha256').update(code).digest();

/**
 * Does this guess match what the row stored?
 *
 * Old rows are still checked the old way so that nobody's pending code breaks
 * on the deploy: a code minted a minute before it went out is a 64-hex row and
 * its owner is about to type it in. A code lives ten minutes (`CODE_TTL_MS`),
 * so ten minutes after this reaches production no live row can be in the old
 * format, and `LEGACY_SHA256`, `legacySha256` and this branch can be deleted —
 * the expired rows they would still match are refused by the expiry check in
 * `verifyCode` regardless.
 */
async function codeMatches(storedHash: string, code: string): Promise<boolean> {
  if (LEGACY_SHA256.test(storedHash)) {
    const stored = Buffer.from(storedHash, 'hex');
    const offered = legacySha256(code);
    return stored.length === offered.length && timingSafeEqual(stored, offered);
  }
  try {
    return await verify(storedHash, code);
  } catch {
    // A row in neither format matches nothing. Throwing here would turn one
    // unreadable row into a 500 on an endpoint anyone can reach.
    return false;
  }
}

/**
 * How many of an account's unconsumed codes one guess is checked against.
 *
 * Each candidate costs an argon2 verification and this endpoint is public, so
 * the list is bounded rather than "every row". Newest first, because the live
 * ones always are: a phone can be sent at most `RATE_LIMIT_CODE_MAX` codes per
 * window — five per fifteen minutes — and a code lives ten, so only a handful
 * can be live at once, while unconsumed EXPIRED rows stay in the table for ever
 * and would otherwise grow the work without bound. A code older than the ten
 * most recent is answered "Invalid code" rather than "expired"; it is expired
 * either way.
 */
const CODE_CANDIDATES = 10;

export type CodePurpose = (typeof verificationCode.$inferSelect)['purpose'];

/**
 * A code that has been stored but not yet delivered.
 *
 * `message` holds the code in the clear. It travels from `mintCode` to the
 * SMS adapter and nowhere else: never a log line, never a response body,
 * never an audit row, never the stored idempotent response. It is empty when
 * the adapter owns the code (twilio_verify, SCRUM-455): there is no local code,
 * and `dispatchCode` starts a Verify challenge from `phone` instead of sending.
 */
export interface PendingCode {
  accountId: string;
  phone: string;
  purpose: CodePurpose;
  message: string;
}

const codeMessage = (purpose: CodePurpose, code: string): string => {
  const label = { setup: 'account setup', password_reset: 'password reset', verify_phone: 'phone verification' }[purpose];
  return `Your OTO ${label} code is ${code}`;
};

/** What reception is told when the account is there but the code is not. */
const UNDELIVERED: Record<CodePurpose, string> = {
  verify_phone: 'The verification code could not be sent. Try again later.',
  setup:
    'The account was created, but its setup code could not be sent. Ask them to tap ' +
    '"First shift? Set up account" on the sign-in screen for a new code, or issue a ' +
    'temporary password.',
  password_reset: 'The reset code could not be sent — ask for a new one in a moment.',
};

/**
 * Mint a verification code and store it, WITHOUT sending it.
 *
 * Takes an `Exec` so the row can be written inside the transaction that
 * creates the account: the code is part of that account existing. Delivery is
 * deliberately left to the caller, after the commit. A send is an HTTPS call
 * to Twilio with a ten-second deadline and up to three attempts — about
 * thirty-one seconds in the worst case — while
 * `idle_in_transaction_session_timeout` is thirty. Sending from inside the
 * transaction therefore pinned a pool connection for the length of a
 * third-party call and, past the timeout, lost the whole account to a
 * rollback with the SMS already on its way to the phone.
 */
/**
 * The `code_hash` an audit-anchor row carries when the adapter owns the code
 * (twilio_verify, SCRUM-455). There is no local code to hash — Twilio generated
 * it, sent it, and will check it — so the row stores this marker instead. The
 * row exists purely as the anchor: "a code is outstanding", the expiry window
 * and the resend throttle all read it, and it is what `consumeCode` spends to
 * keep a Verify code single-use. The marker is deliberately neither 64 hex
 * characters (the legacy sha256 shape) nor a `$argon2id$…` encoded hash, so
 * `codeMatches` can mistake it for neither and no guess can ever verify against
 * it — with this adapter the guess goes to Twilio, never to this row.
 */
const EXTERNAL_CODE_MARKER = 'twilio_verify:code-held-by-provider';

export async function mintCode(
  db: Exec,
  accountId: string,
  phone: string,
  purpose: CodePurpose,
  /**
   * The active adapter. When it checks codes itself (twilio_verify) no local
   * code is minted: the row stores `EXTERNAL_CODE_MARKER`, and delivery starts
   * a Verify challenge rather than sending a composed message (`dispatchCode`).
   * Absent (console, twilio) the six-digit code is minted and hashed as before.
   */
  sms?: SmsSender,
): Promise<PendingCode> {
  const external = Boolean(sms?.checksCodes);
  const code = external ? '' : String(randomInt(0, 1_000_000)).padStart(6, '0');
  await db.insert(verificationCode).values({
    id: newId(),
    accountId,
    purpose,
    destinationDigest: createHash('sha256').update(phone).digest('hex'),
    // Argon2id with a per-code salt (SCRUM-347). `code_hash` is `text`, so the
    // ~97-character encoded hash — or the marker (SCRUM-455) — needs no schema
    // change.
    codeHash: external ? EXTERNAL_CODE_MARKER : await hash(code),
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  // A newly issued code gets a fresh guess budget.
  await throttleClear(db, [`code:${accountId}:${purpose}`]);
  // No local code to carry when Twilio owns it: `message` stays empty and
  // `dispatchCode` starts a Verify challenge from `phone` instead of sending it.
  return { accountId, phone, purpose, message: external ? '' : codeMessage(purpose, code) };
}

/**
 * Put an outstanding code on its way, in the shape the active adapter needs
 * (SCRUM-455). An adapter that owns the code (twilio_verify) is asked to START
 * a Verify challenge — Twilio composes and sends the message — while every
 * other adapter is handed the composed message to SEND. Throws whatever the
 * adapter throws, so `deliverCode` and `issueCode` keep the failure handling
 * they had.
 */
async function dispatchCode(sms: SmsSender, pending: PendingCode): Promise<void> {
  if (sms.checksCodes) {
    await sms.checksCodes.start(pending.phone);
    return;
  }
  await sms.send(pending.phone, pending.message);
}

export interface CodeDelivery {
  /** False when the row is committed but the provider did not take it. */
  codeSent: boolean;
  /** Present only when it did not go out: what happened and what to do. */
  warning?: { code: string; message: string };
}

/**
 * Deliver a code minted inside a transaction that has now committed.
 *
 * A failure here is not a failure of the operation: the account exists and
 * cannot be taken back, so the send is reported rather than thrown. Answering
 * 5xx would both contradict the account's existence and make the retry worse
 * — the idempotency plugin releases the key on a 5xx, so an identical retry
 * would run again, find the phone taken and answer 409 without ever
 * re-sending anything.
 */
export async function deliverCode(
  sms: SmsSender,
  pending: PendingCode,
  log: FastifyBaseLogger,
): Promise<CodeDelivery> {
  try {
    await dispatchCode(sms, pending);
    return { codeSent: true };
  } catch (err) {
    // The adapter has already logged the provider's side against a phone
    // hash; this line names the account, which is what an administrator acts
    // on. `err` itself is never logged: undici hangs the request off it, and
    // the request body is the code.
    log.error(
      { accountId: pending.accountId, reason: err instanceof AppError ? err.code : 'UNKNOWN' },
      'row committed but the verification code could not be delivered',
    );
    return {
      codeSent: false,
      warning: { code: 'SMS_DELIVERY_FAILED', message: UNDELIVERED[pending.purpose] },
    };
  }
}

/**
 * WHY NO CODE GOES OUT FOR THIS PHONE (owner's ruling of 21 November 2026,
 * SCRUM-1061).
 *
 * `/auth/setup/start` and `/auth/password-reset/request` used to answer
 * `{ ok: true }` whatever the phone, so that the two doors could not be used
 * to sort a list of numbers into staff and strangers — and the page then put
 * the six-digit box in front of a person whose phone was never going to buzz.
 * The owner ruled that a person at the counter is told plainly why, on the
 * same step, and sees the code box only after a code was really sent.
 *
 * The price of that ruling — a caller can now learn whether a number has an
 * account — is paid with the limits, which are unchanged: every request is
 * counted per phone BEFORE it is answered (`limitPrincipal` in each route),
 * and the per-caller bucket fences the route as before. Each answer says no
 * more than the page needs: never a name, a role, a park or an email, and
 * nothing about a password beyond "already set up".
 *
 * A code is sent in exactly the cases it was sent before: setup for an
 * `invited` account; a reset for the one account `recoveryAccount` (in
 * routes/auth.ts) finds eligible — a confirmed phone, or an unconfirmed one
 * that SCRUM-1067's registered-phone recovery and the administrator recovery
 * accept. Every other case names itself here, in the words the page shows.
 */
export type CodeRequestRefusal =
  | 'no_account'
  | 'switched_off'
  | 'already_set_up'
  | 'not_set_up'
  | 'not_confirmed'
  | 'recovery_unavailable';

const CODE_REQUEST_REFUSALS: Record<CodeRequestRefusal, { status: number; code: string; message: string }> = {
  no_account: {
    status: 404,
    code: 'AUTH_NO_ACCOUNT',
    message: "We can't find an account for this number. Check the number, or ask your manager to add you.",
  },
  switched_off: {
    status: 403,
    code: 'AUTH_ACCOUNT_OFF',
    message: 'This account is switched off. Ask your manager.',
  },
  already_set_up: {
    status: 409,
    code: 'AUTH_ALREADY_SET_UP',
    message: 'This number already has an account. Go back and sign in with your password.',
  },
  not_set_up: {
    status: 409,
    code: 'AUTH_NOT_SET_UP',
    message: "This account isn't set up yet. Use “Set up your account” first.",
  },
  /**
   * An `active` account whose phone was never confirmed, and which neither of
   * the recoveries that confirm a phone with the reset code accepts (no active
   * staff record behind it, a role outside staff and branch manager, switched
   * off in the HR app). One answer for all of them: which of those it was is
   * not the caller's business, and the remedy is the same.
   */
  not_confirmed: {
    status: 409,
    code: 'AUTH_PHONE_NOT_CONFIRMED',
    message:
      "We can't text a code to this number yet because it hasn't been confirmed. Ask your manager to reset your password.",
  },
  /**
   * The number is the sign-in of more than one account, so public recovery
   * cannot tell which one is asking (`recoveryAccount`). Deliberately says
   * neither "more than one" nor where: only that a manager has to do it.
   */
  recovery_unavailable: {
    status: 409,
    code: 'AUTH_RESET_UNAVAILABLE',
    message: "We can't text a reset code to this number. Ask your manager to reset your password.",
  },
};

/**
 * The refusal for one of the cases above. Returned rather than thrown, as
 * `codeRefusalForUnknownPhone` is, so the caller's `throw` is what ends the
 * request and TypeScript can see that it does.
 */
export function codeRequestRefusal(why: CodeRequestRefusal): AppError {
  const { status, code, message } = CODE_REQUEST_REFUSALS[why];
  return new AppError(status, code, message);
}

/**
 * Why a set-up request sends no code: called only when the account is
 * missing or not `invited`, which is the one case setup sends a code in.
 * `active` is the only status besides those two that the check constraint
 * lets in, and an active account has been through setup.
 */
export function setupCodeRefusal(acc: Pick<typeof account.$inferSelect, 'status'> | null): CodeRequestRefusal {
  if (!acc) return 'no_account';
  return acc.status === 'inactive' ? 'switched_off' : 'already_set_up';
}

/**
 * The refusal when the account is right but the text message did not go out
 * (owner's ruling of 21 November 2026, SCRUM-1061). The same code the adapter
 * and `deliverCode` use for a provider failure — `SMS_DELIVERY_FAILED`, 502 —
 * in the page's own words. Nothing about the attempt, the minted row or the
 * adapter's retries changes; only what the person pressing "Send code" reads.
 * The adapter's own message ("Could not send the SMS…") and its provider
 * status stay in the log, never in the answer.
 */
export const codeNotSent = (): AppError =>
  new AppError(502, 'SMS_DELIVERY_FAILED', "We couldn't send the text message. Try again in a minute.");

/**
 * Mint and send in one step, for the two callers that hold no transaction:
 * `/auth/setup/start` and `/auth/password-reset/request`.
 *
 * Those two wait for the provider — up to about thirty-one seconds when
 * Twilio is degraded — and that is deliberate. They hold an HTTP request
 * open, not a transaction and not a pool connection (each statement returns
 * its connection before the send begins), and the person who just pressed
 * "Send code" is entitled to be told the code is not coming rather than left
 * watching a phone that will never buzz.
 *
 * A delivery that fails — the provider refused, timed out, or the adapter
 * threw anything at all — reaches the caller as `codeNotSent()`: one stable
 * refusal in the page's words, never a bare 500 (SCRUM-1061). The adapter has
 * already logged the provider's side against a phone hash; the line here
 * names the account and the adapter's own code, and never `err` itself
 * (undici hangs the request off it, and the request body is the code).
 */
export async function issueCode(
  db: Exec,
  sms: SmsSender,
  accountId: string,
  phone: string,
  purpose: CodePurpose,
  log?: FastifyBaseLogger,
): Promise<void> {
  // `sms` is passed to `mintCode` so a twilio_verify anchor row stores the
  // marker rather than a real code; `dispatchCode` then starts the Verify
  // challenge instead of sending. A failed mint is a database fault and
  // propagates as one; a failed dispatch is the refusal above.
  const pending = await mintCode(db, accountId, phone, purpose, sms);
  try {
    await dispatchCode(sms, pending);
  } catch (err) {
    log?.error(
      { accountId, purpose, reason: err instanceof AppError ? err.code : 'UNKNOWN' },
      'the verification code could not be delivered',
    );
    throw codeNotSent();
  }
}

/** A code that has been checked and not yet spent. Carries no secret. */
export interface VerifiedCode {
  id: string;
  /** The bucket this account's wrong guesses were counted in. */
  attemptKey: string;
}

/**
 * Check a single-use, time-limited code and count the guess when it is wrong.
 * Throws when invalid. Spending it is the caller's next step — `consumeCode`.
 *
 * A six-digit code is one in a million, which a script exhausts in minutes if
 * guesses are free. After `maxAttempts` wrong ones every outstanding code for
 * that account and purpose is invalidated (S2-01a), so the attacker has to go
 * back through the per-phone rate limit to get another.
 *
 * WHY THE CHECK AND THE CONSUME ARE TWO CALLS (SCRUM-296).
 *
 * Spending the code belongs in the same transaction as the thing it
 * authorises: a crash between them burns the code and leaves an invited member
 * of staff locked out holding nothing, and there is no second code without an
 * administrator. The bookkeeping here is the opposite — it has to survive that
 * transaction rolling back, because a counter a wrong guess can roll back is
 * not a counter, and guessing would cost nothing but time.
 *
 * So the two are separated in TIME rather than by handle. Everything here runs
 * on the pool with no transaction open at all, which is the part that matters:
 * counting the guess from inside the caller's transaction would mean a request
 * holding one connection and waiting for a second, and enough anonymous wrong
 * guesses arriving together would then hold every connection in the pool while
 * each waited for one that was never coming. Nothing else in this codebase
 * takes a second connection while holding one, and this endpoint — open, and
 * reachable by anyone with the phone number — is the last place to start.
 */
export async function verifyCode(
  db: Db,
  accountId: string,
  purpose: CodePurpose,
  code: string,
  maxAttempts = 5,
  /**
   * The active adapter and the phone the code went to, supplied by the two
   * `/complete` routes (SCRUM-455). When the adapter checks codes itself
   * (twilio_verify) the guess is put to Twilio instead of compared against a
   * stored hash, and the local row is only the anchor `consumeCode` will spend.
   * Absent — and on the console and twilio adapters — the local hash comparison
   * runs exactly as before.
   */
  external?: { sms: SmsSender; phone: string; requireBoundDestination?: boolean },
): Promise<VerifiedCode> {
  const attemptKey = `code:${accountId}:${purpose}`;
  /**
   * The account's own unconsumed codes, newest first. On the local path each is
   * checked in turn (SCRUM-347 — a salted hash is not a key, so the row is
   * verified against, not looked up by, the guess); on the Verify path the
   * newest is the anchor an `approved` verdict spends. Bounded by
   * `CODE_CANDIDATES` either way.
   */
  const candidates = await db
    .select()
    .from(verificationCode)
    .where(
      and(
        eq(verificationCode.accountId, accountId),
        eq(verificationCode.purpose, purpose),
        external ? sql`(${verificationCode.destinationDigest} = ${createHash('sha256').update(external.phone).digest('hex')}
          or (${!external.requireBoundDestination} and ${verificationCode.destinationDigest} is null))` : undefined,
        isNull(verificationCode.consumedAt),
      ),
    )
    .orderBy(desc(verificationCode.createdAt), desc(verificationCode.id))
    .limit(CODE_CANDIDATES);

  /**
   * A wrong guess, counted the same way for a local no-match and a Verify
   * `denied`. The window matches the code's own lifetime, so a fresh code
   * starts a fresh budget rather than inheriting the old one's; once the budget
   * is gone every outstanding code is invalidated, so an attacker has to go
   * back through the per-phone rate limit for another. Returns the refusal to
   * throw — as `codeRefusalForUnknownPhone` does — so the caller's `throw`
   * narrows the row type.
   */
  const countWrongGuess = async (): Promise<AppError> => {
    const { current } = await bumpWindow(db, attemptKey, CODE_TTL_MS);
    if (current >= maxAttempts) {
      await db
        .update(verificationCode)
        .set({ consumedAt: new Date() })
        .where(
          and(
            eq(verificationCode.accountId, accountId),
            eq(verificationCode.purpose, purpose),
            isNull(verificationCode.consumedAt),
          ),
        );
      return errors.badRequest('Too many wrong codes — request a new one');
    }
    return errors.badRequest('Invalid code');
  };

  if (external?.sms.checksCodes) {
    const checker = external.sms.checksCodes;
    /**
     * SCRUM-455 — Twilio owns the code, so a guess goes to Twilio, not to a
     * stored hash: the rows here hold only the marker (`EXTERNAL_CODE_MARKER`).
     *
     * THE LOCAL ANCHOR IS CONSULTED FIRST, before Twilio, and that ordering is
     * what keeps this path from re-opening the directory SCRUM-251 closed. With
     * no outstanding anchor — an unknown or already-completed account — or one
     * past its own expiry, the guess is refused the way a local no-match is:
     * "Invalid code", a counted guess, and NO call to Twilio. Only a live anchor
     * reaches `checkCode`.
     *
     * The reason the order matters is that a 404 from Verify (the session timed
     * out, a `start` failed, or the code was already approved) is a verdict
     * Twilio hands back for FREE and distinguishably. Consulted before the
     * anchor, an invited phone whose Verify session has gone would get a
     * costless, differently-worded answer ("Code expired") from an unknown one
     * ("Invalid code") — exactly the enumeration and the free, unbounded guess
     * SCRUM-251 exists to prevent, and here indefinitely, because the anchor's
     * own expiry was never consulted.
     *
     * With a live anchor, only `approved` lets the code through, spending that
     * anchor for `consumeCode` exactly as a matched local row would. Both other
     * verdicts are a wrong-or-gone code counted as one guess: `denied` plainly,
     * and `expired` too — with a live anchor a 404 is still reachable for the
     * ten minutes after a failed `start`, so honouring it would leave that guess
     * free and distinguishable again. The honest-but-late user then sees
     * "Invalid code" rather than "Code expired", which is the price of having no
     * local hash to prove the late code was right.
     *
     * Single use holds regardless: `consumeCode` spends the anchor in the
     * caller's transaction, so a replay finds `candidates` empty and is refused
     * here — before Twilio is even asked.
     */
    const anchor = candidates[0];
    if (!anchor || anchor.expiresAt < new Date()) throw await countWrongGuess();
    const verdict = await checker.checkCode(external.phone, code);
    if (verdict === 'approved') return { id: anchor.id, attemptKey };
    throw await countWrongGuess();
  }

  let row: (typeof candidates)[number] | undefined;
  for (const candidate of candidates) {
    if (await codeMatches(candidate.codeHash, code)) {
      row = candidate;
      break;
    }
  }
  if (!row) throw await countWrongGuess();
  if (row.expiresAt < new Date()) throw errors.badRequest('Code expired — request a new one');
  return { id: row.id, attemptKey };
}

/**
 * The refusal a code check gives when there is no account behind the phone
 * (SCRUM-251).
 *
 * `/auth/setup/complete` answered "No pending setup for this phone", which is
 * a different sentence from "Invalid code" and therefore a directory: a
 * stranger with a list of numbers learned which of them belong to staff who
 * have been invited and not yet started, and learned it without a code and
 * without a cost. This gives the same two sentences a wrong code gives, in the
 * same order, and spends a guess from a window of the same length — keyed on
 * the phone, because there is no account id to key on.
 *
 * It RETURNS the error rather than throwing it, so the caller's `throw` is
 * what ends the request and TypeScript can see that it does.
 */
export async function codeRefusalForUnknownPhone(
  db: Db,
  phone: string,
  purpose: CodePurpose,
  maxAttempts = 5,
): Promise<AppError> {
  const { current } = await bumpWindow(db, `code:phone:${phone}:${purpose}`, CODE_TTL_MS);
  // The same threshold and the same words as `verifyCode`. There is no
  // outstanding code to invalidate here, which is the only thing that differs
  // and the one thing the caller cannot see.
  if (current >= maxAttempts) return errors.badRequest('Too many wrong codes — request a new one');
  return errors.badRequest('Invalid code');
}

/**
 * Spend a code `verifyCode` accepted, inside the transaction that does what it
 * authorised.
 *
 * Conditional on the row still being unspent, and refused when it is not, so
 * two requests carrying the same code cannot both be served: the second waits
 * on the row and finds it taken. It is answered the same way a wrong code is,
 * because which of the two it was is not the caller's business.
 */
export async function consumeCode(exec: Exec, verified: VerifiedCode): Promise<void> {
  const [spent] = await exec
    .update(verificationCode)
    .set({ consumedAt: new Date() })
    .where(and(eq(verificationCode.id, verified.id), isNull(verificationCode.consumedAt)))
    .returning({ id: verificationCode.id });
  if (!spent) throw errors.badRequest('Invalid code');
  // A code spent for real leaves the next one a fresh budget of guesses.
  await throttleClear(exec, [verified.attemptKey]);
}

// --- Accounts & sessions ----------------------------------------------------

/**
 * Look an account up by phone. `operatorId` scopes the search: phone is
 * unique per operator, not globally, so an unscoped lookup could return
 * another tenant's account (S2-01a). It stays optional because sign-in
 * itself has no operator yet — a single-operator deployment today, and the
 * route that needs scoping passes it.
 */
export async function findAccountByPhone(db: Db, rawPhone: string, operatorId?: string) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw errors.badRequest('Invalid phone number');
  const where = operatorId
    ? and(eq(account.phone, phone), eq(account.operatorId, operatorId))
    : eq(account.phone, phone);
  const rows = await db.select().from(account).where(where).limit(1);
  return { phone, account: rows[0] ?? null };
}

export interface SignInResult {
  token: string;
  accountId: string;
  mustChangePassword: boolean;
}

/**
 * A refused sign-in, and the moment a bucket closed behind it (S2-03).
 *
 * Both are written on the pool: there is no transaction to belong to, and the
 * record of an attempt has to outlive the attempt whatever happens to it. The
 * phone is stored as its hash — enough to see that the same number failed
 * five times, useless to anyone reading the table for numbers.
 *
 * The whole thing is swallowed on error, deliberately: a refusal that cannot
 * be written down is still a refusal, and turning a 401 into a 500 would tell
 * the person guessing that they had found something.
 */
async function recordSignInFailure(
  db: Db,
  opts: {
    phone: string;
    reason: string;
    accountId?: string | null;
    operatorId?: string | null;
    requestId?: string;
    lockedBuckets?: string[];
    cooldownSeconds?: number;
  },
): Promise<void> {
  const entry = {
    actorAccountId: opts.accountId ?? null,
    operatorId: opts.operatorId ?? null,
    entityType: 'account',
    // No account means no id; the hash is the only stable handle there is.
    entityId: opts.accountId ?? phoneHash(opts.phone),
    requestId: opts.requestId,
  };
  try {
    await audit.record(db, {
      ...entry,
      action: 'auth.sign_in_failed',
      after: { reason: opts.reason, phoneHash: phoneHash(opts.phone) },
    });
    for (const bucket of opts.lockedBuckets ?? []) {
      await audit.record(db, {
        ...entry,
        action: 'auth.locked_out',
        // The bucket's kind, not its key: the key holds a phone number or an
        // address, and neither belongs in a row an admin console renders.
        after: { bucket: bucket.split(':')[0], cooldownSeconds: opts.cooldownSeconds },
      });
    }
  } catch (err) {
    // Same rule as the denial rows in the error handler. No request logger
    // reaches this far, so it goes out the way the pool's own errors do.
    console.error(
      JSON.stringify({
        level: 'error',
        msg: 'sign-in failure audit could not be written',
        code: (err as { code?: string }).code,
      }),
    );
  }
}

/**
 * Has this operator been retired (SCRUM-253)?
 *
 * `archived_at` on the operator was written by the platform admin who closed
 * it and then read by nothing on the hot path: sign-in went on working, and
 * so did every session already open. A tenant that has been retired has to
 * stop being able to trade, and the first door is this one.
 */
async function operatorArchived(db: Db, operatorId: string): Promise<boolean> {
  const [row] = await db
    .select({ archivedAt: operator.archivedAt })
    .from(operator)
    .where(eq(operator.id, operatorId))
    .limit(1);
  return Boolean(row?.archivedAt);
}

/** The operator an account belongs to — the audit row's tenancy. */
async function operatorOfAccount(db: Db, accountId: string): Promise<string | null> {
  const [row] = await db
    .select({ operatorId: account.operatorId })
    .from(account)
    .where(eq(account.id, accountId))
    .limit(1);
  return row?.operatorId ?? null;
}

/**
 * WHERE A NEW SESSION IS SEATED (SCRUM-263).
 *
 * Sign-in used to take `select … from branch where operator_id = … limit 1` —
 * no ordering, and no regard for where the account works — so every session in
 * the operator started at whichever branch the database happened to hand back
 * first. With one branch that was right by accident. With two, the manager of
 * Robinson Chalong signed in at Central Floresta, where she holds nothing, and
 * every route that falls back to the session's branch refused her until she
 * switched by hand.
 *
 * The seat is computed from grants, like every other branch question here:
 *
 *   - somebody who reaches the whole operator is seated at its first live
 *     branch, as before — every branch is theirs and one has to be first. The
 *     ordering is new, so that "first" is the same branch on every sign-in
 *     rather than whatever the heap returned this time.
 *   - anyone else is seated at their employee record's branch when they hold
 *     something there, because that is where they turn up for work, and
 *     otherwise at the first live branch their grants do cover.
 *   - a department grant seats too (SCRUM-592, `seatReach`): at its branch, or
 *     — for a branchless department — as an operator-wide grant would, when
 *     nothing names a live branch.
 *   - an account whose grants reach no live branch is refused, with the reason.
 *     Seating it anyway would be a session that cannot act at the branch it is
 *     sitting at — the lockout above, wearing a 200.
 */
export type Seat =
  /** Sit here. Null only when an operator-wide account's operator has no live branch. */
  | { kind: 'seat'; branchId: string | null }
  /** Grants cover no live branch of this operator. */
  | { kind: 'no_reach' };

export async function seatBranch(
  db: Db,
  acc: { id: string; operatorId: string; employeeId: string | null },
): Promise<Seat> {
  const live = await db
    .select({ id: branch.id })
    .from(branch)
    .where(and(eq(branch.operatorId, acc.operatorId), isNull(branch.archivedAt)))
    .orderBy(asc(branch.createdAt), asc(branch.id));

  // SCRUM-592: the seat counts department grants (`seatReach`); what the
  // session may then do is still `grantCovers`, untouched.
  const grants = await resolveEffectivePermissions(db, acc.id);
  // HR provisions the app tile across the operator. A till employee should
  // still start the shift where their POS role is assigned (SCRUM-1140).
  const hasScopedPos = grants.some((g) => g.scopeType !== 'operator' && g.permission.startsWith('pos:'));
  const workGrants = hasScopedPos
    ? grants.filter((g) => !(g.permission === 'app:oto_app:access' && g.scopeType === 'operator' &&
        (g.scopeId === null || g.scopeId === acc.operatorId)))
    : grants;
  const reach = await seatReach(db, workGrants, acc.operatorId);
  if (reach.kind === 'operator') return { kind: 'seat', branchId: live[0]?.id ?? null };

  const mine = live.filter((b) => reachCovers(reach, b.id));
  // If the only remaining workplace has closed, the HR tile still opens.
  if (mine.length === 0 && workGrants.length < grants.length) {
    return { kind: 'seat', branchId: live[0]?.id ?? null };
  }
  if (mine.length === 0) return { kind: 'no_reach' };

  const [emp] = acc.employeeId
    ? await db
        .select({ branchId: employee.branchId })
        .from(employee)
        .where(eq(employee.id, acc.employeeId))
        .limit(1)
    : [];
  const worksAt = emp?.branchId ?? null;
  const atWork = worksAt !== null && mine.some((b) => b.id === worksAt);
  return { kind: 'seat', branchId: atWork ? worksAt : mine[0]!.id };
}

/** The audit reason for an account refused for its status rather than its password. */
const STATUS_REASON: Record<string, string> = {
  invited: 'setup_required',
  inactive: 'account_inactive',
};

/**
 * WHAT A REFUSAL COSTS WHEN THERE IS NOTHING TO VERIFY (SCRUM-325).
 *
 * A hash nobody's password can match, minted with the parameters every stored
 * password hash is written with — `setPassword`, the account routes and the
 * seed all call `hash()` with no options, so the defaults ARE the production
 * parameters, and taking the same default here is what makes the work the same
 * work (argon2id, m=19456, t=2, p=1 today; change them in one place and this
 * follows). The input is random and thrown away: nothing can ever verify
 * against it, which is the point — the answer is known before the work starts,
 * so only the work matters.
 *
 * Minted ONCE, at module load, and deliberately not per request: a fresh
 * `hash()` on each refusal would cost a hash on top of a verify and make the
 * refusals SLOWER than the thing they are imitating, which is the same leak
 * pointing the other way.
 */
const DUMMY_VERIFY_HASH: Promise<string> = hash(randomBytes(32).toString('base64'));
// Nothing awaits this until the first refusal that needs it, and a promise
// that rejects unobserved takes the process down with it. This marks it
// observed; `equalizeVerifyCost` awaits the same promise and swallows it there.
void DUMMY_VERIFY_HASH.catch(() => {});

/**
 * Spend one argon2 verification on a password that cannot be right, so that a
 * refusal which never reached the real one costs the same.
 *
 * The result is discarded — it can only ever be false — and a failure to
 * compute it is swallowed: this is a stopwatch's worth of work and never a
 * credential, and turning a refusal into a 500 because the dummy hash could
 * not be minted would be a louder signal than the one being closed.
 *
 * Both password screens leave by it: `signIn` (SCRUM-325) and `unlockSession`
 * (SCRUM-348), each on the refusal paths where no real verification was
 * spent — an unknown phone, a status refused before the check, an account
 * with no stored hash. So does a manager's approval of a credit voucher on
 * the same till (SCRUM-482, `services/voucher-credit-approval.ts`).
 */
export async function equalizeVerifyCost(password: string): Promise<void> {
  try {
    await verify(await DUMMY_VERIFY_HASH, password);
  } catch {
    // Deliberately nothing: the answer was known before the call, and a dummy
    // hash that would not mint must not turn a 401 into a 500.
  }
}

/**
 * Keep the app password a first sign-in just proved (SCRUM-795): its argon2
 * hash becomes the account's own, and the row that says so is written beside
 * it — ids only, never the password or either hash.
 *
 * Guarded on the hash still being empty. When it is not, a password was set
 * since this sign-in read the account: either a second first sign-in racing
 * this one (the same password, which then verifies against what it wrote) or a
 * reset to a different password, which the app's hash must not open — the
 * sign-in is then refused like a wrong password, and the transaction with it.
 */
async function adoptOtoAppPassword(
  tx: Exec,
  opts: {
    accountId: string;
    operatorId: string;
    password: string;
    passwordHash: string;
    externalUserId: string;
    requestId?: string;
  },
): Promise<void> {
  const [adopted] = await tx
    .update(account)
    .set({ passwordHash: opts.passwordHash })
    .where(and(eq(account.id, opts.accountId), isNull(account.passwordHash)))
    .returning({ id: account.id });
  if (adopted) {
    await audit.record(tx, {
      actorAccountId: opts.accountId,
      operatorId: opts.operatorId,
      action: 'account.password_adopted',
      entityType: 'account',
      entityId: opts.accountId,
      after: { app: 'oto_app', externalUserId: opts.externalUserId },
      requestId: opts.requestId,
    });
    return;
  }
  const [now] = await tx
    .select({ passwordHash: account.passwordHash })
    .from(account)
    .where(eq(account.id, opts.accountId))
    .limit(1);
  if (!now?.passwordHash || !(await verify(now.passwordHash, opts.password))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Phone or password is incorrect');
  }
}

/**
 * ONE ANSWER FOR EVERY REFUSED SIGN-IN (SCRUM-251).
 *
 * An `invited` account was answered 403 `SETUP_REQUIRED` and a deactivated one
 * 403 `ACCOUNT_INACTIVE`, each with a sentence of its own. That made this
 * endpoint a staff directory: anybody with a list of Thai mobile numbers could
 * sort them into "works here", "starts next week" and "was let go" without
 * knowing a single password. Neither branch counted a failure either — the
 * comment here said throttling them would lock out a colleague who finished
 * their setup late — so the sorting was free and there was no rate at which it
 * stopped.
 *
 * Every phone whose password does not let it in now gets the same 401
 * `INVALID_CREDENTIALS` with the same message, and every one of those attempts
 * counts in the same per-phone and per-IP buckets.
 *
 * The two people who used to be told something are told it where knowing costs
 * nothing:
 *   - the invited member of staff taps "First shift? Set up account" and the
 *     code goes to THEIR phone. That path has its own bucket
 *     (`rl:setup:<phone>`), so a locked sign-in does not close it, and
 *     finishing setup clears the sign-in lock — see `/auth/setup/complete`;
 *   - the deactivated one is told by the manager who deactivated them. The
 *     Login Users panel shows the status and the refusals; the sign-in screen
 *     is not the place to publish it.
 *
 * Which refusal it was stays readable on OUR side: one log line and one audit
 * row per attempt, carrying `no_account`, `setup_required`, `account_inactive`
 * or `bad_password`, so somebody locked out for a fortnight is still
 * diagnosable from the trail.
 *
 * SCRUM-325 — and in the same TIME. Identical bytes still sorted a list of
 * numbers if one class came back sooner, and one did: argon2 is deliberately
 * expensive and ran only for an active account, so every refusal that skipped
 * it was answered milliseconds early. Each of those paths now spends the same
 * verification against a dummy hash on its way out through `fail`.
 */
export async function signIn(
  db: Db,
  opts: {
    phone: string;
    password: string;
    ip: string;
    ttlHours: number;
    maxFailures: number;
    previousLockedSessionId?: string;
    /**
     * The ceiling on the ADDRESS half of the throttle (SCRUM-376), sized for
     * an address the whole estate shares. See `AUTH_MAX_FAILURES_PER_ADDRESS`
     * in env.ts and the comment on the two `throttleFail` calls below.
     */
    maxFailuresPerAddress: number;
    cooldownSeconds: number;
    requestId?: string;
    /** Scopes the phone lookup when the caller knows the tenant. */
    operatorId?: string;
    /** Request logger: where the reason a sign-in was refused stays readable. */
    log?: FastifyBaseLogger;
  },
): Promise<SignInResult> {
  const { phone, account: acc } = await findAccountByPhone(db, opts.phone, opts.operatorId);
  // Per phone at the configured limit; per address at its own, much higher
  // ceiling — see the two `throttleFail` calls in `fail` below.
  await throttleCheck(db, [`phone:${phone}`, `ip:${opts.ip}`]);

  /**
   * The reason, where only we can read it: the answer is byte-identical for
   * every class of phone, so the log line is the one place a manager's "she
   * says it just says wrong password" can be traced. The number is hashed —
   * the same hash the audit row carries — because a log stream is not a place
   * to keep customers' and staff's phone numbers.
   */
  const logRefusal = (reason: string): void => {
    opts.log?.warn(
      {
        reason,
        phoneHash: phoneHash(phone),
        accountId: acc?.id ?? null,
        reqId: opts.requestId,
      },
      'sign-in refused',
    );
  };

  const refuse = async (reason: string): Promise<void> => {
    logRefusal(reason);
    await recordSignInFailure(db, {
      phone,
      reason,
      accountId: acc?.id,
      operatorId: acc?.operatorId,
      requestId: opts.requestId,
    });
  };

  /**
   * Whether the supplied password has already been through argon2 against a
   * real stored hash (SCRUM-325). Set on the one path that does it; `fail`
   * charges every path that does not, so a refusal added above this line in
   * future is equalised by default rather than by somebody remembering to.
   */
  let verifySpent = false;
  /**
   * The same, for the OTO App's scrypt check (SCRUM-795): spent on the one
   * path that adopts an app password, and charged by `fail` to every other
   * refusal. A first sign-in on an account with no platform password yet is
   * checked against the app's hash, and scrypt costs several argon2
   * verifications; without this, a wrong password on such an account would
   * answer measurably later than on any other, and a stopwatch would sort
   * phone numbers into "staff who have not signed in on the launcher yet" —
   * the directory SCRUM-251 and SCRUM-325 closed. Every refusal therefore
   * costs one argon2 verification and one scrypt check, whichever was real.
   */
  let appCompareSpent = false;

  const fail = async (reason: string): Promise<never> => {
    // The work this refusal skipped, paid here. Before the counters and the
    // audit rows, because those are the same on every path and this is not.
    if (!verifySpent) await equalizeVerifyCost(opts.password);
    if (!appCompareSpent) await equalizeOtoAppCompareCost(opts.password);
    /**
     * TWO BUCKETS, AND ONLY ONE OF THEM NAMES A PERSON (SCRUM-376).
     *
     * `phone:<phone>` is the bucket with the security value and it is
     * untouched: five wrong passwords on one number and that number waits out
     * the cooldown, which is what stops somebody working through a password
     * list against a member of staff.
     *
     * `ip:<addr>` used to be the same count times four, on the reading that a
     * handful of tills share one mall address. The measurement on 23 Sep 2026
     * (docs/qa/TRUST_PROXY_REWRITE_MEASUREMENT_2026-09-23.md) found the
     * sharing is estate-wide, not park-wide: every till, the Console and the
     * launcher sign in through their own site's `/api/*` rewrite, and the api
     * sees Render's shared regional proxy fleet as the caller. Twenty mistyped
     * passwords anywhere therefore locked EVERY till, the Console and the
     * launcher out of signing in for five minutes — a worse outage than the
     * thing the bucket prevents, and one a park cannot trade through.
     *
     * So the address keeps a ceiling and gets its own number, sized for an
     * address that many callers share. It is a ceiling on absurdity rather
     * than a guess-count: nothing an attacker does to one account can reach it
     * before the per-phone bucket has closed five times over.
     */
    const lockedBuckets = [
      ...(await throttleFail(db, [`phone:${phone}`], opts.maxFailures, opts.cooldownSeconds)),
      ...(await throttleFail(
        db,
        [`ip:${opts.ip}`],
        opts.maxFailuresPerAddress,
        opts.cooldownSeconds,
      )),
    ];
    logRefusal(reason);
    await recordSignInFailure(db, {
      phone,
      reason,
      accountId: acc?.id,
      operatorId: acc?.operatorId,
      requestId: opts.requestId,
      lockedBuckets,
      cooldownSeconds: opts.cooldownSeconds,
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Phone or password is incorrect');
  };

  if (!acc) await fail('no_account');
  /**
   * SCRUM-253 — an account of a RETIRED operator is refused before its own
   * status is even looked at.
   *
   * Archiving an operator is how a tenant is closed, and until now it closed
   * nothing: every account of that operator went on signing in, and every one
   * of those sessions went on trading. Refused through `fail` like every other
   * class of refused sign-in (SCRUM-251), so the answer is the same 401 with
   * the same sentence a wrong password gets and the attempt costs a guess —
   * "this number belongs to a park that has been closed" is exactly the kind
   * of thing the one-answer rule exists to stop this endpoint publishing.
   * `operator_archived` goes on the log line and the audit denial row, which
   * is where the person who cannot sign in gets diagnosed.
   */
  if (await operatorArchived(db, acc!.operatorId)) {
    await fail('operator_archived');
  }
  /**
   * Anything but `active` is refused exactly as a wrong password is — the same
   * answer, and the same guess spent. `!== 'active'` rather than the two
   * statuses by name, so a status added later is refused rather than admitted
   * by omission; the reason keeps its own name in the trail.
   *
   * The password is not verified against THIS account, because there is
   * nothing it could unlock — but it is verified, against the dummy hash, on
   * the way out through `fail` (SCRUM-325), so the refusal costs what a wrong
   * password on an active account costs. Skipping argon2 altogether used to
   * answer this class about fifteen milliseconds early, which is the same
   * directory the identical body refuses to publish, read with a stopwatch.
   */
  if (acc!.status !== 'active') {
    await fail(STATUS_REASON[acc!.status] ?? `status_${acc!.status}`);
  }
  // A row with no hash at all has nothing to verify against either, so it goes
  // out through `fail` like the refusals above and is charged there.
  verifySpent = Boolean(acc!.passwordHash);
  /**
   * SCRUM-795 — THE FIRST SIGN-IN OF AN ACCOUNT MADE FOR AN OTO APP USER.
   *
   * `packages/db/src/otoapp-staff-accounts.ts` gives the app's staff an
   * account with no platform password, so that they sign in on the launcher
   * with the app password they already have. Here, and only for an account
   * with no hash of its own and an exact link to an active app user, the
   * typed password is checked against the app's hash with the app's own rule
   * (`compareOtoAppPassword`); a match is adopted — an argon2 hash of it,
   * written in the sign-in's own transaction below — and from then on this
   * account is verified against that hash alone, like every other.
   *
   * A wrong password here is a wrong password: the same `fail`, the same 401
   * and the same two buckets. An account that holds a platform password
   * never reaches the app's hash, and the app's hash is never copied.
   *
   * A password the app still wants changed (an administrator's temporary one)
   * is adopted like any other, and the change is not lost: the script carries
   * the app user's `must_change_password` onto the account, so this sign-in
   * answers `mustChangePassword: true`, `requireAuth` holds every business
   * route until `/auth/change-password`, and that route takes the adopted
   * hash as the current password.
   */
  let adoption: { passwordHash: string; externalUserId: string } | null = null;
  if (acc!.passwordHash) {
    if (!(await verify(acc!.passwordHash, opts.password))) await fail('bad_password');
  } else {
    const app = await otoAppPasswordForAdoption(db, acc!.id);
    if (!app) await fail('bad_password');
    appCompareSpent = true;
    if (!(await compareOtoAppPassword(opts.password, app!.hash))) await fail('bad_password');
    adoption = { passwordHash: await hash(opts.password), externalUserId: app!.userId };
  }

  await throttleClear(db, [`phone:${phone}`, `ip:${opts.ip}`]);

  const seat = await seatBranch(db, acc!);
  if (seat.kind === 'no_reach') {
    await refuse('no_branch_access');
    throw new AppError(
      403,
      'NO_BRANCH_ACCESS',
      'This account has no access at any branch yet — a manager needs to give it a role at the branch you work at.',
    );
  }

  const token = newSessionToken();
  const sessionId = newId();
  /**
   * SCRUM-284 — the session and the record of it, together.
   *
   * Everything above is a refusal path and stays on the pool, deliberately: a
   * refused attempt has to outlive the request that was refused, and the
   * throttle counters behind it must not be rolled back by a later failure —
   * that would hand an attacker their five guesses back. What goes in the
   * transaction is the success: the row that lets somebody work, and the row
   * that says they were let in. A crash between them left a live session
   * nothing in the trail accounts for.
   */
  await withTx(
    db,
    { requestId: opts.requestId, actorAccountId: acc!.id, operatorId: acc!.operatorId },
    'auth.sign_in',
    async (tx) => {
      if (adoption) {
        await adoptOtoAppPassword(tx, {
          accountId: acc!.id,
          operatorId: acc!.operatorId,
          password: opts.password,
          ...adoption,
          requestId: opts.requestId,
        });
      }
      await tx.insert(sessionTable).values({
        id: sessionId,
        accountId: acc!.id,
        tokenHash: hashToken(token),
        previousLockedSessionId: opts.previousLockedSessionId,
        branchId: seat.branchId,
        expiresAt: new Date(Date.now() + opts.ttlHours * 3600_000),
      });
      await audit.record(tx, {
        actorAccountId: acc!.id,
        operatorId: acc!.operatorId,
        action: 'auth.sign_in',
        entityType: 'session',
        entityId: sessionId,
        requestId: opts.requestId,
      });
    },
  );
  return { token, accountId: acc!.id, mustChangePassword: acc!.mustChangePassword };
}

/**
 * End one session. The row is revoked rather than deleted (S2-01a) so that
 * "who ended this session, when and why" survives for audit; `loadAuth`
 * refuses a revoked session exactly as it refuses an expired one.
 */
export async function signOut(db: Db, sessionId: string, actorAccountId: string, requestId?: string): Promise<void> {
  const operatorId = await operatorOfAccount(db, actorAccountId);
  /**
   * SCRUM-284 — three writes, one transaction.
   *
   * The session, the shift token it minted and the record of the sign-out are
   * one act. On the pool they were three, and the middle one is the dangerous
   * place to stop: a session revoked with its shift token still live is a
   * credential that unlocks the till the person just walked away from, on a
   * box that will not hear about it for hours.
   */
  await withTx(
    db,
    { requestId, actorAccountId, operatorId },
    'auth.sign_out',
    async (tx) => {
      await tx
        .update(sessionTable)
        .set({ revokedAt: new Date(), revokedReason: 'sign_out', operatorOverride: null })
        .where(and(eq(sessionTable.id, sessionId), isNull(sessionTable.revokedAt)));
      /**
       * And the shift token minted from it (S2-06).
       *
       * Signing out has to end the offline credential too, or a person who
       * handed the till over would leave behind a token that unlocks it — on a
       * box that may not hear about the sign-out for hours. The jti joins the
       * deny-list every box pulls, and until that pull the token's own expiry
       * is the bound.
       */
      await revokeStaffTokens(tx, { sessionId }, 'sign_out', actorAccountId);
      // SCRUM-648: the actor's sign-out ends every view-as window opened from this
      // session, and a window's own sign-out ends the window.
      await endImpersonationsForSession(tx, sessionId, actorAccountId, requestId);
      await audit.record(tx, {
        actorAccountId,
        // Sprint 1 left this null, so a sign-out was the one access event that
        // fell outside its own tenant's audit read. The operator is a property
        // of the account, not of the request, so it is read back rather than
        // passed.
        operatorId,
        action: 'auth.sign_out',
        entityType: 'session',
        entityId: sessionId,
        requestId,
      });
    },
  );
}

/** Revoke every live session an account holds. Returns how many were ended. */
export async function invalidateAllSessions(
  db: Exec,
  accountId: string,
  reason = 'invalidated',
): Promise<number> {
  const ended = await db
    .update(sessionTable)
    .set({ revokedAt: new Date(), revokedReason: reason, operatorOverride: null })
    .where(and(eq(sessionTable.accountId, accountId), isNull(sessionTable.revokedAt)))
    .returning({ id: sessionTable.id });
  /**
   * Every shift token this account holds goes with them (S2-06).
   *
   * This is the path a password reset and a deactivation take, and it is the
   * one that has to reach a box: ending the cloud sessions of somebody who has
   * been let go, and leaving a token that unlocks a till they can still walk
   * up to, would be the more dangerous half left undone.
   */
  await revokeStaffTokens(db, { accountId }, 'account_revoked');
  return ended.length;
}

/** Lock a session on POS inactivity: it survives, but may do no business. */
export async function lockSession(
  db: Db,
  sessionId: string,
  actorAccountId: string,
  requestId?: string,
): Promise<void> {
  const operatorId = await operatorOfAccount(db, actorAccountId);
  // SCRUM-284 — locked and recorded as locked, or neither.
  await withTx(db, { requestId, actorAccountId, operatorId }, 'session.lock', async (tx) => {
    await tx
      .update(sessionTable)
      .set({ lockedAt: new Date() })
      .where(and(eq(sessionTable.id, sessionId), isNull(sessionTable.lockedAt)));
    await audit.record(tx, {
      actorAccountId,
      operatorId,
      action: 'session.lock',
      entityType: 'session',
      entityId: sessionId,
      requestId,
    });
  });
}

/**
 * Unlock by re-entering the password on the SAME session. Throttled per
 * session and per account so an unattended locked till cannot be guessed at;
 * a wrong password never reveals whether the session or the account is at
 * fault — nor, since SCRUM-348, does the time it takes to say so.
 */
export async function unlockSession(
  db: Db,
  opts: {
    sessionId: string;
    accountId: string;
    password: string;
    ip: string;
    maxFailures: number;
    cooldownSeconds: number;
    requestId?: string;
  },
): Promise<void> {
  const keys = [`unlock:${opts.sessionId}`, `unlock-account:${opts.accountId}`];
  await throttleCheck(db, keys);

  const [acc] = await db.select().from(account).where(eq(account.id, opts.accountId)).limit(1);
  /**
   * Whether the supplied password has been through argon2 against a real
   * stored hash (SCRUM-348). It has not when the session's account row has
   * gone or carries no password: there is nothing to verify against, and the
   * two states are guarded by this one condition.
   */
  const verifySpent = Boolean(acc?.passwordHash);
  const ok = verifySpent && (await verify(acc!.passwordHash!, opts.password));
  if (!ok) {
    // The work this refusal skipped, paid here — the same dummy verification
    // every refused sign-in leaves by (SCRUM-325), so a till refused because
    // its account has no password answers no sooner than one refused for a
    // wrong password. Before the counters and the audit rows, because those
    // are the same on both paths and this is what was not.
    if (!verifySpent) await equalizeVerifyCost(opts.password);
    const lockedBuckets = await throttleFail(db, keys, opts.maxFailures, opts.cooldownSeconds);
    await audit.record(db, {
      actorAccountId: opts.accountId,
      operatorId: acc?.operatorId,
      action: 'session.unlock_failed',
      entityType: 'session',
      entityId: opts.sessionId,
      requestId: opts.requestId,
    });
    for (const bucket of lockedBuckets) {
      await audit.record(db, {
        actorAccountId: opts.accountId,
        operatorId: acc?.operatorId,
        action: 'auth.locked_out',
        entityType: 'session',
        entityId: opts.sessionId,
        after: { bucket: bucket.split(':')[0], cooldownSeconds: opts.cooldownSeconds },
        requestId: opts.requestId,
      });
    }
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Password is incorrect');
  }

  /**
   * SCRUM-284 — clearing the throttle, opening the till and recording it are
   * one act.
   *
   * The refusal path above stays on the pool for the reason sign-in's does:
   * the counters it bumps are what a rollback must never give back. Here the
   * opposite holds — a till that came unlocked with the failure count still
   * standing, or with nothing in the trail saying who opened it, is a half
   * that should not exist on its own.
   */
  await withTx(
    db,
    { requestId: opts.requestId, actorAccountId: opts.accountId, operatorId: acc!.operatorId },
    'session.unlock',
    async (tx) => {
      await throttleClear(tx, keys);
      await tx
        .update(sessionTable)
        .set({ lockedAt: null, lastSeenAt: new Date() })
        .where(eq(sessionTable.id, opts.sessionId));
      await audit.record(tx, {
        actorAccountId: opts.accountId,
        operatorId: acc!.operatorId,
        action: 'session.unlock',
        entityType: 'session',
        entityId: opts.sessionId,
        requestId: opts.requestId,
      });
    },
  );
}

/**
 * Write a new password hash. Takes an `Exec` (SCRUM-296) so it can be the same
 * transaction as the code that authorised it, the status change that completes
 * a setup, and the sessions a reset ends — none of which is safe to have
 * happen without the others.
 */
export async function setPassword(db: Exec, accountId: string, password: string): Promise<void> {
  if (password.length < 8) throw errors.badRequest('Password must be at least 8 characters');
  await db
    .update(account)
    .set({ passwordHash: await hash(password), mustChangePassword: false })
    .where(eq(account.id, accountId));
}
