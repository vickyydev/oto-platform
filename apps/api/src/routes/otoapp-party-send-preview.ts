import {
  PartyDepositParamsSchema,
  PartyDepositRequestParamsSchema,
  PartyDepositRequestPreviewBodySchema,
  PartyMenuLinkPreviewBodySchema,
  PartySendPreviewSchema,
} from '@oto/shared';
import type { App } from '../app';
import { otoAppProvisionerOf } from '../plugins/credential';
import {
  previewPartyDepositCancel,
  previewPartyDepositRequest,
  previewPartyDepositResend,
  previewPartyMenuLink,
} from '../services/party-send-preview';

/**
 * SCRUM-1116 — the OTO App's previews of its sends to a family, beside the send
 * doors of SCRUM-825 (`otoapp-party-deposit.ts`): who receives it and the exact
 * words, answered by the code that sends (`services/party-send-preview.ts`).
 *
 * The caller is the app's SERVER with its provisioning key, as for the sends;
 * the operator is the key's, and a party at none of its parks is 404. Each is a
 * pure read: nothing is minted, written, posted or locked, so no
 * Idempotency-Key is asked and none is kept. The two that carry what the send
 * would carry (the parent's link, the amount) are POSTs, so the link never
 * travels in an address; the two that carry nothing are GETs.
 */
export async function otoAppPartySendPreviewRoutes(app: App): Promise<void> {
  const PREVIEW_ANSWER =
    'The answer: the action, the recipient (the thread, the contact\'s shown name, the channel and the last four characters of its handle, never the rest), the message in the language it goes in (or null when nothing is said to the family), the amount and the request where there is one, and a fingerprint of the recipient and the words that the press carries back. Writes nothing.';

  app.post(
    '/parties/:eventId/menu-link/preview',
    {
      config: { credential: 'otoapp-provision' },
      schema: {
        description: `OTO App server only (provisioning key): what "Send the menu choice link" would post — the parent's link in the assistant's words, in the family's chat and language — refused as the send is refused (no linked conversation 409 PARTY_NO_CONVERSATION). ${PREVIEW_ANSWER}`,
        params: PartyDepositParamsSchema,
        body: PartyMenuLinkPreviewBodySchema,
        response: { 200: PartySendPreviewSchema },
      },
    },
    async (req) => {
      const { operatorId } = otoAppProvisionerOf(req);
      return previewPartyMenuLink(app.db, { operatorId, eventId: req.params.eventId, link: req.body.link });
    },
  );

  app.post(
    '/parties/:eventId/deposit-request/preview',
    {
      config: { credential: 'otoapp-provision' },
      schema: {
        description: `OTO App server only (provisioning key): what "Request deposit" would post for the amount — the request line in the family's language with the payment link and its end as marked placeholders ({{link}}, {{validUntil}}), since the link is minted only on Send — refused as the send is refused (an archived party, no return page, no linked conversation, another conversation named, a request already open). ${PREVIEW_ANSWER}`,
        params: PartyDepositParamsSchema,
        body: PartyDepositRequestPreviewBodySchema,
        response: { 200: PartySendPreviewSchema },
      },
    },
    async (req) => {
      const { operatorId } = otoAppProvisionerOf(req);
      return previewPartyDepositRequest(app.db, app.env, {
        operatorId,
        eventId: req.params.eventId,
        amountSatang: req.body.amountSatang,
        conversationId: req.body.conversationId ?? null,
      });
    },
  );

  app.get(
    '/parties/:eventId/deposit-request/:requestId/resend/preview',
    {
      config: { credential: 'otoapp-provision' },
      schema: {
        description: `OTO App server only (provisioning key): what "Resend" would post again — the open request's own line, its link and validity whole — refused as the send is refused (a chat cleared, a request no longer open, a link that has run out). ${PREVIEW_ANSWER}`,
        params: PartyDepositRequestParamsSchema,
        response: { 200: PartySendPreviewSchema },
      },
    },
    async (req) => {
      const { operatorId } = otoAppProvisionerOf(req);
      return previewPartyDepositResend(app.db, { operatorId, eventId: req.params.eventId, requestId: req.params.requestId });
    },
  );

  app.get(
    '/parties/:eventId/deposit-request/:requestId/cancel/preview',
    {
      config: { credential: 'otoapp-provision' },
      schema: {
        description: `OTO App server only (provisioning key): what "Cancel request" would do — the open request closed and its link stopped, with nothing said to the family (message null) — refused for a request that is no longer open. ${PREVIEW_ANSWER}`,
        params: PartyDepositRequestParamsSchema,
        response: { 200: PartySendPreviewSchema },
      },
    },
    async (req) => {
      const { operatorId } = otoAppProvisionerOf(req);
      return previewPartyDepositCancel(app.db, { operatorId, eventId: req.params.eventId, requestId: req.params.requestId });
    },
  );
}
