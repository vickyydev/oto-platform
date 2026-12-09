import type { FastifyRequest } from 'fastify';
import type { Logger } from 'pino';
import { z } from 'zod';
import {
  PartyConfirmationPreviewSchema,
  PartyConfirmationQuerySchema,
  PartyConfirmationSendAnswerSchema,
  PartyConfirmationSendBodySchema,
  PartySmsPreviewSchema,
  PartySmsSendAnswerSchema,
} from '@oto/shared';
import type { App } from '../app';
import {
  previewPartyConfirmation,
  sendPartyConfirmation,
  type PartyConfirmationActor,
} from '../services/party-booking-confirmation';
import { partyLinkBaseOf, preparePartySms, sendPartySms, type PartySmsDeps } from '../services/party-booking-sms';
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
  const linkBase = partyLinkBaseOf(app.env.PARTY_LINK_BASE);
  const smsDeps = (req: FastifyRequest): PartySmsDeps => ({ db: app.db, linkBase, log: req.log as unknown as Logger });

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

  /**
   * SCRUM-1207 — THE SAME CONFIRMATION BY SMS: one plain text of at most 160
   * characters with the booking's short link, through the guest sender.
   */
  app.post(
    '/:id/booking-confirmation/sms/prepare',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-1207 — the party's booking confirmation as ONE SMS (English, plain GSM characters, at most 160 " +
          "characters with the link): the booking's phone, the exact words, the booking's short link (issued here " +
          'once per party when PARTY_LINK_BASE is set; it stops opening seven days after the party), a fingerprint ' +
          'Send must carry, whether the POS can send it (SMS_NOT_SWITCHED_ON when guest texts are off) and the last ' +
          'SMS confirmation sent. Sends nothing. Needs pos:party:book at the branch.',
        params: Params,
        body: PartyConfirmationQuerySchema,
        response: { 200: PartySmsPreviewSchema },
      },
    },
    async (req) =>
      preparePartySms(smsDeps(req), opCtx(req), actorOf(req), { branchId: req.body.branchId, eventId: req.params.id }),
  );

  app.post(
    '/:id/booking-confirmation/sms',
    {
      config: { permission: 'pos:party:book', target: { branchId: 'body.branchId' } },
      schema: {
        description:
          "SCRUM-1207 — send the party's booking confirmation by SMS, the words the window showed (by the " +
          'fingerprint). Refused with nothing written: 422 PARTY_CONFIRMATION_NO_PHONE, 409 ' +
          'PARTY_CONFIRMATION_CHANGED, 409 PARTY_CONFIRMATION_SMS_NOT_SWITCHED_ON. The send is recorded on the party ' +
          "(who, when, the number's last four, the provider's message id and whether the provider took it); a " +
          'provider refusal answers accepted: false. Needs pos:party:book at the branch.',
        params: Params,
        body: PartyConfirmationSendBodySchema,
        response: { 200: PartySmsSendAnswerSchema },
      },
    },
    async (req) =>
      sendPartySms(smsDeps(req), opCtx(req), actorOf(req), {
        branchId: req.body.branchId,
        eventId: req.params.id,
        fingerprint: req.body.fingerprint,
      }),
  );
}
