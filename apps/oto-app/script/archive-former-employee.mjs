import { pathToFileURL } from "node:url";
import process from "node:process";
import console from "node:console";
import pg from "pg";

// Bounded repair of a resigned, login-less duplicate in the same branch. A
// different data shape requires its own review. Preview runs the real changes
// in a transaction and rolls back. No identity or document contents are logged.
const frozen = [
  "employee_leave_balance_openings", "employee_leave_overrides", "employee_time_off",
  "employee_roles", "employee_presence", "enrollment_sessions", "org_nodes",
];
const transferred = [
  "contract_instances", "employee_offboarding", "offboarding_checklist", "employee_letters",
  "employee_documents", "employee_changes", "time_events", "time_entries", "time_adjustments",
  "timekeeping_issues", "kiosk_auth_attempts", "activity_log", "attention_items",
];
const ownerColumn = table => table === "org_nodes" ? "person_employee_id" : "employee_id";

function ensure(value, message) {
  if (!value) throw new Error(message);
}

async function lockPair(client, from, keep) {
  for (const id of [from, keep].sort()) {
    await client.query("select pg_advisory_xact_lock(hashtext('employee_offboarding'),hashtext($1))", [id]);
  }
  await client.query("select id from employees where id=any($1::varchar[]) order by id for update", [[from, keep]]);
}

// Refuse unknown dependencies even when their FK would silently cascade or
// clear itself. FK checks plus the parent row locks fence concurrent inserts.
async function checkReferences(client, from) {
  const refs = await client.query(`select ns.nspname,cl.relname,a.attname
    from pg_constraint c join pg_class cl on cl.oid=c.conrelid
    join pg_namespace ns on ns.oid=cl.relnamespace
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
    where c.contype='f' and c.confrelid='employees'::regclass`);
  for (const {nspname,relname,attname} of refs.rows) {
    if (nspname === "otoapp" && [...frozen,...transferred].includes(relname) && ownerColumn(relname) === attname) continue;
    const ident = value => '"' + value.replaceAll('"','""') + '"';
    const linked = await client.query(`select 1 from ${ident(nspname)}.${ident(relname)} where ${ident(attname)}::text=$1 limit 1`, [from]);
    ensure(!linked.rowCount, "Unexpected historical reference in " + relname + "." + attname);
  }
}

async function checkLiveShape(client, from, keep) {
  const {rows:[pair]} = await client.query(`select
     s.tenant_id,s.last_working_day::date::text last_day,
     (select c.merge_data_json->>'startDate' from contract_instances c where c.employee_id=s.id and c.status='active' and c.signing_status='signed') old_start,
     (select c.merge_data_json->>'startDate' from contract_instances c where c.employee_id=t.id and c.status='active' and c.signing_status='signed') current_start,
     (select count(*) from employee_leave_balance_openings where employee_id=t.id)::int current_openings
     from employees s join employees t on t.id=$2 and s.tenant_id=t.tenant_id and s.branch_id=t.branch_id
     and lower(trim(s.full_name))=lower(trim(t.full_name)) and lower(trim(s.nickname))=lower(trim(t.nickname))
     where s.id=$1 and s.id<>t.id and s.status='resigned' and s.employment_state='LEFT'
     and s.user_id is null and s.person_id is null and s.timeclock_pin_hash is null
     and t.status='active' and t.employment_state in ('ACTIVE','LEAVING') and t.user_id is not null
     and (s.face_id is null or (t.face_id is not null and s.face_id<>t.face_id))`, [from,keep]);
  ensure(pair && pair.old_start && pair.current_start && pair.old_start <= pair.last_day && pair.last_day < pair.current_start &&
    pair.current_openings === 4, "Profile identity, signed contract periods or current leave settings differ from the reviewed case");
  const conflicts = await client.query(`select 1 where
    exists(select 1 from enrollment_sessions where employee_id=$1 and expires_at>now() and used_at is null)
    or exists(select 1 from attention_items where employee_id=$1 and status<>'resolved')
    or exists(select 1 from org_nodes c join org_nodes p on c.reports_to_node_id=p.id where p.person_employee_id=$1)
    or exists(select 1 from payroll_leave_valuations v join employee_time_off x on x.id=v.employee_time_off_id where x.employee_id=$1)
    or exists(select 1 from time_entries s join time_entries t on s.shift_date=t.shift_date where s.employee_id=$1 and t.employee_id=$2 and s.status<>'REJECTED' and t.status<>'REJECTED')`,[from,keep]);
  ensure(!conflicts.rowCount, "Former profile has a live or overlapping dependency requiring review");
  await checkReferences(client, from);
  return pair;
}

// Compare inputs to the actual balance engine, not just the four openings.
// Everything is compared without returning values to operation logs.
async function currentLeaveFingerprint(client, id) {
  const {rows:[r]}=await client.query(`select md5(concat_ws('|',
    (select to_jsonb(e)::text from employees e where id=$1),
    (select jsonb_agg(to_jsonb(x) order by id)::text from employee_leave_balance_openings x where employee_id=$1),
    (select jsonb_agg(to_jsonb(x) order by id)::text from employee_leave_overrides x where employee_id=$1),
    (select jsonb_agg(to_jsonb(x) order by id)::text from employee_time_off x where employee_id=$1),
    (select jsonb_agg(to_jsonb(x) order by id)::text from schedule_assignments x where employee_id=$1)
    )) digest`,[id]);
  return r.digest;
}

// Employee change history forbids editing its author, date or subject in place.
// Follow the existing Fold's whole-row reattachment, preserving every row id.
async function moveChanges(client, from, keep, restoring) {
  const selected = restoring ? "and id::text in (select jsonb_array_elements_text(transferred_rows->'employee_changes') from former_buffer)" : "";
  await client.query(`create temp table saved_changes on commit drop as
    select * from employee_changes where employee_id=$1 ${selected}`,[from]);
  await client.query("delete from employee_changes where id in (select id from saved_changes)");
  await client.query("update saved_changes set employee_id=$1",[keep]);
  const r=await client.query("insert into employee_changes select * from saved_changes");
  return r.rowCount;
}

async function archive(client, from, keep) {
  const pair = await checkLiveShape(client,from,keep);
  const before = await currentLeaveFingerprint(client,keep);
  const contractsUnchanged = async () => (await client.query(`select md5(jsonb_agg(
    case when id=any($3::varchar[]) then to_jsonb(c)-'employee_id'-'status'-'archived_at' else to_jsonb(c) end
    order by id)::text) hash from contract_instances c where employee_id in ($1,$2)`,[from,keep,oldContracts])).rows[0].hash;
  const oldContracts=(await client.query("select id from contract_instances where employee_id=$1",[from])).rows.map(c=>c.id);
  const signedBefore=await contractsUnchanged();
  // Retired rows with no live effect stay in the private archived period.
  // JSON travels DB-to-DB. Document contents and signing tokens stay in their
  // original signed contract rows; only row ids and original statuses move here.
  await client.query("create temp table former_buffer (like employee_former_periods including defaults) on commit drop");
  await client.query(`insert into former_buffer
    (former_employee_id,employee_id,tenant_id,start_date,last_working_day,original_profile,frozen_rows,transferred_rows,contract_states,offboarding_states)
    select s.id,$2,s.tenant_id,$3::date,s.last_working_day::date,to_jsonb(s),'{}','{}',
    coalesce((select jsonb_object_agg(id,jsonb_build_object('status',status,'archived_at',archived_at)) from contract_instances where employee_id=s.id),'{}'),
    coalesce((select jsonb_object_agg(id,jsonb_build_object('reonboarded_at',reonboarded_at)) from employee_offboarding where employee_id=s.id),'{}')
    from employees s where s.id=$1`, [from,keep,pair.old_start]);
  const counts = {};
  for (const table of frozen) {
    const col=ownerColumn(table);
    const result=await client.query(`with saved as (delete from ${table} where ${col}=$1 returning *)
      update former_buffer set frozen_rows=frozen_rows||jsonb_build_object($2::text,coalesce((select jsonb_agg(to_jsonb(saved)) from saved),'[]'))
      returning jsonb_array_length(frozen_rows->$2::text) n`,[from,table]);
    counts[table]=result.rows[0].n;
  }
  for (const table of transferred) {
    if (table === "employee_changes") {
      counts[table] = await moveChanges(client,from,keep,false);
      await client.query("update former_buffer set transferred_rows=transferred_rows||jsonb_build_object('employee_changes',coalesce((select jsonb_agg(id::text order by id) from saved_changes),'[]'))");
      continue;
    }
    let fields = "employee_id=$2";
    if (table === "contract_instances") fields += ", status=case when status='active' then 'superseded' else status end, archived_at=coalesce(archived_at,now())";
    if (table === "employee_offboarding") fields += ", reonboarded_at=coalesce(reonboarded_at,$4::date)";
    const args = table === "employee_offboarding" ? [from,keep,table,pair.current_start] : [from,keep,table];
    const result=await client.query(`with moved as (update ${table} set ${fields} where employee_id=$1 returning id)
      update former_buffer set transferred_rows=transferred_rows||jsonb_build_object($3::text,coalesce((select jsonb_agg(id::text order by id) from moved),'[]'))
      returning jsonb_array_length(transferred_rows->$3::text) n`,args);
    counts[table]=result.rows[0].n;
  }
  await client.query("insert into employee_former_periods select * from former_buffer");
  ensure((await client.query("delete from employees where id=$1",[from])).rowCount===1,"Former profile moved during archive");
  ensure(await currentLeaveFingerprint(client,keep)===before,"Current leave calculation inputs changed");
  ensure(await contractsUnchanged()===signedBefore,"A contract's signed contents, terms or evidence changed");
  return {archived:true, counts, currentLeaveInputsPreserved:true, contractContentsPreserved:true};
}

async function restore(client, from, keep) {
  await client.query("create temp table former_buffer (like employee_former_periods including defaults) on commit drop");
  ensure((await client.query(`with saved as (delete from employee_former_periods where former_employee_id=$1 and employee_id=$2 returning *)
    insert into former_buffer select * from saved`,[from,keep])).rowCount===1, "No archived period for this pair");
  await client.query("insert into employees select (jsonb_populate_record(null::employees,original_profile)).* from former_buffer");
  for (const table of [...transferred].reverse()) {
    if (table === "employee_changes") {
      const n = await moveChanges(client,keep,from,true);
      const {rows:[expected]}=await client.query("select jsonb_array_length(transferred_rows->'employee_changes') n from former_buffer");
      ensure(n===expected.n,"Historical change rows changed since archive");
      continue;
    }
    let fields = "employee_id=$1";
    if(table==="contract_instances") fields += ",status=b.contract_states->c.id::text->>'status',archived_at=(b.contract_states->c.id::text->>'archived_at')::timestamp";
    if(table==="employee_offboarding") fields += ",reonboarded_at=(b.offboarding_states->c.id::text->>'reonboarded_at')::timestamp";
    const {rows:[expected]}=await client.query("select jsonb_array_length(transferred_rows->$1::text) n from former_buffer",[table]);
    const r=await client.query(`update ${table} c set ${fields} from former_buffer b where c.employee_id=$2 and (b.transferred_rows->$3::text) ? c.id::text`,[from,keep,table]);
    ensure(r.rowCount===expected.n,"Historical rows changed since archive in "+table);
  }
  for (const table of frozen) {
    await client.query(`insert into ${table} select records.* from former_buffer b,
      lateral jsonb_populate_recordset(null::${table},b.frozen_rows->$1::text) records`,[table]);
  }
  return {restored:true};
}

export async function runArchive(client,{mode,from,keep}) {
  ensure(["preview","apply","rollback"].includes(mode) && from && keep && from!==keep,"Expected preview, apply or rollback and two distinct employee ids");
  await client.query("begin isolation level serializable");
  try {
    await client.query("set local search_path=otoapp");
    await client.query("set local lock_timeout='5s'");
    await client.query("set local statement_timeout='60s'");
    await lockPair(client,from,keep);
    const {rows:[existing]}=await client.query("select employee_id from employee_former_periods where former_employee_id=$1",[from]);
    ensure(!existing || existing.employee_id===keep,"Former period already belongs to a different employee");
    const result=mode==="rollback" ? await restore(client,from,keep) : existing ? {alreadyArchived:true} : await archive(client,from,keep);
    await client.query(mode==="preview"?"rollback":"commit");
    return {mode,...result};
  } catch(error) {
    await client.query("rollback");
    throw error;
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [mode,from,keep]=process.argv.slice(2);
  const client=new pg.Client({connectionString:process.env.DATABASE_URL});
  try {
    await client.connect();
    console.log("EMPLOYEE_PERIOD_RESULT",JSON.stringify(await runArchive(client,{mode,from,keep})));
  } catch(error) {
    console.error("EMPLOYEE_PERIOD_FAILED",error.code||"CHECK",error.code?"Database operation refused":error.message);
    process.exitCode=1;
  } finally {await client.end();}
}
