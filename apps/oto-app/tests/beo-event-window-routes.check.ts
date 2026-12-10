// seed: its own: two park groups of ZZ TEST rows, made here. Not a Playwright file. Boots
// the app's real routes (tests/harness/serve-routes.ts) and a stand-in platform, and needs
// a database whose otoapp schema the app's migrator has built (0064 included).
//
// SCRUM-1095 (BEO redesign story C, C1; BUILD_PLAN.md 2.1, 4.4, D10, D11, D25): the Event
// window's Save through the real route (PUT /api/events/:eventId/beo/parts/event), as the
// window sends it:
//
//   1. a Save sends only the Event part's fields with the Event part's version: they are
//      written, the other parts' versions do not move, and one beo_part_saved row says so;
//   2. the package is applied at Save, not before: the package and an add-on's count (by the
//      package's own line) in one Save are one transaction: a Save refused (a host of another
//      park group) leaves no package applied and no add-on changed;
//   3. "Other extra" (D10): the typed name and price on the package's typed line; add-ons'
//      count, price and billing changed by their line on the party (D11);
//   4. Move all (D25): the start 14:00 to 15:00 with the move: every time of the plan moves by
//      +60 min (setup ready, both menus, a dish's and a drink's own time, the bar, the cake, an
//      activity), the end as the window sent it, a row typed as minutes from the start kept;
//      Food & Drinks' and the Programme's versions move; a beo_plan_moved record (the parts it
//      moved, the minutes, the times, counts only) beside the Save's own;
//   5. Only the start: the start moves and nothing else does;
//   6. a move refused writes nothing: Food & Drinks changed since the window opened (409
//      "Changed by …", part food); minutes that are not the start's move (400); a time that
//      would pass midnight (400, naming it);
//   7. the second of two windows is refused "Changed by <the first's author> at <park time>",
//      and nothing of it is written;
//   8. SCRUM-1218: a manager sets who pays for what guests order on the record (the Event part):
//      written, the POS's view follows, an answer not one of the two refused.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-event-window-routes.check.ts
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
  console.error("beo-event-window-routes.check: DATABASE_URL is not set");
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
  req.on("data", () => undefined);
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
await q("insert into tenants (id, name, slug) values ($1, $2, $3), ($4, $5, $6)", [tenant, `ZZ TEST 1095 ${run}`, `zz-1095-${run}`, otherTenant, `ZZ TEST 1095 other ${run}`, `zz-1095-o-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4), ($5, $6, $7, 'ZZ TEST', $8)", [branch, tenant, `ZZ TEST 1095 park ${run}`, randomUUID(), otherBranch, otherTenant, `ZZ TEST 1095 other park ${run}`, randomUUID()]);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
async function signInUser(label: string, role: string, fullName: string, ownTenant: string) {
  const id = randomUUID();
  const email = `zz-1095-${label}-${run}@example.com`;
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

async function employee(nickname: string, ownTenant = tenant) {
  const id = randomUUID();
  await q(
    `insert into employees (id, tenant_id, branch_id, full_name, nickname, email, status, employment_state)
     values ($1, $2, $3, $4, $5, $6, 'active', 'ACTIVE')`,
    [id, ownTenant, ownTenant === tenant ? branch : otherBranch, `ZZ TEST ${nickname} ${run}`, `ZZ ${nickname}`, `zz-1095-${nickname.toLowerCase()}-${run}@example.com`],
  );
  return id;
}
const hostA = await employee("HostA");
const strangerHost = await employee("Stranger", otherTenant);

// A package with an add-on bought per party and the "Other extra (type its price)" line (M4, D10).
const pkg = randomUUID();
const addOnLine = randomUUID();
const typedLine = randomUUID();
await q(
  `insert into birthday_package_templates (id, tenant_id, name, base_price, kids_included, adults_included, hours, price_weekday, price_weekend, slips_time, branch_id, sort_order)
   values ($1, $2, $3, 1690000, 12, 4, 3, 1690000, 2090000, '11:00', $4, 1)`,
  [pkg, tenant, `ZZ TEST Gold ${run}`, branch],
);
await q(
  `insert into package_line_item_templates (id, package_template_id, category, label, qty_default, included, default_unit_price, billable_by_default, sort_order, name_typed_per_party)
   values ($1, $3, 'other', 'ZZ TEST Balloon arch', 0, false, 50000, true, 1, false), ($2, $3, 'other', 'Other extra (type its price)', 0, false, 0, true, 2, true)`,
  [addOnLine, typedLine, pkg],
);

/** The invented party of the approved board: 14:00 to 17:00, setup ready 13:30, drinks 14:30, kids 14:45, adults 15:30, cake 16:00, a magician at 15:00. */
async function party(title: string) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at, booking_name)
     values ($1, $2, $3, 'birthday', $4, '2099-12-12', '14:00', '17:00', 12, 8, 'upcoming', now(), 'ZZ TEST Family')`,
    [id, tenant, branch, `ZZ TEST Mila ${title} ${run}`],
  );
  await q("insert into beo_setup_plans (event_id, setup_required, setup_tasks) values ($1, true, $2::jsonb)", [id, JSON.stringify({ readyBy: "13:30", responsible: "ZZ TEST Host A", simplifiedTasks: [] })]);
  await q("insert into beo_kitchen_plans (event_id, food_required, cake_mode, cake_time, menus) values ($1, true, 'EXTERNAL', '16:00', $2::jsonb)", [
    id,
    JSON.stringify({
      kids: [{ id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2 }, { id: "zz-k2", itemName: "ZZ TEST Brownie", quantity: 12, serviceTime: "16:15", serviceGroup: "ZZ Dessert" }],
      adults: [{ id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4 }],
      adultsDiffer: true, adultsMode: "own", kidsFoodTime: "14:45", adultsFoodTime: "15:30",
    }),
  ]);
  await q("insert into beo_bar_plans (event_id, service_time, items) values ($1, '14:30', $2::jsonb)", [id, JSON.stringify([{ id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6 }, { id: "zz-b2", itemName: "ZZ TEST Coffee", quantity: 4, serviceTime: "15:30" }])]);
  await q("insert into beo_entertainment_items (event_id, tenant_id, custom_name, start_time) values ($1, $2, 'ZZ TEST Magician', '15:00')", [id, tenant]);
  await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, is_system_generated) values ($1, 'ZZ TEST photo round', 90, false)", [id]);
  return id;
}
const eventRow = async (id: string) => (await q("select * from core_events where id = $1", [id]))[0]!;
/** Every time of the plan, as stored. */
async function planTimes(id: string) {
  const e = await eventRow(id);
  const k = (await q("select cake_time, menus from beo_kitchen_plans where event_id = $1", [id]))[0]!;
  const b = (await q("select service_time, items from beo_bar_plans where event_id = $1", [id]))[0]!;
  const s = (await q("select setup_tasks from beo_setup_plans where event_id = $1", [id]))[0]!;
  const a = (await q("select start_time from beo_entertainment_items where event_id = $1", [id]))[0]!;
  const typed = (await q("select offset_from_start_minutes from beo_timeline_items where event_id = $1 and not is_system_generated", [id]))[0]!;
  return {
    start: e.start_time, end: e.end_time, setup: s.setup_tasks.readyBy, kids: k.menus.kidsFoodTime, adults: k.menus.adultsFoodTime,
    brownie: k.menus.kids[1].serviceTime, bar: b.service_time, coffee: b.items[1].serviceTime, cake: k.cake_time, magician: a.start_time, typedOffset: typed.offset_from_start_minutes,
  };
}
const MILA_TIMES = { start: "14:00", end: "17:00", setup: "13:30", kids: "14:45", adults: "15:30", brownie: "16:15", bar: "14:30", coffee: "15:30", cake: "16:00", magician: "15:00", typedOffset: 90 };
const records = async (id: string, type: string) =>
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
      OTOAPP_PROVISION_KEY: "zz-1095-key",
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
const EXPECTED_CHECKS = 8;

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
  const versions = async (id: string) => {
    const read = await call("GET", `/api/events/${id}/beo`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body.partVersions as Record<"event" | "food" | "notes" | "programme", string>;
  };
  const saveEvent = (id: string, body: Record<string, unknown>, who: Call = call) => who("PUT", `/api/events/${id}/beo/parts/event`, body);
  const snapshotOf = async (id: string) => (await q("select * from beo_package_snapshots where event_id = $1", [id]))[0] ?? null;
  const itemsOf = async (id: string) => q("select i.* from beo_package_snapshot_items i join beo_package_snapshots s on s.id = i.snapshot_id where s.event_id = $1 order by i.sort_order", [id]);

  await check("1. the window's Save sends only the Event part with its version: written, no other part's version moves, one record", async () => {
    const id = await party("only-event");
    const was = await versions(id);
    const res = await saveEvent(id, { version: was.event, event: { numChildren: 14, bookingName: "ZZ TEST Family Two", locationText: "ZZ TEST Party Room 2" }, partyHost: { type: "employee", id: hostA } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const now = await versions(id);
    assert.notEqual(now.event, was.event);
    assert.deepEqual([now.food, now.notes, now.programme], [was.food, was.notes, was.programme], "no other part moved");
    assert.deepEqual(res.body.changed, ["locationText", "numChildren", "bookingName", "partyHost"]);
    const e = await eventRow(id);
    assert.deepEqual([e.num_children, e.booking_name, e.location_text], [14, "ZZ TEST Family Two", "ZZ TEST Party Room 2"]);
    assert.deepEqual(await planTimes(id), MILA_TIMES, "the plan's times are as they were");
    const rows = await records(id, "beo_part_saved");
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0]!.meta.part, rows[0]!.meta.parts], ["event", undefined]);
    assert.equal((await records(id, "beo_plan_moved")).length, 0);
  });

  await check("2. the package at Save, not before: package and an add-on's count in one Save are one transaction; a Save refused leaves no package", async () => {
    const id = await party("package");
    const was = await versions(id);
    assert.equal(await snapshotOf(id), null);
    const refused = await saveEvent(id, { version: was.event, package: { templateId: pkg }, addOns: [{ templateLineId: addOnLine, qty: 2 }], partyHost: { type: "employee", id: strangerHost } });
    assert.equal(refused.status, 400, JSON.stringify(refused.body));
    assert.equal(refused.body.error, "The party host is not on the park's staff list.");
    assert.equal(await snapshotOf(id), null, "the package is not applied by a Save refused");
    assert.deepEqual(await versions(id), was, "nothing of it is written");
    const res = await saveEvent(id, { version: was.event, package: { templateId: pkg }, addOns: [{ templateLineId: addOnLine, qty: 2 }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await snapshotOf(id))!.template_id, pkg);
    const items = await itemsOf(id);
    assert.deepEqual(items.map((i) => [i.label, i.qty, i.unit_price, i.billable]), [["ZZ TEST Balloon arch", 2, 50000, true], ["Other extra (type its price)", 0, 0, true]]);
    assert.equal(String((await snapshotOf(id))!.slips_time).slice(0, 5), "11:00", "the package's slips time copied");
    assert.deepEqual(res.body.changed, ["package"]);
    const row = (await records(id, "beo_part_saved")).at(-1)!;
    assert.deepEqual(row.meta.parts, ["event", "food"], "the package's slips time is Food & Drinks'");
  });

  await check("3. Other extra (D10) takes its typed name and price on its own line; add-ons' count, price and billing by their line (D11)", async () => {
    const id = await party("extras");
    const first = await saveEvent(id, { version: (await versions(id)).event, package: { templateId: pkg } });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const items = await itemsOf(id);
    const arch = items.find((i) => i.label === "ZZ TEST Balloon arch")!;
    const typed = items.find((i) => i.source_template_line_item_id === typedLine)!;
    const res = await saveEvent(id, {
      version: (await versions(id)).event,
      addOns: [
        { id: typed.id, label: "ZZ TEST Photographer, outside company", unitPrice: 150000, qty: 1 },
        { id: arch.id, qty: 1, unitPrice: 45000, billable: false },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const after = await itemsOf(id);
    assert.deepEqual(after.map((i) => [i.label, i.qty, i.unit_price, i.billable]), [["ZZ TEST Balloon arch", 1, 45000, false], ["ZZ TEST Photographer, outside company", 1, 150000, true]]);
    const named = await saveEvent(id, { version: (await versions(id)).event, addOns: [{ id: arch.id, label: "ZZ TEST renamed" }] });
    assert.equal(named.status, 400);
    assert.match(named.body.error, /takes its name from the package/);
  });

  await check("4. Move all: the start 14:00 → 15:00 moves every time of the plan by +60 min in the same Save; the end as sent; a typed row follows the start; one beo_plan_moved record", async () => {
    const id = await party("move-all");
    const was = await versions(id);
    const res = await saveEvent(id, {
      version: was.event,
      event: { startTime: "15:00", endTime: "18:00" },
      movePlan: { minutes: 60, foodVersion: was.food, programmeVersion: was.programme },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await planTimes(id), { start: "15:00", end: "18:00", setup: "14:30", kids: "15:45", adults: "16:30", brownie: "17:15", bar: "15:30", coffee: "16:30", cake: "17:00", magician: "16:00", typedOffset: 90 });
    const now = await versions(id);
    assert.notEqual(now.food, was.food);
    assert.notEqual(now.programme, was.programme);
    assert.equal(now.notes, was.notes);
    assert.deepEqual(res.body.partVersions, now);
    const saved = (await records(id, "beo_part_saved")).at(-1)!;
    assert.deepEqual(saved.meta.parts, ["event", "food", "programme"]);
    const moved = await records(id, "beo_plan_moved");
    assert.equal(moved.length, 1);
    const meta = moved[0]!.meta;
    assert.deepEqual([meta.part, meta.parts, meta.minutes, meta.timesMoved], ["event", ["event", "food", "programme"], 60, 8]);
    assert.deepEqual(meta.partVersions, now);
    assert.deepEqual(meta.before, { startTime: "14:00", endTime: "17:00", kidsFoodTime: "14:45", adultsFoodTime: "15:30", cakeTime: "16:00", barTime: "14:30", setupReadyBy: "13:30" });
    assert.deepEqual(meta.after, { startTime: "15:00", endTime: "18:00", kidsFoodTime: "15:45", adultsFoodTime: "16:30", cakeTime: "17:00", barTime: "15:30", setupReadyBy: "14:30" });
    assert.doesNotMatch(moved[0]!.metadata_json, /Magician|Brownie|Coffee|Pad Thai/, "counts only, never a name");
    assert.match(moved[0]!.summary_text, /plan moved by \+60 min with the start \(8 other times\)/);
    // The timeline the Day-of view ticks follows: Guests arrive at the new start, the magician an hour later.
    const built = await call("GET", `/api/events/${id}/beo/timeline/built`);
    const steps = built.body.steps.map((s: { time: string; label: string }) => [s.time, s.label]);
    assert.deepEqual(steps.find((s: string[]) => s[1] === "Guests arrive"), ["15:00", "Guests arrive"]);
    assert.deepEqual(steps.find((s: string[]) => s[1] === "ZZ TEST Magician"), ["16:00", "ZZ TEST Magician"]);
    assert.deepEqual(steps.find((s: string[]) => s[1] === "ZZ TEST photo round"), ["16:30", "ZZ TEST photo round"]);
  });

  await check("5. Only the start: the start moves and every other time stays", async () => {
    const id = await party("only-start");
    const was = await versions(id);
    const res = await saveEvent(id, { version: was.event, event: { startTime: "14:30" } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await planTimes(id), { ...MILA_TIMES, start: "14:30" });
    const now = await versions(id);
    assert.deepEqual([now.food, now.programme], [was.food, was.programme]);
    assert.equal((await records(id, "beo_plan_moved")).length, 0);
  });

  await check("6. a move refused writes nothing: Food & Drinks changed since the window opened (409, part food); minutes that are not the start's (400); a time past midnight (400, named)", async () => {
    const id = await party("move-refused");
    const opened = await versions(id);
    // Another manager saves Food & Drinks meanwhile.
    const food = await hostBCall("PUT", `/api/events/${id}/beo/parts/food`, { version: opened.food, kitchenNotes: "ZZ TEST cut the grapes" });
    assert.equal(food.status, 200, JSON.stringify(food.body));
    const stale = await saveEvent(id, { version: opened.event, event: { startTime: "15:00", endTime: "18:00" }, movePlan: { minutes: 60, foodVersion: opened.food, programmeVersion: opened.programme } });
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.deepEqual([stale.body.code, stale.body.part], ["BEO_PART_CHANGED", "food"]);
    const savedAt = (await records(id, "beo_part_saved")).at(-1)!;
    assert.equal(stale.body.error, `Changed by ZZ TEST Host B at ${parkClock(new Date(savedAt.created_at))}`);
    assert.deepEqual(await planTimes(id), MILA_TIMES, "nothing written, the start included");
    const fresh = await versions(id);
    const wrong = await saveEvent(id, { version: fresh.event, event: { startTime: "15:00" }, movePlan: { minutes: 30, foodVersion: fresh.food, programmeVersion: fresh.programme } });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error, "The Event part was not saved: the plan moves by as much as the start moves (from 14:00 to 15:00, +60 min).");
    assert.deepEqual(await planTimes(id), MILA_TIMES);
    await q("update beo_entertainment_items set start_time = '22:30' where event_id = $1", [id]);
    const late = await versions(id);
    const past = await saveEvent(id, { version: late.event, event: { startTime: "16:00", endTime: "19:00" }, movePlan: { minutes: 120, foodVersion: late.food, programmeVersion: late.programme } });
    assert.equal(past.status, 400);
    assert.equal(past.body.error, "The plan was not moved: ZZ TEST Magician at 22:30 would pass midnight. Move it by hand, or choose \"Only the start\".");
    assert.deepEqual(await planTimes(id), { ...MILA_TIMES, magician: "22:30" }, "nothing written");
    assert.equal((await records(id, "beo_plan_moved")).length, 0);
  });

  await check("7. the second of two windows is refused \"Changed by <the first's author> at <park time>\"; nothing of it is written", async () => {
    const id = await party("two-windows");
    const opened = await versions(id);
    const first = await saveEvent(id, { version: opened.event, event: { numAdults: 10 } }, hostBCall);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const second = await saveEvent(id, { version: opened.event, event: { numChildren: 15, startTime: "15:00" }, movePlan: { minutes: 60, foodVersion: opened.food, programmeVersion: opened.programme } });
    assert.equal(second.status, 409);
    const row = (await records(id, "beo_part_saved")).at(-1)!;
    assert.deepEqual([second.body.code, second.body.part, second.body.error], ["BEO_PART_CHANGED", "event", `Changed by ZZ TEST Host B at ${parkClock(new Date(row.created_at))}`]);
    assert.equal(second.body.version, (await versions(id)).event, "the part's version now, to load the newest");
    const e = await eventRow(id);
    assert.deepEqual([e.num_children, e.num_adults], [12, 10]);
    assert.deepEqual(await planTimes(id), MILA_TIMES);
  });

  await check("8. SCRUM-1218: a manager sets who pays for what guests order on the record; the POS's read follows; an answer not one of the two is refused", async () => {
    const id = await party("who-pays");
    await q("update core_events set guest_orders_paid_by = 'host_pays' where id = $1", [id]);
    const was = await versions(id);
    const wrong = await saveEvent(id, { version: was.event, event: { guestOrdersPaidBy: "nobody" } }, hostBCall);
    assert.equal(wrong.status, 400, JSON.stringify(wrong.body));
    assert.equal((await eventRow(id)).guest_orders_paid_by, "host_pays", "nothing written");
    const res = await saveEvent(id, { version: was.event, event: { guestOrdersPaidBy: "guests_pay" } }, hostBCall);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.changed, ["guestOrdersPaidBy"]);
    assert.equal((await eventRow(id)).guest_orders_paid_by, "guests_pay");
    const now = await versions(id);
    assert.notEqual(now.event, was.event);
    assert.deepEqual([now.food, now.notes, now.programme], [was.food, was.notes, was.programme], "no other part moved");
    assert.equal((await call("GET", `/api/events/${id}/beo`)).body.guestOrdersPaidBy, "guests_pay", "the record's line follows");
    const view = (await q("select guest_orders_paid_by from otoapp_v.events where id = $1", [id]))[0]!;
    assert.equal(view.guest_orders_paid_by, "guests_pay", "the view the POS reads at each order follows");
    const rows = await records(id, "beo_part_saved");
    assert.equal(rows.length, 1);
    assert.match(rows[0]!.summary_text, /who pays for guests' orders/);
  });

  console.log(`beo-event-window-routes.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
