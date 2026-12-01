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
//   3. A last working day that is no date, and a notice date after the last
//      working day, are refused and write nothing.
//   4. The general employee save cannot mark someone resigned or terminated,
//      or move their last day; values sent back unchanged still save; a
//      manager's termination there is still the right's 403.
//   5. Moving the last working day to today or earlier (the employment ends
//      now) needs `confirmed: true`.
//
// Usage, from apps/oto-app, with DATABASE_URL naming a database whose otoapp
// schema the app's migrator has built (CI's OTO App job runs exactly this):
//   npx tsx tests/offboarding-confirm.check.ts
import assert from "node:assert/strict";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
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

const NOT_CONFIRMED = "Review the details and press Confirm offboarding.";
const END_NOW_NOT_CONFIRMED = "Ending the employment now needs confirming.";
const EDIT_REFUSED = "Offboarding is changed from the Offboarding section, not here.";
const ACTION_ID_REUSED = "This confirmation was already used for something else. Reload the profile and try again.";

// ─── One park group, its people ──────────────────────────────────────────────

const TENANT = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [TENANT, `ZZ TEST s1091 ${run}`, `zz-s1091-${run}`]);
const BRANCH = randomUUID();
await q("insert into branches (id, tenant_id, name, address, timezone) values ($1, $2, $3, 'ZZ TEST', 'Asia/Bangkok')", [BRANCH, TENANT, `ZZ TEST s1091 ${run}`]);
const DEPARTMENT = randomUUID();
await q("insert into departments (id, tenant_id, name) values ($1, $2, $3)", [DEPARTMENT, TENANT, `ZZ TEST s1091 ${run}`]);

async function user(role: string, label: string, opts: { tenant?: string; platform?: boolean } = {}) {
  const id = randomUUID();
  const email = `zz-s1091-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, platform_user_id)
     values ($1, $2, $3, $4, $5, true, false, $6)`,
    [id, email, hash(PASSWORD), `ZZ TEST s1091 ${label} ${run}`, role, opts.platform ? randomUUID() : null],
  );
  const managerial = role !== "staff";
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, $3, $4)", [
    opts.tenant ?? TENANT, id, managerial ? null : BRANCH, managerial ? "all_branches" : "selected_branches",
  ]);
  return { id, email };
}
const admin = await user("admin", "admin");
const manager = await user("manager", "manager");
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
async function serve(): Promise<string> {
  const tsx = join(APP_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsx, "tests/harness/serve-routes.ts"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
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
async function call(method: string, path: string, cookie: string, body?: unknown): Promise<Answer> {
  const res = await fetch(`${ORIGIN}${path}`, {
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
async function signIn(email: string): Promise<string> {
  const res = await fetch(`${ORIGIN}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: email, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `sign-in: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void>) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

try {
  ORIGIN = await serve();
  const as = { admin: await signIn(admin.email), manager: await signIn(manager.email), other: await signIn(otherAdmin.email) };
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
  await check("a last working day that is no date, or a notice date after it: 400 in words, nothing written", async () => {
    const before = await footprint(viewer);
    const notADay = await start(viewer.id, resignation("2026-13-45", { confirmed: true }));
    assert.deepEqual([notADay.status, notADay.body?.message], [400, "The last working day is not a date."], show(notADay));
    const late = await start(viewer.id, resignation(plus(5), { confirmed: true, noticeDate: plus(6) }));
    assert.deepEqual([late.status, late.body?.message], [400, "The notice date can't be after the last working day."], show(late));
    assert.deepEqual(await footprint(viewer), before);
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

  console.log("5. moving the last working day so the employment ends now:");
  await check("to a day already past: 400 without `confirmed`, nothing changed; with it, the employment ends", async () => {
    const before = await footprint(leaver);
    const refused = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: plus(-1) });
    assert.deepEqual([refused.status, refused.body?.message], [400, END_NOW_NOT_CONFIRMED], show(refused));
    assert.deepEqual(await footprint(leaver), before);
    const later = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: plus(11) });
    assert.equal(later.status, 200, `a later day needs no confirming: ${show(later)}`);
    const ended = await call("PATCH", `/api/employees/${leaver.id}/offboarding`, as.admin, { lastWorkingDay: plus(-1), confirmed: true });
    assert.equal(ended.status, 200, show(ended));
    assert.deepEqual(
      [(await footprint(leaver)).employee!.status, (await footprint(leaver)).employee!.employment_state],
      ["resigned", "LEFT"],
    );
  });
  await check("another park group's admin reaches none of it", async () => {
    const before = await footprint(viewer);
    const res = await start(viewer.id, resignation(plus(10), { confirmed: true }), as.other);
    assert.equal(res.status, 404, show(res));
    assert.deepEqual(await footprint(viewer), before);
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
