import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { STSClient } from '@aws-sdk/client-sts';
import { RekognitionClient } from '@aws-sdk/client-rekognition';
import { pool } from '../server/db';
import { registerFaceClockRoutes, withdrawFaceClock } from '../server/face-clock-routes';
import { faceClockBudget, offerAfterPhone, reserveFaceAttempt } from '../server/lib/faceClockPilot';
import { storage } from '../server/storage';

// This harness requires an empty, disposable database. It never streams a face or calls AWS.
const url = new URL(process.env.DATABASE_URL!);
assert(['localhost', '127.0.0.1'].includes(url.hostname));
assert(
  /^\/oto_test_[a-z0-9_]+$/.test(url.pathname) ||
    (url.username === 'face_test' && url.pathname === '/postgres'),
);
const sql = async (text: string, args: unknown[] = []) => (await pool.query(text, args)).rows;
assert.equal((await sql('select count(*)::int n from face_clock_spend'))[0].n, 0);
const tenantId = randomUUID(),
  branchId = randomUUID(),
  id = randomUUID(),
  person = randomUUID(),
  account = randomUUID(),
  platform = randomUUID(),
  event = randomUUID();
const device = {
  id,
  tenantId,
  branchId,
  branch: { timezone: 'Asia/Bangkok' },
  kioskType: 'face_recognition',
};
Object.assign(process.env, {
  RENDER_SERVICE_NAME: 'oto-app-staging',
  AWS_ROLE_ARN: 'arn:aws:iam::000000000000:role/oto-face-clock-staging-app',
  AWS_WEB_IDENTITY_TOKEN_FILE: 'unused-by-test',
  OTO_FACE_CLOCK_PILOT_TENANT_ID: tenantId,
  OTO_FACE_CLOCK_PILOT_DEVICE_ID: id,
  OTO_FACE_CLOCK_MODE: 'fixture',
});
const password = randomBytes(24).toString('hex');
const service = express();
service.use(express.json());
let signOuts = 0;
service.post('/auth/sign-in', (req, res) => {
  if (req.body.password !== password) return res.sendStatus(401);
  res.cookie('session', randomUUID()).json({ accountId: platform, mustChangePassword: false });
});
service.post('/auth/sign-out', (req, res) => {
  assert(req.headers.cookie);
  signOuts++;
  res.sendStatus(204);
});
registerFaceClockRoutes(
  service,
  async (key) => (key === id ? device : undefined),
  () => true,
);
const server = service.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
process.env.PLATFORM_API_URL = origin;
const call = async (path: string, body: object, key: string = id) => {
  const r = await fetch(origin + '/api/kiosk/face-clock/' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kiosk-device-secret': key },
    body: JSON.stringify(body),
  });
  return { code: r.status, ...(await r.json()) };
};
let matchedId: string | undefined,
  ambiguity = false,
  live = true,
  faceCount = 0,
  cameraSessions = 0,
  searches = 0,
  failDelete = false;
const faceId = randomUUID();
const originalSts = STSClient.prototype.send,
  originalRekognition = RekognitionClient.prototype.send;
STSClient.prototype.send = (async () => ({
  Credentials: { AccessKeyId: 'fixture', SecretAccessKey: 'fixture', SessionToken: 'fixture' },
})) as typeof originalSts;
RekognitionClient.prototype.send = (async (command: {
  constructor: { name: string };
  input: Record<string, unknown>;
}) => {
  switch (command.constructor.name) {
    case 'CreateFaceLivenessSessionCommand':
      cameraSessions++;
      return { SessionId: randomUUID() };
    case 'GetFaceLivenessSessionResultsCommand':
      return {
        Status: 'SUCCEEDED',
        Confidence: live ? 99 : 80,
        ReferenceImage: { Bytes: Uint8Array.of(1) },
      };
    case 'DescribeCollectionCommand':
      return { UserCount: faceCount, FaceCount: faceCount };
    case 'DetectFacesCommand':
      return { FaceDetails: [{}] };
    case 'SearchUsersByImageCommand':
      searches++;
      return {
        SearchedFace: {},
        UnsearchedFaces: [],
        UserMatches: matchedId
          ? [
              { User: { UserId: matchedId, UserStatus: 'ACTIVE' }, Similarity: 99.5 },
              ...(ambiguity ? [{ User: { UserId: randomUUID() }, Similarity: 98 }] : []),
            ]
          : [],
      };
    case 'IndexFacesCommand':
      faceCount++;
      return { FaceRecords: [{ Face: { FaceId: faceId } }] };
    case 'CreateUserCommand':
      matchedId = String(command.input.UserId);
      return {};
    case 'AssociateFacesCommand':
      return { AssociatedFaces: [{ FaceId: faceId }] };
    case 'DeleteUserCommand':
      if (failDelete) throw Error('fixture removal failure');
      matchedId = undefined;
      return {};
    case 'DeleteFacesCommand':
      faceCount--;
      return { DeletedFaces: [faceId] };
    default:
      throw Error('Unexpected AWS operation ' + command.constructor.name);
  }
}) as typeof originalRekognition;
try {
  await sql("insert into tenants(id,name,slug) values($1,'ZZ TEST Face Clock',$2)", [
    tenantId,
    'zz-test-' + tenantId,
  ]);
  await sql(
    "insert into branches(id,tenant_id,name,address,timezone) values($1,$2,'ZZ TEST Face Clock','ZZ TEST','Asia/Bangkok')",
    [branchId, tenantId],
  );
  await sql(
    "insert into kiosk_devices(id,branch_id,tenant_id,name) values($1,$2,$3,'ZZ TEST Tablet')",
    [id, branchId, tenantId],
  );
  await sql(
    "insert into users(id,platform_user_id,email,password,phone_e164,full_name,role,is_active) values($1,$2,$3,$4,$5,'ZZ TEST User','staff',true)",
    [account, platform, account + '@example.invalid', password, '+66000000000'],
  );
  await sql(
    "insert into employees(id,tenant_id,branch_id,full_name,email,nickname,status,user_id) values($1,$2,$3,'ZZ TEST Employee',$4,'ZZ','active',$5)",
    [person, tenantId, branchId, person + '@example.invalid', account],
  );
  await sql(
    "insert into time_events(id,employee_id,branch_id,tenant_id,kiosk_device_id,event_type,event_time,auth_method) values($1,$2,$3,$4,$5,'IN',(now() at time zone 'UTC')-interval '45 seconds','PHONE_FALLBACK')",
    [event, person, branchId, tenantId, id],
  );
  const employee = await storage.getEmployeeInTenant(person, tenantId);
  assert(employee);
  const offer = await offerAfterPhone(device, employee, event);
  assert(offer);
  const body = { purpose: 'enrol', offer, password, consent: true };
  assert.equal((await call('start', { ...body, consent: false })).code, 400);
  assert.equal((await call('start', { ...body, password: 'incorrect' })).code, 403);
  assert.equal((await call('start', body, 'other device')).code, 403);
  assert.equal(cameraSessions, 0);
  const cancelled = await call('start', body);
  assert(cancelled.attemptId);
  // The count is reserved even on cancel, but the employee can retry the same saved punch.
  const cancelledResponse = await fetch(origin + '/api/kiosk/face-clock/cancel', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-kiosk-device-secret': id },
    body: JSON.stringify({ attemptId: cancelled.attemptId }),
  });
  assert.equal(cancelledResponse.status, 204);
  assert((await call('finish', { attemptId: cancelled.attemptId })).fallback);
  const enrol = await call('start', body);
  assert.equal(enrol.code, 200);
  assert(enrol.attemptId);
  assert.equal(signOuts, 2);
  assert.equal((await call('finish', { attemptId: enrol.attemptId })).enrolled, true);
  assert.equal(
    (await sql('select count(*)::int n from time_events where employee_id=$1', [person]))[0].n,
    1,
  );
  assert.equal(await offerAfterPhone(device, employee, event), undefined);
  const punch = async () => {
    const start = await call('start', { purpose: 'clock' });
    assert(start.attemptId);
    return { id: start.attemptId, result: await call('finish', { attemptId: start.attemptId }) };
  };
  live = false;
  const before = searches;
  assert((await punch()).result.fallback);
  assert.equal(searches, before);
  live = true;
  ambiguity = true;
  assert((await punch()).result.fallback);
  ambiguity = false;
  process.env.OTO_FACE_CLOCK_MODE = 'shadow';
  assert((await punch()).result.shadow);
  process.env.OTO_FACE_CLOCK_MODE = 'fixture';
  const out = await punch();
  assert.equal(out.result.eventType, 'OUT');
  assert(out.result.clocked);
  assert.equal((await call('finish', { attemptId: out.id })).eventTime, out.result.eventTime);
  await sql("update face_clock_attempts set created_at=now()-interval '6 minutes' where id=$1", [
    out.id,
  ]);
  assert.equal((await call('finish', { attemptId: out.id })).eventTime, out.result.eventTime);
  const presence = await sql('select is_clocked_in from employee_presence where employee_id=$1', [
    person,
  ]);
  assert.equal(presence[0].is_clocked_in, false);
  await sql(
    "update time_events set event_time=(now() at time zone 'UTC')-interval '32 seconds' where employee_id=$1 and auth_method='FACE'",
    [person],
  );
  const clockIn = await punch();
  assert.equal(clockIn.result.eventType, 'IN');
  assert.equal(
    (await sql('select is_clocked_in from employee_presence where employee_id=$1', [person]))[0]
      .is_clocked_in,
    true,
  );
  const events = await sql(
    "select event_type from time_events where employee_id=$1 and auth_method='FACE' order by event_time",
    [person],
  );
  assert.deepEqual(
    events.map((e) => e.event_type),
    ['OUT', 'IN'],
  );
  const audits = await sql(
    "select count(*)::int n from kiosk_auth_attempts where employee_id=$1 and method='FACE' and outcome='SUCCESS'",
    [person],
  );
  assert.equal(audits[0].n, 2);
  const limit = faceClockBudget.monthly - faceClockBudget.storageAllowance;
  await sql('update face_clock_spend set reserved_micros=$1', [limit - faceClockBudget.clock]);
  const slots = await Promise.all(
    Array.from({ length: 8 }, () => reserveFaceAttempt(device, 'clock')),
  );
  assert.equal(slots.filter(Boolean).length, 1);
  const sessions = cameraSessions;
  assert((await call('start', { purpose: 'clock' })).fallback);
  assert.equal(cameraSessions, sessions);
  assert.equal(
    (await sql('select reserved_micros from face_clock_spend'))[0].reserved_micros,
    limit,
  );
  failDelete = true;
  await assert.rejects(withdrawFaceClock(person, tenantId));
  assert((await call('start', { purpose: 'clock' })).emptyRoster);
  failDelete = false;
  await withdrawFaceClock(person, tenantId);
  assert.equal(faceCount, 0);
  console.log(
    'PASS: consent, personal login, device scope, saved phone event, liveness, ambiguity, shadow, face OUT and IN, independent presence/audit, replay, withdrawal and eight simultaneous budget reservations.',
  );
} finally {
  STSClient.prototype.send = originalSts;
  RekognitionClient.prototype.send = originalRekognition;
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  await pool.end();
}
