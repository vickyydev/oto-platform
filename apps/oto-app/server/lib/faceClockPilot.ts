import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import {
  faceClockAttempts,
  faceClockEnrollments,
  faceClockSpend,
  timeEvents,
  users,
  type Employee,
} from '@shared/schema';
import { storage } from '../storage';

export type PilotDevice = {
  id: string;
  tenantId: string;
  branchId: string;
  kioskType: string | null;
  branch: { timezone: string | null };
};
export type FacePurpose = 'clock' | 'enrol';
export function pilotDevice(device: PilotDevice | undefined) {
  return (
    !!device &&
    process.env.RENDER_SERVICE_NAME === 'oto-app-staging' &&
    !!process.env.AWS_WEB_IDENTITY_TOKEN_FILE &&
    !!process.env.AWS_ROLE_ARN &&
    device.tenantId === process.env.OTO_FACE_CLOCK_PILOT_TENANT_ID &&
    device.id === process.env.OTO_FACE_CLOCK_PILOT_DEVICE_ID &&
    (!device.kioskType || device.kioskType === 'face_recognition')
  );
}

// Reserve the maximum API cost up front, including rejected scans and incomplete sessions.
// Units are millionths of a US dollar. The remainder covers monthly vector storage.
export const faceClockBudget = {
  monthly: 45_000_000,
  storageAllowance: 50_000,
  clock: 20_800,
  enrol: 25_000,
} as const;
export async function reserveFaceAttempt(
  device: PilotDevice,
  purpose: FacePurpose,
  employeeId?: string,
  offerEventId?: string,
) {
  return db.transaction(async (tx) => {
    const now = new Date();
    const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
    // A billed camera stream can start after session creation. Keep it in its reserved month.
    if (nextMonth - now.getTime() < 6 * 60_000) return null;
    // Results last only long enough for a tablet to retrieve the outcome of a retry.
    await tx
      .delete(faceClockAttempts)
      .where(sql`${faceClockAttempts.createdAt} < now()-interval '1 day'`);
    const month = now.toISOString().slice(0, 7) + '-01';
    if (offerEventId) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${offerEventId}))`);
      const [previous] = await tx
        .select()
        .from(faceClockAttempts)
        .where(eq(faceClockAttempts.offerEventId, offerEventId));
      if (previous) {
        const failed =
          previous.state === 'done' &&
          (previous.result as { fallback?: boolean } | null)?.fallback === true;
        const expired =
          ['starting', 'ready'].includes(previous.state) &&
          now.getTime() - previous.createdAt.getTime() >= 180_000;
        if (!failed && !expired) return null;
        await tx
          .update(faceClockAttempts)
          .set({ offerEventId: null, state: 'done', result: { fallback: true } })
          .where(eq(faceClockAttempts.id, previous.id));
      }
    }
    const cost = faceClockBudget[purpose];
    const limit = faceClockBudget.monthly - faceClockBudget.storageAllowance;
    const billed = await tx
      .insert(faceClockSpend)
      .values({ month, reservedMicros: cost })
      .onConflictDoUpdate({
        target: faceClockSpend.month,
        set: { reservedMicros: sql`${faceClockSpend.reservedMicros} + ${cost}` },
        setWhere: sql`${faceClockSpend.reservedMicros} + ${cost} <= ${limit}`,
      })
      .returning({ month: faceClockSpend.month });
    if (!billed.length) return null;
    const id = randomUUID();
    await tx.insert(faceClockAttempts).values({
      id,
      purpose,
      deviceId: device.id,
      tenantId: device.tenantId,
      branchId: device.branchId,
      employeeId,
      offerEventId,
      state: 'starting',
    });
    return id;
  });
}

function offerSignature(eventId: string, deviceId: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error('Missing session signing configuration');
  return createHmac('sha256', secret)
    .update('face-clock-v1/' + deviceId + '/' + eventId)
    .digest('hex');
}
export async function offerAfterPhone(device: PilotDevice, employee: Employee, eventId: string) {
  if (!pilotDevice(device) || !employee.userId || employee.branchId !== device.branchId)
    return undefined;
  const existing = await db
    .select({ id: faceClockEnrollments.employeeId })
    .from(faceClockEnrollments)
    .where(eq(faceClockEnrollments.employeeId, employee.id))
    .limit(1);
  if (existing.length) return undefined;
  return eventId + '.' + offerSignature(eventId, device.id);
}

export async function offeredEmployee(device: PilotDevice, offer: string) {
  const parts = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/i.exec(offer);
  if (
    !parts ||
    !timingSafeEqual(
      Buffer.from(parts[2], 'hex'),
      Buffer.from(offerSignature(parts[1], device.id), 'hex'),
    )
  )
    return;
  const [event] = await db
    .select()
    .from(timeEvents)
    .where(
      and(
        eq(timeEvents.id, parts[1]),
        eq(timeEvents.tenantId, device.tenantId),
        eq(timeEvents.branchId, device.branchId),
        eq(timeEvents.kioskDeviceId, device.id),
        eq(timeEvents.authMethod, 'PHONE_FALLBACK'),
      ),
    )
    .limit(1);
  if (
    !event ||
    event.eventTime.getTime() > Date.now() ||
    Date.now() - event.eventTime.getTime() > 5 * 60_000
  )
    return;
  const employee = await storage.getEmployeeInTenant(event.employeeId, device.tenantId);
  if (employee?.branchId !== device.branchId || !employee.userId) return;
  const [user] = await db
    .select({
      id: users.id,
      platform: users.platformUserId,
      phone: users.phoneE164,
      active: users.isActive,
    })
    .from(users)
    .where(eq(users.id, employee.userId))
    .limit(1);
  if (!user?.active || !user.platform) return;
  return { employee, user, eventId: event.id };
}

// The sign-in cookie remains server-side and is immediately signed out. Only the
// matched platform account ID authorizes this one enrollment on the shared tablet.
export async function confirmsOwnAccount(
  user: { phone: string | null; platform: string | null },
  password: string,
) {
  const base = process.env.PLATFORM_API_URL?.replace(/\/$/, '');
  if (!base || !user.phone || !user.platform || !password) return false;
  const response = await fetch(base + '/auth/sign-in', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: user.phone, password }),
  });
  if (!response.ok) return false;
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  if (!cookie) return false;
  const closed = await fetch(base + '/auth/sign-out', {
    method: 'POST',
    headers: { cookie },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!closed.ok) return false;
  const data = await response.json();
  return data.accountId === user.platform && data.mustChangePassword === false;
}
