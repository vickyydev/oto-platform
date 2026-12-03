// seed: its own — two park groups of ZZ TEST rows, made here. Not a Playwright
// file. Boots the app's real routes (tests/harness/serve-routes.ts) and a
// stand-in platform, and needs a database whose otoapp schema the app's
// migrator has built.
//
// SCRUM-840 — a Save never lowers or clears a deposit it did not deliberately
// change (server/lib/depositSaveGuard.ts). The screen's half is
// tests/deposit-save-ui.check.ts.
//
//   - the rule on its own: a Save carrying the stored deposit writes nothing;
//     a form opened with another deposit than the stored one keeps the stored
//     one (`moved`), whatever it carries; a lowering with no `expected` is
//     kept (`unconfirmed`), a raise is written; a deliberate lowering is
//     written down to what the family paid through the chat, kept below it
//     (`gateway`) and kept when the platform could not be asked
//     (`unchecked`); what was paid through the chat is every paid request;
//     the form says whether the person changed its deposit;
//   - THE RACE on the BEO's Save (PUT /api/events/:id/beo): the BEO read with
//     no deposit, the platform's gateway fact lands ฿3,000, the stale form is
//     saved — the deposit is ฿3,000 in every place the app keeps it, the
//     form's other fields are saved, the answer says the deposit was kept;
//     the same for a form that also typed another figure, for a page from
//     before the rule (no `expectedDeposit`), and with the fact and the Save
//     sent together;
//   - a deliberate change from a fresh form is written: raised, lowered above
//     what the chat paid (the platform asked once, and only then), cleared on
//     a party the chat paid nothing for; lowered below the chat's payment it
//     is kept and said, and kept when the platform does not answer;
//   - the Billing section's Deposit Paid (PUT …/beo/billing) with the deposit
//     it showed: one that moved is kept and said, the write's other fields
//     saved; a deliberate figure is written, as is a write that names none;
//   - the Events page's Save (PATCH /api/admin/events/:id): the same rule,
//     "while this event was open"; its other fields saved;
//   - nobody else is in the way: a till's party edit still lowers the
//     deposit, and the gateway fact still lands over a Save made since.
//
// SCRUM-1100 (story H, H5; BUILD_PLAN.md R4; D32 A): a party's deposit (a
// birthday's, a private event's) is now paid by link or taken at the POS, so
// none of these screens changes it any more: after the rules above (nothing
// carried, a deposit that moved under the form), a figure the BEO's Save, its
// Billing section or the Events page carries is kept and said (`pos`), the
// rest of the Save written, the platform never asked; a deposit typed before
// is never lowered, cleared or replaced. The Events page's Total Value of
// such a party is kept as well (`moneyKept`). Another event (a school group)
// keeps the rule of before on the Events page.
//
// SCRUM-1137: all of SCRUM-1100's closing only where the party's park has "The
// POS takes deposits here" on (the per-park setting, shared/beoPosDeposits.ts).
// The checks marked ON run with both park groups' parks on; the checks marked
// OFF (every park's default) hold the rules of before SCRUM-1100 part 2 as they
// were pinned then (commit 31cb8a61e's parent), and the Billing section's
// Deposit Paid under SCRUM-840's whole rule: a manager's deliberate figure is
// written in every home, never below what was paid by link and at the POS
// together; a party moved to another park follows its new park; someone who
// is not a manager is refused at every door.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/deposit-save.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { depositChangedIn, loadedDepositOf } from "../client/src/lib/beo-deposit-buffer";
import { generateDirectoryKey, hashDirectoryKey } from "../server/directory/clientAuth";
import { decideDepositSave, depositNamedBy, expectedDepositOf, gatewayPaidThbOf, lowersDeliberately, partyDetailsWithDeposit } from "../server/lib/depositSaveGuard";
import { depositMovedWords, type PartyDepositRequest } from "../shared/partyDeposit";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("deposit-save.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const MOVED_3000 = "The deposit changed while this BEO was open (now ฿3,000). Your other changes were saved.";
const POS_3000 = "The deposit was not changed (it stays ฿3,000): a deposit is paid by payment link or taken at the POS with “Take a deposit”, and this BEO only shows it. Your other changes were saved.";
const DAY = "2099-03-02";

function paidRequest(eventId: string, amountSatang: number, over: Partial<PartyDepositRequest> = {}): PartyDepositRequest {
  return {
    id: randomUUID(),
    eventId,
    conversationId: randomUUID(),
    amountSatang,
    currency: "THB",
    state: "paid",
    paymentLink: null,
    linkExpiresAt: "2099-03-05T08:02:00.000Z",
    invoiceNo: "ZZ-WEB-840",
    requestedAt: "2099-03-01T08:02:00.000Z",
    remindedAt: null,
    handedOverAt: null,
    paidAt: "2099-03-02T10:00:00.000Z",
    closedAt: null,
    closeReason: null,
    depositBeforeSatang: 0,
    depositAfterSatang: amountSatang,
    writeBack: { editId: randomUUID(), syncState: "synced", syncError: null },
    requestLineStatus: null,
    ...over,
  };
}

// ─── The rule, on its own ─────────────────────────────────────────────────────

await check("the rule: the stored deposit stays unless the form was opened with it and changed it; a lowering is checked against the chat's payment", () => {
  const none = { amountThb: 0, date: null };
  const paid = { amountThb: 3000, date: DAY };
  // The Save carries the stored deposit: nothing to write, nothing to say, whatever the form was opened with.
  assert.deepEqual(decideDepositSave({ was: paid, said: paid, expected: none }), { write: null, note: null });
  // Opened with no deposit, the family paid meanwhile: kept, whatever the form carries (the old 0, another figure, or none).
  for (const said of [none, { amountThb: 1000, date: null }, { amountThb: 9000, date: DAY }, null]) {
    const d = decideDepositSave({ was: paid, said, expected: none });
    assert.equal(d.write, null);
    assert.deepEqual(d.note, { kept: true, reason: "moved", amountThb: 3000, date: DAY, message: MOVED_3000 });
  }
  assert.equal(decideDepositSave({ was: none, said: null, expected: paid }).note?.message, "The deposit changed while this BEO was open (now none). Your other changes were saved.");
  assert.match(decideDepositSave({ was: paid, said: none, expected: none, screen: "event" }).note!.message, /while this event was open \(now ฿3,000\)/);
  // The day alone moved: the form's deposit is no longer the stored one.
  assert.equal(decideDepositSave({ was: paid, said: { amountThb: 3000, date: "2099-03-09" }, expected: { amountThb: 3000, date: "2099-03-01" } }).note?.reason, "moved");
  // A deposit of 0 has no day: a form that kept a stale day beside 0 was opened with no deposit.
  assert.deepEqual(decideDepositSave({ was: none, said: paid, expected: { amountThb: 0, date: "2099-01-01" } }), { write: paid, note: null });
  // A form that names no deposit and was opened with the stored one: nothing.
  assert.deepEqual(decideDepositSave({ was: paid, said: null, expected: paid }), { write: null, note: null });
  // A page from before the rule (no `expected`): a lowering is not trusted, a raise and a new day are written.
  const old = decideDepositSave({ was: paid, said: none, expected: undefined });
  assert.equal(old.write, null);
  assert.equal(old.note?.reason, "unconfirmed");
  assert.match(old.note!.message, /was not lowered \(it stays ฿3,000\): this page is out of date/);
  assert.deepEqual(decideDepositSave({ was: paid, said: { amountThb: 4000, date: DAY }, expected: undefined }).write, { amountThb: 4000, date: DAY });
  assert.deepEqual(decideDepositSave({ was: paid, said: { amountThb: 3000, date: "2099-03-09" }, expected: undefined }).write, { amountThb: 3000, date: "2099-03-09" });
  // Deliberate (opened with the stored deposit): raised without asking anybody; lowered only as far as the chat's payment.
  assert.deepEqual(decideDepositSave({ was: paid, said: { amountThb: 5000, date: DAY }, expected: paid }).write, { amountThb: 5000, date: DAY });
  assert.deepEqual(decideDepositSave({ was: paid, said: none, expected: paid, floor: { known: true, amountThb: 0 } }), { write: none, note: null });
  assert.deepEqual(decideDepositSave({ was: { amountThb: 4000, date: DAY }, said: paid, expected: { amountThb: 4000, date: DAY }, floor: { known: true, amountThb: 3000 } }).write, paid);
  const below = decideDepositSave({ was: paid, said: { amountThb: 2000, date: DAY }, expected: paid, floor: { known: true, amountThb: 3000 } });
  assert.equal(below.write, null);
  assert.equal(below.note?.reason, "gateway");
  assert.match(below.note!.message, /^฿3,000 of this deposit was paid through the chat, so Save does not lower it below that \(it stays ฿3,000\)\. Your other changes were saved\./);
  for (const floor of [undefined, { known: false } as const]) {
    const unchecked = decideDepositSave({ was: paid, said: none, expected: paid, floor });
    assert.equal(unchecked.write, null);
    assert.equal(unchecked.note?.reason, "unchecked");
    assert.match(unchecked.note!.message, /the till could not be asked whether it was paid through the chat/);
  }
  // The platform is asked only for a deliberate lowering.
  assert.equal(lowersDeliberately(paid, none, paid), true);
  assert.equal(lowersDeliberately(paid, none, none), false, "a stale form is kept without asking");
  assert.equal(lowersDeliberately(paid, none, undefined), false, "an old page is kept without asking");
  assert.equal(lowersDeliberately(paid, { amountThb: 5000, date: DAY }, paid), false);
  assert.equal(lowersDeliberately(paid, null, paid), false);

  // What the family paid through the chat: every paid request, once each; open, expired and cancelled ones are not money.
  const a = paidRequest("e", 300_000);
  const b = paidRequest("e", 150_050);
  assert.equal(gatewayPaidThbOf({ current: a, history: [a, b, paidRequest("e", 900_000, { state: "cancelled" }), paidRequest("e", 900_000, { state: "requested" }), paidRequest("e", 1, { state: "expired" })] }), 4501);
  assert.equal(gatewayPaidThbOf({ current: null, history: [] }), 0);

  // What a form says it was opened with, and what its Party Details names.
  assert.equal(expectedDepositOf(undefined), undefined);
  assert.equal(expectedDepositOf({ date: DAY }), undefined);
  assert.deepEqual(expectedDepositOf({ amountThb: "3000", date: `${DAY}T00:00:00.000Z` }), paid);
  assert.deepEqual(expectedDepositOf({ amountThb: 0, date: DAY }), none);
  assert.equal(depositNamedBy({ packageName: "x", notes: "y" }, paid), null, "a form that did not touch the deposit names none");
  assert.deepEqual(depositNamedBy({ prepaymentReceived: 0, depositDate: "" }, paid), none);
  assert.deepEqual(depositNamedBy({ depositDate: "2099-03-09" }, paid), { amountThb: 3000, date: "2099-03-09" });
  assert.deepEqual(partyDetailsWithDeposit({ packageName: "x", prepaymentReceived: 0, depositDate: "" }, paid), { packageName: "x", prepaymentReceived: 3000, depositDate: DAY });
  assert.deepEqual(partyDetailsWithDeposit({ notes: "n", depositDate: "2099-01-01" }, none), { notes: "n", prepaymentReceived: 0 });

  // The form's half: the deposit it was opened with, and the fields it sends only when the person changed them.
  assert.deepEqual(loadedDepositOf({ oneDeposit: { amountThb: 3000, date: DAY }, partyDetails: { prepaymentReceived: 1 } }), paid);
  assert.deepEqual(loadedDepositOf({ partyDetails: { prepaymentReceived: 3000, depositDate: DAY } }), paid, "a server from before the rule: Party Details' own");
  assert.deepEqual(loadedDepositOf({ partyDetails: null }), none);
  assert.equal(depositChangedIn({ prepaymentReceived: 3000, depositDate: DAY }, paid), false);
  assert.equal(depositChangedIn({ prepaymentReceived: 0, depositDate: "" }, none), false);
  assert.equal(depositChangedIn({ prepaymentReceived: 0, depositDate: "2099-01-01" }, none), false, "a day beside no deposit is no deposit");
  assert.equal(depositChangedIn({ prepaymentReceived: 0, depositDate: "" }, paid), true);
  assert.equal(depositChangedIn({ prepaymentReceived: 3000, depositDate: "2099-03-09" }, paid), true);
  assert.equal(depositMovedWords(3000), "The deposit changed while this BEO was open (now ฿3,000).");
});

// ─── The stand-in platform ────────────────────────────────────────────────────

/** What the family paid through the chat, per party: the platform's paid requests. Absent: none. */
const paidThroughChat = new Map<string, PartyDepositRequest[]>();
/** SCRUM-1100 (H1): what was taken at the POS with "Take a deposit", per party, in satang. Absent: none. */
const takenAtPos = new Map<string, number[]>();
let platformDown = false;
const askedOf: string[] = [];
const platform = createServer((req: IncomingMessage, res: ServerResponse) => {
  const eventId = /\/otoapp\/parties\/([^/]+)\/deposit-request$/.exec(req.url ?? "")?.[1] ?? "";
  askedOf.push(eventId);
  if (platformDown) return void req.socket.destroy();
  const history = paidThroughChat.get(eventId) ?? [];
  const posDeposits = (takenAtPos.get(eventId) ?? []).map((amountSatang, i) => ({
    id: `zz-pos-${eventId}-${i}`, amountSatang, methodCode: "cash", kind: "cash", takenAt: "2099-03-02T09:00:00.000Z", businessDate: DAY, writeBack: null,
  }));
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ eventId, hasConversation: true, current: history[0] ?? null, history, posDeposits }));
});
await new Promise<void>((resolve) => platform.listen(0, "127.0.0.1", resolve));
const PLATFORM_API_URL = `http://127.0.0.1:${(platform.address() as AddressInfo).port}`;

// ─── Rows ─────────────────────────────────────────────────────────────────────

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await pool.query<T>(text, params)).rows;
const hash = (password: string) => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(password, salt, 64).toString("hex")}.${salt}`;
};
const PASSWORD = "zz-test-password";
const run = randomBytes(3).toString("hex");

async function parkGroup(label: string, linked: boolean) {
  const tenant = randomUUID();
  const branch = randomUUID();
  await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST ${label} ${run}`, `zz-840-${label}-${run}`]);
  await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [
    branch, tenant, `ZZ TEST ${label} park ${run}`, linked ? randomUUID() : null,
  ]);
  return { tenant, branch };
}
async function user(g: { tenant: string }, role: string) {
  const id = randomUUID();
  const email = `zz-840-${role}-${id.slice(0, 6)}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, $4, $5, true, false, true)`,
    [id, email, hash(PASSWORD), `ZZ TEST ${role}`, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [g.tenant, id]);
  return { id, email };
}
async function party(g: { tenant: string; branch: string }, title: string, eventType = "birthday") {
  const id = randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, inbox_conversation_id, total_value)
     values ($1, $2, $3, $6, $4, '2099-03-14', '13:00', '16:00', 10, 4, 'upcoming', $5, 16900)`,
    [id, g.tenant, g.branch, `ZZ TEST 840 ${title} ${run}`, randomUUID(), eventType],
  );
  return id;
}

const A = await parkGroup("a", true);
const unlinked = await parkGroup("unlinked", false);
// SCRUM-1137: a second park of park group A, so a party can move between a park whose POS takes
// deposits and one whose POS does not.
const A2 = { tenant: A.tenant, branch: randomUUID() };
await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [A2.branch, A.tenant, `ZZ TEST a2 park ${run}`, randomUUID()]);
const adminA = await user(A, "admin");
const adminU = await user(unlinked, "admin");
const staffA = await user(A, "staff");
/** SCRUM-1137: the parks of a park group whose POS takes deposits, as the settings row keeps them (shared/beoPosDeposits.ts). */
const posTakesDepositsAt = async (tenant: string, parks: string[]) => {
  await q(
    `insert into settings (key, value, tenant_id) values ('beo_pos_deposits', $2, $1)
     on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`,
    [tenant, JSON.stringify({ parks })],
  );
};
const directoryKey = generateDirectoryKey();
await q("insert into directory_clients (tenant_id, name, key_hash, scopes, is_active) values ($1, $2, $3, $4, true)", [
  A.tenant, `ZZ TEST 840 platform ${run}`, hashDirectoryKey(directoryKey), ["events:write"],
]);

// ─── The app ──────────────────────────────────────────────────────────────────

const children: ChildProcess[] = [];
async function serve(env: Record<string, string>): Promise<string> {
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
      LOG_LEVEL: "error",
      TZ: "UTC",
      USE_AWS_REKOGNITION: "false",
      OTOAPP_LEGACY_LOGIN: "true",
      SESSION_SECRET: randomBytes(24).toString("hex"),
      PLATFORM_API_URL,
      ...env,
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

try {
  const origin = await serve({ OTOAPP_PROVISION_KEY: "zz-840-key" });
  const call = async (method: string, path: string, o: { cookie?: string; bearer?: string; body?: unknown } = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(o.cookie ? { cookie: o.cookie } : {}),
        ...(o.bearer ? { authorization: `Bearer ${o.bearer}` } : {}),
      },
      body: method === "GET" ? undefined : JSON.stringify(o.body ?? {}),
    });
    const text = await res.text();
    let body: any = text; // eslint-disable-line @typescript-eslint/no-explicit-any -- a check reads whatever came back
    try {
      body = JSON.parse(text);
    } catch {
      /* text */
    }
    return { status: res.status, body };
  };
  const show = (r: { status: number; body: unknown }) => `${r.status} ${JSON.stringify(r.body)}`;
  const signIn = async (email: string) => {
    const login = await fetch(`${origin}/api/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ identifier: email, password: PASSWORD }),
    });
    assert.equal(login.status, 200, `sign-in: ${login.status}`);
    return login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  };
  const cookie = await signIn(adminA.email);
  const cookieU = await signIn(adminU.email);

  /** The deposit in every place the app keeps it, as the till's view reads it, and the BEO's read. */
  const homes = async (eventId: string, as = cookie) => {
    const [ev] = await q<{ prepayment_amount: number | null; prepayment_date: string | null; decoration: string | null }>(
      "select prepayment_amount, prepayment_date, decoration from core_events where id = $1", [eventId]);
    const [bl] = await q<{ deposit_paid: boolean | null; deposit_paid_amount: number | null; paid_on: string | null; pd: Record<string, unknown> | null }>(
      "select deposit_paid, deposit_paid_amount, deposit_paid_at::date::text as paid_on, add_ons -> 'partyDetails' as pd from beo_event_billing where event_id = $1",
      [eventId]);
    const [view] = await q<{ d: number | null }>("select deposit_satang::integer as d from otoapp_v.events where id = $1", [eventId]);
    const beo = await call("GET", `/api/events/${eventId}/beo`, { cookie: as });
    assert.equal(beo.status, 200, show(beo));
    return {
      event: [ev!.prepayment_amount, ev!.prepayment_date],
      billing: bl ? [bl.deposit_paid === true, bl.deposit_paid_amount, bl.paid_on] : null,
      partyDetails: bl?.pd ? [bl.pd.prepaymentReceived ?? null, bl.pd.depositDate ?? null] : null,
      till: view?.d ?? null,
      read: beo.body.oneDeposit,
      shown: beo.body.partyDetails ? [beo.body.partyDetails.prepaymentReceived ?? null, beo.body.partyDetails.depositDate ?? null] : null,
      decoration: ev!.decoration,
      pd: bl?.pd ?? null,
    };
  };
  const PAID = { event: [3000, DAY], billing: [true, 3000, DAY], partyDetails: [3000, DAY], till: 300_000, read: { amountThb: 3000, date: DAY }, shown: [3000, DAY] };
  const depositOf = async (eventId: string, as = cookie) => {
    const { decoration: _d, pd: _pd, ...deposit } = await homes(eventId, as);
    return deposit;
  };
  /** The platform's write-back of a gateway-paid deposit (SCRUM-825), as its directory client sends it. */
  const gatewayFact = (eventId: string, amountThb: number, day = DAY) =>
    call("POST", `/api/directory/events/${eventId}/edits`, {
      bearer: directoryKey,
      body: { id: randomUUID(), editedAt: "2000-01-01T00:00:00Z", fields: { prepaymentAmountThb: amountThb, prepaymentDate: day }, fact: "gateway_deposit" },
    });
  /** The BEO as a person opens it: the read, and a Save of that form with what they changed. */
  const openBeo = async (eventId: string, as = cookie) => {
    const read = await call("GET", `/api/events/${eventId}/beo`, { cookie: as });
    assert.equal(read.status, 200, show(read));
    return read.body as { oneDeposit: { amountThb: number; date: string | null }; partyDetails: Record<string, unknown> | null };
  };
  const saveBeo = (eventId: string, body: Record<string, unknown>, as = cookie) => call("PUT", `/api/events/${eventId}/beo`, { cookie: as, body: { billing: {}, ...body } });
  /** A party the BEO was saved on once (it keeps a billing row), with no deposit. */
  const partyWithBilling = async (title: string) => {
    const id = await party(A, title);
    const made = await saveBeo(id, { partyDetails: { packageName: "ZZ TEST", notes: "" }, expectedDeposit: { amountThb: 0, date: null } });
    assert.equal(made.status, 200, show(made));
    return id;
  };

  // SCRUM-1137: the checks marked ON run where the POS takes deposits (SCRUM-1100 part 2 as built).
  await posTakesDepositsAt(A.tenant, [A.branch]);
  await posTakesDepositsAt(unlinked.tenant, [unlinked.branch]);

  await check("ON: THE RACE: the BEO open with no deposit, the family pays ฿3,000 through the chat, the stale form is saved — the deposit stays ฿3,000 everywhere, the other fields are saved, the answer says so", async () => {
    const asked = askedOf.length;
    // 1. A party the BEO keeps a billing row for; the form as this build sends it: its old figure, and that nobody changed it.
    const withRow = await partyWithBilling("race");
    const form = await openBeo(withRow);
    assert.deepEqual(form.oneDeposit, { amountThb: 0, date: null });
    const fact = await gatewayFact(withRow, 3000);
    assert.equal(fact.status, 200, show(fact));
    assert.deepEqual(await depositOf(withRow), PAID);
    const saved = await saveBeo(withRow, {
      event: { decoration: "ZZ TEST balloons" },
      partyDetails: { packageName: "ZZ TEST renamed", packageBasePrice: 0, items: [], prepaymentReceived: 0, depositDate: "", notes: "ZZ TEST note" },
      depositChanged: false,
      expectedDeposit: form.oneDeposit,
    });
    assert.equal(saved.status, 200, show(saved));
    assert.deepEqual(saved.body.depositSave, { kept: true, reason: "moved", amountThb: 3000, date: DAY, message: MOVED_3000 });
    assert.deepEqual(saved.body.oneDeposit, { amountThb: 3000, date: DAY });
    const after = await homes(withRow);
    assert.deepEqual({ event: after.event, billing: after.billing, partyDetails: after.partyDetails, till: after.till, read: after.read, shown: after.shown }, PAID);
    assert.equal(after.decoration, "ZZ TEST balloons", "the form's other fields are saved");
    assert.equal(after.pd?.packageName, "ZZ TEST renamed");
    assert.equal(after.pd?.notes, "ZZ TEST note");

    // 2. The stale form carrying its old figure (0 and no day), as a form that names the deposit sends it.
    const stale = await partyWithBilling("race-stale-figure");
    const staleForm = await openBeo(stale);
    assert.equal((await gatewayFact(stale, 3000)).status, 200);
    const cleared = await saveBeo(stale, {
      event: { decoration: "ZZ TEST streamers" },
      partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 0, depositDate: "", notes: "" },
      expectedDeposit: staleForm.oneDeposit,
    });
    assert.equal(cleared.status, 200, show(cleared));
    assert.equal(cleared.body.depositSave?.reason, "moved");
    assert.equal(cleared.body.depositSave?.message, MOVED_3000);
    assert.deepEqual(await depositOf(stale), PAID);
    assert.equal((await homes(stale)).decoration, "ZZ TEST streamers");

    // 3. The stale form that ALSO typed a figure (฿1,000 cash, say): kept too, and said — the person
    //    reads the paid deposit and types again on it.
    const typed = await partyWithBilling("race-typed");
    const typedForm = await openBeo(typed);
    assert.equal((await gatewayFact(typed, 3000)).status, 200);
    const both = await saveBeo(typed, {
      partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 1000, depositDate: "2099-03-01", notes: "" },
      expectedDeposit: typedForm.oneDeposit,
    });
    assert.equal(both.status, 200, show(both));
    assert.deepEqual(both.body.depositSave, { kept: true, reason: "moved", amountThb: 3000, date: DAY, message: MOVED_3000 });
    assert.deepEqual(await depositOf(typed), PAID);
    //    SCRUM-1100 (H5): typed again on the fresh read, it is kept too: a deposit is taken at the POS.
    const fresh = await openBeo(typed);
    const added = await saveBeo(typed, { partyDetails: { ...fresh.partyDetails, prepaymentReceived: 4000 }, expectedDeposit: fresh.oneDeposit });
    assert.equal(added.status, 200, show(added));
    assert.equal(added.body.depositSave?.reason, "pos");
    assert.deepEqual(added.body.oneDeposit, { amountThb: 3000, date: DAY });
    assert.deepEqual(await depositOf(typed), PAID);

    // 4. A party the BEO never saved (no billing row): the event's own deposit is the one deposit, and stays.
    const bare = await party(A, "race-no-row");
    const bareForm = await openBeo(bare);
    assert.equal((await gatewayFact(bare, 3000)).status, 200);
    const first = await saveBeo(bare, {
      partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 0, depositDate: "", notes: "" },
      expectedDeposit: bareForm.oneDeposit,
    });
    assert.equal(first.status, 200, show(first));
    assert.equal(first.body.depositSave?.reason, "moved");
    assert.deepEqual(await depositOf(bare), PAID, "the billing row this Save made holds the paid deposit in all its places");

    // 5. A page loaded before this rule sends no `expectedDeposit`: its 0 is not trusted to be deliberate.
    const old = await partyWithBilling("race-old-page");
    assert.equal((await gatewayFact(old, 3000)).status, 200);
    const oldSave = await saveBeo(old, { event: { decoration: "ZZ TEST old page" }, partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 0, depositDate: "", notes: "" } });
    assert.equal(oldSave.status, 200, show(oldSave));
    // SCRUM-1100 (H5): a party's deposit is the POS's: kept, whatever the page.
    assert.equal(oldSave.body.depositSave?.reason, "pos");
    assert.equal(oldSave.body.depositSave.message, POS_3000);
    assert.deepEqual(await depositOf(old), PAID);
    assert.equal((await homes(old)).decoration, "ZZ TEST old page");
    //    …and a raise from such a page is kept as well.
    const oldRaise = await saveBeo(old, { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 3500, depositDate: DAY, notes: "" } });
    assert.equal(oldRaise.body.depositSave?.reason, "pos", show(oldRaise));
    assert.deepEqual(await depositOf(old), PAID);

    // 6. A form that says it did not change the deposit names none, whatever figure travels with it —
    //    even from a form that does not say which deposit it was opened with.
    const untouched = await partyWithBilling("race-untouched");
    assert.equal((await gatewayFact(untouched, 3000)).status, 200);
    const quiet = await saveBeo(untouched, { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 0, depositDate: "", notes: "" }, depositChanged: false });
    assert.equal(quiet.status, 200, show(quiet));
    assert.equal(quiet.body.depositSave, undefined, "nothing was carried, so nothing is said");
    assert.deepEqual(quiet.body.oneDeposit, { amountThb: 3000, date: DAY });
    assert.deepEqual(await depositOf(untouched), PAID);
    //    …and a form with no Party Details' deposit at all names none either.
    const bareForm2 = await saveBeo(untouched, { partyDetails: { packageName: "ZZ TEST 2", notes: "" } });
    assert.equal(bareForm2.status, 200, show(bareForm2));
    assert.deepEqual(await depositOf(untouched), PAID);

    // 7. The event's own fields of the Save never carry the deposit.
    const viaEvent = await partyWithBilling("race-event-fields");
    const viaForm = await openBeo(viaEvent);
    assert.equal((await gatewayFact(viaEvent, 3000)).status, 200);
    const sneaked = await saveBeo(viaEvent, { event: { prepaymentAmount: null, prepaymentDate: null, decoration: "ZZ TEST" }, expectedDeposit: viaForm.oneDeposit });
    assert.equal(sneaked.status, 200, show(sneaked));
    assert.deepEqual(await depositOf(viaEvent), PAID);

    assert.equal(askedOf.length, asked, "a stale Save is kept without asking the platform anything");
  });

  await check("the fact and the stale Save sent together: whichever lands first, the deposit is ฿3,000", async () => {
    for (let i = 0; i < 6; i += 1) {
      const id = await partyWithBilling(`together-${i}`);
      const form = await openBeo(id);
      const stale = { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 0, depositDate: "", notes: "" }, expectedDeposit: form.oneDeposit };
      // Odd rounds send the fact first, even rounds the Save first.
      const sentFirst = i % 2 ? gatewayFact(id, 3000) : saveBeo(id, stale);
      const sentSecond = i % 2 ? saveBeo(id, stale) : gatewayFact(id, 3000);
      const [fact, saved] = i % 2 ? await Promise.all([sentFirst, sentSecond]) : (await Promise.all([sentFirst, sentSecond])).reverse();
      assert.equal(fact.status, 200, show(fact));
      assert.equal(saved.status, 200, show(saved));
      assert.deepEqual(await depositOf(id), PAID, `round ${i}`);
    }
  });

  await check("ON: H5: a party's deposit is not typed in the BEO any more: raised, lowered, cleared or re-dated from a fresh form it is kept and said, the rest saved; a deposit typed before is never lost; the platform is not asked", async () => {
    // A deposit typed in the BEO before this release (SCRUM-1034): ฿2,500 cash, in every place the app keeps it.
    const id = await partyWithBilling("typed-before");
    await q("update core_events set prepayment_amount = 2500, prepayment_date = $2 where id = $1", [id, DAY]);
    await q(
      `update beo_event_billing set deposit_paid = true, deposit_paid_amount = 2500, deposit_paid_at = $2::date,
         add_ons = jsonb_set(coalesce(add_ons, '{}'::jsonb), '{partyDetails}', coalesce(add_ons -> 'partyDetails', '{}'::jsonb) || jsonb_build_object('prepaymentReceived', 2500, 'depositDate', $2::text))
       where event_id = $1`,
      [id, DAY],
    );
    const TYPED = { event: [2500, DAY], billing: [true, 2500, DAY], partyDetails: [2500, DAY], till: 250_000, read: { amountThb: 2500, date: DAY }, shown: [2500, DAY] };
    assert.deepEqual(await depositOf(id), TYPED, "it reads as the party's one deposit, the till's too");
    paidThroughChat.set(id, [paidRequest(id, 100_000)]);
    const asked = askedOf.length;
    const tries: Array<[string, Record<string, unknown>]> = [
      ["raised", { prepaymentReceived: 4000 }],
      ["lowered", { prepaymentReceived: 1500 }],
      ["cleared", { prepaymentReceived: 0, depositDate: "" }],
      ["re-dated", { depositDate: "2099-03-09" }],
    ];
    for (const [what, change] of tries) {
      const form = await openBeo(id);
      const saved = await saveBeo(id, { event: { decoration: `ZZ TEST ${what}` }, partyDetails: { ...form.partyDetails, ...change }, expectedDeposit: form.oneDeposit });
      assert.equal(saved.status, 200, show(saved));
      assert.equal(saved.body.depositSave?.reason, "pos", what);
      assert.equal(
        saved.body.depositSave.message,
        "The deposit was not changed (it stays ฿2,500): a deposit is paid by payment link or taken at the POS with “Take a deposit”, and this BEO only shows it. Your other changes were saved.",
      );
      assert.deepEqual(saved.body.oneDeposit, { amountThb: 2500, date: DAY });
      const after = await homes(id);
      assert.deepEqual({ event: after.event, billing: after.billing, partyDetails: after.partyDetails, till: after.till, read: after.read, shown: after.shown }, TYPED, what);
      assert.equal(after.decoration, `ZZ TEST ${what}`, `${what}: the rest of the Save is written`);
    }
    // Sent back as it is (the form untouched): nothing to say.
    const form = await openBeo(id);
    const untouched = await saveBeo(id, { partyDetails: { ...form.partyDetails }, expectedDeposit: form.oneDeposit });
    assert.equal(untouched.body.depositSave, undefined, show(untouched));
    assert.deepEqual(await depositOf(id), TYPED);
    assert.equal(askedOf.length, asked, "the platform is not asked: nothing here lowers a deposit");

    // A first deposit typed on a party with none: not written either; the party has no deposit.
    const none = await partyWithBilling("typed-none");
    const empty = await openBeo(none);
    const first = await saveBeo(none, { partyDetails: { ...empty.partyDetails, prepaymentReceived: 3000, depositDate: DAY }, expectedDeposit: empty.oneDeposit });
    assert.equal(first.body.depositSave?.reason, "pos", show(first));
    assert.deepEqual(first.body.oneDeposit, { amountThb: 0, date: null });
    assert.equal((await depositOf(none)).till, null);

    // A park not linked to the till: a party's deposit there is not typed either.
    const away = await party(unlinked, "typed-unlinked");
    const awayForm = await openBeo(away, cookieU);
    const awaySave = await saveBeo(away, { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 2000, depositDate: DAY, notes: "" }, expectedDeposit: awayForm.oneDeposit }, cookieU);
    assert.equal(awaySave.body.depositSave?.reason, "pos", show(awaySave));
    assert.deepEqual((await depositOf(away, cookieU)).read, { amountThb: 0, date: null });
  });

  await check("ON: the Billing section's Deposit Paid, sent with the deposit it showed: one that moved is kept and said; a party's figure typed on it is kept too (H5), the write's other fields saved", async () => {
    const id = await partyWithBilling("billing");
    const billing = (path = "") => `/api/events/${id}/beo/billing${path}`;
    const showed = (await openBeo(id)).oneDeposit;
    assert.equal((await gatewayFact(id, 3000)).status, 200);
    // ฿1,000 typed over the 0 the section still showed, with a deposit required beside it.
    const stale = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 1000, depositRequired: true, depositAmount: 5000, expectedDeposit: showed } });
    assert.equal(stale.status, 200, show(stale));
    assert.deepEqual(stale.body.depositSave, { kept: true, reason: "moved", amountThb: 3000, date: DAY, message: MOVED_3000 });
    assert.deepEqual(stale.body.oneDeposit, { amountThb: 3000, date: DAY });
    assert.equal(stale.body.depositAmount, 5000, "the write's other fields are saved");
    assert.equal(stale.body.depositPaidAmount, 3000);
    assert.deepEqual(await depositOf(id), PAID);
    // The deposit alone, stale: nothing is written at all, and the answer still says the deposit.
    const only = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 1000, expectedDeposit: showed } });
    assert.equal(only.status, 200, show(only));
    assert.equal(only.body.depositSave?.reason, "moved");
    assert.deepEqual(await depositOf(id), PAID);
    // SCRUM-1100 (H5): typed on the figure the section now shows, it is kept and said: a deposit is taken at the POS.
    const typed = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 2500, depositRequired: false, expectedDeposit: stale.body.oneDeposit } });
    assert.equal(typed.status, 200, show(typed));
    assert.equal(typed.body.depositSave?.reason, "pos");
    assert.equal(typed.body.depositSave.message, POS_3000);
    assert.deepEqual(typed.body.oneDeposit, { amountThb: 3000, date: DAY });
    assert.equal(typed.body.depositRequired, false, "the write's other fields are saved");
    assert.deepEqual(await depositOf(id), PAID);
    // A write that says no `expectedDeposit`, or clears it: kept as well.
    for (const body of [{ depositPaid: true, depositPaidAmount: 2600 }, { depositPaid: false, depositPaidAmount: 0, depositPaidAt: null }, { depositPaidAt: "2099-03-09T00:00:00.000Z" }]) {
      const plain = await call("PUT", billing(), { cookie, body });
      assert.equal(plain.status, 200, show(plain));
      assert.equal(plain.body.depositSave?.reason, "pos", JSON.stringify(body));
      assert.deepEqual(await depositOf(id), PAID);
    }
    const [columns] = await q<Record<string, unknown>>("select * from beo_event_billing where event_id = $1", [id]);
    assert.ok(!("expectedDeposit" in columns!) && !("expected_deposit" in columns!));
    // On a party with no billing row, a stale deposit alone makes no row.
    const bare = await party(A, "billing-no-row");
    const bareShowed = (await openBeo(bare)).oneDeposit;
    assert.equal((await gatewayFact(bare, 3000)).status, 200);
    const none = await call("PUT", `/api/events/${bare}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 1000, expectedDeposit: bareShowed } });
    assert.equal(none.status, 200, show(none));
    assert.equal(none.body.depositSave?.reason, "moved");
    assert.deepEqual(none.body.oneDeposit, { amountThb: 3000, date: DAY });
    assert.equal((await q("select 1 from beo_event_billing where event_id = $1", [bare])).length, 0);
    assert.equal((await depositOf(bare)).till, 300_000);
    // …and a stale deposit beside another field makes the row with the PAID deposit in it, the event's own untouched.
    const withField = await call("PUT", `/api/events/${bare}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 1000, depositRequired: true, depositAmount: 5000, expectedDeposit: bareShowed } });
    assert.equal(withField.status, 201, show(withField));
    assert.equal(withField.body.depositSave?.reason, "moved");
    assert.equal(withField.body.depositAmount, 5000);
    assert.equal(withField.body.depositPaidAmount, 3000);
    assert.deepEqual(await depositOf(bare), PAID);
  });

  await check("ON: the Events page's Save: a deposit that moved while the form was open stays; a party's deposit and Total Value are the POS's (H5), kept and said; a school group keeps the rule of before", async () => {
    const listed = async (eventId: string) => {
      const list = await call("GET", "/api/admin/events?range=all", { cookie });
      assert.equal(list.status, 200, show(list));
      const row = (list.body as Array<{ id: string; prepaymentAmount: number | null; prepaymentDate: string | null }>).find((e) => e.id === eventId)!;
      return { amountThb: row.prepaymentAmount ?? 0, date: row.prepaymentDate ?? null };
    };
    const id = await partyWithBilling("events-page");
    const patch = (body: Record<string, unknown>, eventId = id) => call("PATCH", `/api/admin/events/${eventId}`, { cookie, body });
    const opened = await listed(id);
    assert.deepEqual(opened, { amountThb: 0, date: null });
    assert.equal((await gatewayFact(id, 3000)).status, 200);
    // The form as the Events page sent it before: every field, the Prepayment it was opened with among them.
    const stale = await patch({ prepaymentAmount: null, prepaymentDate: null, decoration: "ZZ TEST from the events page", expectedPrepayment: opened });
    assert.equal(stale.status, 200, show(stale));
    assert.deepEqual(stale.body.depositSave, {
      kept: true, reason: "moved", amountThb: 3000, date: DAY,
      message: "The deposit changed while this event was open (now ฿3,000). Your other changes were saved.",
    });
    assert.equal(stale.body.decoration, "ZZ TEST from the events page");
    assert.equal(stale.body.prepaymentAmount, 3000);
    assert.deepEqual(await depositOf(id), PAID);
    // SCRUM-1100 (H5): from an old page, or opened again and changed on purpose: kept and said, the rest saved.
    const POS_PAGE = "The deposit was not changed (it stays ฿3,000): a deposit is paid by payment link or taken at the POS with “Take a deposit”, and this page only shows it. Your other changes were saved.";
    const old = await patch({ prepaymentAmount: null, prepaymentDate: null });
    assert.equal(old.body.depositSave?.reason, "pos", show(old));
    const fresh = await listed(id);
    assert.deepEqual(fresh, { amountThb: 3000, date: DAY });
    for (const [amount, day] of [[4500, "2099-03-06"], [1000, DAY], [null, null]] as const) {
      const changed = await patch({ prepaymentAmount: amount, prepaymentDate: day, decoration: `ZZ TEST ${amount}`, expectedPrepayment: fresh });
      assert.equal(changed.status, 200, show(changed));
      assert.equal(changed.body.depositSave?.reason, "pos");
      assert.equal(changed.body.depositSave.message, POS_PAGE);
      assert.equal(changed.body.prepaymentAmount, 3000);
      assert.equal(changed.body.decoration, `ZZ TEST ${amount}`);
      assert.deepEqual(await depositOf(id), PAID);
    }
    // Its Total Value and payment method too (the POS's base price): kept and said in words.
    const total = await patch({ totalValue: 9000, prepaymentMethod: "bank_transfer", decoration: "ZZ TEST total" });
    assert.equal(total.status, 200, show(total));
    assert.deepEqual(total.body.moneyKept, {
      fields: ["totalValue", "prepaymentMethod"],
      message: "The Total Value and the payment method were not changed: a party's price and deposit are the POS's (a deposit is paid by payment link or taken at the POS with “Take a deposit”). Your other changes were saved.",
    });
    assert.equal(total.body.totalValue, 16900);
    assert.equal(total.body.decoration, "ZZ TEST total");
    const [stored] = await q<{ total_value: number; prepayment_method: string | null }>("select total_value, prepayment_method from core_events where id = $1", [id]);
    assert.deepEqual([stored!.total_value, stored!.prepayment_method], [16900, null]);
    // A Save that names no money at all (the day-of view's notes, a branch change) is as it was.
    const notes = await patch({ decoration: "ZZ TEST notes only" });
    assert.equal(notes.status, 200, show(notes));
    assert.equal(notes.body.depositSave, undefined);
    assert.equal(notes.body.moneyKept, undefined);
    assert.deepEqual(await depositOf(id), PAID);
    // New Event: a party made with no Total Value and no deposit typed; one the form carried is said.
    const made = await call("POST", "/api/admin/events", {
      cookie,
      body: { branchId: A.branch, eventType: "birthday", title: `ZZ TEST 840 new ${run}`, eventDate: "2099-03-20", startTime: "13:00", totalValue: 16900, prepaymentAmount: 3000, prepaymentDate: DAY },
    });
    assert.equal(made.status, 201, show(made));
    assert.deepEqual(made.body.moneyKept?.fields, ["totalValue", "prepaymentAmount", "prepaymentDate"]);
    const [newRow] = await q<{ total_value: number | null; prepayment_amount: number | null }>("select total_value, prepayment_amount from core_events where id = $1", [made.body.id]);
    assert.deepEqual([newRow!.total_value, newRow!.prepayment_amount], [null, null]);

    // A school group keeps the rule of before on the Events page: a deliberate change is written, a lowering only down to the chat's payment.
    const school = await party(A, "events-page-school", "school_group");
    assert.equal((await gatewayFact(school, 3000)).status, 200);
    const schoolOpened = await listed(school);
    assert.deepEqual(schoolOpened, { amountThb: 3000, date: DAY });
    const raised = await patch({ prepaymentAmount: 4500, prepaymentDate: "2099-03-06", totalValue: 12000, expectedPrepayment: schoolOpened }, school);
    assert.equal(raised.status, 200, show(raised));
    assert.equal(raised.body.depositSave, undefined);
    assert.equal(raised.body.moneyKept, undefined);
    assert.equal(raised.body.prepaymentAmount, 4500);
    assert.equal(raised.body.totalValue, 12000);
    paidThroughChat.set(school, [paidRequest(school, 300_000)]);
    const now = await listed(school);
    const below = await patch({ prepaymentAmount: 1000, prepaymentDate: "2099-03-06", expectedPrepayment: now }, school);
    assert.equal(below.body.depositSave?.reason, "gateway", show(below));
    assert.match(below.body.depositSave.message, /A paid deposit is corrected by a manager at the POS \(Edit party\)\.$/);
    const toFloor = await patch({ prepaymentAmount: 3000, prepaymentDate: "2099-03-06", expectedPrepayment: now }, school);
    assert.equal(toFloor.body.depositSave, undefined, show(toFloor));
    assert.equal(toFloor.body.prepaymentAmount, 3000);
  });

  await check("nobody else is in the way: a till's party edit still lowers the deposit, and the gateway fact lands over a Save made since", async () => {
    const id = await partyWithBilling("others");
    paidThroughChat.set(id, [paidRequest(id, 300_000)]);
    assert.equal((await gatewayFact(id, 3000)).status, 200);
    // A till's party edit (an admin's deliberate correction there): written, below the chat's payment too.
    // Order this edit after the persisted app revision, independent of the test
    // database's timezone and the host clock. SCRUM-1100: it arrives marked as a
    // manager's (`depositUpdate`), as the platform sends it once it checked the permission.
    const [revision] = await q("select to_char(updated_at + interval '1 second', 'YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as next_edit from core_events where id=$1", [id]);
    const till = await call("POST", `/api/directory/events/${id}/edits`, {
      bearer: directoryKey,
      body: { id: randomUUID(), editedAt: revision.next_edit, fields: { prepaymentAmountThb: 1000, prepaymentDate: DAY }, depositUpdate: true },
    });
    assert.equal(till.status, 200, show(till));
    assert.equal((await depositOf(id)).till, 100_000);
    // A BEO Save since, then the family's second payment: the fact lands whatever was saved.
    const form = await openBeo(id);
    assert.equal((await saveBeo(id, { event: { decoration: "ZZ TEST later" }, partyDetails: { ...form.partyDetails }, expectedDeposit: form.oneDeposit })).status, 200);
    const second = await gatewayFact(id, 6000, "2099-03-03");
    assert.equal(second.status, 200, show(second));
    assert.equal(second.body.replayed, false);
    assert.deepEqual(await depositOf(id), {
      event: [6000, "2099-03-03"], billing: [true, 6000, "2099-03-03"], partyDetails: [6000, "2099-03-03"], till: 600_000,
      read: { amountThb: 6000, date: "2099-03-03" }, shown: [6000, "2099-03-03"],
    });
  });

  // ─── SCRUM-1137: OFF, a park where the POS does not take deposits yet (every park's default) ───────
  // The rules of before SCRUM-1100 part 2, as they were pinned then.
  await posTakesDepositsAt(A.tenant, []);
  await posTakesDepositsAt(unlinked.tenant, []);
  const listedOf = async (eventId: string) => {
    const list = await call("GET", "/api/admin/events?range=all", { cookie });
    assert.equal(list.status, 200, show(list));
    const row = (list.body as Array<{ id: string; prepaymentAmount: number | null; prepaymentDate: string | null }>).find((e) => e.id === eventId)!;
    return { amountThb: row.prepaymentAmount ?? 0, date: row.prepaymentDate ?? null };
  };
  const everyHome = (amount: number, day: string) => ({
    event: [amount, day], billing: [true, amount, day], partyDetails: [amount, day], till: amount * 100, read: { amountThb: amount, date: day }, shown: [amount, day],
  });

  await check("OFF: the race keeps the paid deposit as ON does; a figure typed again on the fresh read is written to every home; a page from before the rule keeps a lowering and writes a raise", async () => {
    const typed = await partyWithBilling("off-race-typed");
    const typedForm = await openBeo(typed);
    assert.equal((await gatewayFact(typed, 3000)).status, 200);
    const both = await saveBeo(typed, { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 1000, depositDate: "2099-03-01", notes: "" }, expectedDeposit: typedForm.oneDeposit });
    assert.equal(both.status, 200, show(both));
    assert.deepEqual(both.body.depositSave, { kept: true, reason: "moved", amountThb: 3000, date: DAY, message: MOVED_3000 });
    assert.deepEqual(await depositOf(typed), PAID);
    //    Typed again on the fresh read, it is written.
    const fresh = await openBeo(typed);
    const added = await saveBeo(typed, { partyDetails: { ...fresh.partyDetails, prepaymentReceived: 4000 }, expectedDeposit: fresh.oneDeposit });
    assert.equal(added.status, 200, show(added));
    assert.equal(added.body.depositSave, undefined);
    assert.deepEqual(added.body.oneDeposit, { amountThb: 4000, date: DAY });
    assert.deepEqual(await depositOf(typed), everyHome(4000, DAY));

    // A page loaded before SCRUM-840 sends no `expectedDeposit`: its 0 is not trusted to be deliberate…
    const old = await partyWithBilling("off-race-old-page");
    assert.equal((await gatewayFact(old, 3000)).status, 200);
    const oldSave = await saveBeo(old, { event: { decoration: "ZZ TEST old page" }, partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 0, depositDate: "", notes: "" } });
    assert.equal(oldSave.status, 200, show(oldSave));
    assert.equal(oldSave.body.depositSave?.reason, "unconfirmed");
    assert.match(oldSave.body.depositSave.message, /was not lowered \(it stays ฿3,000\): this page is out of date/);
    assert.deepEqual(await depositOf(old), PAID);
    assert.equal((await homes(old)).decoration, "ZZ TEST old page");
    //    …while a raise from such a page is written, as before the rule.
    const oldRaise = await saveBeo(old, { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 3500, depositDate: DAY, notes: "" } });
    assert.equal(oldRaise.body.depositSave, undefined, show(oldRaise));
    assert.deepEqual(await depositOf(old), everyHome(3500, DAY));
  });

  await check("OFF: a deliberate change from a fresh form is written; lowered below what the chat paid it is kept and said; the platform is asked only for a lowering", async () => {
    const id = await partyWithBilling("off-deliberate");
    const paid = paidRequest(id, 300_000);
    paidThroughChat.set(id, [paid]);
    assert.equal((await gatewayFact(id, 3000)).status, 200);
    let asked = askedOf.length;

    // Raised to ฿4,000 (a cash top-up typed in Party Details): written, nobody asked.
    let form = await openBeo(id);
    assert.deepEqual(form.oneDeposit, { amountThb: 3000, date: DAY });
    const raised = await saveBeo(id, { partyDetails: { ...form.partyDetails, prepaymentReceived: 4000 }, expectedDeposit: form.oneDeposit });
    assert.equal(raised.status, 200, show(raised));
    assert.equal(raised.body.depositSave, undefined);
    assert.deepEqual(await depositOf(id), everyHome(4000, DAY));
    assert.equal(askedOf.length, asked, "a raise asks the platform nothing");

    // Lowered to ฿3,500, still above the chat's ฿3,000: written, the platform asked once.
    form = await openBeo(id);
    const lowered = await saveBeo(id, { partyDetails: { ...form.partyDetails, prepaymentReceived: 3500 }, expectedDeposit: form.oneDeposit });
    assert.equal(lowered.status, 200, show(lowered));
    assert.equal(lowered.body.depositSave, undefined);
    assert.deepEqual(await depositOf(id), everyHome(3500, DAY));
    assert.deepEqual(askedOf.slice(asked), [id]);
    asked = askedOf.length;

    // Lowered to ฿2,000, or cleared: below what the family paid through the chat. Kept and said; the rest saved.
    for (const figure of [2000, 0]) {
      form = await openBeo(id);
      const below = await saveBeo(id, {
        event: { decoration: `ZZ TEST below ${figure}` },
        partyDetails: { ...form.partyDetails, prepaymentReceived: figure, ...(figure === 0 ? { depositDate: "" } : {}) },
        expectedDeposit: form.oneDeposit,
      });
      assert.equal(below.status, 200, show(below));
      assert.equal(below.body.depositSave?.reason, "gateway");
      assert.equal(
        below.body.depositSave.message,
        "฿3,000 of this deposit was paid through the chat, so Save does not lower it below that (it stays ฿3,500). Your other changes were saved. A paid deposit is corrected by a manager at the POS (Edit party).",
      );
      assert.deepEqual(below.body.oneDeposit, { amountThb: 3500, date: DAY });
      const after = await homes(id);
      assert.deepEqual({ event: after.event, billing: after.billing, partyDetails: after.partyDetails, till: after.till, read: after.read, shown: after.shown }, everyHome(3500, DAY));
      assert.equal(after.decoration, `ZZ TEST below ${figure}`);
    }
    assert.equal(askedOf.length, asked + 2);

    // The platform does not answer: the deposit is not lowered on a guess.
    platformDown = true;
    form = await openBeo(id);
    const unchecked = await saveBeo(id, { partyDetails: { ...form.partyDetails, prepaymentReceived: 3200 }, expectedDeposit: form.oneDeposit });
    platformDown = false;
    assert.equal(unchecked.status, 200, show(unchecked));
    assert.equal(unchecked.body.depositSave?.reason, "unchecked");
    assert.match(unchecked.body.depositSave.message, /was not lowered \(it stays ฿3,500\): the till could not be asked/);
    assert.equal((await depositOf(id)).till, 350_000);

    // A party the chat paid nothing for: a deposit typed by a manager is lowered and cleared from a fresh form, as before the rule.
    const cash = await partyWithBilling("off-deliberate-cash");
    form = await openBeo(cash);
    assert.equal((await saveBeo(cash, { partyDetails: { ...form.partyDetails, prepaymentReceived: 2500, depositDate: "2099-03-01" }, expectedDeposit: form.oneDeposit })).status, 200);
    assert.deepEqual(await depositOf(cash), everyHome(2500, "2099-03-01"));
    form = await openBeo(cash);
    const less = await saveBeo(cash, { partyDetails: { ...form.partyDetails, prepaymentReceived: 1500 }, expectedDeposit: form.oneDeposit });
    assert.equal(less.body.depositSave, undefined, show(less));
    assert.deepEqual(await depositOf(cash), everyHome(1500, "2099-03-01"));
    form = await openBeo(cash);
    const none = await saveBeo(cash, { partyDetails: { ...form.partyDetails, prepaymentReceived: 0, depositDate: "" }, expectedDeposit: form.oneDeposit });
    assert.equal(none.body.depositSave, undefined, show(none));
    assert.deepEqual(none.body.oneDeposit, { amountThb: 0, date: null });
    const gone = await depositOf(cash);
    assert.deepEqual([gone.event, gone.billing, gone.till], [[null, null], [false, null, null], null]);

    // A park not linked to the till has no chat payments: a deliberate lowering is written without asking.
    asked = askedOf.length;
    const away = await party(unlinked, "off-deliberate-unlinked");
    let awayForm = await openBeo(away, cookieU);
    assert.equal((await saveBeo(away, { partyDetails: { packageName: "ZZ TEST", prepaymentReceived: 2000, depositDate: DAY, notes: "" }, expectedDeposit: awayForm.oneDeposit }, cookieU)).status, 200);
    awayForm = await openBeo(away, cookieU);
    const awayLess = await saveBeo(away, { partyDetails: { ...awayForm.partyDetails, prepaymentReceived: 500 }, expectedDeposit: awayForm.oneDeposit }, cookieU);
    assert.equal(awayLess.body.depositSave, undefined, show(awayLess));
    assert.deepEqual((await depositOf(away, cookieU)).read, { amountThb: 500, date: DAY });
    assert.equal(askedOf.length, asked);
  });

  await check("OFF: the Billing section's Deposit Paid, sent with the deposit it showed: one that moved is kept and said; a deliberate figure is written to every home, as is a raise that names none", async () => {
    const id = await partyWithBilling("off-billing");
    const billing = (path = "") => `/api/events/${id}/beo/billing${path}`;
    const showed = (await openBeo(id)).oneDeposit;
    assert.equal((await gatewayFact(id, 3000)).status, 200);
    // ฿1,000 typed over the 0 the section still showed, with a deposit required beside it.
    const stale = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 1000, depositRequired: true, depositAmount: 5000, expectedDeposit: showed } });
    assert.equal(stale.status, 200, show(stale));
    assert.deepEqual(stale.body.depositSave, { kept: true, reason: "moved", amountThb: 3000, date: DAY, message: MOVED_3000 });
    assert.deepEqual(stale.body.oneDeposit, { amountThb: 3000, date: DAY });
    assert.equal(stale.body.depositAmount, 5000, "the write's other fields are saved");
    assert.equal(stale.body.depositPaidAmount, 3000);
    assert.deepEqual(await depositOf(id), PAID);
    // Typed on the figure the section now shows: written to every place (a manager's own correction of the
    // deposit; the chat paid nothing the platform knows of for this party, so nothing holds it up).
    const typed = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 2500, depositRequired: false, expectedDeposit: stale.body.oneDeposit } });
    assert.equal(typed.status, 200, show(typed));
    assert.equal(typed.body.depositSave, undefined);
    assert.deepEqual(typed.body.oneDeposit, { amountThb: 2500, date: DAY });
    assert.equal(typed.body.depositRequired, false, "the write's other fields are saved");
    assert.deepEqual(await depositOf(id), everyHome(2500, DAY));
    // Its day alone: written, the amount kept.
    const redated = await call("PUT", billing(), { cookie, body: { depositPaidAt: "2099-03-09T00:00:00.000Z", expectedDeposit: typed.body.oneDeposit } });
    assert.equal(redated.status, 200, show(redated));
    assert.equal(redated.body.depositSave, undefined);
    assert.deepEqual(await depositOf(id), everyHome(2500, "2099-03-09"));
    // A raise that says no `expectedDeposit` is written as it always was; a lowering from such a write is not trusted.
    const plain = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 2600 } });
    assert.equal(plain.status, 200, show(plain));
    assert.equal(plain.body.depositSave, undefined);
    assert.deepEqual(await depositOf(id), everyHome(2600, "2099-03-09"));
    const oldLower = await call("PUT", billing(), { cookie, body: { depositPaid: true, depositPaidAmount: 100 } });
    assert.equal(oldLower.status, 200, show(oldLower));
    assert.equal(oldLower.body.depositSave?.reason, "unconfirmed");
    assert.deepEqual(await depositOf(id), everyHome(2600, "2099-03-09"));
    // Cleared from the figure it shows: no deposit anywhere.
    const cleared = await call("PUT", billing(), { cookie, body: { depositPaid: false, depositPaidAmount: 0, depositPaidAt: null, expectedDeposit: { amountThb: 2600, date: "2099-03-09" } } });
    assert.equal(cleared.status, 200, show(cleared));
    assert.equal(cleared.body.depositSave, undefined);
    const nothing = await depositOf(id);
    assert.deepEqual([nothing.event, nothing.billing, nothing.till, nothing.read], [[null, null], [false, null, null], null, { amountThb: 0, date: null }]);
    // On a party with no billing row, a deposit typed on what it shows makes the row and every home holds it.
    const bare = await party(A, "off-billing-no-row");
    const made = await call("PUT", `/api/events/${bare}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 1800, depositPaidAt: `${DAY}T00:00:00.000Z`, expectedDeposit: (await openBeo(bare)).oneDeposit } });
    assert.equal(made.status, 201, show(made));
    assert.equal(made.body.depositSave, undefined);
    assert.deepEqual(await depositOf(bare), everyHome(1800, DAY));
  });

  await check("OFF: the Events page's Save: a deposit that moved stays; a deliberate change is written to the event and the BEO, down to the chat's payment; Total Value and the payment method are written; New Event makes a party with the four", async () => {
    const id = await partyWithBilling("off-events-page");
    const patch = (body: Record<string, unknown>, eventId = id) => call("PATCH", `/api/admin/events/${eventId}`, { cookie, body });
    const opened = await listedOf(id);
    assert.deepEqual(opened, { amountThb: 0, date: null });
    assert.equal((await gatewayFact(id, 3000)).status, 200);
    // The form as the Events page sends it: every field, the Prepayment it was opened with among them.
    const stale = await patch({ prepaymentAmount: null, prepaymentDate: null, decoration: "ZZ TEST from the events page", expectedPrepayment: opened });
    assert.equal(stale.status, 200, show(stale));
    assert.deepEqual(stale.body.depositSave, {
      kept: true, reason: "moved", amountThb: 3000, date: DAY,
      message: "The deposit changed while this event was open (now ฿3,000). Your other changes were saved.",
    });
    assert.equal(stale.body.decoration, "ZZ TEST from the events page");
    assert.equal(stale.body.prepaymentAmount, 3000);
    assert.deepEqual(await depositOf(id), PAID);
    // A page from before the rule lowering it: kept.
    const old = await patch({ prepaymentAmount: null, prepaymentDate: null });
    assert.equal(old.body.depositSave?.reason, "unconfirmed", show(old));
    assert.deepEqual(await depositOf(id), PAID);
    // Opened again and changed on purpose: written to the event and the BEO, with its Total Value and payment method.
    const fresh = await listedOf(id);
    assert.deepEqual(fresh, { amountThb: 3000, date: DAY });
    const raised = await patch({ prepaymentAmount: 4500, prepaymentDate: "2099-03-06", totalValue: 18000, prepaymentMethod: "bank_transfer", expectedPrepayment: fresh });
    assert.equal(raised.status, 200, show(raised));
    assert.equal(raised.body.depositSave, undefined);
    assert.equal(raised.body.moneyKept, undefined);
    assert.deepEqual([raised.body.prepaymentAmount, raised.body.totalValue, raised.body.prepaymentMethod], [4500, 18000, "bank_transfer"]);
    assert.deepEqual(await depositOf(id), everyHome(4500, "2099-03-06"));
    // Lowered on purpose below the chat's ฿3,000: kept and said; to ฿3,000 itself: written.
    paidThroughChat.set(id, [paidRequest(id, 300_000)]);
    const now = await listedOf(id);
    const below = await patch({ prepaymentAmount: 1000, prepaymentDate: "2099-03-06", decoration: "ZZ TEST again", expectedPrepayment: now });
    assert.equal(below.body.depositSave?.reason, "gateway", show(below));
    assert.equal(below.body.decoration, "ZZ TEST again");
    assert.equal((await depositOf(id)).till, 450_000);
    const toFloor = await patch({ prepaymentAmount: 3000, prepaymentDate: "2099-03-06", expectedPrepayment: now });
    assert.equal(toFloor.body.depositSave, undefined, show(toFloor));
    assert.deepEqual(await depositOf(id), everyHome(3000, "2099-03-06"));
    // A Save that names no Prepayment at all (the day-of view's notes, a branch change) is as it was.
    const notes = await patch({ decoration: "ZZ TEST notes only" });
    assert.equal(notes.status, 200, show(notes));
    assert.equal(notes.body.depositSave, undefined);
    assert.deepEqual(await depositOf(id), everyHome(3000, "2099-03-06"));
    // New Event at a park where the POS does not take deposits: made with the four, nothing said.
    const made = await call("POST", "/api/admin/events", {
      cookie,
      body: { branchId: A.branch, eventType: "birthday", title: `ZZ TEST 1137 new ${run}`, eventDate: "2099-03-20", startTime: "13:00", totalValue: 16900, prepaymentAmount: 3000, prepaymentDate: DAY, prepaymentMethod: "cash" },
    });
    assert.equal(made.status, 201, show(made));
    assert.equal(made.body.moneyKept, undefined);
    const [newRow] = await q<{ total_value: number | null; prepayment_amount: number | null; prepayment_date: string | null; prepayment_method: string | null }>(
      "select total_value, prepayment_amount, prepayment_date, prepayment_method from core_events where id = $1", [made.body.id]);
    assert.deepEqual([newRow!.total_value, newRow!.prepayment_amount, newRow!.prepayment_date, newRow!.prepayment_method], [16900, 3000, DAY, "cash"]);
    const madeHomes = await depositOf(made.body.id);
    assert.deepEqual([madeHomes.event, madeHomes.till, madeHomes.read], [[3000, DAY], 300_000, { amountThb: 3000, date: DAY }], "the till and the BEO read the one deposit");
  });

  await check("OFF: never below what was taken at the POS and paid by link together, at every door, said in words; a raise over it is written", async () => {
    const id = await partyWithBilling("off-pos-floor");
    // ฿2,000 taken at the POS with "Take a deposit" (the platform's fact), and the POS's own record of it.
    const taken = await call("POST", `/api/directory/events/${id}/edits`, {
      bearer: directoryKey,
      body: { id: randomUUID(), editedAt: "2000-01-01T00:00:00Z", fields: { prepaymentAmountThb: 2000, prepaymentDate: DAY }, fact: "pos_deposit" },
    });
    assert.equal(taken.status, 200, show(taken));
    takenAtPos.set(id, [200_000]);
    assert.deepEqual(await depositOf(id), everyHome(2000, DAY));
    const floorWords = (stays: string) =>
      `฿2,000 of this deposit was paid through the chat, so Save does not lower it below that (it stays ${stays}). Your other changes were saved. A paid deposit is corrected by a manager at the POS (Edit party).`;
    // The BEO's Save lowering it to ฿1,500: kept and said.
    let form = await openBeo(id);
    const beo = await saveBeo(id, { partyDetails: { ...form.partyDetails, prepaymentReceived: 1500 }, expectedDeposit: form.oneDeposit });
    assert.equal(beo.status, 200, show(beo));
    assert.equal(beo.body.depositSave?.reason, "gateway");
    assert.equal(beo.body.depositSave.message, floorWords("฿2,000"));
    assert.deepEqual(await depositOf(id), everyHome(2000, DAY));
    // The Billing section's (and the record's) write lowering it to ฿1,000: kept and said.
    const billed = await call("PUT", `/api/events/${id}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 1000, depositPaidAt: `${DAY}T00:00:00.000Z`, expectedDeposit: form.oneDeposit } });
    assert.equal(billed.status, 200, show(billed));
    assert.equal(billed.body.depositSave?.reason, "gateway");
    assert.equal(billed.body.depositSave.message, floorWords("฿2,000"));
    assert.deepEqual(await depositOf(id), everyHome(2000, DAY));
    // The Events page lowering it to ฿500: kept and said.
    const page = await call("PATCH", `/api/admin/events/${id}`, { cookie, body: { prepaymentAmount: 500, prepaymentDate: DAY, expectedPrepayment: await listedOf(id) } });
    assert.equal(page.status, 200, show(page));
    assert.equal(page.body.depositSave?.reason, "gateway");
    assert.deepEqual(await depositOf(id), everyHome(2000, DAY));
    // A cash top-up typed over it (฿3,500 in total): written to every home, nobody asked.
    form = await openBeo(id);
    const topUp = await saveBeo(id, { partyDetails: { ...form.partyDetails, prepaymentReceived: 3500 }, expectedDeposit: form.oneDeposit });
    assert.equal(topUp.body.depositSave, undefined, show(topUp));
    assert.deepEqual(await depositOf(id), everyHome(3500, DAY));
    // ฿1,000 paid by link as well: the floor is both together (฿3,000). Lowered to ฿2,500: kept and said; to ฿3,000: written.
    paidThroughChat.set(id, [paidRequest(id, 100_000)]);
    const both = await call("PUT", `/api/events/${id}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 2500, expectedDeposit: { amountThb: 3500, date: DAY } } });
    assert.equal(both.body.depositSave?.reason, "gateway", show(both));
    assert.equal(both.body.depositSave.message, "฿3,000 of this deposit was paid through the chat, so Save does not lower it below that (it stays ฿3,500). Your other changes were saved. A paid deposit is corrected by a manager at the POS (Edit party).");
    assert.deepEqual(await depositOf(id), everyHome(3500, DAY));
    const toFloor = await call("PUT", `/api/events/${id}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 3000, expectedDeposit: { amountThb: 3500, date: DAY } } });
    assert.equal(toFloor.body.depositSave, undefined, show(toFloor));
    assert.deepEqual(await depositOf(id), everyHome(3000, DAY));
  });

  await check("OFF: someone who is not a manager is refused at every door, and nothing is written", async () => {
    const id = await partyWithBilling("off-staff");
    const cookieS = await signIn(staffA.email);
    const before = await depositOf(id);
    const tries = [
      await call("PUT", `/api/events/${id}/beo/billing`, { cookie: cookieS, body: { depositPaid: true, depositPaidAmount: 900, expectedDeposit: { amountThb: 0, date: null } } }),
      await call("PUT", `/api/events/${id}/beo`, { cookie: cookieS, body: { billing: {}, partyDetails: { prepaymentReceived: 900, depositDate: DAY }, expectedDeposit: { amountThb: 0, date: null } } }),
      await call("PATCH", `/api/admin/events/${id}`, { cookie: cookieS, body: { prepaymentAmount: 900, prepaymentDate: DAY, expectedPrepayment: { amountThb: 0, date: null } } }),
      await call("POST", "/api/admin/events", { cookie: cookieS, body: { branchId: A.branch, eventType: "birthday", title: `ZZ TEST 1137 staff ${run}`, eventDate: "2099-03-21", startTime: "13:00", prepaymentAmount: 900 } }),
    ];
    for (const t of tries) assert.equal(t.status, 403, show(t));
    assert.deepEqual(await depositOf(id), before);
    assert.equal((await q("select 1 from core_events where title = $1", [`ZZ TEST 1137 staff ${run}`])).length, 0);
  });

  await check("a party moved between a park whose POS takes deposits and one whose POS does not follows its new park, in the same Save and after it", async () => {
    await posTakesDepositsAt(A.tenant, [A.branch]);
    // At park A (ON): the Events page keeps a typed deposit. Moved to A2 (OFF) in the same Save: written.
    const id = await partyWithBilling("moved");
    const opened = await listedOf(id);
    const atA = await call("PATCH", `/api/admin/events/${id}`, { cookie, body: { prepaymentAmount: 1200, prepaymentDate: DAY, expectedPrepayment: opened } });
    assert.equal(atA.body.depositSave?.reason, "pos", show(atA));
    const moved = await call("PATCH", `/api/admin/events/${id}`, { cookie, body: { branchId: A2.branch, prepaymentAmount: 1200, prepaymentDate: DAY, totalValue: 15000, expectedPrepayment: opened } });
    assert.equal(moved.status, 200, show(moved));
    assert.equal(moved.body.depositSave, undefined);
    assert.equal(moved.body.moneyKept, undefined);
    assert.deepEqual([moved.body.branchId, moved.body.prepaymentAmount, moved.body.totalValue], [A2.branch, 1200, 15000]);
    assert.deepEqual(await depositOf(id), everyHome(1200, DAY));
    // At A2 now: the BEO's Billing write is a manager's typed figure there.
    const billed = await call("PUT", `/api/events/${id}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 1400, expectedDeposit: { amountThb: 1200, date: DAY } } });
    assert.equal(billed.body.depositSave, undefined, show(billed));
    assert.deepEqual(await depositOf(id), everyHome(1400, DAY));
    // Moved back to A (ON) with a figure typed in the same Save: kept and said; then every door keeps it.
    const back = await call("PATCH", `/api/admin/events/${id}`, { cookie, body: { branchId: A.branch, prepaymentAmount: 1600, prepaymentDate: DAY, totalValue: 9000, expectedPrepayment: { amountThb: 1400, date: DAY } } });
    assert.equal(back.status, 200, show(back));
    assert.equal(back.body.branchId, A.branch);
    assert.equal(back.body.depositSave?.reason, "pos");
    assert.deepEqual(back.body.moneyKept?.fields, ["totalValue"]);
    assert.deepEqual(await depositOf(id), everyHome(1400, DAY));
    const form = await openBeo(id);
    const beo = await saveBeo(id, { partyDetails: { ...form.partyDetails, prepaymentReceived: 1700 }, expectedDeposit: form.oneDeposit });
    assert.equal(beo.body.depositSave?.reason, "pos", show(beo));
    const billing = await call("PUT", `/api/events/${id}/beo/billing`, { cookie, body: { depositPaid: true, depositPaidAmount: 1800, expectedDeposit: form.oneDeposit } });
    assert.equal(billing.body.depositSave?.reason, "pos", show(billing));
    assert.deepEqual(await depositOf(id), everyHome(1400, DAY));
    // A school group at the ON park keeps the Events page's money as before.
    const school = await party(A, "moved-school", "school_group");
    const schoolSave = await call("PATCH", `/api/admin/events/${school}`, { cookie, body: { prepaymentAmount: 700, prepaymentDate: DAY, totalValue: 5000, expectedPrepayment: { amountThb: 0, date: null } } });
    assert.equal(schoolSave.body.depositSave, undefined, show(schoolSave));
    assert.deepEqual([schoolSave.body.prepaymentAmount, schoolSave.body.totalValue], [700, 5000]);
    await posTakesDepositsAt(A.tenant, []);
  });

  await check("a school group's Billing section keeps the rule it always had, in both states: a figure over a deposit that moved is kept and said; any other is written, a lowering too, and the platform is never asked", async () => {
    for (const parks of [[A.branch], []]) {
      await posTakesDepositsAt(A.tenant, parks);
      const school = await party(A, `school-billing-${parks.length ? "on" : "off"}`, "school_group");
      const billing = `/api/events/${school}/beo/billing`;
      const asked = askedOf.length;
      const set = await call("PUT", billing, { cookie, body: { depositPaid: true, depositPaidAmount: 2000, depositPaidAt: `${DAY}T00:00:00.000Z`, expectedDeposit: { amountThb: 0, date: null } } });
      assert.equal(set.body.depositSave, undefined, show(set));
      assert.deepEqual(set.body.oneDeposit, { amountThb: 2000, date: DAY });
      // Lowered from the figure it shows: written.
      const lower = await call("PUT", billing, { cookie, body: { depositPaid: true, depositPaidAmount: 500, expectedDeposit: { amountThb: 2000, date: DAY } } });
      assert.equal(lower.body.depositSave, undefined, show(lower));
      assert.deepEqual(lower.body.oneDeposit, { amountThb: 500, date: DAY });
      // Lowered by a write that names no deposit it showed: written, as it always was here.
      const plain = await call("PUT", billing, { cookie, body: { depositPaid: true, depositPaidAmount: 100 } });
      assert.equal(plain.body.depositSave, undefined, show(plain));
      assert.deepEqual(plain.body.oneDeposit, { amountThb: 100, date: DAY });
      // Typed over a figure that is no longer the stored one: kept and said.
      const stale = await call("PUT", billing, { cookie, body: { depositPaid: true, depositPaidAmount: 900, expectedDeposit: { amountThb: 2000, date: DAY } } });
      assert.equal(stale.body.depositSave?.reason, "moved", show(stale));
      assert.deepEqual(stale.body.oneDeposit, { amountThb: 100, date: DAY });
      assert.equal(askedOf.length, asked, "the platform is never asked about a school group's deposit");
    }
    await posTakesDepositsAt(A.tenant, []);
  });

  console.log(`deposit-save.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === 15 ? 0 : 1);
