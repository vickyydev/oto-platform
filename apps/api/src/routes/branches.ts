import { z } from 'zod';
import { and, asc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { branch, station, type BranchNoticeContact } from '@oto/db';
import type { App } from '../app';
import { AppError, errors } from '../lib/errors';
import { audit } from '../services/audit';
import { branchReach, outOfBranchScope } from '../services/access-control';
import { ClientIdSchema, REPLAY_HEADER, claimClientId } from '../services/client-id';
import {
  branchAppMappingForReach,
  reconcileBranchesWithApp,
  syncBranchRenameToApp,
  syncNewBranchToApp,
} from '../services/oto-app-branches';
import { loadBranchForOperator } from '../services/fleet';
import { gateEventsForBand, GATE_EVENTS_LIMIT } from '../services/gate-events';
import { liveOccupancy } from '../services/occupancy';
import { createMissingTemplates } from '../services/print';
import { opCtx, withTx } from '../services/tx';
import { GATE_EVENT_KINDS, LiveOccupancyViewSchema, normalizePhone } from '@oto/shared';
import { contactOf } from '../services/inbox/handover-notice';
import { assertArchiveAllowed, lockActiveOrganisation, lockBranchForArchive } from '../services/organisation-archive';

/** SCRUM-674 — one band's gate journal at one park. */
const GateEventsSchema = z.object({
  events: z.array(z.object({
    id: z.string().uuid(), bandId: z.string().uuid(), bandShortCode: z.string().nullable(), bandKind: z.string(),
    kind: z.enum(GATE_EVENT_KINDS), at: z.string().datetime(), clockTrusted: z.boolean(),
    stationId: z.string().uuid(), stationName: z.string(), direction: z.string().nullable(), side: z.string().nullable(),
    reason: z.string().nullable(), alarm: z.string().nullable(), exitWithoutEntry: z.boolean(), revoked: z.boolean(), offline: z.boolean(),
  }).strict()),
  limit: z.number().int().positive(),
  truncated: z.boolean(),
}).strict();

const HoursClockSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'HH:MM');
const HoursDaySchema = z.object({ open: HoursClockSchema, close: HoursClockSchema }).strict().nullable().optional();
const OpeningHoursSchema = z.object({
  mon: HoursDaySchema, tue: HoursDaySchema, wed: HoursDaySchema, thu: HoursDaySchema,
  fri: HoursDaySchema, sat: HoursDaySchema, sun: HoursDaySchema,
}).strict().nullable();
// Treat identifiers as text to preserve leading zeroes. Receipt fields are one line each.
const receiptField = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u).nullable().optional();
const receiptCompanyFields = { legalName: receiptField(160), taxBranchNumber: receiptField(32), taxId: receiptField(64) };

/**
 * SCRUM-823 — who an inbox hand-over notice goes to at this park: the
 * birthday manager on duty, or the GM. The OTO App user the bell notice is
 * addressed to, and the number the WhatsApp or Telegram ping goes to (E.164
 * once saved). Either may be left out; with neither the setting is cleared.
 */
const NoticeContactSchema = z
  .object({
    name: z.string().trim().max(120).nullable(),
    appUserId: z
      .string()
      .trim()
      .max(64)
      .regex(/^[A-Za-z0-9-]*$/, 'an OTO App user id')
      .nullable(),
    phone: z.string().trim().max(32).nullable(),
    channel: z.enum(['whatsapp', 'telegram']),
  })
  .strict();
const BusinessDayStartSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, 'HH:MM or HH:MM:SS');
const AppSyncStatusSchema = z.enum(['PENDING', 'SUCCESS', 'FAILED', 'APP_ONLY']).nullable();
const AppMapResultSchema = z.object({
  appBranchId: z.string().nullable(),
  appBranchName: z.string().nullable(),
  status: AppSyncStatusSchema,
  mappedBy: z.enum(['core_branch_id', 'name', 'created']).nullable(),
  reason: z.enum(['app_not_installed', 'no_app_anchor', 'ambiguous_name']).nullable(),
});
const AppMappingSchema = z.object({
  installed: z.boolean(),
  branches: z.array(z.object({
    branchId: z.string().uuid(), branchName: z.string(),
    appBranchId: z.string().nullable(), appBranchName: z.string().nullable(),
    status: AppSyncStatusSchema, error: z.string().nullable(),
  })),
  appOnly: z.array(z.object({ appBranchId: z.string(), appBranchName: z.string(), status: AppSyncStatusSchema })),
});
const AppIdCaseSchema = z.object({
  appBranchId: z.string(), appBranchName: z.string(), coreBranchId: z.string(),
  canonical: z.string(), heldBy: z.string().nullable(),
});
const AppReconcileSchema = z.object({
  installed: z.boolean(), alreadyMapped: z.number().int().nonnegative(),
  matchedByName: z.array(z.object({ branchId: z.string().uuid(), branchName: z.string(), appBranchId: z.string(), appBranchName: z.string() })),
  created: z.array(z.object({ branchId: z.string().uuid(), branchName: z.string(), appBranchId: z.string() })),
  appOnly: z.array(z.object({ appBranchId: z.string(), appBranchName: z.string(), marked: z.boolean() })),
  ambiguous: z.array(z.object({ appBranchId: z.string(), appBranchName: z.string(), why: z.enum(['two_app_rows', 'two_platform_branches']) })),
  unmapped: z.array(z.object({ branchId: z.string().uuid(), branchName: z.string(), reason: z.enum(['no_app_anchor', 'ambiguous_name']) })),
  caseLowered: z.array(AppIdCaseSchema), caseCollisions: z.array(AppIdCaseSchema),
  writes: z.number().int().nonnegative(),
});

/** A contact as the editor sent it, as the column keeps it: the phone in E.164, empty fields as null. */
function noticeContactToStore(c: z.infer<typeof NoticeContactSchema> | null): BranchNoticeContact | null {
  if (c === null) return null;
  const phoneRaw = c.phone?.trim() ? c.phone.trim() : null;
  const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
  if (phoneRaw && !phone) throw new AppError(400, 'PHONE_INVALID', 'Enter the phone as a full number, for example +66 81 234 5678');
  const appUserId = c.appUserId?.trim() ? c.appUserId.trim() : null;
  if (!appUserId && !phone) return null;
  return { name: c.name?.trim() ? c.name.trim() : null, appUserId, phone, channel: c.channel };
}

/** SCRUM-27 — branches (with timezone) under the caller's operator. */
export async function branchRoutes(app: App): Promise<void> {
  app.get(
    '/',
    {
      config: { permission: 'admin:branch:read' },
      schema: {
        description:
          'List branches the caller holds (archived hidden unless includeArchived). SCRUM-823 — the notice contacts ' +
          '(a person\'s phone) only where the caller holds admin:branch:update; null elsewhere.',
        querystring: z.object({ includeArchived: z.coerce.boolean().default(false) }),
        response: { 200: z.object({ branches: z.array(z.object({
          id: z.string().uuid(), name: z.string(), code: z.string(), timezone: z.string(),
          address: z.string().nullable(), country: z.string().nullable(),
          legalName: z.string().nullable(), taxBranchNumber: z.string().nullable(), taxId: z.string().nullable(),
          // Older JSONB rows have no shape constraint. Read them honestly;
          // only a new hours write is validated against the weekly format.
          openingHours: z.unknown().nullable(), businessDayStart: z.string(), archived: z.boolean(),
          /** SCRUM-805 — the station whose kitchen and bar printers receive party slips; null until the park names one. */
          partySlipsStationId: z.string().uuid().nullable(),
          /**
           * SCRUM-823 — who a Birthdays & Events advice hand-over tells here; null until the park names
           * them, and null for a caller without `admin:branch:update` at the park (a person's own phone).
           */
          birthdayManagerContact: NoticeContactSchema.nullable(),
          gmContact: NoticeContactSchema.nullable(),
        })) }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      /**
       * SCRUM-249 — the list is what this caller HOLDS, not what the operator
       * owns. This is the picker the console builds its branch switcher from,
       * so an unfiltered list is a manager being offered a branch they cannot
       * work in and the name of a site they have no business knowing about.
       * An operator administrator's reach is every branch and is unchanged.
       */
      const effective = await req.effectivePermissions();
      const reach = branchReach(effective, 'admin:branch:read', auth.operatorId);
      if (reach.kind === 'branches' && reach.branchIds.length === 0) return { branches: [] };
      /**
       * SCRUM-823 — the notice contacts carry a person's own phone (the
       * birthday manager's, the GM's). Every till login holds
       * `admin:branch:read` (READ_COUNTER), so the list gives them only to
       * whoever may edit them at that park, `admin:branch:update`; anyone else
       * reads null.
       */
      const editReach = branchReach(effective, 'admin:branch:update', auth.operatorId);
      const mayReadContacts = (branchId: string) => editReach.kind === 'operator' || editReach.branchIds.includes(branchId);

      const clauses: SQL[] = [eq(branch.operatorId, auth.operatorId)];
      if (!req.query.includeArchived) clauses.push(isNull(branch.archivedAt));
      if (reach.kind === 'branches') clauses.push(inArray(branch.id, reach.branchIds));
      const rows = await app.db
        .select()
        .from(branch)
        .where(and(...clauses))
        .orderBy(asc(branch.createdAt));
      return {
        branches: rows.map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          timezone: b.timezone,
          address: b.address,
          legalName: b.legalName,
          taxBranchNumber: b.taxBranchNumber,
          taxId: b.taxId,
          openingHours: b.openingHours,
          // When the trading day starts (SCRUM-308): the till prices on it, so the
          // till must know it. "00:00:00" as Postgres renders a time column.
          businessDayStart: b.businessDayStart,
          country: b.country,
          archived: b.archivedAt !== null,
          partySlipsStationId: b.partySlipsStationId,
          birthdayManagerContact: mayReadContacts(b.id) ? contactOf(b.birthdayManagerContact) : null,
          gmContact: mayReadContacts(b.id) ? contactOf(b.gmContact) : null,
        })),
      };
    },
  );

  app.post(
    '/',
    {
      config: { permission: 'admin:branch:create', target: { operator: true } },
      schema: {
        description:
          'Create a branch. An optional body id names it (SCRUM-270): the same id again answers ' +
          'with that branch under x-oto-replay; an id naming another record is refused 409 ID_IN_USE.',
        body: z.object({
          /** Optional, client-minted (OD-12). Absent, the platform mints one as before. */
          id: ClientIdSchema.optional(),
          name: z.string().min(1),
          code: z
            .string()
            .min(2)
            .regex(/^[a-z0-9-]+$/, 'lowercase slug'),
          timezone: z.string().default('Asia/Bangkok'),
          country: z.string().optional(),
          address: z.string().optional(),
          ...receiptCompanyFields,
        }),
        response: { 200: z.object({ id: z.string().uuid(), otoApp: AppMapResultSchema.nullable() }) },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      const { id: sentRaw, ...fields } = req.body;
      /**
       * Lower case at the claim, before the id names anything (S2-17b round
       * 1). `core.branch.id` reads back in lower case whatever was sent, but
       * the OTO App's `core_branch_id` is text and matches case-sensitively:
       * an upper-case id carried through would put the park outside the seam
       * and outside the views the till reads the app's events through. The
       * answer then names the branch the way every later read of it will.
       */
      const sentId = sentRaw?.toLowerCase();
      const claim = await claimClientId(
        sentId,
        async (id) => (await app.db.select().from(branch).where(eq(branch.id, id)).limit(1))[0],
        (row) => row.operatorId === auth.operatorId,
      );
      if (claim.replay) {
        // Nothing is written, so there is nothing new to say about the OTO
        // App's row: the answer that opened the branch said it, and
        // `GET /branches/oto-app` reads it at any time.
        reply.header(REPLAY_HEADER, 'true');
        return { id: claim.id, otoApp: null };
      }
      const id = claim.id;
      // Everything the operator's estate is judged by hangs off a branch row,
      // so it arrives with the record of who opened it or not at all.
      return withTx(app.db, opCtx(req), 'branch.create', async (tx) => {
        await lockActiveOrganisation(tx, auth.operatorId);
        await tx.insert(branch).values({ id, operatorId: auth.operatorId, ...fields });
        /**
         * The OTO App's own branch list, in the same transaction (SCRUM-268).
         * A park that exists here and not there is a park whose staff open the
         * app onto screens that answer with nothing — and the two lists were
         * only ever kept in step by somebody remembering to do it twice.
         *
         * It cannot fail the branch: when the app is not installed, not
         * anchored in this operator, or carries two rows that could be this
         * park, the reason comes back on the answer and on the audit row
         * instead. Opening a park does not depend on another application.
         */
        const otoApp = await syncNewBranchToApp(
          tx,
          { actorAccountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id },
          {
            branchId: id,
            name: fields.name,
            address: fields.address ?? null,
            timezone: fields.timezone,
          },
        );
        /**
         * Something to open on Print Templates from the first minute (SCRUM-707).
         * They print what a branch with no rows prints, so a new park's paper is
         * unchanged, and a clone into it replaces them while they are untouched.
         */
        await createMissingTemplates(
          tx,
          { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id },
          id,
        );
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: id,
          action: 'branch.create',
          entityType: 'branch',
          entityId: id,
          after: { ...fields, otoApp },
          requestId: req.id,
        });
        return { id, otoApp };
      });
    },
  );

  app.get(
    '/oto-app',
    {
      config: { permission: 'admin:branch:read' },
      schema: {
        description: "Each branch's row in the OTO App: mapped, app-only, or not mapped and why",
        response: { 200: AppMappingSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      // Cut to what this caller holds, for the reason in the service: a
      // manager passes a no-target guard on their own session branch, and the
      // other park's name is exactly what `GET /branches` keeps off their
      // screen.
      const reach = branchReach(await req.effectivePermissions(), 'admin:branch:read', auth.operatorId);
      return branchAppMappingForReach(app.db, auth.operatorId, reach);
    },
  );

  app.post(
    '/oto-app/reconcile',
    {
      config: { permission: 'admin:branch:update', target: { operator: true } },
      schema: {
        description:
          'Join the OTO App branch rows that already exist to this operator\'s branches (SCRUM-268). Idempotent: a second run writes nothing.',
        response: { 200: AppReconcileSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      /**
       * `admin:branch:update` is the nearest existing permission — there is no
       * `admin:branch:manage` — and it is the right one: renaming a park is
       * the operator's act, not a branch manager's (they hold none of it), and
       * this writes across every branch at once.
       *
       * The reach is asked as well as the guard, because the guard falls back
       * to the session branch and would pass somebody holding this at ONE
       * branch, who would then sweep the whole estate. An operator-wide act
       * needs operator-wide reach.
       */
      const reach = branchReach(
        await req.effectivePermissions(),
        'admin:branch:update',
        auth.operatorId,
      );
      if (reach.kind !== 'operator') {
        throw outOfBranchScope(
          'Reconciling the OTO App branch list changes every branch of this operator, and you hold admin:branch:update at only some of them',
        );
      }
      return withTx(app.db, opCtx(req), 'branch.oto_app_reconcile', async (tx) =>
        reconcileBranchesWithApp(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          requestId: req.id,
        }),
      );
    },
  );

  app.patch(
    '/:id',
    {
      config: { permission: 'admin:branch:update', target: { branchId: 'params.id' } },
      schema: {
        description:
          'Update or archive a branch. SCRUM-805 — `partySlipsStationId` names the station whose kitchen and bar ' +
          'printers receive the party slips (one of this branch\'s live stations), or null to name none; refused 400 ' +
          'STATION_NOT_AT_BRANCH for any other station. SCRUM-823 — `birthdayManagerContact` and `gmContact` name who an ' +
          'inbox Birthdays & Events hand-over tells (an OTO App user and a phone, E.164 once saved); a phone that is ' +
          'not a number is refused 400 PHONE_INVALID, and a contact with neither is cleared.',
        params: z.object({ id: z.string().uuid() }),
        body: z
          .object({
            name: z.string().min(1).optional(),
            timezone: z.string().optional(),
            country: z.string().optional(),
            address: z.string().optional(),
            ...receiptCompanyFields,
            archived: z.boolean().optional(),
            confirmName: z.string().optional(),
            openingHours: OpeningHoursSchema.optional(),
            businessDayStart: BusinessDayStartSchema.optional(),
            partySlipsStationId: z.string().uuid().nullable().optional(),
            birthdayManagerContact: NoticeContactSchema.nullable().optional(),
            gmContact: NoticeContactSchema.nullable().optional(),
          })
          .strict(),
        response: { 200: z.object({
          ok: z.literal(true),
          otoApp: z.object({ appBranchId: z.string(), appBranchName: z.string() }).nullable(),
        }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const [before] = await app.db
        .select()
        .from(branch)
        .where(and(eq(branch.id, req.params.id), eq(branch.operatorId, auth.operatorId)))
        .limit(1);
      if (!before) throw errors.notFound('Branch not found');
      const { archived, confirmName, birthdayManagerContact, gmContact, ...rest } = req.body;
      const patch: Partial<typeof branch.$inferInsert> = { ...rest };
      // SCRUM-823 — the notice contacts, the phone in E.164; a contact naming nobody is cleared.
      if (birthdayManagerContact !== undefined) patch.birthdayManagerContact = noticeContactToStore(birthdayManagerContact);
      if (gmContact !== undefined) patch.gmContact = noticeContactToStore(gmContact);
      if (archived !== undefined) patch.archivedAt = archived ? new Date() : null;
      if (rest.partySlipsStationId) {
        // SCRUM-805 — only a live station standing in this park prints its party slips.
        const [named] = await app.db
          .select({ id: station.id })
          .from(station)
          .where(
            and(
              eq(station.id, rest.partySlipsStationId),
              eq(station.branchId, before.id),
              eq(station.operatorId, auth.operatorId),
              isNull(station.archivedAt),
            ),
          )
          .limit(1);
        if (!named) {
          throw new AppError(400, 'STATION_NOT_AT_BRANCH', "Name one of this park's stations for its party slips");
        }
      }
      return withTx(app.db, opCtx(req), 'branch.update', async (tx) => {
        const current = archived === true ? await lockBranchForArchive(tx, auth.operatorId, before.id) : before;
        if (archived === true) await assertArchiveAllowed(tx, {
          operatorId: auth.operatorId, branchId: current.id, name: current.name, confirmName,
        });
        const [after] = await tx.update(branch).set(patch).where(eq(branch.id, req.params.id)).returning();
        // The platform's branch is the record, so its app row follows the name
        // (SCRUM-268) — by id, in this transaction, and only when the name
        // actually moved.
        const otoApp =
          rest.name !== undefined && rest.name !== current.name
            ? await syncBranchRenameToApp(
                tx,
                { actorAccountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id },
                // The id as the database spells it, not as the URL did.
                { branchId: current.id, name: rest.name },
              )
            : null;
        await audit.record(tx, {
          actorAccountId: auth.accountId,
          operatorId: auth.operatorId,
          branchId: req.params.id,
          action: 'branch.update',
          entityType: 'branch',
          entityId: req.params.id,
          before: current,
          after: { ...after, otoApp },
          requestId: req.id,
        });
        return { ok: true as const, otoApp };
      });
    },
  );

  app.get(
    '/:id/occupancy',
    {
      /**
       * S2-12 round 4 — the till's occupancy chip. `pos:checkin:read` because
       * who is in the park is the floor's question (S2-13's permission family),
       * and every counter role holds it through `READ_COUNTER`; the target is
       * the branch in the path, so a branch-scoped account reads its own park
       * and is refused another's.
       */
      config: { permission: 'pos:checkin:read', target: { branchId: 'params.id' } },
      schema: {
        description:
          'Live occupancy at a branch: adults counted from committed gate passages since the trading day started, ' +
          'children on regular tickets while an adult of the same sale is inside, and whether the gate behind the ' +
          'count has been heard from recently enough to believe it (stale, with asOf).',
        params: z.object({ id: z.string().uuid() }),
        response: { 200: LiveOccupancyViewSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return liveOccupancy(app.db, { operatorId: auth.operatorId, branchId: req.params.id });
    },
  );

  app.get(
    '/:id/gate-events',
    {
      /**
       * SCRUM-674 — the same permission as the count these passages make: who
       * came through this park's gate is the floor's question. A read that
       * counts nothing, so it is not `stationTrading`.
       */
      config: { permission: 'pos:checkin:read', target: { branchId: 'params.id' } },
      schema: {
        description:
          `One band's gate journal at this park, newest first: every entry, exit, refusal, timeout and alarm at this park's gate stations, at most ${GATE_EVENTS_LIMIT}. ` +
          'The band is named by its full or short code in `band`; the answer names it by its short code and never its signed code. A passage whose box clock was not trusted is placed at the moment the cloud took it (`clockTrusted` false), as the occupancy count places it. Reads only. A code that names no band of this operator answers an empty journal.',
        params: z.object({ id: z.string().uuid() }),
        querystring: z.object({ band: z.string().trim().min(1).max(80) }).strict(),
        response: { 200: GateEventsSchema },
      },
    },
    async (req, reply) => {
      const auth = req.requireAuth();
      reply.header('cache-control', 'private, no-store');
      // The guard asked at this id; a grant at operator scope says yes to any id, so it is loaded inside the operator.
      const br = await loadBranchForOperator(app.db, auth.operatorId, req.params.id);
      // A read-only transaction: Postgres itself refuses this path anything but a read.
      return app.db.transaction(
        (tx) => gateEventsForBand(tx, { operatorId: auth.operatorId, branchId: br.id, key: req.query.band }),
        { accessMode: 'read only' },
      );
    },
  );
}
