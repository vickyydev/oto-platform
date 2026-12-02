// seed: its own: two park groups of ZZ TEST rows, made here. Not a Playwright file. Boots
// the app's real routes (tests/harness/serve-routes.ts) and a stand-in platform, and needs
// a database whose otoapp schema the app's migrator has built (0066 included).
//
// SCRUM-1101 (BEO redesign story I, I2; BUILD_PLAN.md 4.7, R2; PART_ROUTES.md 7, 9, 23): a new
// party's steps on the server, through the real routes.
//
//   - GET /beo/steps: a party made now is open with nothing saved; each step's own part route
//     (Notes, Event, the Programme) is read back as saved, so a person who left half way comes
//     back at the first step not done; a party whose steps are finished is not open;
//   - POST /beo/steps/finish: the party is stamped; a kitchen plan with no adults' mode keeps
//     reading "not chosen" once stamped (the mode stored first, the POS's switch untouched); a
//     plan whose adults' list is their own stores Own; a mode chosen already is left alone; a
//     party with no kitchen plan gets none; one beo_steps_finished record, naming Food & Drinks
//     only when the mode was stored there;
//   - Finish again (a second press) and Finish on an older party write nothing and record
//     nothing; a body it does not take, staff and another park group are refused, nothing written;
//   - app migration 0066 stamps every party whose steps are open when it runs, and only those.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/beo-steps-routes.check.ts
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
import { resumeStepOf } from "../shared/beoSteps";
import { noQuoteAnswer } from "./fixtures/till-billing";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("beo-steps-routes.check: DATABASE_URL is not set");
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
await q("insert into tenants (id, name, slug) values ($1, $2, $3), ($4, $5, $6)", [tenant, `ZZ TEST 1101 ${run}`, `zz-1101-${run}`, otherTenant, `ZZ TEST 1101 other ${run}`, `zz-1101-o-${run}`]);
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4), ($5, $6, $7, 'ZZ TEST', $8)", [branch, tenant, `ZZ TEST 1101 park ${run}`, randomUUID(), otherBranch, otherTenant, `ZZ TEST 1101 other park ${run}`, randomUUID()]);
const passwordHash = () => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(PASSWORD, salt, 64).toString("hex")}.${salt}`;
};
async function signInUser(label: string, role: string, fullName: string, ownTenant: string) {
  const id = randomUUID();
  const email = `zz-1101-${label}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, $4, $5, true, false, true)`,
    [id, email, passwordHash(), fullName, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [ownTenant, id]);
  return { id, email };
}
const manager = await signInUser("manager", "manager", "ZZ TEST Host A", tenant);
const staffUser = await signInUser("staff", "staff", "ZZ TEST staff", tenant);
const otherAdmin = await signInUser("other", "admin", "ZZ TEST other admin", otherTenant);

/** A party as New Event makes it now (its steps open), or an older one (stamped). */
async function party(title: string, opts: { older?: boolean; menus?: Record<string, unknown> | null } = {}) {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, child_name)
     values ($1, $2, $3, 'birthday', $4, '2099-12-12', '14:00', '17:00', 12, 8, 'upcoming', 'ZZ TEST Mila')`,
    [id, tenant, branch, `ZZ TEST Mila ${title} ${run}`],
  );
  if (opts.older) await q("update core_events set beo_steps_done_at = now() - interval '1 day' where id = $1", [id]);
  if (opts.menus !== undefined && opts.menus !== null) {
    await q("insert into beo_kitchen_plans (event_id, food_required, menus) values ($1, true, $2::jsonb)", [id, JSON.stringify(opts.menus)]);
  }
  return id;
}
const eventRow = async (id: string) => (await q("select * from core_events where id = $1", [id]))[0]!;
const kitchenOf = async (id: string) => (await q("select * from beo_kitchen_plans where event_id = $1", [id]))[0] ?? null;
const records = async (id: string, type = "beo_steps_finished") =>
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
      OTOAPP_PROVISION_KEY: "zz-1101-key",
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
const EXPECTED_CHECKS = 7;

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
  const call = await signedIn(manager.email);
  const staffCall = await signedIn(staffUser.email);
  const otherCall = await signedIn(otherAdmin.email);
  const beoOf = async (id: string) => {
    const read = await call("GET", `/api/events/${id}/beo`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    return read.body as { beoStepsDoneAt: string | null; partVersions: Record<"event" | "food" | "notes" | "programme", string> };
  };
  const stepsOf = async (id: string, who: Call = call) => who("GET", `/api/events/${id}/beo/steps`);
  const finish = (id: string, body: Record<string, unknown> = {}, who: Call = call) => who("POST", `/api/events/${id}/beo/steps/finish`, body);

  await check("GET /beo/steps: a party made now is open with nothing saved; each step's own Save is read back, so a person comes back at the first step not done", async () => {
    const id = await party("resume");
    assert.equal((await beoOf(id)).beoStepsDoneAt, null, "made now: its steps are open");
    const first = await stepsOf(id);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body, { open: true, beoStepsDoneAt: null, saved: [] });
    assert.equal(resumeStepOf([], first.body.saved), "event", "nothing saved: back at Event");
    // The Notes step's Save (its own part route), then the Event step's.
    const notes = await call("PUT", `/api/events/${id}/beo/parts/notes`, { version: (await beoOf(id)).partVersions.notes, requests: "ZZ TEST photo with the magician" });
    assert.equal(notes.status, 200, JSON.stringify(notes.body));
    assert.deepEqual((await stepsOf(id)).body.saved, ["notes"]);
    const event = await call("PUT", `/api/events/${id}/beo/parts/event`, { version: (await beoOf(id)).partVersions.event, event: { bookingName: "ZZ TEST Family" } });
    assert.equal(event.status, 200, JSON.stringify(event.body));
    const saved = (await stepsOf(id)).body.saved;
    assert.deepEqual(saved, ["event", "notes"], "in the steps' order");
    assert.equal(resumeStepOf([], saved), "food.allergy", "Event and Notes saved: back at Food & Drinks' first part");
    // The Programme step's Save is the Programme window's.
    const programme = await call("PUT", `/api/events/${id}/beo/programme`, { version: (await beoOf(id)).partVersions.programme, words: [{ key: "guests_arrive", words: "ZZ TEST photo zone" }] });
    assert.equal(programme.status, 200, JSON.stringify(programme.body));
    assert.deepEqual((await stepsOf(id)).body.saved, ["event", "programme", "notes"]);
    // A Save that changes nothing records nothing, so it says nothing of a step (a step passed with no change is the device's to remember).
    const again = await call("PUT", `/api/events/${id}/beo/parts/notes`, { version: (await beoOf(id)).partVersions.notes, requests: "ZZ TEST photo with the magician" });
    assert.equal(again.status, 200);
    assert.deepEqual((await stepsOf(id)).body.saved, ["event", "programme", "notes"]);
  });

  await check("POST /beo/steps/finish: stamped in one transaction; a plan never chosen keeps reading \"not chosen\" (stored first, the POS's switch untouched); one record naming Food & Drinks", async () => {
    const id = await party("finish", { menus: { kids: [{ id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2 }], adults: [] } });
    const before = await kitchenOf(id);
    assert.equal(adultsModeOf(before.menus, { beoStepsDoneAt: null }), "unset", "a new party's adults' food: not chosen");
    assert.equal(adultsModeOf(before.menus, { beoStepsDoneAt: new Date() }), "same", "stamped with nothing stored, it would read Same as kids");
    const opened = (await beoOf(id)).partVersions;
    const done = await finish(id);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.finished, true);
    assert.equal(done.body.adultsModeStored, "unset");
    const row = await eventRow(id);
    assert.ok(row.beo_steps_done_at instanceof Date, "stamped");
    assert.equal(new Date(done.body.beoStepsDoneAt).getTime(), row.beo_steps_done_at.getTime());
    const after = await kitchenOf(id);
    assert.equal(after.menus.adultsMode, "unset");
    assert.equal("adultsDiffer" in after.menus, false, "the switch the POS reads is left as it was (absent)");
    assert.deepEqual(after.menus.kids, before.menus.kids, "nothing else of the plan changed");
    assert.equal(adultsModeOf(after.menus, { beoStepsDoneAt: row.beo_steps_done_at }), "unset", "stamped, still not chosen");
    const read = await beoOf(id);
    assert.equal(read.beoStepsDoneAt !== null, true, "GET /beo answers the stamp");
    assert.deepEqual(done.body.partVersions, read.partVersions, "the answer's versions are the party's now");
    assert.deepEqual((await stepsOf(id)).body, { open: false, beoStepsDoneAt: read.beoStepsDoneAt, saved: [] });
    const finished = await records(id);
    assert.equal(finished.length, 1);
    assert.equal(finished[0]!.created_by, manager.id);
    assert.deepEqual(
      [finished[0]!.meta.part, finished[0]!.meta.parts, finished[0]!.meta.fields, finished[0]!.meta.adultsModeStored],
      ["beo", ["food"], ["kitchenPlan"], "unset"],
    );
    assert.deepEqual(finished[0]!.meta.partVersions, read.partVersions);
    assert.match(finished[0]!.summary_text, /^BEO "ZZ TEST Mila finish .+": the new party's steps finished/);
    // A Food & Drinks window opened before Finish (on the version before the mode was stored) is
    // refused, naming who finished, never written over; the other parts did not move.
    assert.notEqual(read.partVersions.food, opened.food, "storing the mode moved Food & Drinks");
    assert.deepEqual([read.partVersions.event, read.partVersions.notes, read.partVersions.programme], [opened.event, opened.notes, opened.programme]);
    const refused = await call("PUT", `/api/events/${id}/beo/parts/food`, { version: opened.food, allergies: "ZZ TEST peanuts" });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.equal(refused.body.code, "BEO_PART_CHANGED");
    assert.match(refused.body.error, /^Changed by ZZ TEST Host A at \d{2}:\d{2}$/);
    assert.equal((await eventRow(id)).allergies_notes, null, "nothing of the refused Save written");
  });

  await check("Finish keeps every other plan as it reads: an adults' list of their own stores Own; a mode chosen already is left; a party with no kitchen plan gets none", async () => {
    const own = await party("own", { menus: { kids: [{ id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2 }], adults: [{ id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4 }] } });
    assert.equal((await finish(own)).body.adultsModeStored, "own");
    assert.equal((await kitchenOf(own)).menus.adultsMode, "own");
    const chosen = await party("chosen", { menus: { kids: [], adults: [], adultsMode: "none", adultsDiffer: false } });
    const chosenBefore = await kitchenOf(chosen);
    const done = await finish(chosen);
    assert.equal(done.body.adultsModeStored, null);
    assert.deepEqual((await kitchenOf(chosen)).menus, chosenBefore.menus, "untouched");
    assert.equal((await kitchenOf(chosen)).updated_at.getTime(), chosenBefore.updated_at.getTime());
    const rec = (await records(chosen))[0]!;
    assert.deepEqual([rec.meta.part, rec.meta.parts, rec.meta.fields], ["beo", undefined, []], "changes no part: never answers a refusal");
    const bare = await party("bare");
    assert.equal((await finish(bare)).body.finished, true);
    assert.equal(await kitchenOf(bare), null, "no kitchen plan is made by Finish");
    assert.ok((await eventRow(bare)).beo_steps_done_at instanceof Date);
  });

  await check("Finish again (a second press) and Finish on an older party write nothing and record nothing", async () => {
    const id = await party("twice", { menus: { kids: [], adults: [] } });
    const first = await finish(id);
    const stamp = (await eventRow(id)).beo_steps_done_at.getTime();
    const second = await finish(id);
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(second.body.finished, false);
    assert.equal(second.body.adultsModeStored, null);
    assert.equal((await eventRow(id)).beo_steps_done_at.getTime(), stamp, "the first stamp stands");
    assert.deepEqual(second.body.partVersions, first.body.partVersions);
    assert.equal((await records(id)).length, 1, "one record");
    const older = await party("older", { older: true, menus: { kids: [], adults: [] } });
    const olderStamp = (await eventRow(older)).beo_steps_done_at.getTime();
    const plan = await kitchenOf(older);
    const answer = await finish(older);
    assert.equal(answer.body.finished, false);
    assert.equal((await eventRow(older)).beo_steps_done_at.getTime(), olderStamp);
    assert.deepEqual((await kitchenOf(older)).menus, plan.menus, "an older party's plan is never given a mode by Finish");
    assert.equal((await records(older)).length, 0);
    assert.equal((await stepsOf(older)).body.open, false);
  });

  await check("refused, nothing written: a body Finish does not take (in words), staff (403), another park group (404 for both routes)", async () => {
    const id = await party("refused", { menus: { kids: [], adults: [] } });
    const body = await finish(id, { beoStepsDoneAt: "2099-01-01T00:00:00Z" });
    assert.equal(body.status, 400);
    assert.equal(body.body.error, 'The steps were not finished: it does not save "beoStepsDoneAt".');
    assert.equal((await finish(id, {}, staffCall)).status, 403);
    assert.equal((await stepsOf(id, staffCall)).status, 403);
    assert.equal((await finish(id, {}, otherCall)).status, 404);
    assert.equal((await stepsOf(id, otherCall)).status, 404);
    assert.equal((await eventRow(id)).beo_steps_done_at, null, "still open");
    assert.equal((await kitchenOf(id)).menus.adultsMode, undefined, "nothing stored");
    assert.equal((await records(id)).length, 0);
  });

  await check("the steps' Saves are the record's part routes: a step that changes nothing writes nothing, a Save of another party's step is never read as this one's", async () => {
    const a = await party("a");
    const b = await party("b");
    const saveB = await call("PUT", `/api/events/${b}/beo/parts/notes`, { version: (await beoOf(b)).partVersions.notes, finalMessage: "ZZ TEST thank you" });
    assert.equal(saveB.status, 200, JSON.stringify(saveB.body));
    assert.deepEqual((await stepsOf(a)).body.saved, [], "the other party's Save is not this one's");
    assert.deepEqual((await stepsOf(b)).body.saved, ["notes"]);
  });

  await check("app migration 0066 stamps every party whose steps are open when it runs, and only those", async () => {
    const sql = readFileSync(join(APP_DIR, "migrations", "0066_beo_steps_release.sql"), "utf8");
    const statements = sql.split("\n").filter((line) => line.trim() && !line.trim().startsWith("--"));
    assert.deepEqual(statements, ['UPDATE "core_events" SET "beo_steps_done_at" = now() WHERE "beo_steps_done_at" IS NULL;'], "data only, one statement");
    assert.doesNotMatch(sql, /\b(DROP|RENAME|ALTER|DELETE|TRUNCATE)\b/);
    const open = await party("open at the release");
    const older = await party("older at the release", { older: true });
    const olderStamp = (await eventRow(older)).beo_steps_done_at.getTime();
    await q(statements[0]!);
    assert.ok((await eventRow(open)).beo_steps_done_at instanceof Date, "made before the release: opens as the record now");
    assert.equal((await eventRow(older)).beo_steps_done_at.getTime(), olderStamp, "a stamp already there stays");
  });

  console.log(`beo-steps-routes.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === EXPECTED_CHECKS ? 0 : 1);
