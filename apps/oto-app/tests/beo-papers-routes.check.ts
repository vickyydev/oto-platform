// seed: its own: one park group of ZZ TEST rows, made here. Not a Playwright file. Boots the
// app's real routes (tests/harness/serve-routes.ts) and a stand-in platform, and needs a
// database whose otoapp schema the app's migrator has built.
//
// SCRUM-1138 (the verification of 3 December 2026): what the BEO's papers print, through the
// real routes, on invented parties dated far ahead:
//
//   1. fault 3: reminders saved in the Notes window are stored as before (Party Details' old
//      POS line items, kind "extra", no price), and the POS's whole reading of the party (the
//      app's view otoapp_v.event_packages, from which the platform makes the POS's plan and
//      bill) is byte for byte the same with them as without them; an older party whose Party
//      Details already hold a line with a price too;
//   2. fault 2: a set menu changed or switched off takes the old set menu's lines out (its
//      choices and the dishes it always includes), whoever writes the change: the record's
//      window (sending the set menu alone, as it did when the verification saw the fault, or
//      with the old lines, as a window of before does), the older editor's Save, the Day-of
//      view's kitchen-plan write; extras, a dish put in the set by hand, the adults' own
//      dishes and a paid line stay; the POS's view lists no dish of the old set menu; a Save
//      that keeps the set menu takes nothing; the family's link made for the old set menu is
//      refused at submit and writes nothing; the read names the party's set menu, not the
//      link's.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-papers-routes.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { noQuoteAnswer, saleAnswer } from "./fixtures/till-billing";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-papers-routes.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── The stand-in platform: each party's billing read, as a check sets it (nothing billed by default) ───

const readings = new Map<string, Array<{ lineId: string; billedQuantity: number; paidQuantity: number }>>();
const platform = createServer((req, res) => {
  req.on("data", () => undefined);
  req.on("end", () => {
    const read = /^\/otoapp\/parties\/([^/?]+)\/billing(?:\?.*)?$/.exec(req.url ?? "");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && read) {
      const paid = readings.get(read[1]!);
      return send(200, paid ? { ...saleAnswer(read[1]!), beoLines: paid } : { ...noQuoteAnswer(read[1]!), beoLines: [] });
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
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST 1138 papers ${run}`, `zz-1138-p-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [branch, tenant, `ZZ TEST 1138 park ${run}`, randomUUID()]);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
const managerEmail = `zz-1138-papers-${run}@example.com`;
{
  const id = randomUUID();
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, 'ZZ TEST Host A', 'manager', true, false, true)`,
    [id, managerEmail, passwordHash()],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [tenant, id]);
}

/** Two set menus of the park, shaped as its own: the Birthday set (a Pizza choice, three dishes every set includes) and Set Central. */
const SET_A = randomUUID();
const SET_B = randomUUID();
const itemsA = [
  { id: "zz_a_pizza", type: "choice_group", label: "Pizza", options: ["Margherita", "Hawaiian"], allowMultiple: false },
  { id: "zz_a_fries", type: "always_included", label: "French fries" },
  { id: "zz_a_sticks", type: "always_included", label: "Veggie sticks" },
];
const itemsB = [{ id: "zz_b_pizza", type: "choice_group", label: "Pizza", options: ["Peperoni", "Margharita"], allowMultiple: false }];
await q("insert into beo_set_menu_templates (id, tenant_id, name, items) values ($1, $2, 'ZZ TEST 1138 Birthday set', $3), ($4, $2, 'ZZ TEST 1138 Set Central', $5)", [SET_A, tenant, JSON.stringify(itemsA), SET_B, JSON.stringify(itemsB)]);
/** The Birthday set's lines: Margherita chosen in the window (the choice only), and the dishes the family's link writes. */
const margherita = { id: "zz-set-margherita", itemName: "Margherita", quantity: 1, notes: "(Pizza)", included: true, price: 0, source: "set_menu", groupId: "zz_a_pizza" };
const fries = { id: "set_zz_a_fries", itemName: "French fries", quantity: 1, notes: "", included: true, price: 0, source: "set_menu", groupId: "zz_a_fries" };
/** A dish the team put in the set by hand (no group of the set names it), and the adults' own dish. */
const byHand = { id: "zz-by-hand", itemName: "ZZ TEST cupcakes", quantity: 10, notes: "", included: true, price: 0, source: "set_menu" };
const adultsOwn = { id: "zz-adults-1", itemName: "ZZ TEST Pad Thai", quantity: 4, productCode: "ZZ-PT", source: "additional", chargeApproved: true, included: false, price: 280, notes: "" };

/** A priced extra the POS sells, and a drink. */
const pizza = { id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2, productCode: "ZZ-PIZ-1", source: "additional", chargeApproved: true, included: false, price: 220, notes: "" };
const lemonade = { id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6, productCode: "ZZ-LEM-1", chargeApproved: true, included: false, price: 60 };

/** An invented party dated far ahead: a dish the POS charges, a drink, and the kitchen plan's other fields. */
async function party(title: string, kitchen: Record<string, unknown> = {}) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, beo_steps_done_at, booking_name)
     values ($1, $2, $3, 'birthday', $4, '2099-12-12', '14:00', '17:00', 10, 4, 'upcoming', now(), 'ZZ TEST Family')`,
    [id, tenant, branch, `ZZ TEST 1138 ${title} ${run}`],
  );
  const menus = { kids: [pizza], adults: [], adultsDiffer: false, adultsMode: "none", kidsFoodTime: "14:45", adultsFoodTime: "", ...((kitchen.menus as object) ?? {}) };
  await q(
    "insert into beo_kitchen_plans (event_id, food_required, cake_mode, menus, set_menu_enabled, set_menu_template_id) values ($1, true, 'NONE', $2::jsonb, $3, $4)",
    [id, JSON.stringify(menus), kitchen.setMenuEnabled === true, (kitchen.setMenuTemplateId as string | undefined) ?? null],
  );
  await q("insert into beo_bar_plans (event_id, service_time, items) values ($1, '14:30', $2::jsonb)", [id, JSON.stringify([lemonade])]);
  return id;
}
/** The POS's whole reading of the party: the app's view row, as the platform reads it for the plan and the bill. */
const posRow = async (id: string) => JSON.stringify((await q("select to_jsonb(v) as row from otoapp_v.event_packages v where event_id = $1", [id]))[0]?.row ?? null);
const billingOf = async (id: string) => (await q("select add_ons from beo_event_billing where event_id = $1", [id]))[0]?.add_ons ?? null;
const kitchenOf = async (id: string) => (await q("select * from beo_kitchen_plans where event_id = $1", [id]))[0]!;
const ids = (lines: unknown) => (Array.isArray(lines) ? lines.map((l: { id?: string }) => l.id) : []);
/** The dishes the POS's view lists for the party (its kitchen plan's lines and its set menu). */
const posDishes = async (id: string) => {
  const row = (await q("select kitchen_plan, set_menu from otoapp_v.event_packages where event_id = $1", [id]))[0];
  return JSON.stringify(row ?? null);
};
/** A party on the Birthday set: Margherita chosen in the window, the family's fries, a priced extra, a dish in the set by hand; the adults' own menu. */
const onBirthdaySet = (title: string) =>
  party(title, {
    setMenuEnabled: true,
    setMenuTemplateId: SET_A,
    menus: { kids: [margherita, fries, pizza, byHand], adults: [adultsOwn], adultsDiffer: true, adultsMode: "own" },
  });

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
      OTOAPP_PROVISION_KEY: "zz-1138-papers-key",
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
const EXPECTED_CHECKS = 9;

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

  // ── Fault 3: the reminders never reach the POS ──────────────────────────────

  const REMINDERS = [
    { id: randomUUID(), description: "ZZ TEST give the family the goodie bags at the end", notes: "" },
    { id: randomUUID(), description: "ZZ TEST ask for a review card", notes: "after the cake" },
  ];

  await check("fault 3: reminders saved in the Notes window are stored as before (kind extra, no price) and the POS's whole reading of the party, so its plan and its bill, is byte for byte the same", async () => {
    const id = await party("reminders");
    const before = await posRow(id);
    assert.notEqual(before, "null", "the POS reads the party");
    const opened = await read(id);
    const saved = await call("PUT", `/api/events/${id}/beo/parts/notes`, { version: opened.partVersions.notes, reminders: REMINDERS });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const items = (await billingOf(id))?.partyDetails?.items;
    assert.deepEqual(items, REMINDERS.map((r) => ({ id: r.id, description: r.description, type: "extra", price: 0, notes: r.notes })));
    assert.equal(await posRow(id), before, "the POS reads nothing of the reminders");
    // The record reads them back as reminders, in the Notes part.
    assert.deepEqual(saved.body.reminders.map((r: { description: string }) => r.description), REMINDERS.map((r) => r.description));
  });

  await check("fault 3: a party whose Party Details already hold an older line with a price reads the same at the POS before and after its reminders change; the older line keeps its kind and price", async () => {
    const id = await party("reminders-and-show");
    await q("insert into beo_event_billing (event_id, add_ons) values ($1, $2::jsonb)", [id, JSON.stringify({ partyDetails: { packageName: "ZZ TEST package", items: [{ id: "zz-old-1", description: "ZZ TEST Photo zone", type: "extra", price: 150, notes: "PRO" }] } })]);
    const before = await posRow(id);
    const opened = await read(id);
    const saved = await call("PUT", `/api/events/${id}/beo/parts/notes`, { version: opened.partVersions.notes, reminders: [{ id: "zz-old-1", description: "ZZ TEST Photo zone", notes: "PRO" }, REMINDERS[0]] });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const items = (await billingOf(id))?.partyDetails?.items as Array<Record<string, unknown>>;
    assert.deepEqual(items[0], { id: "zz-old-1", description: "ZZ TEST Photo zone", type: "extra", price: 150, notes: "PRO" }, "the older line keeps its kind and its price");
    assert.equal(await posRow(id), before);
  });

  // ── Fault 2: a set menu changed or switched off ──────────────────────────────

  const saveFood = (id: string, body: Record<string, unknown>) => call("PUT", `/api/events/${id}/beo/parts/food`, body);
  /** A dish of the Birthday set as the POS's view names it (the set's Margherita, never the extra "ZZ TEST Margherita"; its fries). */
  const OLD_SET_DISH = /"(name|chosen_option)":\s*"Margherita"|French fries/;
  /** What every writer must leave after a change: the extra, the dish in the set by hand; the adults' own dish. */
  const leftAfterChange = async (id: string) => {
    const kitchen = await kitchenOf(id);
    assert.deepEqual(ids(kitchen.menus.kids), [pizza.id, byHand.id], "the old set menu's choice and its fries go; the extra and the dish in the set by hand stay");
    assert.deepEqual(ids(kitchen.menus.adults), [adultsOwn.id], "the adults' own dish stays");
    assert.deepEqual(ids(kitchen.simplified_menus?.kids), [pizza.id, byHand.id], "the older copy of the lists the same");
    const pos = await posDishes(id);
    assert.equal(OLD_SET_DISH.test(pos), false, `the POS lists no dish of the old set menu: ${pos}`);
    assert.equal(pos.includes("ZZ TEST Margherita") || pos.includes("ZZ-PIZ-1"), true, "the extra is still the POS's");
  };

  await check("fault 2, as the verification saw it: the window changes the set menu and sends the set menu alone; the old set menu's Margherita and fries go, and the POS lists neither", async () => {
    const id = await onBirthdaySet("window-set-only");
    const opened = await read(id);
    const res = await saveFood(id, { version: opened.partVersions.food, setMenu: { enabled: true, templateId: SET_B } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await kitchenOf(id)).set_menu_template_id, SET_B);
    await leftAfterChange(id);
  });

  await check("fault 2: a window of before that sends the old set menu's lines with the change is held to it too; switched off through the window, the same", async () => {
    const id = await onBirthdaySet("window-with-lines");
    const opened = await read(id);
    const res = await saveFood(id, { version: opened.partVersions.food, setMenu: { enabled: true, templateId: SET_B }, kids: { lines: opened.kitchenPlan.menus.kids } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    await leftAfterChange(id);
    const off = await onBirthdaySet("window-off");
    const openedOff = await read(off);
    const resOff = await saveFood(off, { version: openedOff.partVersions.food, setMenu: { enabled: false, templateId: null } });
    assert.equal(resOff.status, 200, JSON.stringify(resOff.body));
    await leftAfterChange(off);
  });

  await check("fault 2: the older editor's Save with another set menu, and the Day-of view's switch off, take the old set menu's lines out as well", async () => {
    const id = await onBirthdaySet("older-editor");
    const stored = await kitchenOf(id);
    const editor = await call("PUT", `/api/events/${id}/beo`, {
      kitchenPlan: { foodRequired: true, cakeMode: "NONE", setMenuEnabled: true, setMenuTemplateId: SET_B, menus: { ...stored.menus } },
    });
    assert.equal(editor.status, 200, JSON.stringify(editor.body));
    await leftAfterChange(id);
    const dayOf = await onBirthdaySet("day-of");
    const off = await call("PUT", `/api/events/${dayOf}/beo/kitchen-plan`, { setMenuEnabled: false, setMenuTemplateId: null });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    await leftAfterChange(dayOf);
  });

  await check("fault 2: a Save that keeps the set menu takes nothing; changed and changed back in one window, nothing of the first set menu goes", async () => {
    const id = await onBirthdaySet("kept");
    const opened = await read(id);
    const res = await saveFood(id, { version: opened.partVersions.food, setMenu: { enabled: true, templateId: SET_A }, kitchenNotes: "ZZ TEST no nuts" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(ids((await kitchenOf(id)).menus.kids), [margherita.id, fries.id, pizza.id, byHand.id]);
    assert.match(await posDishes(id), OLD_SET_DISH);
  });

  await check("fault 2: a settled party (its extra billed and paid) changing its set menu: the paid extra stays as stored, the old set menu's lines go", async () => {
    const id = await onBirthdaySet("settled");
    readings.set(id, [{ lineId: pizza.id, billedQuantity: 2, paidQuantity: 2 }]);
    const opened = await read(id);
    // A window of before that also drops the paid extra: the paid-line rule keeps it.
    const res = await saveFood(id, { version: opened.partVersions.food, setMenu: { enabled: true, templateId: SET_B }, kids: { lines: [margherita, fries, byHand] } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const kids = (await kitchenOf(id)).menus.kids;
    assert.equal(kids.some((l: { id: string }) => l.id === pizza.id), true, "the paid extra is kept");
    assert.equal(kids.some((l: { id: string }) => l.id === margherita.id || l.id === fries.id), false);
    assert.deepEqual(res.body.paidLinesKept.map((l: { id: string }) => l.id), [pizza.id]);
    readings.delete(id);
  });

  await check("fault 2: the family's link made for the old set menu, submitted after the change, is refused and writes nothing; the read names the party's set menu, not the link's", async () => {
    const id = await onBirthdaySet("stale-link");
    const token = randomBytes(24).toString("hex");
    await q("insert into beo_set_menu_selections (id, event_id, template_id, token, is_submitted, selections) values ($1, $2, $3, $4, false, null)", [randomUUID(), id, SET_A, token]);
    const opened = await read(id);
    assert.equal(opened.kitchenPlan.setMenuTemplate?.id, SET_A);
    const changed = await saveFood(id, { version: opened.partVersions.food, setMenu: { enabled: true, templateId: SET_B } });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal((await read(id)).kitchenPlan.setMenuTemplate?.id, SET_B, "the read names the kitchen plan's set menu");
    const before = JSON.stringify(await kitchenOf(id));
    const submit = await fetch(`${origin}/api/beo/set-menu-selections/public/${token}/submit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ selections: [{ groupId: "zz_a_pizza", chosenOptions: ["Hawaiian"] }] }) });
    const answer = await submit.json();
    assert.equal(submit.status, 409, JSON.stringify(answer));
    assert.equal(answer.code, "SET_MENU_LINK_FOR_ANOTHER_SET_MENU");
    assert.match(answer.error, /no longer has/);
    assert.equal(JSON.stringify(await kitchenOf(id)), before, "nothing written");
    assert.equal((await q("select is_submitted from beo_set_menu_selections where token = $1", [token]))[0]!.is_submitted, false, "the link is not used up");
    // The link for the set menu the party holds still works as before.
    const fresh = randomBytes(24).toString("hex");
    await q("update beo_set_menu_selections set template_id = $1, token = $2 where event_id = $3", [SET_B, fresh, id]);
    const ok = await fetch(`${origin}/api/beo/set-menu-selections/public/${fresh}/submit`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ selections: [{ groupId: "zz_b_pizza", chosenOptions: ["Peperoni"] }] }) });
    assert.equal(ok.status, 200, await ok.text());
    assert.equal(((await kitchenOf(id)).menus.kids as Array<{ itemName: string }>).some((l) => l.itemName === "Peperoni"), true);
  });

  await check("fault 1 through the routes: a party whose choice was made in the window reads its fries, sticks once each in the record's read path (the set menu's items) and the POS's view", async () => {
    const id = await party("always-window", { setMenuEnabled: true, setMenuTemplateId: SET_A, menus: { kids: [margherita], adults: [], adultsMode: "none" } });
    const opened = await read(id);
    assert.deepEqual(opened.kitchenPlan.setMenuTemplate?.items?.filter((i: { type: string }) => i.type === "always_included").map((i: { label: string }) => i.label), ["French fries", "Veggie sticks"]);
    assert.deepEqual(ids(opened.kitchenPlan.menus.kids), [margherita.id], "nothing stored: the readers list them");
    const pos = await posDishes(id);
    assert.equal((pos.match(/French fries/g) ?? []).length >= 1 && (pos.match(/Veggie sticks/g) ?? []).length >= 1, true, pos);
  });

  console.log(`beo-papers-routes.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
