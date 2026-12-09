import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import {
  EventAttendeeCreateBodySchema,
  EventAttendeeWriteAnswerSchema,
  EventCheckinAnswerSchema,
  EventCheckinBodySchema,
  EventCheckinParamsSchema,
  EventCheckoutBodySchema,
  EventReprintBodySchema,
  EventCalendarAnswerSchema,
  EventCalendarQuerySchema,
  EventDayAnswerSchema,
  EventDetailAnswerSchema,
  EventPassOpenAnswerSchema,
  EventPassOpenBodySchema,
  EventPassSellBodySchema,
  EventPassesAnswerSchema,
  EventRosterAnswerSchema,
  EventsDateQuerySchema,
  EventsDayQuerySchema,
  type Permission,
} from '@oto/shared';
import type { App } from '../app';
import { eventById, eventPassesFor, eventRoster, eventsForDay } from '../services/events';
import { eventsCalendar } from '../services/events-calendar';
import { addEventAttendee, openEventPass, readEventPass, sellEventPass } from '../services/event-writes';
import { checkInEventAttendee, checkOutEventAttendee, reprintEventBands } from '../services/event-checkins';
import { queueDrawerKick } from '../services/payments/drawer';
import type { ActorContext } from '../services/sale';
import { opCtx } from '../services/tx';

/**
 * S2-20 E1 — THE EVENTS READ SEAM (SCRUM-217; plan
 * docs/progress/plans/events-kiosk/PLAN.md §9 E1, §10).
 *
 * The OTO App's events, camps and parties as the POS reads them: the day's
 * list (the header Events tab and the Check-in board's Events tab), one
 * event, the passes the till sells and one event's roster on a day. Read-only
 * — the writes (attendees, passes, check-ins, the party tab) are E2 to E4.
 *
 * Branch-scoped like every platform route: `pos:event:read` is checked at the
 * branch in the query, and the service loads that branch inside the caller's
 * operator before the OTO App's views are asked, so an id from another park or
 * operator answers nothing it should not. 503 `EVENTS_SEAM_NOT_GRANTED` when
 * the deployment has the seam but this api may not read it — never an empty
 * list that would say "nothing on today".
 */

const EventParams = z.object({ id: z.string().uuid() });
const EventPassParams = z.object({ id: z.string().uuid(), attendeeId: z.string().uuid() });
const EventPassQuery = z.object({ branchId: z.string().uuid() });

/**
 * The acting account, with the scope check for the branch the write turns out
 * to be for — the same shape the sales routes build, because a pass is a sale
 * and `commitSale` asks it again when the branch is settled.
 */
function actorOf(req: FastifyRequest, permission: Permission): ActorContext {
  const auth = req.requireAuth();
  return {
    accountId: auth.accountId,
    operatorId: auth.operatorId,
    branchId: auth.branchId,
    requestId: req.id,
    assertBranchAllowed: async (branchId: string) => {
      await req.requirePermission(permission, { branchId });
    },
  };
}

/** The press: the body's action id, else the header's. */
function actionIdOf(req: FastifyRequest, bodyActionId: string | undefined): string | undefined {
  const header = req.headers['x-oto-action-id'];
  return bodyActionId ?? (typeof header === 'string' && header.length <= 200 ? header : undefined);
}

export async function eventRoutes(app: App): Promise<void> {
  const deps = (req: FastifyRequest) => ({ db: app.db, directory: app.otoAppDirectory, log: req.log });

  // --- Writes (S2-20 E2) -------------------------------------------------------

  app.post(
    '/:id/attendees',
    {
      config: {
        permission: 'pos:event:attendee_create',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          'Add a child to an event where no money is taken at the door (`addEventAttendee`): a party walk-up, whose ' +
          "party-guest price goes on the party's tab, or a child on a free event. A camp or event that costs money is " +
          'refused 409 EVENT_PASS_NEEDS_PAYMENT with nothing written — it is sold at /passes. A camp walk-up is ' +
          'registered for today, or with `registerProperly` for every remaining camp day; the note is stamped with who ' +
          "added the child. The child is then written to the OTO App under the till's `attendeeId`: the answer says " +
          'whether the app has them (`syncState`). The same attendee id again answers what it made, under x-oto-replay.',
        params: EventParams,
        body: EventAttendeeCreateBodySchema,
        response: { 200: EventAttendeeWriteAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:event:attendee_create');
      const { answer } = await addEventAttendee(
        deps(req),
        opCtx(req),
        actor,
        req.params.id,
        { ...req.body, actionId: actionIdOf(req, req.body.actionId) },
      );
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/passes',
    {
      config: {
        permission: 'pos:event:pass_sell',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          "Sell a camp or event pass (`sellEventPass`): an ordinary sale of one child's flat entry, priced from the " +
          "event at the day's rate mode (never tiered), committed and paid with the tender in ONE transaction — so no " +
          'child is added without the money, and no money is taken without the child. A party (its guests ride the ' +
          'tab) and a free event are refused. So is a card or a QR (409 EVENT_PASS_TENDER_ROUTED): this call counts as ' +
          'confirmation that the money was taken, and those answer later, so they go by /passes/open. The sale prints ' +
          "its receipt like any other; the child is then written to the OTO App under the till's `attendeeId` " +
          '(`syncState`). The same attendee id again answers what it made.',
        params: EventParams,
        body: EventPassSellBodySchema,
        response: { 200: EventAttendeeWriteAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:event:pass_sell');
      const { answer, drawerKick } = await sellEventPass(
        deps(req),
        opCtx(req),
        actor,
        req.params.id,
        { ...req.body, actionId: actionIdOf(req, req.body.actionId) },
      );
      // Cash in the till opens the till, once the money is committed (S2-10a O-4).
      if (drawerKick) await queueDrawerKick(app.db, opCtx(req), actor, drawerKick);
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );
  app.post(
    '/:id/passes/open',
    {
      config: {
        permission: 'pos:event:pass_sell',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
      },
      schema: {
        description:
          'Ring up a camp or event pass that is paid by a tender that answers later, a QR or a card: the sale is ' +
          'committed in `tendering` and the child is held beside it, with no money taken and no roster entry. The ' +
          'tender then goes on `POST /payments/attempts`, routed by the station like any sale, and the child lands ' +
          'on the roster in the transaction that closes the sale, whoever closes it. Voiding the sale lets the child ' +
          'go. The same attendee id again answers the same sale as it stands now.',
        params: EventParams,
        body: EventPassOpenBodySchema,
        response: { 200: EventPassOpenAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:event:pass_sell');
      const answer = await openEventPass(deps(req), opCtx(req), actor, req.params.id, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.get(
    '/:id/passes/:attendeeId',
    {
      config: {
        permission: 'pos:event:pass_sell',
        target: { branchId: 'query.branchId' },
      },
      schema: {
        description:
          'What a pass opened for a QR or a card came to, read once its tender has answered: the child on the roster ' +
          'and the sale that paid. Refused 409 EVENT_PASS_NOT_PAID while the sale is still waiting for its money, and ' +
          '409 EVENT_PASS_RELEASED once the sale was voided.',
        params: EventPassParams,
        querystring: EventPassQuery,
        response: { 200: EventAttendeeWriteAnswerSchema },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:event:pass_sell');
      return readEventPass(app.db, actor, {
        branchId: req.query.branchId,
        eventId: req.params.id,
        attendeeId: req.params.attendeeId,
      });
    },
  );

  // --- Check-in, check-out and reprint (S2-20 E3) ----------------------------------

  app.post(
    '/:id/attendees/:attendeeId/checkin',
    {
      config: {
        permission: 'pos:event:checkin',
        target: { branchId: 'body.branchId' },
        // A box fact on the box lane: a station the Console forced offline is
        // refused here, and the till checks the child in through its box.
        stationTrading: true,
        // The check-in id in the body IS this press's replay key (`replayOf`),
        // decided against now: a check-in the OTO App took back since is told
        // so, never replayed from the store with its revoked bands (E5R-1).
        replaysByOwnId: true,
      },
      schema: {
        description:
          "Check a child in at an event for the branch's business date (`checkInEventAttendee`): a kid band always and " +
          'a parent band when the parent is attending, minted and signed by the band service and printed at the station ' +
          '(a device that is no station checks in and prints nothing). No supervision gate — events are not drop-off. ' +
          'Refused 409 EVENT_ALREADY_CHECKED_IN when the child is already in for the day (here or in the OTO App), and ' +
          '409 EVENT_NOT_REGISTERED_TODAY for a camp child not registered for the day. The check-in is then written to ' +
          "the OTO App under the till's `checkinId` (`syncState`); the same id again answers what it made, decided " +
          'now — 409 EVENT_CHECKIN_TAKEN_BACK once the OTO App took it back and the child was checked in since. The ' +
          '`checkinId` is the replay key: an `Idempotency-Key` is not stored for this route.',
        params: EventCheckinParamsSchema,
        body: EventCheckinBodySchema,
        response: { 200: EventCheckinAnswerSchema },
      },
    },
    async (req, reply) => {
      const actor = actorOf(req, 'pos:event:checkin');
      const { answer } = await checkInEventAttendee(deps(req), opCtx(req), actor, req.params.id, req.params.attendeeId, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );

  app.post(
    '/:id/attendees/:attendeeId/checkout',
    {
      config: { permission: 'pos:event:checkin', target: { branchId: 'body.branchId' }, stationTrading: true },
      schema: {
        description:
          "Check a child out of an event for the branch's business date (`checkOutEventAttendee`): refused 409 " +
          'EVENT_NOT_CHECKED_IN or EVENT_ALREADY_CHECKED_OUT unless the child is in and not yet out. A child the OTO App ' +
          "checked in is mirrored on the POS as they check out. Kept on the POS: the OTO App's directory has no " +
          'check-out write yet.',
        params: EventCheckinParamsSchema,
        body: EventCheckoutBodySchema,
        response: { 200: EventCheckinAnswerSchema },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:event:checkin');
      const { answer } = await checkOutEventAttendee(deps(req), opCtx(req), actor, req.params.id, req.params.attendeeId, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      return answer;
    },
  );

  app.post(
    '/:id/attendees/:attendeeId/reprint',
    {
      config: { permission: 'pos:event:checkin', target: { branchId: 'body.branchId' }, stationTrading: true },
      schema: {
        description:
          "Reprint today's event bands at a station (`handleEventReprint`): the same bands, ids and codes on fresh paper, " +
          'each a copy naming the original print. Only while the child is checked in and not out; a check-in with no ' +
          'band yet is issued its bands here, once.',
        params: EventCheckinParamsSchema,
        body: EventReprintBodySchema,
        response: { 200: EventCheckinAnswerSchema },
      },
    },
    async (req) => {
      const actor = actorOf(req, 'pos:event:checkin');
      const { answer } = await reprintEventBands(deps(req), opCtx(req), actor, req.params.id, req.params.attendeeId, {
        ...req.body,
        actionId: actionIdOf(req, req.body.actionId),
      });
      return answer;
    },
  );

  app.get(
    '/',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "The branch's events on a day — today's business date unless `date` is given: parties, camps and one-off " +
          'events, sorted by start time, a camp on every day of its range. Each carries its registered children with ' +
          "that day's check-in state, their place on the day's roster (in, out, outstanding, not today) and the " +
          'roster counts. Archived events are left out. `type` narrows to one kind.',
        querystring: EventsDayQuerySchema,
        response: { 200: EventDayAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return eventsForDay(app.db, {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
        date: req.query.date,
        type: req.query.type,
        now: new Date(),
      });
    },
  );

  app.get(
    '/calendar',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — the branch's events between two dates (both counted, at most 42 days): one row per day " +
          'each is listed on (a camp on every day of its range), with its time, package name, kids and adults, ' +
          'booking label and number, and every day with its weekday or weekend rate. The same source as the ' +
          "day's list; cancelled rows included, archived events left out. No family's name, phone number or note.",
        querystring: EventCalendarQuerySchema,
        response: { 200: EventCalendarAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return eventsCalendar(app.db, {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
        from: req.query.from,
        to: req.query.to,
        ...(req.query.type ? { type: req.query.type } : {}),
      });
    },
  );

  app.get(
    '/passes',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          'The event passes the till sells on a day: each camp whose range covers the day and each one-off event on ' +
          'the day or later, at its flat weekday/weekend entry price in satang. Never a party (its guests ride the ' +
          'party tab) and never an event the OTO App has no price for. Sorted by date, then start time.',
        querystring: EventsDateQuerySchema,
        response: { 200: EventPassesAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return eventPassesFor(app.db, {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
        date: req.query.date,
        now: new Date(),
      });
    },
  );

  app.get(
    '/:id',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "One of the branch's events with every registered child and every day's check-ins; the roster places and " +
          'counts are for `date`, today by default. 404 for an event of another branch or operator.',
        params: EventParams,
        querystring: EventsDateQuerySchema,
        response: { 200: EventDetailAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return eventById(app.db, {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
        eventId: req.params.id,
        date: req.query.date,
        now: new Date(),
      });
    },
  );

  app.get(
    '/:id/roster',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "One event's roster on a day, today by default: its children with that day's check-ins, the headline " +
          'counts (arrived, expected, in, outstanding, all) and the ids in each group — checked in, checked out, ' +
          'outstanding and, on a camp, not registered for the day. 404 for an event of another branch or operator.',
        params: EventParams,
        querystring: EventsDateQuerySchema,
        response: { 200: EventRosterAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      return eventRoster(app.db, {
        operatorId: auth.operatorId,
        branchId: req.query.branchId,
        eventId: req.params.id,
        date: req.query.date,
        now: new Date(),
      });
    },
  );
}
