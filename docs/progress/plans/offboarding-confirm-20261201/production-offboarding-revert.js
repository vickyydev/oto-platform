// SCRUM-1091, PLAN 11.4 step P2: cancel ONE offboarding started by mistake,
// on the HR app as it runs today (without this lane's code), only on the
// owner's word. The steps of server/lib/offboardingCancel.ts for an
// offboarding with no snapshot (every offboarding confirmed before this
// lane), written out in SQL. Passed as base64:
//   S1091_OFFBOARDING_ID=<id> S1091_EMPLOYEE_ID=<id> S1091_CREATED_DAY=<YYYY-MM-DD> [S1091_ACTOR_ID=<user id>] \
//     [S1091_WRITE=1] node -e "eval(Buffer.from('<base64 of this file>','base64').toString())"
// Without S1091_WRITE=1 it is a dry run: the same reads and checks, then a
// ROLLBACK, printing what it would change. S1091_CREATED_DAY has no default:
// it is the `recordedOn` day the read-only job (P0) printed for that row.
// With S1091_WRITE=1, one transaction that
// refuses unless the id names that employee's open offboarding, recorded on
// that Bangkok day, with no signed resignation or termination letter and no
// Onboard Again planned. Prints record ids and counts only: never a name,
// reason text, note, phone, email or salary.
(async () => {
  const TAG = '[s1091-revert]';
  const pg = require('pg');
  const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const offboardingId = process.env.S1091_OFFBOARDING_ID || '';
  const employeeId = process.env.S1091_EMPLOYEE_ID || '';
  const createdDay = process.env.S1091_CREATED_DAY || '';
  const actorId = process.env.S1091_ACTOR_ID || null;
  const write = process.env.S1091_WRITE === '1';
  const reason = 'SCRUM-1091 revert';
  if (!ID.test(offboardingId) || !ID.test(employeeId) || !/^\d{4}-\d{2}-\d{2}$/.test(createdDay) || (actorId && !ID.test(actorId))) {
    console.log(TAG, 'stopped: S1091_OFFBOARDING_ID and S1091_EMPLOYEE_ID must be ids, S1091_CREATED_DAY the recordedOn day the read-only job printed, S1091_ACTOR_ID an id or unset');
    process.exitCode = 2;
    return;
  }
  const bangkokDay = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(d);
  const today = bangkokDay(new Date());
  // The night batch's instant: Bangkok midnight of today, as a UTC timestamp.
  const bangkokMidnight = new Date(Date.parse(`${today}T00:00:00+07:00`)).toISOString();

  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  let committed = false;
  try {
    await c.query('set search_path to otoapp');
    await c.query('begin');
    await c.query(`select pg_advisory_xact_lock(hashtext('employee_offboarding'), hashtext($1))`, [employeeId]);
    const one = async (text, params) => (await c.query(text, params)).rows[0];
    const refuse = async (why) => { console.log(TAG, `refused: ${why}; nothing written`); await c.query('rollback'); process.exitCode = 3; };

    const employee = await one('select id, tenant_id, branch_id, user_id, status, employment_state, nickname, full_name from employees where id = $1 for update', [employeeId]);
    if (!employee) return await refuse('no such employee');
    // created_at::text keeps the microseconds the confirm's other rows share; the
    // Bangkok day is read in the database's own zone, the one now() wrote in.
    const open = await one(`select id, offboarding_type, created_at::text as created_at,
                                   to_char(created_at::timestamptz at time zone 'Asia/Bangkok', 'YYYY-MM-DD') as created_day,
                                   to_char(last_working_day, 'YYYY-MM-DD') as last_day, reonboarded_at
                              from employee_offboarding where employee_id = $1 and reonboarded_at is null
                             order by created_at desc limit 1 for update`, [employeeId]);
    if (!open) return await refuse('the employee has no open offboarding');
    if (open.id !== offboardingId) return await refuse(`the open offboarding is ${open.id}, not the one named`);
    const recordedOn = open.created_day;
    if (recordedOn !== createdDay) return await refuse(`it was recorded on ${recordedOn}, not ${createdDay}`);
    const planned = await one(`select count(*)::int as n from employee_engagements where employee_id = $1 and status = 'planned'`, [employeeId]);
    if (planned.n > 0) return await refuse('an Onboard Again employment is planned');
    const { rows: letters } = await c.query(`select id, letter_type, status, signed_at from employee_letters where offboarding_id = $1 for update`, [offboardingId]);
    const leaving = letters.filter((l) => l.letter_type === 'resignation' || l.letter_type === 'termination');
    if (leaving.some((l) => l.status === 'signed' || l.signed_at)) return await refuse('its resignation or termination letter is signed');
    const started = await one(`select count(*)::int as n from activity_log where employee_id = $1 and activity_type = 'offboarding_started' and created_at = $2::timestamp`, [employeeId, open.created_at]);

    // 1. The profile, back to a working one (the no-snapshot path).
    const restoredStatus = employee.status === 'resigned' || employee.status === 'terminated' ? 'active' : employee.status;
    await c.query(`update employees set status = $2, employment_state = 'ACTIVE', offboarding_type = null, end_reason = null,
                          last_working_day = null, notice_date = null, updated_at = now(), updated_by = $3 where id = $1`,
      [employeeId, restoredStatus, actorId]);
    // 2. The return dates the offboarding set (still its last day), cleared.
    const assets = await c.query(`update employee_assets set expected_return_by = null, updated_at = now()
                                   where employee_id = $1 and return_required and returned_at is null
                                     and to_char(expected_return_by, 'YYYY-MM-DD') = $2 returning id`, [employeeId, open.last_day]);
    // 3. The login: out of My pay only when every one of its access rows is the
    //    employee's park group and none of its profiles has ended (the night
    //    batch's own rules). Never switched on or off.
    let loginLifted = 0;
    if (employee.user_id) {
      const placed = await one(`select count(*)::int as n, count(*) filter (where tenant_id <> $2)::int as elsewhere from user_branch_access where user_id = $1`, [employee.user_id, employee.tenant_id]);
      if (placed.n > 0 && placed.elsewhere === 0) {
        const lifted = await c.query(`update users set access_mode = 'full', updated_at = now()
                                       where id = $1 and access_mode = 'pay_only'
                                         and not exists (select 1 from employees e where e.user_id = users.id
                                                          and e.last_working_day is not null and e.last_working_day < ($2::timestamptz at time zone 'UTC'))
                                       returning id`, [employee.user_id, bangkokMidnight]);
        loginLifted = lifted.rowCount;
      }
    }
    // 4. Its coverage alert, and the offboarding rules' own alerts, resolved.
    const coverage = await c.query(`update attention_items set status = 'resolved', resolved_at = now(), resolved_by = $3, updated_at = now()
                                     where employee_id = $1 and status = 'open' and type = 'SHIFT_NEEDS_COVERAGE' and created_at = $2::timestamp returning id`,
      [employeeId, open.created_at, actorId]);
    const ruleAlerts = await c.query(`update attention_items set status = 'resolved', resolved_at = now(), resolved_by = $2, updated_at = now()
                                       where employee_id = $1 and status = 'open'
                                         and type in ('MISSING_OFFBOARD_DOC', 'OFFBOARDING_DATES_INCOMPLETE', 'OFFBOARDING_LETTER_UNSIGNED') returning id`,
      [employeeId, actorId]);
    const shiftsRemoved = await one(`select count(*)::int as n from activity_log where employee_id = $1 and activity_type = 'schedule_assignment_removed' and created_at >= $2::timestamp`, [employeeId, open.created_at]);
    const shiftsNotRestored = shiftsRemoved.n > 0 || (employee.employment_state === 'LEFT' && open.last_day >= open.created_day);
    // 5. What it made, removed; the row itself last.
    const checklist = await c.query('delete from offboarding_checklist where offboarding_id = $1 returning id', [offboardingId]);
    const withdrawn = leaving.map((l) => l.id);
    if (withdrawn.length) await c.query('delete from employee_letters where id = any($1)', [withdrawn]);
    const others = letters.filter((l) => !withdrawn.includes(l.id)).map((l) => l.id);
    if (others.length) await c.query('update employee_letters set offboarding_id = null, updated_at = now() where id = any($1)', [others]);
    const changes = await c.query(`delete from employee_changes where employee_id = $1 and change_type in ('resigned', 'terminated') and created_at = $2::timestamp returning id`, [employeeId, open.created_at]);
    const offboardingRow = (await c.query('delete from employee_offboarding where id = $1 returning *', [offboardingId])).rows[0];
    // 6. The record: the start's row stays; the cancel and the state change are added.
    const name = (employee.nickname && String(employee.nickname).trim()) || employee.full_name || 'Unknown';
    const metadata = {
      actionId: null, reason, offboarding: offboardingRow,
      restored: { status: restoredStatus, employmentState: 'ACTIVE', offboardingType: null, endReason: null, lastWorkingDay: null, noticeDate: null },
      snapshotUsed: false, job: 'production-offboarding-revert',
      removed: { checklist: checklist.rowCount, letterIds: withdrawn, changeIds: changes.rows.map((r) => r.id), attentionIds: [...coverage.rows, ...ruleAlerts.rows].map((r) => r.id) },
      loginLifted: loginLifted > 0, shiftsNotRestored,
    };
    await c.query(`insert into activity_log (branch_id, employee_id, activity_type, summary_text, metadata_json, created_by, tenant_id)
                   values ($1, $2, 'offboarding_cancelled', $3, $4, $5, $6)`,
      [employee.branch_id, employeeId, `${name}'s offboarding was cancelled: ${reason}`, JSON.stringify(metadata), actorId, employee.tenant_id]);
    if (employee.employment_state !== 'ACTIVE') {
      await c.query(`insert into activity_log (branch_id, employee_id, activity_type, summary_text, created_by, tenant_id)
                     values ($1, $2, 'employment_state_changed', $3, $4, $5)`,
        [employee.branch_id, employeeId, `${name} employment state changed from ${employee.employment_state} to ACTIVE`, actorId, employee.tenant_id]);
    }
    const summary = {
      offboarding: offboardingId, employee: employeeId, type: String(open.offboarding_type).toLowerCase(), recordedOn,
      before: { status: employee.status, employmentState: employee.employment_state, lastDay: open.last_day ? (open.last_day < today ? 'past' : open.last_day === today ? 'today' : 'future') : null },
      after: { status: restoredStatus, employmentState: 'ACTIVE' },
      startedRowKept: started.n, assetsCleared: assets.rowCount, loginLifted, coverageResolved: coverage.rowCount, ruleAlertsResolved: ruleAlerts.rowCount,
      checklistRemoved: checklist.rowCount, lettersWithdrawn: withdrawn, lettersUnlinked: others.length, changesRemoved: changes.rowCount, shiftsNotRestored,
    };
    if (write) {
      await c.query('commit');
      committed = true;
      console.log(TAG, 'WRITTEN', JSON.stringify(summary));
    } else {
      await c.query('rollback');
      console.log(TAG, 'DRY RUN (rolled back; set S1091_WRITE=1 to write)', JSON.stringify(summary));
    }
  } catch (e) {
    if (!committed) { try { await c.query('rollback'); } catch { /* the connection is gone */ } }
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.log('[s1091-revert] failed, nothing written:', e && e.message); process.exitCode = 1; });
