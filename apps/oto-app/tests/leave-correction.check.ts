// Exercises the real authenticated HR routes on a disposable local database.
import assert from "node:assert/strict";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { spawn } from "node:child_process";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL ?? "");
assert(["localhost","127.0.0.1"].includes(url.hostname));
const pool = new pg.Pool({connectionString:url.href,options:"-c search_path=otoapp"});
const tenant=randomUUID(), branch=randomUUID(), otherBranch=randomUUID(), employee=randomUUID();
const password=randomBytes(24).toString("hex"), salt=randomBytes(16).toString("hex");
const roles=["manager","admin","staff","outside"] as const;
const hash=scryptSync(password,salt,64).toString("hex")+"."+salt;
await pool.query("insert into tenants(id,name,slug) values ($1::uuid,'ZZ TEST Leave', $2)",[tenant,"zz-test-"+tenant]);
for(const id of [branch,otherBranch]) await pool.query("insert into branches(id,tenant_id,name,address,core_branch_id) values ($1,$2,$3,'ZZ TEST',$4)",[id,tenant,"ZZ TEST "+id,randomUUID()]);
for(const role of roles) {
  const userId=randomUUID();
  await pool.query("insert into users(id,email,password,full_name,role,must_change_password) values ($1,$2,$3,$4,$5,false)",[userId,role+"@example.invalid",hash,"ZZ TEST "+role,role==="outside"?"manager":role]);
  await pool.query("insert into user_branch_access(tenant_id,user_id,branch_id,access_scope) values($1,$2,$3,'selected_branches')",[tenant,userId,role==="outside"?otherBranch:branch]);
}
await pool.query("insert into employees(id,tenant_id,branch_id,full_name,nickname,email,status,start_date) values($1,$2,$3,'ZZ TEST Balance','ZZ TEST Balance','balance@example.invalid','active',now())",[employee,tenant,branch]);
const child=spawn(process.execPath,["node_modules/tsx/dist/cli.mjs","tests/harness/serve-routes.ts"],{
  env:{...process.env,NODE_ENV:"test",APP_ENV:"dev",DEPLOY_ENV:"local",OTOAPP_JOBS:"inprocess",STORAGE_ENV_PREFIX:"zz-test",OBJECT_STORAGE:"local",LOG_LEVEL:"warn",TZ:"UTC",USE_AWS_REKOGNITION:"false",OTOAPP_LEGACY_LOGIN:"true",SESSION_SECRET:randomBytes(32).toString("hex")},
  stdio:["ignore","pipe","pipe"],
});
try {
  const port=await new Promise<string>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error("HR test server timed out")),90000);
    child.stdout.on("data",chunk=>{const m=/HARNESS_PORT=(\d+)/.exec(String(chunk));if(m){clearTimeout(timer);resolve(m[1]);}});
    child.on("exit",code=>{clearTimeout(timer);reject(Error("HR test server exited "+code));});
  });
  const base="http://127.0.0.1:"+port;
  const cookies:Record<string,string>={};
  async function http(role:string,path:string,body?:unknown) {
    return fetch(base+path,{method:body?"POST":"GET",headers:{"content-type":"application/json",cookie:cookies[role]??""},body:body?JSON.stringify(body):undefined});
  }
  for(const role of roles){
    const response=await http(role,"/api/login",{identifier:role+"@example.invalid",password});assert.equal(response.status,200,"sign in "+role);
    cookies[role]=response.headers.getSetCookie().map(v=>v.split(";")[0]).join("; ");
  }
  async function balance() { const r=await http("admin",`/api/employees/${employee}/leave-balances-dynamic`);assert.equal(r.status,200);return (await r.json()).balances.find((b:{code:string})=>b.code==="SICK"); }
  const before=await balance();
  const make=(n:number)=>({id:randomUUID(),leaveTypeId:before.leaveTypeId,original:before.balance,requested:before.balance+n,reason:"ZZ TEST correction"});
  const path="/api/leave-balance-requests/employee/"+employee;
  let request=make(2);
  assert.equal((await http("staff",path,request)).status,403);
  assert.equal((await http("outside",path,request)).status,404);
  assert.equal((await http("manager",path,request)).status,200);
  assert.equal((await http("manager",path,request)).status,200);
  assert.equal((await balance()).balance,before.balance);
  assert((await (await http("admin","/api/notifications")).json()).some((n:{referenceId:string})=>n.referenceId===request.id));
  const decide=(decision:string,role="admin")=>http(role,"/api/leave-balance-requests/"+request.id+"/decision",{decision});
  assert.equal((await decide("approved","manager")).status,403);
  assert.equal((await decide("rejected")).status,200);
  assert.equal((await balance()).balance,before.balance);
  request=make(3);assert.equal((await http("manager",path,request)).status,200);
  assert.equal((await decide("approved")).status,200);assert.equal((await decide("approved")).status,200);
  assert.equal((await balance()).balance,before.balance+3);
  assert.equal((await decide("rejected")).status,409);
  assert((await (await http("manager","/api/notifications")).json()).some((n:{referenceId:string})=>n.referenceId===request.id));
  const stale = make(4);
  assert.equal((await http("manager",path,stale)).status,409);
  assert.equal((await balance()).balance,before.balance+3);
  console.log("PASS leave correction request, admin notification, rejection, approval, retry, access and outcome");
} finally {child.kill();await pool.end();}
