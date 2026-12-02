// seed: its own — one park group of ZZ TEST rows, made here. Not a Playwright
// file (the suite collects *.spec.ts and *.test.ts; this is neither): it boots
// the app's real routes and needs a database with the otoapp schema migrated.
//
// SCRUM-1091 — an offboarding starts only when it is confirmed. Over HTTP
// against the routes as registered:
//
//   1. A start without `confirmed: true` (what an older screen's "Continue"
//      sends) is refused in words and writes nothing: the employee, the
//      offboarding, the change record, the checklist, the activity log and
//      the Attention list all as they were.
//   2. A confirmed resignation with a later last day: 201, Leaving, still
//      active, the login on; the profile as it was is kept in the
//      `offboarding_started` row. The same action id again answers the same
//      offboarding and writes nothing; two presses at once make one; another
//      id is the "already exists" 409; the id on another body is refused.
//   3. A last working day or a notice date that is no date is refused and
//      writes nothing; a notice date after the last working day (a departure
//      recorded after the fact) is accepted.
//   4. The general employee save cannot mark someone resigned or terminated,
//      or move their last day; values sent back unchanged still save; a
//      manager's termination there is still the right's 403.
//   5. Any move of the last working day needs `confirmed: true` (an older
//      page's save icon is told to reload); with it, a later day keeps the
//      profile Leaving and a past one ends the employment. Past and later
//      are Bangkok's days at any hour: on a server clock set to 05:00 in
//      Bangkok (still the day before in UTC) yesterday ends it too.
//   6. Cancel offboarding (started by mistake), refused in words and writing
//      nothing: not confirmed; another park group's admin; a manager on a
//      termination; a manager without the employee's branch; a stale
//      offboarding; an Onboard Again employment planned; a signed letter;
//      an offboarding recorded, or a last day passed, more than 30 days ago;
//      no offboarding at all. A manager cancels a resignation.
//   7. Cancel puts the profile back exactly: the employee row as before the
//      confirm, each property item's return date, the login; the checklist,
//      the unsigned letter (its signing link then finds nothing), the change
//      record and the offboarding gone, the coverage alert resolved, both
//      activity rows kept; the same action id answers once; a new confirm
//      then works.
//   8. A last day already past: the login out of My pay only, the platform's
//      roles named when it had taken them back. An offboarding confirmed
//      before the snapshot existed (the reported shape) goes back to a
//      working profile; one the night batch has ended is cancelled too, and
//      the answer says the removed shifts stay removed; a failure part way
//      changes nothing.
//
// Usage, from apps/oto-app, with DATABASE_URL naming a database whose otoapp
// schema the app's migrator has built (CI's OTO App job runs exactly this):
//   npx tsx tests/offboarding-confirm.check.ts
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("offboarding-confirm.check: DATABASE_URL is not set");
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 6 });
const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await pool.query<T>(text, params)).rows;
const countOf = async (text: string, params: unknown[]) => Number((await q<{ n: string }>(text, params))[0]!.n);

/** The app's own password format (`hashPassword` in server/auth.ts): scrypt, 64 bytes, then the salt. */
const hash = (password: string) => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(password, salt, 64).toString("hex")}.${salt}`;
};
const PASSWORD = "zz-test-password";
const run = randomBytes(3).toString("hex");
const DAY_MS = 86_400_000;
/** Bangkok's calendar day, as the offboarding route compares days. */
const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok" }).format(new Date());
const plus = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
/** 03:00 in Bangkok on a day, the night batch's hour, as an instant. */
const threeAmBangkok = (day: string) => new Date(Date.parse(`${day}T03:00:00+07:00`)).toISOString();

const NOT_CONFIRMED = "This page is out of date. Reload it, then review the offboarding and confirm it.";
const LAST_DAY_NOT_CONFIRMED = "This page is out of date. Reload it, then change the last working day again and confirm it.";
const TOO_OLD = "This offboarding is older than 30 days; use Onboard Again to keep them on.";
const EDIT_REFUSED = "Offboarding is changed from the Offboarding section, not here.";
const ACTION_ID_REUSED = "This confirmation was already used for something else. Reload the profile and try again.";

// ─── One park group, its people ──────────────────────────────────────────────

const TENANT = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [TENANT, `ZZ TEST s1091 ${run}`, `zz-s1091-${run}`]);
const BRANCH = randomUUID();
await q("insert into branches (id, tenant_id, name, address, timezone) values ($1, $2, $3, 'ZZ TEST', 'Asia/Bangkok')", [BRANCH, TENANT, `ZZ TEST s1091 ${run}`]);
const DEPARTMENT = randomUUID();
await q("insert into departments (id, tenant_id, name) values ($1, $2, $3)", [DEPARTMENT, TENANT, `ZZ TEST s1091 ${run}`]);

async function user(role: string, label: string, opts: { tenant?: string; platform?: boolean; branch?: string } = {}) {
  const id = randomUUID();
  const email = `zz-s1091-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, platform_user_id)
     values ($1, $2, $3, $4, $5, true, false, $6)`,
    [id, email, hash(PASSWORD), `ZZ TEST s1091 ${label} ${run}`, role, opts.platform ? randomUUID() : null],
  );
  // A manager reaches every branch unless one is named; staff reach their own.
  const allBranches = role !== "staff" && !opts.branch;
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, $3, $4)", [
    opts.tenant ?? TENANT, id, allBranches ? null : (opts.branch ?? BRANCH), allBranches ? "all_branches" : "selected_branches",
  ]);
  return { id, email };
}
const admin = await user("admin", "admin");
const manager = await user("manager", "manager");
// A manager of another branch of the same park group.
const BRANCH_ELSEWHERE = randomUUID();
await q("insert into branches (id, tenant_id, name, address, timezone) values ($1, $2, $3, 'ZZ TEST', 'Asia/Bangkok')", [BRANCH_ELSEWHERE, TENANT, `ZZ TEST s1091 elsewhere ${run}`]);
const managerElsewhere = await user("manager", "manager-elsewhere", { branch: BRANCH_ELSEWHERE });
const OTHER_TENANT = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [OTHER_TENANT, `ZZ TEST s1091 other ${run}`, `zz-s1091-other-${run}`]);
const otherAdmin = await user("admin", "other-admin", { tenant: OTHER_TENANT });

/** A profile with its own login (platform-linked) and one company property item to give back. */
async function person(label: string, opts: { returnBy?: string | null } = {}) {
  const login = await user("staff", label, { platform: true });
  const id = randomUUID();
  await q(
    `insert into employees (id, tenant_id, branch_id, user_id, full_name, nickname, email, status, employment_state, default_merge_data, primary_department_id)
     values ($1, $2, $3, $4, $5, $6, $7, 'active', 'ACTIVE', $8, $9)`,
    [id, TENANT, BRANCH, login.id, `ZZ TEST s1091 ${label} ${run}`, label, `zz-s1091-emp-${label}-${run}@example.com`,
      JSON.stringify({ positionTitle: "ZZ Receptionist" }), DEPARTMENT],
  );
  const asset = randomUUID();
  await q(
    `insert into employee_assets (id, employee_id, branch_id, asset_name_snapshot, quantity, assigned_by, return_required, expected_return_by)
     values ($1, $2, $3, 'ZZ TEST keys', 1, $4, true, $5)`,
    [asset, id, BRANCH, admin.id, opts.returnBy ?? null],
  );
  return { id, userId: login.id, email: login.email, asset };
}

// ─── A rota row, for shifts after a last day ─────────────────────────────────

const GROUP = randomUUID();
await q("insert into shift_groups (id, tenant_id, branch_id, name) values ($1, $2, $3, 'ZZ TEST')", [GROUP, TENANT, BRANCH]);
const WEEK = (() => {
  const d = new Date(`${today}T00:00:00Z`);
  return new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY_MS).toISOString().slice(0, 10);
})();
const PLAN = randomUUID();
await q("insert into schedule_week_plans (id, tenant_id, branch_id, week_start_date) values ($1, $2, $3, $4)", [PLAN, TENANT, BRANCH, WEEK]);
const ROW = randomUUID();
await q(
  `insert into schedule_shift_rows (id, tenant_id, branch_id, department_id, shift_group_id, week_plan_id, start_time, end_time)
   values ($1, $2, $3, $4, $5, $6, '09:00', '17:00')`,
  [ROW, TENANT, BRANCH, DEPARTMENT, GROUP, PLAN],
);
async function shift(employeeId: string, date: string): Promise<string> {
  const id = randomUUID();
  await q(
    `insert into schedule_assignments (id, tenant_id, week_plan_id, shift_row_id, shift_date, assignee_type, employee_id)
     values ($1, $2, $3, $4, $5, 'employee', $6)`,
    [id, TENANT, PLAN, ROW, date, employeeId],
  );
  return id;
}

// A directory key for the night batch, as script/directory-client.mjs issues them.
const JOBS_KEY = "odk_" + randomBytes(32).toString("base64url");
await q("insert into directory_clients (tenant_id, name, key_hash, scopes) values ($1, $2, $3, $4)", [
  TENANT, `ZZ TEST s1091 ${run}`, createHash("sha256").update(JOBS_KEY).digest("hex"), ["jobs:run"],
]);

/** Everything a start writes, for one person. */
const footprint = async (p: { id: string; userId: string; asset: string }) => ({
  employee: (await q("select status, employment_state, offboarding_type, end_reason, last_working_day, notice_date from employees where id = $1", [p.id]))[0],
  offboardings: await countOf("select count(*) as n from employee_offboarding where employee_id = $1", [p.id]),
  changes: await countOf("select count(*) as n from employee_changes where employee_id = $1", [p.id]),
  checklist: await countOf("select count(*) as n from offboarding_checklist where employee_id = $1", [p.id]),
  activity: await countOf("select count(*) as n from activity_log where employee_id = $1", [p.id]),
  // The coverage alert the start raises (the attention engine's own rule items come and go on its own runs).
  attention: await countOf("select count(*) as n from attention_items where employee_id = $1 and type = 'SHIFT_NEEDS_COVERAGE'", [p.id]),
  login: (await q("select is_active, access_mode from users where id = $1", [p.userId]))[0],
  assetDue: (await q<{ d: string | null }>("select to_char(expected_return_by, 'YYYY-MM-DD') as d from employee_assets where id = $1", [p.asset]))[0]!.d,
});

// ─── The server ──────────────────────────────────────────────────────────────

const children: ChildProcess[] = [];
async function serve(fakeNow?: string): Promise<string> {
  const tsx = join(APP_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsx, "tests/harness/serve-routes.ts"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      ...(fakeNow ? { HARNESS_FAKE_NOW: fakeNow } : {}),
      NODE_ENV: "test",
      APP_ENV: "dev",
      STORAGE_ENV_PREFIX: "zz-test",
      OBJECT_STORAGE: "local",
      OTOAPP_LEGACY_LOGIN: "true",
      LOG_LEVEL: "warn",
      TZ: "UTC",
      DEPLOY_ENV: "local",
      OTOAPP_JOBS: "platform",
      USE_AWS_REKOGNITION: "false",
      SESSION_SECRET: `zz-session-${run}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`harness did not start:\n${output}`)), 180_000);
    const read = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      const m = /HARNESS_PORT=(\d+)/.exec(output);
      if (m) {
        clearTimeout(timer);
        resolve(`http://127.0.0.1:${m[1]}`);
      }
    };
    child.stdout!.on("data", read);
    child.stderr!.on("data", read);
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`harness exited ${code}:\n${output}`));
    });
  });
}

interface Answer {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a JSON answer read field by field below
}
let ORIGIN = "";
async function call(method: string, path: string, cookie: string, body?: unknown, origin = ORIGIN): Promise<Answer> {
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), cookie },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON — kept as text for the message.
  }
  return { status: res.status, body: parsed };
}
const show = (a: Answer) => `${a.status} ${JSON.stringify(a.body)}`;
async function signIn(email: string, origin = ORIGIN): Promise<string> {
  const res = await fetch(`${origin}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: email, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `sign-in: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

/** The night batch for this park group, as the platform's runner asks for it, on the server named. */
async function reconcileAt(origin: string) {
  const res = await fetch(`${origin}/api/directory/jobs/reconcile/run`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${JOBS_KEY}` },
    body: JSON.stringify({ tenantId: TENANT }),
  });
  const body = await res.json() as { ok: boolean };
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true, JSON.stringify(body));
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void>) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

try {
  ORIGIN = await serve();
  const as = {
    admin: await signIn(admin.email), manager: await signIn(manager.email), other: await signIn(otherAdmin.email),
    elsewhere: await signIn(managerElsewhere.email),
  };
  const resignation = (lastWorkingDay: string, extra: Record<string, unknown> = {}) => ({
    offboardingType: "resignation", reasonCode: "personal_reasons", reasonText: "ZZ TEST reason", noticeDate: plus(-1), lastWorkingDay, ...extra,
  });
  const start = (employeeId: string, body: Record<string, unknown>, cookie = as.admin) =>
    call("POST", `/api/employees/${employeeId}/offboarding`, cookie, body);

  console.log("1. a start that is not confirmed writes nothing:");
  const viewer = await person("viewer", { returnBy: plus(40) });
  await check("no `confirmed` (an older screen's Continue): 400 in words; nothing written", async () => {
    const before = await footprint(viewer);
    for (const body of [resignation(plus(10)), resignation(plus(10), { confirmed: false }), { ...resignation(plus(10)), offboardingType: "termination", reasonCode: "misconduct" }]) {
      const res = await start(viewer.id, body);
      assert.deepEqual([res.status, res.body?.message], [400, NOT_CONFIRMED], show(res));
    }
    assert.deepEqual(await footprint(viewer), before);
  });

  console.log("2. Confirm offboarding:");
  const leaver = await person("leaver", { returnBy: plus(40) });
  const actionId = randomUUID();
  let first: Answer | null = null;
  await check("a confirmed resignation with a later last day: Leaving, still active, the login on, the profile as it was kept", async () => {
    first = await start(leaver.id, resignation(plus(10), { confirmed: true, actionId }));
    assert.equal(first.status, 201, show(first));
    const after = await footprint(leaver);
    assert.deepEqual(after.employee, {
      status: "active", employment_state: "LEAVING", offboarding_type: "RESIGNATION", end_reason: "ZZ TEST reason",
      last_working_day: (after.employee as { last_working_day: Date }).last_working_day, notice_date: (after.employee as { notice_date: Date }).notice_date,
    });
    assert.deepEqual([after.offboardings, after.changes, after.checklist, after.activity], [1, 1, 6, 2]);
    assert.deepEqual(after.login, { is_active: true, access_mode: "full" });
    assert.equal(after.assetDue, plus(10), "the property is due on the last working day");
    const [started] = await q<{ metadata_json: string }>(
      "select metadata_json from activity_log where employee_id = $1 and activity_type = 'offboarding_started'", [leaver.id]);
    const snapshot = JSON.parse(started!.metadata_json);
    const [change] = await q<{ id: string }>("select id from employee_changes where employee_id = $1", [leaver.id]);
    assert.equal(snapshot.offboardingId, first.body.id);
    assert.equal(snapshot.actionId, actionId);
    assert.deepEqual(snapshot.made, { changeId: change!.id, attentionItemId: null });
    assert.deepEqual(
      { ...snapshot.before, assets: snapshot.before.assets.map((a: { id: string; expectedReturnBy: string }) => [a.id, a.expectedReturnBy.slice(0, 10)]) },
      { status: "active", employmentState: "ACTIVE", offboardingType: null, endReason: null, lastWorkingDay: null, noticeDate: null,
        loginAccessMode: "full", assets: [[leaver.asset, plus(40)]] },
    );
    assert.equal(/salary|pay/i.test(JSON.stringify(snapshot.before)), false, "no pay field is kept");
  });
  await check("the same action id again: the same offboarding, nothing written twice", async () => {
    const before = await footprint(leaver);
    const again = await start(leaver.id, resignation(plus(10), { confirmed: true, actionId }));
    assert.deepEqual([again.status, again.body], [201, first!.body], show(again));
    assert.deepEqual(await footprint(leaver), before);
  });
  await check("another action id: 409, an offboarding already exists; the id on another body: refused", async () => {
    const other = await start(leaver.id, resignation(plus(10), { confirmed: true, actionId: randomUUID() }));
    assert.deepEqual([other.status, other.body?.message], [409, "Offboarding already exists for this employee"], show(other));
    const reused = await start(leaver.id, resignation(plus(12), { confirmed: true, actionId }));
    assert.deepEqual([reused.status, reused.body?.message], [409, ACTION_ID_REUSED], show(reused));
    const elsewhere = await start(viewer.id, resignation(plus(10), { confirmed: true, actionId }));
    assert.deepEqual([elsewhere.status, elsewhere.body?.message], [409, ACTION_ID_REUSED], show(elsewhere));
    assert.equal((await footprint(viewer)).offboardings, 0);
  });
  await check("two presses at once with one action id: one offboarding, one change record, six checklist items", async () => {
    const twice = await person("twice");
    const id = randomUUID();
    const [a, b] = await Promise.all([
      start(twice.id, resignation(plus(8), { confirmed: true, actionId: id })),
      start(twice.id, resignation(plus(8), { confirmed: true, actionId: id })),
    ]);
    assert.deepEqual([a.status, b.status], [201, 201], `${show(a)} / ${show(b)}`);
    assert.equal(a.body.id, b.body.id);
    const after = await footprint(twice);
    assert.deepEqual([after.offboardings, after.changes, after.checklist, after.activity], [1, 1, 6, 2]);
  });

  console.log("3. the dates are checked before anything is written:");
  await check("a last working day or a notice date that is no date: 400 in words, nothing written", async () => {
    const before = await footprint(viewer);
    const notADay = await start(viewer.id, resignation("2026-13-45", { confirmed: true }));
    assert.deepEqual([notADay.status, notADay.body?.message], [400, "The last working day is not a date."], show(notADay));
    const badNotice = await start(viewer.id, resignation(plus(5), { confirmed: true, noticeDate: "2026-02-30" }));
    assert.deepEqual([badNotice.status, badNotice.body?.message], [400, "The notice date is not a date."], show(badNotice));
    assert.deepEqual(await footprint(viewer), before);
  });
  await check("a notice date after the last working day (a termination for absence, recorded after the fact): accepted", async () => {
    const absent = await person("absent");
    const res = await start(absent.id, {
      offboardingType: "termination", reasonCode: "misconduct", noticeDate: today, lastWorkingDay: plus(-4), confirmed: true,
    });
    assert.equal(res.status, 201, show(res));
    const after = await footprint(absent);
    assert.deepEqual([after.employee!.status, after.employee!.employment_state, after.offboardings], ["terminated", "LEFT", 1]);
  });

  console.log("4. the general employee save:");
  await check("an admin cannot mark someone resigned there, or move a last day; values sent back unchanged still save", async () => {
    const before = await footprint(viewer);
    const resigned = await call("PATCH", `/api/employees/${viewer.id}`, as.admin, { status: "resigned" });
    assert.deepEqual([resigned.status, resigned.body?.message], [409, EDIT_REFUSED], show(resigned));
    const state = await call("PATCH", `/api/employees/${viewer.id}`, as.admin, { employmentState: "LEFT" });
    assert.deepEqual([state.status, state.body?.message], [409, EDIT_REFUSED], show(state));
    const moved = await call("PATCH", `/api/employees/${leaver.id}`, as.admin, { lastWorkingDay: plus(3) });
    assert.deepEqual([moved.status, moved.body?.message], [409, EDIT_REFUSED], show(moved));
    const cleared = await call("PATCH", `/api/employees/${leaver.id}`, as.admin, { lastWorkingDay: null, endReason: null });
    assert.deepEqual([cleared.status, cleared.body?.message], [409, EDIT_REFUSED], show(cleared));
    assert.deepEqual(await footprint(viewer), before);
    // What an older screen still sends: the whole form, the offboarding values as they are stored.
    const stored = (await call("GET", `/api/employees/${leaver.id}`, as.admin)).body;
    const same = await call("PATCH", `/api/employees/${leaver.id}`, as.admin, {
      nickname: "zz-renamed", status: stored.status, endReason: stored.endReason, lastWorkingDay: stored.lastWorkingDay,
    });
    assert.equal(same.status, 200, show(same));
    assert.equal(same.body.nickname, "zz-renamed");
    assert.equal((await footprint(leaver)).employee!.employment_state, "LEAVING");
  });
  await check("a manager's termination there is still the right's 403", async () => {
    const res = await call("PATCH", `/api/employees/${viewer.id}`, as.manager, { status: "terminated" });
    assert.equal(res.status, 403, show(res));
  });

  console.log("5. moving the last working day:");
  await check("any move without `confirmed` (an older page's save icon): 400, reload, nothing changed; with it, a later day keeps Leaving and a past one ends the employment", async () => {
    const shiftAfter = await shift(leaver.id, plus(14));
    const before = await footprint(leaver);
    for (const day of [plus(-1), plus(11), plus(30)]) {
      const refused = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: day });
      assert.deepEqual([refused.status, refused.body?.message], [400, LAST_DAY_NOT_CONFIRMED], show(refused));
      const unconfirmed = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: day, confirmed: false });
      assert.deepEqual([unconfirmed.status, unconfirmed.body?.message], [400, LAST_DAY_NOT_CONFIRMED], show(unconfirmed));
    }
    assert.deepEqual(await footprint(leaver), before);
    assert.equal(await countOf("select count(*) as n from schedule_assignments where id = $1", [shiftAfter]), 1, "no shift removed unconfirmed");
    const notes = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { notes: "ZZ TEST note" });
    assert.equal(notes.status, 200, `a note alone needs no confirming: ${show(notes)}`);
    const later = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: plus(11), confirmed: true });
    assert.equal(later.status, 200, show(later));
    const leaving = await footprint(leaver);
    assert.deepEqual([leaving.employee!.status, leaving.employee!.employment_state], ["active", "LEAVING"]);
    assert.equal(await countOf("select count(*) as n from schedule_assignments where id = $1", [shiftAfter]), 0, "the shift after the new day removed, confirmed");
    const ended = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: plus(-1), confirmed: true });
    assert.equal(ended.status, 200, show(ended));
    assert.deepEqual(
      [(await footprint(leaver)).employee!.status, (await footprint(leaver)).employee!.employment_state],
      ["resigned", "LEFT"],
    );
  });
  await check("at 05:00 in Bangkok (the day before on the server's UTC calendar) a move to yesterday ends the employment and leaves the profile Left; a move to that day keeps it Leaving", async () => {
    // 05:00 in Bangkok on the day after `today` is 22:00 UTC on `today`: the
    // server's own calendar still reads Bangkok's yesterday as today. The
    // state is read from Bangkok's day, as the status and the create read it.
    const dawnDay = plus(1);
    const dawn = await serve(`${dawnDay}T05:00:00+07:00`);
    const early = await person("early");
    const started = await start(early.id, resignation(plus(10), { confirmed: true }));
    assert.equal(started.status, 201, show(started));
    const cookie = await signIn(admin.email, dawn);
    const ended = await call("PATCH", `/api/employees/${early.id}/offboarding`, cookie, { lastWorkingDay: today, confirmed: true }, dawn);
    assert.equal(ended.status, 200, show(ended));
    const left = await footprint(early);
    assert.deepEqual([left.employee!.status, left.employee!.employment_state], ["resigned", "LEFT"]);
    const back = await call("PATCH", `/api/employees/${early.id}/offboarding`, cookie, { lastWorkingDay: dawnDay, confirmed: true }, dawn);
    assert.equal(back.status, 200, show(back));
    assert.equal((await footprint(early)).employee!.employment_state, "LEAVING");
  });
  await check("another park group's admin reaches none of it", async () => {
    const before = await footprint(viewer);
    const res = await start(viewer.id, resignation(plus(10), { confirmed: true }), as.other);
    assert.equal(res.status, 404, show(res));
    assert.deepEqual(await footprint(viewer), before);
  });

  // ─── Cancel offboarding (started by mistake) ──────────────────────────────

  const cancel = (employeeId: string, body: Record<string, unknown>, cookie = as.admin) =>
    call("POST", `/api/employees/${employeeId}/offboarding/cancel`, cookie, body);
  const cancelBody = (offboardingId: string, extra: Record<string, unknown> = {}) =>
    ({ confirmed: true, offboardingId, reason: "Started by mistake", ...extra });
  /** The employee row as it is, but for the columns any write moves. */
  const employeeRow = async (id: string) => {
    const [row] = await q("select * from employees where id = $1", [id]);
    const { updated_at: _at, updated_by: _by, version: _version, ...rest } = row as Record<string, unknown>;
    return rest;
  };
  /** Everything a cancel touches, for one person. */
  const cancelFootprint = async (p: { id: string; userId: string; asset: string }) => ({
    ...(await footprint(p)),
    row: await employeeRow(p.id),
    letters: await q("select id, status from employee_letters where employee_id = $1 order by created_at", [p.id]),
    openAlerts: await countOf("select count(*) as n from attention_items where employee_id = $1 and type = 'SHIFT_NEEDS_COVERAGE' and status = 'open'", [p.id]),
    cancelled: await countOf("select count(*) as n from activity_log where employee_id = $1 and activity_type = 'offboarding_cancelled'", [p.id]),
  });
  const confirmFor = async (p: { id: string }, body: Record<string, unknown>) => {
    const res = await start(p.id, { ...body, confirmed: true });
    assert.equal(res.status, 201, show(res));
    return res.body.id as string;
  };

  console.log("6. Cancel offboarding is refused in words, and writes nothing:");
  const kept = await person("kept", { returnBy: plus(30) });
  const keptOffboarding = await confirmFor(kept, { offboardingType: "termination", reasonCode: "misconduct", lastWorkingDay: plus(9) });
  await check("not confirmed, another park group, a manager on a termination, a manager of another branch, a stale offboarding, no reason, none at all: refused, nothing changed", async () => {
    const before = await cancelFootprint(kept);
    const unconfirmed = await cancel(kept.id, { offboardingId: keptOffboarding, reason: "Started by mistake" });
    assert.equal(unconfirmed.status, 400, show(unconfirmed));
    const foreign = await cancel(kept.id, cancelBody(keptOffboarding), as.other);
    assert.deepEqual([foreign.status, foreign.body?.message], [404, "Employee not found"], show(foreign));
    const byManager = await cancel(kept.id, cancelBody(keptOffboarding), as.manager);
    assert.equal(byManager.status, 403, show(byManager));
    const outOfBranch = await cancel(kept.id, cancelBody(keptOffboarding), as.elsewhere);
    assert.deepEqual([outOfBranch.status, outOfBranch.body?.message], [404, "Employee not found"], show(outOfBranch));
    const stale = await cancel(kept.id, cancelBody(randomUUID()));
    assert.deepEqual([stale.status, stale.body?.message], [409, "This offboarding has changed. Reload the profile."], show(stale));
    const noReason = await cancel(kept.id, cancelBody(keptOffboarding, { reason: "  " }));
    assert.equal(noReason.status, 400, show(noReason));
    const none = await cancel(viewer.id, cancelBody(randomUUID()));
    assert.deepEqual([none.status, none.body?.message], [404, "No offboarding to cancel."], show(none));
    assert.deepEqual(await cancelFootprint(kept), before);
  });
  await check("an Onboard Again employment planned: cancel that first", async () => {
    const before = await cancelFootprint(kept);
    const [plan] = await q<{ id: string }>(
      `insert into employee_engagements (tenant_id, employee_id, start_date, department_id, branch_id, offboarding_id, status, created_by)
       values ($1, $2, $3, $4, $5, $6, 'planned', $7) returning id`,
      [TENANT, kept.id, plus(20), DEPARTMENT, BRANCH, keptOffboarding, admin.id]);
    const refused = await cancel(kept.id, cancelBody(keptOffboarding));
    assert.deepEqual([refused.status, refused.body?.message], [409, "Cancel the planned Onboard Again employment first."], show(refused));
    await q("delete from employee_engagements where id = $1", [plan!.id]);
    assert.deepEqual(await cancelFootprint(kept), before);
  });
  await check("a signed termination letter: refused, Onboard Again keeps them on instead", async () => {
    const letter = await call("POST", `/api/employees/${kept.id}/letters`, as.admin, { letterType: "termination" });
    assert.equal(letter.status, 201, show(letter));
    await q("update employee_letters set status = 'signed', signed_at = now() where id = $1", [letter.body.id]);
    const before = await cancelFootprint(kept);
    const refused = await cancel(kept.id, cancelBody(keptOffboarding));
    assert.deepEqual(
      [refused.status, refused.body?.message],
      [409, "Termination letter already signed, so this offboarding can't be cancelled. Use Onboard Again to keep them on."],
      show(refused),
    );
    assert.deepEqual(await cancelFootprint(kept), before);
  });

  await check("a manager of another branch cannot cancel a resignation either: 404, nothing changed", async () => {
    const theirs = await person("not-their-branch", { returnBy: plus(30) });
    const offboarding = await confirmFor(theirs, resignation(plus(8)));
    const before = await cancelFootprint(theirs);
    const res = await cancel(theirs.id, cancelBody(offboarding), as.elsewhere);
    assert.deepEqual([res.status, res.body?.message], [404, "Employee not found"], show(res));
    assert.deepEqual(await cancelFootprint(theirs), before);
  });
  await check("recorded more than 30 days ago, or a last day more than 30 days past: refused in words, nothing changed; 30 days is still recent", async () => {
    const old = await person("long-ago", { returnBy: plus(30) });
    const offboarding = await confirmFor(old, resignation(plus(8)));
    // As if it had been recorded 31 days ago.
    await q("update employee_offboarding set created_at = created_at - interval '31 days' where id = $1", [offboarding]);
    const before = await cancelFootprint(old);
    const res = await cancel(old.id, cancelBody(offboarding));
    assert.deepEqual([res.status, res.body?.message], [409, TOO_OLD], show(res));
    assert.deepEqual(await cancelFootprint(old), before);
    const gone = await person("gone-long-ago");
    const departed = await confirmFor(gone, resignation(plus(-31), { noticeDate: plus(-40) }));
    const beforeGone = await cancelFootprint(gone);
    const refused = await cancel(gone.id, cancelBody(departed));
    assert.deepEqual([refused.status, refused.body?.message], [409, TOO_OLD], show(refused));
    assert.deepEqual(await cancelFootprint(gone), beforeGone);
    const edge = await person("thirty-days");
    const recent = await confirmFor(edge, resignation(plus(-30), { noticeDate: plus(-35) }));
    const ok = await cancel(edge.id, cancelBody(recent));
    assert.equal(ok.status, 200, show(ok));
  });

  console.log("7. Cancel puts the profile back:");
  const undo = await person("undo", { returnBy: plus(40) });
  const plainAsset = randomUUID();
  await q(
    `insert into employee_assets (id, employee_id, branch_id, asset_name_snapshot, quantity, assigned_by, return_required)
     values ($1, $2, $3, 'ZZ TEST card', 1, $4, true)`,
    [plainAsset, undo.id, BRANCH, admin.id],
  );
  await shift(undo.id, plus(12));
  const undoBefore = await employeeRow(undo.id);
  const undoOffboarding = await confirmFor(undo, resignation(plus(10)));
  const undoLetter = await call("POST", `/api/employees/${undo.id}/letters`, as.admin, { letterType: "resignation" });
  assert.equal(undoLetter.status, 201, show(undoLetter));
  const undoChange = (await q<{ id: string }>("select id from employee_changes where employee_id = $1", [undo.id]))[0]!.id;
  await check("the confirm made its offboarding: Leaving, a coverage alert for the shift after the last day, a letter to sign", async () => {
    const after = await cancelFootprint(undo);
    assert.equal((after.row as { employment_state: string }).employment_state, "LEAVING");
    assert.deepEqual([after.checklist, after.openAlerts, after.letters.length], [6, 1, 1]);
  });
  let undoAnswer: Answer | null = null;
  const cancelAction = randomUUID();
  await check("cancelled: the employee row exactly as before the confirm, the return dates back, the login untouched", async () => {
    undoAnswer = await cancel(undo.id, cancelBody(undoOffboarding, { actionId: cancelAction }));
    assert.equal(undoAnswer.status, 200, show(undoAnswer));
    assert.deepEqual(undoAnswer.body, {
      cancelled: true, status: "active", employmentState: "ACTIVE", loginLifted: false,
      platformRolesTakenBack: false, shiftsNotRestored: false, payrollExitRecorded: false,
    });
    assert.deepEqual(await employeeRow(undo.id), undoBefore);
    const dates = await q<{ id: string; d: string | null }>(
      "select id, to_char(expected_return_by, 'YYYY-MM-DD') as d from employee_assets where employee_id = $1", [undo.id]);
    assert.deepEqual(Object.fromEntries(dates.map((r) => [r.id, r.d])), { [undo.asset]: plus(40), [plainAsset]: null });
    assert.deepEqual((await footprint(undo)).login, { is_active: true, access_mode: "full" });
  });
  await check("what it made is gone: the checklist, the unsigned letter and its signing link, the change record, the offboarding; the alert resolved", async () => {
    const after = await cancelFootprint(undo);
    assert.deepEqual([after.checklist, after.offboardings, after.letters.length, after.openAlerts], [0, 0, 0, 0]);
    assert.equal(await countOf("select count(*) as n from employee_changes where id = $1", [undoChange]), 0);
    const signing = await fetch(`${ORIGIN}/api/letter-sign/${undoLetter.body.signingToken}`);
    assert.equal(signing.status, 404);
    const [resolved] = await q<{ status: string; resolved_by: string }>(
      "select status, resolved_by from attention_items where employee_id = $1 and type = 'SHIFT_NEEDS_COVERAGE'", [undo.id]);
    assert.deepEqual(resolved, { status: "resolved", resolved_by: admin.id });
    const read = await call("GET", `/api/employees/${undo.id}/offboarding`, as.admin);
    assert.deepEqual([read.status, read.body], [200, null], show(read));
    assert.equal(await countOf("select count(*) as n from schedule_assignments where employee_id = $1", [undo.id]), 1, "the shift stays");
  });
  await check("the activity log keeps both: the start, and the cancel with its reason and what it removed", async () => {
    const rows = await q<{ activity_type: string; summary_text: string; metadata_json: string | null; created_by: string }>(
      "select activity_type, summary_text, metadata_json, created_by from activity_log where employee_id = $1 order by created_at, activity_type", [undo.id]);
    const types = rows.map((r) => r.activity_type);
    assert.ok(types.includes("offboarding_started"), types.join());
    const cancelled = rows.filter((r) => r.activity_type === "offboarding_cancelled");
    assert.equal(cancelled.length, 1);
    assert.match(cancelled[0]!.summary_text, /offboarding was cancelled: Started by mistake$/);
    assert.equal(cancelled[0]!.created_by, admin.id);
    const meta = JSON.parse(cancelled[0]!.metadata_json!);
    assert.equal(meta.actionId, cancelAction);
    assert.equal(meta.offboarding.id, undoOffboarding);
    assert.equal(meta.snapshotUsed, true);
    assert.deepEqual(meta.removed.letterIds, [undoLetter.body.id]);
    assert.deepEqual(meta.removed.changeIds, [undoChange]);
    assert.equal(meta.removed.checklist, 6);
    assert.ok(rows.some((r) => r.activity_type === "employment_state_changed" && /from LEAVING to ACTIVE$/.test(r.summary_text)));
  });
  await check("the same action id again: the same answer, nothing written twice", async () => {
    const before = await cancelFootprint(undo);
    const again = await cancel(undo.id, cancelBody(undoOffboarding, { actionId: cancelAction }));
    assert.deepEqual([again.status, again.body], [200, undoAnswer!.body], show(again));
    assert.deepEqual(await cancelFootprint(undo), before);
  });
  await check("a manager (not an admin) cancels a resignation: 200, the profile as it was", async () => {
    const mine = await person("manager-cancel", { returnBy: plus(25) });
    const rowBefore = await employeeRow(mine.id);
    const offboarding = await confirmFor(mine, resignation(plus(7)));
    const res = await cancel(mine.id, cancelBody(offboarding), as.manager);
    assert.equal(res.status, 200, show(res));
    assert.deepEqual([res.body.status, res.body.employmentState], ["active", "ACTIVE"]);
    assert.deepEqual(await employeeRow(mine.id), rowBefore);
    const after = await cancelFootprint(mine);
    assert.deepEqual([after.offboardings, after.checklist, after.changes, after.assetDue, after.cancelled], [0, 0, 0, plus(25), 1]);
    const [row] = await q<{ created_by: string }>("select created_by from activity_log where employee_id = $1 and activity_type = 'offboarding_cancelled'", [mine.id]);
    assert.equal(row!.created_by, manager.id);
  });
  await check("a new offboarding can be confirmed after it", async () => {
    const again = await start(undo.id, resignation(plus(15), { confirmed: true }));
    assert.equal(again.status, 201, show(again));
  });

  console.log("8. what else a cancel meets:");
  await check("a last day already past: the login out of My pay only, and the answer names the roles the platform took back", async () => {
    const past = await person("past");
    const offboarding = await confirmFor(past, resignation(plus(-3), { noticeDate: plus(-10) }));
    assert.deepEqual((await footprint(past)).login, { is_active: true, access_mode: "pay_only" });
    // What the platform's consumer marks once it has had the restriction (the harness runs no transport).
    await q("update login_lifecycle_events set state = 'delivered', settled_at = now() where user_id = $1 and state = 'pending'", [past.userId]);
    const res = await cancel(past.id, cancelBody(offboarding));
    assert.equal(res.status, 200, show(res));
    assert.deepEqual([res.body.status, res.body.employmentState, res.body.loginLifted, res.body.platformRolesTakenBack], ["active", "ACTIVE", true, true]);
    assert.deepEqual((await footprint(past)).login, { is_active: true, access_mode: "full" });
  });
  await check("an offboarding confirmed before the snapshot existed (the reported shape): back to a working profile", async () => {
    const old = await person("old", { returnBy: plus(30) });
    await shift(old.id, plus(9));
    const offboarding = await confirmFor(old, resignation(plus(5)));
    await q("update activity_log set metadata_json = null where employee_id = $1 and activity_type = 'offboarding_started'", [old.id]);
    const res = await cancel(old.id, cancelBody(offboarding));
    assert.equal(res.status, 200, show(res));
    const after = await cancelFootprint(old);
    assert.deepEqual(after.employee, { status: "active", employment_state: "ACTIVE", offboarding_type: null, end_reason: null, last_working_day: null, notice_date: null });
    assert.deepEqual([after.offboardings, after.changes, after.checklist, after.openAlerts], [0, 0, 0, 0]);
    assert.equal(after.assetDue, null, "without a snapshot the date the offboarding set is cleared");
    const [meta] = await q<{ metadata_json: string }>("select metadata_json from activity_log where employee_id = $1 and activity_type = 'offboarding_cancelled'", [old.id]);
    assert.equal(JSON.parse(meta!.metadata_json).snapshotUsed, false);
  });
  await check("after the night batch has ended the employment: cancelled, and the answer says the removed shifts stay removed", async () => {
    const ended = await person("ended");
    const later = await shift(ended.id, plus(4));
    const offboarding = await confirmFor(ended, resignation(plus(1)));
    await reconcileAt(await serve(threeAmBangkok(plus(2))));
    const night = await footprint(ended);
    assert.deepEqual([night.employee!.status, night.employee!.employment_state, night.login], ["resigned", "LEFT", { is_active: true, access_mode: "pay_only" }]);
    assert.equal(await countOf("select count(*) as n from schedule_assignments where id = $1", [later]), 0, "the night batch removed the shift");
    const res = await cancel(ended.id, cancelBody(offboarding));
    assert.equal(res.status, 200, show(res));
    assert.deepEqual([res.body.status, res.body.employmentState, res.body.shiftsNotRestored, res.body.loginLifted], ["active", "ACTIVE", true, true]);
    const [state] = await q<{ summary_text: string }>(
      "select summary_text from activity_log where employee_id = $1 and activity_type = 'employment_state_changed' order by created_at desc limit 1", [ended.id]);
    assert.match(state!.summary_text, /from LEFT to ACTIVE$/);
  });
  await check("a failure part way (at the offboarding row's delete) changes nothing; the same request then cancels", async () => {
    const failing = await person("failing", { returnBy: plus(30) });
    const offboarding = await confirmFor(failing, resignation(plus(6)));
    const before = await cancelFootprint(failing);
    await q("create or replace function zz_s1091_inject() returns trigger language plpgsql as $$ begin raise exception 'zz injected failure (SCRUM-1091)'; end $$");
    await q(`create trigger zz_s1091_inject before delete on employee_offboarding for each row when (old.employee_id = '${failing.id}') execute function zz_s1091_inject()`);
    try {
      const failed = await cancel(failing.id, cancelBody(offboarding));
      assert.equal(failed.status, 500, show(failed));
    } finally {
      await q("drop trigger if exists zz_s1091_inject on employee_offboarding");
    }
    assert.deepEqual(await cancelFootprint(failing), before);
    const ok = await cancel(failing.id, cancelBody(offboarding));
    assert.equal(ok.status, 200, show(ok));
    assert.equal((await footprint(failing)).offboardings, 0);
  });

  console.log(`offboarding-confirm.check: ${checks} checks passed`);
} catch (err) {
  console.error("offboarding-confirm.check FAILED:", err);
  process.exitCode = 1;
} finally {
  for (const child of children) {
    if (process.platform === "win32" && child.pid) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill();
  }
  await pool.end();
}
process.exit(process.exitCode ?? 0);
