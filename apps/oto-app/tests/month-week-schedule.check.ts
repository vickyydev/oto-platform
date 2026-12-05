import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { once } from "node:events";
import pg from "pg";
import { mergeMonthShiftRows } from "../client/src/lib/month-shift-rows";

const pool = new pg.Pool({connectionString: process.env.DATABASE_URL, options: "-c search_path=otoapp"});
const q = async (sql: string, args: unknown[] = []) => (await pool.query(sql,args)).rows;
const tenant = randomUUID(), branch = randomUUID(), dept = randomUUID(), group = randomUUID(), row = randomUUID();
const branchName = "ZZ TEST Kitchen " + branch;
const user = randomUUID(), employee = randomUUID(), email = user + "@zz-test.invalid";
const password = randomBytes(24).toString("hex"), salt = randomBytes(12).toString("hex");
const loginHash = scryptSync(password,salt,64).toString("hex") + "." + salt;

// Use the reported calendar week even when this regression is run in a later year.
const child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs","tests/harness/serve-routes.ts"], {
  env: {...process.env,HARNESS_FAKE_NOW:"2026-12-05T03:00:00Z"}, stdio:["ignore","pipe","pipe"],
});
let stage = "start";
try {
  const origin = await new Promise<string>((resolve,reject) => {
    let output = "";
    const timer = setTimeout(() => reject(Error("route startup timed out")),60000);
    const read = (data: Buffer) => {
      output += data.toString();
      const match = /HARNESS_PORT=(\d+)/.exec(output);
      if (match) { clearTimeout(timer); resolve("http://127.0.0.1:" + match[1]); }
    };
    child.stdout.on("data",read); child.stderr.on("data",read);
    child.once("exit",() => { clearTimeout(timer); reject(Error("route process ended")); });
  });
  stage = "fixture";
  await q("insert into tenants(id,name,slug) values($1,$2,$3)",[tenant,branchName,"zz-"+tenant]);
  await q("insert into branches(id,tenant_id,name,address) values($1,$2,$3,'ZZ TEST')",[branch,tenant,branchName]);
  await q("insert into departments(id,tenant_id,name) values($1,$2,'ZZ TEST Kitchen')",[dept,tenant]);
  await q("insert into users(id,email,password,full_name,role,is_active,must_change_password) values($1,$2,$3,'ZZ TEST manager','manager',true,false)",[user,email,loginHash]);
  await q("insert into user_branch_access(tenant_id,user_id,branch_id,access_scope) values($1,$2,$3,'selected_branches')",[tenant,user,branch]);
  await q("insert into shift_groups(id,tenant_id,branch_id,name) values($1,$2,$3,'ZZ TEST Kitchen')",[group,tenant,branch]);
  await q("insert into schedule_shift_rows(id,tenant_id,branch_id,department_id,shift_group_id,start_time,end_time,label) values($1,$2,$3,$4,$5,'09:30','18:30','ZZ TEST Opening')",[row,tenant,branch,dept,group]);
  await q("insert into employees(id,tenant_id,branch_id,primary_department_id,full_name,nickname,email,status) values($1,$2,$3,$4,'ZZ TEST Chef','ZZ TEST',$5,'active')",[employee,tenant,branch,dept,employee+"@zz-test.invalid"]);
  const login = await fetch(origin+"/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({identifier:email,password})});
  assert.equal(login.status,200,"local manager sign-in");
  const cookie = login.headers.getSetCookie().map(s=>s.split(";")[0]).join("; ");
  const request = async (method: string, path: string, expected: number, body?: object) => {
    const res = await fetch(origin+path,{method,headers:{cookie,"content-type":"application/json"},body:body?JSON.stringify(body):undefined});
    assert.equal(res.status,expected,method+" "+path); return res.json();
  };
  const week = (date: string) => request("GET","/api/schedule/week?branchId="+branch+"&weekStartDate="+date,200);
  stage = "cross-week-write";
  const oldId = randomUUID();
  await q("insert into schedule_week_plans(id,tenant_id,branch_id,week_start_date) values($1,$2,$3,'2026-11-30')",[oldId,tenant,branch]);
  const add = (date:string) => request("POST","/api/schedule/assignments",201,{weekPlanId:oldId,shiftRowId:row,shiftDate:date,employeeId:employee});
  const [first,second] = await Promise.all([add("2026-12-08"),add("2026-12-09")]);
  const firstWeek = await week("2026-12-07");
  assert.equal(first.weekPlanId, firstWeek.id); assert.equal(second.weekPlanId,firstWeek.id);
  assert.notEqual(firstWeek.id,oldId);
  assert.equal((await q("select count(*)::int n from schedule_week_plans where branch_id=$1 and week_start_date='2026-12-07'",[branch]))[0].n,1);
  const batch = await request("POST","/api/schedule/assignments/batch",200,{weekPlanId:oldId,shiftRowId:row,shiftDate:"2026-12-18",employeeIds:[employee]});
  assert.ok(batch.results.some((r:{success:boolean})=>r.success));
  stage="cross-week-move";
  await request("PATCH","/api/schedule/assignments/"+second.id+"/move",200,{shiftRowId:row,shiftDate:"2026-12-15"});
  const weeks = await Promise.all(["2026-11-30","2026-12-07","2026-12-14"].map(week));
  type Row = {id:string; assignments:{id:string;shiftDate:string}[]; breaks?: {id:string}[]};
  const dates = (rows: Row[]) => rows.flatMap(r=>r.assignments.map(a=>a.shiftDate)).sort();
  assert.deepEqual(dates(weeks[0].shiftRows),[]);
  assert.deepEqual(dates(weeks[1].shiftRows),["2026-12-08"]);
  assert.deepEqual(dates(weeks[2].shiftRows),["2026-12-15","2026-12-18"]);
  assert.deepEqual(dates(mergeMonthShiftRows<Row>([...weeks,weeks[2]])),["2026-12-08","2026-12-15","2026-12-18"]);
  stage="repair-rehearsal";
  await q(`insert into schedule_assignments(tenant_id,week_plan_id,shift_row_id,shift_date,employee_id,assigned_by)
    select tenant_id,$2,shift_row_id,'2026-12-03',employee_id,assigned_by from schedule_assignments where id=$1`,[first.id,firstWeek.id]);
  await q("update schedule_assignments set week_plan_id=$1 where id=$2",[oldId,first.id]);
  const repair = (mode:string, receipt?:string) => execFileSync(process.execPath,["script/repair-december-kitchen-weeks.cjs",mode,...(receipt?[receipt]:[])],{
    env:{...process.env,REPAIR_FIXTURE_BRANCH:branchName,REPAIR_FIXTURE_COUNT:"2"},encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  const receipt = /REPAIR_MANIFEST=(\S+)/.exec(repair("preview"))![1];
  assert.match(repair("apply",receipt),/"changed":2/);
  assert.match(repair("apply",receipt),/"changed":0/);
  assert.deepEqual(dates((await week("2026-12-07")).shiftRows),["2026-12-08"]);
  assert.deepEqual(dates((await week("2026-11-30")).shiftRows),["2026-12-03"]);
  assert.match(repair("undo",receipt),/"changed":2/);
  assert.match(repair("undo",receipt),/"changed":0/);
  assert.deepEqual(dates((await week("2026-12-07")).shiftRows),["2026-12-03"]);
  console.log("SCHEDULE_WEEK_OK single, batch, concurrent creation, drag, weekly/month readback and reversible repair");
} catch (err) {
  const e=err as {code?:string;name?:string;message?:string};
  console.error("SCHEDULE_WEEK_FAILED",stage,e.code||e.name,e.name==="AssertionError"?e.message?.split("\n")[0]:"");
  process.exitCode=1;
} finally {
  if(child.exitCode===null){const stopped=once(child,"exit");child.kill();await stopped;}
  await pool.end();
}
