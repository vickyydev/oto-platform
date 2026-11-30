// node --test tools/inbox/staff-access.test.mjs
// SCRUM-1087 — the pure part of the staff Inbox grant tool: which grants and
// team edits one read of the facts leads to, and what it leaves out.
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { buildPlan, grantKey, parseFacts, parseScope, summarise, teamKey } from './staff-access.mjs';

const id = (n) => `01a10000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OP = id(1), HKT = id(2), RBS = id(3);
const DEPT = { oldReception: id(10), reception: id(11), kitchen: id(12), events: id(13), birthdays: id(14),
  rbsReception: id(15), rbsOld: id(16), retired: id(17) };
const TEAM = { hkt: id(20), rbs: id(21), birthdays: id(22) };

function facts(accounts, grants = [], extra = {}) {
  return {
    operatorId: OP,
    branches: [{ id: HKT, code: 'hkt-central', archived: false }, { id: RBS, code: 'robinson-chalong', archived: false }],
    departments: [
      { id: DEPT.oldReception, name: 'reception', branchId: HKT, mirrored: true, archived: true },
      { id: DEPT.reception, name: 'Reception', branchId: HKT, mirrored: true, archived: false },
      { id: DEPT.kitchen, name: 'Kitchen', branchId: HKT, mirrored: true, archived: false },
      { id: DEPT.events, name: ' Event Department ', branchId: HKT, mirrored: true, archived: false },
      { id: DEPT.birthdays, name: 'birthdays & events', branchId: null, mirrored: false, archived: false },
      { id: DEPT.rbsOld, name: 'reception', branchId: RBS, mirrored: true, archived: true },
      { id: DEPT.rbsReception, name: 'Reception', branchId: RBS, mirrored: true, archived: false },
      { id: DEPT.retired, name: 'Old Floor', branchId: HKT, mirrored: true, archived: true },
    ],
    teams: [
      { id: TEAM.hkt, key: 'reception', branchId: HKT, departmentId: DEPT.oldReception },
      { id: TEAM.rbs, key: 'reception', branchId: RBS, departmentId: DEPT.rbsOld },
      { id: TEAM.birthdays, key: 'birthdays', branchId: null, departmentId: DEPT.birthdays },
    ],
    inboxRoles: [{ id: id(30), name: 'inbox_agent' }, { id: id(31), name: 'inbox_manager' }, { id: id(32), name: 'inbox_admin' }],
    accounts, zzHr: [], payOnly: [], readers: [], grants,
    ...extra,
  };
}
const staff = (n, departmentId, more = {}) => ({ id: id(100 + n), status: 'active', hasEmployee: true, departmentId,
  employeeArchived: false, hrLinked: true, zz: false, ...more });

describe('SCRUM-1087 staff Inbox grants — the plan from one read', () => {
  it('seats every staff login at its own department and re-points the two reception teams', () => {
    const plan = buildPlan(facts([staff(1, DEPT.reception), staff(2, DEPT.kitchen), staff(3, DEPT.rbsReception)]));
    assert.deepEqual(plan.teamEdits.map((t) => [t.teamId, t.from, t.to]),
      [[TEAM.hkt, DEPT.oldReception, DEPT.reception], [TEAM.rbs, DEPT.rbsOld, DEPT.rbsReception]]);
    assert.deepEqual(plan.grants.map((g) => [g.accountId, g.roleName, g.scopeType, g.scopeId, g.why]), [
      [id(101), 'inbox_agent', 'department', DEPT.reception, 'own_department'],
      [id(102), 'inbox_agent', 'department', DEPT.kitchen, 'own_department'],
      [id(103), 'inbox_agent', 'department', DEPT.rbsReception, 'own_department'],
    ]);
  });

  it('skips a grant that exists, and a team already on a live department', () => {
    const plan = buildPlan(facts([staff(1, DEPT.reception)],
      [{ id: id(200), accountId: id(101), role: 'inbox_agent', scopeType: 'department', scopeId: DEPT.reception }],
      { teams: [{ id: TEAM.hkt, key: 'reception', branchId: HKT, departmentId: DEPT.reception }] }));
    assert.deepEqual(plan.grants, []);
    assert.deepEqual(plan.teamEdits, []);
    assert.equal(plan.already, 1);
  });

  it('leaves out operator-wide readers, ZZ TEST, leavers, My-pay logins, platform-made and inactive accounts', () => {
    const plan = buildPlan(facts([
      staff(1, DEPT.reception),
      staff(2, DEPT.reception),
      staff(3, DEPT.reception, { zz: true }),
      staff(4, DEPT.reception),
      staff(5, DEPT.reception, { employeeArchived: true }),
      staff(6, DEPT.reception),
      staff(7, DEPT.reception, { hrLinked: false }),
      staff(8, DEPT.reception, { status: 'inactive' }),
    ], [{ id: id(200), accountId: id(101), role: 'operator_admin', scopeType: 'operator', scopeId: OP }],
    { readers: [id(101)], zzHr: [id(104)], payOnly: [id(106)] }));
    assert.deepEqual(plan.grants.map((g) => g.accountId), [id(102)]);
    assert.deepEqual(plan.skipped.operatorReader, [id(101)]);
    assert.deepEqual(plan.skipped.zzTest, [id(103), id(104)]);
    assert.deepEqual(plan.skipped.leaver, [id(105)]);
    assert.deepEqual(plan.skipped.payOnly, [id(106)]);
    assert.deepEqual(plan.skipped.notStaff, [id(107), id(108)]);
  });

  it('reports people with no department or a retired one, and grants them nothing there', () => {
    const plan = buildPlan(facts([staff(1, null), staff(2, DEPT.retired)]));
    assert.deepEqual(plan.grants, []);
    assert.deepEqual(plan.skipped.noDepartment, [id(101)]);
    assert.deepEqual(plan.skipped.departmentRetired, [{ accountId: id(102), departmentId: DEPT.retired }]);
  });

  it('the Event Department also joins Birthdays & Events', () => {
    const plan = buildPlan(facts([staff(1, DEPT.events)]));
    assert.deepEqual(plan.grants.map((g) => [g.scopeId, g.why]),
      [[DEPT.events, 'own_department'], [DEPT.birthdays, 'event_department']]);
  });

  it('a branch manager gets inbox_manager at each park they manage, with or without a department', () => {
    const plan = buildPlan(facts([staff(1, DEPT.kitchen), staff(2, null)], [
      { id: id(200), accountId: id(101), role: 'branch_manager', scopeType: 'branch', scopeId: HKT },
      { id: id(201), accountId: id(101), role: 'branch_manager', scopeType: 'branch', scopeId: RBS },
      { id: id(202), accountId: id(102), role: 'branch_manager', scopeType: 'branch', scopeId: RBS },
      { id: id(203), accountId: id(102), role: 'inbox_manager', scopeType: 'branch', scopeId: RBS },
    ]));
    assert.deepEqual(plan.grants.map((g) => [g.accountId, g.roleName, g.scopeType, g.scopeId]), [
      [id(101), 'inbox_manager', 'branch', HKT],
      [id(101), 'inbox_manager', 'branch', RBS],
      [id(101), 'inbox_agent', 'department', DEPT.kitchen],
    ]);
    assert.equal(summarise(plan).managers, 1);
    assert.equal(plan.grants.some((g) => g.roleName === 'inbox_admin'), false);
  });

  it('refuses to plan when the operator has no inbox_agent role', () => {
    assert.throws(() => buildPlan(facts([staff(1, DEPT.reception)], [], { inboxRoles: [] })), /no inbox_agent role/);
  });

  it('a reception team with two candidate departments is reported, not guessed', () => {
    const f = facts([]);
    f.departments.push({ id: id(18), name: 'RECEPTION', branchId: HKT, mirrored: true, archived: false });
    const plan = buildPlan(f);
    assert.deepEqual(plan.teamEdits.map((t) => t.teamId), [TEAM.rbs]);
    assert.deepEqual(plan.skipped.teams, [{ teamId: TEAM.hkt, why: 'two live reception departments' }]);
  });

  it('idempotency keys are the same for the same grant and differ for another', () => {
    assert.equal(grantKey(id(1), 'inbox_agent', 'department', id(2)), grantKey(id(1), 'inbox_agent', 'department', id(2)));
    assert.notEqual(grantKey(id(1), 'inbox_agent', 'department', id(2)), grantKey(id(1), 'inbox_agent', 'department', id(3)));
    assert.notEqual(grantKey(id(1), 'inbox_agent', 'branch', id(2)), grantKey(id(1), 'inbox_manager', 'branch', id(2)));
    assert.ok(grantKey(id(1), 'inbox_agent', 'department', id(2)).length <= 200);
    assert.equal(teamKey(id(1), id(2)), teamKey(id(1), id(2)));
    const plan = buildPlan(facts([staff(1, DEPT.reception)]));
    assert.equal(buildPlan(facts([staff(1, DEPT.reception)])).grants[0].key, plan.grants[0].key);
  });

  it('the summary carries counts and ids, never a name', () => {
    const plan = buildPlan(facts([staff(1, DEPT.reception), staff(2, null)]));
    const text = JSON.stringify(summarise(plan));
    assert.match(text, /"grants":1/);
    assert.match(text, /"noDepartment":1/);
    assert.doesNotMatch(text, /\+66|ZZ TEST/);
  });
});

describe('SCRUM-1087 staff Inbox grants — reading the job and the arguments', () => {
  const lines = (over = {}) => [
    'STAFFACCESS readonly "on"',
    `STAFFACCESS operator "${OP}"`,
    ...['branches', 'departments', 'teams', 'inboxRoles', 'zzHr', 'payOnly', 'readers', 'grants'].map((k) => `STAFFACCESS ${k}#count 0`),
    'STAFFACCESS accounts#count 2',
    `STAFFACCESS accounts#0 ${JSON.stringify([staff(1, null)])}`,
    `STAFFACCESS accounts#1 ${JSON.stringify([staff(2, null)])}`,
    over.done === false ? 'unrelated line' : 'STAFFACCESS done true',
  ].map((l) => (over.readonly && l.startsWith('STAFFACCESS readonly') ? 'STAFFACCESS readonly "off"' : l));

  it('merges numbered parts and checks each list arrived whole', () => {
    const f = parseFacts(lines());
    assert.equal(f.operatorId, OP);
    assert.deepEqual(f.accounts.map((a) => a.id), [id(101), id(102)]);
    assert.throws(() => parseFacts(lines().filter((l) => !l.startsWith('STAFFACCESS accounts#1'))), /1 of 2 accounts/);
  });

  it('refuses a read that was not read-only, did not finish or stopped', () => {
    assert.throws(() => parseFacts(lines({ readonly: true })), /read-only/);
    assert.throws(() => parseFacts(lines({ done: false })), /did not finish/);
    assert.throws(() => parseFacts(['STAFFACCESS fatal "boom"']), /stopped/);
  });

  it('a scope is a department or a park, by id', () => {
    assert.deepEqual(parseScope(`department:${id(5)}`), { scopeType: 'department', scopeId: id(5) });
    assert.throws(() => parseScope(`operator:${id(5)}`), /--scope/);
    assert.throws(() => parseScope('department:abc'), /--scope/);
  });
});
