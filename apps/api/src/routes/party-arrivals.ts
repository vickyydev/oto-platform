import type { FastifyRequest } from 'fastify';
import {
  PartyArrivalAnswerSchema,
  PartyArrivalBodySchema,
  PartyArrivalParamsSchema,
  PartyArrivalsAnswerSchema,
  PartyArrivalsQuerySchema,
} from '@oto/shared';
import type { App } from '../app';
import { getPartyArrivals, issuePartyArrival } from '../services/party-arrivals';
import type { ActorContext } from '../services/sale';
import { opCtx } from '../services/tx';

/**
 * SCRUM-1200 (wave 2, arrivals) — ONE WRISTBAND PER ARRIVING PARTY GUEST.
 *
 *   GET  /parties/:id/arrivals   kids and adults arrived against booked
 *   POST /parties/:id/arrivals   one band for one guest: a kids band or an adult band
 *
 * Both need `pos:event:checkin` at the branch the till names: an arrival is a
 * check-in of the party (`services/party-arrivals.ts`). The arrival id the
 * till mints is the press's replay key, as a check-in's own id is.
 */

function actorOf(req: FastifyRequest): ActorContext {
  const auth = req.requireAuth();
  return {
    accountId: auth.accountId,
    operatorId: auth.operatorId,
    branchId: auth.branchId,
    requestId: req.id,
    assertBranchAllowed: async (branchId: string) => {
      await req.requirePermission('pos:event:checkin', { branchId });
    },
  };
}

export async function partyArrivalRoutes(app: App): Promise<void> {
  const deps = (req: FastifyRequest) => ({ db: app.db, directory: app.otoAppDirectory, log: req.log });

  app.get(
    '/:id/arrivals',
    {
      config: { permission: 'pos:event:checkin', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — the party's arrivals: every live band of the party's event check-ins by kind (a named guest " +
          "checked in from the roster included), against what was booked (the party's counts, else what its package " +
          'includes) and what the package includes. Needs pos:event:checkin at the branch.',
        params: PartyArrivalParamsSchema,
        querystring: PartyArrivalsQuerySchema,
        response: { 200: PartyArrivalsAnswerSchema },
      },
    },
    async (req) => getPartyArrivals(app.db, actorOf(req), req.params.id, req.query),
  );

  app.post(
    '/:id/arrivals',
    {
      config: {
        permission: 'pos:event:checkin',
        target: { branchId: 'body.branchId' },
        stationTrading: true,
        // The arrival id in the body IS this press's replay key, as a check-in's id is.
        replaysByOwnId: true,
      },
      schema: {
        description:
          'SCRUM-1200 — issue ONE band for ONE arriving party guest, with no name asked: a kids band (never opens ' +
          'the gate) or an adult band (opens it). The guest is added to the party as "Guest 7" or "Adult guest 3" ' +
          "at no price and checked in for the branch's business date — an event check-in like any party band — and " +
          "the band prints on the station's band printer. The band is good at the gate for the party's whole day. " +
          'Guests beyond the package are charged when the party is settled, at the package\'s extra price; settling ' +
          'a party with arrivals prints no second set of bands. Refused with nothing written: 409 ' +
          'PARTY_ARRIVAL_CANCELLED, PARTY_ARRIVAL_COMPLETED, PARTY_ARRIVAL_NOT_TODAY, PARTY_ARRIVAL_NO_STATION, ' +
          'PARTY_ARRIVAL_NO_PREFIX, PARTY_ARRIVAL_ID_IN_USE; 503 BAND_KEY_MISSING. The same `arrivalId` again ' +
          'answers what it made (x-oto-replay); an `Idempotency-Key` is not stored for this route.',
        params: PartyArrivalParamsSchema,
        body: PartyArrivalBodySchema,
        response: { 200: PartyArrivalAnswerSchema },
      },
    },
    async (req, reply) => {
      const header = req.headers['x-oto-action-id'];
      const actionId = req.body.actionId ?? (typeof header === 'string' && header.length <= 200 ? header : undefined);
      const answer = await issuePartyArrival(deps(req), opCtx(req), actorOf(req), req.params.id, {
        ...req.body,
        ...(actionId ? { actionId } : {}),
      });
      if (answer.replayed) reply.header('x-oto-replay', 'true');
      return answer;
    },
  );
}
