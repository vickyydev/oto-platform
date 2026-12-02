// seed: its own: two park groups of ZZ TEST rows, made here. Not a Playwright file. Boots
// the app's real routes (tests/harness/serve-routes.ts) and needs a database whose otoapp
// schema the app's migrator has built.
//
// SCRUM-1094 (BEO redesign story B, B7; BUILD_PLAN.md 4.1, R9): the per-park switch that opens
// a party's BEO as the record instead of today's side sheet, through the real routes.
//
//   - off by default: with no row every person of the park group reads no park on;
//   - only an administrator switches it (global admin, operator admin, admin): a manager and
//     staff are refused 403 and nothing is stored;
//   - a park is switched on and off on its own: the other parks keep their switch; every
//     signed-in person of the park group reads the same parks;
//   - a park of another park group, or one that does not exist, is "not found" and nothing
//     changes; a body that is not { branchId, on } is refused 400 in words;
//   - each park group keeps its own row: another park group reads none of the first's parks,
//     and its own switch never touches the first's row; a stored list that names a park of
//     another park group never answers it;
//   - two administrators switching two parks at the same moment are both kept.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-record-view-db.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { RECORD_VIEW_PARK_NOT_FOUND } from "../shared/beoRecordView";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-record-view-db.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};
const EXPECTED_CHECKS = 7;

// ─── Rows ──────────────────────────────────────────────────────────────────────

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
const q = async <T extends pg.QueryResultRow = Record<string, any>>(text: string, params: unknown[] = []) => // eslint-disable-line @typescript-eslint/no-explicit-any -- a check reads whatever the row holds
  (await pool.query<T>(text, params)).rows;
const PASSWORD = "zz-test-password";
const run = randomBytes(3).toString("hex");
const tenant = randomUUID();
const otherTenant = randomUUID();
const parkA = randomUUID();
const parkB = randomUUID();
const otherPark = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3), ($4, $5, $6)", [tenant, `ZZ TEST 1094 ${run}`, `zz-1094-${run}`, otherTenant, `ZZ TEST 1094 other ${run}`, `zz-1094-o-${run}`]);
await q(
  "insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4), ($5, $2, $6, 'ZZ TEST', $7), ($8, $9, $10, 'ZZ TEST', $11)",
  [parkA, tenant, `ZZ TEST 1094 park A ${run}`, randomUUID(), parkB, `ZZ TEST 1094 park B ${run}`, randomUUID(), otherPark, otherTenant, `ZZ TEST 1094 other park ${run}`, randomUUID()],
);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
async function person(label: string, role: string, ownTenant: string) {
  const id = randomUUID();
  const email = `zz-1094-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, $4, $5, true, false, true)`,
    [id, email, passwordHash(), `ZZ TEST 1094 ${label}`, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [ownTenant, id]);
  return { id, email };
}
const admin = await person("admin", "admin", tenant);
const secondAdmin = await person("admin2", "admin", tenant);
const manager = await person("manager", "manager", tenant);
const staff = await person("staff", "staff", tenant);
const otherAdmin = await person("other", "admin", otherTenant);
const storedRows = async (owner: string) => q("select value from settings where tenant_id = $1 and key = 'beo_record_view'", [owner]);

// ─── The app ───────────────────────────────────────────────────────────────────

const children: ChildProcess[] = [];
async function serve(): Promise<string> {
  const tsx = join(APP_DIR, "node_modules", "tsx", "dist", "cli.mjs");
  const child = spawn(process.execPath, [tsx, "tests/harness/serve-routes.ts"], {
    cwd: APP_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      APP_ENV: "dev",
      DEPLOY_ENV: "local",
      OTOAPP_JOBS: "inprocess",
      STORAGE_ENV_PREFIX: "zz-test",
      OBJECT_STORAGE: "local",
      LOG_LEVEL: "warn",
      TZ: "UTC",
      USE_AWS_REKOGNITION: "false",
      OTOAPP_LEGACY_LOGIN: "true",
      SESSION_SECRET: randomBytes(24).toString("hex"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  return new Promise((resolve, reject) => {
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

type Call = (method: string, path: string, payload?: unknown) => Promise<{ status: number; body: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a check reads whatever came back

try {
  const origin = await serve();
  async function signedIn(email: string): Promise<Call> {
    const login = await fetch(`${origin}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: email, password: PASSWORD }) });
    assert.equal(login.status, 200, `sign-in ${email}: ${login.status}`);
    const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    return async (method, path, payload) => {
      const res = await fetch(`${origin}${path}`, { method, headers: { "content-type": "application/json", cookie }, body: method === "GET" ? undefined : JSON.stringify(payload ?? {}) });
      const text = await res.text();
      let body: any = text; // eslint-disable-line @typescript-eslint/no-explicit-any -- a check reads whatever came back
      try {
        body = JSON.parse(text);
      } catch {
        /* text */
      }
      return { status: res.status, body };
    };
  }
  const adminCall = await signedIn(admin.email);
  const secondAdminCall = await signedIn(secondAdmin.email);
  const managerCall = await signedIn(manager.email);
  const staffCall = await signedIn(staff.email);
  const otherCall = await signedIn(otherAdmin.email);
  const parksOf = async (who: Call) => {
    const read = await who("GET", "/api/beo/record-view");
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body.parks as string[];
  };
  const put = (who: Call, branchId: string, on: unknown) => who("PUT", "/api/beo/record-view", { branchId, on });

  await check("off by default: with no row every person of the park group reads no park on", async () => {
    for (const who of [adminCall, managerCall, staffCall, otherCall]) assert.deepEqual(await parksOf(who), []);
    assert.deepEqual(await storedRows(tenant), []);
  });

  await check("only an administrator switches it: a manager and staff are refused 403, and nothing is stored", async () => {
    for (const who of [managerCall, staffCall]) {
      const res = await put(who, parkA, true);
      assert.equal(res.status, 403, JSON.stringify(res.body));
    }
    assert.deepEqual(await storedRows(tenant), []);
    assert.deepEqual(await parksOf(managerCall), []);
  });

  await check("a park switched on and off on its own; the other park keeps its switch; everyone of the park group reads the same", async () => {
    const on = await put(adminCall, parkA, true);
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.deepEqual(on.body, { parks: [parkA] });
    for (const who of [adminCall, managerCall, staffCall]) assert.deepEqual(await parksOf(who), [parkA]);
    assert.deepEqual((await put(adminCall, parkB, true)).body, { parks: [parkA, parkB] });
    assert.deepEqual((await put(adminCall, parkB, true)).body, { parks: [parkA, parkB] }, "on again: no change");
    assert.deepEqual((await put(adminCall, parkA, false)).body, { parks: [parkB] });
    assert.deepEqual(await parksOf(staffCall), [parkB]);
    const rows = await storedRows(tenant);
    assert.equal(rows.length, 1, "one row for the park group");
    assert.deepEqual(JSON.parse(rows[0]!.value), { parks: [parkB] });
  });

  await check("a park of another park group or one that does not exist is not found; a body that is not { branchId, on } is refused in words", async () => {
    for (const branchId of [otherPark, randomUUID()]) {
      const res = await put(adminCall, branchId, true);
      assert.equal(res.status, 404, JSON.stringify(res.body));
      assert.equal(res.body.error, RECORD_VIEW_PARK_NOT_FOUND);
    }
    for (const body of [{ branchId: parkA }, { branchId: parkA, on: "yes" }, { on: true }, { branchId: parkA, on: true, tenantId: otherTenant }, { branchId: "", on: true }]) {
      const res = await adminCall("PUT", "/api/beo/record-view", body);
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${res.status}`);
      assert.match(res.body.error, /^The BEO record switch was not saved/);
    }
    assert.deepEqual(await parksOf(adminCall), [parkB], "nothing changed");
  });

  await check("each park group keeps its own row: another reads none of the first's parks, and its switch never touches the first's row", async () => {
    assert.deepEqual(await parksOf(otherCall), []);
    assert.deepEqual((await put(otherCall, otherPark, true)).body, { parks: [otherPark] });
    assert.deepEqual(await parksOf(otherCall), [otherPark]);
    assert.deepEqual(await parksOf(adminCall), [parkB], "the first park group's switch as it was");
    assert.deepEqual(JSON.parse((await storedRows(tenant))[0]!.value), { parks: [parkB] });
    assert.equal((await put(otherCall, parkB, false)).status, 404, "another park group's park is not found");
    assert.deepEqual(await parksOf(adminCall), [parkB]);
  });

  await check("a stored list naming another park group's park, or one that no longer exists, never answers it", async () => {
    await q("update settings set value = $2 where tenant_id = $1 and key = 'beo_record_view'", [tenant, JSON.stringify({ parks: [otherPark, parkB, randomUUID()] })]);
    assert.deepEqual(await parksOf(staffCall), [parkB]);
    // The next switch keeps the list readable and answers only the park group's own parks.
    assert.deepEqual((await put(adminCall, parkA, true)).body, { parks: [parkB, parkA] });
  });

  await check("two administrators switching two parks at the same moment are both kept", async () => {
    assert.deepEqual((await put(adminCall, parkA, false)).body, { parks: [parkB] });
    assert.deepEqual((await put(adminCall, parkB, false)).body, { parks: [] });
    for (let round = 0; round < 5; round++) {
      const [a, b] = await Promise.all([put(adminCall, parkA, true), put(secondAdminCall, parkB, true)]);
      assert.equal(a.status, 200);
      assert.equal(b.status, 200);
      assert.deepEqual([...(await parksOf(managerCall))].sort(), [parkA, parkB].sort(), `round ${round}: both kept`);
      await Promise.all([put(adminCall, parkA, false), put(secondAdminCall, parkB, false)]);
      assert.deepEqual(await parksOf(managerCall), [], `round ${round}: both off`);
    }
  });

  console.log(`beo-record-view-db.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
