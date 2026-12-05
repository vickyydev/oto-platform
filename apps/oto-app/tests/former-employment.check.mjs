import assert from "node:assert/strict";
import process from "node:process";
import console from "node:console";
import { URL } from "node:url";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { runArchive } from "../script/archive-former-employee.mjs";

// Run only in an isolated local database or on oto-app-staging. Existing
// staging branch / tenant are selected together. The fixed proof run id is
// passed to create, verify and clean; every fixture key derives from it.
const [op,run,branchArg] = process.argv.slice(2);
assert.match(run || "", /^[a-z0-9-]{5,40}$/);
const local = ["localhost","127.0.0.1"].includes(process.env.PGHOST || "");
if (!local && process.env.RENDER_SERVICE_NAME !== "oto-app-staging") throw Error("Staging service or local test database required");
const db = new pg.Client(local ? {} : {connectionString:process.env.DATABASE_URL});
const label = "ZZ TEST archive "+run;
const id = suffix => "zz-archive-"+run+"-"+suffix;
const from=id("former"), keep=id("current"), login=id("staff"), template=id("template");
const options={from,keep};
const query=async (s,p) => {
  try { return await db.query(s,p); } catch (error) {
    const object=s.match(/(?:into|update|from)\s+(\w+)/i)?.[1] || "fixture";
    throw Object.assign(new Error(object+": "+error.message),{code:error.code});
  }
};
const verify = async () => {
  const {rows:[result]}=await query(`select
     (select count(*) from employees where id=any($1::varchar[]))::int employee_count,
     exists(select 1 from employees where id=$2 and user_id=$3 and employment_state='LEAVING') current_login,
     (select count(*) from contract_instances where employee_id=$2 and status='active' and merge_data_json->>'positionTitle'='New position')::int active_new_contract,
     (select count(*) from contract_instances where employee_id=$2 and signing_status='signed')::int signed_contracts,
     (select count(*) from employee_offboarding where employee_id=$2)::int offboardings,
     (select count(*) from time_events where employee_id=$2)::int punches,
     (select count(*) from employee_leave_balance_openings where employee_id=$2 and opening_balance=3)::int current_openings,
     (select count(*) from employee_time_off where employee_id=$2)::int live_leave,
     (select jsonb_array_length(frozen_rows->'employee_time_off') from employee_former_periods where former_employee_id=$4)::int historical_leave,
     (select count(*) from employee_changes where employee_id=$2)::int movements`,[[from,keep],keep,login,from]);
  assert.deepEqual(result,{employee_count:1,current_login:true,active_new_contract:1,signed_contracts:2,offboardings:2,punches:3,current_openings:4,live_leave:0,historical_leave:1,movements:1});
  await assert.rejects(query("update contract_instances set template_snapshot_html='<p>changed</p>' where id=$1",[id("old-contract")]),/locked former employment/);
  console.log("ARCHIVE_CHECK",JSON.stringify(result));
};
await db.connect();
try {
  await query("set search_path=otoapp");
  if (op==="local-migration") {
    assert.ok(local);
    await query(readFileSync(new URL("../migrations/0070_employee_former_periods.sql",import.meta.url),"utf8"));
  } else if (op==="create") {
    await query("begin");
    let branch=branchArg,tenant;
    if(local && !branch) {
      tenant=randomUUID();branch=id("branch");
      await query("insert into tenants(id,name,slug)values($1,$2,$3)",[tenant,label,id("tenant")]);
      await query("insert into branches(id,tenant_id,name,address)values($1,$2,$3,'ZZ TEST')",[branch,tenant,label]);
      for (const code of ["ANNUAL","BUSINESS","SICK","CHANGE_DAY_OFF"])
        await query("insert into leave_types (tenant_id,code,name) values($1,$2,$2)",[tenant,code]);
    } else {
      const r=await query("select tenant_id from branches where id=$1",[branch]);
      assert.equal(r.rowCount,1);tenant=r.rows[0].tenant_id;
    }
    await query("insert into users(id,email,password,full_name,role,is_active)values($1,$2,'!',$3,'staff',true)",[login,login+"@example.invalid",label]);
    await query("insert into user_branch_access(tenant_id,user_id,branch_id,access_scope)values($1,$2,$3,'selected_branches')",[tenant,login,branch]);
    await query("insert into templates(id,tenant_id,name,html_body) values($1,$2,$3,'<p>ZZ TEST</p>')",[template,tenant,label]);
    for(const old of [true,false]) {
      const employee=old?from:keep;
      await query(`insert into employees(id,tenant_id,branch_id,user_id,full_name,nickname,email,status,employment_state,start_date,last_working_day)
        values($1,$2,$3,$4,$5,$5,$6,$7,$8,'2026-11-03',$9)`,[employee,tenant,branch,old?null:login,label,employee+"@example.invalid",old?"resigned":"active",old?"LEFT":"LEAVING",old?"2026-10-31":"2026-12-31"]);
      await query(`insert into contract_instances(id,employee_id,template_id,template_snapshot_html,template_snapshot_version,merge_data_json,created_by,status,signing_status,signed_at)
        values($1,$2,$3,'<p>ZZ TEST</p>',1,$4,$5,'active','signed',now())`,[id(old?"old-contract":"new-contract"),employee,template,JSON.stringify({startDate:old?"2026-02-02":"2026-11-03",positionTitle:old?"Former position":"New position"}),login]);
      await query(`insert into employee_offboarding(employee_id,branch_id,offboarding_type,reason_code,last_working_day,created_by)
        values($1,$2,'resignation','other',$3,$4)`,[employee,branch,old?"2026-10-31":"2026-12-31",login]);
      await query(`insert into employee_leave_balance_openings(tenant_id,employee_id,leave_type_id,snapshot_at,opening_balance)
        select $1,$2,id,'2026-11-21',$3 from leave_types where tenant_id=$1 and code=any($4::text[])`,[tenant,employee,old?-9:3,["ANNUAL","BUSINESS","SICK","CHANGE_DAY_OFF"]]);
      await query("insert into time_events(tenant_id,employee_id,branch_id,event_type,event_time)values($1,$2,$3,'IN',$4)",[tenant,employee,branch,old?"2026-10-26 02:00":"2026-11-03 02:00"]);
    }
    await query("insert into time_events(tenant_id,employee_id,branch_id,event_type,event_time)values($1,$2,$3,'OUT','2026-10-26 11:00')",[tenant,from,branch]);
    await query("insert into employee_time_off(tenant_id,employee_id,branch_id,type,start_date,end_date,created_by)values($1,$2,$3,'ANNUAL','2026-10-25','2026-10-25',$4)",[tenant,from,branch,login]);
    await query("insert into employee_changes(employee_id,change_type,effective_date,note,created_by)values($1,'other','2026-10-26','ZZ TEST',$2)",[from,login]);
    await query("insert into roles (id,tenant_id,name) values($1,$2,$3)",[id("role"),tenant,label]);
    await query("insert into employee_roles(employee_id,role_id)values($1,$2)",[from,id("role")]);
    await query("insert into employee_presence(employee_id,tenant_id) values($1,$2)",[from,tenant]);
    await query("insert into enrollment_sessions(employee_id,token_hash,expires_at) values($1,'ZZ TEST expired','2026-01-01')",[from]);
    await query("insert into org_nodes(tenant_id,person_employee_id,branch_id,title)values($1,$2,$3,$4)",[tenant,from,branch,label]);
    await query("insert into activity_log(tenant_id,employee_id,activity_type,summary_text)values($1,$2,'employee_updated',$3)",[tenant,from,label]);
    await query("insert into attention_items(tenant_id,employee_id,type,title,status)values($1,$2,'MISSING_LOGIN_ACCESS',$3,'resolved')",[tenant,from,label]);
    await query("insert into employee_letters(employee_id,letter_type,created_by)values($1,'resignation',$2)",[from,login]);
    await query("insert into kiosk_auth_attempts(employee_id,branch_id,method,outcome)values($1,$2,'FACE','SUCCESS')",[from,branch]);
    await query("insert into offboarding_checklist(employee_id,offboarding_id,checklist_type,title)select employee_id,id,'custom',$2 from employee_offboarding where employee_id=$1",[from,label]);
    await query("insert into time_entries(tenant_id,employee_id,branch_id,shift_date)values($1,$2,$3,'2026-10-26')",[tenant,from,branch]);
    await query("insert into timekeeping_issues(tenant_id,employee_id,branch_id,issue_date,issue_type)values($1,$2,$3,'2026-10-26','MISSING_CLOCK_OUT')",[tenant,from,branch]);
    await query("commit");
    console.log("ARCHIVE_FIXTURE",JSON.stringify({from,keep,branch}));
  } else if(op==="check") {
    const preview=await runArchive(db,{...options,mode:"preview"});
    assert.ok(preview.currentLeaveInputsPreserved);
    assert.equal((await query("select 1 from employees where id=$1",[from])).rowCount,1);
    const applied=await runArchive(db,{...options,mode:"apply"});
    assert.ok(applied.archived && applied.currentLeaveInputsPreserved);
    assert.ok((await runArchive(db,{...options,mode:"apply"})).alreadyArchived);
    await verify();
    assert.ok((await runArchive(db,{...options,mode:"rollback"})).restored);
    assert.equal((await query("select 1 from contract_instances where employee_id=$1 and status='active'",[from])).rowCount,1);
    assert.equal((await query("select 1 from employee_leave_balance_openings where employee_id=$1 and opening_balance=-9",[from])).rowCount,4);
    assert.equal((await query("select 1 from employee_changes where employee_id=$1",[from])).rowCount,1);
    assert.ok((await runArchive(db,{...options,mode:"apply"})).archived);
    await verify();
  } else if(op==="cleanup") {
    const archive=await query("select 1 from employee_former_periods where former_employee_id=$1 and employee_id=$2",[from,keep]);
    if (archive.rowCount) await runArchive(db,{...options,mode:"rollback"});
    await query("begin");
    const scoped=await query("select id from employees where id=any($1::varchar[]) and full_name=$2 for update",[[from,keep],label]);
    assert.equal(scoped.rowCount,2);
    await query("delete from org_nodes where person_employee_id=$1",[from]);
    for (const table of ["timekeeping_issues","time_entries","offboarding_checklist","kiosk_auth_attempts","employee_letters","attention_items","activity_log","enrollment_sessions","employee_presence","employee_roles","time_events","employee_changes","employee_time_off","employee_leave_balance_openings","employee_offboarding","contract_instances"]) {
      await query(`delete from ${table} where employee_id=any($1::varchar[])`,[[from,keep]]);
    }
    await query("delete from employees where id=any($1::varchar[]) and full_name=$2",[[from,keep],label]);
    await query("delete from templates where id=$1 and name=$2",[template,label]);
    await query("delete from roles where id=$1 and name=$2",[id("role"),label]);
    await query("delete from user_branch_access where user_id=$1",[login]);
    await query("delete from users where id=$1 and full_name=$2",[login,label]);
    if (local && !branchArg) {
      const {rows:[branch]}=await query("delete from branches where id=$1 and name=$2 returning tenant_id",[id("branch"),label]);
      await query("delete from leave_types where tenant_id=$1",[branch.tenant_id]);
      await query("delete from tenants where id=$1 and slug=$2",[branch.tenant_id,id("tenant")]);
    }
    await query("commit");
    assert.equal((await query("select 1 from employees where id=any($1::varchar[])",[[from,keep]])).rowCount,0);
    console.log("ARCHIVE_FIXTURE_CLEAN",true);
  } else {throw Error("Expected local-migration, create, check or cleanup");}
} catch(error) {
  await query("rollback").catch(()=>{});
  console.error("ARCHIVE_CHECK_FAILED",error.code||error.name,error.message.replace(/\s+/g," ").slice(0,220));
  process.exitCode=1;
} finally {await db.end();}
