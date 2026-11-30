import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { branch, department, operator, opsRun, schema, team, type Db } from '@oto/db';
import { createTestDatabase, stopTestServer } from '@oto/db/testing';
import { newId } from '@oto/shared';
import { DEPARTMENT_SYNC_CASES } from '../src/services/otoapp-department-sync';
import { OTOAPP_EMPLOYEE_SYNC_RUN, runOtoAppEmployeeSync } from '../src/services/otoapp-employee-sync';
import type { AppDepartment, AppDepartmentSnapshot } from '../src/services/otoapp-departments';
import type { Tx } from '../src/services/tx';

/**
 * SCRUM-1087 — a team left on a department the HR copy has retired is a dead
 * end: nobody can be a member, and its conversations reach only operator-wide
 * readers. Both reception teams sat like that on staging. The copy now files
 * it on the Failures page, naming the team and the department, and re-points
 * nothing itself.
 */

const seam = vi.hoisted(() => ({ departments: vi.fn(), employees: vi.fn(), anchors: vi.fn() }));
vi.mock('../src/services/otoapp-departments', async original => ({
  ...await original<typeof import('../src/services/otoapp-departments')>(), readAppDepartmentSnapshot: seam.departments,
}));
vi.mock('../src/services/otoapp-employees', async original => ({
  ...await original<typeof import('../src/services/otoapp-employees')>(),
  listAppEmployees: seam.employees, otoAppEmployeesInstalled: async () => true,
}));
vi.mock('@oto/db', async original => ({
  ...await original<typeof import('@oto/db')>(), appTenantAnchors: seam.anchors,
}));

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let pool: pg.Pool;
let db: Db;
const now = new Date('2026-11-30T05:00:00.000Z');

beforeAll(async () => {
  database = await createTestDatabase();
  pool = new pg.Pool({ connectionString: database.url });
  db = drizzle(pool, { schema }) as Db;
});
beforeEach(() => { seam.departments.mockReset(); seam.employees.mockReset(); seam.anchors.mockReset(); });
afterAll(async () => { await pool?.end(); await database?.drop(); await stopTestServer(); });

interface Fixture { operatorId: string; branchId: string; add: (name: string) => AppDepartment }
async function scenario(work: (tx: Tx, f: Fixture) => Promise<void>) {
  const rollback = Symbol('s1087 team scenario rollback');
  try {
    await db.transaction(async tx => {
      const operatorId = newId(), branchId = newId(), tenantId = newId();
      const snapshot: AppDepartmentSnapshot = { departments: [], branches: [], members: [] };
      await tx.insert(operator).values({ id: operatorId, name: 'ZZ TEST team dead end' });
      await tx.insert(branch).values({ id: branchId, operatorId, name: 'ZZ TEST park', code: `zz-1087t-${branchId.slice(-6)}` });
      seam.departments.mockResolvedValue(snapshot);
      seam.employees.mockResolvedValue([]);
      seam.anchors.mockResolvedValue(new Map([[tenantId, [operatorId]]]));
      const add = (name: string): AppDepartment => {
        const row = { id: newId(), tenantId, name, isActive: true, updatedAt: now };
        snapshot.departments.push(row);
        snapshot.branches.push({ departmentId: row.id, tenantId, otoappBranchId: newId(), branchId });
        return row;
      };
      await work(tx, { operatorId, branchId, add });
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
}
const run = (tx: Tx) => runOtoAppEmployeeSync(tx as unknown as Db, now);
const cases = (tx: Tx) => tx.select().from(opsRun)
  .where(and(eq(opsRun.name, OTOAPP_EMPLOYEE_SYNC_RUN), eq(opsRun.errorCode, DEPARTMENT_SYNC_CASES.TEAM_ON_ARCHIVED)));

describe('SCRUM-1087 — a team on a retired department is raised, never re-pointed', () => {
  it('archiving a team-linked department raises the case once per run, naming the team; an unlinked one raises nothing', async () => {
    await scenario(async (tx, f) => {
      const reception = f.add('ZZ TEST Reception');
      const kitchen = f.add('ZZ TEST Kitchen');
      await run(tx);
      const [receptionId] = (await tx.select({ id: department.id }).from(department)
        .where(eq(department.externalId, reception.id))).map(r => r.id);
      const teamId = newId();
      await tx.insert(team).values({ id: teamId, operatorId: f.operatorId, branchId: f.branchId, departmentId: receptionId!,
        key: 'reception', name: 'ZZ TEST desk', colour: 'sky' });
      expect(await cases(tx)).toEqual([]);

      // The HR app retires the kitchen, which no team points at: nothing is raised.
      kitchen.isActive = false;
      await run(tx);
      expect(await cases(tx)).toEqual([]);

      // It retires reception, which the team points at.
      reception.isActive = false;
      const summary = await run(tx);
      expect(summary.raised).toBeGreaterThanOrEqual(1);
      const raised = await cases(tx);
      expect(raised).toHaveLength(1);
      expect(raised[0]!.detail).toMatchObject({ case: DEPARTMENT_SYNC_CASES.TEAM_ON_ARCHIVED, teamId, teamKey: 'reception',
        branchId: f.branchId, departmentId: receptionId, externalId: reception.id });
      // The team is left where it was: re-pointing is an administrator's call.
      expect((await tx.select().from(team).where(eq(team.id, teamId)))[0]!.departmentId).toBe(receptionId);

      // Re-pointed to a live department, the next run is quiet again.
      await tx.update(team).set({ departmentId: null }).where(eq(team.id, teamId));
      await run(tx);
      expect(await cases(tx)).toHaveLength(1);
    });
  });
});
