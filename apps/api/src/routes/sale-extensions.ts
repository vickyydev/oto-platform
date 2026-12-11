import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Permission } from '@oto/shared';
import type { App } from '../app';
import { errors } from '../lib/errors';
import { opCtx, withTx } from '../services/tx';
import { payLaterExtension } from '../services/pay-later';
import { createSaleExtension, readSaleExtensions, reselectExtensionBands } from '../services/sale-extensions';
import { createSupervisionAddition, readSupervisionAdditions, resumeSupervisionAddition } from '../services/sale-supervision-additions';
import { linkAddedSale, readSaleAdditions } from '../services/sale-additions';
import { removeFreeSocks } from '../services/sale-free-socks';
import type { ActorContext } from '../services/sale';

const Params = z.object({ id: z.string().uuid() });
const Body = z.object({
  actionId: z.string().min(1).max(160), stationId: z.string().uuid(), optionId: z.string().min(1).max(40),
  selection: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('bands'), bandIds: z.array(z.string().uuid()).min(1).max(500) }),
    z.object({ mode: z.literal('count'), braceletCount: z.number().int().min(1).max(500) }),
  ]),
});

/** SCRUM-1204 — a resumed Add Drop-Off charge, as its sale detail names it (`foundSupervisionAdditionCharge`). */
const ResumedCharge = z.object({
  replay: z.boolean(),
  supervisionAddition: z.object({
    id: z.string().uuid(), status: z.enum(['pending', 'applied', 'voided']), sourceSaleId: z.string().uuid(),
    checkinId: z.string().uuid(), registrationId: z.string().uuid(), childName: z.string().nullable(),
    amountSatang: z.number().int(), resumable: z.boolean(), payable: z.boolean(), missing: z.array(z.literal('photo')),
    refusal: z.object({ code: z.string(), message: z.string() }).nullable(),
  }).passthrough().nullable(),
});

/**
 * The admission's branch is not in the URL: the service loads the sale inside
 * the caller's operator and checks the permission against the branch on the
 * row it found, as the refund and finalise routes do.
 */
function actorOf(req: FastifyRequest, permission: Permission): ActorContext {
  const auth = req.requireAuth();
  return { accountId: auth.accountId, operatorId: auth.operatorId, branchId: auth.branchId, requestId: req.id,
    assertBranchAllowed: async (branchId: string) => { await req.requirePermission(permission, { branchId }); } };
}

export async function saleExtensionRoutes(app: App) {
  app.post('/sales/:id/lines/:lineId/remove-free-socks', {
    config: { permission: 'pos:refund:create', stationTrading: true },
    schema: {
      description: 'Remove a manually added complimentary socks line from a paid order',
      params: Params.extend({ lineId: z.string().uuid() }),
      body: z.object({ returnToStock: z.boolean() }).strict(),
      response: { 200: z.object({ saleLineId: z.string().uuid(), quantityRemoved: z.number().int(),
        stockUnitsRestored: z.number().int(), replay: z.boolean() }) },
    },
  }, async (req) => withTx(app.db, opCtx(req), 'sale.free_socks.remove', tx =>
    removeFreeSocks(tx, actorOf(req, 'pos:refund:create'), req.params.id, req.params.lineId, req.body.returnToStock)));

  app.get('/sales/:id/extensions', { config: { permission: 'pos:sale:read' }, schema: {
    description: 'The Add time options, the eligible bracelets and the time already added for one admission sale',
    params: Params } }, async (req) => {
    return readSaleExtensions(app.db, actorOf(req, 'pos:sale:read'), req.params.id);
  });
  app.post('/sales/:id/extensions', { config: { permission: 'pos:sale:create', stationTrading: true }, schema: {
    description: 'Open a separate charge for extra play time on an admission, at the session counter; replays by actionId',
    params: Params, body: Body } }, async (req) => {
    const auth = req.requireAuth();
    if (auth.stationId !== req.body.stationId) throw errors.conflict('EXTENSION_COUNTER_REQUIRED', 'Choose this counter before taking an extra-time payment.');
    return withTx(app.db, opCtx(req), 'sale.extension.create', (tx) => createSaleExtension(tx,
      actorOf(req, 'pos:sale:create'), req.params.id, req.body));
  });
  app.post('/sales/:id/extensions/:extensionId/bands', {
    config: { permission: 'pos:sale:create', stationTrading: true },
    schema: { description: 'Move a time addition onto replacement bracelets of the same admission; replays by actionId',
      params: Params.extend({ extensionId: z.string().uuid() }),
      body: z.object({ actionId: z.string().min(1).max(160), stationId: z.string().uuid(), bandIds: z.array(z.string().uuid()).min(1).max(500) }).strict() },
  }, async (req) => {
    const auth = req.requireAuth();
    if (auth.stationId !== req.body.stationId) throw errors.conflict('EXTENSION_COUNTER_REQUIRED', 'Choose this counter before updating replacement bracelets.');
    return withTx(app.db, opCtx(req), 'sale.extension.reselect', (tx) => reselectExtensionBands(tx,
      actorOf(req, 'pos:sale:create'), req.params.id, req.params.extensionId, req.body));
  });

  // SCRUM-1223 — Pay later: the pending time is applied now and its charge
  // stays open, paid at pick-up. Any staff who may add time may give it.
  app.post('/sales/:id/extensions/:extensionId/pay-later', {
    config: { permission: 'pos:sale:create', stationTrading: true },
    schema: { description: 'Give a pending time extension as Pay later: the time is applied now (clock, bracelets, reprint), the charge stays open to be paid at pick-up; only for a child in Drop-Off or Nanny care; records who and when; the same extension again answers replay',
      params: Params.extend({ extensionId: z.string().uuid() }),
      body: z.object({ actionId: z.string().min(1).max(160), stationId: z.string().uuid() }).strict() },
  }, async (req) => {
    const auth = req.requireAuth();
    if (auth.stationId !== req.body.stationId) throw errors.conflict('EXTENSION_COUNTER_REQUIRED', 'Choose this counter before giving Pay later.');
    return withTx(app.db, opCtx(req), 'sale.extension.pay_later', (tx) => payLaterExtension(tx,
      actorOf(req, 'pos:sale:create'), req.params.id, req.params.extensionId, req.body));
  });

  // SCRUM-1204 — Drop-Off or Nanny added to a visit already inside: a separate
  // charge linked to the admission, as Add time is. The supervision form is
  // the fresh flow's (`POST /checkin/registrations`), written first.
  app.get('/sales/:id/supervision-additions', { config: { permission: 'pos:sale:read' }, schema: {
    description: 'The child wristbands of a paid ticket sale that can take a Drop-Off or Nanny now, and the ones already added',
    params: Params } }, async (req) => {
    return readSupervisionAdditions(app.db, actorOf(req, 'pos:sale:read'), req.params.id);
  });
  app.post('/sales/:id/supervision-additions', { config: { permission: 'pos:sale:create', stationTrading: true }, schema: {
    description: 'Open a separate charge for a Drop-Off or Nanny on a child already inside, tied to the wristband the child wears; replays by actionId',
    params: Params,
    body: z.object({
      actionId: z.string().min(1).max(160), stationId: z.string().uuid(), bandId: z.string().uuid(),
      registrationId: z.string().uuid(), checkinId: z.string().uuid(), nannyHours: z.number().int().min(1).max(8).optional(),
    }).strict() } }, async (req) => {
    const auth = req.requireAuth();
    if (auth.stationId !== req.body.stationId) throw errors.conflict('SUPERVISION_ADDITION_COUNTER_REQUIRED', 'Choose this counter before taking a Drop-Off payment.');
    return withTx(app.db, opCtx(req), 'sale.supervision_addition.create', (tx) => createSupervisionAddition(tx,
      actorOf(req, 'pos:sale:create'), req.params.id, req.body));
  });

  // SCRUM-1204 — an Add Drop-Off charge left unpaid at a till is resumed by
  // any staff member at that till who may add a Drop-Off; the resume is
  // recorded, naming who resumed it. `:id` is the charge itself.
  app.post('/sales/:id/supervision-addition/resume', { config: { permission: 'pos:sale:create', stationTrading: true }, schema: {
    description: 'Resume an Add Drop-Off charge left unpaid at this till (any staff here who may add a Drop-Off): records who resumed it and answers whether it is payable now or its photo is still to take; replays by actionId',
    params: Params,
    body: z.object({ actionId: z.string().min(1).max(160), stationId: z.string().uuid() }).strict(),
    response: { 200: ResumedCharge } } }, async (req) => {
    const auth = req.requireAuth();
    if (auth.stationId !== req.body.stationId) throw errors.conflict('SUPERVISION_ADDITION_COUNTER_REQUIRED', 'Choose this counter before resuming a Drop-Off.');
    return withTx(app.db, opCtx(req), 'sale.supervision_addition.resume', (tx) => resumeSupervisionAddition(tx,
      actorOf(req, 'pos:sale:create'), req.params.id, req.body));
  });

  // SCRUM-1204 — "Edit order": a sale added to a paid order (Add to this
  // order, or the second half of Replace an item). The added sale is written
  // and paid as any sale is; this only records which order it belongs to.
  app.get('/sales/:id/additions', { config: { permission: 'pos:sale:read' }, schema: {
    description: 'The paid sales added to this order, and the order this sale was added to, if any',
    params: Params } }, async (req) => {
    return readSaleAdditions(app.db, actorOf(req, 'pos:sale:read'), req.params.id);
  });
  app.post('/sales/:id/additions', { config: { permission: 'pos:sale:create', stationTrading: true }, schema: {
    description: 'Record that a sale just written was added to this paid order; replays by actionId and by the added sale',
    params: Params,
    body: z.object({ actionId: z.string().min(1).max(160), addedSaleId: z.string().uuid() }).strict() } }, async (req) => {
    return withTx(app.db, opCtx(req), 'sale.addition.link', (tx) => linkAddedSale(tx,
      actorOf(req, 'pos:sale:create'), req.params.id, req.body));
  });
}
