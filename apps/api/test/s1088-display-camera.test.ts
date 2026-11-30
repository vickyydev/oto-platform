import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { auditLog, fileObject, station } from '@oto/db';
import { newId } from '@oto/shared';
import type { FileStorage } from '../src/services/files';
import { DISPLAY_PHOTO_COPY_HOURS, purgeOldDisplayPhotos } from '../src/services/display-consent-photo';
import { ADMIN, RECEPTION, createTestContext, signInAs, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1088 — THE TILL'S BUTTON TAKES THE GUEST PHOTO WITH THE CUSTOMER
 * DISPLAY'S CAMERA.
 *
 * Staff press a button; the till publishes a photo request naming one paired
 * display, one photo id and whose photo it is (no names). The display answers
 * through its own intents and sends the picture by the SCRUM-857 route, with
 * the photo id as the visitor and the subject as the slot. Proved here: the
 * named display stores the picture for the request on screen, once, audited;
 * another display at the same station, another photo or subject, a request the
 * till took back, one the display cancelled, and an unpaired screen are all
 * refused; the display's answers reach the till's view; the till standing at
 * the station collects the picture, access-logged, and nobody else does; the
 * display's copy is deleted a day after it was stored, audited, and nothing
 * else in the bucket is. Synthetic bytes only — never a real photo.
 */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(64)]);

describe('SCRUM-1088 — the photo the till asks the display to take', () => {
  let proof: TestContext;
  let staffCookie: string;
  let managerCookie: string;
  let tillId: string;
  let authorization: string;
  let deviceId: string;
  let otherAuthorization: string;
  let otherDeviceId: string;
  let leaseId: string;
  const saved = new Map<string, Buffer>();
  const memory: FileStorage = {
    bucket: 'test-photos',
    presignedPut: async () => 'memory://unused',
    presignedGet: async () => 'memory://unused',
    put: async (key, bytes) => { saved.set(key, Buffer.from(bytes)); },
    remove: async (key) => { saved.delete(key); },
    get: async (key) => { const bytes = saved.get(key); if (!bytes) throw new Error('missing'); return bytes; },
    probe: async () => ({ state: 'ready' }),
  };

  const pairDisplay = async (stationId: string, name: string): Promise<{ bearer: string; deviceId: string }> => {
    const bearer = `Bearer ${randomBytes(32).toString('hex')}`;
    const requested = await proof.app.inject({ method: 'POST', url: '/display/pairing', headers: { authorization: bearer }, payload: {} });
    expect(requested.statusCode).toBe(200);
    const claimed = await proof.app.inject({ method: 'POST', url: `/stations/${stationId}/displays/claim`,
      headers: { cookie: managerCookie }, payload: { pairingCode: requested.json().pairingCode, name } });
    expect(claimed.statusCode, claimed.body).toBe(200);
    const session = await proof.app.inject({ method: 'GET', url: '/display/session', headers: { authorization: bearer } });
    expect(session.statusCode, session.body).toBe(200);
    return { bearer, deviceId: session.json().device.id as string };
  };
  const displayDocument = async (bearer = authorization) => {
    const read = await proof.app.inject({ method: 'GET', url: '/display/session', headers: { authorization: bearer } });
    return read.json().document as { sequence: number; prompt: Record<string, unknown> | null };
  };
  const publish = async (prompt: Record<string, unknown> | null, stage = 'input') => {
    const published = await proof.app.inject({
      method: 'POST', url: `/stations/${tillId}/intents`, headers: { cookie: staffCookie },
      payload: { type: 'session.publish_display', leaseId, lastSeenSequence: (await displayDocument()).sequence, actionId: newId(),
        payload: { stage, step: null, cart: null, totals: null, payment: null, member: null, prompt } },
    });
    expect(published.statusCode, published.body).toBe(200);
  };
  const request = (overrides: Record<string, unknown> = {}) => ({
    kind: 'photo', requestId: newId(), photoId: newId(), deviceId, subject: 'collector', countdownSeconds: 3, ...overrides,
  });
  const answer = async (prompt: { requestId: unknown; photoId: unknown }, payload: Record<string, unknown>, bearer = authorization) =>
    proof.app.inject({ method: 'POST', url: '/display/intents', headers: { authorization: bearer },
      payload: { type: 'display.photo', actionId: newId(), lastSeenSequence: (await displayDocument(bearer)).sequence,
        payload: { requestId: prompt.requestId, photoId: prompt.photoId, ...payload } } });
  const upload = (photo: { photoId: unknown; subject: unknown }, body: Record<string, unknown> = {}, bearer = authorization) =>
    proof.app.inject({
      method: 'POST', url: '/display/consent-photos', headers: { authorization: bearer },
      payload: { id: newId(), visitorId: photo.photoId, slotId: photo.subject, contentType: 'image/jpeg',
        data: JPEG.toString('base64'), ...body },
    });
  const collect = (fileId: string, photo: { photoId: unknown; subject: unknown }, cookie = staffCookie) =>
    proof.app.inject({ method: 'GET', headers: { cookie },
      url: `/stations/${tillId}/consent-photos/${fileId}?visitorId=${encodeURIComponent(String(photo.photoId))}&slotId=${encodeURIComponent(String(photo.subject))}` });

  beforeAll(async () => {
    proof = await createTestContext();
    proof.app.fileStorage = memory;
    managerCookie = await signInAs(proof.app, ADMIN.phone, ADMIN.password);
    staffCookie = await signInAs(proof.app, RECEPTION.phone, RECEPTION.password);
    const [till] = await proof.db.select({ id: station.id }).from(station).where(eq(station.name, 'Reception Till 1')).limit(1);
    tillId = till!.id;
    expect((await proof.app.inject({ method: 'PUT', url: '/me/session/station', headers: { cookie: staffCookie },
      payload: { stationId: tillId } })).statusCode).toBe(200);
    ({ bearer: authorization, deviceId } = await pairDisplay(tillId, 'ZZ TEST photo display'));
    ({ bearer: otherAuthorization, deviceId: otherDeviceId } = await pairDisplay(tillId, 'ZZ TEST second display'));
    const lease = await proof.app.inject({ method: 'POST', url: `/stations/${tillId}/lease`,
      headers: { cookie: staffCookie }, payload: { holder: 'Photo request proof', holderKind: 'till' } });
    expect(lease.statusCode, lease.body).toBe(200);
    leaseId = lease.json().lease.leaseId as string;
  });
  afterAll(async () => { await proof.close(); await teardownAll(); });

  it('the named display stores the picture for the request on screen, once, audited with the display and the subject', async () => {
    const prompt = request();
    await publish(prompt);
    // Both displays at the station see the request; only one is named in it.
    expect((await displayDocument()).prompt).toMatchObject({ kind: 'photo', deviceId });
    expect((await displayDocument(otherAuthorization)).prompt).toMatchObject({ kind: 'photo', deviceId });
    const id = newId();
    const first = await upload(prompt, { id });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toEqual({ fileId: id });
    const again = await upload(prompt, { id });
    expect(again.statusCode).toBe(200);
    expect(again.headers['x-oto-replay']).toBe('true');
    const rows = await proof.db.select().from(fileObject).where(eq(fileObject.id, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ownerEntityType: 'display.consent_photo', ownerEntityId: tillId,
      contentType: 'image/jpeg', size: JPEG.length, uploadedByAccountId: null });
    expect(rows[0]!.objectKey).not.toContain(String(prompt.photoId));
    const audits = await proof.db.select().from(auditLog)
      .where(and(eq(auditLog.entityId, id), eq(auditLog.action, 'display.consent_photo')));
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toMatchObject({ stationId: tillId, deviceId, slotId: 'collector', size: JPEG.length });
  });

  it('refuses another display at the station, another photo or subject, an unpaired screen, and a request taken back or cancelled', async () => {
    const prompt = request({ subject: 'child_with_guardian' });
    await publish(prompt);
    expect((await upload(prompt, {}, otherAuthorization)).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
    expect((await upload({ ...prompt, photoId: newId() })).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
    expect((await upload({ ...prompt, subject: 'collector' })).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
    expect((await upload(prompt, {}, `Bearer ${randomBytes(32).toString('hex')}`)).statusCode).toBe(401);
    // A request naming the other display is that display's to answer.
    const theirs = request({ deviceId: otherDeviceId });
    await publish(theirs);
    expect((await upload(theirs)).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
    expect((await upload(theirs, {}, otherAuthorization)).statusCode).toBe(200);
    // The till put its own screen back.
    await publish(prompt);
    await publish(null, 'welcome');
    expect((await upload(prompt)).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
    // Cancelled, or unavailable, on the display: nothing is kept after it.
    const cancelled = request();
    await publish(cancelled);
    expect((await answer(cancelled, { action: 'cancelled' })).statusCode).toBe(200);
    expect((await upload(cancelled)).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
    const refused = request();
    await publish(refused);
    expect((await answer(refused, { action: 'started' })).statusCode).toBe(200);
    expect((await answer(refused, { action: 'unavailable', reason: 'refused' })).statusCode).toBe(200);
    expect((await upload(refused)).json().error.code).toBe('DISPLAY_PHOTO_NOT_ASKED');
  });

  it('the display’s answers reach the till; only the named display answers, and only in order', async () => {
    const prompt = request({ subject: 'child_with_guardian' });
    await publish(prompt);
    const elsewhere = await answer(prompt, { action: 'started' }, otherAuthorization);
    expect(elsewhere.statusCode).toBe(403);
    expect(elsewhere.json().error.code).toBe('DISPLAY_INTENT_REFUSED');
    expect((await answer(prompt, { action: 'started' })).statusCode).toBe(200);
    const view = async () => (await proof.app.inject({ method: 'GET', url: `/stations/${tillId}/session?view=staff`,
      headers: { cookie: staffCookie } })).json().document.prompt as { answer?: { payload: Record<string, unknown> } };
    expect((await view()).answer?.payload).toMatchObject({ action: 'started', photoId: prompt.photoId });
    expect((await answer(prompt, { action: 'started' })).statusCode).toBe(403);
    const id = newId();
    expect((await upload(prompt, { id })).statusCode).toBe(200);
    expect((await answer(prompt, { action: 'taken', fileId: id })).statusCode).toBe(200);
    expect((await view()).answer?.payload).toEqual({ requestId: prompt.requestId, photoId: prompt.photoId, action: 'taken', fileId: id });
    expect((await answer(prompt, { action: 'cancelled' })).statusCode).toBe(403);
  });

  it('is collected by the till standing at the station, for that photo and subject only, and access-logged', async () => {
    const prompt = request();
    await publish(prompt);
    const id = newId();
    expect((await upload(prompt, { id })).statusCode).toBe(200);
    const collected = await collect(id, prompt);
    expect(collected.statusCode, collected.body).toBe(200);
    expect(collected.json()).toEqual({ dataUrl: `data:image/jpeg;base64,${JPEG.toString('base64')}`, contentType: 'image/jpeg' });
    const reads = await proof.db.select().from(auditLog).where(and(eq(auditLog.entityId, id), eq(auditLog.action, 'file.read')));
    expect(reads).toHaveLength(1);
    expect(reads[0]!.after).toMatchObject({ ownerEntityType: 'display.consent_photo', stationId: tillId });
    expect((await collect(id, { ...prompt, subject: 'child_with_guardian' })).statusCode).toBe(404);
    expect((await collect(id, { ...prompt, photoId: newId() })).statusCode).toBe(404);
    // A manager who is not standing at this till does not collect it.
    expect((await collect(id, prompt, managerCookie)).statusCode).toBe(403);
  });

  it('the display’s copy goes a day after it was stored, collected or not; nothing else in the bucket is touched', async () => {
    const prompt = request();
    await publish(prompt);
    const old = newId();
    const fresh = newId();
    expect((await upload(prompt, { id: old })).statusCode).toBe(200);
    expect((await upload(prompt, { id: fresh })).statusCode).toBe(200);
    expect((await collect(old, prompt)).statusCode).toBe(200);
    const day = DISPLAY_PHOTO_COPY_HOURS * 3_600_000;
    await proof.db.update(fileObject).set({ createdAt: new Date(Date.now() - day - 60_000) }).where(eq(fileObject.id, old));
    // A check-in photo of the same age is the registration's own, and stays.
    const [row] = await proof.db.select().from(fileObject).where(eq(fileObject.id, fresh));
    const kept = newId();
    await proof.db.insert(fileObject).values({ ...row!, id: kept, objectKey: `${row!.operatorId}/checkin/${kept}.jpg`,
      ownerEntityType: 'checkin.registration', createdAt: new Date(Date.now() - 2 * day) });
    saved.set(`${row!.operatorId}/checkin/${kept}.jpg`, JPEG);
    const [oldRow] = await proof.db.select().from(fileObject).where(eq(fileObject.id, old));
    expect(saved.has(oldRow!.objectKey)).toBe(true);

    expect(await purgeOldDisplayPhotos(proof.db, null, new Date())).toBe('no storage');
    expect(await purgeOldDisplayPhotos(proof.db, memory, new Date())).toBe(1);
    expect(await proof.db.select().from(fileObject).where(eq(fileObject.id, old))).toHaveLength(0);
    expect(saved.has(oldRow!.objectKey)).toBe(false);
    expect(await proof.db.select().from(fileObject).where(eq(fileObject.id, fresh))).toHaveLength(1);
    expect(await proof.db.select().from(fileObject).where(eq(fileObject.id, kept))).toHaveLength(1);
    expect(saved.has(`${row!.operatorId}/checkin/${kept}.jpg`)).toBe(true);
    const purged = await proof.db.select().from(auditLog)
      .where(and(eq(auditLog.entityId, old), eq(auditLog.action, 'display.consent_photo.purge')));
    expect(purged).toHaveLength(1);
    expect(purged[0]!.before).toMatchObject({ stationId: tillId });
    // Run again: nothing more is due.
    expect(await purgeOldDisplayPhotos(proof.db, memory, new Date())).toBe(0);
    // A collect of the purged copy finds nothing.
    expect((await collect(old, prompt)).statusCode).toBe(404);
  });
});
