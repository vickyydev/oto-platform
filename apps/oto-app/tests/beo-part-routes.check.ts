// seed: its own: two park groups of ZZ TEST rows, made here. Not a Playwright file. Boots
// the app's real routes (tests/harness/serve-routes.ts) and a stand-in platform, and needs
// a database whose otoapp schema the app's migrator has built (0064 included).
//
// SCRUM-1093 (BEO redesign story A; BUILD_PLAN.md 1, 2.1, 2.4, 2.9): the BEO's data and
// saving one part at a time, through the real routes.
//
//   - A1, the migration: an activity's "outside company" mark and an add-on's typed name
//     start off; words on a row the BEO makes are one per row and go with the party; a party
//     made now has no steps finished, and the migration stamped every party it found;
//   - the read answers each part's version (event, food, notes, programme); two reads agree;
//     a party stored the old way reads exactly as before, plus the versions;
//   - each part's route (event, food, notes) saves what its window holds, in one
//     transaction, and answers the part as stored with its new version; a Save of one part
//     never moves another's version; a field left out is not changed (a phone's allergy-only
//     Save leaves the kitchen plan as it was);
//   - a Save over a part that moved since its window opened is refused 409 BEO_PART_CHANGED,
//     "Changed elsewhere", or "Changed by <name> at <park time>" when the activity record
//     says who left the part at the version it has now; nothing of it is written;
//   - a body naming a field its window does not save, or a value the part cannot hold, is
//     refused 400 in words, and nothing is written;
//   - the Event window applies, changes and removes the package with its Save, changes the
//     add-ons, takes a typed name only on the "Other extra" line, refuses a host of another
//     park group and an end before the start, and writes the WhatsApp number with the form
//     the POS reads;
//   - the Notes window never touches the party's deposit, and the billing row it makes takes
//     the deposit the party already holds;
//   - A2: every writer stores the adults' mode beside the switch it writes: the Food window's
//     mode as chosen (Own, Same as kids, none), the editor's Save and the Day-of view's switch
//     as the switch says, a stored mode kept by a writer that names none, a new party's first
//     plan "not chosen", an older party's never;
//   - only managers of the party's own park group: staff 403, another park group 404;
//   - A4: each part's Save writes one beo_part_saved row in its own transaction (its park
//     group, park and author; the part, the versions it left, the fields it changed, the
//     guests and times it moved; never a number or a note's words), none for a Save that
//     changed nothing; the second of two tabs is refused "Changed by <the first tab's
//     author> at <park time>", and only a Save of that same part is named; the editor's Save
//     writes one row naming the parts it moved; a row the BEO makes hidden, and hidden rows
//     shown again, are recorded; every row is read in the Activity Logbook by its own park
//     group only;
//   - A5: the read answers the party's one Allergies value (the box, the Day-of view's
//     dietary notes, Special Requests' "Allergy:" lines), "none_recorded" when there is none;
//   - A6: the old timeline routes store what today's editor and Day-of view send and refuse,
//     in words, a body naming the BEO's own mark, a source key, a tick, the party or a login.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-part-routes.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { adultsModeOf } from "../shared/kitchenAdults";
import { noQuoteAnswer } from "./fixtures/till-billing";

// The AI approve module reads the app's config, which refuses to load without
// these (CI's step sets none). Static imports load first, so it comes in after
// they are set. The harness below sets its own.
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1093";
process.env.OBJECT_STORAGE ??= "local";
const { whatsappColumnsOf } = await import("../server/lib/beoAiApprove");

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-part-routes.check: DATABASE_URL is not set");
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
      // A party the POS has not billed: nothing paid, so no line is held as paid (SCRUM-1002).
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
await q("insert into tenants (id, name, slug) values ($1, $2, $3), ($4, $5, $6)", [tenant, `ZZ TEST 1093 ${run}`, `zz-1093-${run}`, otherTenant, `ZZ TEST 1093 other ${run}`, `zz-1093-o-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4), ($5, $6, $7, 'ZZ TEST', $8)", [branch, tenant, `ZZ TEST 1093 park ${run}`, randomUUID(), otherBranch, otherTenant, `ZZ TEST 1093 other park ${run}`, randomUUID()]);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
async function signInUser(label: string, role: string, fullName: string, ownTenant: string) {
  const id = randomUUID();
  const email = `zz-1093-${label}-${run}@example.com`;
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
    [id, ownTenant, ownTenant === tenant ? branch : otherBranch, `ZZ TEST ${nickname} ${run}`, `ZZ ${nickname}`, `zz-1093-${nickname.toLowerCase()}-${run}@example.com`],
  );
  return id;
}
const hostA = await employee("HostA");
const hostB = await employee("HostB");
const strangerHost = await employee("Stranger", otherTenant);

// The package, an add-on bought per party, and the "Other extra (type its price)" line (M4).
const pkg = randomUUID();
const addOnLine = randomUUID();
const typedLine = randomUUID();
const otherPkg = randomUUID();
await q(
  `insert into birthday_package_templates (id, tenant_id, name, base_price, kids_included, adults_included, hours, price_weekday, price_weekend, slips_time, branch_id, sort_order)
   values ($1, $2, $3, 1690000, 12, 4, 3, 1690000, 2090000, '11:00', $4, 1), ($5, $2, $6, 990000, 10, 2, 2, 990000, 1290000, '10:30', $4, 2)`,
  [pkg, tenant, `ZZ TEST Gold ${run}`, branch, otherPkg, `ZZ TEST Silver ${run}`],
);
await q(
  `insert into package_line_item_templates (id, package_template_id, category, label, qty_default, included, default_unit_price, billable_by_default, sort_order)
   values ($1, $2, 'other', 'ZZ TEST Balloon arch', 0, false, 50000, true, 1)`,
  [addOnLine, pkg],
);
await q(
  `insert into package_line_item_templates (id, package_template_id, category, label, qty_default, included, default_unit_price, billable_by_default, sort_order, name_typed_per_party)
   values ($1, $2, 'other', 'Other extra (type its price)', 0, false, 0, true, 2, true)`,
  [typedLine, pkg],
);
const foreignSetMenu = randomUUID();
await q("insert into beo_set_menu_templates (id, tenant_id, name, items) values ($1, $2, $3, '[]'::jsonb)", [foreignSetMenu, otherTenant, `ZZ TEST other set menu ${run}`]);

/** A party; `older`: one that existed at the release (the migration stamped its steps done). */
async function party(title: string, opts: { older?: boolean; prepayment?: number } = {}) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, prepayment_amount, prepayment_date)
     values ($1, $2, $3, 'birthday', $4, '2099-12-12', '14:00', '17:00', 12, 8, 'upcoming', $5, $6)`,
    [id, tenant, branch, `ZZ TEST Mila ${title} ${run}`, opts.prepayment ?? null, opts.prepayment ? "2099-11-23" : null],
  );
  if (opts.older) await q("update core_events set beo_steps_done_at = now() - interval '1 day' where id = $1", [id]);
  return id;
}
const line = (itemName: string, quantity: number, extra: Record<string, unknown> = {}) => ({ id: `zz_${itemName.replace(/\W+/g, "_")}_${randomBytes(2).toString("hex")}`, itemName, quantity, notes: "", included: false, price: 0, source: "extra", ...extra });
const kitchenOf = async (id: string) => (await q("select * from beo_kitchen_plans where event_id = $1", [id]))[0] ?? null;
const eventRow = async (id: string) => (await q("select * from core_events where id = $1", [id]))[0]!;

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
      OTOAPP_PROVISION_KEY: "zz-1093-key",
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
const EXPECTED_CHECKS = 25;

/** The BEO's activity rows of a party, oldest first, their metadata read. */
const beoRows = async (id: string, type = "beo_part_saved") =>
  (await q("select * from activity_log where activity_type = $1 and metadata_json like $2 order by created_at, id", [type, `%"eventId":"${id}"%`])).map((r) => ({ ...r, meta: JSON.parse(r.metadata_json) }));
/** "15:40": a row's time on the park's clock (the check's parks keep the app's default, Asia/Bangkok). */
const parkClock = (at: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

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
  const staffCall = await signedIn(staffUser.email);
  const otherCall = await signedIn(otherAdmin.email);
  const hostBCall = await signedIn(hostBUser.email);
  const versions = async (id: string) => {
    const read = await call("GET", `/api/events/${id}/beo`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body.partVersions as Record<"event" | "food" | "notes" | "programme", string>;
  };
  const savePart = (id: string, part: "event" | "food" | "notes", body: Record<string, unknown>, who: Call = call) => who("PUT", `/api/events/${id}/beo/parts/${part}`, body);

  await check("A1: the migration's columns and table: outside company and a typed add-on name start off; words are one per row and go with the party; a new party has no steps finished", async () => {
    const id = await party("migration");
    assert.equal((await eventRow(id)).beo_steps_done_at, null, "a party made now: its steps not finished");
    const act = randomUUID();
    await q("insert into beo_entertainment_items (id, event_id, tenant_id, custom_name, start_time) values ($1, $2, $3, 'ZZ TEST Magician', '15:00')", [act, id, tenant]);
    assert.equal((await q("select outside_company from beo_entertainment_items where id = $1", [act]))[0]!.outside_company, false);
    assert.equal((await q("select name_typed_per_party from package_line_item_templates where id = $1", [addOnLine]))[0]!.name_typed_per_party, false);
    assert.equal((await q("select name_typed_per_party from package_line_item_templates where id = $1", [typedLine]))[0]!.name_typed_per_party, true);
    await q("insert into beo_timeline_step_words (event_id, source_key, words, updated_by_user_id) values ($1, 'guests_arrive', 'ZZ TEST photos at the photo zone', $2)", [id, admin.id]);
    await assert.rejects(
      q("insert into beo_timeline_step_words (event_id, source_key, words) values ($1, 'guests_arrive', 'ZZ TEST twice')", [id]),
      /beo_timeline_step_words_event_source_key/,
    );
    await q("delete from core_events where id = $1", [id]);
    assert.equal((await q("select count(*)::int as n from beo_timeline_step_words where event_id = $1", [id]))[0]!.n, 0, "the words go with the party");
    // Every party the migration found was stamped done, so it opens as a record (BUILD_PLAN R2).
    const sql = readFileSync(join(APP_DIR, "migrations", "0064_beo_parts_data.sql"), "utf8");
    assert.match(sql, /UPDATE "core_events" SET "beo_steps_done_at" = now\(\) WHERE "beo_steps_done_at" IS NULL;/);
    assert.doesNotMatch(sql, /"public"\./, "no schema-qualified names (migrations/README.md)");
    assert.doesNotMatch(sql, /\bDROP\b|\bRENAME\b/i, "expand only");
  });

  await check("the read answers each part's version; two reads agree; an older party stored the old way reads as before plus the versions", async () => {
    const id = await party("older read", { older: true });
    const oldMenus = { kids: [line("Margherita", 2, { source: "set_menu", groupId: "g1" })], adults: [line("Pad Thai", 4)], kidsFoodTime: "14:45", adultsFoodTime: "", cakePrice: 800, cakeIncluded: true };
    await q("insert into beo_kitchen_plans (event_id, menus, cake_mode, cake_time) values ($1, $2::jsonb, 'EXTERNAL', '16:00')", [id, JSON.stringify(oldMenus)]);
    await q("insert into beo_bar_plans (event_id, service_time, items) values ($1, '14:30', $2::jsonb)", [id, JSON.stringify([line("Orange juice", 12)])]);
    await q("insert into beo_event_billing (event_id, add_ons) values ($1, $2::jsonb)", [id, JSON.stringify({ partyDetails: { packageName: "ZZ TEST POS name", items: [{ id: "r1", description: "ZZ TEST photo frame", type: "extra", price: 0, notes: "" }], notes: "ZZ TEST POS note" } })]);
    await q("insert into beo_timeline_items (event_id, label, offset_from_start_minutes, is_system_generated) values ($1, 'ZZ TEST Cake and celebration', 120, false)", [id]);
    const first = await call("GET", `/api/events/${id}/beo`);
    const second = await call("GET", `/api/events/${id}/beo`);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    for (const part of ["event", "food", "notes", "programme"]) {
      assert.match(first.body.partVersions[part], /^[0-9a-f]{64}$/, part);
      assert.equal(first.body.partVersions[part], second.body.partVersions[part], `${part}: two reads agree`);
    }
    // The older party reads as it did: its menus as stored (no key added by a read), its adults' own menu.
    assert.deepEqual(first.body.kitchenPlan.menus, oldMenus);
    assert.equal(adultsModeOf(first.body.kitchenPlan.menus, first.body), "own");
    assert.equal(first.body.partyDetails.notes, "ZZ TEST POS note");
    assert.equal(first.body.timeline.length, 1);
    assert.deepEqual(await kitchenOf(id).then((k) => k!.menus), oldMenus, "a read writes nothing");
  });

  await check("A3 Food & Drinks: the window's Save writes allergies, kitchen notes, the kids', the adults' own (mode Own), the bar, the cake and the setup; answers the part and its version; no other part's version moves", async () => {
    const id = await party("food", { older: true });
    const v0 = await versions(id);
    const kids = [line("Margherita", 2), line("Chicken Fried Rice", 3)];
    const adults = [line("Pad Thai", 4), line("Spring Rolls", 2)];
    const res = await savePart(id, "food", {
      version: v0.food,
      allergies: "ZZ TEST one child allergic to peanuts",
      kitchenNotes: "ZZ TEST cut the grapes in half",
      kids: { lines: kids, foodTime: "14:45" },
      adults: { mode: "own", lines: adults, foodTime: "15:30" },
      bar: { serviceTime: "14:30", items: [line("Orange juice", 12)] },
      cake: { mode: "EXTERNAL", time: "16:00", notes: "ZZ TEST own cake" },
      setup: { readyBy: "13:30", decoration: "ZZ TEST balloons", tasks: [{ id: "t1", itemLabel: "ZZ TEST table cloth", notes: "" }], notes: "ZZ TEST setup note" },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.part, "food");
    const v1 = await versions(id);
    assert.equal(res.body.version, v1.food, "the answer's version is the part's version now");
    assert.notEqual(v1.food, v0.food);
    assert.deepEqual([v1.event, v1.notes, v1.programme], [v0.event, v0.notes, v0.programme], "no other part moved");
    assert.deepEqual(res.body.partVersions, v1);
    assert.deepEqual(res.body.paidLinesKept, []);
    assert.equal(res.body.additionalBilling.status, "plan_only");
    assert.ok(res.body.changed.includes("allergiesNotes") && res.body.changed.includes("kitchenPlan") && res.body.changed.includes("barPlan"), JSON.stringify(res.body.changed));
    const ev = await eventRow(id);
    assert.equal(ev.allergies_notes, "ZZ TEST one child allergic to peanuts");
    assert.equal(ev.decoration, "ZZ TEST balloons");
    const kp = (await kitchenOf(id))!;
    assert.equal(kp.kitchen_notes, "ZZ TEST cut the grapes in half");
    assert.deepEqual(kp.menus.kids.map((l: { itemName: string }) => l.itemName), ["Margherita", "Chicken Fried Rice"]);
    assert.deepEqual(kp.menus.adults.map((l: { itemName: string }) => l.itemName), ["Pad Thai", "Spring Rolls"]);
    assert.equal(kp.menus.adultsMode, "own");
    assert.equal(kp.menus.adultsDiffer, true, "the switch the POS reads, on with Own");
    assert.equal(kp.menus.kidsFoodTime, "14:45");
    assert.equal(kp.cake_mode, "EXTERNAL");
    assert.equal(kp.cake_time, "16:00");
    const bar = (await q("select * from beo_bar_plans where event_id = $1", [id]))[0]!;
    assert.equal(bar.service_time, "14:30");
    const setup = (await q("select * from beo_setup_plans where event_id = $1", [id]))[0]!;
    assert.equal(setup.setup_tasks.readyBy, "13:30");
    assert.equal(setup.setup_notes, "ZZ TEST setup note");
    // The timeline builder ran, as after the editor's Save.
    const keys = (await q("select source_key from beo_timeline_items where event_id = $1 and is_system_generated", [id])).map((r) => r.source_key);
    for (const key of ["bar_service", "kids_food", "adults_food", "cake", "setup_ready"]) assert.ok(keys.includes(key), `${key} in ${keys.join(", ")}`);
  });

  await check("A3 + A4: two tabs on Food & Drinks: the second tab's Save is refused 409 'Changed by ZZ TEST Host A at <park time>', the row the first tab's Save wrote; nothing of it is written", async () => {
    const id = await party("two tabs", { older: true });
    const opened = (await versions(id)).food;
    const tabOne = await savePart(id, "food", { version: opened, allergies: "ZZ TEST tab one" });
    assert.equal(tabOne.status, 200, JSON.stringify(tabOne.body));
    const tabTwo = await savePart(id, "food", { version: opened, allergies: "ZZ TEST tab two", kitchenNotes: "ZZ TEST must not be written" }, hostBCall);
    assert.equal(tabTwo.status, 409, JSON.stringify(tabTwo.body));
    assert.equal(tabTwo.body.code, "BEO_PART_CHANGED");
    const [row] = await beoRows(id);
    assert.ok(row, "the first tab's Save wrote its row");
    assert.equal(tabTwo.body.error, `Changed by ZZ TEST Host A at ${parkClock(row!.created_at)}`);
    assert.equal(tabTwo.body.changedBy, "ZZ TEST Host A");
    assert.equal(new Date(tabTwo.body.changedAt).getTime(), new Date(row!.created_at).getTime());
    assert.equal(tabTwo.body.part, "food");
    assert.equal(tabTwo.body.version, tabOne.body.version, "the refusal names the version the part has now");
    assert.equal((await eventRow(id)).allergies_notes, "ZZ TEST tab one");
    assert.equal(await kitchenOf(id), null, "no kitchen plan made by the refused Save");
    assert.equal((await beoRows(id)).length, 1, "a refused Save writes no row");
  });

  await check("A3: a part moved by a writer that keeps no row is refused 'Changed elsewhere'; the refusal names who left the part at its version now, at the park's time ('Changed by ZZ TEST Host A at 15:40'); a row of an older version names nobody", async () => {
    const id = await party("named", { older: true });
    const opened = (await versions(id)).food;
    // A writer that keeps no row (as the Day-of view's notes box, or the parent's set-menu answer).
    await q("update core_events set allergies_notes = 'ZZ TEST sesame' where id = $1", [id]);
    const now = (await versions(id)).food;
    assert.notEqual(now, opened);
    const meta = (food: string) => JSON.stringify({ eventId: id, part: "food", partVersions: { food } });
    // An activity row that left the part at an OLDER version (the first window's) is not this change.
    await q("insert into activity_log (tenant_id, branch_id, activity_type, summary_text, metadata_json, created_by, created_at) values ($1, $2, 'beo_part_saved', 'ZZ TEST older save', $3, $4, '2026-12-02 08:10:00')", [tenant, branch, meta(opened), staffUser.id]);
    assert.equal((await savePart(id, "food", { version: opened, allergies: "ZZ TEST late" })).body.error, "Changed elsewhere");
    // The row the part's Save of 15:40 (08:40 UTC, park time Asia/Bangkok) wrote, with the version it left.
    await q("insert into activity_log (tenant_id, branch_id, activity_type, summary_text, metadata_json, created_by, created_at) values ($1, $2, 'beo_part_saved', 'ZZ TEST save', $3, $4, '2026-12-02 08:40:00')", [tenant, branch, meta(now), admin.id]);
    const refused = await savePart(id, "food", { version: opened, allergies: "ZZ TEST late" });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, "Changed by ZZ TEST Host A at 15:40");
    assert.equal(refused.body.changedBy, "ZZ TEST Host A");
    assert.equal((await eventRow(id)).allergies_notes, "ZZ TEST sesame");
    // A row that saved ANOTHER part, though its versions name this part's version now, is not this change.
    await q("insert into activity_log (tenant_id, branch_id, activity_type, summary_text, metadata_json, created_by, created_at) values ($1, $2, 'beo_part_saved', 'ZZ TEST event save', $3, $4, '2026-12-02 08:50:00')", [tenant, branch, JSON.stringify({ eventId: id, part: "event", partVersions: { food: now } }), hostBUser.id]);
    assert.equal((await savePart(id, "food", { version: opened, allergies: "ZZ TEST late" })).body.error, "Changed by ZZ TEST Host A at 15:40");
    // Another park group's row with the same words never names anyone here.
    const other = await party("named other", { older: true });
    assert.equal((await savePart(other, "food", { version: "0".repeat(64), allergies: "x" })).body.error, "Changed elsewhere");
  });

  await check("A3 Food & Drinks refusals in words, nothing written: a field the window does not save, adults' dishes without their own menu, a slips time with no package, another park group's set menu, a bad count", async () => {
    const id = await party("food refusals", { older: true });
    const v = await versions(id);
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ version: v.food, cakePrice: 800 }, /^The Food & Drinks part was not saved: it does not save "cakePrice"\.$/],
      [{ version: v.food, kids: { lines: [], adultsDiffer: true } }, /it does not save "adultsDiffer"/],
      [{ version: v.food, adults: { mode: "same", lines: [line("Pad Thai", 4)] } }, /the adults' dishes are kept only with a menu of their own/],
      [{ version: v.food, adults: { mode: "everything" } }, /the adults' food is their own menu, the same as the kids', none, or not chosen yet/],
      [{ version: v.food, kids: { lines: [{ itemName: "Margherita", quantity: "two" }] } }, /line 1 of the kids' menu: the count is a number/],
      [{ version: v.food, bar: { serviceTime: "half past two" } }, /the bar's time is a time such as 14:00, or empty/],
      [{ version: v.food, slipsTime: "11:00" }, /^This party has no package, so it has no slips time of its own\.$/],
      [{ version: v.food, setMenu: { enabled: true, templateId: foreignSetMenu } }, /^The set menu is not one of the park's set menus\.$/],
      [{ allergies: "ZZ TEST no version" }, /the version this window opened with is missing/],
    ];
    for (const [body, words] of cases) {
      const res = await savePart(id, "food", body);
      assert.equal(res.status, 400, `${JSON.stringify(body)} -> ${JSON.stringify(res.body)}`);
      assert.match(res.body.error, words);
    }
    assert.deepEqual(await versions(id), v, "nothing written");
    assert.equal(await kitchenOf(id), null);
  });

  await check("A3 Food & Drinks: a field left out is not changed: the phone's allergy-only Save leaves the kitchen plan exactly as it was", async () => {
    const id = await party("phone", { older: true });
    const saved = await savePart(id, "food", { version: (await versions(id)).food, kids: { lines: [line("Margherita", 2)], foodTime: "14:45" }, adults: { mode: "none" } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const before = (await kitchenOf(id))!;
    const phone = await savePart(id, "food", { version: saved.body.version, allergies: "ZZ TEST gluten" });
    assert.equal(phone.status, 200, JSON.stringify(phone.body));
    const after = (await kitchenOf(id))!;
    assert.deepEqual(after.menus, before.menus);
    assert.equal(String(after.updated_at), String(before.updated_at), "the kitchen plan not even rewritten");
    assert.equal((await eventRow(id)).allergies_notes, "ZZ TEST gluten");
    assert.deepEqual(phone.body.changed, ["allergiesNotes"]);
  });

  await check("A2 through the Food window: Own, then Same as kids (the adults' list emptied, the switch off), then No adults' food; each reads back as chosen", async () => {
    const id = await party("modes", { older: true });
    let version = (await versions(id)).food;
    const kidsLines = [line("Margherita", 2)];
    for (const [mode, adults, differ] of [["own", [line("Pad Thai", 4)], true], ["same", [], false], ["none", [], false], ["own", [], true]] as const) {
      const res = await savePart(id, "food", { version, kids: { lines: kidsLines }, adults: { mode, ...(mode === "own" ? { lines: adults } : {}) } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      version = res.body.version;
      const kp = (await kitchenOf(id))!;
      assert.equal(kp.menus.adultsMode, mode);
      assert.equal(kp.menus.adultsDiffer, differ);
      assert.equal(kp.menus.adults.length, adults.length);
      assert.equal(adultsModeOf(kp.menus, await eventRow(id).then((e) => ({ beoStepsDoneAt: e.beo_steps_done_at }))), mode);
    }
  });

  await check("A3 Event: the window's Save writes the party's fields, both hosts, the package applied with its Save, an add-on's count, the typed name and price of the 'Other extra' line; the WhatsApp number with the form the POS reads", async () => {
    const id = await party("event", { older: true });
    const v0 = await versions(id);
    const raw = "+66 00 000 0000";
    const res = await savePart(id, "event", {
      version: v0.event,
      event: {
        title: `ZZ TEST Mila turns 6 ${run}`, eventDate: "2099-12-19", startTime: "15:00", endTime: "18:00", locationText: "ZZ TEST Party room 2",
        childName: "ZZ TEST Mila", kidTurningAge: 6, numChildren: 14, numAdults: 9, expectedExtraKids: 2, expectedExtraAdults: 3, socksArrangement: "guests",
        bookingName: "ZZ TEST Family", whatsappPhoneRaw: raw,
      },
      partyHost: { type: "employee", id: hostA },
      secondHost: { type: "employee", id: hostB },
      package: { templateId: pkg },
      addOns: [{ templateLineId: addOnLine, qty: 2 }, { templateLineId: typedLine, label: "ZZ TEST Magician, outside company", unitPrice: 150000 }],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.part, "event");
    const v1 = await versions(id);
    assert.equal(res.body.version, v1.event);
    assert.deepEqual([v1.notes, v1.programme], [v0.notes, v0.programme], "notes and programme did not move");
    const ev = await eventRow(id);
    assert.deepEqual(
      [ev.event_date, ev.start_time, ev.end_time, ev.location_text, ev.child_name, ev.kid_turning_age, ev.num_children, ev.num_adults, ev.expected_extra_kids, ev.socks_arrangement, ev.booking_name],
      ["2099-12-19", "15:00", "18:00", "ZZ TEST Party room 2", "ZZ TEST Mila", 6, 14, 9, 2, "guests", "ZZ TEST Family"],
    );
    const phone = whatsappColumnsOf(raw);
    assert.deepEqual([ev.whatsapp_phone_raw, ev.whatsapp_phone_e164, ev.whatsapp_parse_valid], [raw, phone.whatsappPhoneE164, phone.whatsappParseValid]);
    assert.equal(ev.updated_by_user_id, admin.id);
    const host = (await q("select * from beo_party_host_assignments where event_id = $1", [id]))[0]!;
    assert.deepEqual([host.assigned_employee_id, host.backup_employee_id, host.assignment_mode], [hostA, hostB, "INDIVIDUAL"]);
    const snapshot = (await q("select * from beo_package_snapshots where event_id = $1", [id]))[0]!;
    assert.equal(snapshot.template_id, pkg);
    const items = await q("select * from beo_package_snapshot_items where snapshot_id = $1 order by sort_order", [snapshot.id]);
    assert.deepEqual(items.map((i) => [i.label, i.qty, i.unit_price]), [["ZZ TEST Balloon arch", 2, 50000], ["ZZ TEST Magician, outside company", 0, 150000]]);
    assert.equal(res.body.packageSnapshot.items.length, 2, "the answer is the part as stored");
    // The same package again changes nothing; a change of package re-applies; none removes it.
    const again = await savePart(id, "event", { version: res.body.version, package: { templateId: pkg } });
    assert.equal(again.status, 200);
    assert.equal(again.body.version, res.body.version, "the same package: nothing changed");
    const changed = await savePart(id, "event", { version: again.body.version, package: { templateId: otherPkg } });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal((await q("select template_id from beo_package_snapshots where event_id = $1", [id]))[0]!.template_id, otherPkg);
    const removed = await savePart(id, "event", { version: changed.body.version, package: null });
    assert.equal(removed.status, 200);
    assert.equal((await q("select count(*)::int as n from beo_package_snapshots where event_id = $1", [id]))[0]!.n, 0);
    assert.equal(removed.body.packageSnapshot, null);
  });

  await check("A3 Event refusals in words, nothing written: an end before the start, an emptied start, a host of another park group, a typed name on an add-on of the package, an add-on with no package, a field the window does not save, a stale version", async () => {
    const id = await party("event refusals", { older: true });
    const first = await savePart(id, "event", { version: (await versions(id)).event, package: { templateId: pkg } });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const v = await versions(id);
    const cases: [Record<string, unknown>, number, RegExp][] = [
      [{ version: v.event, event: { startTime: "15:00", endTime: "14:00" } }, 400, /^End time must be after start time$/],
      [{ version: v.event, event: { endTime: "13:00" } }, 400, /^End time must be after start time$/],
      [{ version: v.event, event: { startTime: "" } }, 400, /^A party needs a start time$/],
      [{ version: v.event, event: { startTime: "3pm" } }, 400, /^The start time must be a time as HH:MM/],
      [{ version: v.event, partyHost: { type: "employee", id: strangerHost } }, 400, /^The party host is not on the park's staff list\.$/],
      [{ version: v.event, secondHost: { type: "role", id: randomUUID() } }, 400, /the second host is a member of staff or a login/],
      [{ version: v.event, addOns: [{ templateLineId: addOnLine, label: "ZZ TEST renamed" }] }, 400, /takes its name from the package; only the "Other extra" line takes a name typed on the party/],
      [{ version: v.event, addOns: [{ id: randomUUID(), qty: 1 }] }, 400, /^An add-on of this Save is not on the party's package\.$/],
      [{ version: v.event, addOns: [{ templateLineId: addOnLine, qty: -1 }] }, 400, /the add-on's quantity is 0 or more/],
      [{ version: v.event, event: { activities: "ZZ TEST games" } }, 400, /^The Event part was not saved: it does not save "activities"\.$/],
      [{ version: v.event, event: { prepaymentAmount: 3000 } }, 400, /it does not save "prepaymentAmount"/],
      [{ version: v.event, event: { socksArrangement: "pay_at_reception" } }, 400, /^The socks arrangement must be one of/],
      [{ version: v.event, package: { templateId: randomUUID() } }, 400, /^The package is not one of the park's packages\.$/],
      // The package applied above is this part's version now, and its Save's row says who applied it.
      [{ version: "f".repeat(64), event: { title: "ZZ TEST stale" } }, 409, /^Changed by ZZ TEST Host A at \d\d:\d\d$/],
    ];
    for (const [body, status, words] of cases) {
      const res = await savePart(id, "event", body);
      assert.equal(res.status, status, `${JSON.stringify(body)} -> ${JSON.stringify(res.body)}`);
      assert.match(res.body.error, words);
    }
    assert.deepEqual(await versions(id), v, "nothing written");
    const noPackage = await party("no package", { older: true });
    const res = await savePart(noPackage, "event", { version: (await versions(noPackage)).event, addOns: [{ templateLineId: addOnLine, qty: 1 }] });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "This party has no package, so it has no add-ons to change.");
  });

  await check("A3 Notes: requests and notes for the team, the final message and the reminders (not billed) saved; the party's deposit and its older POS notes untouched", async () => {
    const id = await party("notes", { older: true, prepayment: 3000 });
    const details = { packageName: "ZZ TEST POS name", items: [{ id: "r1", description: "ZZ TEST frame", type: "included", price: 0, notes: "" }], notes: "ZZ TEST POS note", prepaymentReceived: 3000, depositDate: "2099-11-23" };
    await q("insert into beo_event_billing (event_id, add_ons, deposit_paid, deposit_paid_amount) values ($1, $2::jsonb, true, 3000)", [id, JSON.stringify({ partyDetails: details, prebookingDeposit: { provider: "zz" } })]);
    const v0 = await versions(id);
    const depositBefore = (await call("GET", `/api/events/${id}/beo`)).body.oneDeposit;
    const res = await savePart(id, "notes", {
      version: v0.notes,
      requests: "ZZ TEST a photo with the magician",
      finalMessage: "ZZ TEST confirmed: Sat 19 Dec 15:00",
      reminders: [{ id: "r1", description: "ZZ TEST frame for the photos" }, { id: "r2", description: "ZZ TEST candles", notes: "ZZ TEST six" }],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const v1 = await versions(id);
    assert.equal(res.body.version, v1.notes);
    assert.deepEqual([v1.event, v1.food, v1.programme], [v0.event, v0.food, v0.programme]);
    const ev = await eventRow(id);
    assert.deepEqual([ev.special_requests, ev.internal_staff_notes], ["ZZ TEST a photo with the magician", "ZZ TEST confirmed: Sat 19 Dec 15:00"]);
    const billing = (await q("select * from beo_event_billing where event_id = $1", [id]))[0]!;
    assert.deepEqual(billing.add_ons.partyDetails.items, [
      { id: "r1", description: "ZZ TEST frame for the photos", type: "included", price: 0, notes: "" },
      { id: "r2", description: "ZZ TEST candles", type: "extra", price: 0, notes: "ZZ TEST six" },
    ]);
    for (const key of ["packageName", "notes", "prepaymentReceived", "depositDate"] as const) assert.equal(billing.add_ons.partyDetails[key], details[key], key);
    assert.deepEqual(billing.add_ons.prebookingDeposit, { provider: "zz" });
    assert.deepEqual([billing.deposit_paid, billing.deposit_paid_amount], [true, 3000]);
    assert.deepEqual((await call("GET", `/api/events/${id}/beo`)).body.oneDeposit, depositBefore, "the deposit as it was");
    assert.equal(res.body.posNotes, "ZZ TEST POS note");
    // A stale window is refused.
    const stale = await savePart(id, "notes", { version: v0.notes, requests: "ZZ TEST stale" });
    assert.equal(stale.status, 409);
    assert.equal((await eventRow(id)).special_requests, "ZZ TEST a photo with the magician");
  });

  await check("A3 Notes: the billing row a reminder makes takes the deposit the party already holds (SCRUM-840); the deposit read is unchanged", async () => {
    const id = await party("notes new billing", { older: true, prepayment: 2500 });
    const before = (await call("GET", `/api/events/${id}/beo`)).body.oneDeposit;
    assert.equal(before.amountThb, 2500);
    const res = await savePart(id, "notes", { version: (await versions(id)).notes, reminders: [{ id: "r1", description: "ZZ TEST balloons to collect" }] });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual((await call("GET", `/api/events/${id}/beo`)).body.oneDeposit, before);
    const ev = await eventRow(id);
    assert.equal(ev.prepayment_amount, 2500, "the party's own deposit untouched");
    assert.equal(res.body.reminders.length, 1);
  });

  await check("A3 Notes refusals: a field the window does not save (the deposit among them), a reminder that is not one", async () => {
    const id = await party("notes refusals", { older: true });
    const v = await versions(id);
    for (const [body, words] of [
      [{ version: v.notes, prepaymentReceived: 3000 }, /^The Notes part was not saved: it does not save "prepaymentReceived"\.$/],
      [{ version: v.notes, reminders: [{ id: "r1", description: "x", price: 500 }] }, /it does not save "price"/],
      [{ version: v.notes, reminders: "ZZ TEST" }, /the reminders are a list/],
      [{ version: v.notes, requests: 5 }, /the requests and notes for the team is text/],
    ] as const) {
      const res = await savePart(id, "notes", body as Record<string, unknown>);
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.match(res.body.error, words);
    }
    assert.deepEqual(await versions(id), v);
  });

  await check("A3 permissions: staff who are not managers are refused 403; another park group's admin 404; nothing written", async () => {
    const id = await party("permissions", { older: true });
    const v = await versions(id);
    for (const part of ["event", "food", "notes"] as const) {
      const body = part === "event" ? { version: v.event, event: { title: "ZZ TEST no" } } : part === "food" ? { version: v.food, allergies: "ZZ TEST no" } : { version: v.notes, requests: "ZZ TEST no" };
      assert.equal((await savePart(id, part, body, staffCall)).status, 403, `${part}: staff`);
      const other = await savePart(id, part, body, otherCall);
      assert.equal(other.status, 404, `${part}: another park group`);
      assert.equal(other.body.error, "Event not found");
    }
    assert.equal((await call("PUT", `/api/events/${randomUUID()}/beo/parts/food`, { version: "x", allergies: "x" })).status, 404, "no such party");
    assert.deepEqual(await versions(id), v);
  });

  await check("A2 older parties through the editor's own Save (PUT /beo): the switch as it says, and the mode beside it: on is Own, off is Same as kids; a Save that names neither keeps the stored mode", async () => {
    const id = await party("older editor", { older: true });
    await q("insert into beo_kitchen_plans (event_id, menus) values ($1, $2::jsonb)", [id, JSON.stringify({ kids: [line("Margherita", 2)], adults: [line("Pad Thai", 4)] })]);
    assert.equal(adultsModeOf((await kitchenOf(id))!.menus, { beoStepsDoneAt: (await eventRow(id)).beo_steps_done_at }), "own", "stored the old way: read as before");
    const editorSave = (menus: Record<string, unknown>) =>
      call("PUT", `/api/events/${id}/beo`, { kitchenPlan: { foodRequired: true, cakeMode: "NONE", setMenuEnabled: false, setMenuTemplateId: null, menus, serviceSchedule: [] } });
    let res = await editorSave({ kids: [line("Margherita", 2)], adults: [line("Pad Thai", 4)], adultsDiffer: true, kidsFoodTime: "", adultsFoodTime: "" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([(await kitchenOf(id))!.menus.adultsDiffer, (await kitchenOf(id))!.menus.adultsMode], [true, "own"]);
    res = await editorSave({ kids: [line("Margherita", 2)], adults: [], adultsDiffer: false, kidsFoodTime: "", adultsFoodTime: "" });
    assert.equal(res.status, 200);
    assert.deepEqual([(await kitchenOf(id))!.menus.adultsDiffer, (await kitchenOf(id))!.menus.adultsMode], [false, "same"]);
    // "No adults' food" chosen in the record, then the editor's Save with its switch off: the mode stays.
    const v = (await versions(id)).food;
    assert.equal((await savePart(id, "food", { version: v, adults: { mode: "none" } })).status, 200);
    res = await editorSave({ kids: [line("Margherita", 2)], adults: [], adultsDiffer: false, kidsFoodTime: "", adultsFoodTime: "" });
    assert.equal(res.status, 200);
    assert.deepEqual([(await kitchenOf(id))!.menus.adultsDiffer, (await kitchenOf(id))!.menus.adultsMode], [false, "none"]);
    // The Day-of view's switch turned on (PUT …/kitchen-plan, the stored menus sent back with the switch): Own.
    const stored = (await kitchenOf(id))!.menus;
    const dayOf = await call("PUT", `/api/events/${id}/beo/kitchen-plan`, { menus: { ...stored, adults: [line("Margherita", 2)], adultsDiffer: true } });
    assert.equal(dayOf.status, 200, JSON.stringify(dayOf.body));
    assert.deepEqual([(await kitchenOf(id))!.menus.adultsDiffer, (await kitchenOf(id))!.menus.adultsMode], [true, "own"]);
    // A mode that is no mode is refused in words by the Day-of view's door.
    const bad = await call("PUT", `/api/events/${id}/beo/kitchen-plan`, { menus: { ...stored, adultsMode: "maybe" } });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /the adults' food is their own menu, the same as the kids', none, or not chosen yet/);
  });

  await check("A2 a new party (its steps not finished): its first plan with nothing chosen is 'not chosen'; an older party's first plan is Same as kids", async () => {
    const fresh = await party("new party");
    const older = await party("older first plan", { older: true });
    for (const [id, mode] of [[fresh, "unset"], [older, "same"]] as const) {
      const res = await call("PUT", `/api/events/${id}/beo`, { kitchenPlan: { foodRequired: true, cakeMode: "NONE", setMenuEnabled: false, setMenuTemplateId: null, menus: { kids: [line("Margherita", 2)], adults: [], adultsDiffer: false, kidsFoodTime: "", adultsFoodTime: "" }, serviceSchedule: [] } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const kp = (await kitchenOf(id))!;
      assert.deepEqual([kp.menus.adultsMode, kp.menus.adultsDiffer], [mode, false]);
      const read = await call("GET", `/api/events/${id}/beo`);
      assert.equal(adultsModeOf(read.body.kitchenPlan.menus, read.body), mode);
    }
    // A new party with no kitchen plan at all reads "not chosen"; an older one Same as kids.
    const bare = await call("GET", `/api/events/${await party("new bare")}/beo`);
    assert.equal(adultsModeOf(bare.body.kitchenPlan?.menus, bare.body), "unset");
  });

  await check("older parties keep working: a part's Save on a party stored the old way touches only its own rows; the editor's Save still saves it", async () => {
    const id = await party("older untouched", { older: true });
    const oldMenus = { kids: [line("Margherita", 2)], adults: [line("Pad Thai", 4)], kidsFoodTime: "14:45" };
    await q("insert into beo_kitchen_plans (event_id, menus) values ($1, $2::jsonb)", [id, JSON.stringify(oldMenus)]);
    const before = (await kitchenOf(id))!;
    const v = await versions(id);
    assert.equal((await savePart(id, "notes", { version: v.notes, requests: "ZZ TEST quiet corner" })).status, 200);
    assert.equal((await savePart(id, "event", { version: v.event, event: { title: `ZZ TEST older renamed ${run}` } })).status, 200);
    const after = (await kitchenOf(id))!;
    assert.deepEqual(after.menus, oldMenus, "the kitchen plan stored the old way, unchanged");
    assert.equal(String(after.updated_at), String(before.updated_at));
    assert.equal((await versions(id)).food, v.food);
    const editor = await call("PUT", `/api/events/${id}/beo`, { event: { title: `ZZ TEST older editor ${run}` } });
    assert.equal(editor.status, 200, JSON.stringify(editor.body));
    assert.equal((await eventRow(id)).title, `ZZ TEST older editor ${run}`);
  });

  await check("the editor's Save is unchanged: it still spreads the event fields it always took and keeps its own deposit rules", async () => {
    const id = await party("editor", { older: true });
    const res = await call("PUT", `/api/events/${id}/beo`, { event: { activities: "ZZ TEST games", specialRequests: "ZZ TEST still here" } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const ev = await eventRow(id);
    assert.deepEqual([ev.activities, ev.special_requests], ["ZZ TEST games", "ZZ TEST still here"]);
    assert.ok(res.body.oneDeposit, "the editor's answer as before");
  });

  await check("A4: each part's Save writes one beo_part_saved row: its park group, park and author; { eventId, part, partVersions (the Save's answer's), fields (its `changed`) }, the guests and times it moved before and after; no number and no words of the notes; a Save that changes nothing writes none", async () => {
    const id = await party("records", { older: true });
    const v0 = await versions(id);
    const raw = "+66 00 000 0000";
    const event = await savePart(id, "event", { version: v0.event, event: { startTime: "15:00", endTime: "18:00", numChildren: 14, bookingName: "ZZ TEST Family", whatsappPhoneRaw: raw } });
    assert.equal(event.status, 200, JSON.stringify(event.body));
    const food = await savePart(id, "food", { version: v0.food, allergies: "ZZ TEST peanuts", kids: { lines: [line("Margherita", 2)], foodTime: "14:45" }, adults: { mode: "none" }, bar: { serviceTime: "14:30" } });
    assert.equal(food.status, 200, JSON.stringify(food.body));
    const notes = await savePart(id, "notes", { version: v0.notes, requests: "ZZ TEST a photo with the magician", reminders: [{ id: "r1", description: "ZZ TEST candles" }] });
    assert.equal(notes.status, 200, JSON.stringify(notes.body));
    const rows = await beoRows(id);
    assert.deepEqual(rows.map((r) => r.meta.part), ["event", "food", "notes"]);
    for (const [row, answer] of [[rows[0], event], [rows[1], food], [rows[2], notes]] as const) {
      assert.deepEqual([row!.tenant_id, row!.branch_id, row!.created_by, row!.meta.eventId], [tenant, branch, admin.id, id]);
      assert.deepEqual(row!.meta.partVersions, answer.body.partVersions, "the versions the Save left: its answer's");
      assert.deepEqual(row!.meta.fields, answer.body.changed, "the fields it changed: its answer's");
    }
    assert.deepEqual(event.body.changed, ["startTime", "endTime", "numChildren", "bookingName", "whatsappPhoneRaw"]);
    assert.deepEqual([rows[0]!.meta.before, rows[0]!.meta.after], [{ startTime: "14:00", endTime: "17:00", numChildren: 12 }, { startTime: "15:00", endTime: "18:00", numChildren: 14 }]);
    assert.deepEqual([rows[1]!.meta.before, rows[1]!.meta.after], [{ kidsFoodTime: null, barTime: null }, { kidsFoodTime: "14:45", barTime: "14:30" }]);
    assert.ok(!("before" in rows[2]!.meta), "the notes hold no guests or times");
    const title = (await eventRow(id)).title;
    assert.equal(rows[0]!.summary_text, `BEO "${title}": Event saved (start time, end time, kids, booking name, WhatsApp number)`);
    assert.equal(rows[1]!.summary_text, `BEO "${title}": Food & Drinks saved (allergies, kitchen plan, bar)`);
    assert.equal(rows[2]!.summary_text, `BEO "${title}": Notes saved (requests and notes for the team, reminders)`);
    const written = JSON.stringify(rows.map((r) => [r.summary_text, r.metadata_json]));
    for (const words of ["00 000 0000", "+66", "magician", "peanuts", "candles"]) assert.ok(!written.includes(words), `"${words}" is not in a row`);
    // A Save that changes nothing changes no version and writes no row.
    const again = await savePart(id, "event", { version: event.body.version, event: { startTime: "15:00", numChildren: 14 } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual([again.body.changed, again.body.version], [[], event.body.version]);
    assert.equal((await beoRows(id)).length, 3);
  });

  await check("A4: the refusal names only a Save of that part: Host B's Event Save after Host A's Food Save leaves a stale Food window naming Host A, a stale Event window naming Host B", async () => {
    const id = await party("cross", { older: true });
    const v0 = await versions(id);
    assert.equal((await savePart(id, "food", { version: v0.food, allergies: "ZZ TEST kiwi" })).status, 200);
    assert.equal((await savePart(id, "event", { version: v0.event, event: { numAdults: 10 } }, hostBCall)).status, 200);
    const staleFood = await savePart(id, "food", { version: v0.food, allergies: "ZZ TEST stale" }, hostBCall);
    assert.equal(staleFood.status, 409);
    assert.match(staleFood.body.error, /^Changed by ZZ TEST Host A at \d\d:\d\d$/);
    const staleEvent = await savePart(id, "event", { version: v0.event, event: { numAdults: 11 } });
    assert.equal(staleEvent.status, 409);
    assert.match(staleEvent.body.error, /^Changed by ZZ TEST Host B at \d\d:\d\d$/);
    assert.deepEqual([(await eventRow(id)).allergies_notes, (await eventRow(id)).num_adults], ["ZZ TEST kiwi", 10]);
  });

  await check("A4: the editor's Save (PUT /beo) writes one beo_part_saved row naming the parts it moved and their fields; a window opened before it is refused naming its author; a Save that moves nothing writes none", async () => {
    const id = await party("editor rows", { older: true });
    const v0 = await versions(id);
    const res = await call("PUT", `/api/events/${id}/beo`, {
      event: { startTime: "15:00", specialRequests: "ZZ TEST editor request" },
      kitchenPlan: { foodRequired: true, cakeMode: "NONE", setMenuEnabled: false, setMenuTemplateId: null, menus: { kids: [line("Margherita", 2)], adults: [], adultsDiffer: false, kidsFoodTime: "14:45", adultsFoodTime: "" }, serviceSchedule: [] },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const v1 = await versions(id);
    const rows = await beoRows(id);
    assert.equal(rows.length, 1);
    const row = rows[0]!;
    assert.equal(row.meta.part, "beo");
    assert.deepEqual(row.meta.parts, ["event", "food", "notes"]);
    assert.deepEqual(row.meta.partVersions, v1);
    for (const field of ["startTime", "kitchenPlan", "requests"]) assert.ok(row.meta.fields.includes(field), `${field} in ${row.meta.fields}`);
    assert.deepEqual([row.meta.before, row.meta.after], [{ startTime: "14:00", kidsFoodTime: null }, { startTime: "15:00", kidsFoodTime: "14:45" }]);
    assert.equal(row.created_by, admin.id);
    assert.match(row.summary_text, /^BEO ".*": saved in the editor \(Event: start time; Food & Drinks: kitchen plan; Notes: requests and notes for the team\)$/);
    assert.ok(!row.metadata_json.includes("editor request"), "no words of the notes");
    // A Notes window opened before the editor's Save is refused naming who saved.
    const stale = await savePart(id, "notes", { version: v0.notes, requests: "ZZ TEST stale" }, hostBCall);
    assert.equal(stale.status, 409);
    assert.equal(stale.body.error, `Changed by ZZ TEST Host A at ${parkClock(row.created_at)}`);
    // A Save that moves no part writes no row.
    assert.equal((await call("PUT", `/api/events/${id}/beo`, { event: { startTime: "15:00" } })).status, 200);
    assert.equal((await beoRows(id)).length, 1);
  });

  await check("A4: the rows are read in the HR app's Activity Logbook (GET /api/activity-logs with the new type), by the party's park group only", async () => {
    const id = await party("logbook", { older: true });
    assert.equal((await savePart(id, "notes", { version: (await versions(id)).notes, requests: "ZZ TEST logbook" })).status, 200);
    type Log = { activityType: string; summaryText: string; metadataJson: string | null; branchId: string | null };
    const read = await call("GET", "/api/activity-logs?types=beo_part_saved&limit=200");
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const mine = (read.body.logs as Log[]).filter((l) => l.metadataJson?.includes(id));
    assert.equal(mine.length, 1);
    assert.deepEqual([mine[0]!.activityType, mine[0]!.branchId], ["beo_part_saved", branch]);
    assert.match(mine[0]!.summaryText, /: Notes saved \(requests and notes for the team\)$/);
    const other = await otherCall("GET", "/api/activity-logs?types=beo_part_saved&limit=200");
    assert.equal(other.status, 200);
    assert.equal((other.body.logs as Log[]).filter((l) => l.metadataJson?.includes(id)).length, 0, "another park group reads none of them");
  });

  await check("A4: hiding a row the BEO makes (the delete of the Day-of view and the editor) writes beo_timeline_row_hidden with its key and the versions after; 'Restore auto items' writes beo_timeline_row_shown; a typed row deleted, or nothing to restore, writes none", async () => {
    const id = await party("hidden", { older: true });
    assert.equal((await savePart(id, "food", { version: (await versions(id)).food, bar: { serviceTime: "14:30" } })).status, 200);
    const [bar] = await q("select id from beo_timeline_items where event_id = $1 and source_key = 'bar_service'", [id]);
    assert.ok(bar, "the bar's row the BEO makes");
    const typed = await call("POST", `/api/events/${id}/beo/timeline`, { label: "ZZ TEST pinata", offsetFromStartMinutes: 30, assignedToType: "PARTY_HOST", sortOrder: 1 });
    assert.equal(typed.status, 201, JSON.stringify(typed.body));
    assert.equal((await call("DELETE", `/api/events/${id}/beo/timeline/${typed.body.id}`)).status, 204);
    assert.equal((await beoRows(id, "beo_timeline_row_hidden")).length, 0, "a typed row deleted is no row hidden");
    assert.equal((await call("DELETE", `/api/events/${id}/beo/timeline/${bar!.id}`)).status, 204);
    assert.deepEqual((await eventRow(id)).suppressed_timeline_sources, ["bar_service"]);
    const [hidden] = await beoRows(id, "beo_timeline_row_hidden");
    assert.ok(hidden);
    assert.deepEqual([hidden!.meta.eventId, hidden!.meta.part, hidden!.meta.fields, hidden!.meta.sourceKey, hidden!.created_by, hidden!.branch_id], [id, "programme", ["hiddenRows"], "bar_service", admin.id, branch]);
    assert.deepEqual(hidden!.meta.partVersions, await versions(id), "the versions the hide left");
    assert.match(hidden!.summary_text, /^BEO ".*": ".+" hidden from the timeline$/);
    const restore = await call("DELETE", `/api/events/${id}/beo/timeline-suppressions`);
    assert.equal(restore.status, 200, JSON.stringify(restore.body));
    const [shown] = await beoRows(id, "beo_timeline_row_shown");
    assert.ok(shown);
    assert.deepEqual([shown!.meta.part, shown!.meta.fields, shown!.meta.sourceKeys], ["programme", ["hiddenRows"], ["bar_service"]]);
    assert.deepEqual(shown!.meta.partVersions, await versions(id));
    assert.match(shown!.summary_text, /^BEO ".*": 1 hidden timeline row shown again$/);
    assert.equal((await call("DELETE", `/api/events/${id}/beo/timeline-suppressions`)).status, 200);
    assert.equal((await beoRows(id, "beo_timeline_row_shown")).length, 1, "nothing hidden, nothing shown");
  });

  await check("A5: GET /beo answers the party's one Allergies value: 'none_recorded' with no text on a bare party; the box, the Day-of view's dietary notes and Special Requests' 'Allergy:' lines joined, each place named; the Food and Notes answers carry it too; the older fields as before", async () => {
    const id = await party("allergy", { older: true });
    assert.deepEqual((await call("GET", `/api/events/${id}/beo`)).body.allergy, { text: null, sources: [], state: "none_recorded" });
    const food = await savePart(id, "food", { version: (await versions(id)).food, allergies: "One child allergic to peanuts (ZZ TEST)" });
    assert.equal(food.status, 200, JSON.stringify(food.body));
    assert.deepEqual(food.body.allergy, { text: "One child allergic to peanuts (ZZ TEST)", sources: [{ source: "allergies", text: "One child allergic to peanuts (ZZ TEST)" }], state: "recorded" });
    const dayOf = await call("PUT", `/api/events/${id}/beo/kitchen-plan`, { dietaryNotes: "No pork (ZZ TEST)" });
    assert.ok([200, 201].includes(dayOf.status), JSON.stringify(dayOf.body));
    const notes = await savePart(id, "notes", { version: (await versions(id)).notes, requests: "ZZ TEST a photo\nAllergy: sesame (ZZ TEST)\nallergy: one child allergic to PEANUTS (zz test)" });
    assert.equal(notes.status, 200, JSON.stringify(notes.body));
    const read = await call("GET", `/api/events/${id}/beo`);
    const expected = {
      text: "One child allergic to peanuts (ZZ TEST)\nNo pork (ZZ TEST)\nsesame (ZZ TEST)",
      sources: [
        { source: "allergies", text: "One child allergic to peanuts (ZZ TEST)" },
        { source: "day_of_dietary_notes", text: "No pork (ZZ TEST)" },
        { source: "special_requests", text: "sesame (ZZ TEST)\none child allergic to PEANUTS (zz test)" },
      ],
      state: "recorded",
    };
    assert.deepEqual(read.body.allergy, expected);
    assert.deepEqual(notes.body.allergy, expected);
    assert.equal(read.body.allergiesNotes, "One child allergic to peanuts (ZZ TEST)", "the box's own field as before");
    assert.equal(read.body.kitchenPlan.dietaryNotes, "No pork (ZZ TEST)");
    assert.doesNotMatch(JSON.stringify(read.body.allergy), /all clear/i);
  });

  await check("A6: the old timeline routes take a checked body: what today's editor and Day-of view send is stored; a body naming isSystemGenerated, sourceKey, a tick, the party or a person, or a value a row cannot hold, is refused 400 in words and nothing is written; another party's row is 404", async () => {
    const id = await party("timeline bodies", { older: true });
    const base = `/api/events/${id}/beo/timeline`;
    const made = await call("POST", base, { label: "ZZ TEST pinata", offsetFromStartMinutes: 30, assignedToType: "PARTY_HOST", sortOrder: 1 });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.deepEqual([made.body.isSystemGenerated, made.body.sourceKey, made.body.eventId], [false, null, id]);
    const dayOf = await call("POST", base, { label: "ZZ TEST games", offsetFromStartMinutes: -15, assignedToType: "PARTY_HOST" });
    assert.equal(dayOf.status, 201, JSON.stringify(dayOf.body));
    const rowPath = `${base}/${made.body.id}`;
    const refusals: [string, string, Record<string, unknown>, RegExp][] = [
      ["POST", base, { label: "ZZ TEST sneaky", offsetFromStartMinutes: 0, isSystemGenerated: true, sourceKey: "cake" }, /^The timeline step was not saved: it does not save "isSystemGenerated", "sourceKey"\.$/],
      ["POST", base, { offsetFromStartMinutes: 0 }, /^The timeline step was not saved: the step's words are missing\.$/],
      ["POST", base, { label: 5 }, /the step's words are text/],
      ["POST", base, { label: "ZZ TEST", offsetFromStartMinutes: 1.5 }, /the step's time is whole minutes from the start/],
      ["POST", base, { label: "ZZ TEST", offsetFromStartMinutes: 5000 }, /the step's time is at most a day from the start/],
      ["POST", base, { label: "ZZ TEST", assignedToType: "EVERYONE" }, /who the step is for is the party host, setup, the kitchen, entertainment or a person/],
      ["PATCH", rowPath, { sourceKey: "cake" }, /^The timeline step was not saved: it does not save "sourceKey"\.$/],
      ["PATCH", rowPath, { isSystemGenerated: true }, /it does not save "isSystemGenerated"/],
      ["PATCH", rowPath, { isCompleted: true, completedAt: "2026-12-02T08:00:00Z" }, /it does not save "isCompleted", "completedAt"/],
      ["PUT", rowPath, { label: "ZZ TEST", eventId: randomUUID() }, /it does not save "eventId"/],
      ["PUT", rowPath, { assignedUserId: admin.id }, /it does not save "assignedUserId"/],
    ];
    const countBefore = (await q("select count(*)::int as n from beo_timeline_items where event_id = $1", [id]))[0]!.n;
    for (const [method, path, body, words] of refusals) {
      const res = await call(method, path, body);
      assert.equal(res.status, 400, `${method} ${JSON.stringify(body)} -> ${res.status} ${JSON.stringify(res.body)}`);
      assert.match(res.body.error, words);
    }
    assert.equal((await q("select count(*)::int as n from beo_timeline_items where event_id = $1", [id]))[0]!.n, countBefore, "nothing added");
    const stored = (await q("select * from beo_timeline_items where id = $1", [made.body.id]))[0]!;
    assert.deepEqual([stored.label, stored.offset_from_start_minutes, stored.is_system_generated, stored.source_key, stored.is_completed, stored.event_id], ["ZZ TEST pinata", 30, false, null, false, id]);
    // Today's editor's and Day-of view's own changes still save: a new label, a new time, both at once.
    const labelled = await call("PATCH", rowPath, { label: "ZZ TEST pinata and games" });
    assert.equal(labelled.status, 200, JSON.stringify(labelled.body));
    assert.equal(labelled.body.label, "ZZ TEST pinata and games");
    const timed = await call("PATCH", rowPath, { offsetFromStartMinutes: 45 });
    assert.equal(timed.status, 200);
    assert.equal(timed.body.offsetFromStartMinutes, 45);
    const both = await call("PUT", rowPath, { label: "ZZ TEST pinata", offsetFromStartMinutes: 60, assignedToType: "SETUP_RESPONSIBLE" });
    assert.equal(both.status, 200, JSON.stringify(both.body));
    assert.deepEqual([both.body.label, both.body.offsetFromStartMinutes, both.body.assignedToType, both.body.isSystemGenerated], ["ZZ TEST pinata", 60, "SETUP_RESPONSIBLE", false]);
    // Another party's row is not found through this one, and is left as it was.
    const other = await party("timeline other", { older: true });
    assert.equal((await call("PATCH", `/api/events/${other}/beo/timeline/${made.body.id}`, { label: "ZZ TEST elsewhere" })).status, 404);
    assert.equal((await q("select label from beo_timeline_items where id = $1", [made.body.id]))[0]!.label, "ZZ TEST pinata");
  });

  console.log(`beo-part-routes.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
