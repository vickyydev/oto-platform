import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  PartyConfirmationPreviewSchema,
  PartyConfirmationQuerySchema,
  PartyConfirmationSendAnswerSchema,
  PartyConfirmationSendBodySchema,
} from '@oto/shared';
import type { App } from '../app';
import {
  previewPartyConfirmation,
  sendPartyConfirmation,
  type PartyConfirmationActor,
} from '../services/party-booking-confirmation';
import { opCtx } from '../services/tx';

/**
 * SCRUM-1200 — THE BOOKING CONFIRMATION ON WHATSAPP, FROM THE TILL.
 *
 *   GET  /parties/:id/booking-confirmation   who it goes to, the exact words, whether the POS can send it, the last send
 *   POST /parties/:id/booking-confirmation   send those words (the preview's fingerprint), through the Inbox's send path
 *
 * Both need `pos:party:book` at the branch the till names, the permission the
 * booking itself needs. Nothing is sent on a read.
 */

const Params = z.object({ id: z.string().uuid() }).strict();

function actorOf(req: FastifyRequest): PartyConfirmationActor {
  const auth = req.requireAuth();
  return { accountId: auth.accountId, operatorId: auth.operatorId, requestId: req.id };
}

export async function partyBookingConfirmationRoutes(app: App): Promise<void> {
  app.get(
    '/:id/booking-confirmation',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'query.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — the party's booking confirmation as the till would send it on WhatsApp: the booking's phone, " +
          'the exact words (English, then Thai: the park, the day and start time, the package, the booking number, ' +
          'the total, what is paid and the balance, and that a booking with nothing paid is not yet confirmed), a ' +
          'fingerprint Send must carry, whether the POS can send it (an open WhatsApp thread of that number inside ' +
          "the 24-hour window on one of the park's connected numbers) with the reason in words when it cannot, and " +
          'the last confirmation sent. Writes nothing. Needs pos:party:book at the branch.',
        params: Params,
        querystring: PartyConfirmationQuerySchema,
        response: { 200: PartyConfirmationPreviewSchema },
      },
    },
    async (req) => previewPartyConfirmation({ db: app.db, channels: app.inboxChannels }, actorOf(req), { branchId: req.query.branchId, eventId: req.params.id }),
  );

  app.post(
    '/:id/booking-confirmation',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-1200 — send the party's booking confirmation the till showed, as a staff message in the family's " +
          "WhatsApp thread through the Inbox's send path. Refused with nothing written: 422 PARTY_CONFIRMATION_NO_PHONE, " +
          '409 PARTY_CONFIRMATION_CHANGED (the preview no longer stands), 409 PARTY_CONFIRMATION_NO_WHATSAPP_LINE, ' +
          'PARTY_CONFIRMATION_NO_CONVERSATION or PARTY_CONFIRMATION_OUTSIDE_WINDOW (the POS cannot reach the number; ' +
          'copy the words instead). The answer records when, by whom, the number\'s last four and whether the channel ' +
          'took it. Needs pos:party:book at the branch.',
        params: Params,
        body: PartyConfirmationSendBodySchema,
        response: { 200: PartyConfirmationSendAnswerSchema },
      },
    },
    async (req) =>
      sendPartyConfirmation(
        { db: app.db, channels: app.inboxChannels, storage: app.fileStorage, log: req.log },
        opCtx(req),
        actorOf(req),
        { branchId: req.body.branchId, eventId: req.params.id, fingerprint: req.body.fingerprint },
      ),
  );
}
