import cookie from '@fastify/cookie';
import swagger from '@fastify/swagger';
import Fastify, {
  type FastifyError,
  type FastifyBaseLogger,
  type FastifyInstance,
  type RawReplyDefaultExpression,
  type RawRequestDefaultExpression,
  type RawServerDefault,
} from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { randomUUID } from 'node:crypto';
import type { Db } from '@oto/db';
import { resolveBandKey, type Env } from './env';
import { configureBandKey } from './services/bands';
import { buildErrorReporter, type ErrorReporter } from './lib/error-reporting';
import { buildLogger, type LogCapture } from './lib/logger';
import { AppError } from './lib/errors';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { meRoutes } from './routes/me';
import { accountRoutes } from './routes/accounts';
import { accountInboxAccessRoutes } from './routes/account-inbox-access';
import { employeeRoutes } from './routes/employees';
import { departmentRoutes } from './routes/departments';
import { accessReviewRoutes } from './routes/access-review';
import { roleRoutes } from './routes/roles';
import { appIdentityRoutes } from './routes/app-identities';
import { operatorRoutes } from './routes/operators';
import { branchRoutes } from './routes/branches';
import { memberRoutes } from './routes/members';
import { visitRoutes } from './routes/visits';
import { bookingRoutes } from './routes/bookings';
import { saleRoutes } from './routes/sales';
import { paymentRoutes } from './routes/payments';
import { webhookRoutes } from './routes/webhooks';
import { inboxWebhookRoutes } from './routes/inbox-webhooks';
import { inboxSimulatorRoutes } from './routes/inbox-simulator';
import { buildInboxChannels, type InboxChannels } from './services/inbox/channels';
import { buildInboxAiRuntime, type InboxAiRuntime } from './services/inbox/ai-runtime';
import { buildTranscriptionRuntime, type TranscriptionRuntime } from './services/inbox/transcription';
import { buildInternalAiRuntime, type InternalAiRuntime } from './services/assistant/runtime';
import { saleTierRoutes } from './routes/sale-tier';
import { catalogRoutes } from './routes/catalog';
import { branchCloneRoutes } from './routes/branch-clone';
import { menuRoutes } from './routes/menu';
import { otoAppPartyMenuRoutes } from './routes/otoapp-party-menu';
import { otoAppPartyBillingRoutes } from './routes/otoapp-party-billing';
import { otoAppBandScanRoutes } from './routes/otoapp-band-scan';
import { otoAppPayrollBoothRoutes } from './routes/otoapp-payroll-booth';
import { otoAppPartyDepositRoutes } from './routes/otoapp-party-deposit';
import { otoAppPartySendPreviewRoutes } from './routes/otoapp-party-send-preview';
import { stockRoutes } from './routes/stock';
import { auditRoutes } from './routes/audit';
import { fileRoutes } from './routes/files';
import { checkinRoutes } from './routes/checkin';
import { nannyDutyRoutes } from './routes/nanny-duty';
import { releaseRoutes } from './routes/release';
import { walletRoutes } from './routes/wallets';
import { eventRoutes } from './routes/events';
import { eventPricingRoutes } from './routes/event-pricing';
import { partyRoutes } from './routes/parties';
import { approvalRequestRoutes } from './routes/approval-requests';
import { partyBookingRoutes } from './routes/party-bookings';
import { customPartyRoutes } from './routes/custom-party';
import { partyArrivalRoutes } from './routes/party-arrivals';
import { partyBookingConfirmationRoutes } from './routes/party-booking-confirmation';
import { bandDiscardRoutes } from './routes/band-discard';
import { publicRoutes } from './routes/public';
import { partyBookingPageRoutes } from './routes/party-booking-page';
import { opsRoutes } from './routes/ops';
import { opsAlertRoutingRoutes } from './routes/ops-alert-routing';
import { integrationControlRoutes } from './routes/integration-controls';
import { analyticsRoutes } from './routes/analytics';
import { consoleRoutes } from './routes/console';
import { boxRoutes } from './routes/box';
import { fleetRoutes } from './routes/fleet';
import { stationSessionRoutes } from './routes/stations';
import { stationBridgeRoutes } from './routes/station-bridge';
import { kioskRoutes } from './routes/kiosk';
import { printRoutes } from './routes/print';
import { gateMessageRoutes } from './routes/gate-messages';
import { scanningRoutes } from './routes/scanning';
import { staffTokenRoutes } from './routes/staff-token';
import { boothRoutes } from './routes/booth';
import { inboxReadRoutes } from './routes/inbox-read';
import { posMessageRoutes } from './routes/pos-messages';
import { inboxActionRoutes } from './routes/inbox-actions';
import { inboxPrivacyRoutes } from './routes/inbox-privacy';
import { inboxContactRoutes } from './routes/inbox-contacts';
import { inboxTestLineRoutes } from './routes/inbox-test-line';
import { inboxReplyRoutes } from './routes/inbox-reply';
import { inboxDictationRoutes } from './routes/inbox-dictation';
import { inboxAiRoutes } from './routes/inbox-ai';
import { assistantRoutes } from './routes/assistant';
import { PermissionDeniedError, sessionPlugin } from './plugins/session';
import { idempotencyPlugin } from './plugins/idempotency';
import { rateLimitPlugin } from './plugins/rate-limit';
import { permissionPlugin } from './plugins/permission';
import { stationOfflinePlugin } from './plugins/station-offline';
import { displayRoutes } from './routes/display';
import { saleExtensionRoutes } from './routes/sale-extensions';
import { benefitRoutes } from './routes/benefits';
import { credentialPlugin } from './plugins/credential';
import { telemetryPlugin } from './plugins/telemetry';
import { pgErrorOf, scrubPgError, scrubUrl, uniqueViolationToAppError } from './lib/scrub';
import { audit } from './services/audit';
import type { FileStorage } from './services/files';
import {
  buildGuestNoticeSender,
  buildSmsSender,
  configureGuestSms,
  configureNoticeLog,
  noticeLogModeFor,
  type SmsSender,
} from './services/sms';
import { buildOtoAppDirectory, type OtoAppDirectory } from './services/otoapp-directory';
import { configureBookingPassDirectory } from './services/booking-event-passes';
import { configurePartySettlementDirectory } from './services/party-settlement';
import { configurePartyDeposit } from './services/party-deposit';

/** The Fastify instance with the Zod type provider — route schemas infer req.body/params. */
export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  FastifyBaseLogger,
  ZodTypeProvider
>;

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
    env: Env;
    reporter: ErrorReporter;
    fileStorage: FileStorage | null;
    sms: SmsSender;
    /** S2-20 E2 — the OTO App's directory API, where walk-ups and passes are written back. */
    otoAppDirectory: OtoAppDirectory;
    /** S2-19 I2d — channel account to messaging adapter, one per account per process. */
    inboxChannels: InboxChannels;
    /** SCRUM-590 — the customer assistant's switch, debounce and model client (tests swap the client). */
    inboxAi: InboxAiRuntime;
    /**
     * SCRUM-824 — voice-note transcription: the ingest files a voice note
     * `pending` only while this has an adapter (else `off` at once), and
     * `job:inbox.transcribe` asks the same adapter (tests swap in a fake).
     */
    inboxTranscription: TranscriptionRuntime;
    /** SCRUM-591 — the internal assistant's switch, caps and model client (tests swap the client). */
    internalAi: InternalAiRuntime;
  }
}

export interface BuildAppOptions {
  env: Env;
  db: Db;
  /** Injected in tests; built from env when omitted (see services/files). */
  fileStorage?: FileStorage | null;
  /** Tests only: where the log lines go, and at what level (the PDPA sentinel suite reads them). */
  logCapture?: LogCapture;
}

/**
 * A caller-supplied request id is echoed into every log line and the response
 * header, so it is only accepted in a shape that cannot forge a log entry or
 * smuggle a header (S2-01a).
 */
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export async function buildApp(opts: BuildAppOptions): Promise<App> {
  const log = buildLogger(opts.env.NODE_ENV, opts.logCapture);
  // Cast: the concrete pino logger generic differs from FastifyBaseLogger in
  // the instance type parameters; behaviour is identical.
  const app = Fastify({
    loggerInstance: log,
    genReqId: (req) => {
      const supplied = req.headers['x-request-id'];
      return typeof supplied === 'string' && REQUEST_ID.test(supplied) ? supplied : randomUUID();
    },
    /**
     * Fastify's own request/response lines carry the full URL, and the URL
     * carries phone numbers (`/members/lookup?phone=…`). `plugins/telemetry`
     * replaces both with one completion line that never sees a query string.
     */
    disableRequestLogging: true,
    /**
     * Which address `req.ip` reports: the peer on the socket, or an entry of
     * `X-Forwarded-For`. Two forms below, and the list wins wherever it is set.
     *
     * BY ADDRESS — `env.TRUST_PROXY_ADDRS`, what the deployments use
     * (SCRUM-367). proxy-addr walks the header from the RIGHT and steps over
     * every entry whose address is on the list, so `req.ip` is the first entry
     * no listed proxy wrote. The list is the platform's internal balancer — the
     * peer on the socket — and Cloudflare's published ranges, because the
     * measurement at 2845135 found one trusted hop reaching Cloudflare's edge
     * and stopping there: callers were filed under the edge that answered them,
     * so one machine held four allowances and everyone behind one edge shared
     * one (SCRUM-353). Only an address list can reach past a proxy safely: a
     * count trusts whatever wrote the entry at that position, so raising it
     * would trust the same position on a request that never passed through
     * Cloudflare at all.
     *
     * BY COUNT — `env.TRUST_PROXY`, for local development and as the fallback
     * with no list set: hop 0 is the socket, hop 1 the last `X-Forwarded-For`
     * entry, and `hop < n` trusts n of them inward. It has to reach Fastify as
     * a FUNCTION. Since fastify@5.12 a NUMBER is failed closed —
     * `getTrustProxyFn` (lib/request.js) returns `function () { return false }`
     * for one, on the reasoning that a hop count cannot validate the immediate
     * peer — so handing over the number built the proxy-aware request and then
     * trusted no hop at all, leaving `req.ip` on the socket address whatever
     * was configured (SCRUM-353).
     *
     * `req.ip` keys the per-IP rate-limit bucket (plugins/rate-limit.ts), the
     * sign-in failure count (services/auth.ts) and the booth and box credential
     * throttles (plugins/credential.ts), so apps/api/test/trust-proxy.test.ts
     * holds this line to the behaviour those depend on.
     */
    trustProxy:
      opts.env.TRUST_PROXY_ADDRS.length > 0
        ? opts.env.TRUST_PROXY_ADDRS
        : opts.env.TRUST_PROXY > 0
          ? (_addr: string, hop: number) => hop < opts.env.TRUST_PROXY
          : false,
  }).withTypeProvider<ZodTypeProvider>() as unknown as App;

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('db', opts.db);
  app.decorate('env', opts.env);
  // S2-11: the key every band this deployment issues is signed with. Every
  // door a sale finalises through reads it from here (`services/bands.ts`).
  configureBandKey(resolveBandKey(opts.env));
  // SCRUM-593: what the check-in connection check's console line may carry —
  // the words on a developer's machine, only their length and digest on any
  // deployment. Read by every door the check goes out through (`services/sms`).
  configureNoticeLog(noticeLogModeFor(opts.env));
  // SCRUM-1207 — guest texts: unset, exactly the console notice line above.
  configureGuestSms({
    sender: opts.env.GUEST_SMS_SENDER || undefined,
    from: opts.env.GUEST_SMS_FROM || undefined,
    twilioAccountSid: opts.env.TWILIO_ACCOUNT_SID || undefined,
    twilioAuthToken: opts.env.TWILIO_AUTH_TOKEN || undefined,
    twilioApiKeySid: opts.env.TWILIO_API_KEY_SID || undefined,
    twilioApiKeySecret: opts.env.TWILIO_API_KEY_SECRET || undefined,
  });
  // A half-configured guest sender is refused at boot, not at the first family.
  buildGuestNoticeSender(log);
  app.decorate('reporter', buildErrorReporter(opts.env.SENTRY_DSN || undefined, log));
  app.decorate('fileStorage', opts.fileStorage ?? null);
  app.decorate(
    'sms',
    buildSmsSender(
      {
        adapter: opts.env.SMS_ADAPTER,
        twilioAccountSid: opts.env.TWILIO_ACCOUNT_SID || undefined,
        twilioAuthToken: opts.env.TWILIO_AUTH_TOKEN || undefined,
        twilioApiKeySid: opts.env.TWILIO_API_KEY_SID || undefined,
        twilioApiKeySecret: opts.env.TWILIO_API_KEY_SECRET || undefined,
        twilioFrom: opts.env.TWILIO_FROM || undefined,
        twilioVerifyServiceSid: opts.env.TWILIO_VERIFY_SERVICE_SID || undefined,
      },
      log,
    ),
  );
  // S2-20 E2 — replaced in tests by a stub, as `sms` is.
  app.decorate('otoAppDirectory', buildOtoAppDirectory(opts.env, log));
  // S2-19 I2d — the inbox's channel map. The console sender is read at send
  // time, so a test's capturing `sms` is the one used.
  app.decorate('inboxChannels', buildInboxChannels({ env: opts.env, consoleSender: () => app.sms }));
  // SCRUM-590 — the customer assistant: the ingest reads its switch and
  // debounce per delivery, `job:inbox.ai` its client. A test replaces the
  // client with a fake; under NODE_ENV=test there is never a real one.
  app.decorate('inboxAi', buildInboxAiRuntime(opts.env, app.log));
  // SCRUM-824 — voice-note transcription, one runtime for the ingest (pending
  // or off, per delivery) and `job:inbox.transcribe`. Always off under
  // NODE_ENV=test until a suite injects a fake adapter.
  app.decorate('inboxTranscription', buildTranscriptionRuntime(opts.env, app.log));
  // SCRUM-591 — the internal assistant: `POST /assistant/asks` reads its switch,
  // caps and client per ask. Under NODE_ENV=test there is never a real client.
  app.decorate('internalAi', buildInternalAiRuntime(opts.env, app.log));
  // S2-20 E5 — a booked event pass is written back after the gateway's
  // settlement commits, which has no request to reach the app from: read
  // the decoration when it is needed, so a test's stub is the one used.
  configureBookingPassDirectory(() => app.otoAppDirectory);
  // SCRUM-804 — so is a party settlement's sale id, when a terminal or the
  // gateway closes its sale.
  configurePartySettlementDirectory(() => app.otoAppDirectory);
  // SCRUM-825 — and a paid party deposit's write-back and confirmation, from
  // the gateway's settlement, which has no request to reach the app or the
  // inbox's channels from.
  configurePartyDeposit({
    directory: () => app.otoAppDirectory,
    sender: () => ({ channels: app.inboxChannels, storage: app.fileStorage }),
  });

  await app.register(cookie);
  // First, so its onSend and onResponse hooks see every request — including
  // the ones the origin check below refuses before a route is ever chosen.
  await app.register(telemetryPlugin);

  // OpenAPI generated from the zod route schemas (CLAUDE.md §3). The document
  // is collected by this plugin's own onRoute hook, so it is registered before
  // the routes; the route that SERVES it is declared below the guard plugins
  // (SCRUM-254).
  await app.register(swagger, {
    openapi: { info: { title: 'OTO Platform API', version: '0.1.0' } },
    transform: jsonSchemaTransform,
  });

  /**
   * Origin check on state-changing requests (S2-01a). The session cookie is
   * SameSite=Lax, which already stops cross-site form posts, but the POS and
   * the console will be served from sibling Render hosts and one day a real
   * domain — so the rule is stated here rather than left to the cookie.
   * A request with no Origin (server-to-server, curl, the test harness) is
   * allowed; a browser always sends one on a cross-origin write.
   */
  const allowedOrigins = new Set(
    opts.env.ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
  );
  const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
  app.addHook('onRequest', async (req) => {
    if (!WRITE_METHODS.has(req.method)) return;
    const origin = req.headers.origin;
    if (!origin) return;
    // S2-12: the gateway's hosted page posting the guest's browser back. The
    // route is public, writes nothing, and is declared so (`crossSiteReturn`).
    if ((req.routeOptions?.config as { crossSiteReturn?: true } | undefined)?.crossSiteReturn) return;
    if (allowedOrigins.has(origin.replace(/\/$/, ''))) return;
    const host = req.headers.host;
    if (host && origin.replace(/\/$/, '').endsWith(`://${host}`)) return;
    throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed');
  });

  /**
   * Refusals worth a record: an administrator being told "no" is exactly the
   * signal the Login Users panel's "Recent denials" list shows, and the first
   * thing to look at if someone is probing (S2-01a).
   */
  const DENIAL_CODES = new Set([
    'FORBIDDEN',
    /**
     * SCRUM-300 — somebody reaching for the other park, which is the single
     * most interesting thing on that list and was the one refusal missing from
     * it. Every time a refusal has been made more precise, the new code landed
     * outside this set and the event stopped being recorded: SCRUM-266 moved
     * the account writes off `ROLE_NOT_DOMINATED` and SCRUM-264 gave the
     * session-branch switch a code of its own, and both went quiet here. A
     * refusal that says which branch is still a refusal.
     */
    'OUT_OF_BRANCH_SCOPE',
    'ROLE_NOT_DOMINATED',
    'SCOPE_NOT_OWNED',
    'ACCOUNT_NOT_FOUND',
    'SESSION_LOCKED',
    'MUST_CHANGE_PASSWORD',
    'ORIGIN_NOT_ALLOWED',
  ]);

  // Error envelope { error: { code, message, details? } } — CLAUDE.md §3.
  app.setErrorHandler(async (err: unknown, req, reply) => {
    if (err instanceof AppError) {
      // Only for a known caller: anonymous traffic is the rate limiter's
      // problem, and writing a row per anonymous 403 is a free write amplifier.
      if (DENIAL_CODES.has(err.code) && req.auth) {
        try {
          await audit.record(app.db, {
            actorAccountId: req.auth.accountId,
            operatorId: req.auth.operatorId,
            branchId: req.auth.branchId,
            /**
             * A permission the caller simply does not hold is its own event
             * (S2-03): it is the one refusal that means "this person is not
             * set up for this job" rather than "this request was malformed or
             * aimed at someone else's data". The HTTP code stays `FORBIDDEN`
             * either way, so nothing a caller reads changes.
             */
            action:
              err instanceof PermissionDeniedError ? 'auth.permission_denied' : 'access.denied',
            entityType: 'request',
            entityId: req.id,
            after: {
              code: err.code,
              message: err.message,
              method: req.method,
              url: scrubUrl(req.url),
            },
            requestId: req.id,
          });
        } catch (auditErr) {
          // A failed audit write must never turn a 403 into a 500.
          req.log.error({ err: auditErr, reqId: req.id }, 'denial audit failed');
        }
      }
      return reply
        .status(err.statusCode)
        .send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({
        error: {
          code: 'VALIDATION',
          message: 'Request does not match the schema',
          details: err.validation,
        },
      });
    }
    // A unique violation that reached here is a business conflict, not a
    // server fault: 409 with the constraint name — never the value, which is
    // what Postgres puts in `detail` (S2-01a).
    const conflict = uniqueViolationToAppError(err);
    if (conflict) {
      req.log.warn({ pg: scrubPgError(pgErrorOf(err) ?? {}), reqId: req.id }, 'unique violation');
      return reply
        .status(conflict.statusCode)
        .send({ error: { code: conflict.code, message: conflict.message, details: conflict.details } });
    }
    const fe = err as FastifyError;
    if (fe.statusCode && fe.statusCode < 500) {
      return reply
        .status(fe.statusCode)
        .send({ error: { code: fe.code ?? 'BAD_REQUEST', message: fe.message } });
    }
    // Scrubbed both ways: the reporter is an external service, and the log is
    // a hosted stream. A pg error is reduced to its structural fields.
    const safeUrl = scrubUrl(req.url);
    /**
     * Unwrapped, because Drizzle hands us a `DrizzleQueryError` whose `cause`
     * is the database error and whose own fields are the SQL and its bound
     * PARAMETERS — a phone number, a name, a child's note. Asking `isPgError`
     * about the wrapper answered no, and the whole error then went to the
     * reporter and the log with those parameters attached (S2-04).
     */
    const pg = pgErrorOf(err);
    if (pg) {
      app.reporter.report(new Error('database error'), {
        requestId: req.id,
        url: safeUrl,
        pg: scrubPgError(pg),
      });
      req.log.error({ pg: scrubPgError(pg), url: safeUrl, reqId: req.id }, 'request failed');
    } else {
      app.reporter.report(err, { requestId: req.id, url: safeUrl });
      req.log.error({ err, url: safeUrl, reqId: req.id }, 'request failed');
    }
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Internal server error' } });
  });

  // Missing endpoints are different from a route's own missing-record refusal.
  // Keep the response fixed: Fastify's default message echoes the full URL.
  app.setNotFoundHandler(async (_req, reply) => reply.status(404).send({
    error: { code: 'ROUTE_NOT_FOUND', message: 'This API endpoint is not available.' },
  }));

  await app.register(rateLimitPlugin);
  await app.register(sessionPlugin);
  await app.register(permissionPlugin);
  // Registered after the permission plugin so both see every route below: one
  // installs the session guard a route declares, the other the box credential.
  await app.register(credentialPlugin);
  // Refuse cloud trading before claiming or replaying an HTTP idempotency key.
  await app.register(stationOfflinePlugin);
  await app.register(idempotencyPlugin);

  /**
   * THE OPENAPI DOCUMENT (SCRUM-254) — every path, method, parameter and
   * request body on this api, the admin surface and `/box/v1/*` included. It
   * was served to anyone on the internet: 174 paths, ~190 KB, no cookie.
   *
   * DECLARED HERE, below the plugins, and not beside `app.register(swagger)`
   * above. `permissionPlugin` installs its guard from an `onRoute` hook, and
   * Fastify applies a hook only to routes registered after it — so up there
   * this route got no guard and no entry in `routeRegistry` at all. Adding a
   * permission to it in its old position would have changed nothing, and the
   * enumeration test that walks the registry could never have seen it.
   *
   * `admin:health:read` is the permission the Console's ops pages take: whoever
   * reads how the platform is running reads what it exposes. Anonymous gets the
   * 401 every guarded route gives; a signed-in reception gets 403.
   *
   * GUARDED IN EVERY ENVIRONMENT, deliberately. `NODE_ENV` and `DEPLOY_ENV`
   * both default to their permissive value (`development`, `local`), so a door
   * left open on either stands open on any host that forgets to set one —
   * which is the shape of this defect: it was open by omission, not by
   * decision. A developer reads the document by signing in; `pnpm db:seed`
   * makes a platform admin.
   */
  app.get(
    '/docs/json',
    { config: { permission: 'admin:health:read' }, schema: { hide: true } },
    async () => app.swagger(),
  );

  await app.register(healthRoutes);
  await app.register(authRoutes, { prefix: '/auth' });
  await app.register(meRoutes, { prefix: '/me' });
  await app.register(accountRoutes, { prefix: '/accounts' });
  await app.register(accountInboxAccessRoutes, { prefix: '/accounts' });
  await app.register(employeeRoutes, { prefix: '/employees' });
  await app.register(departmentRoutes, { prefix: '/departments' });
  await app.register(accessReviewRoutes, { prefix: '/access-review' });
  await app.register(roleRoutes, { prefix: '/roles' });
  await app.register(appIdentityRoutes, { prefix: '/admin/apps' });
  await app.register(operatorRoutes, { prefix: '/operators' });
  await app.register(branchRoutes, { prefix: '/branches' });
  await app.register(memberRoutes, { prefix: '/members' });
  await app.register(visitRoutes, { prefix: '/visits' });
  // The counter's half of the booking site (SCRUM-234). `/public/bookings`
  // writes them; these read and redeem them.
  await app.register(bookingRoutes, { prefix: '/bookings' });
  await app.register(saleRoutes, { prefix: '/sales' });
  await app.register(saleExtensionRoutes);
  // A document reception checked for a visitor who is not a member yet
  // (SCRUM-307), so the cart can be priced at that tier without the tier ever
  // being taken from the cart.
  await app.register(saleTierRoutes, { prefix: '/sales' });
  await app.register(catalogRoutes);
  await app.register(branchCloneRoutes);
  // The menu, the modifier library and the discount codes (SCRUM-232). No
  // prefix, like the catalogue it belongs to: its items hang off
  // `/branches/:branchId/menu` and the operator-wide rows off `/menu`.
  await app.register(menuRoutes);
  // SCRUM-828 — the OTO App server's door for a new menu item added from the
  // BEO, made a BEO-only till product (its provisioning key, not a session).
  await app.register(otoAppPartyMenuRoutes, { prefix: '/otoapp' });
  // SCRUM-822 — the OTO App server's read of a party's money from the till:
  // the quote before settlement, the sale after it (its provisioning key).
  await app.register(otoAppPartyBillingRoutes, { prefix: '/otoapp' });
  await app.register(otoAppPayrollBoothRoutes, { prefix: '/otoapp' });
  // SCRUM-825 — the OTO App server's doors for a party's deposit request, the
  // parent's menu link and their choices (its provisioning key).
  await app.register(otoAppPartyDepositRoutes, { prefix: '/otoapp' });
  // SCRUM-1116 — the previews of those sends: who receives it and the exact words, writing nothing.
  await app.register(otoAppPartySendPreviewRoutes, { prefix: '/otoapp' });
  // SCRUM-1221 — the OTO App's check-ins read a scanned wristband as the till shows it (its provisioning key).
  await app.register(otoAppBandScanRoutes, { prefix: '/otoapp' });
  // S2-14b — the stock read routes the till and the stock screens read.
  await app.register(stockRoutes);
  // No prefix, like the catalogue: the fleet's branch-scoped resources are
  // nested under /branches/:branchId/… and its by-id routes are not, so the
  // paths are declared in full rather than assembled from two places.
  await app.register(fleetRoutes);
  // The station session document (S2-05), beside the fleet for the same
  // reason: its routes hang off `/stations/:id` and `/me`, two prefixes that
  // are already spoken for, so the paths are declared in full.
  await app.register(stationSessionRoutes);
  await app.register(displayRoutes);
  // Printing (S2-06), beside the fleet and for the same reason: its resources
  // hang off /branches/:branchId, /boxes/:id, /stations/:id and /devices/:id,
  // four prefixes already spoken for, so the paths are declared in full.
  await app.register(printRoutes);
  // SCRUM-1078 — the gate readers' wording per park, beside printing: declared
  // in full under /branches/:branchId for the same reason.
  await app.register(gateMessageRoutes);
  // Scanning and the shift token (S2-06), declared in full for the same reason
  // the fleet's are: their paths hang off `/stations/:id`, `/me` and `/auth`,
  // three prefixes that are already spoken for.
  await app.register(scanningRoutes);
  await app.register(staffTokenRoutes);
  // The Lucky Wheel (S2-07a): the television's `/booth/*` and the Console's
  // `/booths/:id/status`. Declared in full like the fleet's, because the two
  // halves answer to different callers and share no prefix.
  await app.register(boothRoutes);
  await app.register((await import('./routes/vouchers')).voucherRoutes);
  await app.register((await import('./routes/voucher-definitions')).voucherDefinitionRoutes);
  // S2-21 — Admin > Staff Benefits: the role templates and each person's benefit.
  await app.register(benefitRoutes, { prefix: '/benefits' });
  /**
   * The tender surface (S2-10a): card routing, the inquiry, the audited staff
   * confirmation. Under `/payments` and not `/sales` because `/sales` is the
   * ledger's surface, with its path list and its guards pinned exactly — a
   * tender in flight is not a sale. Empty until the terminal slice lands; the
   * registration is here now so that this file is not reopened for it.
   */
  await app.register(paymentRoutes, { prefix: '/payments' });
  /**
   * What the payment gateway posts to us (S2-10a). Its caller is a machine
   * with no session and its own signature is the authentication, so it sits
   * beside the public routes rather than behind the session plugin.
   */
  await app.register(webhookRoutes, { prefix: '/webhooks' });
  // S2-19 I2d — the inbox webhook keeps the raw bytes it must verify, so it
  // is its own encapsulated plugin with full paths; and the simulator that
  // drives it.
  await app.register(inboxWebhookRoutes);
  await app.register(inboxSimulatorRoutes);
  await app.register(auditRoutes, { prefix: '/audit' });
  await app.register(fileRoutes, { prefix: '/files' });
  // S2-13 — the supervision gate, the consent and the check-in choice (round 1, online).
  await app.register(checkinRoutes, { prefix: '/checkin' });
  // SCRUM-699 — the day's nannies from the OTO App rota, with a Console fallback.
  await app.register(nannyDutyRoutes);
  // S2-13 round 3 — the authorised-pickup list and the release (online).
  await app.register(releaseRoutes, { prefix: '/checkin/pickups' });
  // S2-14a — reading a wallet by key or id (round 1; the Wallet view builds on it).
  await app.register(walletRoutes, { prefix: '/wallets' });
  // S2-20 E1 — the OTO App's events, camps and parties, read through its views.
  await app.register(eventRoutes, { prefix: '/events' });
  // S2-20 E2 — the branch's walk-up prices, beside the branch's other config.
  await app.register(eventPricingRoutes, { prefix: '/branches' });
  // S2-20 E4 — the party tab: edits written back to the OTO App, charges, payments.
  await app.register(partyRoutes, { prefix: '/parties' });
  // SCRUM-1200: a manager's approval asked from the till, decided in the OTO App.
  await app.register(approvalRequestRoutes, { prefix: '/approval-requests' });
  // SCRUM-1200 — a birthday party booked at the POS, made in the OTO App.
  await app.register(partyBookingRoutes, { prefix: '/parties' });
  // SCRUM-1200 — the Custom Party: its programmes, and its lines read and changed until the bill is settled.
  await app.register(customPartyRoutes, { prefix: '/parties' });
  // SCRUM-1200 (wave 2) — one band per arriving party guest, counted.
  await app.register(partyArrivalRoutes, { prefix: '/parties' });
  await app.register(partyBookingConfirmationRoutes, { prefix: '/parties' });
  // SCRUM-1200 — discard a band issued by mistake.
  await app.register(bandDiscardRoutes, { prefix: '/bands' });
  // S2-15a round 1 — the End of Day (one combined count per branch-day) and
  // the paid-outs and safe drops it expects less of. Paths declared in full.
  await app.register((await import('./routes/end-of-day')).endOfDayRoutes);
  await app.register((await import('./routes/fnb-guest-tabs')).fnbGuestTabRoutes);
  await app.register((await import('./routes/settlement')).settlementRoutes);
  // S2-15b round 3 — the stored trading days Today > Performance and Radar read.
  await app.register(analyticsRoutes, { prefix: '/analytics' });
  await app.register(consoleRoutes);
  await app.register(opsRoutes, { prefix: '/ops' });
  // SCRUM-644 (Q25): fingerprint mutes and alert recipients, beside the ops routes.
  await app.register(opsAlertRoutingRoutes, { prefix: '/ops' });
  // SCRUM-645 / Q26: credential expiry dates and the integration test seams.
  await app.register(integrationControlRoutes, { prefix: '/ops' });
  // S2-19 I2b — the Inbox's reads: list, thread, dashboard, the viewer, templates.
  await app.register(inboxReadRoutes, { prefix: '/inbox' });
  // SCRUM-733 — the till's Messages tab: its own texts, read from the Inbox's storage.
  await app.register(posMessageRoutes, { prefix: '/pos-messages' });
  // S2-19 I2e — assignment, Divert, move, branch, Handled and reopen.
  await app.register(inboxActionRoutes, { prefix: '/inbox' });
  // S2-19 I2g — the PDPA erasure of a contact (the retention purges are a job).
  await app.register(inboxPrivacyRoutes, { prefix: '/inbox' });
  // SCRUM-860 — a contact made by staff, and a contact's name set by staff.
  await app.register(inboxContactRoutes, { prefix: '/inbox' });
  // SCRUM-908 — the WhatsApp test line on Twilio's sandbox: its set-up and Start over.
  await app.register(inboxTestLineRoutes, { prefix: '/inbox' });
  // S2-19 I2f — the reply, the templates and the send path.
  await app.register(inboxReplyRoutes, { prefix: '/inbox' });
  // SCRUM-834 — a reply dictated into the composer: the recording in, the words out, no message written.
  await app.register(inboxDictationRoutes, { prefix: '/inbox' });
  // SCRUM-590 A3 — the assistant's knowledge base, examples and controls.
  await app.register(inboxAiRoutes, { prefix: '/inbox' });
  // SCRUM-591 — the internal assistant, asking as the signed-in person.
  await app.register(assistantRoutes, { prefix: '/assistant' });
  // Versioned separately from everything else: a box in a mall is updated on
  // its own schedule, so the one surface that has to stay compatible with a
  // machine nobody can reach says so in its path (S2-04).
  await app.register(boxRoutes, { prefix: '/box/v1' });
  /**
   * The station bridge for a virtual box (offline plan §2.2, Round 3): the
   * same `/box/v1/station/:stationId/*` contract a Pi serves on the counter's
   * LAN, here behind the platform session. Declared in full, beside the box's
   * own surface whose version prefix it shares, and deliberately outside the
   * `stationTrading` guard: it is the box's surface, so it keeps working with
   * the station forced offline.
   */
  await app.register(stationBridgeRoutes);
  // S2-20 K2 — the self-service kiosk's pairing, the staff desk, the Kiosk tile and the virtual kiosk's simulator.
  await app.register(kioskRoutes);
  await app.register(publicRoutes);
  // SCRUM-1207 — the party booking page a family's SMS link opens (public, no sign-in).
  await app.register(partyBookingPageRoutes);

  return app;
}
