// SCRUM-1091, PLAN 11.4 step P0: the offboardings recorded since a moment,
// read only. A one-off job on the HR app service as it runs today, passed as
// base64:
//   [S1091_SINCE=<instant>] [S1091_EMPLOYEE_ID=<id>] node -e "eval(Buffer.from('<base64 of this file>','base64').toString())"
// S1091_SINCE defaults to seven days before now (the click may be older than
// the report). With S1091_EMPLOYEE_ID, that employee's open offboardings are
// listed whatever day they were recorded on, and S1091_SINCE is not used.
// Each row prints `recordedOn`, the Bangkok day it was recorded on: the
// revert job's S1091_CREATED_DAY is taken from it.
// A stored time (a timestamp without zone, written by the database's now())
// is read in the database's own zone, as it was written. One READ ONLY
// transaction; nothing is written. Prints record ids, counts,
// states and day offsets only: never a name, reason text, note, phone, email
// or salary.
(async () => {
  const TAG = '[s1091-readonly]';
  const pg = require('pg');
  const since = process.env.S1091_SINCE || new Date(Date.now() - 7 * 86400000).toISOString();
  const employeeId = process.env.S1091_EMPLOYEE_ID || '';
  if (Number.isNaN(Date.parse(since))) { console.log(TAG, 'stopped: S1091_SINCE is not an instant'); process.exitCode = 2; return; }
  if (employeeId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId)) {
    console.log(TAG, 'stopped: S1091_EMPLOYEE_ID is not an id'); process.exitCode = 2; return;
  }
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const dayMs = (d) => Date.parse(`${d}T00:00:00Z`);
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('set search_path to otoapp');
    await c.query('begin read only');
    const { rows } = await c.query(`
      select o.id, o.employee_id, lower(o.offboarding_type) as type, o.reonboarded_at is not null as reonboarded,
             to_char(o.created_at::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as created_at,
             to_char(o.created_at::timestamptz at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as recorded_on,
             to_char(o.last_working_day, 'YYYY-MM-DD') as last_day,
             e.status, e.employment_state, e.tenant_id,
             u.access_mode as login_mode, u.is_active as login_on, e.user_id is not null as has_login,
             (select count(*) from employee_letters l where l.offboarding_id = o.id and l.letter_type in ('resignation','termination') and (l.status = 'signed' or l.signed_at is not null))::int as letters_signed,
             (select count(*) from employee_letters l where l.offboarding_id = o.id and l.letter_type in ('resignation','termination') and not (l.status = 'signed' or l.signed_at is not null))::int as letters_unsigned,
             (select count(*) from employee_letters l where l.offboarding_id = o.id and l.letter_type not in ('resignation','termination'))::int as letters_other,
             (select count(*) from employee_letters l where l.employee_id = o.employee_id and (l.offboarding_id is null or l.offboarding_id <> o.id))::int as letters_elsewhere,
             (select count(*) from offboarding_checklist k where k.offboarding_id = o.id)::int as checklist,
             (select count(*) from attention_items a where a.employee_id = o.employee_id and a.status = 'open')::int as attention_open,
             (select count(*) from attention_items a where a.employee_id = o.employee_id and a.status = 'open' and a.type = 'SHIFT_NEEDS_COVERAGE' and a.created_at = o.created_at)::int as coverage_from_it,
             (select count(*) from employee_assets s where s.employee_id = o.employee_id and s.return_required and s.returned_at is null)::int as assets_unreturned,
             (select count(*) from employee_assets s where s.employee_id = o.employee_id and s.return_required and s.returned_at is null
                and to_char(s.expected_return_by, 'YYYY-MM-DD') = to_char(o.last_working_day, 'YYYY-MM-DD'))::int as assets_due_on_last_day,
             (select count(*) from employee_engagements g where g.employee_id = o.employee_id and g.status = 'planned')::int as onboard_again_planned,
             (select count(*) from payroll_offboarding p where p.employee_id = o.employee_id)::int as payroll_exit,
             (select count(*) from employee_offboarding x where x.employee_id = o.employee_id and x.id <> o.id)::int as earlier_offboardings,
             (select count(*) from employee_changes ch where ch.employee_id = o.employee_id and ch.change_type in ('resigned','terminated') and ch.created_at = o.created_at)::int as change_same_instant,
             (select count(*) from activity_log al where al.employee_id = o.employee_id and al.activity_type = 'offboarding_started' and al.created_at = o.created_at)::int as started_rows,
             (select count(*) from activity_log al where al.employee_id = o.employee_id and al.activity_type = 'schedule_assignment_removed' and al.created_at >= o.created_at)::int as shifts_removed_rows,
             (select count(*) from schedule_assignments sa where sa.employee_id = o.employee_id and sa.shift_date > o.last_working_day::date)::int as shifts_after_last_day,
             (select count(*) from user_branch_access b where b.user_id = e.user_id)::int as login_access_rows,
             (select count(*) from user_branch_access b where b.user_id = e.user_id and b.tenant_id <> e.tenant_id)::int as login_rows_elsewhere
        from employee_offboarding o
        join employees e on e.id = o.employee_id
        left join users u on u.id = e.user_id
       where case when $2::text = '' then o.created_at::timestamptz >= $1::timestamptz
                  else o.employee_id::text = $2::text and o.reonboarded_at is null end
       order by o.created_at`, [since, employeeId.toLowerCase()]);
    await c.query('commit');
    console.log(TAG, employeeId
      ? `open offboardings of employee ${employeeId}: ${rows.length}; Bangkok today ${today}`
      : `offboardings since ${since}: ${rows.length}; Bangkok today ${today}`);
    for (const r of rows) {
      const offset = r.last_day ? Math.round((dayMs(r.last_day) - dayMs(today)) / 86400000) : null;
      const when = offset === null ? 'none' : offset > 0 ? `future+${offset}` : offset === 0 ? 'today' : `past${offset}`;
      const { id, employee_id, tenant_id, last_day, recorded_on, ...rest } = r;
      console.log(TAG, JSON.stringify({ offboarding: id, employee: employee_id, recordedOn: recorded_on, lastDay: when, ...rest }));
    }
  } finally {
    await c.end();
  }
})().catch((e) => { console.log('[s1091-readonly] failed:', e && e.message); process.exitCode = 1; });
