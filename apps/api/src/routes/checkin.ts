import { ConfirmationTranslationsSchema } from '@oto/shared';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { branch, registration, sale, supervisionWaiver } from '@oto/db';
import {
  AddRegistrationChildrenSchema,
  AttachRegistrationPhotoSchema,
  CancelRegistrationSchema,
  CheckInNowSchema,
  CreateRegistrationSchema,
  CreateWaiverSchema,
  LastChildPhotoSchema,
  LeaveAsBookedSchema,
} from '@oto/shared';
import type { FastifyRequest } from 'fastify';
import type { Logger } from 'pino';
import type { App } from '../app';
import { errors } from '../lib/errors';
import { REPLAY_HEADER, claimClientId } from '../services/client-id';
import {
  addRegistrationChildren,
  assignNanny,
  attachRegistrationPhoto,
  boardOf,
  cancelWaitingRegistration,
  checkInBooked,
  checkInNow,
  checkinHistory,
  createRegistration,
  registrationGuestContact,
  dropOffToday,
  editCheckin,
  filterBoard,
  getRegistration,
  leaveAsBooked,
  loadRegistration,
  loadStay,
  nannyRosterOf,
  recordContactStatus,
  recordWaiver,
  registrationsAwaitingCheckIn,
  saveConfirmations,
  savePolicy,
  savePricing,
  sendContactTest,
  supervisionConfigOf,
  waiverViewOf,
  type Actor,
} from '../services/checkin';
import { lastChildPhoto } from '../services/photo-reuse';
import { liveNannyRosters } from '../services/live-nanny-roster';
import { buildGuestNoticeSender, type SmsSender } from '../services/sms';
import { opCtx, withTx } from '../services/tx';

/**
 * S2-13 round 1 — the supervision gate's routes (plan
 * docs/progress/plans/checkin/PLAN.md §2.2), online.
 *
 * The till calls these where the prototype called its in-memory mutators:
 * the gate registers the family (`POST /checkin/registrations`), records a
 * staff-accepted waiver (`POST /checkin/waivers`) and attaches the consent
 * photo; after payment the check-in choice either puts the children in the
 * park with their bands (`POST /checkin/check-in-now`) or leaves them booked
 * (`POST /checkin/leave-as-booked`).
 *
 * Every route is a staff session's — a paired display never reaches them, so
 * the waiver is staff-only by construction as well as by permission (OD-C3).
 */

const ACTION_ID = /^[A-Za-z0-9._-]{8,64}$/;

function actorOf(req: FastifyRequest): Actor {
  const auth = req.requireAuth();
  const sent = req.headers['x-oto-action-id'];
  return {
    accountId: auth.accountId,
    operatorId: auth.operatorId,
    requestId: req.id,
    actionId: typeof sent === 'string' && ACTION_ID.test(sent) ? sent : null,
  };
}

export async function checkinRoutes(app: App): Promise<void> {
  const rosters = liveNannyRosters(app.db, err => app.log.warn({ err }, 'Could not refresh the live nanny roster'));
  app.addHook('onClose', async () => { rosters.close(); });
  app.get('/nannies/events', {
    config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
    schema: { querystring: z.object({ branchId: z.string().uuid() }), description: 'Notifications when this branch’s current nanny roster changes. Read the roster through check-in config.' },
  }, async (req, reply) => {
    const { operatorId } = req.requireAuth();
    const { branchId } = req.query;
    await assertBranchOfOperator(app, operatorId, branchId);
    reply.hijack();
    const raw = reply.raw;
    if (req.raw.aborted || raw.destroyed) return;
    raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
    raw.write(': connected\n\n');
    const unsubscribe = rosters.subscribe(operatorId, branchId, () => {
      if (!raw.destroyed && !raw.writableEnded) raw.write('data: changed\n\n');
    });
    const heartbeat = setInterval(() => raw.write(': heartbeat\n\n'), 15_000);
    // Reconnecting checks the session and branch permission again.
    const expires = setTimeout(() => raw.end(), 300_000);
    raw.once('close', () => { clearInterval(heartbeat); clearTimeout(expires); unsubscribe(); });
  });
  app.get(
    '/config',
    {
      config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
      schema: {
        description: "The branch's supervision policy, confirmations, drop-off pricing and nanny roster",
        querystring: z.object({ branchId: z.string().uuid() }),
        response: { 200: SupervisionConfigSchema.extend({ nannies: z.array(NannyViewSchema) }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await assertBranchOfOperator(app, auth.operatorId, req.query.branchId);
      const config = await supervisionConfigOf(app.db, req.query.branchId);
      return { ...config, nannies: await nannyRosterOf(app.db, req.query.branchId) };
    },
  );

  app.get(
    '/registrations',
    {
      config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "Registrations at the branch still waiting for a child to be checked in, on the branch's trading day. " +
          'Naming one registration (the Drop-Off board\'s Check in hand-over) answers it whatever day its stay is for.',
        querystring: z.object({ branchId: z.string().uuid(), registrationId: z.string().uuid().optional() }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const { branchId, registrationId } = req.query;
      return {
        registrations: await registrationsAwaitingCheckIn(app.db, auth.operatorId, branchId, new Date(), {
          ...(registrationId ? { registrationId } : {}),
        }),
      };
    },
  );

  app.post(
    '/registrations',
    {
      config: { permission: 'pos:checkin:create', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          'Register the children left with the park, with the consent taken on the customer display. ' +
          'Client-minted id (OD-12): the same id again answers with the registration under x-oto-replay.',
        body: CreateRegistrationSchema,
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      // SCRUM-1018 — reusing a stored photo is a change to the stays' photo:
      // the permission attaching a photo asks.
      if (req.body.photoReuse && req.body.photoReuse.length > 0) {
        await req.requirePermission('pos:checkin:update', { branchId: req.body.branchId });
      }
      if (req.body.guestEdited?.length && req.body.memberId) {
        await req.requirePermission('pos:member:update', { branchId: req.body.branchId });
      }
      const claim = await claimClientId(
        req.body.id,
        async (id) => (await app.db.select().from(registration).where(eq(registration.id, id)).limit(1))[0],
        (row) => row.operatorId === actor.operatorId && row.branchId === req.body.branchId,
      );
      if (claim.replay) {
        reply.header(REPLAY_HEADER, 'true');
        const existing = await getRegistration(app.db, actor.operatorId, claim.id);
        if (!req.body.guestEdited?.length) return existing;
        const guestContact = await registrationGuestContact(app.db, actor.operatorId, claim.id);
        return { ...existing, ...(guestContact ? { guestContact } : {}) };
      }
      const config = await supervisionConfigOf(app.db, req.body.branchId);
      return withTx(app.db, { ...opCtx(req), branchId: req.body.branchId }, 'registration.create', (tx) =>
        createRegistration(tx, actor, { ...req.body, id: claim.id }, config, noticeMessenger(req)),
      );
    },
  );

  app.get(
    '/registrations/:id',
    {
      config: { dynamicPermission: true },
      schema: {
        description: 'One registration with its children',
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const reg = await loadRegistration(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:read', { branchId: reg.branchId });
      const result = await getRegistration(app.db, actor.operatorId, reg.id);
      const guestContact = await registrationGuestContact(app.db, actor.operatorId, reg.id);
      return { ...result, ...(guestContact ? { guestContact } : {}) };
    },
  );

  app.post(
    '/registrations/:id/children',
    {
      config: { dynamicPermission: true },
      schema: {
        description: 'Add a sibling to a registration still waiting to be checked in',
        params: z.object({ id: z.string().uuid() }),
        body: AddRegistrationChildrenSchema,
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const reg = await loadRegistration(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:create', { branchId: reg.branchId });
      return withTx(app.db, { ...opCtx(req), branchId: reg.branchId }, 'checkin.create', (tx) =>
        addRegistrationChildren(tx, actor, reg, req.body.children),
      );
    },
  );

  app.post(
    '/registrations/:id/cancel',
    {
      // SCRUM-862 — whoever may register a drop-off child may cancel a waiting
      // booking (the owner's call to widen or narrow; no new role was added).
      config: { dynamicPermission: true },
      schema: {
        description:
          'Cancel a booking still waiting to be checked in: every registered, unpaid child moves to cancelled with the ' +
          'reason given; the registration and its signed consent stay. A paid or checked-in child refuses the whole press. ' +
          'With checkinIds, only those children are cancelled (each must be waiting and unpaid); their siblings stay as they are.',
        params: z.object({ id: z.string().uuid() }),
        body: CancelRegistrationSchema,
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const reg = await loadRegistration(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:create', { branchId: reg.branchId });
      return withTx(app.db, { ...opCtx(req), branchId: reg.branchId }, 'checkin.cancel', (tx) =>
        cancelWaitingRegistration(tx, actor, reg, req.body),
      );
    },
  );

  app.post(
    '/registrations/:id/photo',
    {
      config: { dynamicPermission: true },
      schema: {
        description: 'Attach the uploaded child-and-guardian photo to the registration',
        params: z.object({ id: z.string().uuid() }),
        body: AttachRegistrationPhotoSchema,
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const reg = await loadRegistration(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:update', { branchId: reg.branchId });
      return withTx(app.db, { ...opCtx(req), branchId: reg.branchId }, 'registration.photo', (tx) =>
        attachRegistrationPhoto(tx, actor, reg, req.body),
      );
    },
  );

  // SCRUM-1018 — a returning child's last photo, shown to staff. Its reuse,
  // once staff confirm it still matches, travels in the registration's own
  // write (`photoReuse`, services/photo-reuse.ts); SCRUM-1053 took out the
  // separate reuse route no screen called.
  app.get(
    '/children/:childId/last-photo',
    {
      config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "A saved child's last stay at this park that holds a photo still kept under the retention rule, " +
          'for staff to compare with the child and guardian at the counter. Null when there is none.',
        params: z.object({ childId: z.string().uuid() }),
        querystring: z.object({ branchId: z.string().uuid() }),
        response: { 200: LastChildPhotoSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await assertBranchOfOperator(app, auth.operatorId, req.query.branchId);
      return lastChildPhoto(app.db, auth.operatorId, req.query.branchId, req.params.childId);
    },
  );

  app.post(
    '/waivers',
    {
      // OD-C3: staff only, ENFORCED. The prototype stored `staffOnly` and never
      // read it; here the permission is the rule, on a staff session.
      config: { permission: 'pos:checkin:update', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          'Record a staff-accepted sibling waiver. Refused when the policy does not allow it for these two children. ' +
          'Client-minted id (OD-12).',
        body: CreateWaiverSchema,
      },
    },
    async (req, reply) => {
      const actor = actorOf(req);
      const claim = await claimClientId(
        req.body.id,
        async (id) => (await app.db.select().from(supervisionWaiver).where(eq(supervisionWaiver.id, id)).limit(1))[0],
        (row) => row.operatorId === actor.operatorId && row.branchId === req.body.branchId,
      );
      if (claim.replay) {
        reply.header(REPLAY_HEADER, 'true');
        return waiverViewOf(claim.row);
      }
      const config = await supervisionConfigOf(app.db, req.body.branchId);
      return withTx(app.db, { ...opCtx(req), branchId: req.body.branchId }, 'supervision_waiver.create', (tx) =>
        recordWaiver(tx, actor, { ...req.body, id: claim.id }, config),
      );
    },
  );

  app.post(
    '/check-in-now',
    {
      config: { dynamicPermission: true },
      schema: {
        description:
          "After payment: put the registration's children in the park, link the sale, mint and print their bands — one transaction",
        body: CheckInNowSchema,
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const branchId = await saleBranchOf(app, actor.operatorId, req.body.saleId);
      await req.requirePermission('pos:checkin:update', { branchId });
      return withTx(app.db, { ...opCtx(req), branchId }, 'checkin.check_in', (tx) =>
        // SCRUM-504 — as the board's check-in-booked: a child the kiosk's sale
        // left booked prints at the till this session stands at.
        checkInNow(tx, actor, req.body, new Date(), { printAt: req.auth?.stationId ?? null }),
      );
    },
  );

  app.post(
    '/leave-as-booked',
    {
      config: { dynamicPermission: true },
      schema: {
        description: 'After payment: keep the children registered with the booked start and length; no band',
        body: LeaveAsBookedSchema,
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const branchId = await saleBranchOf(app, actor.operatorId, req.body.saleId);
      await req.requirePermission('pos:checkin:update', { branchId });
      return withTx(app.db, { ...opCtx(req), branchId }, 'checkin.leave_booked', (tx) =>
        leaveAsBooked(tx, actor, req.body),
      );
    },
  );

  await boardRoutes(app);
}

// ================================================================================
// S2-13 round 2 — THE BOARD (plan §2.3). The DropOff page's reads and writes,
// where the prototype called `getCheckIns`, `updateCheckIn`, `assignNanny`,
// `checkInFamilyBooked` and the WhatsApp connection-check mutators. Reads are
// the till's branch reads (`pos:checkin:read` on the branch); every write is
// `pos:checkin:update` on the stay's own branch, in one transaction with its
// audit rows, behind the idempotency key the client sends.
// ================================================================================

const TAB = z.enum(['registered', 'in_park', 'out']);
const CHANNEL = z.enum(['whatsapp', 'telegram', 'line']);
const SERVICE = z.enum(['none', 'drop_off', 'nanny']);
const flag = z.enum(['1', '0', 'true', 'false']).transform((v) => v === '1' || v === 'true');

const EditCheckinSchema = z
  .object({
    childName: z.string().trim().min(1).max(120).optional(),
    childAgeYears: z.number().int().min(0).max(17).optional(),
    service: SERVICE.optional(),
    bookedMinutes: z.number().int().positive().max(24 * 60).nullable().optional(),
    mayOrderFood: z.boolean().optional(),
    foodRestrictions: z.string().max(500).nullable().optional(),
    allergies: z.string().max(1000).nullable().optional(),
    nannyId: z.string().uuid().nullable().optional(),
    guardianName: z.string().trim().min(1).max(120).optional(),
    guardianPhone: z.string().max(40).nullable().optional(),
    contactChannel: CHANNEL.optional(),
  })
  .strict();

const WeekdayWeekend = z.object({ weekday: z.number().int().min(0), weekend: z.number().int().min(0) });
const BranchQuery = z.object({ branchId: z.string().uuid() });
const SupervisionConfigSchema = z.object({
  policy: z.object({
    bands: z.array(z.object({
      id: z.string(), label: z.string(), minAge: z.number(), maxAge: z.number().nullable(), requirement: SERVICE,
    })),
    siblingWaiver: z.object({ enabled: z.boolean(), guardianMinAge: z.number(), waivableRequirement: SERVICE, staffOnly: z.boolean() }),
    confirmations: z.array(z.object({ id: z.string(), translations: ConfirmationTranslationsSchema.optional(), text: z.string(), required: z.boolean(), order: z.number().int() })),
  }),
  pricing: z.object({
    oneTimeFee: WeekdayWeekend, nannyHourly: WeekdayWeekend, extraHour: WeekdayWeekend,
    fullDayHours: z.number().int(), nannyRatioSoftMax: z.number().int(), prepaidFoodUnused: z.enum(['refund', 'forfeit']),
  }),
  photoRetentionDays: z.number().int(),
});
const NannyViewSchema = z.object({ id: z.string().uuid(), name: z.string(), onShift: z.boolean(), load: z.number().int(), coveredNames: z.array(z.string()) });

/**
 * The connection check's sender: the platform's console messaging adapter,
 * writing the recipient hashed and — outside local development — only the
 * notice's length and digest, never the guardian's or the children's names
 * (SCRUM-593). The Inbox mirror still carries the full text.
 *
 * SCRUM-1207 — the guest sender: unset, exactly that console line, answering
 * `not_switched_on`; with GUEST_SMS_SENDER set, a real text whose outcome
 * the answer carries.
 */
function noticeMessenger(req: FastifyRequest): SmsSender {
  return buildGuestNoticeSender(req.log as unknown as Logger);
}

async function boardRoutes(app: App): Promise<void> {
  app.get(
    '/board',
    {
      config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "The drop-off board: the park's families grouped by registration, with the three status tabs' counts, " +
          'the unconfirmed-channel count and the nanny roster. Optional filters apply the board\'s own filter and sort.',
        querystring: BranchQuery.extend({
          tab: TAB.optional(),
          service: z.enum(['nanny', 'drop_off']).optional(),
          unconfirmed: flag.optional(),
          due: flag.optional(),
          q: z.string().max(100).optional(),
        }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await assertBranchOfOperator(app, auth.operatorId, req.query.branchId);
      const board = await boardOf(app.db, auth.operatorId, req.query.branchId);
      const { tab, service, unconfirmed, due, q } = req.query;
      if (tab || service || unconfirmed || due || q) {
        return { ...board, families: filterBoard(board.families, { tab, service, unconfirmed, due, q }) };
      }
      return board;
    },
  );

  app.get(
    '/today',
    {
      config: { permission: 'pos:checkin:read', target: { branchId: 'query.branchId' } },
      schema: {
        description: "Today screen: the drop-off and nanny children in the park now, and those still waiting",
        querystring: BranchQuery,
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      await assertBranchOfOperator(app, auth.operatorId, req.query.branchId);
      return dropOffToday(app.db, auth.operatorId, req.query.branchId);
    },
  );

  app.patch(
    '/checkins/:id',
    {
      config: { dynamicPermission: true },
      schema: {
        description:
          "Edit one child's stay — name and age (the saved child too), service, booked minutes, food and allergies, " +
          "nanny (on shift only), and the guardian's name, phone and channel. Each change is an audit row: the change log.",
        params: z.object({ id: z.string().uuid() }),
        body: EditCheckinSchema,
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const stay = await loadStay(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:update', { branchId: stay.branchId });
      const sms = noticeMessenger(req);
      return withTx(app.db, { ...opCtx(req), branchId: stay.branchId }, 'checkin.update', (tx) =>
        editCheckin(tx, actor, stay.id, req.body, { sms }),
      );
    },
  );

  app.get(
    '/checkins/:id/history',
    {
      config: { dynamicPermission: true },
      schema: {
        description: "One stay's change history, read from its audit rows",
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const stay = await loadStay(app.db, auth.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:read', { branchId: stay.branchId });
      return { entries: await checkinHistory(app.db, auth.operatorId, stay.id) };
    },
  );

  app.post(
    '/checkins/:id/nanny',
    {
      config: { dynamicPermission: true },
      schema: {
        description:
          'Assign a nanny to a child. Refused unless she is on shift now; over the suggested ratio is a warning, not a refusal.',
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ nannyId: z.string().uuid() }).strict(),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const stay = await loadStay(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:update', { branchId: stay.branchId });
      return withTx(app.db, { ...opCtx(req), branchId: stay.branchId }, 'checkin.assign_nanny', (tx) =>
        assignNanny(tx, actor, stay.id, req.body.nannyId),
      );
    },
  );

  app.post(
    '/check-in-booked',
    {
      config: { dynamicPermission: true, stationTrading: true },
      schema: {
        description:
          'Check in booked, already-paid children from the board: no payment and no sale — the band is minted on the ' +
          'sale they were paid on, and printed.',
        body: z
          .object({
            entries: z
              .array(z.object({ checkinId: z.string().uuid(), nannyId: z.string().uuid().nullable().optional() }).strict())
              .min(1)
              .max(20),
            consentAcknowledged: z.boolean().optional(),
          })
          .strict(),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const first = await loadStay(app.db, actor.operatorId, req.body.entries[0]!.checkinId);
      await req.requirePermission('pos:checkin:update', { branchId: first.branchId });
      return withTx(app.db, { ...opCtx(req), branchId: first.branchId }, 'checkin.check_in_booked', (tx) =>
        // S2-20 K1 — a child the kiosk's sale left booked prints at the till this session stands at.
        checkInBooked(tx, actor, req.body, new Date(), { printAt: req.auth?.stationId ?? null }),
      );
    },
  );

  app.post(
    '/registrations/:id/contact-test',
    {
      config: { dynamicPermission: true },
      schema: {
        description:
          "Send the guardian the connection check through the guest sender (GUEST_SMS_SENDER); the family's chip goes pending. " +
          "The answer's `delivery` is `sent` only when the text provider accepted it, `not_switched_on` when guest texts are off " +
          '(the notice went to the log only); a provider refusal is 502 MESSAGE_NOT_SENT with its error code.',
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const reg = await loadRegistration(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:update', { branchId: reg.branchId });
      const sms = noticeMessenger(req);
      return withTx(app.db, { ...opCtx(req), branchId: reg.branchId }, 'registration.contact', (tx) =>
        sendContactTest(tx, actor, reg, sms),
      );
    },
  );

  app.post(
    '/registrations/:id/contact-status',
    {
      config: { dynamicPermission: true },
      schema: {
        description: "Record the guardian's answer to the connection check: confirmed, or could not be reached",
        params: z.object({ id: z.string().uuid() }),
        body: z.object({ status: z.enum(['confirmed', 'failed']) }).strict(),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      const reg = await loadRegistration(app.db, actor.operatorId, req.params.id);
      await req.requirePermission('pos:checkin:update', { branchId: reg.branchId });
      return withTx(app.db, { ...opCtx(req), branchId: reg.branchId }, 'registration.contact', (tx) =>
        recordContactStatus(tx, actor, reg, req.body.status),
      );
    },
  );

  // --- The admin panels: supervision policy, confirmations, drop-off pricing ---

  app.put(
    '/config/policy',
    {
      config: { permission: 'catalog:package:update', target: { branchId: 'query.branchId' } },
      schema: {
        description: "Replace the branch's age bands and sibling-waiver rule (audited)",
        querystring: BranchQuery,
        response: { 200: SupervisionConfigSchema },
        body: z
          .object({
            bands: z
              .array(
                z.object({
                  id: z.string().min(1).max(100),
                  label: z.string().max(40),
                  minAge: z.number().int().min(0).max(17),
                  maxAge: z.number().int().min(0).max(99).nullable(),
                  requirement: SERVICE,
                }),
              )
              .max(20),
            siblingWaiver: z.object({
              enabled: z.boolean(),
              guardianMinAge: z.number().int().min(0).max(17),
              waivableRequirement: SERVICE,
              staffOnly: z.boolean(),
            }),
          })
          .strict(),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      return withTx(app.db, { ...opCtx(req), branchId: req.query.branchId }, 'supervision_policy.update', (tx) =>
        savePolicy(tx, actor, req.query.branchId, req.body),
      );
    },
  );

  app.put(
    '/config/confirmations',
    {
      config: { permission: 'catalog:package:update', target: { branchId: 'query.branchId' } },
      schema: {
        description: "Replace the branch's consent confirmations checklist: kept items update, new ones are created, dropped ones are archived (audited)",
        querystring: BranchQuery,
        response: { 200: SupervisionConfigSchema },
        body: z
          .object({
            items: z
              .array(
                z.object({
                  id: z.string().min(1).max(100),
                  text: z.string().max(300),
                  translations: ConfirmationTranslationsSchema.optional(),
                  required: z.boolean(),
                  order: z.number().int().min(0).max(1000),
                }),
              )
              .max(30),
          })
          .strict(),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      return withTx(app.db, { ...opCtx(req), branchId: req.query.branchId }, 'confirmation_item.update', (tx) =>
        saveConfirmations(tx, actor, req.query.branchId, req.body.items),
      );
    },
  );

  app.put(
    '/config/pricing',
    {
      config: { permission: 'catalog:package:update', target: { branchId: 'query.branchId' } },
      schema: {
        description: "Replace the branch's drop-off and nanny pricing, in satang, and the nanny ratio it warns at (audited)",
        querystring: BranchQuery,
        response: { 200: SupervisionConfigSchema },
        body: z
          .object({
            oneTimeFee: WeekdayWeekend,
            nannyHourly: WeekdayWeekend,
            extraHour: WeekdayWeekend,
            fullDayHours: z.number().int().min(1).max(24),
            nannyRatioSoftMax: z.number().int().min(1).max(50),
            prepaidFoodUnused: z.enum(['refund', 'forfeit']),
          })
          .strict(),
      },
    },
    async (req) => {
      const actor = actorOf(req);
      return withTx(app.db, { ...opCtx(req), branchId: req.query.branchId }, 'drop_off_pricing.update', (tx) =>
        savePricing(tx, actor, req.query.branchId, req.body),
      );
    },
  );
}

async function assertBranchOfOperator(app: App, operatorId: string, branchId: string): Promise<void> {
  const [row] = await app.db.select({ operatorId: branch.operatorId }).from(branch).where(eq(branch.id, branchId)).limit(1);
  if (!row || row.operatorId !== operatorId) throw errors.notFound('Branch not found');
}

async function saleBranchOf(app: App, operatorId: string, saleId: string): Promise<string> {
  const [row] = await app.db
    .select({ branchId: sale.branchId, operatorId: sale.operatorId })
    .from(sale)
    .where(eq(sale.id, saleId))
    .limit(1);
  if (!row || row.operatorId !== operatorId) throw errors.notFound('Sale not found');
  return row.branchId;
}
