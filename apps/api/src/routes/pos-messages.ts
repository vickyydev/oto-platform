import type { Logger } from 'pino';
import { z } from 'zod';
import type { App } from '../app';
import { errors } from '../lib/errors';
import {
  POS_MESSAGES_PAGE_DEFAULT,
  POS_MESSAGES_PAGE_MAX,
  POS_MESSAGE_MAX,
  insideNow,
  listPosMessages,
  searchRecipients,
  sendPosMessage,
} from '../services/pos-messages';
import { PICKUP_NOTICE_KINDS, pickupNoticeFor, pickupNoticesOf, sendPickupNotice } from '../services/pickup-notices';
import { opCtx, withTx } from '../services/tx';

/**
 * SCRUM-733 — the till's Messages tab: the texts the till sent families of
 * this branch, read back from the Inbox's storage, and a new text to a
 * registered member through the till's guest sender.
 */

const PosMessageSchema = z.object({
  id: z.string().uuid(),
  contactId: z.string().uuid().nullable(),
  memberId: z.string().uuid().nullable(),
  guestName: z.string().nullable(),
  phone: z.string().nullable(),
  kind: z.enum(['dropoff', 'booking', 'till']),
  body: z.string().nullable(),
  createdAt: z.string(),
  state: z.enum(['sent', 'delivered', 'not_sent', 'no_report']),
  reason: z.string().nullable(),
  staffName: z.string().nullable(),
  stationName: z.string().nullable(),
  pickupNotice: z.object({ notice: z.enum(PICKUP_NOTICE_KINDS), childName: z.string().nullable() }).nullable(),
});

const PickupNoticePreviewSchema = z.object({
  checkinId: z.string().uuid(),
  childName: z.string(),
  guardianName: z.string(),
  recipient: z.object({ phone: z.string(), source: z.enum(['confirmed_on_form', 'registered_member']) }).nullable(),
  endsAt: z.string().nullable(),
  options: z.array(z.object({ notice: z.enum(PICKUP_NOTICE_KINDS), label: z.string(), body: z.string() })),
  reason: z.string().nullable(),
});

const PickupNoticeStatusSchema = z.object({
  checkinId: z.string(),
  notice: z.enum(PICKUP_NOTICE_KINDS),
  createdAt: z.string(),
  state: z.enum(['sent', 'delivered', 'not_sent', 'no_report']),
  reason: z.string().nullable(),
});

const RecipientSchema = z.object({
  memberId: z.string().uuid(),
  name: z.string(),
  phone: z.string(),
});

const InsideFamilySchema = z.object({
  key: z.string(),
  memberId: z.string().uuid().nullable(),
  name: z.string(),
  phone: z.string().nullable(),
  children: z.number().int().min(0),
  kinds: z.array(z.enum(['visit', 'dropoff', 'nanny'])),
  since: z.string(),
  reason: z.string().nullable(),
});

function branchOf(branchId: string | null): string {
  if (!branchId) throw errors.badRequest('Choose a branch on this till first');
  return branchId;
}

export async function posMessageRoutes(app: App): Promise<void> {
  app.get(
    '/',
    {
      config: { permission: 'pos:member:read' },
      schema: {
        description:
          "The till's messages to families at this branch (Drop-Off checks, booking confirmations, texts from the Messages tab), newest first; or one guest's, oldest first",
        querystring: z.object({
          q: z.string().max(100).optional(),
          contactId: z.string().uuid().optional(),
          cursor: z.string().max(40).optional(),
          limit: z.coerce.number().int().min(1).max(POS_MESSAGES_PAGE_MAX).default(POS_MESSAGES_PAGE_DEFAULT),
        }),
        response: { 200: z.object({ messages: z.array(PosMessageSchema), nextCursor: z.string().nullable() }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return listPosMessages(app.db, {
        operatorId: auth.operatorId,
        branchId: branchOf(auth.branchId),
        q: req.query.q,
        contactId: req.query.contactId,
        cursor: req.query.cursor,
        limit: req.query.limit,
      });
    },
  );

  // A new text by name: the member register's search and its permission
  // (SCRUM-246), answering only a name and the member's own number.
  app.get(
    '/members',
    {
      config: { permission: 'pos:member:list' },
      schema: {
        description:
          "Find registered members to start a text by name or number (the register's search; a name and the member's own number only)",
        querystring: z.object({ q: z.string().trim().min(2).max(100) }),
        response: { 200: z.object({ members: z.array(RecipientSchema) }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      branchOf(auth.branchId);
      return { members: await searchRecipients(app.db, { operatorId: auth.operatorId, q: req.query.q }) };
    },
  );

  // The families inside the park now at this branch, to pick a recipient from.
  app.get(
    '/inside',
    {
      config: { permission: 'pos:member:read' },
      schema: {
        description:
          "The families inside the park now at this branch (today's open visits of members, Drop-Off and Nanny stays checked in): the guardian, how many children, and whether the till can write to them",
        response: { 200: z.object({ businessDate: z.string(), families: z.array(InsideFamilySchema) }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return insideNow(app.db, { operatorId: auth.operatorId, branchId: branchOf(auth.branchId) });
    },
  );

  app.post(
    '/',
    {
      config: { permission: 'pos:member:update' },
      schema: {
        description:
          'Send a text to a registered member from the till (SMS through the guest sender), only to the number the check-and-send window showed; stored in their Inbox thread with the provider’s answer',
        body: z.object({
          memberId: z.string().uuid(),
          body: z.string().min(1).max(POS_MESSAGE_MAX),
          // The number the check-and-send window showed: a member whose number
          // is no longer this one is refused 409 RECIPIENT_CHANGED, unsent.
          expectedPhone: z.string().min(1).max(40).optional(),
        }),
        response: { 200: z.object({ message: PosMessageSchema }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const branchId = branchOf(auth.branchId);
      // The answer is built inside the transaction: `withTx` stores what it
      // returns as the replay of this Idempotency-Key.
      return withTx(app.db, opCtx(req), POS_MESSAGE_OP, async (tx) => ({
        message: await sendPosMessage(
          tx,
          { accountId: auth.accountId, operatorId: auth.operatorId, branchId, stationId: auth.stationId, requestId: req.id },
          req.body,
          { log: req.log as unknown as Logger },
        ),
      }));
    },
  );

  // --- Pickup notices from the Check-in board ---------------------------------------------

  // The newest notice of each stay at this branch, for the board's cards.
  app.get(
    '/pickup-notices',
    {
      config: { permission: 'pos:checkin:read' },
      schema: {
        description:
          "The newest pickup notice of each Drop-Off or Nanny stay at this branch over the last day: which text, when, and its honest state (ids and states only)",
        response: { 200: z.object({ notices: z.array(PickupNoticeStatusSchema) }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return { notices: await pickupNoticesOf(app.db, { operatorId: auth.operatorId, branchId: branchOf(auth.branchId) }) };
    },
  );

  // What "Send pickup notice" offers for one stay: who, which number, the exact words.
  app.get(
    '/pickup-notices/:checkinId',
    {
      config: { permission: 'pos:member:read' },
      schema: {
        description:
          "A pickup notice for a child in Drop-Off or Nanny care now: the guardian, the number it goes to (the one confirmed on the form, else the member's own) and the exact words of each text on offer",
        params: z.object({ checkinId: z.string().uuid() }),
        response: { 200: PickupNoticePreviewSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const p = await pickupNoticeFor(app.db, { operatorId: auth.operatorId, branchId: branchOf(auth.branchId) }, req.params.checkinId);
      return {
        checkinId: p.checkinId,
        childName: p.childName,
        guardianName: p.guardianName,
        recipient: p.recipient,
        endsAt: p.endsAt,
        options: p.options,
        reason: p.reason,
      };
    },
  );

  app.post(
    '/pickup-notices',
    {
      config: { permission: 'pos:member:update' },
      schema: {
        description:
          "Send a pickup notice to the guardian of a child in Drop-Off or Nanny care (SMS through the till's guest sender), only with the number and the words the check-and-send window showed; stored in their Inbox thread with the provider's answer",
        body: z.object({
          checkinId: z.string().uuid(),
          notice: z.enum(PICKUP_NOTICE_KINDS),
          // The number and the words the window showed: either changed is refused 409, unsent.
          expectedPhone: z.string().min(1).max(40),
          expectedBody: z.string().min(1).max(POS_MESSAGE_MAX),
        }),
        response: { 200: z.object({ message: PosMessageSchema }) },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const branchId = branchOf(auth.branchId);
      return withTx(app.db, opCtx(req), PICKUP_NOTICE_OP, async (tx) => ({
        message: await sendPickupNotice(
          tx,
          { accountId: auth.accountId, operatorId: auth.operatorId, branchId, stationId: auth.stationId, requestId: req.id },
          req.body,
          { log: req.log as unknown as Logger },
        ),
      }));
    },
  );
}

const POS_MESSAGE_OP = 'pos.message.send';
const PICKUP_NOTICE_OP = 'pos.pickup_notice.send';
