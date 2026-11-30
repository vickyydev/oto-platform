import { and, eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  account, auditLog, branch, department, employee, operator, otoappUsers, role, roleAssignment, rolePermission, schema,
  type Db,
} from '@oto/db';
import { createTestDatabase, stopTestServer } from '@oto/db/testing';
import { INBOX_ROLE_BUNDLES, newId } from '@oto/shared';
import { INBOX_STAFF_ACCESS_SOURCE, moveInboxSeat } from '../src/services/inbox/staff-access';
import { runOtoAppEmployeeSync } from '../src/services/otoapp-employee-sync';
import type { AppDepartment, AppDepartmentSnapshot } from '../src/services/otoapp-departments';
import type { AppEmployee } from '../src/services/otoapp-employees';
import type { Tx } from '../src/services/tx';

/**
 * SCRUM-1087 — the employee copy gives every linked staff login an Inbox seat
 * (`inbox_agent` at their HR department) and moves it when the HR app moves
 * the person, without touching any grant it does not own.
 *
 * The OTO App's employee and department views are stood in for, as the
 * SCRUM-631 house review does; the OTO App's own tables are migrated so the
 * My-pay restriction is read from where the app keeps it. Every scenario runs
 * in a transaction that is rolled back.
 */

const seam = vi.hoisted(() => ({ departments: vi.fn(), employees: vi.fn(), anchors: vi.fn(), role: vi.fn() }));
vi.mock('../src/services/otoapp-departments', async original => ({
  ...await original<typeof import('../src/services/otoapp-departments')>(), readAppDepartmentSnapshot: seam.departments,
}));
vi.mock('../src/services/otoapp-employees', async original => ({
  ...await original<typeof import('../src/services/otoapp-employees')>(),
  listAppEmployees: seam.employees, otoAppEmployeesInstalled: async () => true,
}));
vi.mock('../src/services/oto-app-users', async original => ({
  ...await original<typeof import('../src/services/oto-app-users')>(), reconcileOtoAppRole: seam.role,
}));
vi.mock('@oto/db', async original => ({
  ...await original<typeof import('@oto/db')>(), appTenantAnchors: seam.anchors,
}));

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let pool: pg.Pool;
let db: Db;
const now = new Date('2026-11-30T05:00:00.000Z');

beforeAll(async () => {
  database = await createTestDatabase({ otoapp: true });
  pool = new pg.Pool({ connectionString: database.url });
  db = drizzle(pool, { schema }) as Db;
}, 240_000);
beforeEach(() => {
  seam.departments.mockReset(); seam.employees.mockReset(); seam.anchors.mockReset();
  seam.role.mockReset().mockResolvedValue(null);
});
afterAll(async () => { await pool?.end(); await database?.drop(); await stopTestServer(); });

async function fixture(tx: Tx, opts: { agentRole?: boolean } = {}) {
  const f = {
    operatorId: newId(), tenantId: newId(), branchA: newId(), appA: newId(),
    agentRoleId: newId(), managerRoleId: newId(), birthdays: newId(),
    snapshot: { departments: [], branches: [], members: [] } as AppDepartmentSnapshot, rows: [] as AppEmployee[],
  };
  await tx.insert(operator).values({ id: f.operatorId, name: 'ZZ TEST inbox seats' });
  await tx.insert(branch).values({ id: f.branchA, operatorId: f.operatorId, name: 'ZZ TEST park', code: `zz-1087-${f.branchA.slice(-6)}` });
  if (opts.agentRole !== false) {
    await tx.insert(role).values([
      { id: f.agentRoleId, operatorId: f.operatorId, name: 'inbox_agent' },
      { id: f.managerRoleId, operatorId: f.operatorId, name: 'inbox_manager' },
    ]);
    await tx.insert(rolePermission).values([
      ...INBOX_ROLE_BUNDLES.inbox_agent.map(permission => ({ id: newId(), roleId: f.agentRoleId, permission })),
      ...INBOX_ROLE_BUNDLES.inbox_manager.map(permission => ({ id: newId(), roleId: f.managerRoleId, permission })),
    ]);
  }
  // The Inbox's own department, laid by platform-sync and never copied from the HR app.
  await tx.insert(department).values({ id: f.birthdays, operatorId: f.operatorId, branchId: null, name: 'ZZ TEST Birthdays & Events' });
  seam.departments.mockResolvedValue(f.snapshot);
  seam.employees.mockResolvedValue(f.rows);
  seam.anchors.mockResolvedValue(new Map([[f.tenantId, [f.operatorId]]]));
  return f;
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function scenario(work: (tx: Tx, f: Fixture) => Promise<void>, opts: { agentRole?: boolean } = {}) {
  const rollback = Symbol('s1087 scenario rollback');
  try {
    await db.transaction(async tx => { await work(tx, await fixture(tx, opts)); throw rollback; });
  } catch (error) { if (error !== rollback) throw error; }
}
const run = (tx: Tx) => runOtoAppEmployeeSync(tx as unknown as Db, now);

function hrDepartment(f: Fixture, name: string): AppDepartment {
  const row = { id: newId(), tenantId: f.tenantId, name, isActive: true, updatedAt: now };
  f.snapshot.departments.push(row);
  f.snapshot.branches.push({ departmentId: row.id, tenantId: f.tenantId, otoappBranchId: f.appA, branchId: f.branchA });
  return row;
}
function staff(f: Fixture, primaryDepartmentId: string | null, platformUserId: string | null = null): AppEmployee {
  const row: AppEmployee = { id: newId(), tenantId: f.tenantId, otoappBranchId: f.appA, branchId: f.branchA,
    fullName: 'ZZ TEST seated person', nickname: 'ZZ TEST', phone: null,
    email: `zz-test-${newId()}@example.invalid`, status: 'active', employmentState: 'ACTIVE',
    lastWorkingDay: null, updatedAt: now, platformUserId };
  f.rows.push(row);
  f.snapshot.members.push({ id: row.id, tenantId: row.tenantId, otoappBranchId: row.otoappBranchId,
    branchId: row.branchId, primaryDepartmentId });
  return row;
}
const memberOf = (f: Fixture, person: AppEmployee) => f.snapshot.members.find(m => m.id === person.id)!;
async function login(tx: Tx, f: Fixture, status: 'active' | 'inactive' = 'active') {
  const id = newId();
  await tx.insert(account).values({ id, operatorId: f.operatorId, phone: `ZZ TEST ${id}`, status });
  return id;
}
async function projectionOf(tx: Tx, f: Fixture, master: AppDepartment) {
  const [row] = await tx.select().from(department)
    .where(and(eq(department.operatorId, f.operatorId), eq(department.externalId, master.id)));
  expect(row, 'the copy made the department').toBeDefined();
  return row!.id;
}
async function grants(tx: Tx, accountId: string) {
  return (await tx.select({ roleName: role.name, scopeType: roleAssignment.scopeType, scopeId: roleAssignment.scopeId })
    .from(roleAssignment).innerJoin(role, eq(role.id, roleAssignment.roleId))
    .where(eq(roleAssignment.accountId, accountId)))
    .map(g => `${g.roleName}@${g.scopeType}:${g.scopeId}`).sort();
}
async function seatAudits(tx: Tx, f: Fixture) {
  return tx.select().from(auditLog).where(and(eq(auditLog.operatorId, f.operatorId),
    inArray(auditLog.action, ['role_assignment.create', 'role_assignment.delete'])));
}

describe('SCRUM-1087 — the employee copy seats staff in the Inbox at their HR department', () => {
  it('linking a login to a copy that has a department seats it there, audited with the system actor', async () => {
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      const person = staff(f, reception.id);
      await run(tx); // The copy and its department exist; nobody is linked yet.
      const accountId = await login(tx, f);
      person.platformUserId = accountId;
      const summary = await run(tx);
      const receptionId = await projectionOf(tx, f, reception);
      expect((await tx.select().from(account).where(eq(account.id, accountId)))[0]!.employeeId).not.toBeNull();
      expect(await grants(tx, accountId)).toEqual([`inbox_agent@department:${receptionId}`]);
      expect(summary.inboxSeats).toEqual({ added: 1, removed: 0 });
      const [row] = await seatAudits(tx, f);
      expect(row).toMatchObject({ actorAccountId: null, action: 'role_assignment.create', branchId: f.branchA });
      expect(row!.after).toMatchObject({ accountId, roleName: 'inbox_agent', scopeType: 'department', scopeId: receptionId,
        source: INBOX_STAFF_ACCESS_SOURCE, reason: 'account_linked' });
    });
  });

  it('a new hire linked in the same run is seated once the department copy places them', async () => {
    await scenario(async (tx, f) => {
      const kitchen = hrDepartment(f, 'ZZ TEST Kitchen');
      const accountId = await login(tx, f);
      staff(f, kitchen.id, accountId);
      await run(tx);
      expect(await grants(tx, accountId)).toEqual([`inbox_agent@department:${await projectionOf(tx, f, kitchen)}`]);
    });
  });

  it('a department move swaps the seat and leaves every grant the copy does not own', async () => {
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      const kitchen = hrDepartment(f, 'ZZ TEST Kitchen');
      const waiter = hrDepartment(f, 'ZZ TEST Waiter');
      const accountId = await login(tx, f);
      const person = staff(f, reception.id, accountId);
      await run(tx);
      const [receptionId, kitchenId, waiterId] = [await projectionOf(tx, f, reception),
        await projectionOf(tx, f, kitchen), await projectionOf(tx, f, waiter)];
      // An administrator's own grants: a second HR department, the Inbox's
      // Birthdays department, and the park's manager role.
      await tx.insert(roleAssignment).values([
        { id: newId(), accountId, roleId: f.agentRoleId, scopeType: 'department', scopeId: waiterId },
        { id: newId(), accountId, roleId: f.agentRoleId, scopeType: 'department', scopeId: f.birthdays },
        { id: newId(), accountId, roleId: f.managerRoleId, scopeType: 'branch', scopeId: f.branchA },
      ]);
      const before = (await seatAudits(tx, f)).length;
      memberOf(f, person).primaryDepartmentId = kitchen.id;
      const summary = await run(tx);
      expect(await grants(tx, accountId)).toEqual([
        `inbox_agent@department:${f.birthdays}`, `inbox_agent@department:${kitchenId}`,
        `inbox_agent@department:${waiterId}`, `inbox_manager@branch:${f.branchA}`,
      ].sort());
      expect(summary.inboxSeats).toEqual({ added: 1, removed: 1 });
      const rows = (await seatAudits(tx, f)).slice(before);
      expect(rows.map(r => r.action).sort()).toEqual(['role_assignment.create', 'role_assignment.delete']);
      const removal = rows.find(r => r.action === 'role_assignment.delete')!;
      expect(removal.actorAccountId).toBeNull();
      expect(removal.before).toMatchObject({ accountId, scopeType: 'department', scopeId: receptionId });
      expect(removal.after).toMatchObject({ source: INBOX_STAFF_ACCESS_SOURCE, reason: 'department_moved', movedTo: kitchenId });

      // Moved out of every department: the seat goes, the others stay.
      memberOf(f, person).primaryDepartmentId = null;
      await run(tx);
      expect(await grants(tx, accountId)).toEqual([
        `inbox_agent@department:${f.birthdays}`, `inbox_agent@department:${waiterId}`, `inbox_manager@branch:${f.branchA}`,
      ].sort());
    });
  });

  it('a replay leaves one row, and a run with nothing changed writes nothing', async () => {
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      const accountId = await login(tx, f);
      staff(f, reception.id, accountId);
      await run(tx);
      const audits = await seatAudits(tx, f);
      const again = await run(tx);
      expect(again.inboxSeats).toEqual({ added: 0, removed: 0 });
      expect(await grants(tx, accountId)).toHaveLength(1);
      expect(await seatAudits(tx, f)).toEqual(audits);
      // The same seat asked for directly again is a no-op too.
      const receptionId = await projectionOf(tx, f, reception);
      expect(await moveInboxSeat(tx, { operatorId: f.operatorId, accountId, from: null, to: receptionId, reason: 'account_linked' }))
        .toEqual({ added: null, removed: null, skipped: null });
      expect(await grants(tx, accountId)).toHaveLength(1);
    });
  });

  it('an inactive login, a leaver and an operator-wide reader are not seated', async () => {
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      const inactive = await login(tx, f, 'inactive');
      staff(f, reception.id, inactive);
      const reader = await login(tx, f);
      const readerRole = newId();
      await tx.insert(role).values({ id: readerRole, operatorId: f.operatorId, name: 'ZZ TEST owner' });
      await tx.insert(rolePermission).values({ id: newId(), roleId: readerRole, permission: 'inbox:conversation:read' });
      await tx.insert(roleAssignment).values({ id: newId(), accountId: reader, roleId: readerRole, scopeType: 'operator', scopeId: f.operatorId });
      staff(f, reception.id, reader);
      const leaving = await login(tx, f);
      const leaver = staff(f, reception.id, leaving);
      await run(tx);
      expect(await grants(tx, inactive)).toEqual([]);
      expect(await grants(tx, reader)).toEqual([`ZZ TEST owner@operator:${f.operatorId}`]);
      expect(await grants(tx, leaving)).toHaveLength(1);

      // The HR app says the person left, and moves them on the way out: nothing changes.
      leaver.employmentState = 'LEFT';
      const kitchen = hrDepartment(f, 'ZZ TEST Kitchen');
      memberOf(f, leaver).primaryDepartmentId = kitchen.id;
      const before = await grants(tx, leaving);
      await run(tx);
      expect(await grants(tx, leaving)).toEqual(before);
    });
  });

  it('a login the HR app limited to My pay is not seated', async () => {
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      staff(f, reception.id);
      await run(tx);
      const receptionId = await projectionOf(tx, f, reception);
      const accountId = await login(tx, f);
      const userId = newId();
      await tx.insert(otoappUsers).values({ id: userId, email: `${userId}@zz-test.invalid`, password: 'ZZ TEST unusable hash',
        fullName: 'ZZ TEST s1087 pay only', role: 'staff', isActive: true, mustChangePassword: false, platformUserId: accountId });
      // The app's own restriction trigger queues an event for the platform; not this test's subject.
      await tx.execute(sql`alter table otoapp.users disable trigger users_login_restriction_event`);
      await tx.execute(sql`update otoapp.users set access_mode = 'pay_only' where id = ${userId}`);
      expect(await moveInboxSeat(tx, { operatorId: f.operatorId, accountId, from: null, to: receptionId, reason: 'account_linked' }))
        .toEqual({ added: null, removed: null, skipped: 'pay_only' });
      expect(await grants(tx, accountId)).toEqual([]);
      await tx.execute(sql`update otoapp.users set access_mode = 'full' where id = ${userId}`);
      expect((await moveInboxSeat(tx, { operatorId: f.operatorId, accountId, from: null, to: receptionId, reason: 'account_linked' })).added)
        .toBe(receptionId);
    });
  });

  it('never grants at an archived or a non-copied department, and never makes the role', async () => {
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      staff(f, reception.id);
      await run(tx);
      const receptionId = await projectionOf(tx, f, reception);
      const accountId = await login(tx, f);
      expect((await moveInboxSeat(tx, { operatorId: f.operatorId, accountId, from: null, to: f.birthdays, reason: 'account_linked' })).added).toBeNull();
      await tx.update(department).set({ archivedAt: now }).where(eq(department.id, receptionId));
      expect((await moveInboxSeat(tx, { operatorId: f.operatorId, accountId, from: null, to: receptionId, reason: 'account_linked' })).added).toBeNull();
      expect(await grants(tx, accountId)).toEqual([]);
    });
    await scenario(async (tx, f) => {
      const reception = hrDepartment(f, 'ZZ TEST Reception');
      const accountId = await login(tx, f);
      staff(f, reception.id, accountId);
      const summary = await run(tx);
      expect(await grants(tx, accountId)).toEqual([]);
      expect(summary.inboxSeats).toEqual({ added: 0, removed: 0 });
      expect(await tx.select().from(role).where(eq(role.operatorId, f.operatorId))).toEqual([]);
      expect((await tx.select().from(employee).where(eq(employee.operatorId, f.operatorId)))[0]!.departmentId).not.toBeNull();
    }, { agentRole: false });
  });
});
