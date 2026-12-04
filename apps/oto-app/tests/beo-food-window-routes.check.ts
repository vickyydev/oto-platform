// seed: its own: one park group of ZZ TEST rows, made here. Not a Playwright file. Boots the
// app's real routes (tests/harness/serve-routes.ts) and a stand-in platform, and needs a
// database whose otoapp schema the app's migrator has built (0064 included).
//
// SCRUM-1095 (BEO redesign story C, C2; BUILD_PLAN.md 2.1, 2.3, 2.4, 4.4; PART_ROUTES.md 5):
// the Food & Drinks window's Save through the real route (PUT /api/events/:eventId/beo/parts/food),
// as the window sends it:
//
//   1. a count typed 2 to 3 and saved is what the route stores (every other key of the line
//      kept), what the BEO reads back, and what the POS's reading of the party says (the app's
//      view otoapp_v.event_packages, kitchen_plan.lines); no other part's version moves;
//   2. a line the POS has taken money for is neither lowered nor removed: the rest of the Save is
//      written and the answer names the line kept (`paidLinesKept`, SCRUM-1002);
//   3. the POS cannot say what is paid: a Save that changes a line is refused 503
//      TILL_VERIFICATION_UNAVAILABLE and nothing is written; a Save of the kitchen notes alone
//      goes through;
//   4. the adults' own menu starts empty: Own with no dishes stores no dish, never the kids'
//      (the sales team's report, D6); the POS reads the kids' dish as the kids' only;
//   5. the allergy typed in the window is the one Allergies value: the box holds what was typed,
//      the read's `allergy` joins it with the older places, nothing else is rewritten;
//   6. an older party whose lists live only in the plan's older copy (`simplifiedMenus`) opens and
//      saves without loss: a Save of the kitchen notes keeps both lists, a Save of the kids' count
//      keeps the adults' own list (a data-reliability fault of the part route, fixed here).
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-food-window-routes.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { adultsModeOf } from "../shared/kitchenAdults";
import { noQuoteAnswer, saleAnswer } from "./fixtures/till-billing";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-food-window-routes.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── The stand-in platform: each party's billing read, as a check sets it ───────

type Reading = { kind: "quote" } | { kind: "sale"; beoLines: Array<{ lineId: string; billedQuantity: number; paidQuantity: number }> } | { kind: "down" };
const readings = new Map<string, Reading>();
const platform = createServer((req, res) => {
  req.on("data", () => undefined);
  req.on("end", () => {
    const read = /^\/otoapp\/parties\/([^/?]+)\/billing(?:\?.*)?$/.exec(req.url ?? "");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && read) {
      const reading = readings.get(read[1]!) ?? { kind: "quote" };
      if (reading.kind === "down") return send(503, { error: { code: "UNAVAILABLE", message: "ZZ TEST the POS is down" } });
      if (reading.kind === "sale") return send(200, { ...saleAnswer(read[1]!), beoLines: reading.beoLines });
      return send(200, { ...noQuoteAnswer(read[1]!), beoLines: [] });
    }
    if (req.method === "POST" && /^\/otoapp\/parties\/[^/]+\/beo-additions$/.test(req.url ?? "")) return send(200, { status: "plan_only" });
    send(404, { error: { code: "NOT_FOUND", message: "ZZ TEST" } });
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
const branch = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1095 food ${run}`, `zz-1095-f-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [branch, tenant, `ZZ TEST 1095 food park ${run}`, randomUUID()]);
await q("insert into settings (tenant_id, key, value) values ($1, 'beo_pos_deposits', $2)", [tenant, JSON.stringify({ parks: [branch] })]);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
const managerEmail = `zz-1095-food-${run}@example.com`;
{
  const id = randomUUID();
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, 'ZZ TEST Host A', 'manager', true, false, true)`,
    [id, managerEmail, passwordHash()],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [tenant, id]);
}

/** A priced extra the POS sells (its code), a set-menu dish, and every key the window must keep. */
const margherita = { id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2, productCode: "ZZ-PIZ-1", source: "additional", chargeApproved: true, included: false, price: 220, notes: "no basil", serviceTime: "15:00", serviceGroup: "ZZ Pizza", zzKeptKey: "kept as it was" };
const fries = { id: "zz-k2", itemName: "ZZ TEST French Fries", quantity: 3, source: "set_menu", included: true, price: 0 };
const lemonade = { id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6, productCode: "ZZ-LEM-1", chargeApproved: true, included: false, price: 60 };

/** The invented party of the approved board: Margherita × 2 (an extra the POS sells), fries in the set, lemonade at the bar. */
async function party(title: string, menus: Record<string, unknown> = { kids: [margherita, fries], adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45", adultsFoodTime: "15:30" }) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at, booking_name)
     values ($1, $2, $3, 'birthday', $4, '2099-12-12', '14:00', '17:00', 12, 8, 'upcoming', now(), 'ZZ TEST Family')`,
    [id, tenant, branch, `ZZ TEST Mila ${title} ${run}`],
  );
  await q("insert into beo_kitchen_plans (event_id, food_required, cake_mode, cake_time, menus) values ($1, true, 'EXTERNAL', '16:00', $2::jsonb)", [id, JSON.stringify(menus)]);
  await q("insert into beo_bar_plans (event_id, service_time, items) values ($1, '14:30', $2::jsonb)", [id, JSON.stringify([lemonade])]);
  return id;
}
const kitchenOf = async (id: string) => (await q("select * from beo_kitchen_plans where event_id = $1", [id]))[0]!;
const barOf = async (id: string) => (await q("select * from beo_bar_plans where event_id = $1", [id]))[0]!;
const eventRow = async (id: string) => (await q("select * from core_events where id = $1", [id]))[0]!;
/** What the POS reads of the party's food: the app's view, as the platform reads it. */
const posLines = async (id: string) =>
  ((await q<{ kitchen_plan: { lines: Array<Record<string, unknown>>; bar_lines: Array<Record<string, unknown>> } }>("select kitchen_plan from otoapp_v.event_packages where event_id = $1", [id]))[0]?.kitchen_plan ?? { lines: [], bar_lines: [] });
/** A list as stored, without the mark the additional-bill sync puts on a line after a Save (`billingSync`: no version reads it). */
const unsynced = (lines: Array<Record<string, unknown>>) => lines.map(({ billingSync: _sync, ...line }) => line);
const records = async (id: string, type: string) =>
  (await q("select * from activity_log where activity_type = $1 and metadata_json like $2 order by created_at, id", [type, `%"eventId":"${id}"%`])).map((r) => ({ ...r, meta: JSON.parse(r.metadata_json) }));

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
      OTOAPP_PROVISION_KEY: "zz-1095-food-key",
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
const EXPECTED_CHECKS = 6;

try {
  const origin = await serve();
  const login = await fetch(`${origin}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ identifier: managerEmail, password: PASSWORD }) });
  assert.equal(login.status, 200, `sign-in: ${login.status}`);
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const call: Call = async (method, path, payload) => {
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
  const read = async (id: string) => {
    const res = await call("GET", `/api/events/${id}/beo`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };
  const saveFood = (id: string, body: Record<string, unknown>) => call("PUT", `/api/events/${id}/beo/parts/food`, body);

  await check("1. a count typed 2 to 3 and saved: the route stores 3 with every other key of the line kept; the BEO reads 3; the POS's view says 3; no other part moves", async () => {
    const id = await party("count");
    const opened = await read(id);
    // The window sends the whole kids' list as it holds it: the line as read, its count changed.
    const lines = opened.kitchenPlan.menus.kids.map((l: Record<string, unknown>) => (l.id === "zz-k1" ? { ...l, quantity: 3 } : l));
    const res = await saveFood(id, { version: opened.partVersions.food, kids: { lines } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.changed, ["kitchenPlan"]);
    assert.deepEqual(res.body.paidLinesKept, []);
    const stored = (await kitchenOf(id)).menus.kids;
    assert.deepEqual(unsynced(stored), [{ ...margherita, quantity: 3 }, fries], "the count, and every other key as it was");
    const again = await read(id);
    assert.equal(again.kitchenPlan.menus.kids[0].quantity, 3);
    assert.deepEqual([again.partVersions.event, again.partVersions.notes, again.partVersions.programme], [opened.partVersions.event, opened.partVersions.notes, opened.partVersions.programme]);
    assert.notEqual(again.partVersions.food, opened.partVersions.food);
    const pos = await posLines(id);
    const dish = pos.lines.find((l) => l.product_code === "ZZ-PIZ-1");
    assert.ok(dish, JSON.stringify(pos.lines));
    assert.equal(dish!.qty, 3, "the POS reads 3");
    assert.equal((await records(id, "beo_part_saved")).length, 1);
  });

  await check("2. a line the POS has taken money for is neither lowered nor removed; the rest of the Save is written; the answer names each line kept", async () => {
    const id = await party("paid", { kids: [{ ...margherita, quantity: 3 }, fries], adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45" });
    readings.set(id, { kind: "sale", beoLines: [{ lineId: "zz-k1", billedQuantity: 3, paidQuantity: 3 }, { lineId: "zz-b1", billedQuantity: 6, paidQuantity: 6 }] });
    const opened = await read(id);
    const res = await saveFood(id, {
      version: opened.partVersions.food,
      kitchenNotes: "ZZ TEST cut the grapes in half",
      kids: { lines: [{ ...margherita, quantity: 1 }, fries] },
      bar: { items: [] },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.paidLinesKept.map((l: { id: string; list: string; paidQuantity: number }) => [l.id, l.list, l.paidQuantity]).sort(), [["zz-b1", "bar", 6], ["zz-k1", "kids", 3]]);
    const kitchen = await kitchenOf(id);
    assert.equal(kitchen.menus.kids[0].quantity, 3, "kept as paid");
    assert.equal(kitchen.kitchen_notes, "ZZ TEST cut the grapes in half", "the rest written");
    assert.deepEqual((await barOf(id)).items.map((l: { id: string }) => l.id), ["zz-b1"], "the paid drink is not removed");
    readings.delete(id);
  });

  await check("3. the POS cannot say what is paid: a Save that changes a line is refused 503 in words and writes nothing; the kitchen notes alone go through", async () => {
    const id = await party("pos-down");
    readings.set(id, { kind: "down" });
    const opened = await read(id);
    const refused = await saveFood(id, { version: opened.partVersions.food, kids: { lines: [{ ...margherita, quantity: 5 }, fries] } });
    assert.equal(refused.status, 503, JSON.stringify(refused.body));
    assert.equal(refused.body.code, "TILL_VERIFICATION_UNAVAILABLE");
    assert.match(refused.body.message, /could not verify paid items/);
    assert.equal((await kitchenOf(id)).menus.kids[0].quantity, 2, "nothing written");
    assert.equal((await read(id)).partVersions.food, opened.partVersions.food);
    const notes = await saveFood(id, { version: opened.partVersions.food, kitchenNotes: "ZZ TEST no chilli" });
    assert.equal(notes.status, 200, JSON.stringify(notes.body));
    assert.equal((await kitchenOf(id)).kitchen_notes, "ZZ TEST no chilli");
    readings.delete(id);
  });

  await check("4. the adults' own menu starts empty: Own with no dishes stores none, never the kids'; the POS reads the kids' dish as the kids' only", async () => {
    const id = await party("adults-own");
    const opened = await read(id);
    const res = await saveFood(id, { version: opened.partVersions.food, adults: { mode: "own", lines: [] } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const kitchen = await kitchenOf(id);
    assert.deepEqual(kitchen.menus.adults, [], "no kids' dish copied into the adults' list");
    assert.deepEqual([kitchen.menus.adultsMode, kitchen.menus.adultsDiffer], ["own", true]);
    assert.deepEqual(unsynced(kitchen.menus.kids), [margherita, fries], "the kids' list as it was");
    assert.equal(adultsModeOf(kitchen.menus, { beoStepsDoneAt: (await eventRow(id)).beo_steps_done_at }), "own");
    const dish = (await posLines(id)).lines.find((l) => l.product_code === "ZZ-PIZ-1");
    assert.equal(dish?.audience, "kids", "the POS reads it as the kids' only");
    // A dish of their own is the adults' own, and the kids' list is still not copied.
    const own = await saveFood(id, { version: res.body.version, adults: { mode: "own", lines: [{ id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4, source: "additional", chargeApproved: true, included: false, price: 180 }] } });
    assert.equal(own.status, 200, JSON.stringify(own.body));
    assert.deepEqual((await kitchenOf(id)).menus.adults.map((l: { itemName: string }) => l.itemName), ["ZZ TEST Pad Thai"]);
  });

  await check("5. the allergy typed in the window is the one Allergies value: the box holds what was typed; the read joins it with the older places; nothing else is rewritten", async () => {
    const id = await party("allergy");
    await q("update core_events set special_requests = $2 where id = $1", [id, "The family asks for a photo.\nAllergy: sesame"]);
    await q("update beo_kitchen_plans set dietary_notes = 'No pork' where event_id = $1", [id]);
    const opened = await read(id);
    assert.deepEqual(opened.allergy.sources.map((s: { source: string }) => s.source), ["day_of_dietary_notes", "special_requests"]);
    const before = await kitchenOf(id);
    const res = await saveFood(id, { version: opened.partVersions.food, allergies: "One child allergic to peanuts" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.changed, ["allergiesNotes"]);
    assert.equal((await eventRow(id)).allergies_notes, "One child allergic to peanuts");
    const again = await read(id);
    assert.equal(again.allergy.state, "recorded");
    assert.equal(again.allergy.text, "One child allergic to peanuts\nNo pork\nsesame");
    assert.deepEqual(again.allergy.sources[0], { source: "allergies", text: "One child allergic to peanuts" });
    assert.deepEqual(res.body.allergy, again.allergy, "the Save answers the one value too");
    const after = await kitchenOf(id);
    assert.equal(String(after.updated_at), String(before.updated_at), "the kitchen plan is not rewritten");
    assert.equal((await eventRow(id)).special_requests, "The family asks for a photo.\nAllergy: sesame", "the requests box is not rewritten");
  });

  await check("6. an older party whose lists live only in the plan's older copy opens and saves without loss: the kitchen notes alone keep both lists; the kids' count keeps the adults' own", async () => {
    const olderKids = [{ id: "zz-ok1", itemName: "ZZ TEST Margherita", quantity: 2, notes: "(Pizza 1)", source: "set_menu", groupId: "zz-g1" }, { id: "zz-ok2", itemName: "ZZ TEST Brownie", quantity: 12 }];
    const olderAdults = [{ id: "zz-oa1", itemName: "ZZ TEST Pad Thai", quantity: 4 }];
    const id = await party("older", { kidsFoodTime: "14:45" });
    await q("update beo_kitchen_plans set simplified_menus = $2::jsonb where event_id = $1", [id, JSON.stringify({ kids: olderKids, adults: olderAdults })]);
    const opened = await read(id);
    assert.deepEqual(opened.kitchenPlan.simplifiedMenus.kids, olderKids, "the read carries the older copy the window opens from");
    assert.equal(adultsModeOf({ ...opened.kitchenPlan.menus, kids: olderKids, adults: olderAdults }, opened), "own", "the older adults' list reads as their own");
    const notes = await saveFood(id, { version: opened.partVersions.food, kitchenNotes: "ZZ TEST cut the grapes" });
    assert.equal(notes.status, 200, JSON.stringify(notes.body));
    let kitchen = await kitchenOf(id);
    assert.deepEqual(kitchen.menus.kids, olderKids, "the kids' list kept");
    assert.deepEqual(kitchen.menus.adults, olderAdults, "the adults' own list kept");
    assert.equal(adultsModeOf(kitchen.menus, { beoStepsDoneAt: (await eventRow(id)).beo_steps_done_at }), "own", "still their own");
    // The window's Save of the kids' count, seeded from the older copy.
    const count = await saveFood(id, { version: notes.body.version, kids: { lines: olderKids.map((l) => (l.id === "zz-ok2" ? { ...l, quantity: 14 } : l)) } });
    assert.equal(count.status, 200, JSON.stringify(count.body));
    kitchen = await kitchenOf(id);
    assert.deepEqual(kitchen.menus.kids.map((l: { quantity: number }) => l.quantity), [2, 14]);
    assert.deepEqual(kitchen.menus.adults, olderAdults, "the adults' own list still kept");
    assert.equal(kitchen.menus.kidsFoodTime, "14:45");
  });

  console.log(`beo-food-window-routes.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
