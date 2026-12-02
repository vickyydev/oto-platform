// seed: its own — two park groups of ZZ TEST rows, made here. Not a Playwright
// file. Boots the app's real routes (tests/harness/serve-routes.ts) and a
// stand-in platform, and needs a database whose otoapp schema the app's
// migrator has built.
//
// SCRUM-1116 — nothing reaches a family on one click, the server's half (the
// window's is tests/beo-send-window-ui.check.ts):
//
//   - GET /api/events/:eventId/beo/menu-link/preview,
//     …/deposit-request/preview?amount=, …/deposit-request/:id/resend/preview
//     and …/cancel/preview relay the platform's preview with this app's key,
//     carrying what the send would carry (the parent's link built from this
//     deployment's address, the amount in satang and the party's chat) and no
//     press: the platform is never asked to send, and nothing is written here;
//   - they are fenced as the sends are: signed in, a manager, the party's park
//     group, a park the person may open (SCRUM-1115's assigned parks), the
//     send's own refusals in the send's own words (no chat, no menu link);
//   - a press that carries the preview's fingerprint is forwarded when it
//     still matches (the fingerprint taken off before the platform is asked),
//     refused with PARTY_SEND_CHANGED and the new preview when it does not,
//     and a press with none is sent as it always was.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/party-send-preview.check.ts
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { PartySendPreviewSchema, messagePiecesOf, recipientWordsOf } from "../shared/partySendPreview";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("party-send-preview.check: DATABASE_URL is not set");
  process.exit(2);
}

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

// ─── The shared words, on their own ──────────────────────────────────────────

await check("the To line never names more of the handle than its end; the marked parts split out of the words", () => {
  assert.equal(recipientWordsOf({ conversationId: "c", name: "ZZ TEST Family", channel: "whatsapp", channelName: "WhatsApp", handleEnding: "0001" }), "ZZ TEST Family · WhatsApp · number ending 0001");
  assert.equal(recipientWordsOf({ conversationId: "c", name: null, channel: "telegram", channelName: "Telegram", handleEnding: "ab12" }), "The family's chat · Telegram · account ending ab12");
  assert.equal(recipientWordsOf({ conversationId: "c", name: " ", channel: "line", channelName: "LINE", handleEnding: null }), "The family's chat · LINE");
  const pieces = messagePiecesOf({
    text: "Pay here: {{link}} (valid until {{validUntil}}).",
    language: "en",
    templateKey: "party_deposit_request",
    placeholders: [{ name: "link", words: "Payment link · made when you press Send" }, { name: "validUntil", words: "5 Dec, 15:02" }],
  });
  assert.deepEqual(pieces, [
    { kind: "text", text: "Pay here: " },
    { kind: "placeholder", name: "link", words: "Payment link · made when you press Send" },
    { kind: "text", text: " (valid until " },
    { kind: "placeholder", name: "validUntil", words: "5 Dec, 15:02" },
    { kind: "text", text: ")." },
  ]);
  // Words that only look like a placeholder, with none named, stay words.
  assert.deepEqual(messagePiecesOf({ text: "a {{link}} b", language: "en", templateKey: "k", placeholders: [] }), [{ kind: "text", text: "a {{link}} b" }]);
});

// ─── The stand-in platform ────────────────────────────────────────────────────

type Asked = { method: string; url: string; headers: IncomingMessage["headers"]; body: Record<string, unknown> };
const asked: Asked[] = [];
const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
/** The fingerprint the platform's preview answers now: a test moves it to play a chat linked elsewhere. */
let fingerprintNow = "zz-fp-1";
let previewRefusal: { status: number; code: string; message: string } | null = null;
const previewAnswer = (url: string, body: Record<string, unknown>) => {
  const eventId = /\/parties\/([^/]+)\//.exec(url)?.[1] ?? randomUUID();
  const action = url.includes("/menu-link/") ? "menu_link" : url.includes("/resend/") ? "deposit_resend" : url.includes("/cancel/") ? "deposit_cancel" : "deposit_request";
  return {
    action,
    eventId,
    recipient: { conversationId: randomUUID(), name: "ZZ TEST Family", channel: "whatsapp", channelName: "WhatsApp", handleEnding: "0001" },
    message: action === "deposit_cancel" ? null : { text: action === "menu_link" ? `Choose here: ${String(body.link)}` : "Pay here: {{link}}", language: "en", templateKey: "k", placeholders: action === "deposit_request" ? [{ name: "link", words: "Payment link" }] : [] },
    amountSatang: action === "menu_link" ? null : action === "deposit_request" ? Number(body.amountSatang) : 300_000,
    requestId: action === "deposit_resend" || action === "deposit_cancel" ? (/deposit-request\/([^/]+)\//.exec(url)?.[1] ?? null) : null,
    fingerprint: fingerprintNow,
  };
};
const platform = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "{}") as Record<string, unknown>;
    const url = req.url ?? "";
    asked.push({ method: req.method ?? "", url, headers: req.headers, body });
    if (url.endsWith("/preview")) {
      if (previewRefusal) return json(res, previewRefusal.status, { error: { code: previewRefusal.code, message: previewRefusal.message } });
      return json(res, 200, previewAnswer(url, body));
    }
    if (req.method === "GET") return json(res, 200, { eventId: randomUUID(), hasConversation: true, current: null, history: [] });
    if (/\/menu-link$/.test(url)) return json(res, 200, { conversationId: randomUUID(), messageId: randomUUID(), language: "en", replayed: false });
    const state = url.endsWith("/cancel") ? "cancelled" : "requested";
    return json(res, 200, {
      request: {
        id: randomUUID(), eventId: randomUUID(), conversationId: randomUUID(), amountSatang: 300_000, currency: "THB", state, paymentLink: null, linkExpiresAt: null,
        invoiceNo: "ZZ-WEB-1116", requestedAt: new Date().toISOString(), remindedAt: null, handedOverAt: null, paidAt: null, closedAt: null, closeReason: null,
        depositBeforeSatang: null, depositAfterSatang: null, writeBack: null, requestLineStatus: null,
      },
      replayed: false,
    });
  });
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

async function parkGroup(label: string) {
  const tenant = randomUUID();
  const branch = randomUUID();
  const other = randomUUID();
  await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [tenant, `ZZ TEST ${label} ${run}`, `zz-1116-${label}-${run}`]);
  await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [branch, tenant, `ZZ TEST ${label} park ${run}`, randomUUID()]);
  await q("insert into branches (id, tenant_id, name, address, core_branch_id) values ($1, $2, $3, 'ZZ TEST', $4)", [other, tenant, `ZZ TEST ${label} other park ${run}`, randomUUID()]);
  return { tenant, branch, other };
}
async function user(g: { tenant: string }, role: string, onlyPark: string | null = null) {
  const id = randomUUID();
  const email = `zz-1116-${role}-${id.slice(0, 6)}-${run}@example.com`;
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password, phone_verified)
     values ($1, $2, $3, $4, $5, true, false, true)`,
    [id, email, hash(PASSWORD), `ZZ TEST ${role}`, role],
  );
  if (onlyPark) await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, $3, 'selected_branches')", [g.tenant, id, onlyPark]);
  else await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, null, 'all_branches')", [g.tenant, id]);
  return { id, email };
}
async function party(g: { tenant: string; branch: string }, title: string, o: { chat?: boolean } = {}) {
  const id = randomUUID();
  const chat = o.chat === false ? null : randomUUID();
  await q(
    `insert into core_events (id, tenant_id, branch_id, event_type, title, event_date, start_time, end_time, num_children, num_adults, status, inbox_conversation_id)
     values ($1, $2, $3, 'birthday', $4, '2099-03-14', '13:00', '16:00', 10, 4, 'upcoming', $5)`,
    [id, g.tenant, g.branch, `ZZ TEST BEO ${title} ${run}`, chat],
  );
  return { id, chat };
}

const A = await parkGroup("a");
const B = await parkGroup("b");
const managerA = await user(A, "manager");
const staffA = await user(A, "staff");
const managerElsewhere = await user(A, "manager", A.other);
const partyA = await party(A, "a");
const partyNoChat = await party(A, "no-chat", { chat: false });
const partyNoMenu = await party(A, "no-menu");
const partyB = await party(B, "b");
const templateId = randomUUID();
await q("insert into beo_set_menu_templates (id, tenant_id, name, items) values ($1, $2, 'ZZ TEST set menu 1116', $3)", [
  templateId,
  A.tenant,
  JSON.stringify([{ id: "main", type: "choice_group", label: "Main", options: ["Pizza", "Pasta"], allowMultiple: false }]),
]);
const token = randomBytes(24).toString("hex");
await q("insert into beo_set_menu_selections (id, event_id, template_id, token, is_submitted) values ($1, $2, $3, $4, false)", [randomUUID(), partyA.id, templateId, token]);

// ─── The app ──────────────────────────────────────────────────────────────────

const SESSION_SECRET = randomBytes(24).toString("hex");
const PUBLIC_ORIGIN = "https://app.zz-test.example";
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
      LOG_LEVEL: "warn",
      TZ: "UTC",
      USE_AWS_REKOGNITION: "false",
      OTOAPP_LEGACY_LOGIN: "true",
      SESSION_SECRET,
      PLATFORM_API_URL,
      OTOAPP_PUBLIC_ORIGIN: PUBLIC_ORIGIN,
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

const call = async (origin: string, method: string, path: string, cookie: string, payload?: unknown) => {
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(payload ?? {}),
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
const signIn = async (origin: string, email: string) => {
  const login = await fetch(`${origin}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: email, password: PASSWORD }),
  });
  assert.equal(login.status, 200, `sign-in: ${login.status}`);
  return login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
};
const sends = () => asked.filter((a) => a.method === "POST" && !a.url.endsWith("/preview"));

try {
  const app = await serve({ OTOAPP_PROVISION_KEY: "zz-1116-key" });
  const manager = await signIn(app, managerA.email);
  const staff = await signIn(app, staffA.email);
  const elsewhere = await signIn(app, managerElsewhere.email);
  const preview = (cookie: string, eventId: string, tail: string) => call(app, "GET", `/api/events/${eventId}/beo/${tail}`, cookie);

  await check("the menu link's preview: the platform asked with the key and the link the send would post, no press; refused as the send is", async () => {
    const before = sends().length;
    const res = await preview(manager, partyA.id, "menu-link/preview");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const read = PartySendPreviewSchema.parse(res.body);
    assert.equal(read.action, "menu_link");
    assert.equal(read.message!.text, `Choose here: ${PUBLIC_ORIGIN}/menu-select/${token}`);
    const told = asked.at(-1)!;
    assert.equal(told.method, "POST");
    assert.equal(told.url, `/otoapp/parties/${partyA.id}/menu-link/preview`);
    assert.equal(told.headers.authorization, "Bearer zz-1116-key");
    assert.equal(told.headers["idempotency-key"], undefined, "a preview carries no press");
    assert.equal(told.headers.cookie, undefined);
    assert.deepEqual(told.body, { link: `${PUBLIC_ORIGIN}/menu-select/${token}` });
    assert.equal(sends().length, before, "nothing was sent");
    const noChat = await preview(manager, partyNoChat.id, "menu-link/preview");
    assert.equal(noChat.status, 409);
    assert.equal(noChat.body.code, "PARTY_NO_CONVERSATION");
    assert.match(noChat.body.message, /not linked to an inbox chat/);
    const noMenu = await preview(manager, partyNoMenu.id, "menu-link/preview");
    assert.equal(noMenu.status, 409);
    assert.equal(noMenu.body.code, "NO_MENU_LINK");
  });

  await check("a deposit's preview: the amount in satang and the party's chat; a bad amount said; Resend and Cancel previews by the request", async () => {
    const res = await preview(manager, partyA.id, "deposit-request/preview?amount=3000");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(PartySendPreviewSchema.parse(res.body).amountSatang, 300_000);
    assert.equal(asked.at(-1)!.url, `/otoapp/parties/${partyA.id}/deposit-request/preview`);
    assert.deepEqual(asked.at(-1)!.body, { amountSatang: 300_000, conversationId: partyA.chat });
    for (const amount of ["", "300.5", "0", "2000000", "three"]) {
      const bad = await preview(manager, partyA.id, `deposit-request/preview?amount=${amount}`);
      assert.equal(bad.status, 400, `${amount}: ${JSON.stringify(bad.body)}`);
      assert.ok(typeof bad.body.message === "string" && bad.body.message.length > 0);
    }
    const requestId = randomUUID();
    for (const action of ["resend", "cancel"] as const) {
      const got = await preview(manager, partyA.id, `deposit-request/${requestId}/${action}/preview`);
      assert.equal(got.status, 200, JSON.stringify(got.body));
      assert.equal(asked.at(-1)!.method, "GET");
      assert.equal(asked.at(-1)!.url, `/otoapp/parties/${partyA.id}/deposit-request/${requestId}/${action}/preview`);
    }
    assert.equal(PartySendPreviewSchema.parse((await preview(manager, partyA.id, `deposit-request/${requestId}/cancel/preview`)).body).message, null);
    assert.equal((await preview(manager, partyA.id, "deposit-request/not-a-uuid/resend/preview")).status, 404);
  });

  await check("fenced as the sends: staff cannot preview; another park group's party and a park the manager may not open are not found; signed out 401", async () => {
    const before = asked.length;
    assert.equal((await preview(staff, partyA.id, "menu-link/preview")).status, 403);
    assert.equal((await preview(staff, partyA.id, "deposit-request/preview?amount=3000")).status, 403);
    assert.equal((await preview(manager, partyB.id, "menu-link/preview")).status, 404);
    assert.equal((await preview(manager, partyB.id, "deposit-request/preview?amount=3000")).status, 404);
    assert.equal((await preview(elsewhere, partyA.id, "menu-link/preview")).status, 404, "SCRUM-1115: a manager's own parks only");
    assert.equal((await preview(elsewhere, partyA.id, `deposit-request/${randomUUID()}/cancel/preview`)).status, 404);
    assert.equal((await preview("", partyA.id, "menu-link/preview")).status, 401);
    assert.equal(asked.length, before, "the platform was never asked");
  });

  await check("the press with the fingerprint still matching is sent, the fingerprint taken off; a changed one refused with the new preview; none, sent as before", async () => {
    fingerprintNow = "zz-fp-1";
    const before = sends().length;
    const matching = await call(app, "POST", `/api/events/${partyA.id}/beo/menu-link`, manager, { actionId: randomUUID(), previewFingerprint: "zz-fp-1" });
    assert.equal(matching.status, 200, JSON.stringify(matching.body));
    assert.equal(sends().length, before + 1);
    assert.equal(sends().at(-1)!.url, `/otoapp/parties/${partyA.id}/menu-link`);
    assert.deepEqual(sends().at(-1)!.body, { link: `${PUBLIC_ORIGIN}/menu-select/${token}`, actorAppUserId: managerA.id }, "the platform's send never sees the fingerprint");

    fingerprintNow = "zz-fp-2";
    const changed = await call(app, "POST", `/api/events/${partyA.id}/beo/menu-link`, manager, { actionId: randomUUID(), previewFingerprint: "zz-fp-1" });
    assert.equal(changed.status, 409);
    assert.equal(changed.body.code, "PARTY_SEND_CHANGED");
    assert.equal(changed.body.message, "This changed since you looked. Look again.");
    assert.equal(PartySendPreviewSchema.parse(changed.body.preview).fingerprint, "zz-fp-2");
    assert.equal(sends().length, before + 1, "nothing was sent");

    const depositChanged = await call(app, "POST", `/api/events/${partyA.id}/beo/deposit-request`, manager, { actionId: randomUUID(), amount: 3000, previewFingerprint: "zz-fp-1" });
    assert.equal(depositChanged.status, 409);
    assert.equal(depositChanged.body.code, "PARTY_SEND_CHANGED");
    const resendChanged = await call(app, "POST", `/api/events/${partyA.id}/beo/deposit-request/${randomUUID()}/resend`, manager, { actionId: randomUUID(), previewFingerprint: "zz-fp-1" });
    assert.equal(resendChanged.body.code, "PARTY_SEND_CHANGED");
    assert.equal(sends().length, before + 1, "nothing was sent for any of them");

    const older = await call(app, "POST", `/api/events/${partyA.id}/beo/deposit-request`, manager, { actionId: randomUUID(), amount: 3000 });
    assert.equal(older.status, 200, "a page opened before the window: sent as it always was");
    assert.deepEqual(sends().at(-1)!.body, { amountSatang: 300_000, actorAppUserId: managerA.id, conversationId: partyA.chat });
    const cancelled = await call(app, "POST", `/api/events/${partyA.id}/beo/deposit-request/${randomUUID()}/cancel`, manager, { actionId: randomUUID(), previewFingerprint: "zz-fp-2" });
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.deepEqual(sends().at(-1)!.body, { actorAppUserId: managerA.id });

    const bad = await call(app, "POST", `/api/events/${partyA.id}/beo/menu-link`, manager, { actionId: randomUUID(), previewFingerprint: 12 });
    assert.equal(bad.status, 400);
    assert.equal((await call(app, "POST", `/api/events/${partyA.id}/beo/menu-link`, staff, { actionId: randomUUID(), previewFingerprint: "zz-fp-2" })).status, 403);
  });

  await check("a preview the platform refuses does not stop a press: the send answers in its own words (a replayed press is answered as made)", async () => {
    previewRefusal = { status: 409, code: "DEPOSIT_REQUEST_OPEN", message: "A deposit request is already open for this party." };
    const before = sends().length;
    const res = await call(app, "POST", `/api/events/${partyA.id}/beo/deposit-request`, manager, { actionId: randomUUID(), amount: 3000, previewFingerprint: "zz-fp-old" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(sends().length, before + 1);
    previewRefusal = null;
  });

  console.log(`party-send-preview.check: ${checks} checks passed`);
} finally {
  for (const child of children) child.kill();
  platform.close();
  await pool.end();
}
process.exit(checks === 6 ? 0 : 1);
