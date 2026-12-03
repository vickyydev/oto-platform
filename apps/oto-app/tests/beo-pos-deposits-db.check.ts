// seed: its own: two park groups of ZZ TEST rows, made here. Not a Playwright file. Boots
// the app's real routes (tests/harness/serve-routes.ts) and needs a database whose otoapp
// schema the app's migrator has built.
//
// SCRUM-1137: the per-park setting "The POS takes deposits here" (shared/beoPosDeposits.ts),
// through the real routes, stored and changed as the BEO record switch is.
//
//   - off by default, for every park: with no row every person of the park group reads no
//     park on, and the BEO record switch's row is not this one;
//   - only an administrator changes it (global admin, operator admin, admin): a manager and
//     staff are refused 403, nothing is stored and nothing is recorded;
//   - a park is turned on and off on its own; every signed-in person of the park group reads
//     the same parks;
//   - every change is one Activity Logbook row (`beo_pos_deposits_switched`) naming the park,
//     the state and who changed it, in the park group's own book; a PUT that changes nothing
//     records nothing;
//   - a park of another park group, or one that does not exist, is "not found" and nothing
//     changes; a body that is not { branchId, on } is refused 400 in words;
//   - each park group keeps its own row; a stored list naming another park group's park never
//     answers it;
//   - the general settings form (POST /api/settings) never changes it, an administrator's
//     neither: refused in words, nothing stored, nothing recorded, the form's other keys unsaved.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-pos-deposits-db.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { BEO_POS_DEPOSITS_KEY, POS_DEPOSITS_OWN_SWITCH, POS_DEPOSITS_PARK_NOT_FOUND } from "../shared/beoPosDeposits";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-pos-deposits-db.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};
const EXPECTED_CHECKS = 8;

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
await q("insert into tenants (id, name, slug) values ($1, $2, $3), ($4, $5, $6)", [tenant, `ZZ TEST 1137 ${run}`, `zz-1137-${run}`, otherTenant, `ZZ TEST 1137 other ${run}`, `zz-1137-o-${run}`]);
await q(
  "insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4), ($5, $2, $6, 'ZZ TEST', $7), ($8, $9, $10, 'ZZ TEST', $11)",
  [parkA, tenant, `ZZ TEST 1137 park A ${run}`, randomUUID(), parkB, `ZZ TEST 1137 park B ${run}`, randomUUID(), otherPark, otherTenant, `ZZ TEST 1137 other park ${run}`, randomUUID()],
);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
async function person(label: string, role: string, ownTenant: string) {
  const id = randomUUID();
  const email = `zz-1137-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, $4, $5, true, false, true)`,
    [id, email, passwordHash(), `ZZ TEST 1137 ${label}`, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [ownTenant, id]);
  return { id, email };
}
const admin = await person("admin", "admin", tenant);
const manager = await person("manager", "manager", tenant);
const staff = await person("staff", "staff", tenant);
const otherAdmin = await person("other", "admin", otherTenant);
const storedRows = async (owner: string) => q("select value from settings where tenant_id = $1 and key = $2", [owner, BEO_POS_DEPOSITS_KEY]);
const logRows = async (owner: string) =>
  q<{ branch_id: string | null; summary_text: string; metadata_json: string | null; created_by: string | null }>(
    "select branch_id, summary_text, metadata_json, created_by from activity_log where tenant_id = $1 and activity_type = 'beo_pos_deposits_switched' order by created_at, id",
    [owner],
  );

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
  const managerCall = await signedIn(manager.email);
  const staffCall = await signedIn(staff.email);
  const otherCall = await signedIn(otherAdmin.email);
  const parksOf = async (who: Call) => {
    const read = await who("GET", "/api/beo/pos-deposits");
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body.parks as string[];
  };
  const put = (who: Call, branchId: string, on: unknown) => who("PUT", "/api/beo/pos-deposits", { branchId, on });

  await check("off by default for every park: with no row every person of the park group reads no park on; the BEO record switch is another row", async () => {
    for (const who of [adminCall, managerCall, staffCall, otherCall]) assert.deepEqual(await parksOf(who), []);
    assert.deepEqual(await storedRows(tenant), []);
    // Turning the BEO record on at a park does not turn this on.
    assert.equal((await adminCall("PUT", "/api/beo/record-view", { branchId: parkA, on: true })).status, 200);
    assert.deepEqual(await parksOf(managerCall), []);
    assert.equal((await adminCall("PUT", "/api/beo/record-view", { branchId: parkA, on: false })).status, 200);
  });

  await check("only an administrator changes it: a manager and staff are refused 403; nothing is stored or recorded", async () => {
    for (const who of [managerCall, staffCall]) {
      const res = await put(who, parkA, true);
      assert.equal(res.status, 403, JSON.stringify(res.body));
    }
    assert.deepEqual(await storedRows(tenant), []);
    assert.deepEqual(await logRows(tenant), []);
    assert.deepEqual(await parksOf(managerCall), []);
  });

  await check("a park turned on and off on its own; the other park keeps its state; everyone of the park group reads the same", async () => {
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

  await check("every change is one Activity Logbook row naming the park, the state and who; a PUT that changes nothing records nothing", async () => {
    const rows = await logRows(tenant);
    // parkA on, parkB on, (parkB on again: nothing), parkA off.
    assert.deepEqual(
      rows.map((r) => [r.branch_id, r.summary_text, JSON.parse(r.metadata_json ?? "{}"), r.created_by]),
      [
        [parkA, `The POS takes deposits here: turned on at ZZ TEST 1137 park A ${run}`, { setting: BEO_POS_DEPOSITS_KEY, branchId: parkA, on: true, was: false }, admin.id],
        [parkB, `The POS takes deposits here: turned on at ZZ TEST 1137 park B ${run}`, { setting: BEO_POS_DEPOSITS_KEY, branchId: parkB, on: true, was: false }, admin.id],
        [parkA, `The POS takes deposits here: turned off at ZZ TEST 1137 park A ${run}`, { setting: BEO_POS_DEPOSITS_KEY, branchId: parkA, on: false, was: true }, admin.id],
      ],
    );
    assert.deepEqual((await put(adminCall, parkA, false)).body, { parks: [parkB] }, "off again: no change");
    assert.equal((await logRows(tenant)).length, 3, "nothing recorded for no change");
    // The park group's Activity Logbook lists it.
    const book = await adminCall("GET", "/api/activity-logs?types=beo_pos_deposits_switched&limit=10");
    assert.equal(book.status, 200, JSON.stringify(book.body));
    const listed = (Array.isArray(book.body) ? book.body : book.body.logs ?? book.body.items ?? []) as Array<{ activityType?: string }>;
    assert.ok(listed.some((r) => r.activityType === "beo_pos_deposits_switched"), JSON.stringify(book.body).slice(0, 400));
  });

  await check("a park of another park group or one that does not exist is not found; a body that is not { branchId, on } is refused in words", async () => {
    for (const branchId of [otherPark, randomUUID()]) {
      const res = await put(adminCall, branchId, true);
      assert.equal(res.status, 404, JSON.stringify(res.body));
      assert.equal(res.body.error, POS_DEPOSITS_PARK_NOT_FOUND);
    }
    for (const body of [{ branchId: parkA }, { branchId: parkA, on: "yes" }, { on: true }, { branchId: parkA, on: true, tenantId: otherTenant }, { branchId: "", on: true }]) {
      const res = await adminCall("PUT", "/api/beo/pos-deposits", body);
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${res.status}`);
      assert.match(res.body.error, /^The setting was not saved/);
    }
    assert.deepEqual(await parksOf(adminCall), [parkB], "nothing changed");
    assert.equal((await logRows(tenant)).length, 3);
  });

  await check("each park group keeps its own row: another reads none of the first's parks, and its change never touches the first's row", async () => {
    assert.deepEqual(await parksOf(otherCall), []);
    assert.deepEqual((await put(otherCall, otherPark, true)).body, { parks: [otherPark] });
    assert.deepEqual(await parksOf(otherCall), [otherPark]);
    assert.deepEqual(await parksOf(adminCall), [parkB], "the first park group's setting as it was");
    assert.equal((await put(otherCall, parkB, false)).status, 404, "another park group's park is not found");
    assert.deepEqual(await parksOf(adminCall), [parkB]);
    assert.equal((await logRows(otherTenant)).length, 1, "recorded in its own park group's book");
  });

  await check("a stored list naming another park group's park, or one that no longer exists, never answers it", async () => {
    await q("update settings set value = $3 where tenant_id = $1 and key = $2", [tenant, BEO_POS_DEPOSITS_KEY, JSON.stringify({ parks: [otherPark, parkB, randomUUID()] })]);
    assert.deepEqual(await parksOf(staffCall), [parkB]);
    assert.deepEqual((await put(adminCall, parkA, true)).body, { parks: [parkB, parkA] });
    assert.deepEqual((await put(adminCall, parkA, false)).body, { parks: [parkB] });
    assert.deepEqual((await put(adminCall, parkB, false)).body, { parks: [] });
  });

  await check("the general settings form never changes it, an administrator's neither: refused in words; nothing stored, nothing recorded, the form's other keys unsaved", async () => {
    const stored = await storedRows(tenant);
    const logged = (await logRows(tenant)).length;
    const otherKey = `zz_test_1137_${run}`;
    const res = await adminCall("POST", "/api/settings", [
      { key: otherKey, value: "ZZ TEST" },
      { key: BEO_POS_DEPOSITS_KEY, value: JSON.stringify({ parks: [parkA, parkB] }) },
    ]);
    assert.equal(res.status, 400, JSON.stringify(res.body));
    assert.equal(res.body.message, POS_DEPOSITS_OWN_SWITCH);
    assert.deepEqual(await storedRows(tenant), stored);
    assert.deepEqual(await parksOf(managerCall), []);
    assert.equal((await logRows(tenant)).length, logged);
    assert.deepEqual(await q("select 1 from settings where tenant_id = $1 and key = $2", [tenant, otherKey]), []);
  });

  console.log(`beo-pos-deposits-db.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
