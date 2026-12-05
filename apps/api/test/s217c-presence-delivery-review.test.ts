import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from '@oto/db/testing';
import { selectPresenceDelivery, workingPresenceDeliveries, retryPresenceTarget, restorePresenceRequests, type LocalPresenceDelivery } from '../../oto-app/client/src/lib/presence-delivery';

/**
 * SCRUM-521: actual delivery handler, database transactions and staff inbox.
 * FINDING 1 (high, fixed): replay or a process interruption can repeat a
 * message. Prescribed fix: durable key, payload fingerprint, row lock and
 * inbox/result in one transaction, with the original key used by Retry.
 * FINDING 2 (high, fixed): a linked login can belong to another park.
 * Prescribed fix: strict existing login placement and active account check.
 * FINDING 3 (medium, fixed): a notification write may fail after Pending.
 * Prescribed fix: durable Failed state and safe retry; never report Delivered
 * before the inbox row commits. Read/unread is a separate staff action.
 * FINDING 4 (medium, fixed): browser/server clock differences can hide an
 * unconfirmed attempt and mint a second request. Prescribed fix: retain the
 * unconfirmed key until its response or matching Delivered result arrives.
 */
const APP = fileURLToPath(new URL('../../oto-app/', import.meta.url));
const available = existsSync(join(APP, 'node_modules/tsx/dist/cli.mjs'));
let proof: Record<string, boolean>;

function removeFixture(directory: string) {
  const local = relative(tmpdir(), directory);
  if (!local.startsWith('oto-presence-review-') || local.includes('..') || isAbsolute(local)) throw new Error('Temporary cleanup boundary');
  rmSync(directory, { recursive: true, force: true });
}

describe.skipIf(!available)('Presence inbox delivery review', () => {
  beforeAll(async () => {
    const database = await createTestDatabase();
    const directory = mkdtempSync(join(tmpdir(), 'oto-presence-review-'));
    try {
      const script = join(directory, 'delivery.mts');
      writeFileSync(script, String.raw`
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
const appPath=${JSON.stringify(APP)};
const require=createRequire(appPath+'package.json');
const express=require('express'),pg=require('pg'),ts=require('typescript');
const {drizzle}=require('drizzle-orm/node-postgres');
const {migrate}=require('drizzle-orm/node-postgres/migrator');
const {eq,and,inArray,desc,sql}=require('drizzle-orm');
const {registerPresenceNotificationDelivery,readPresenceDeliveries}=await import(pathToFileURL(appPath+'server/presence-notification-delivery.ts').href);
const schema=await import(pathToFileURL(appPath+'shared/schema.ts').href);
const {notifications}=await import(pathToFileURL(appPath+'server/db/coreSchema.ts').href);
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:'-c search_path=otoapp',max:10});
const db=drizzle(pool);let server;const proof={};
try {
 await migrate(db,{migrationsFolder:appPath+'migrations',migrationsSchema:'otoapp'});
 const groups=[];
 for(const label of ['A','B']) {
  const tenant=randomUUID(),branch=randomUUID(),group=randomUUID(),shift=randomUUID(),manager=randomUUID(),staff=randomUUID(),employee=randomUUID();
  await pool.query('insert into tenants(id,name,slug) values($1,$2,$3)',[tenant,'ZZ TEST '+label,'zz-'+tenant]);
  await pool.query('insert into branches(id,tenant_id,name,address) values($1,$2,$3,$4)',[branch,tenant,'ZZ TEST '+label,'ZZ'+label]);
  for(const [id,role] of [[manager,'manager'],[staff,'staff']]) {
   await pool.query("insert into users(id,email,password,full_name,role) values($1,$2,'ZZ TEST unused credential',$3,$4)",[id,id+'@zz-test.invalid','ZZ TEST '+role,role]);
   await pool.query('insert into user_branch_access(tenant_id,user_id,branch_id) values($1,$2,$3)',[tenant,id,branch]);
  }
  await pool.query("insert into employees(id,tenant_id,full_name,nickname,email,user_id,branch_id,status) values($1,$2,'ZZ TEST Staff','ZZ TEST',$3,$4,$5,'active')",[employee,tenant,randomUUID()+'@zz-test.invalid',staff,branch]);
  await pool.query("insert into shift_groups(id,tenant_id,branch_id,name) values($1,$2,$3,'ZZ TEST Group')",[group,tenant,branch]);
  await pool.query("insert into schedule_shift_rows(id,tenant_id,branch_id,shift_group_id,start_time,end_time) values($1,$2,$3,$4,'08:00','18:00')",[shift,tenant,branch,group]);
  groups.push({tenant,branch,group,shift,manager,staff,employee});
 }
 const [a,b]=groups;
 const branch2=randomUUID(),group2=randomUUID(),shift2=randomUUID();
 await pool.query("insert into branches(id,tenant_id,name,address) values($1,$2,'ZZ TEST A2','ZZA2')",[branch2,a.tenant]);
 await pool.query("insert into shift_groups(id,tenant_id,branch_id,name) values($1,$2,$3,'ZZ TEST Group A2')",[group2,a.tenant,branch2]);
 await pool.query("insert into schedule_shift_rows(id,tenant_id,branch_id,shift_group_id,start_time,end_time) values($1,$2,$3,$4,'08:00','18:00')",[shift2,a.tenant,branch2,group2]);
 const routes=readFileSync(appPath+'server/routes.ts','utf8');
 const placementSource=routes.slice(routes.indexOf('  const managedUserTenant ='),routes.indexOf('  const userManagementTenant ='));
 const placementJs=ts.transpileModule(placementSource,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const storage={getUserBranchAccess:async id=>(await db.select().from(schema.userBranchAccess).where(eq(schema.userBranchAccess.userId,id))),getUser:async id=>(await db.select().from(schema.users).where(eq(schema.users.id,id)))[0]};
 const placement=new Function('storage','db','eq','and','inArray','branches','operators','tenants',placementJs+';return managedUserTenant;')(storage,db,eq,and,inArray,schema.branches,schema.operators,schema.tenants);
 const app=express();app.use(express.json());
 app.use((req,_res,next)=>{const who=req.headers['x-test-actor'];const g=who==='b'?b:a;const staff=who==='staff'||who==='foreignStaff';req.user=who?{id:who==='foreignStaff'?b.staff:staff?g.staff:g.manager,role:staff?'staff':'manager'}:undefined;req.userWithAccess=who==='missing'?undefined:{tenantId:who==='foreignStaff'?b.tenant:g.tenant,hasAllBranchesAccess:who!=='restricted',allowedBranchIds:[g.branch]};next();});
 const auth=(req,res,next)=>req.user?next():res.status(401).json({message:'Sign in required'});
 const manager=(req,res,next)=>req.user.role==='manager'?next():res.status(403).json({message:'Manager access required'});
 let placementChange;
 const synchronizedPlacement=async id=>{const tenant=await placement(id);if(placementChange){const change=placementChange;placementChange=undefined;await change();}return tenant;};
 let liveNow = new Date('2099-10-13T04:00:00Z');
 registerPresenceNotificationDelivery(app,db,auth,manager,synchronizedPlacement,()=>liveNow);
 const liveStart=routes.indexOf('  app.get("/api/timekeeping/live",');
 const liveEnd=routes.indexOf('  registerPresenceNotificationDelivery(',liveStart);
 const liveJs=ts.transpileModule(routes.slice(liveStart,liveEnd),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
 const tz=await import(pathToFileURL(appPath+'server/timezone-utils.ts').href);
 const liveStorage={
   getEmployees:()=>db.select().from(schema.employees),
   getBranches:tenantId=>db.select().from(schema.branches).where(eq(schema.branches.tenantId,tenantId)),
   getDepartments:tenantId=>db.select().from(schema.departments).where(eq(schema.departments.tenantId,tenantId))
 };
 class TestDate extends Date { constructor(...args){super(...(args.length?args:[liveNow.getTime()]));} }
 const liveDependencies={app,db,storage:liveStorage,requireAuth:auth,requireManager:manager,Date:TestDate,
   and,eq,inArray,desc,gte:require('drizzle-orm').gte,readPresenceDeliveries,...tz,
   timeEvents:schema.timeEvents,scheduleAssignments:schema.scheduleAssignments,scheduleShiftRows:schema.scheduleShiftRows};
 new Function(...Object.keys(liveDependencies),liveJs)(...Object.values(liveDependencies));
 const inboxStart=routes.indexOf('  app.get("/api/notifications",');const inboxEnd=routes.indexOf('  // General error handler',inboxStart);
 new Function('app','db','notificationsTable','requireAuth','eq','and','drizzleDesc','sql',routes.slice(inboxStart,inboxEnd))(app,db,notifications,auth,eq,and,desc,sql);
 app.use((_err,_req,res,_next)=>res.status(500).json({message:'Delivery request failed'}));
 server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});const origin='http://127.0.0.1:'+server.address().port;
 const request=async(method,path,body,actor='a')=>{const r=await fetch(origin+path,{method,headers:{'content-type':'application/json',...(actor?{'x-test-actor':actor}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)});return {status:r.status,body:await r.json()};};
 const body={requestKey:randomUUID(),employeeId:a.employee,shiftRowId:a.shift,shiftDate:'2099-10-13',reason:'missing_clock_in'};
 for(const [branchId,shiftId] of [[a.branch,a.shift],[branch2,shift2]]) {
   const weekId=randomUUID();
   await pool.query('insert into schedule_week_plans(id,tenant_id,branch_id,week_start_date) values($1,$2,$3,$4)',[weekId,a.tenant,branchId,body.shiftDate]);
   await pool.query('insert into schedule_assignments(tenant_id,week_plan_id,shift_row_id,shift_date,employee_id) values($1,$2,$3,$4,$5)',[a.tenant,weekId,shiftId,body.shiftDate,a.employee]);
 }
 const send=(value=body,actor='a')=>request('POST','/api/timekeeping/live/ping',value,actor);
 const count=async()=>Number((await pool.query('select count(*) n from notifications')).rows[0].n);
 liveNow = new Date('2099-10-13T01:04:59.999Z');
 const tooEarly=await send();
 liveNow = new Date('2099-10-13T01:05:00Z');
 const unassigned=await send({...body,requestKey:randomUUID(),shiftDate:'2099-10-14'});
 proof.beforeGrace=tooEarly.status===409&&unassigned.status===409&&(await count())===0;
 const firstBatch=await Promise.all(Array.from({length:12},()=>send()));const delivered=firstBatch[0];proof.delivery=delivered.status===200&&delivered.body.delivery?.status==='Delivered'&&(await count())===1;
 const replay=await send();proof.replay=replay.body.delivery?.status==='Delivered'&&firstBatch.every(r=>r.body.delivery?.status==='Delivered')&&(await count())===1;
 proof.changed=(await send({...body,shiftDate:'2099-10-14'})).status===409&&(await count())===1;
 const beforeAttempts=Number((await pool.query('select count(*) n from presence_notification_deliveries')).rows[0].n);
 proof.fences=(await send({...body,requestKey:randomUUID()},'b')).status===404&&(await send({...body,requestKey:randomUUID(),shiftRowId:b.shift})).status===404&&(await send({...body,requestKey:randomUUID(),shiftRowId:shift2},'restricted')).status===403&&(await send(body,'staff')).status===403&&(await send(body,'')).status===401&&(await send(body,'missing')).status===403;
 proof.noRefusedWrites=beforeAttempts===Number((await pool.query('select count(*) n from presence_notification_deliveries')).rows[0].n);
 const inbox=await request('GET','/api/notifications',undefined,'staff');const notification=inbox.body[0];
 proof.inbox=inbox.status===200&&inbox.body.length===1&&notification.type==='timekeeping_ping'&&!notification.isRead;
 proof.privateInbox=(await request('GET','/api/notifications',undefined,'foreignStaff')).body.length===0&&(await request('PATCH','/api/notifications/'+notification.id+'/read',undefined,'foreignStaff')).status===404;
 proof.readSeparate=(await request('PATCH','/api/notifications/'+notification.id+'/read',undefined,'staff')).status===200&&(await request('GET','/api/notifications',undefined,'staff')).body[0].isRead&&(await send()).body.delivery.status==='Delivered';
 await pool.query('update employees set user_id=null where id=$1',[a.employee]);const missing={...body,requestKey:randomUUID()};const failed=await send(missing);proof.missing=failed.body.delivery?.status==='Failed'&&failed.body.delivery.failureMessage.includes('staff login')&&(await count())===1;
 await pool.query('update employees set user_id=$1 where id=$2',[b.staff,a.employee]);proof.foreignLogin=(await send(missing)).body.delivery?.status==='Failed'&&(await count())===1;
 await pool.query('update employees set user_id=$1 where id=$2',[a.staff,a.employee]);proof.repaired=(await send(missing)).body.delivery?.status==='Delivered'&&(await count())===2;
 await pool.query("create function zz_presence_failure() returns trigger language plpgsql as 'begin raise exception ''ZZ TEST controlled inbox failure''; end'; create trigger zz_presence_failure before insert on notifications for each row execute function zz_presence_failure()");
 const interrupted={...body,requestKey:randomUUID()};const failure=await send(interrupted);proof.failure=failure.body.delivery?.status==='Failed'&&(await count())===2;
 await pool.query('drop trigger zz_presence_failure on notifications; drop function zz_presence_failure()');proof.retry=(await send(interrupted)).body.delivery?.status==='Delivered'&&(await count())===3;
 const pending={...body,requestKey:randomUUID()};const hash=createHash('sha256').update(JSON.stringify([pending.employeeId,pending.shiftRowId,pending.shiftDate,pending.reason,a.branch])).digest('hex');
 await pool.query('insert into presence_notification_deliveries(tenant_id,request_key,request_hash,employee_id,branch_id,shift_row_id,shift_date,created_by) values($1,$2,$3,$4,$5,$6,$7,$8)',[a.tenant,pending.requestKey,hash,a.employee,a.branch,a.shift,pending.shiftDate,a.manager]);
 const pendingRows=await readPresenceDeliveries(db,a.tenant,[a.employee],pending.shiftDate,[a.branch]);proof.pending=pendingRows[0]?.status==='Pending'&&(await readPresenceDeliveries(db,b.tenant,[a.employee],pending.shiftDate)).length===0&&(await readPresenceDeliveries(db,a.tenant,[a.employee],pending.shiftDate,[branch2])).length===0;
 proof.resume=(await send(pending)).body.delivery?.status==='Delivered'&&(await count())===4;
 // Interleave a real database placement change after the initial authorization
 // and immediately before the handler enters its delivery transaction.
 const beforePlacement=await count();
 const transferRace={...body,requestKey:randomUUID()};
 placementChange=()=>pool.query('update employees set branch_id=$1 where id=$2',[branch2,a.employee]);
 const transferRefused=await send(transferRace,'restricted');
 proof.transferRace=transferRefused.status===403&&(await count())===beforePlacement;
 await pool.query('update employees set branch_id=$1 where id=$2',[a.branch,a.employee]);
 placementChange=()=>pool.query('update employees set branch_id=$1 where id=$2',[branch2,a.employee]);
 proof.replayPlacement=(await send(body,'restricted')).status===403&&(await count())===beforePlacement;
 await pool.query('update employees set branch_id=$1 where id=$2',[a.branch,a.employee]);
 const shiftRace={...body,requestKey:randomUUID()};
 placementChange=()=>pool.query('update schedule_shift_rows set branch_id=$1 where id=$2',[branch2,a.shift]);
 proof.shiftRace=(await send(shiftRace,'restricted')).status===403&&(await count())===beforePlacement;
 await pool.query('update schedule_shift_rows set branch_id=$1 where id=$2',[a.branch,a.shift]);
 proof.raceRetry=(await send(transferRace,'restricted')).body.delivery?.status==='Delivered'&&(await count())===beforePlacement+1;
 const secondBranch=await send({...body,requestKey:randomUUID(),shiftRowId:shift2});
 const branchAStatus=await readPresenceDeliveries(db,a.tenant,[a.employee],body.shiftDate,[a.branch]);
 const branchBStatus=await readPresenceDeliveries(db,a.tenant,[a.employee],body.shiftDate,[branch2]);
 proof.statusBranch=secondBranch.body.delivery.status==='Delivered'&&secondBranch.body.delivery.branchId===branch2&&branchAStatus.length===1&&branchAStatus[0].branchId===a.branch&&branchAStatus[0].shiftRowId===a.shift&&branchBStatus.length===1&&branchBStatus[0].branchId===branch2&&branchBStatus[0].shiftRowId===shift2;
 const recover=(targets=[],actor='a',branchId=undefined)=>request('POST','/api/timekeeping/live/deliveries/recovery',{targets,...(branchId?{branchId}:{})},actor);
 const historical={...body,requestKey:randomUUID(),shiftDate:'2000-01-02'};
 const historicalHash=createHash('sha256').update(JSON.stringify([historical.employeeId,historical.shiftRowId,historical.shiftDate,historical.reason,a.branch])).digest('hex');
 await pool.query('insert into presence_notification_deliveries(tenant_id,request_key,request_hash,employee_id,branch_id,shift_row_id,shift_date,created_by) values($1,$2,$3,$4,$5,$6,$7,$8)',[a.tenant,historical.requestKey,historicalHash,a.employee,a.branch,a.shift,historical.shiftDate,a.manager]);
 const recoveredPast=await recover();
 proof.recoveryWindow=recoveredPast.status===200&&recoveredPast.body.deliveries.some(row=>row.requestKey===historical.requestKey&&row.shiftDate===historical.shiftDate&&row.status==='Pending');
 const browserTarget={requestKey:randomUUID(),employeeId:a.employee,branchId:a.branch,shiftRowId:a.shift,shiftDate:'1999-01-02'};
 const beforeRead=Number((await pool.query('select count(*) n from presence_notification_deliveries')).rows[0].n),beforeRecoveryInbox=await count();
 const browserRecovery=await recover([browserTarget]);
 proof.recoveryReadOnly=browserRecovery.body.deliveries.some(row=>row.requestKey===browserTarget.requestKey&&row.unconfirmed===true&&row.shiftDate===browserTarget.shiftDate)&&beforeRead===Number((await pool.query('select count(*) n from presence_notification_deliveries')).rows[0].n)&&(await count())===beforeRecoveryInbox;
 const foreignTarget={...browserTarget,requestKey:randomUUID(),employeeId:b.employee,branchId:b.branch,shiftRowId:b.shift};
 const branchTarget={...browserTarget,requestKey:randomUUID(),branchId:branch2,shiftRowId:shift2};
 proof.recoveryFences=!(await recover([foreignTarget])).body.deliveries.some(row=>row.requestKey===foreignTarget.requestKey)&&!(await recover([branchTarget],'restricted')).body.deliveries.some(row=>row.requestKey===branchTarget.requestKey)&&(await recover([browserTarget],'b')).body.deliveries.every(row=>row.employeeId!==a.employee)&&(await recover([],'staff')).status===403&&(await recover([],'' )).status===401&&(await recover([],'missing')).status===403&&(await recover([],'restricted',branch2)).status===403;
 const selectedRecovery=await recover([],'a',a.branch);proof.recoverySelection=selectedRecovery.body.deliveries.every(row=>row.branchId===a.branch);
 const deliveredTarget={requestKey:body.requestKey,employeeId:a.employee,branchId:a.branch,shiftRowId:a.shift,shiftDate:body.shiftDate};
 proof.recoveryConfirmation=(await recover([deliveredTarget])).body.deliveries.some(row=>row.requestKey===body.requestKey&&row.status==='Delivered')&&!(await recover([{...deliveredTarget,shiftDate:'1998-01-01'}])).body.deliveries.some(row=>row.requestKey===body.requestKey);
 const oldRetry=await send(historical);proof.recoveryRetry=oldRetry.body.delivery?.status==='Delivered'&&oldRetry.body.delivery.requestKey===historical.requestKey&&oldRetry.body.delivery.shiftDate===historical.shiftDate&&(await recover()).body.deliveries.every(row=>row.requestKey!==historical.requestKey)&&(await count())===beforeRecoveryInbox+1;
 const missingAt=async(instant)=>{
   liveNow=new Date(instant);
   const reply=await request('GET','/api/timekeeping/live?branchId='+a.branch,undefined,'restricted');
   if(reply.status!==200) throw new Error('Live missing-shift fixture failed with '+reply.status);
   return reply.body.missingClockIns;
 };
 const due=async(instant)=>(await missingAt(instant)).some(row=>row.employeeId===a.employee&&row.shiftRowId===a.shift&&row.shiftDate===body.shiftDate);
 proof.liveMorning=!(await due('2099-10-13T01:04:59.999Z'))&&await due('2099-10-13T01:05:00Z');
 await pool.query("update schedule_shift_rows set start_time='20:00',end_time='23:30' where id=$1",[a.shift]);
 proof.liveEvening=await due('2099-10-13T14:55:00Z')&&!(await due('2099-10-13T16:30:00Z'));
 await pool.query("update schedule_shift_rows set start_time='22:00',end_time='06:00' where id=$1",[a.shift]);
 const overnight=await missingAt('2099-10-13T19:30:00Z');
 proof.overnightRow=overnight.length===1&&overnight[0].employeeId===a.employee&&overnight[0].shiftDate===body.shiftDate;
 proof.overnightDelivery=overnight[0]?.delivery?.shiftDate===body.shiftDate&&overnight[0]?.delivery?.shiftRowId===a.shift;
 proof.overnightEnd=!(await due('2099-10-13T23:00:00Z'));
 await pool.query("update branches set timezone='UTC' where id=$1",[a.branch]);
 proof.liveZone=!(await due('2099-10-13T19:30:00Z'))&&await due('2099-10-14T03:30:00Z');
 proof.liveRestricted=(await request('GET','/api/timekeeping/live?branchId='+branch2,undefined,'restricted')).status===403;
 console.log('PRESENCE_PROOF='+JSON.stringify(proof));
} catch(error) {console.log('PRESENCE_SETUP='+JSON.stringify({name:error?.name,code:error?.code,column:error?.column,table:error?.table}));process.exitCode=1;}
finally{if(server)await new Promise(resolve=>server.close(resolve));await pool.end();}
`);
      const run = spawnSync(process.execPath, [join(APP, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', join(APP, 'tsconfig.json'), script], {
        cwd: APP, env: { ...process.env, DATABASE_URL: database.url }, encoding: 'utf8', timeout: 100_000,
      });
      const match = /PRESENCE_PROOF=(.+)/.exec(run.stdout ?? '');
      if (!match) console.info('Presence fixture metadata', /PRESENCE_SETUP=(.+)/.exec(run.stdout ?? '')?.[1] ?? 'No completed result');
      expect(run.status, 'The bounded delivery fixture finished').toBe(0);
      expect(match, 'The actual handler produced review results').not.toBeNull();
      const payload = match?.[1];
      if (!payload) throw new Error("Presence handler result is missing");
      proof = JSON.parse(payload);
    } finally { await database.drop(); removeFixture(directory); }
  }, 180_000);

  it('rejects an early or unassigned reminder before writing; the exact fifth minute is eligible', () => expect(proof.beforeGrace && proof.delivery).toBe(true));
  it('lists active missing shifts in branch time, including previous-date overnight assignments and their reminder status', () => {
    expect(proof).toMatchObject({ liveMorning: true, liveEvening: true, overnightRow: true, overnightDelivery: true, overnightEnd: true, liveZone: true, liveRestricted: true });
  });
  it('stores a staff inbox message and reports Delivered', () => expect(proof.delivery && proof.inbox).toBe(true));
  it('FINDING 1 (high, fixed): concurrent replay stores one message; prescribed fix: durable key, payload fingerprint and atomic result', () => expect(proof.replay && proof.changed).toBe(true));
  it('another park, branch, staff sender, signed-out caller and missing context create no attempts', () => expect(proof.fences && proof.noRefusedWrites).toBe(true));
  it('staff read their own inbox; another park cannot read or mark it', () => expect(proof.privateInbox && proof.readSeparate).toBe(true));
  it('FINDING 2 (high, fixed): missing and foreign logins fail clearly, then retry after connection; prescribed fix: current active park placement', () => expect(proof.missing && proof.foreignLogin && proof.repaired).toBe(true));
  it('FINDING 3 (medium, fixed): controlled inbox failure stores Failed and retries once; prescribed fix: transaction and durable result', () => expect(proof.failure && proof.retry).toBe(true));
  it('a stored Pending attempt is visible only in scope and resumes after interruption', () => expect(proof.pending && proof.resume).toBe(true));
  it('FINDING 5 (high): current employee and shift access hold through inbox commit; prescribed fix: locked placement checks before receipt or delivery', () => expect(proof.transferRace && proof.replayPlacement && proof.shiftRace && proof.raceRetry).toBe(true));
  it('one employee with two branch shifts retains separate branch delivery status', () => expect(proof.statusBranch).toBe(true));
  it('FINDING 8 (medium): recovery remains available outside both live tabs and the shift window; prescribed fix: permitted outstanding delivery reader with original-key retry', () => expect(proof.recoveryWindow && proof.recoveryReadOnly && proof.recoveryRetry).toBe(true));
  it('recovery validates current park, branch, sender role and payload before returning stored or browser targets', () => expect(proof.recoveryFences && proof.recoverySelection && proof.recoveryConfirmation).toBe(true));
  it('live rows show delivery while the staff Bell retains the full message without manager navigation', () => {
    const live = readFileSync(join(APP, 'client/src/pages/timekeeping-live-page.tsx'), 'utf8');
    const bell = readFileSync(join(APP, 'client/src/components/notification-bell.tsx'), 'utf8');
    expect(live).toContain('sessionStorage.getItem(`presence-ping:${key}`)');
    expect(live).toContain('Inbox: {delivery.status}');
    expect(live).toContain('read status is separate');
    expect(bell).toContain('if (notification.type === "timekeeping_ping") return;');
    expect(bell).toMatch(/const showFullBody\s*=\s*notification\.type === "timekeeping_ping"/);
    const fullBodyClasses = bell.match(/showFullBody\s*\?\s*"([^"]+)"\s*:\s*"truncate"/)?.[1]?.split(/\s+/);
    expect(fullBodyClasses).toContain('whitespace-pre-wrap');
    expect(fullBodyClasses).not.toContain('truncate');
    const pending: LocalPresenceDelivery = { requestKey: 'new-request', status: 'Pending', failureMessage: null, unconfirmed: true };
    const previous = { requestKey: 'old-request', status: 'Delivered' as const, failureMessage: null, updatedAt: '2099-10-13T12:00:00.000Z' };
    expect(selectPresenceDelivery(previous, pending), 'An older server result cannot hide the unconfirmed key').toBe(pending);
    const confirmed = { ...previous, requestKey: pending.requestKey };
    expect(selectPresenceDelivery(confirmed, pending), 'The same delivered request can reconcile a lost response').toBe(confirmed);
    expect(selectPresenceDelivery(previous, { ...pending, unconfirmed: undefined, status: 'Failed', updatedAt: '2099-10-13T11:00:00.000Z' })).toBe(previous);
  });
});

// These pure state pins exercise the same target selection used by Working Now.
it('FINDING 6 (medium): a Missing-to-Working transition retains the original retry target; prescribed fix: scoped persisted target and Working retry', () => {
  const target = { employeeId: 'employee', branchId: 'branch-a', shiftRowId: 'shift-a', shiftDate: '2026-10-13' };
  const pending: LocalPresenceDelivery = { ...target, requestKey: 'pending-key', status: 'Pending', failureMessage: null, unconfirmed: true };
  const older = { ...target, requestKey: 'older-key', status: 'Delivered' as const, failureMessage: null };
  const rows = workingPresenceDeliveries('employee', 'branch-a', [older], [pending]);
  const outstanding = rows.find(row => row.requestKey === pending.requestKey);
  expect(outstanding).toEqual(pending);
  expect(retryPresenceTarget(outstanding!)).toEqual(target);
  expect(retryPresenceTarget(older)).toBeUndefined();
  const completed = { ...pending, status: 'Delivered' as const, unconfirmed: undefined };
  expect(workingPresenceDeliveries('employee', 'branch-a', [completed], [pending])).toEqual([completed]);
  const live = readFileSync(join(APP, 'client/src/pages/timekeeping-live-page.tsx'), 'utf8');
  expect(live).toContain('sendPing(target, delivery)');
  expect(live).toContain('button-retry-working-');
});

it('FINDING 7 (medium): Working status stays with its employee, branch and shift; prescribed fix: branch filtering and complete targets', () => {
  const base = { employeeId: 'employee', branchId: 'branch-a', shiftRowId: 'shift-a', shiftDate: '2026-10-13', requestKey: 'one', status: 'Pending' as const, failureMessage: null };
  const otherBranch = { ...base, branchId: 'branch-b', shiftRowId: 'shift-b', requestKey: 'two' };
  const otherShift = { ...base, shiftRowId: 'shift-c', requestKey: 'three' };
  const otherEmployee = { ...base, employeeId: 'other', requestKey: 'four' };
  const rows = workingPresenceDeliveries('employee', 'branch-a', [base, otherBranch, otherShift, otherEmployee], [otherBranch]);
  expect(rows.map(row => row.requestKey)).toEqual(['one', 'three']);
  expect(workingPresenceDeliveries('employee', null, [base, otherBranch], [otherBranch], ['branch-a']).map(row => row.requestKey)).toEqual(['one']);
  expect(workingPresenceDeliveries('employee', null, [base, otherBranch], []).map(row => retryPresenceTarget(row)?.branchId)).toEqual(['branch-a', 'branch-b']);
  expect(rows.map(row => retryPresenceTarget(row)?.shiftRowId)).toEqual(['shift-a', 'shift-c']);
  const routes = readFileSync(join(APP, 'server/routes.ts'), 'utf8');
  expect(routes).toContain('shiftDates, scopedBranches.map(b => b.id)');
  expect(routes).toContain('delivery.shiftRowId === row.shiftRowId && delivery.branchId === row.branchId');
});

it("a reloaded Working row recovers only this sender's pending target and original key", () => {
  const pending = { employeeId: 'employee', branchId: 'branch-a', shiftRowId: 'shift-a', shiftDate: '2026-10-13', requestKey: 'original', status: 'Pending' as const, failureMessage: null, unconfirmed: true as const };
  const entries = new Map([
    ['presence-ping-target:actor-a:employee:shift-a:2026-10-13', JSON.stringify(pending)],
    ['presence-ping-target:actor-b:employee:shift-a:2026-10-13', JSON.stringify({ ...pending, requestKey: 'other-sender' })],
    ['presence-ping-target:actor-a:incomplete', '{'],
  ]);
  const storage = { length: entries.size, key: (index: number) => [...entries.keys()][index] ?? null, getItem: (key: string) => entries.get(key) ?? null };
  const recovered = restorePresenceRequests(storage, 'actor-a');
  expect(Object.values(recovered)).toEqual([pending]);
  const rows = workingPresenceDeliveries('employee', 'branch-a', [], Object.values(recovered));
  expect(rows[0]?.requestKey).toBe('original');
  expect(retryPresenceTarget(rows[0]!)).toEqual({ employeeId: 'employee', branchId: 'branch-a', shiftRowId: 'shift-a', shiftDate: '2026-10-13' });
});
