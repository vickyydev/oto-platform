import { z } from 'zod';
import type { FastifyRequest } from 'fastify';
import type { App } from '../app';
import { AppError } from '../lib/errors';
import { displayDeviceOf } from '../plugins/credential';
import { loadStation } from '../services/fleet';
import { choosePhoto, guestPhotoChoice, guestPreview, photoFormKey, photoOffer, publishPhoto } from '../services/guest-photo';
import { opCtx, withTx } from '../services/tx';

const uuid = z.string().uuid();
const params = z.object({ id: uuid });
const view = z.object({ generation: uuid, choice: guestPhotoChoice.nullable() }).nullable();
const offer = z.object({ generation: uuid, childId: uuid, fileId: uuid, choice: guestPhotoChoice.nullable() }).strict();

export async function guestPhotoRoutes(app: App) {
  async function heldStation(req: FastifyRequest, id: string) {
    const auth = req.requireAuth();
    const station = await loadStation(app.db, auth.operatorId, id);
    if (station.archivedAt || auth.stationId !== station.id) throw new AppError(403, 'STATION_NOT_HELD', 'Use the till at this station');
    await req.requirePermission('pos:checkin:read', { branchId: station.branchId });
    return station;
  }

  app.post('/stations/:id/guest-photo', { config: { dynamicPermission: true },
    schema: { params, body: photoFormKey.extend({ offer: z.union([offer, z.object({ close: uuid }).strict()]) }),
      response: { 200: z.object({ ok: z.literal(true) }) } },
  }, async req => {
    const station = await heldStation(req, req.params.id);
    await withTx(app.db, opCtx(req), 'display.photo_offer', tx =>
      publishPhoto(tx, station, req.body, req.requireAuth().accountId, req.body.offer));
    return { ok: true as const };
  });

  app.get('/stations/:id/guest-photo', { config: { dynamicPermission: true },
    schema: { params, querystring: photoFormKey, response: { 200: z.object({ offer: view }) } },
  }, async (req, reply) => {
    const station = await heldStation(req, req.params.id);
    const current = await photoOffer(app.db, station, req.query);
    reply.header('cache-control', 'private, no-store');
    return { offer: current && !current.closed ? { generation: current.generation, choice: current.choice } : null };
  });

  app.get('/display/guest-photo', { config: { credential: 'display', displayScope: 'display:read' },
    schema: { querystring: photoFormKey, response: { 200: z.object({ offer: view }) } },
  }, async (req, reply) => {
    const current = await photoOffer(app.db, displayDeviceOf(req).station, req.query);
    reply.header('cache-control', 'private, no-store');
    return { offer: current && !current.closed ? { generation: current.generation, choice: current.choice } : null };
  });
  app.get('/display/guest-photo/preview', { config: { credential: 'display', displayScope: 'display:read' },
    schema: { querystring: photoFormKey.extend({ generation: uuid }), response: { 200: z.object({ url: z.string() }) } },
  }, async (req, reply) => {
    const device = displayDeviceOf(req);
    reply.header('cache-control', 'private, no-store');
    return withTx(app.db, opCtx(req), 'file.read', tx =>
      guestPreview(tx, app.fileStorage, device.station, req.query, req.query.generation, device.credentialId));
  });
  app.post('/display/guest-photo/choice', { config: { credential: 'display', displayScope: 'display:intents' },
    schema: { body: photoFormKey.extend({ generation: uuid, choice: guestPhotoChoice }),
      response: { 200: z.object({ ok: z.literal(true) }) } },
  }, async req => {
    const device = displayDeviceOf(req);
    await withTx(app.db, opCtx(req), 'display.photo_choice', tx =>
      choosePhoto(tx, device.station, req.body, req.body.generation, req.body.choice, device.credentialId));
    return { ok: true as const };
  });
}
