import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { account, appIdentity, employee, role, roleAssignment, rolePermission, station } from '@oto/db';
import type { App } from '../app';
import { AppError, errors } from '../lib/errors';
import { BENEFIT_QR_NOT_A_SIGN_IN, hasBenefitCredentialHeader, normalizePhone } from '@oto/shared';
import { clearSessionCookie, setSessionCookie, SESSION_COOKIE } from '../plugins/session';
import { runWithAuditContext } from '../services/audit-context';
import {
  codeRefusalForUnknownPhone,
  codeRequestRefusal,
  setupCodeRefusal,
  type CodeRequestRefusal,
  consumeCode,
  mintCode,
  deliverCode,
  verifyCode,
  findAccountByPhone,
  invalidateAllSessions,
  issueCode,
  lockSession,
  setPassword,
  signIn,
  signOut,
  throttleClear,
  unlockSession,
} from '../services/auth';
import {
  appAccessPermission,
  exchangeHandoff,
  handoffConfig,
  HandoffRejected,
  HANDOFF_APPS,
  issueHandoffAudited,
  type HandoffConfig,
} from '../services/handoff';
import { isActiveRecoveryStaff, recordLinkedPhoneProof } from '../services/oto-app-users';
import { holdsAtOwnDepartment } from '../services/access-control';
import { audit } from '../services/audit';
import { opCtx, withTx, type Exec } from '../services/tx';
import { limitPrincipal } from '../services/throttle';
import { ipLimited } from '../plugins/rate-limit';
import { verify } from '@node-rs/argon2';
import { boxStoreFor } from '../lib/box-store';
import { bannerNamesOf } from '../services/impersonation';
import { managerForStation } from '../services/station-session';

const PhoneSchema = z.string().min(6).max(32);

const HandoffExchangeBaseSchema = z.object({
  accountId: z.string().uuid(),
  mustChangePassword: z.boolean(),
  sessionLocked: z.boolean(),
  /**
   * SCRUM-648: present only when this sign-on is a view-as window opened from
   * the Console. The app shows the banner from it for the whole window, and
   * may refuse routes it will not open to somebody else's hands.
   */
  impersonation: z.object({
    id: z.string().uuid(), actorAccountId: z.string().uuid(), subjectAccountId: z.string().uuid(),
    targetApp: z.enum(HANDOFF_APPS), mode: z.enum(['read_only', 'write_allowed']), expiresAt: z.string().datetime(),
    /** For the app's banner: the two people's names as the suite shows staff. */
    actorName: z.string().nullable(), subjectName: z.string().nullable(),
  }).strict().optional(),
});
/**
 * No `booth` branch: the Lucky Wheel takes no sign-on since SCRUM-694, and a
 * booth token is refused at the exchange (`RETIRED_HANDOFF_AUDIENCES`), so
 * the answer never names it.
 */
const HandoffExchangeResponseSchema = z.union([
  HandoffExchangeBaseSchema.extend({
    audience: z.literal('oto_app'),
    otoApp: z.object({
      platformRolesEnabled: z.literal(true), userId: z.string().min(1),
      operatorId: z.string().uuid(), tenantId: z.string().uuid(),
      role: z.enum(['admin', 'manager', 'staff']),
      permissions: z.object({ 'hr:salary:view': z.boolean() }),
    }).optional(),
  }),
  HandoffExchangeBaseSchema.extend({ audience: z.enum(HANDOFF_APPS).exclude(['booth', 'oto_app']) }),
]);

/**
 * Public recovery must resolve a single assigned login number across operators.
 *
 * `eligible` is the account a reset code may go to; when there is none, `why`
 * names the case in `CodeRequestRefusal`'s terms, for the request route's
 * answer (SCRUM-1061). The decision itself — who is eligible — is SCRUM-1067's
 * and the registered administrator recovery's, unchanged.
 */
type RecoveryLookup =
  | { phone: string; eligible: typeof account.$inferSelect; why?: undefined }
  | { phone: string; eligible: undefined; why: CodeRequestRefusal };

async function recoveryAccount(db: Exec, raw: string, lock = false): Promise<RecoveryLookup> {
  const phone = normalizePhone(raw);
  if (!phone) throw errors.badRequest('Invalid phone number');
  const lookup = db.select().from(account).where(eq(account.phone, phone)).limit(2);
  const rows = await (lock ? lookup.for('update') : lookup);
  if (rows.length === 0) return { phone, eligible: undefined, why: 'no_account' };
  const candidate = rows.length === 1 ? rows[0] : undefined;
  if (!candidate) return { phone, eligible: undefined, why: 'recovery_unavailable' };
  if (candidate.status === 'invited') return { phone, eligible: undefined, why: 'not_set_up' };
  if (candidate.status !== 'active') return { phone, eligible: undefined, why: 'switched_off' };
  if (candidate.phoneVerifiedAt) return { phone, eligible: candidate };
  // From here on the phone was never confirmed: every refusal below is that.
  const unconfirmed = { phone, eligible: undefined, why: 'not_confirmed' } as const;

  const grants = await db.select({
    name: role.name, system: role.isSystem, roleOperatorId: role.operatorId, scope: roleAssignment.scopeType,
    scopeId: roleAssignment.scopeId, permission: rolePermission.permission,
  }).from(roleAssignment).innerJoin(role, eq(role.id, roleAssignment.roleId))
    .innerJoin(rolePermission, eq(rolePermission.roleId, role.id))
    .where(and(eq(roleAssignment.accountId, candidate.id), isNull(roleAssignment.archivedAt)));
  const administrator = grants.some(grant =>
    grant.system && grant.roleOperatorId === null && grant.scope === 'operator' && (
      (grant.name === 'operator_admin' && grant.scopeId === candidate.operatorId) ||
      (grant.name === 'platform_admin' && (grant.scopeId === null || grant.scopeId === candidate.operatorId))
    ));
  if (administrator) return { phone, eligible: candidate };

  // Imported staff qualify through their active HR or employee record.
  const [identity] = await db.select({ id: appIdentity.externalUserId }).from(appIdentity)
    .where(and(eq(appIdentity.accountId, candidate.id), eq(appIdentity.app, 'oto_app'))).limit(1);
  if (identity) {
    if (!(await isActiveRecoveryStaff(db, identity.id, candidate.id))) return unconfirmed;
  } else {
    if (!candidate.employeeId) return unconfirmed;
    const [activeEmployee] = await db.select({ id: employee.id }).from(employee)
      .where(and(eq(employee.id, candidate.employeeId), eq(employee.operatorId, candidate.operatorId), isNull(employee.archivedAt)));
    if (!activeEmployee) return unconfirmed;
  }
  const staff = grants.length > 0 && grants.every(grant =>
    !(grant.scope === 'operator' && grant.scopeId === null) &&
    ((grant.system && (grant.name === 'staff' || grant.name === 'branch_manager')) ||
      /^app:[a-z_]+:access$/.test(grant.permission)));
  return staff ? { phone, eligible: candidate } : unconfirmed;
}

export async function authRoutes(app: App): Promise<void> {
  /**
   * Read per request rather than at registration: an api with no hand-off
   * configured still serves every other route, and answers these two with a
   * 503 that names the variables.
   */
  const handoff = (): HandoffConfig =>
    handoffConfig({
      signingKey: app.env.HANDOFF_SIGNING_KEY,
      appOrigins: app.env.HANDOFF_APP_ORIGINS,
      ttlSeconds: app.env.HANDOFF_TOKEN_TTL_S,
    });

  // SCRUM-19 — sign in by phone + password.
  app.post(
    '/sign-in',
    {
      // Open by definition: this is where a session comes from. Fenced by
      // the Postgres-backed failure throttle rather than by a permission.
      config: { public: true },
      schema: {
        description:
          'Sign in with phone + password; sets the session cookie. A staff benefit QR read into the phone field is refused 400 `BENEFIT_NOT_A_SIGN_IN`: it applies a benefit at the F&B order station and signs nobody in.',
        body: z.object({ phone: PhoneSchema, password: z.string().min(1) }),
      },
      /**
       * S2-21 round 2 (plan H8) — a staff benefit QR is not a sign-in.
       *
       * A scanner held to the lock screen types whatever it reads into the
       * focused field, and a benefit QR is longer than any phone number, so
       * the schema alone would answer it with a bare VALIDATION error. It is
       * named instead, before validation, in sign-in's own words — and it is
       * no attempt on anybody's account: nothing is looked up, counted or
       * throttled, and the QR is not logged.
       */
      preValidation: async (req) => {
        const phone = (req.body as { phone?: unknown } | null | undefined)?.phone;
        if (typeof phone === 'string' && hasBenefitCredentialHeader(phone)) {
          throw new AppError(400, 'BENEFIT_NOT_A_SIGN_IN', BENEFIT_QR_NOT_A_SIGN_IN);
        }
      },
    },
    async (req, reply) => {
      const { phone, password } = req.body;
      const result = await signIn(app.db, {
        phone,
        password,
        ip: req.ip,
        ttlHours: app.env.SESSION_TTL_HOURS,
        previousLockedSessionId: req.auth?.lockedAt && !req.auth.impersonation ? req.auth.sessionId : undefined,
        maxFailures: app.env.AUTH_MAX_FAILURES,
        // SCRUM-376: the address half has its own, much higher ceiling —
        // every till, the Console and the launcher share one address through
        // their sites' `/api/*` rewrites.
        maxFailuresPerAddress: app.env.AUTH_MAX_FAILURES_PER_ADDRESS,
        cooldownSeconds: app.env.AUTH_COOLDOWN_SECONDS,
        requestId: req.id,
        // SCRUM-251: the answer says only "phone or password is incorrect",
        // so the reason has to be readable somewhere. It is this line.
        log: req.log,
      });
      setSessionCookie(reply, result.token, app.env.SESSION_TTL_HOURS, app.env.COOKIE_SECURE);
      return { accountId: result.accountId, mustChangePassword: result.mustChangePassword };
    },
  );

  // SCRUM-24 — sign out. This is the ONLY user action that ends a session
  // (S2-01a): the POS inactivity timer locks instead, so unlocking never
  // needs the network — the rule an offline box depends on later.
  app.post(
    '/sign-out',
    { config: { public: true }, schema: { description: 'Sign out', body: z.unknown().optional() } },
    async (req, reply) => {
      const auth = req.auth;
      if (auth) {
        // A locked till can end its session. Its lease hint is optional and
        // never authority to release another account or another station.
        const hint = z.object({ stationLeaseId: z.string().uuid() }).safeParse(req.body);
        if (hint.success && auth.stationId) {
          try {
            const [row] = await app.db.select().from(station).where(and(
              eq(station.id, auth.stationId), eq(station.operatorId, auth.operatorId), isNull(station.archivedAt),
            )).limit(1);
            const document = row?.boxId ? await boxStoreFor(app.db).readSession(row.id) : null;
            if (row?.boxId && document?.boxId === row.boxId
              && document.lease?.leaseId === hint.data.stationLeaseId
              && document.lease.accountId === auth.accountId) {
              const { manager } = managerForStation(app.db, row, req.log);
              await manager.release(row.id, hint.data.stationLeaseId, { accountId: auth.accountId });
            }
          } catch {
            // Release is best effort; ending the session must still revoke
            // its cookie and shift credential. Never log the lease hint.
            req.log.warn({ event: 'station.sign_out_release_failed' }, 'The station lease could not be released during sign-out');
          }
        }
        await signOut(app.db, auth.sessionId, auth.accountId, req.id);
      }
      clearSessionCookie(reply, app.env.COOKIE_SECURE);
      return { ok: true };
    },
  );

  // S2-01a — lock: the session survives, but may do no business until it is
  // unlocked with the password.
  app.post(
    '/lock',
    { config: { auth: 'session' }, schema: { description: 'Lock this session (inactivity)' } },
    async (req) => {
    const auth = req.requireAuth();
    await lockSession(app.db, auth.sessionId, auth.accountId, req.id);
    return { locked: true };
  });

  // S2-01a — unlock: re-verify the password against the SAME session, under
  // the sign-in throttle so an unattended till cannot be brute-forced.
  app.post(
    '/unlock',
    {
      config: { auth: 'session' },
      schema: {
        description: 'Unlock this session by re-entering the password',
        body: z.object({ password: z.string().min(1) }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await unlockSession(app.db, {
        sessionId: auth.sessionId,
        accountId: auth.accountId,
        password: req.body.password,
        ip: req.ip,
        maxFailures: app.env.AUTH_MAX_FAILURES,
        cooldownSeconds: app.env.AUTH_COOLDOWN_SECONDS,
        requestId: req.id,
      });
      return { locked: false };
    },
  );

  /**
   * S2-02 — mint a hand-off for one app.
   *
   * `dynamicPermission`: the permission is the app being asked for, so a
   * reception account cannot mint itself a console token. A locked session or
   * one still owing a password change is refused by `requireAuth` before any
   * of this, which is what stops a locked launcher opening a fresh till.
   */
  app.post(
    '/handoff',
    {
      // `secretResponse`: the answer is the token itself. This used to be a
      // line in the handler giving the claim back; declaring it means no key
      // is taken in the first place, and the next route that mints something
      // does not have to know the trick.
      config: { dynamicPermission: true, secretResponse: true },
      schema: {
        description:
          'Issue a short-lived signed hand-off token for one app origin. `booth` is refused 410 `HANDOFF_APP_RETIRED`: the Lucky Wheel takes no sign-on, and its launcher tile opens it directly.',
        body: z.object({ app: z.enum(HANDOFF_APPS) }),
        response: { 200: z.object({
          token: z.string(), audience: z.enum(HANDOFF_APPS), origin: z.string(),
          launchUrl: z.string(), expiresAt: z.string().datetime(),
        }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const audience = req.body.app;
      // Before the configuration is read: what this deployment can and cannot
      // do is not something to tell a caller who may not ask in the first place.
      //
      // SCRUM-592: an app held through a DEPARTMENT grant opens too — the
      // guard checks the session's branch, which a department grant never
      // covers. Asked first and only adds: anyone without such a grant goes
      // through `requirePermission` exactly as before, same answer and same
      // refusal.
      const permission = appAccessPermission(audience);
      if (!(await holdsAtOwnDepartment(app.db, await req.effectivePermissions(), permission, auth.operatorId))) {
        await req.requirePermission(permission);
      }
      const config = handoff();

      // Present by definition — `requireAuth` resolved the session from it.
      const sessionToken = req.cookies[SESSION_COOKIE];
      if (!sessionToken) throw errors.unauthorized();

      // The mint and its `auth.handoff_issue` row, one transaction (shared with
      // the internal assistant's server-side hand-off, SCRUM-591 round I4).
      const issued = await issueHandoffAudited(app.db, opCtx(req), config, {
        sessionId: auth.sessionId,
        accountId: auth.accountId,
        operatorId: auth.operatorId,
        branchId: auth.branchId,
        sessionToken,
        audience,
        requestId: req.id,
      });

      return {
        token: issued.token,
        audience: issued.audience,
        origin: issued.origin,
        // The fragment is load-bearing: it is never sent to a server, so the
        // token reaches no access log, no proxy and no Referer.
        launchUrl: issued.launchUrl,
        expiresAt: issued.expiresAt.toISOString(),
      };
    },
  );

  /**
   * S2-02 — exchange a hand-off for this origin's own session cookie.
   *
   * Open by necessity: the app's origin has no session yet, which is the
   * whole point. The token is the credential, and it is fenced by its
   * signature, its one-minute life and its single-use jti.
   */
  app.post(
    '/handoff/exchange',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          'Exchange a hand-off token for a session cookie on this origin. A booth token (minted before the Lucky Wheel stopped taking a sign-on) is spent and refused 401 with reason `audience`, and yields no cookie.',
        body: z.object({ token: z.string().min(20).max(8192) }),
        response: { 200: HandoffExchangeResponseSchema },
      },
    },
    async (req, reply) => {
      const config = handoff();
      try {
        const origin = req.headers.origin;
        if (!origin) {
          // A browser always sends `Origin` on a cross-origin write, and the
          // audience check is the only thing tying a token to one app.
          throw new HandoffRejected('origin', 'A hand-off must be exchanged from the app it was issued for');
        }
        const result = await exchangeHandoff(app.db, config, {
          token: req.body.token,
          origin,
          requestId: req.id,
        });

        // The SAME session row, so signing out anywhere ends every app at
        // once; the cookie is host-only to this origin and never outlives the
        // session behind it. A booth token never gets this far: the exchange
        // refuses it (SCRUM-694).
        const remainingHours = (result.sessionExpiresAt.getTime() - Date.now()) / 3600_000;
        setSessionCookie(reply, result.sessionToken, remainingHours, app.env.COOKIE_SECURE);

        await runWithAuditContext(result.auditAuth, () => audit.record(app.db, {
          actorAccountId: result.accountId,
          operatorId: result.operatorId,
          action: 'auth.handoff_exchange',
          entityType: 'session',
          entityId: result.sessionId,
          after: { jti: result.jti, audience: result.audience },
          requestId: req.id,
        }));

        return HandoffExchangeResponseSchema.parse({
          accountId: result.accountId,
          audience: result.audience,
          mustChangePassword: result.mustChangePassword,
          sessionLocked: result.sessionLocked,
          ...(result.otoApp ? { otoApp: result.otoApp } : {}),
          ...(result.impersonation ? { impersonation: { ...result.impersonation,
            expiresAt: result.impersonation.expiresAt.toISOString(),
            ...(await bannerNamesOf(app.db, result.impersonation.actorAccountId, result.impersonation.subjectAccountId)) } } : {}),
        });
      } catch (err) {
        if (err instanceof HandoffRejected) {
          // Written on the pool, after the claim it may have just spent: the
          // record of a refusal has to outlive whatever was refused.
          await audit.record(app.db, {
            // A refused hand-off has no authenticated actor. Whom it CLAIMED
            // to be goes in `after`, never in the column that references a
            // real account: an id read off a credential we have just refused
            // is not an id to trust with a foreign key.
            actorAccountId: null,
            action: 'auth.handoff_rejected',
            entityType: 'handoff',
            // A bad signature leaves nothing to attribute it to but the request.
            entityId: err.context.jti ?? req.id,
            after: {
              reason: err.reason,
              audience: err.context.audience ?? null,
              sessionId: err.context.sessionId ?? null,
              accountId: err.context.accountId ?? null,
            },
            requestId: req.id,
          });
        }
        throw err;
      }
    },
  );

  // SCRUM-20 — invited account setup: request the verification code…
  app.post(
    '/setup/start',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          'Send the setup code to an invited account. Answers `{ ok: true }` only when a code was sent; otherwise a refusal in the words the page shows (SCRUM-1061): 404 `AUTH_NO_ACCOUNT`, 403 `AUTH_ACCOUNT_OFF`, 409 `AUTH_ALREADY_SET_UP`, 502 `SMS_DELIVERY_FAILED`, or 429 at the attempt limit.',
        body: z.object({ phone: PhoneSchema }),
      },
    },
    async (req) => {
      const { account: acc, phone } = await findAccountByPhone(app.db, req.body.phone);
      // Counted for every phone, existing or not, and BEFORE the answer: an
      // SMS costs money, and the limit is what bounds how fast the answers
      // below can be read off a list of numbers.
      await limitPrincipal(
        app.db,
        `setup:${phone}`,
        app.env.RATE_LIMIT_CODE_MAX,
        app.env.RATE_LIMIT_CODE_WINDOW_SECONDS,
      );
      // SCRUM-1061 — a phone that gets no code is told why, on the same step
      // (owner's ruling of 21 November 2026); see `CodeRequestRefusal`. The
      // condition is the one that always decided whether a code goes out.
      if (!acc || acc.status !== 'invited') throw codeRequestRefusal(setupCodeRefusal(acc));
      // No transaction is open here, so the wait on the provider costs an
      // HTTP request and nothing else — see `issueCode`.
      await issueCode(app.db, app.sms, acc.id, phone, 'setup', req.log);
      return { ok: true };
    },
  );

  // …then verify the code and set the password (both steps complete setup).
  app.post(
    '/setup/complete',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description: 'Verify phone with the code and set the first password',
        body: z.object({ phone: PhoneSchema, code: z.string().length(6), password: z.string().min(8) }),
      },
    },
    async (req) => {
      const { account: acc, phone } = await findAccountByPhone(app.db, req.body.phone);
      /**
       * SCRUM-251 — a phone with no pending setup is answered exactly as a
       * wrong code is, and costs the same guess.
       *
       * "No pending setup for this phone" was a second sentence, and a second
       * sentence is a directory: it separated invited staff from everybody
       * else for anyone willing to POST a six-digit number. `code:phone:<…>`
       * is the window those attempts land in — see
       * `codeRefusalForUnknownPhone`.
       */
      if (!acc || acc.status !== 'invited') {
        throw await codeRefusalForUnknownPhone(app.db, phone, 'setup', app.env.CODE_MAX_ATTEMPTS);
      }
      /**
       * SCRUM-296 — spending the code, setting the password and opening the
       * account are one act.
       *
       * Three statements on the pool, and the middle of them is where a crash
       * costs somebody their first shift: the code is burnt, the password is
       * not set, the account is still `invited`, and only an administrator can
       * issue another.
       *
       * The check happens first and OUTSIDE, because what it writes on a wrong
       * guess — the attempt counter, and the invalidation once the budget is
       * gone — has to survive this transaction rolling back. See `verifyCode`.
       */
      const verified = await verifyCode(
        app.db,
        acc.id,
        'setup',
        req.body.code,
        app.env.CODE_MAX_ATTEMPTS,
        // SCRUM-455 — with twilio_verify the guess is put to Twilio, not to a
        // stored hash. Harmless on console/twilio: they carry no checker.
        { sms: app.sms, phone },
      );
      await withTx(
        app.db,
        // A public route: the actor is the account finishing its own setup,
        // and `opCtx` has no session to read it from.
        { ...opCtx(req), actorAccountId: acc.id, operatorId: acc.operatorId },
        'auth.setup_complete',
        async (tx) => {
          await consumeCode(tx, verified);
          await setPassword(tx, acc.id, req.body.password);
          await tx
            .update(account)
            .set({ status: 'active', phoneVerifiedAt: new Date() })
            .where(eq(account.id, acc.id));
          /**
           * SCRUM-251 — and the sign-in lock their own fumbling earned.
           *
           * Typing a password on an account that is still `invited` now counts
           * as a failure like any other, because the answer no longer says
           * which it was. Five of those and the phone is in a cooldown; the
           * setup flow is deliberately outside that bucket, so they can still
           * get a code and finish — and would then have completed setup only
           * to find the till refusing them for the next fifteen minutes. A
           * code delivered to their phone and spent is the same proof of
           * possession a successful sign-in gives, so the phone's bucket is
           * cleared with it.
           *
           * The IP bucket is NOT cleared: it is shared by every till in
           * reception, and one valid code should not hand an attacker sitting
           * on that network a clean slate for guessing at other phones.
           */
          await throttleClear(tx, [`phone:${phone}`]);
          await audit.record(tx, {
            actorAccountId: acc.id,
            operatorId: acc.operatorId,
            action: 'auth.setup_complete',
            entityType: 'account',
            entityId: acc.id,
            requestId: req.id,
          });
        },
      );
      return { ok: true };
    },
  );

  // SCRUM-23 — password recovery.
  app.post(
    '/password-reset/request',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description:
          'Send a reset code to the registered recovery phone. Answers `{ ok: true }` only when a code was sent; otherwise a refusal in the words the page shows (SCRUM-1061): 404 `AUTH_NO_ACCOUNT`, 403 `AUTH_ACCOUNT_OFF`, 409 `AUTH_NOT_SET_UP`, 409 `AUTH_PHONE_NOT_CONFIRMED`, 409 `AUTH_RESET_UNAVAILABLE`, 502 `SMS_DELIVERY_FAILED`, or 429 at the attempt limit.',
        body: z.object({ phone: PhoneSchema }),
      },
    },
    async (req) => {
      const recovery = await recoveryAccount(app.db, req.body.phone);
      const { phone } = recovery;
      // Counted for every phone and before the answer, as on `/setup/start`.
      await limitPrincipal(
        app.db,
        `reset:${phone}`,
        app.env.RATE_LIMIT_CODE_MAX,
        app.env.RATE_LIMIT_CODE_WINDOW_SECONDS,
      );
      // SCRUM-1061 — a phone that gets no code is told why, on the same step
      // (owner's ruling of 21 November 2026); see `CodeRequestRefusal`.
      if (!recovery.eligible) throw codeRequestRefusal(recovery.why);
      await issueCode(app.db, app.sms, recovery.eligible.id, phone, 'password_reset', req.log);
      return { ok: true };
    },
  );

  app.post(
    '/password-reset/complete',
    {
      config: { ...ipLimited, public: true },
      schema: {
        description: 'Reset the password with the code; invalidates every session',
        body: z.object({ phone: PhoneSchema, code: z.string().length(6), password: z.string().min(8) }),
      },
    },
    async (req) => {
      const { eligible: acc, phone } = await recoveryAccount(app.db, req.body.phone);
      // SCRUM-251 — already the same sentence a wrong code gets; now it also
      // costs the same guess, so the two cannot be told apart by how many
      // times they can be asked.
      if (!acc) {
        throw await codeRefusalForUnknownPhone(
          app.db,
          phone,
          'password_reset',
          app.env.CODE_MAX_ATTEMPTS,
        );
      }
      /**
       * SCRUM-296 — the new password and the end of every session that knew
       * the old one.
       *
       * The dangerous place to stop was between them: a password changed
       * because somebody had the phone, and the sessions opened with the old
       * one still working. The shift tokens those sessions minted go with
       * them, inside the same transaction (`invalidateAllSessions`).
       *
       * The code is checked before the transaction opens, for the reason
       * `verifyCode` gives: a wrong guess has to keep costing one.
       */
      const verified = await verifyCode(
        app.db,
        acc.id,
        'password_reset',
        req.body.code,
        app.env.CODE_MAX_ATTEMPTS,
        // SCRUM-455 — with twilio_verify the guess is put to Twilio, not to a
        // stored hash. Harmless on console/twilio: they carry no checker.
        { sms: app.sms, phone, requireBoundDestination: !acc.phoneVerifiedAt },
      );
      await withTx(
        app.db,
        { ...opCtx(req), actorAccountId: acc.id, operatorId: acc.operatorId },
        'auth.password_reset',
        async (tx) => {
          const { eligible } = await recoveryAccount(tx, phone, true);
          if (eligible?.id !== acc.id) throw errors.badRequest('Invalid code');
          await consumeCode(tx, verified);
          if (!eligible.phoneVerifiedAt) {
            await tx.update(account).set({ phoneVerifiedAt: new Date() }).where(eq(account.id, acc.id));
          }
          await recordLinkedPhoneProof(tx, acc.id, phone);
          await setPassword(tx, acc.id, req.body.password);
          await invalidateAllSessions(tx, acc.id);
          // The phone's sign-in cooldown goes with the old password: the
          // person holding a code delivered to that number has proved as much
          // as a successful sign-in proves. The shared IP bucket stays — see
          // `/auth/setup/complete`.
          await throttleClear(tx, [`phone:${phone}`]);
          await audit.record(tx, {
            actorAccountId: acc.id,
            operatorId: acc.operatorId,
            action: 'auth.password_reset',
            entityType: 'account',
            entityId: acc.id,
            requestId: req.id,
          });
        },
      );
      return { ok: true };
    },
  );

  async function ownUnverifiedAccount(req: import('fastify').FastifyRequest) {
    const auth = req.requireAuth();
    if (auth.impersonation) throw errors.forbidden('Verify your number in your own session.');
    const [acc] = await app.db.select({ id: account.id, phone: account.phone, verified: account.phoneVerifiedAt })
      .from(account).where(and(eq(account.id, auth.accountId), eq(account.status, 'active')));
    if (!acc || acc.verified) throw errors.badRequest('This account does not need phone verification.');
    return acc;
  }

  app.post('/phone-verification/request', {
    config: { auth: 'session' },
    schema: { description: 'Send a code to the signed-in account’s registered phone',
      response: { 200: z.object({ ok: z.literal(true) }) } },
  }, async req => {
    const acc = await ownUnverifiedAccount(req);
    await limitPrincipal(app.db, `rl-phone-verification:${acc.phone}`, app.env.RATE_LIMIT_CODE_MAX, app.env.RATE_LIMIT_CODE_WINDOW_SECONDS);
    const pending = await withTx(app.db, opCtx(req), 'auth.phone_verification_request', tx =>
      mintCode(tx, acc.id, acc.phone, 'verify_phone', app.sms));
    const delivery = await deliverCode(app.sms, pending, req.log);
    if (!delivery.codeSent) throw new AppError(503, 'SMS_DELIVERY_FAILED', 'The verification code could not be sent. Please try again.');
    return { ok: true as const };
  });

  app.post('/phone-verification/complete', {
    config: { auth: 'session' },
    schema: { description: 'Confirm the signed-in account’s registered phone',
      body: z.object({ code: z.string().regex(/^\d{6}$/) }).strict(),
      response: { 200: z.object({ ok: z.literal(true) }) } },
  }, async req => {
    const acc = await ownUnverifiedAccount(req);
    const checked = await verifyCode(app.db, acc.id, 'verify_phone', req.body.code, app.env.CODE_MAX_ATTEMPTS,
      { sms: app.sms, phone: acc.phone, requireBoundDestination: true });
    await withTx(app.db, opCtx(req), 'auth.phone_verified', async tx => {
      const changed = await tx.update(account).set({ phoneVerifiedAt: new Date() })
        .where(and(eq(account.id, acc.id), eq(account.phone, acc.phone), eq(account.status, 'active'), isNull(account.phoneVerifiedAt)))
        .returning({ id: account.id });
      if (!changed.length) throw errors.badRequest('The account changed. Request a new code.');
      await consumeCode(tx, checked);
      await recordLinkedPhoneProof(tx, acc.id, acc.phone);
      const auth = req.requireAuth();
      await audit.record(tx, { actorAccountId: acc.id, operatorId: auth.operatorId, action: 'auth.phone_verified',
        entityType: 'account', entityId: acc.id, requestId: req.id });
    });
    return { ok: true as const };
  });

  // Forced change for temporary passwords (SCRUM-28) and voluntary changes.
  app.post(
    '/change-password',
    {
      config: { auth: 'session' },
      schema: {
        description: 'Change the password of the signed-in account',
        body: z.object({ currentPassword: z.string().min(1), password: z.string().min(8) }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const rows = await app.db.select().from(account).where(eq(account.id, auth.accountId)).limit(1);
      const acc = rows[0];
      if (!acc?.passwordHash || !(await verify(acc.passwordHash, req.body.currentPassword))) {
        throw errors.badRequest('Current password is incorrect');
      }
      // SCRUM-296 — changed and recorded as changed, or neither. The current
      // password is verified above, on the pool: it is a read, and a refusal
      // has nothing to roll back.
      await withTx(app.db, opCtx(req), 'auth.password_change', async (tx) => {
        await setPassword(tx, auth.accountId, req.body.password);
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          action: 'auth.password_change',
          entityType: 'account',
          entityId: auth.accountId,
          requestId: req.id,
        });
      });
      return { ok: true };
    },
  );
}
