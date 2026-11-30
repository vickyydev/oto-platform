import type { Express, Request, Response } from 'express';
import { and, eq, inArray, sql } from 'drizzle-orm';
import {
  employees,
  faceClockAttempts,
  faceClockEnrollments,
  kioskAuthAttempts,
  timeEvents,
  type Employee,
} from '@shared/schema';
import { db } from './db';
import { storage } from './storage';
import { kioskEmploymentEnded } from './lib/kioskEmploymentEnded';
import {
  createDateTimeInTimezone,
  getLocalDateString,
  getMidnightInTimezone,
} from './timezone-utils';
import * as aws from './lib/faceClockAws';
import {
  confirmsOwnAccount,
  offeredEmployee,
  pilotDevice,
  reserveFaceAttempt,
  type PilotDevice,
} from './lib/faceClockPilot';

const phoneFallback = { fallback: true, message: 'Use photo and phone to record attendance.' };
const uuid = /^[0-9a-f-]{36}$/i;
type Attempt = typeof faceClockAttempts.$inferSelect;

async function deleteEnrollment(employeeId: string, tenantId: string, identity?: string) {
  const row = await db.transaction(async (tx) => {
    const [record] = await tx
      .select()
      .from(faceClockEnrollments)
      .where(
        and(
          eq(faceClockEnrollments.employeeId, employeeId),
          eq(faceClockEnrollments.tenantId, tenantId),
          identity ? eq(faceClockEnrollments.identity, identity) : undefined,
        ),
      )
      .for('update');
    if (!record) return;
    // If an AWS indexing answer was lost, preserve the external image ID for reconciliation.
    if (record.state === 'indexing' && !record.faceId)
      throw new Error('Face setup needs reconciliation before removal');
    await tx
      .update(faceClockEnrollments)
      .set({ state: 'withdrawing' })
      .where(eq(faceClockEnrollments.identity, record.identity));
    return record;
  });
  if (!row) return false;
  // Revoke local matching first. On AWS failure the HR reset can retry the same deletion.
  await aws.removeLiveFace(row.identity, row.faceId);
  await db
    .delete(faceClockEnrollments)
    .where(
      and(
        eq(faceClockEnrollments.identity, row.identity),
        eq(faceClockEnrollments.state, 'withdrawing'),
      ),
    );
  return true;
}

export async function withdrawFaceClock(employeeId: string, tenantId: string) {
  if (process.env.RENDER_SERVICE_NAME !== 'oto-app-staging') return;
  await deleteEnrollment(employeeId, tenantId);
}

async function enroll(attempt: Attempt, device: PilotDevice, image: Uint8Array) {
  const employee =
    attempt.employeeId && (await storage.getEmployeeInTenant(attempt.employeeId, device.tenantId));
  if (
    !employee ||
    employee.branchId !== device.branchId ||
    (await kioskEmploymentEnded(employee, undefined, device.branchId))
  )
    return phoneFallback;
  // Serialize enrollments so two staff cannot simultaneously register the same live face.
  // The pending row is durable before indexing; the indexed face is saved before association.
  const lock = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('staging-face-enroll'))`);
    const pending = await tx
      .select({ id: faceClockEnrollments.employeeId })
      .from(faceClockEnrollments)
      .where(inArray(faceClockEnrollments.state, ['enrolling', 'indexing']))
      .limit(1);
    if (pending.length) return false;
    return (
      (
        await tx
          .insert(faceClockEnrollments)
          .values({
            employeeId: employee.id,
            tenantId: device.tenantId,
            identity: attempt.id,
            state: 'enrolling',
            consentVersion: 1,
          })
          .onConflictDoNothing()
          .returning()
      ).length > 0
    );
  });
  if (!lock) return phoneFallback;
  try {
    const faceId = await aws.indexLiveFace(image, attempt.id, async () => {
      const rows = await db
        .update(faceClockEnrollments)
        .set({ state: 'indexing' })
        .where(
          and(
            eq(faceClockEnrollments.identity, attempt.id),
            eq(faceClockEnrollments.state, 'enrolling'),
          ),
        )
        .returning();
      if (!rows.length) throw new Error('Enrollment no longer active');
    });
    if (!faceId) {
      await db
        .delete(faceClockEnrollments)
        .where(
          and(
            eq(faceClockEnrollments.identity, attempt.id),
            inArray(faceClockEnrollments.state, ['enrolling', 'indexing']),
          ),
        );
      return phoneFallback;
    }
    const updated = await db
      .update(faceClockEnrollments)
      .set({ faceId, state: 'enrolling' })
      .where(
        and(
          eq(faceClockEnrollments.identity, attempt.id),
          eq(faceClockEnrollments.state, 'indexing'),
        ),
      )
      .returning();
    if (!updated.length) {
      await aws.removeLiveFace(attempt.id, faceId);
      return phoneFallback;
    }
    await aws.associateLiveFace(attempt.id, faceId);
    const activated = await db.transaction(async (tx) => {
      const active = await tx
        .update(faceClockEnrollments)
        .set({ state: 'active' })
        .where(
          and(
            eq(faceClockEnrollments.identity, attempt.id),
            eq(faceClockEnrollments.state, 'enrolling'),
          ),
        )
        .returning();
      if (!active.length) return false;
      await tx
        .update(employees)
        .set({ faceEnrollmentStatus: 'ENROLLED' })
        .where(eq(employees.id, employee.id));
      return true;
    });
    if (!activated) {
      await aws.removeLiveFace(attempt.id, faceId);
      return phoneFallback;
    }
    return { enrolled: true };
  } catch {
    await deleteEnrollment(employee.id, device.tenantId, attempt.id);
    return phoneFallback;
  }
}

async function clock(
  attempt: Attempt,
  device: PilotDevice,
  employee: Employee,
  identity: string,
  score: number,
  liveness: number,
) {
  const zone = device.branch.timezone || 'Asia/Bangkok';
  const now = new Date(),
    day = getLocalDateString(now, zone),
    midnight = getMidnightInTimezone(day, zone);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${employee.id}))`);
    const [active] = await tx
      .select()
      .from(faceClockEnrollments)
      .where(
        and(
          eq(faceClockEnrollments.identity, identity),
          eq(faceClockEnrollments.employeeId, employee.id),
          eq(faceClockEnrollments.tenantId, device.tenantId),
          eq(faceClockEnrollments.state, 'active'),
        ),
      )
      .for('share');
    if (!active || (await kioskEmploymentEnded(employee, undefined, device.branchId)))
      return phoneFallback;
    const [last] = await tx
      .select()
      .from(timeEvents)
      .where(eq(timeEvents.employeeId, employee.id))
      .orderBy(sql`${timeEvents.eventTime} desc`)
      .limit(1);
    const today = last && last.eventTime >= midnight;
    const type = today && last.eventType === 'IN' ? 'OUT' : 'IN';
    const name = { id: employee.id, fullName: employee.fullName };
    // Volunteer comparison mode keeps the phone punch as the attendance record.
    if (process.env.OTO_FACE_CLOCK_MODE !== 'fixture' || !employee.fullName.startsWith('ZZ TEST')) {
      return {
        shadow: true,
        employee: name,
        message: 'Face check complete. Use photo and phone to save attendance.',
      };
    }
    if (last && now.getTime() - last.eventTime.getTime() < 30_000) {
      return {
        clocked: true,
        eventType: last.eventType,
        eventTime: last.eventTime.toISOString(),
        employee: name,
      };
    }
    if (!today) {
      const shift = await storage.getEmployeeScheduledShift(employee.id, day, device.branchId);
      const end = shift && createDateTimeInTimezone(day, shift.endTime, zone).getTime();
      if (
        (end && now.getTime() >= end - 90 * 60_000 && now.getTime() <= end + 6 * 3600_000) ||
        (!shift && !(await storage.getEmployeeAnyScheduledShift(employee.id, day)))
      )
        return phoneFallback;
    }
    const event = await storage.createTimeEvent(
      {
        employeeId: employee.id,
        tenantId: device.tenantId,
        branchId: device.branchId,
        kioskDeviceId: device.id,
        eventTime: now,
        eventType: type,
        authMethod: 'FACE',
        confidenceScore: score,
        livenessScore: liveness,
      },
      tx,
    );
    await tx.insert(kioskAuthAttempts).values({
      employeeId: employee.id,
      branchId: device.branchId,
      kioskDeviceId: device.id,
      attemptTime: now,
      method: 'FACE',
      outcome: 'SUCCESS',
      confidenceScore: score,
      livenessScore: liveness,
    });
    const result = {
      clocked: true,
      eventType: event.eventType,
      eventTime: event.eventTime.toISOString(),
      employee: name,
    };
    await tx
      .update(faceClockAttempts)
      .set({ state: 'done', result })
      .where(eq(faceClockAttempts.id, attempt.id));
    return result;
  });
}

export function registerFaceClockRoutes(
  app: Express,
  resolve: (secret: string | undefined) => Promise<PilotDevice | undefined>,
  takeAttempt: (key: string, ceiling: number, windowMs: number) => boolean,
) {
  async function deviceFor(req: Request) {
    const device = await resolve(req.get('x-kiosk-device-secret'));
    return pilotDevice(device) ? device : undefined;
  }
  app.post('/api/kiosk/face-clock/start', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let reserved: string | null = null;
    try {
      const device = await deviceFor(req);
      if (!device) return res.status(403).json(phoneFallback);
      if (!takeAttempt('staging-face:' + device.id, 20, 60_000))
        return res.status(429).json(phoneFallback);
      const purpose = req.body?.purpose;
      if (purpose !== 'clock' && purpose !== 'enrol') return res.status(400).json(phoneFallback);
      if (purpose === 'clock') {
        const [registered] = await db
          .select({ id: faceClockEnrollments.identity })
          .from(faceClockEnrollments)
          .innerJoin(employees, eq(employees.id, faceClockEnrollments.employeeId))
          .where(
            and(
              eq(faceClockEnrollments.tenantId, device.tenantId),
              eq(employees.branchId, device.branchId),
              eq(faceClockEnrollments.state, 'active'),
            ),
          )
          .limit(1);
        if (!registered) return res.json({ ...phoneFallback, emptyRoster: true });
      }
      let employeeId: string | undefined, eventId: string | undefined;
      if (purpose === 'enrol') {
        if (
          req.body.consent !== true ||
          typeof req.body.offer !== 'string' ||
          req.body.offer.length > 160
        )
          return res.status(400).json(phoneFallback);
        const offered = await offeredEmployee(device, req.body.offer);
        if (!offered || (await kioskEmploymentEnded(offered.employee, undefined, device.branchId)))
          return res.status(403).json(phoneFallback);
        const password = req.body.password;
        if (
          typeof password !== 'string' ||
          password.length > 256 ||
          !(await confirmsOwnAccount(offered.user, password))
        )
          return res
            .status(403)
            .json({
              confirmAccount: true,
              message: 'Confirm your own HR account password or finish without enrolling.',
            });
        employeeId = offered.employee.id;
        eventId = offered.eventId;
      }
      const id = await reserveFaceAttempt(device, purpose, employeeId, eventId);
      if (!id) return res.status(200).json(phoneFallback);
      reserved = id;
      const capture = await aws.startFaceCapture(id);
      await db
        .update(faceClockAttempts)
        .set({ awsSession: capture.sessionId, state: 'ready' })
        .where(eq(faceClockAttempts.id, id));
      return res.json({ attemptId: id, ...capture });
    } catch {
      if (reserved)
        await db
          .update(faceClockAttempts)
          .set({ state: 'done', result: phoneFallback })
          .where(and(eq(faceClockAttempts.id, reserved), eq(faceClockAttempts.state, 'starting')));
      return res.status(503).json(phoneFallback);
    }
  });

  app.post('/api/kiosk/face-clock/cancel', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const device = await deviceFor(req),
      id = req.body?.attemptId;
    if (!device || typeof id !== 'string' || !uuid.test(id))
      return res.status(403).json(phoneFallback);
    await db
      .update(faceClockAttempts)
      .set({ state: 'done', result: phoneFallback })
      .where(
        and(
          eq(faceClockAttempts.id, id),
          eq(faceClockAttempts.deviceId, device.id),
          eq(faceClockAttempts.tenantId, device.tenantId),
          eq(faceClockAttempts.branchId, device.branchId),
          eq(faceClockAttempts.state, 'ready'),
        ),
      );
    return res.sendStatus(204);
  });

  app.post('/api/kiosk/face-clock/finish', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    const id = req.body?.attemptId;
    if (typeof id !== 'string' || !uuid.test(id)) return res.status(400).json(phoneFallback);
    let claimed = false;
    try {
      const device = await deviceFor(req);
      if (!device) return res.status(403).json(phoneFallback);
      const bound = and(
        eq(faceClockAttempts.id, id),
        eq(faceClockAttempts.deviceId, device.id),
        eq(faceClockAttempts.tenantId, device.tenantId),
        eq(faceClockAttempts.branchId, device.branchId),
      );
      const fresh = sql`${faceClockAttempts.createdAt} >= now()-interval '5 minutes'`;
      const [attempt] = await db
        .update(faceClockAttempts)
        .set({ state: 'processing' })
        .where(and(bound, fresh, eq(faceClockAttempts.state, 'ready')))
        .returning();
      if (!attempt?.awsSession) {
        const [prior] = await db.select().from(faceClockAttempts).where(bound).limit(1);
        if (prior?.state === 'done') return res.json(prior.result);
        if (prior?.state === 'processing' && Date.now() - prior.createdAt.getTime() < 5 * 60_000)
          return res.status(409).json({ processing: true });
        return res.status(403).json(phoneFallback);
      }
      claimed = true;
      const live = await aws.liveReference(attempt.awsSession);
      let result: object = phoneFallback;
      if (live && attempt.purpose === 'enrol') result = await enroll(attempt, device, live.image);
      if (live && attempt.purpose === 'clock') {
        const { match } = await aws.searchRoster(live.image);
        if (match && uuid.test(match.userId)) {
          const [row] = await db
            .select()
            .from(faceClockEnrollments)
            .where(
              and(
                eq(faceClockEnrollments.identity, match.userId),
                eq(faceClockEnrollments.state, 'active'),
                eq(faceClockEnrollments.tenantId, device.tenantId),
              ),
            )
            .limit(1);
          const employee =
            row && (await storage.getEmployeeInTenant(row.employeeId, device.tenantId));
          if (employee?.branchId === device.branchId)
            result = await clock(
              attempt,
              device,
              employee,
              match.userId,
              match.score,
              live.liveness,
            );
        }
      }
      await db
        .update(faceClockAttempts)
        .set({ state: 'done', result })
        .where(and(eq(faceClockAttempts.id, id), eq(faceClockAttempts.state, 'processing')));
      return res.json(result);
    } catch {
      if (claimed) {
        const [record] = await db
          .select()
          .from(faceClockAttempts)
          .where(eq(faceClockAttempts.id, id))
          .limit(1);
        if (record?.state === 'done') return res.json(record.result);
        await db
          .update(faceClockAttempts)
          .set({ state: 'done', result: phoneFallback })
          .where(and(eq(faceClockAttempts.id, id), eq(faceClockAttempts.state, 'processing')));
      }
      return res.status(503).json(phoneFallback);
    }
  });
}
