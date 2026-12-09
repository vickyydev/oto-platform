import { BandDiscardAnswerSchema, BandDiscardBodySchema, BandDiscardParamsSchema } from '@oto/shared';
import type { App } from '../app';
import { discardBand } from '../services/band-discard';
import { opCtx } from '../services/tx';

/**
 * SCRUM-1200 — DISCARD A BAND ISSUED BY MISTAKE.
 *
 *   POST /bands/:id/discard   stop one band; recorded with who, when and why
 *
 * Needs `pos:band:discard` at the band's branch (reception, branch managers and
 * the administrators hold it). Online only, like the refund and the reprint it
 * sits beside: a station forced offline refuses it.
 */
export async function bandDiscardRoutes(app: App): Promise<void> {
  app.post(
    '/:id/discard',
    {
      config: { permission: 'pos:band:discard', stationTrading: true },
      schema: {
        description:
          'SCRUM-1200 — discard ONE band issued by mistake: a sale band, an event check-in band or a party ' +
          "arrival band. The band becomes `revoked`, the state the gate already refuses (the box's deny list), " +
          'and a `revoked` band event records the discard (`discarded: true`) with the staff member, the time and ' +
          'the optional reason; History and a scan show "Discarded by <name> at <time>". Nothing is refunded. A ' +
          "party's arrived count drops, as it counts live bands. Refused with nothing written: 409 BAND_NOT_ACTIVE " +
          '(already revoked or replaced), 409 BAND_HAS_ACTIVE_STAY (a drop-off or nanny stay still open on it: ' +
          'check the child out first). Needs pos:band:discard at the band\'s branch.',
        params: BandDiscardParamsSchema,
        body: BandDiscardBodySchema,
        response: { 200: BandDiscardAnswerSchema },
      },
    },
    async (req) => {
      const auth = req.requireAuth();
      const header = req.headers['x-oto-action-id'];
      const actionId = req.body.actionId ?? (typeof header === 'string' && header.length <= 200 ? header : undefined);
      return discardBand(
        app.db,
        opCtx(req),
        {
          accountId: auth.accountId,
          operatorId: auth.operatorId,
          stationId: auth.stationId ?? null,
          requestId: req.id,
          assertBranchAllowed: async (branchId) => {
            await req.requirePermission('pos:band:discard', { branchId });
          },
        },
        req.params.id,
        { ...req.body, ...(actionId ? { actionId } : {}) },
      );
    },
  );
}
