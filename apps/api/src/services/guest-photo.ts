import { and, desc, eq, gte, sql } from 'drizzle-orm';
import { auditLog, fileObject } from '@oto/db';
import { newId } from '@oto/shared';
import { z } from 'zod';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { lastChildPhoto } from './photo-reuse';
import type { Exec, Tx } from './tx';
import type { FileStorage } from './files';

export const photoFormKey = z.object({ visitorId: z.string().uuid(), slotId: z.string().min(1).max(200) }).strict();
export const guestPhotoChoice = z.enum(['matches', 'new']);
const state = z.object({
  generation: z.string().uuid(), childId: z.string().uuid(), fileId: z.string().uuid(),
  choice: guestPhotoChoice.nullable(), closed: z.boolean(),
});
type State = z.infer<typeof state>;
type Key = z.infer<typeof photoFormKey>;
type Station = { id: string; branchId: string; operatorId: string };
const entity = 'display.guest_photo';
const identity = (station: Station, form: Key) => [station.id, form.visitorId, form.slotId].join('/');
const ttl = 10 * 60_000;

// The grant and the family's answer are audit events. Only references are kept.
// The station, visitor and slot come from the current form on both ends.
export async function photoOffer(db: Exec, station: Station, form: Key): Promise<State | null> {
  const [row] = await db.select({ after: auditLog.after }).from(auditLog).where(and(
    eq(auditLog.entityType, entity), eq(auditLog.entityId, identity(station, form)), eq(auditLog.operatorId, station.operatorId),
    gte(auditLog.createdAt, new Date(Date.now() - ttl)),
  )).orderBy(desc(auditLog.id)).limit(1);
  return row ? state.parse(row.after) : null;
}

async function lock(tx: Tx, station: Station, form: Key) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${identity(station, form)}, 0))`);
}

async function record(tx: Tx, station: Station, form: Key, next: State, actor: string | null, deviceId?: string) {
  await audit.record(tx, { operatorId: station.operatorId, branchId: station.branchId, actorAccountId: actor,
    action: next.closed ? 'display.photo_offer_closed' : deviceId ? 'display.photo_choice' : 'display.photo_offer',
    entityType: entity, entityId: identity(station, form), after: { ...next, ...(deviceId ? { deviceId } : {}) } });
}

// A new generation is required for a different child or a new staff decision.
// A delayed cleanup for the previous generation cannot close the new one.
export async function publishPhoto(tx: Tx, station: Station, form: Key, actor: string,
  offer: { childId: string; fileId: string; generation: string; choice: State['choice'] } | { close: string }) {
  await lock(tx, station, form);
  const old = await photoOffer(tx, station, form);
  if ('close' in offer) {
    if (old && old.generation === offer.close && !old.closed) await record(tx, station, form, { ...old, closed: true }, actor);
    return;
  }
  if (old && old.generation >= offer.generation) return;
  const { photo } = await lastChildPhoto(tx, station.operatorId, station.branchId, offer.childId);
  if (!photo || photo.fileId !== offer.fileId) throw errors.notFound('Photo no longer available');
  await record(tx, station, form, { ...offer, closed: false }, actor);
}

export async function choosePhoto(tx: Tx, station: Station, form: Key, generation: string, choice: NonNullable<State['choice']>, deviceId: string) {
  await lock(tx, station, form);
  const old = await photoOffer(tx, station, form);
  if (!old || old.closed || old.generation !== generation) throw errors.conflict('PHOTO_FORM_CHANGED', 'The form has moved on.');
  if (old.choice === choice) return;
  if (old.choice) throw errors.conflict('PHOTO_ALREADY_CHOSEN', 'Reception has the photo choice.');
  await record(tx, station, form, { ...old, choice }, null, deviceId);
}

export async function guestPreview(tx: Tx, storage: FileStorage | null, station: Station, form: Key, generation: string, deviceId: string) {
  const offer = await photoOffer(tx, station, form);
  if (!offer || offer.closed || offer.generation !== generation || !storage) throw errors.notFound('Photo no longer available');
  const { photo } = await lastChildPhoto(tx, station.operatorId, station.branchId, offer.childId);
  if (!photo || photo.fileId !== offer.fileId) throw errors.notFound('Photo no longer available');
  const [file] = await tx.select({ key: fileObject.objectKey }).from(fileObject).where(and(
    eq(fileObject.id, photo.fileId), eq(fileObject.operatorId, station.operatorId))).limit(1);
  if (!file) throw errors.notFound('Photo no longer available');
  await audit.record(tx, { id: newId(), operatorId: station.operatorId, branchId: station.branchId,
    actorAccountId: null, action: 'file.read', entityType: 'file_object', entityId: photo.fileId,
    after: { stationId: station.id, deviceId, visitorId: form.visitorId, slotId: form.slotId } });
  return { url: await storage.presignedGet(file.key, 60) };
}
