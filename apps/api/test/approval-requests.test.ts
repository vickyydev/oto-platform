import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { auditLog } from '@oto/db';
import { newId, type ApprovalRequest, type ApprovalRequestCreateAnswer } from '@oto/shared';
import type {
  DirectoryApprovalRequest,
  DirectoryApprovalRequestBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import {
  CENTRAL_BRANCH_CODE,
  CHALONG_BRANCH_CODE,
  CHALONG_MANAGER,
  RECEPTION,
  branchIdByCode,
  createTestContext,
  signInAs,
  teardownAll,
  type TestContext,
} from './helpers';

/**
 * SCRUM-1200 — A MANAGER'S APPROVAL, ASKED FROM THE POS (contract 4.4).
 *
 * The OTO App keeps the request and tells its managers; here its directory is
 * a stand-in that keeps requests in memory and answers as the app's routes do
 * (`approvalRequestRoutes.ts`, checked against the app's own tables by
 * `apps/oto-app/tests/approval-requests.check.ts`). Pinned:
 *   - reception asks at its branch: the app is asked under the till's id with
 *     the platform branch and the name the park calls the account, 201, one
 *     audit row `approval_request.create`;
 *   - the same id again is the app's replay: 200 under x-oto-replay, no second
 *     audit row;
 *   - a reason is required (400, nothing asked);
 *   - the app's refusals in words: no manager (409 APPROVAL_NO_MANAGER), no
 *     branch (409 APPROVAL_BRANCH_NOT_MAPPED), no answer (503 APPROVAL_UNAVAILABLE);
 *   - read: pending, then approved with the manager's note; another branch's
 *     request is 404;
 *   - the permission: a manager of another branch cannot ask at this one.
 */

let ctx: TestContext;
let central: string;
let chalong: string;
let reception: string;
let chalongManager: string;

type Plan = 'app' | 'no_manager' | 'not_mapped' | 'unreachable';
const plan: Plan[] = [];
const calls: DirectoryApprovalRequestBody[] = [];
const stored = new Map<string, DirectoryApprovalRequest>();

const refuse = (status: number, code: string, message: string) =>
  ({ ok: false as const, status, code, message, retryable: false });

const unused = async () =>
  ({ ok: false as const, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'not used here', retryable: true as const });

const directory: OtoAppDirectory = {
  configured: true,
  checkinAttendee: unused,
  addAttendee: unused,
  async createApprovalRequest(body) {
    calls.push(body);
    const step = plan.shift() ?? 'app';
    if (step === 'unreachable') {
      return { ok: false, status: null, code: 'OTOAPP_DIRECTORY_UNREACHABLE', message: 'The OTO App did not answer', retryable: true };
    }
    if (step === 'no_manager') return refuse(409, 'OTOAPP_NO_MANAGER', 'No manager');
    if (step === 'not_mapped') return refuse(404, 'OTOAPP_BRANCH_NOT_MAPPED', 'No branch');
    const earlier = stored.get(body.id);
    if (earlier) {
      if (earlier.reason !== body.reason) return refuse(409, 'OTOAPP_ID_IN_USE', 'Taken');
      return { ok: true, status: 200, body: { request: earlier, replayed: true } };
    }
    const request: DirectoryApprovalRequest = {
      id: body.id,
      coreBranchId: body.coreBranchId,
      requestType: body.requestType,
      reason: body.reason,
      subject: { type: body.subject.type, id: body.subject.id ?? null, label: body.subject.label },
      payload: body.payload,
      status: 'pending',
      requestedByName: body.requestedByName,
      decidedByName: null,
      decisionNote: null,
      decidedAt: null,
      createdAt: new Date().toISOString(),
    };
    stored.set(body.id, request);
    return { ok: true, status: 201, body: { request, replayed: false } };
  },
  async readApprovalRequest(id): Promise<DirectoryOutcome<{ request: DirectoryApprovalRequest }>> {
    const request = stored.get(id);
    if (!request) return refuse(404, 'OTOAPP_APPROVAL_REQUEST_NOT_FOUND', 'No such approval request');
    return { ok: true, status: 200, body: { request } };
  },
};

async function call<T>(method: 'GET' | 'POST', cookie: string, url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    headers: { cookie },
  });
  return { status: res.statusCode, body: res.json() as T & { error?: { code: string; message: string } }, headers: res.headers };
}

const ask = (over: Record<string, unknown> = {}, cookie = reception) =>
  call<ApprovalRequestCreateAnswer>('POST', cookie, '/approval-requests', {
    id: newId(),
    branchId: central,
    requestType: 'party_fourth_at_time',
    reason: 'ZZ TEST The family can only come at two.',
    subject: { type: 'party_slot', id: null, label: 'Sat 20 Dec, 14:00 to 16:00, Birthday Package' },
    payload: { eventDate: '2026-12-20', startTime: '14:00', endTime: '16:00', overlapCount: 3 },
    ...over,
  });

const auditRows = (id: string) =>
  ctx.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entityType, 'approval_request'), eq(auditLog.entityId, id)));

beforeAll(async () => {
  ctx = await createTestContext();
  (ctx.app as unknown as { otoAppDirectory: OtoAppDirectory }).otoAppDirectory = directory;
  central = await branchIdByCode(ctx.db, CENTRAL_BRANCH_CODE);
  chalong = await branchIdByCode(ctx.db, CHALONG_BRANCH_CODE);
  reception = await signInAs(ctx.app, RECEPTION.phone, RECEPTION.password);
  chalongManager = await signInAs(ctx.app, CHALONG_MANAGER.phone, CHALONG_MANAGER.password);
});

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

beforeEach(() => {
  plan.length = 0;
  calls.length = 0;
});

describe('POST /approval-requests', () => {
  it('asks the OTO App under the till id and records one audit row', async () => {
    const id = newId();
    const res = await ask({ id });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.replayed).toBe(false);
    expect(res.body.request.id).toBe(id);
    expect(res.body.request.status).toBe('pending');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      id,
      coreBranchId: central,
      requestType: 'party_fourth_at_time',
      reason: 'ZZ TEST The family can only come at two.',
    });
    expect(calls[0]!.requestedByName.length).toBeGreaterThan(0);
    const rows = await auditRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe('approval_request.create');
    expect(rows[0]!.branchId).toBe(central);

    const again = await ask({ id });
    expect(again.status).toBe(200);
    expect(again.headers['x-oto-replay']).toBe('true');
    expect(again.body.replayed).toBe(true);
    expect(await auditRows(id)).toHaveLength(1);
  });

  it('requires a reason and asks nobody without one', async () => {
    const res = await ask({ reason: '   ' });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("says the OTO App's refusals in words, with nothing recorded", async () => {
    plan.push('no_manager');
    const none = await ask();
    expect(none.status).toBe(409);
    expect(none.body.error?.code).toBe('APPROVAL_NO_MANAGER');
    plan.push('not_mapped');
    const unmapped = await ask();
    expect(unmapped.status).toBe(409);
    expect(unmapped.body.error?.code).toBe('APPROVAL_BRANCH_NOT_MAPPED');
    plan.push('unreachable');
    const id = newId();
    const silent = await ask({ id });
    expect(silent.status).toBe(503);
    expect(silent.body.error?.code).toBe('APPROVAL_UNAVAILABLE');
    expect(await auditRows(id)).toHaveLength(0);
    const taken = await ask({ id: [...stored.keys()][0], reason: 'ZZ TEST another reason' });
    expect(taken.status).toBe(409);
    expect(taken.body.error?.code).toBe('APPROVAL_ID_IN_USE');
  });

  it('needs pos:approval:request at the branch asked for', async () => {
    const res = await ask({}, chalongManager);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});

describe('GET /approval-requests/:id', () => {
  it('reads pending, then the decision with the note; another branch is 404', async () => {
    const id = newId();
    expect((await ask({ id })).status).toBe(201);
    const pending = await call<{ request: ApprovalRequest }>('GET', reception, `/approval-requests/${id}?branchId=${central}`);
    expect(pending.status).toBe(200);
    expect(pending.body.request.status).toBe('pending');

    stored.set(id, {
      ...stored.get(id)!,
      status: 'approved',
      decidedByName: 'ZZ TEST Manager',
      decisionNote: 'ZZ TEST Use the small room.',
      decidedAt: new Date().toISOString(),
    });
    const decided = await call<{ request: ApprovalRequest }>('GET', reception, `/approval-requests/${id}?branchId=${central}`);
    expect(decided.status).toBe(200);
    expect(decided.body.request).toMatchObject({
      status: 'approved',
      decidedByName: 'ZZ TEST Manager',
      decisionNote: 'ZZ TEST Use the small room.',
    });

    const elsewhere = await call<{ request: ApprovalRequest }>('GET', chalongManager, `/approval-requests/${id}?branchId=${chalong}`);
    expect(elsewhere.status).toBe(404);
    expect(elsewhere.body.error?.code).toBe('APPROVAL_REQUEST_NOT_FOUND');
    const none = await call('GET', reception, `/approval-requests/${newId()}?branchId=${central}`);
    expect(none.status).toBe(404);
  });
});
