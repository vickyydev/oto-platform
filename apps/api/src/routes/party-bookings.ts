import type { FastifyRequest } from 'fastify';
import {
  PartyBookingAnswerSchema,
  PartyBookingBodySchema,
  PartyBookingPackagesAnswerSchema,
  PartyBookingPackagesQuerySchema,
} from '@oto/shared';
import type { App } from '../app';
import { createPartyBooking, listBookingPackages, type PartyBookingActor } from '../services/party-booking';
import { opCtx } from '../services/tx';

/**
 * SCRUM-1200 — A BIRTHDAY PARTY BOOKED AT THE POS (plan
 * docs/progress/plans/birthday-pos-booking, CONTRACT.md §3.3).
 *
 *   GET  /parties/booking/packages   the OTO App's birthday packages, priced for one date
 *   POST /parties/bookings           make the party in the OTO App, with its booking number
 *
 * Both need `pos:party:book` at the branch the till names: anyone who can sell
 * at a till. The party is the OTO App's; the api keeps only the audit row. The
 * till's id names the party, so the same id again answers what it made (under
 * `x-oto-replay`) and makes nothing.
 */

function actorOf(req: FastifyRequest): PartyBookingActor {
  const auth = req.requireAuth();
  return { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id, stationId: auth.stationId };
}

export async function partyBookingRoutes(app: App): Promise<void> {
  const deps = (req: FastifyRequest) => ({ db: app.db, directory: app.otoAppDirectory, log: req.log });

  app.get(
    '/booking/packages',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — the OTO App's active birthday packages for this branch, each priced for the date asked " +
          'about: the weekend price on a Saturday, a Sunday or a branch holiday, else the weekday price (the rule ' +
          'the party settlement uses). Money in satang. 409 PARTY_BRANCH_NOT_MAPPED when the branch has no OTO App ' +
          'branch; 503 PARTY_BOOKING_UNAVAILABLE when the OTO App did not answer. Needs pos:party:book at the branch.',
        querystring: PartyBookingPackagesQuerySchema,
        response: { 200: PartyBookingPackagesAnswerSchema },
      },
    },
    async (req) => listBookingPackages(deps(req), actorOf(req), req.query),
  );

  app.post(
    '/bookings',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          'SCRUM-1200 — book a birthday party at the till. The party is made in the OTO App (its Events calendar ' +
          'and BEO) with one of its birthday packages, a booking number, the status the app uses for an upcoming ' +
          "party, the host's phone (required; normalised to E.164, default region TH) and the host's answer to " +
          '"Who pays for what guests order during the party?" (`guests_pay` or `host_pays`). No money is ' +
          'taken here: the deposit is taken afterwards through POST /parties/:id/deposits. Refused in words with ' +
          "nothing made: 422 PARTY_BOOKING_PHONE (a phone that cannot be read), 409 PARTY_SLOT_NEEDS_APPROVAL (three " +
          'parties already overlap that time; `details` carries the overlap, and the booking goes again with a ' +
          "manager's `approvalRequestId`), 404 PARTY_PACKAGE_NOT_FOUND, 409 PARTY_BRANCH_NOT_MAPPED, 409 " +
          'PARTY_BOOKING_ID_IN_USE, 503 PARTY_BOOKING_UNAVAILABLE. The same id again answers what it made, under ' +
          'x-oto-replay. SCRUM-1200 — the till it is booked at (`stationId`, else the session\'s station) is kept ' +
          "in the booking's audit row: the party's kitchen and bar slips go through that till first. A station " +
          'that is not one of the branch\'s is not kept, and never refuses the booking. Needs pos:party:book at the branch.',
        body: PartyBookingBodySchema,
        response: { 200: PartyBookingAnswerSchema, 201: PartyBookingAnswerSchema },
      },
    },
    async (req, reply) => {
      const answer = await createPartyBooking(deps(req), opCtx(req), actorOf(req), req.body);
      if (answer.replayed) {
        reply.header('x-oto-replay', 'true');
        return answer;
      }
      return reply.code(201).send(answer);
    },
  );
}
