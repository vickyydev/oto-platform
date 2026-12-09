import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  CustomPartyLinesAnswerSchema,
  CustomPartyLinesChangeBodySchema,
  CustomPartyLinesQuerySchema,
  PartyBookingProgrammesAnswerSchema,
  PartyBookingProgrammesQuerySchema,
} from '@oto/shared';
import type { App } from '../app';
import { changeCustomPartyLines, listBookingProgrammes, readCustomPartyLines, type CustomPartyActor } from '../services/custom-party';
import { directoryPackagesOf } from '../services/party-booking';
import { opCtx } from '../services/tx';

/**
 * SCRUM-1200 — THE CUSTOM PARTY (CUSTOM_PARTY_CONTRACT.md §7.3 to §7.5).
 *
 *   GET /parties/booking/programmes   the programmes a Custom Party can add
 *   GET /parties/:id/custom-lines     a booked Custom Party's lines, Total and the food credit preview
 *   PUT /parties/:id/custom-lines     change them until the party's bill is settled
 *
 * Booking and changing need `pos:party:book` at the branch; reading needs
 * `pos:event:read`, the party page's own. No new permission.
 */

const PartyParams = z.object({ id: z.string().uuid() });

function actorOf(req: FastifyRequest): CustomPartyActor {
  const auth = req.requireAuth();
  return { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id };
}

export async function customPartyRoutes(app: App): Promise<void> {
  const deps = (req: FastifyRequest) => ({ db: app.db, directory: app.otoAppDirectory, log: req.log });

  app.get(
    '/booking/programmes',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — the OTO App's programmes (games, shows, workshops) a Custom Party can add, with each one's " +
          'price in satang; a programme priced "from" (`priceIsFrom`) has its price typed as agreed. 503 ' +
          'PARTY_BOOKING_UNAVAILABLE when the OTO App did not answer. Needs pos:party:book at the branch.',
        querystring: PartyBookingProgrammesQuerySchema,
        response: { 200: PartyBookingProgrammesAnswerSchema },
      },
    },
    async (req) => listBookingProgrammes(deps(req), actorOf(req), req.query),
  );

  app.get(
    '/:id/custom-lines',
    {
      config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — a Custom Party's lines as booked or changed since: admission, programmes, decoration, " +
          'reservations, shop, typed lines and the food and drinks the booking added, each with its price basis ' +
          '(price list, agreed, free as agreed) and who set an agreed price; the Total, whether the bill is settled, ' +
          'and the food credit that would count once the accountant confirms it (shown, never charged). 404 ' +
          'PARTY_NOT_CUSTOM for any other party. Needs pos:event:read at the branch.',
        params: PartyParams,
        querystring: CustomPartyLinesQuerySchema,
        response: { 200: CustomPartyLinesAnswerSchema },
      },
    },
    async (req) => readCustomPartyLines(deps(req), actorOf(req), { branchId: req.query.branchId, eventId: req.params.id }),
  );

  app.put(
    '/:id/custom-lines',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — change a Custom Party's lines until its bill is settled: the body is the party's whole set " +
          'of lines except food and drinks (those change through the kitchen plan); a line left out is removed. ' +
          'Price-list lines are priced again for the stored rate and refused with 409 CUSTOM_PARTY_PRICE_CHANGED ' +
          "when the till's figure differs; agreed prices are kept and record who set them. 409 " +
          'PARTY_CUSTOM_LINES_SETTLED once the settlement is live (an additional bill takes over); 422 ' +
          'CUSTOM_PARTY_LINE_INVALID naming the line. Idempotent by changeId. One audit row ' +
          '(party.custom_lines.change) with the lines before and after. Needs pos:party:book at the branch.',
        params: PartyParams,
        body: CustomPartyLinesChangeBodySchema,
        response: { 200: CustomPartyLinesAnswerSchema },
      },
    },
    async (req) =>
      changeCustomPartyLines(deps(req), opCtx(req), actorOf(req), req.params.id, req.body, {
        addOns: async () =>
          (await directoryPackagesOf(deps(req), req.body.branchId)).find((p) => p.pricingMode === 'custom')?.addOns ?? [],
      }),
  );
}
