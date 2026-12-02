// seed: its own: two park groups of ZZ TEST rows, made here. Not a Playwright file. Boots
// the app's real routes (tests/harness/serve-routes.ts) and a stand-in platform, and needs
// a database whose otoapp schema the app's migrator has built (0064 included).
//
// SCRUM-1096 (BEO redesign story D, its server part D1 to D3; BUILD_PLAN.md 2.2, 2.8, 2.9):
// the programme as one list and the Programme window's one Save, through the real routes.
//
//   - GET /beo/programme answers the one list with the Programme part's version (the one
//     GET /beo answers); anyone who may see the party reads it, another park group gets 404;
//   - PUT /beo/programme, the happy path: an activity added with its people and the outside
//     company, words on a row the BEO makes; stored in one transaction with one
//     beo_programme_changed record (counts and field names, never words or names);
//   - the version refusal: a second window on the old version is refused "Changed by <the
//     first window's author> at <park time>", and nothing of it is written;
//   - a row sent twice with the same device id is stored once: the same Save sent again is
//     answered as saved with nothing written and no second record; the same id twice in one
//     body is one activity;
//   - bodies it refuses in words (a field it does not save, an id that is no record's, a new
//     activity with no time, words on a row the party does not have, a row the BEO makes
//     "removed", a new time with no Food & Drinks version, another party's activity), and
//     nothing is written; roles it refuses (staff 403, another park group 404);
//   - the same-moment guard: "Birthday cake", "เค้กวันเกิด", "Торт" at the cake's minute are
//     refused BEO_PROGRAMME_SAME_MOMENT naming the Cake moment, kept with keepAsActivity; an
//     activity named like another at its minute is refused BEO_PROGRAMME_ALREADY_IN_PLAN;
//   - a new time of a row the BEO makes is a new time of its field (the bar's), with the Food &
//     Drinks version, recorded for both parts; the start is refused (it is Event's);
//   - older typed rows removed; an activity changed and removed;
//   - hide and show one row, each recorded, the stored row's tick kept;
//   - a party stored the old way: a stored tick and a hidden row under a serving time's key of
//     before ("kids_food::13:00") are found, a Day-of page's tick by the old key still lands,
//     and the next Save moves both to the stable key with the tick.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-programme-routes.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { noQuoteAnswer } from "./fixtures/till-billing";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-programme-routes.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── The stand-in platform: the party's billing read, nothing paid ──────────────

const platform = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const read = /^\/otoapp\/parties\/([^/?]+)\/billing(?:\?.*)?$/.exec(req.url ?? "");
    if (req.method === "GET" && read) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...noQuoteAnswer(read[1]!), beoLines: [] }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "NOT_FOUND", message: "ZZ TEST" } }));
  });
});
await new Promise<void>((resolve) => platform.listen(0, "127.0.0.1", resolve));
const PLATFORM_API_URL = `http://127.0.0.1:${(platform.address() as AddressInfo).port}`;

// ─── Rows ──────────────────────────────────────────────────────────────────────

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
const q = async <T extends pg.QueryResultRow = Record<string, any>>(text: string, params: unknown[] = []) => // eslint-disable-line @typescript-eslint/no-explicit-any -- a check reads whatever the row holds
  (await pool.query<T>(text, params)).rows;
const PASSWORD = "zz-test-password";
const run = randomBytes(3).toString("hex");
const tenant = randomUUID();
const otherTenant = randomUUID();
const branch = randomUUID();
const otherBranch = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3), ($4, $5, $6)", [tenant, `ZZ TEST 1096 ${run}`, `zz-1096-${run}`, otherTenant, `ZZ TEST 1096 other ${run}`, `zz-1096-o-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4), ($5, $6, $7, 'ZZ TEST', $8)", [branch, tenant, `ZZ TEST 1096 park ${run}`, randomUUID(), otherBranch, otherTenant, `ZZ TEST 1096 other park ${run}`, randomUUID()]);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
async function signInUser(label: string, role: string, fullName: string, ownTenant: string) {
  const id = randomUUID();
  const email = `zz-1096-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, $4, $5, true, false, true)`,
    [id, email, passwordHash(), fullName, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [ownTenant, id]);
  return { id, email };
}
const admin = await signInUser("admin", "admin", "ZZ TEST Host A", tenant);
const hostBUser = await signInUser("hostb", "manager", "ZZ TEST Host B", tenant);
const staffUser = await signInUser("staff", "staff", "ZZ TEST staff", tenant);
const otherAdmin = await signInUser("other", "admin", "ZZ TEST other admin", otherTenant);

async function employee(nickname: string, ownTenant = tenant) {
  const id = randomUUID();
  await q(
    `insert into employees (id, tenant_id, branch_id, full_name, nickname, email, status, employment_state)
     values ($1, $2, $3, $4, $5, $6, 'active', 'ACTIVE')`,
    [id, ownTenant, ownTenant === tenant ? branch : otherBranch, `ZZ TEST ${nickname} ${run}`, `ZZ ${nickname}`, `zz-1096-${nickname.toLowerCase()}-${run}@example.com`],
  );
  return id;
}
const nok = await employee("Nok");
const ploy = await employee("Ploy");
const stranger = await employee("Stranger", otherTenant);

/** The invented party of the approved board: 14:00 to 17:00, setup ready 13:30, drinks 14:30, kids 14:45, adults 15:30, cake 16:00. */
async function party(title: string, opts: { plans?: boolean } = { plans: true }) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at)
     values ($1, $2, $3, 'birthday', $4, '2099-12-12', '14:00', '17:00', 12, 8, 'upcoming', now())`,
    [id, tenant, branch, `ZZ TEST Mila ${title} ${run}`],
  );
  if (opts.plans !== false) {
    await q("insert into beo_setup_plans (event_id, setup_required, setup_tasks) values ($1, true, $2::jsonb)", [id, JSON.stringify({ readyBy: "13:30", simplifiedTasks: [] })]);
    await q("insert into beo_kitchen_plans (event_id, food_required, cake_mode, cake_time, menus) values ($1, true, 'EXTERNAL', '16:00', $2::jsonb)", [
      id,
      JSON.stringify({ kids: [{ id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2 }], adults: [{ id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4 }], adultsDiffer: true, adultsMode: "own", kidsFoodTime: "14:45", adultsFoodTime: "15:30" }),
    ]);
    await q("insert into beo_bar_plans (event_id, service_time, items) values ($1, '14:30', $2::jsonb)", [id, JSON.stringify([{ id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6 }])]);
  }
  return id;
}
const eventRow = async (id: string) => (await q("select * from core_events where id = $1", [id]))[0]!;
const activitiesOf = async (id: string) => q("select * from beo_entertainment_items where event_id = $1 order by sort_order, created_at", [id]);
const records = async (id: string, type = "beo_programme_changed") =>
  (await q("select * from activity_log where activity_type = $1 and metadata_json like $2 order by created_at, id", [type, `%"eventId":"${id}"%`])).map((r) => ({ ...r, meta: JSON.parse(r.metadata_json) }));
/** "15:40": a row's time on the park's clock (the check's parks keep the app's default, Asia/Bangkok). */
const parkClock = (at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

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
      PLATFORM_API_URL,
      OTOAPP_PROVISION_KEY: "zz-1096-key",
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
const EXPECTED_CHECKS = 12;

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
  const call = await signedIn(admin.email);
  const hostBCall = await signedIn(hostBUser.email);
  const staffCall = await signedIn(staffUser.email);
  const otherCall = await signedIn(otherAdmin.email);
  const versions = async (id: string) => {
    const read = await call("GET", `/api/events/${id}/beo`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body.partVersions as Record<"event" | "food" | "notes" | "programme", string>;
  };
  const save = (id: string, body: Record<string, unknown>, who: Call = call) => who("PUT", `/api/events/${id}/beo/programme`, body);
  const listOf = async (id: string, who: Call = call) => {
    const read = await who("GET", `/api/events/${id}/beo/programme`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body;
  };
  const labels = (programme: { rows: Array<{ time: string; label: string }> }) => programme.rows.map((r) => [r.time, r.label]);

  await check("GET /beo/programme: the one list with the Programme part's version (the one GET /beo answers); staff read it; another park group is not found", async () => {
    const id = await party("read");
    const read = await listOf(id);
    assert.equal(read.version, (await versions(id)).programme);
    assert.deepEqual(read.partVersions, await versions(id));
    assert.deepEqual(labels(read.programme), [
      ["13:30", "Setup ready"], ["14:00", "Guests arrive"], ["14:30", "Drinks"], ["14:45", "Kids' menu served"], ["15:30", "Adults' menu served"], ["16:00", "Cake moment"], ["17:00", "Party ends"],
    ]);
    assert.equal((await staffCall("GET", `/api/events/${id}/beo/programme`)).status, 200, "a reader as the timeline is");
    assert.equal((await otherCall("GET", `/api/events/${id}/beo/programme`)).status, 404);
    // Nothing on screen changes in this story: today's timeline answers as before (no "Party ends", the bar's own words).
    const built = await call("GET", `/api/events/${id}/beo/timeline/built`);
    assert.deepEqual(built.body.steps.map((s: { label: string }) => s.label), ["Setup ready", "Guests arrive", "Drinks Service", "Kids' menu served", "Adults' menu served", "Cake moment"]);
  });

  const magicianId = randomUUID();
  let firstVersion = "";
  let firstBody: Record<string, unknown> = {};
  let showId = "";

  await check("PUT /beo/programme: an activity added with its people and the outside company, words on Guests arrive; one transaction, one beo_programme_changed record of counts and field names", async () => {
    showId = await party("save");
    firstVersion = (await versions(showId)).programme;
    firstBody = {
      version: firstVersion,
      activities: [{ id: magicianId, name: "ZZ TEST Magician", time: "15:00", note: "ZZ TEST photo after the show", outsideCompany: true, people: [{ type: "employee", id: nok }, { type: "employee", id: ploy }] }],
      words: [{ key: "guests_arrive", words: "ZZ TEST photo zone, free play" }],
    };
    const res = await save(showId, firstBody);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.part, "programme");
    const now = await versions(showId);
    assert.equal(res.body.version, now.programme);
    assert.notEqual(now.programme, firstVersion);
    assert.deepEqual(res.body.partVersions, now);
    assert.deepEqual(res.body.changed, ["activities", "stepWords"]);
    const row = res.body.programme.rows.find((r: { key: string }) => r.key === `entertainment::${magicianId}`);
    assert.deepEqual([row.time, row.label, row.outsideCompany, row.words, row.people], ["15:00", "ZZ TEST Magician", true, "ZZ TEST photo after the show", ["ZZ Nok", "ZZ Ploy"]]);
    assert.deepEqual(row.activity.people.map((p: { type: string; id: string }) => [p.type, p.id]), [["employee", nok], ["employee", ploy]]);
    assert.equal(res.body.programme.rows.find((r: { key: string }) => r.key === "guests_arrive").words, "ZZ TEST photo zone, free play");
    const [stored] = await activitiesOf(showId);
    assert.deepEqual([stored!.id, stored!.custom_name, stored!.start_time, stored!.outside_company, stored!.notes], [magicianId, "ZZ TEST Magician", "15:00", true, "ZZ TEST photo after the show"]);
    assert.equal((await q("select count(*)::int as n from beo_assignment_targets where entertainment_item_id = $1", [magicianId]))[0]!.n, 2);
    // The generator stored the activity's row for the Day-of view's tick.
    assert.equal((await q("select count(*)::int as n from beo_timeline_items where event_id = $1 and source_key = $2", [showId, `entertainment::${magicianId}`]))[0]!.n, 1);
    const [record] = await records(showId);
    assert.ok(record);
    assert.deepEqual([record!.meta.part, record!.meta.parts, record!.meta.fields, record!.created_by, record!.branch_id], ["programme", undefined, ["activities", "stepWords"], admin.id, branch]);
    assert.deepEqual(record!.meta.partVersions, now, "the versions the Save left");
    assert.deepEqual([record!.meta.activitiesAdded, record!.meta.wordsSet, record!.meta.activitiesChanged], [1, 1, 0]);
    assert.match(record!.summary_text, /^BEO ".*": Programme saved \(activities, words on the timeline\)$/);
    assert.doesNotMatch(record!.metadata_json, /photo|Magician|Nok|Ploy/, "counts and field names only");
  });

  await check("the version refusal: a second window on the version before is refused \"Changed by ZZ TEST Host A at <park time>\", and nothing of it is written", async () => {
    const before = await activitiesOf(showId);
    const res = await save(showId, { version: firstVersion, activities: [{ id: randomUUID(), name: "ZZ TEST Face painting", time: "15:15" }] }, hostBCall);
    assert.equal(res.status, 409, JSON.stringify(res.body));
    const [record] = await records(showId);
    assert.equal(res.body.error, `Changed by ZZ TEST Host A at ${parkClock(record!.created_at)}`);
    assert.deepEqual([res.body.code, res.body.part, res.body.changedBy, res.body.version], ["BEO_PART_CHANGED", "programme", "ZZ TEST Host A", (await versions(showId)).programme]);
    assert.deepEqual((await activitiesOf(showId)).map((a) => a.id), before.map((a) => a.id), "nothing written");
    assert.equal((await records(showId)).length, 1, "no record of a refused Save");
  });

  await check("a row sent twice with the same device id is stored once: the same Save again is answered as saved, nothing written, no second record; the same id twice in one body is one activity", async () => {
    const again = await save(showId, firstBody);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual(again.body.changed, []);
    assert.equal(again.body.version, (await versions(showId)).programme);
    assert.equal((await activitiesOf(showId)).length, 1, "one activity");
    assert.equal((await q("select count(*)::int as n from beo_assignment_targets where entertainment_item_id = $1", [magicianId]))[0]!.n, 2, "its people not written again");
    assert.equal((await records(showId)).length, 1, "no second record");
    // Enter and a click: the same new row twice in one body.
    const id = await party("double press");
    const twice = randomUUID();
    const res = await save(id, { version: (await versions(id)).programme, activities: [{ id: twice, name: "ZZ TEST Bubbles", time: "15:15" }, { id: twice, name: "ZZ TEST Bubbles", time: "15:15", outsideCompany: false }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual((await activitiesOf(id)).map((a) => a.id), [twice]);
  });

  await check("bodies it refuses, in words, writing nothing: a field it does not save, an id that is no record's, a new activity with no time, words on a row the party does not have, a row the BEO makes removed, a new time with no Food & Drinks version, another party's activity", async () => {
    const id = await party("refusals");
    const v = (await versions(id)).programme;
    const generated = (await q("select id from beo_timeline_items where event_id = $1 and is_system_generated limit 1", [id]))[0]?.id
      ?? (await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, is_system_generated, source_key) values ($1, 'Cake moment', 120, true, 'cake') returning id", [id]))[0]!.id;
    const foreign = await party("refusals other");
    const foreignAct = randomUUID();
    await q("insert into beo_entertainment_items (id, event_id, tenant_id, custom_name, start_time) values ($1, $2, $3, 'ZZ TEST elsewhere', '15:00')", [foreignAct, foreign, tenant]);
    const cases: [Record<string, unknown>, number, RegExp][] = [
      [{ version: v, sourceKey: "cake" }, 400, /^The Programme was not saved: it does not save "sourceKey"\.$/],
      [{ version: v, activities: [{ id: randomUUID(), name: "ZZ TEST", time: "15:00", isSystemGenerated: true }] }, 400, /it does not save "isSystemGenerated"/],
      [{ version: v, activities: [{ id: "x1", name: "ZZ TEST", time: "15:00" }] }, 400, /^The Programme was not saved: activity 1: the activity is not one of the app's records\.$/],
      [{ version: v, activities: [{ id: randomUUID(), name: "ZZ TEST Face painting" }] }, 400, /^The Programme was not saved: activity 1: a new activity needs its time, for example 15:00\.$/],
      [{ version: v, activities: [{ id: randomUUID(), name: "ZZ TEST", time: "25:00" }] }, 400, /activity 1: the activity's time is a time such as 14:00, or empty/],
      [{ version: v, words: [{ key: "setup_task::7", words: "ZZ TEST" }] }, 400, /^The Programme was not saved: "setup_task::7" is not a row the BEO makes on this party\.$/],
      [{ version: v, removeRows: [generated] }, 400, /^The Programme was not saved: a row the BEO makes is hidden, not removed\.$/],
      [{ version: v, times: [{ key: "bar_service", time: "15:00" }] }, 400, /the Food & Drinks version the window read is needed \(foodVersion\)/],
      [{ version: v, activities: [{ id: foreignAct, name: "ZZ TEST taken", time: "15:00" }] }, 400, /^The Programme was not saved: an activity of this Save is not one of this party's\.$/],
      [{ version: v, activities: [{ id: randomUUID(), name: "ZZ TEST", time: "15:00", people: [{ type: "employee", id: stranger }] }] }, 400, /activity 1: someone on this activity is not on the park's staff list\./],
      [{ version: v, hide: ["cake"], show: ["cake"] }, 400, /"cake" is both hidden and shown again/],
      [{ activities: [] }, 400, /the version this window opened with is missing/],
    ];
    for (const [body, status, words] of cases) {
      const res = await save(id, body);
      assert.equal(res.status, status, `${JSON.stringify(body)} -> ${res.status} ${JSON.stringify(res.body)}`);
      assert.match(res.body.error, words);
    }
    assert.equal((await versions(id)).programme, v, "nothing written");
    assert.equal((await activitiesOf(id)).length, 0);
    assert.equal((await q("select custom_name from beo_entertainment_items where id = $1", [foreignAct]))[0]!.custom_name, "ZZ TEST elsewhere");
    assert.equal((await records(id)).length, 0);
  });

  await check("roles it refuses: staff who are not managers 403 (R10), another park group's admin 404; hiding a row likewise", async () => {
    const id = await party("roles");
    const v = (await versions(id)).programme;
    const body = { version: v, activities: [{ id: randomUUID(), name: "ZZ TEST staff show", time: "15:00" }] };
    assert.equal((await save(id, body, staffCall)).status, 403);
    assert.equal((await save(id, body, otherCall)).status, 404);
    assert.equal((await staffCall("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "cake" })).status, 403);
    assert.equal((await otherCall("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "cake" })).status, 404);
    assert.equal((await activitiesOf(id)).length, 0);
    assert.deepEqual((await eventRow(id)).suppressed_timeline_sources, []);
  });

  await check("the same moment (D3): \"Birthday cake\", \"เค้กวันเกิด\" and \"Торт\" at the cake's 16:00 are refused naming the Cake moment, nothing written; kept as its own activity when the window says so", async () => {
    const id = await party("same moment");
    for (const name of ["Birthday cake", "เค้กวันเกิด", "Торт"]) {
      const activityId = randomUUID();
      const res = await save(id, { version: (await versions(id)).programme, activities: [{ id: activityId, name, time: "16:00" }] });
      assert.equal(res.status, 409, `${name}: ${JSON.stringify(res.body)}`);
      assert.deepEqual(
        [res.body.code, res.body.error, res.body.key, res.body.label, res.body.time, res.body.activityId, res.body.words],
        ["BEO_PROGRAMME_SAME_MOMENT", 'This is already "Cake moment" at 16:00.', "cake", "Cake moment", "16:00", activityId, name],
        name,
      );
    }
    assert.equal((await activitiesOf(id)).length, 0, "nothing written");
    // The default answer, words on the Cake moment, is one Save of words; the other keeps the activity.
    const words = await save(id, { version: (await versions(id)).programme, words: [{ key: "cake", words: "Birthday cake" }] });
    assert.equal(words.status, 200, JSON.stringify(words.body));
    assert.equal(words.body.programme.rows.find((r: { key: string }) => r.key === "cake").words, "Birthday cake");
    const kept = await save(id, { version: (await versions(id)).programme, activities: [{ id: randomUUID(), name: "Birthday song", time: "16:00", keepAsActivity: true }] });
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.deepEqual(labels(kept.body.programme).filter(([time]) => time === "16:00"), [["16:00", "Cake moment"], ["16:00", "Birthday song"]]);
    // Another minute, another moment: no question asked.
    const other = await save(id, { version: (await versions(id)).programme, activities: [{ id: randomUUID(), name: "ZZ TEST Cake decorating", time: "15:15" }] });
    assert.equal(other.status, 200, JSON.stringify(other.body));
  });

  await check("one activity once: a new activity named like another at its minute is refused \"Already in the plan: 15:00 ZZ TEST Magician. Nothing was added.\"", async () => {
    const res = await save(showId, { version: (await versions(showId)).programme, activities: [{ id: randomUUID(), name: "zz test magician", time: "15:00" }] });
    assert.equal(res.status, 409, JSON.stringify(res.body));
    assert.deepEqual([res.body.code, res.body.error, res.body.existingId], ["BEO_PROGRAMME_ALREADY_IN_PLAN", "Already in the plan: 15:00 ZZ TEST Magician. Nothing was added.", magicianId]);
    assert.equal((await activitiesOf(showId)).length, 1);
  });

  await check("a new time of a row the BEO makes is its field's (D23): Drinks 14:30 to 15:00 is the bar's new time, recorded for both parts; a stale Food & Drinks version is refused; the start is Event's", async () => {
    const id = await party("times");
    const v0 = await versions(id);
    const stale = await save(id, { version: v0.programme, foodVersion: "0".repeat(64), times: [{ key: "bar_service", time: "15:00" }] });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.deepEqual([stale.body.code, stale.body.part], ["BEO_PART_CHANGED", "food"]);
    assert.equal((await q("select service_time from beo_bar_plans where event_id = $1", [id]))[0]!.service_time, "14:30", "nothing written");
    const start = await save(id, { version: v0.programme, foodVersion: v0.food, times: [{ key: "guests_arrive", time: "14:30" }] });
    assert.equal(start.status, 400);
    assert.equal(start.body.error, 'The Programme was not saved: "Guests arrive" takes its time from the party\'s start, which is changed in Event.');
    const res = await save(id, { version: v0.programme, foodVersion: v0.food, times: [{ key: "bar_service", time: "15:00" }, { key: "cake", time: "16:15" }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await q("select service_time from beo_bar_plans where event_id = $1", [id]))[0]!.service_time, "15:00");
    assert.equal((await q("select cake_time from beo_kitchen_plans where event_id = $1", [id]))[0]!.cake_time, "16:15");
    const v1 = await versions(id);
    assert.notEqual(v1.food, v0.food);
    assert.equal(v1.programme, v0.programme, "the programme's own rows did not change");
    assert.deepEqual(res.body.changed, ["kitchenPlan", "barPlan"]);
    assert.equal(res.body.food.barPlan.serviceTime, "15:00");
    assert.deepEqual(labels(res.body.programme).filter(([time]) => time === "15:00" || time === "16:15"), [["15:00", "Drinks"], ["16:15", "Cake moment"]]);
    const [record] = await records(id);
    assert.deepEqual([record!.meta.part, record!.meta.parts, record!.meta.timesMoved], ["programme", ["programme", "food"], 2]);
    assert.deepEqual([record!.meta.before, record!.meta.after], [{ cakeTime: "16:00", barTime: "14:30" }, { cakeTime: "16:15", barTime: "15:00" }]);
    // The Food & Drinks window refused over it names who moved it.
    const food = await call("PUT", `/api/events/${id}/beo/parts/food`, { version: v0.food, allergies: "ZZ TEST" });
    assert.equal(food.status, 409);
    assert.equal(food.body.error, `Changed by ZZ TEST Host A at ${parkClock(record!.created_at)}`);
  });

  await check("older typed rows removed (D24); an activity changed (its time, the outside company, its people) and another removed; counts recorded", async () => {
    const id = await party("older rows");
    const typed = await call("POST", `/api/events/${id}/beo/timeline`, { label: "ZZ TEST Birthday cake and song", offsetFromStartMinutes: 120, assignedToType: "PARTY_HOST" });
    assert.equal(typed.status, 201, JSON.stringify(typed.body));
    const listed = await listOf(id);
    const typedRow = listed.programme.rows.find((r: { origin: string }) => r.origin === "typed");
    assert.deepEqual([typedRow.time, typedRow.repeatOf], ["16:00", { key: "cake", label: "Cake moment" }], "a likely repeat of the Cake moment, still shown");
    const a = randomUUID();
    const b = randomUUID();
    assert.equal((await save(id, { version: listed.version, activities: [{ id: a, name: "ZZ TEST Bubbles", time: "15:00" }, { id: b, name: "ZZ TEST Pinata", time: "15:45", people: [{ type: "employee", id: nok }] }] })).status, 200);
    const res = await save(id, {
      version: (await versions(id)).programme,
      activities: [{ id: a, time: "15:10", outsideCompany: true }, { id: b, people: [] }],
      removeActivities: [],
      removeRows: [typed.body.id],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const second = await save(id, { version: (await versions(id)).programme, removeActivities: [b] });
    assert.equal(second.status, 200, JSON.stringify(second.body));
    const left = await activitiesOf(id);
    assert.deepEqual(left.map((x) => [x.id, x.start_time, x.outside_company]), [[a, "15:10", true]]);
    assert.equal((await q("select count(*)::int as n from beo_assignment_targets where entertainment_item_id = $1", [b]))[0]!.n, 0, "its people go with it");
    assert.equal((await q("select count(*)::int as n from beo_timeline_items where id = $1", [typed.body.id]))[0]!.n, 0);
    const [, changed, removed] = await records(id);
    assert.deepEqual([changed!.meta.activitiesChanged, changed!.meta.rowsRemoved, changed!.meta.fields], [2, 1, ["activities", "typedRows"]]);
    assert.equal(removed!.meta.activitiesRemoved, 1);
  });

  await check("hide and show one row: each recorded; hidden twice is one change; the stored row and its tick are kept and come back", async () => {
    const id = await party("hide");
    await call("PUT", `/api/events/${id}/beo/parts/notes`, { version: (await versions(id)).notes, requests: "ZZ TEST" }); // a Save: the generator stores the rows
    const cakeRow = (await q("select id from beo_timeline_items where event_id = $1 and source_key = 'cake'", [id]))[0]!;
    assert.equal((await call("POST", `/api/events/${id}/beo/timeline/${cakeRow.id}/complete`)).status, 200, "ticked on the Day-of view");
    const hide = await call("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "cake" });
    assert.equal(hide.status, 200, JSON.stringify(hide.body));
    assert.deepEqual([hide.body.hidden, hide.body.programme.hidden.map((r: { key: string }) => r.key)], [true, ["cake"]]);
    assert.deepEqual((await eventRow(id)).suppressed_timeline_sources, ["cake"]);
    assert.equal((await call("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "cake" })).body.hidden, false, "already hidden");
    assert.equal((await call("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "setup_task::9" })).status, 400);
    assert.equal((await call("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "cake", sourceKey: "x" })).status, 400);
    const [hidden] = await records(id, "beo_timeline_row_hidden");
    assert.deepEqual([hidden!.meta.part, hidden!.meta.fields, hidden!.meta.sourceKey, (await records(id, "beo_timeline_row_hidden")).length], ["programme", ["hiddenRows"], "cake", 1]);
    assert.match(hidden!.summary_text, /^BEO ".*": "Cake moment" hidden from the timeline$/);
    const show = await call("DELETE", `/api/events/${id}/beo/timeline/hidden/cake`);
    assert.equal(show.status, 200, JSON.stringify(show.body));
    const cake = show.body.programme.rows.find((r: { key: string }) => r.key === "cake");
    assert.deepEqual([show.body.shown, cake.isCompleted, cake.ticks[0].rowId], [true, true, cakeRow.id], "back with its tick");
    const [shown] = await records(id, "beo_timeline_row_shown");
    assert.deepEqual([shown!.meta.sourceKeys, shown!.meta.partVersions], [["cake"], await versions(id)]);
    assert.equal((await call("DELETE", `/api/events/${id}/beo/timeline/hidden/cake`)).body.shown, false);
    // A key of a joined row: the record names that key's own row, not the joined row it was shown in.
    await q("update beo_bar_plans set service_time = '14:45' where event_id = $1", [id]);
    const joined = (await listOf(id)).programme.rows.find((r: { keys: string[] }) => r.keys.includes("bar_service"));
    assert.deepEqual([joined.label, joined.members.map((m: { key: string; label: string }) => [m.key, m.label])], ["Food and drinks: kids' menu, bar", [["kids_food", "Kids' menu served"], ["bar_service", "Drinks"]]]);
    assert.equal((await call("POST", `/api/events/${id}/beo/timeline/hidden`, { key: "bar_service" })).status, 200);
    assert.match((await records(id, "beo_timeline_row_hidden")).at(-1)!.summary_text, /^BEO ".*": "Drinks" hidden from the timeline$/);
    assert.equal((await call("DELETE", `/api/events/${id}/beo/timeline/hidden/bar_service`)).body.shown, true);
    await q("update beo_bar_plans set service_time = '14:30' where event_id = $1", [id]);
    // The Programme window's Save hides and shows too, by key, recorded once with the Save.
    const res = await save(id, { version: (await versions(id)).programme, hide: [`party_end`, "bar_service"] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.programme.hidden.map((r: { key: string }) => r.key), ["bar_service", "party_end"]);
    assert.equal((await records(id)).at(-1)!.meta.rowsHidden, 2);
  });

  await check("a party stored the old way: a tick and a hidden row under a serving time's key of before are found; a Day-of page's tick by the old key lands; the next Save moves both to the stable key with the tick", async () => {
    const id = await party("old keys");
    await q("update beo_kitchen_plans set menus = $2::jsonb where event_id = $1", [id, JSON.stringify({
      kids: [{ id: "zz-k1", itemName: "ZZ TEST Pizza", quantity: 2 }, { id: "zz-k2", itemName: "ZZ TEST Skewers", quantity: 2, serviceTime: "16:30", serviceGroup: "ZZ Dessert" }, { id: "zz-k3", itemName: "ZZ TEST Fries", quantity: 1, serviceTime: "15:15" }],
      adults: [], adultsDiffer: false, kidsFoodTime: "14:45", adultsFoodTime: "",
    })]);
    await q("update beo_bar_plans set items = $2::jsonb where event_id = $1", [id, JSON.stringify([{ id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6 }, { id: "zz-b2", itemName: "ZZ TEST Coffee", quantity: 2, serviceTime: "16:45" }])]);
    // What the release before stored: the dessert's row ticked under its time's key, the coffee hidden under its time's key.
    await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, assigned_to_type, is_system_generated, source_key, is_completed, completed_at, completed_by_user_id) values ($1, $2, 150, 'KITCHEN_RESPONSIBLE', true, 'kids_food::16:30', true, now(), $3)", [id, "Kids' menu served", admin.id]);
    await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, assigned_to_type, is_system_generated, source_key) values ($1, $2, 75, 'KITCHEN_RESPONSIBLE', true, 'kids_food::15:15')", [id, "Kids' menu served"]);
    await q("update core_events set suppressed_timeline_sources = array['bar_service::16:45'] where id = $1", [id]);
    const read = await listOf(id);
    const dessert = read.programme.rows.find((r: { time: string }) => r.time === "16:30");
    assert.deepEqual([dessert.key, dessert.isCompleted], ["kids_food::grp:zz dessert", true], "the tick under the old key is found");
    assert.deepEqual(read.programme.hidden.map((r: { key: string }) => r.key), ["bar_service::line:zz-b2"], "hidden under the old key: still hidden");
    // Today's Day-of view, on a page opened before the release, ticks the fries' step by its old key.
    const tick = await call("POST", `/api/events/${id}/beo/timeline/steps/${encodeURIComponent("kids_food::15:15")}/complete`);
    assert.equal(tick.status, 200, JSON.stringify(tick.body));
    assert.deepEqual([tick.body.sourceKey, tick.body.isCompleted], ["kids_food::line:zz-k3", true], "the row takes its stable key with the tick");
    // Any Save runs the generator: the rest moves to the stable keys, ticks and hidden state kept.
    const notes = await call("PUT", `/api/events/${id}/beo/parts/notes`, { version: (await versions(id)).notes, requests: "ZZ TEST" });
    assert.equal(notes.status, 200, JSON.stringify(notes.body));
    const rows = await q("select source_key, is_completed from beo_timeline_items where event_id = $1 and source_key like 'kids_food::%' order by source_key", [id]);
    assert.deepEqual(rows.map((r) => [r.source_key, r.is_completed]), [["kids_food::grp:zz dessert", true], ["kids_food::line:zz-k3", true]]);
    assert.deepEqual((await eventRow(id)).suppressed_timeline_sources, ["bar_service::line:zz-b2"]);
    const built = await call("GET", `/api/events/${id}/beo/timeline/built`);
    assert.equal(built.body.steps.some((s: { time: string }) => s.time === "16:45"), false, "today's timeline: the coffee still hidden");
    assert.equal(built.body.steps.find((s: { time: string }) => s.time === "16:30").isCompleted, true, "today's timeline: the dessert still ticked");
    // Shown again by its stable key: the old key's entry is gone with it.
    const show = await call("DELETE", `/api/events/${id}/beo/timeline/hidden/${encodeURIComponent("bar_service::line:zz-b2")}`);
    assert.equal(show.status, 200, JSON.stringify(show.body));
    assert.deepEqual((await eventRow(id)).suppressed_timeline_sources, []);
  });

  console.log(`beo-programme-routes.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
