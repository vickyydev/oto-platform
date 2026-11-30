/* eslint-disable @typescript-eslint/no-require-imports -- a one-off job body, evaluated by `node -e` on the api image */
/* global require, process, console */
// SCRUM-1087 — THE READ-ONLY FACTS BEHIND `tools/inbox/staff-access.mjs`.
//
// Run as a Render one-off job on oto-api-staging by `staff-access.mjs read`,
// never by hand: the tool prepends one line naming the operator
// (`globalThis.STAFF_ACCESS_OPERATOR = '<uuid>'`), gzips and base64s this file
// into the job's start command. It reads, it never writes:
//
//   - the session is read-only (`default_transaction_read_only = on`) and the
//     job stops before its first query unless `transaction_read_only` says so;
//   - it prints ids, flags, department names and park codes only. A person's
//     name is read to tell a ZZ TEST login apart and is never printed; no
//     phone number is read at all.
//
// Every line it prints starts `STAFFACCESS <key> <json>`; a list comes in
// numbered parts (`accounts#0`, `accounts#1` …) so no log line is too long.
const pg = require('pg');

const OPERATOR = globalThis.STAFF_ACCESS_OPERATOR;
const out = (key, value) => console.log('STAFFACCESS ' + key + ' ' + JSON.stringify(value));
const PART = 15;

(async () => {
  if (typeof OPERATOR !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(OPERATOR)) {
    throw new Error('no operator id given to the job');
  }
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL, application_name: 'oto-readonly-staff-access-1087',
    statement_timeout: 25000 });
  await c.connect();
  await c.query('set default_transaction_read_only = on');
  await c.query('set session characteristics as transaction read only');
  const readonly = (await c.query('show transaction_read_only')).rows[0].transaction_read_only;
  out('readonly', readonly);
  if (readonly !== 'on') throw new Error('the session is not read-only; nothing was read');
  out('operator', OPERATOR);

  // Each read is its own statement, so one a deployment cannot answer (no
  // OTO App schema) is reported and the others still come back.
  const list = async (key, text) => {
    try {
      const rows = (await c.query(text, [OPERATOR])).rows;
      out(key + '#count', rows.length);
      for (let i = 0; i < rows.length; i += PART) out(key + '#' + i / PART, rows.slice(i, i + PART));
    } catch (e) {
      out(key + '#error', String(e.message).slice(0, 160));
    }
  };

  await list('branches', `select b.id, b.code, (b.archived_at is not null) as archived
    from core.branch b where b.operator_id = $1 order by b.code`);
  await list('departments', `select d.id, d.name, d.branch_id as "branchId", (d.external_id is not null) as mirrored,
      (d.archived_at is not null) as archived
    from core.department d where d.operator_id = $1 order by d.name, d.id`);
  await list('teams', `select t.id, t.key, t.branch_id as "branchId", t.department_id as "departmentId"
    from inbox.team t where t.operator_id = $1 order by t.sort_order, t.id`);
  await list('inboxRoles', `select r.id, r.name from core.role r
    where r.operator_id = $1 and r.name in ('inbox_agent', 'inbox_manager', 'inbox_admin') order by r.name`);
  await list('accounts', `select a.id, a.status, (a.employee_id is not null) as "hasEmployee", e.department_id as "departmentId",
      coalesce(e.archived_at is not null, false) as "employeeArchived",
      exists (select 1 from core.app_identity ai where ai.account_id = a.id and ai.app = 'oto_app') as "hrLinked",
      (coalesce(e.name, '') ilike 'zz test%' or coalesce(e.name, '') ilike 'zz-test%') as zz
    from core.account a left join core.employee e on e.id = a.employee_id
    where a.operator_id = $1 order by a.id`);
  await list('zzHr', `select distinct ai.account_id as id from core.app_identity ai
    join core.account a on a.id = ai.account_id
    join otoapp.users u on u.id::text = ai.external_user_id::text
    where a.operator_id = $1 and ai.app = 'oto_app' and (u.full_name ilike 'zz test%' or u.full_name ilike 'zz-test%')`);
  await list('payOnly', `select distinct a.id from core.account a
    join otoapp.users u on u.platform_user_id::text = a.id::text
    where a.operator_id = $1 and to_jsonb(u)->>'access_mode' = 'pay_only'`);
  await list('readers', `select distinct ra.account_id as id from core.role_assignment ra
    join core.role_permission rp on rp.role_id = ra.role_id
    join core.account a on a.id = ra.account_id
    where a.operator_id = $1 and ra.archived_at is null and ra.scope_type = 'operator'
      and (ra.scope_id is null or ra.scope_id = $1) and rp.permission = 'inbox:conversation:read'`);
  await list('grants', `select ra.id, ra.account_id as "accountId", r.name as role, ra.scope_type as "scopeType",
      ra.scope_id as "scopeId"
    from core.role_assignment ra join core.role r on r.id = ra.role_id join core.account a on a.id = ra.account_id
    where a.operator_id = $1 and ra.archived_at is null
      and r.name in ('inbox_agent', 'inbox_manager', 'inbox_admin', 'branch_manager', 'operator_admin', 'platform_admin',
        'app_access_inbox')
    order by ra.account_id, r.name, ra.scope_id`);
  await c.end();
  out('done', true);
})().catch((e) => {
  console.log('STAFFACCESS fatal ' + JSON.stringify(String(e.message).slice(0, 200)));
  process.exit(1);
});
