// seed: its own — one park group of ZZ TEST rows (two branches, an admin, a
// manager of the second branch, ZZ TEST employees, offboardings, letters and
// contracts), made here. Not a Playwright file: it boots the app's real routes
// (tests/harness/serve-routes.ts) against a database whose otoapp schema is
// migrated, with a stand-in for the platform bucket served from this process,
// and runs the rebuild tool itself (server/tools/rebuild-signed-contracts.ts).
//
// SCRUM-1090 and SCRUM-1057, over HTTP:
//
//   1. A signed resignation letter made without a template, signed the way
//      the app signed such letters (no text, no PDF): Download builds it from
//      its signing record — the page's words, the offboarding's reason and
//      last working day, the stored signature, name and date, the branch
//      letterhead and the footer line — stores it and names it on the letter;
//      a second Download builds nothing and serves the same file.
//   2. The same for a termination letter, which never reads "voluntarily". A
//      letter whose offboarding's last working day was changed after the
//      signing is not rebuilt: 400, nothing built or stored, its id logged.
//   3. A warning letter without text still answers "Missing signature data";
//      a template letter is made at signing as before, with no footer line.
//   4. A manager without the employee's branch gets 403 and nothing is built.
//   5. A signed contract in the shape of the lost ones (its path on the old
//      server's disk, no file): the tool's dry run, --build and --compare
//      write nothing; --write --only writes that one file at the key the
//      record names, with If-None-Match; the contract's Download opens it, the
//      same pages, pictures and text as the original with the footer line
//      added; a second run writes nothing; the record is unchanged; flags it
//      does not know stop it.
//   6. A leaving letter without a template signed from now on has its PDF at
//      signing, in the page's words, with no footer line.
//
// Usage, from apps/oto-app, with DATABASE_URL naming a database whose otoapp
// schema the app's migrator has built (CI's OTO App job runs exactly this):
//   npx tsx tests/signed-documents-routes.check.ts
// PDFs are rendered by Chromium: PUPPETEER_EXECUTABLE_PATH names it, or a usual
// install path is found. The platform's suite runs it against a fresh test
// database (apps/api/test/s1057-1090-signed-documents.test.ts). Every run makes
// its own rows and asks the tool about them alone (--only), so a database other
// checks have used is fine.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import pg from "pg";
import { PDFParse } from "pdf-parse";

const APP_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("signed-documents-routes.check: DATABASE_URL is not set");
  process.exit(2);
}
const CHROMIUM = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p): p is string => !!p && existsSync(p));
if (!CHROMIUM) {
  console.error("signed-documents-routes.check: no Chromium to render PDFs with — set PUPPETEER_EXECUTABLE_PATH");
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 4 });
const q = async <T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  (await pool.query<T>(text, params)).rows;

/** The app's own password format (`hashPassword` in server/auth.ts): scrypt, 64 bytes, then the salt. */
const hash = (password: string) => {
  const salt = randomBytes(16).toString("hex");
  return `${scryptSync(password, salt, 64).toString("hex")}.${salt}`;
};
const PASSWORD = "zz-test-password";
const run = randomBytes(3).toString("hex");
/** A Bangkok calendar date `n` days from today. */
const day = (n: number) => new Date(Date.now() + 7 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
/** Today's date on the park's clock, DD/MM/YYYY. */
const parkToday = () => {
  const [y, m, d] = day(0).split("-");
  return `${d}/${m}/${y}`;
};
/** A Bangkok YYYY-MM-DD as DD/MM/YYYY. */
const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("/");

// ─── A ZZ TEST signature picture: a real PNG, never anyone's signature ────────

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (bytes: Buffer) => {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
/** An RGBA PNG of scattered dark strokes, as a signature pad's picture has an alpha layer. */
function signaturePng(width = 60, height = 24): string {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows: Buffer[] = [];
  const noise = randomBytes(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 4);
    for (let x = 0; x < width; x += 1) {
      const ink = noise[y * width + x]! > 200;
      row.set(ink ? [20, 20, 60, 255] : [255, 255, 255, 0], 1 + x * 4);
    }
    rows.push(row);
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(Buffer.concat(rows))),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}
const SIGNATURE = signaturePng();

// ─── The park group ──────────────────────────────────────────────────────────

const TENANT = randomUUID();
await q("insert into tenants (id, name, slug) values ($1, $2, $3)", [TENANT, `ZZ TEST signed ${run}`, `zz-signed-${run}`]);
const X = randomUUID();
const Y = randomUUID();
for (const [id, label] of [[X, "x"], [Y, "y"]] as const) {
  await q("insert into branches (id, tenant_id, name, address, timezone) values ($1, $2, $3, $4, 'Asia/Bangkok')", [
    id,
    TENANT,
    `ZZ TEST Park ${label} ${run}`,
    `ZZ TEST road ${label}`,
  ]);
}
async function user(role: string, email: string, branch: string | null): Promise<string> {
  const id = randomUUID();
  await q(
    `insert into users (id, email, password, full_name, role, is_active, must_change_password)
     values ($1, $2, $3, $4, $5, true, false)`,
    [id, email, hash(PASSWORD), `ZZ TEST ${role} ${run}`, role],
  );
  await q("insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, $3, $4)", [
    TENANT,
    id,
    branch,
    branch ? "selected_branches" : "all_branches",
  ]);
  return id;
}
const ADMIN = `zz-signed-admin-${run}@example.com`;
const LIMITED = `zz-signed-limited-${run}@example.com`;
await user("admin", ADMIN, null);
await user("manager", LIMITED, Y);

async function employee(label: string, branch = X): Promise<{ id: string; name: string }> {
  const id = randomUUID();
  const name = `ZZ TEST ${run} ${label}`;
  await q("insert into employees (id, tenant_id, branch_id, full_name, nickname, email, status) values ($1, $2, $3, $4, 'ZZ', $5, 'active')", [
    id,
    TENANT,
    branch,
    name,
    `zz-signed-${label}-${id.slice(0, 8)}@example.com`,
  ]);
  return { id, name };
}

// ─── A stand-in for the platform bucket ─────────────────────────────────────
//
// Private, as the real one is (only a signed request is answered), and S3's
// conditional write: a PUT with If-None-Match: * over an object is 412.

const BUCKET = `zz-signed-${run}`;
const objects = new Map<string, { body: Buffer; meta: Record<string, string> }>();
const bucketLog: Array<{ method: string; path: string; ifNoneMatch: string | null }> = [];

/** The SDK may stream a body as aws-chunked (`<hex>[;ext]\r\n<data>\r\n ... 0\r\n<trailers>\r\n\r\n`). */
function decodeAwsChunked(raw: Buffer): Buffer {
  const out: Buffer[] = [];
  let at = 0;
  for (;;) {
    const eol = raw.indexOf("\r\n", at);
    if (eol < 0) break;
    const size = parseInt(raw.subarray(at, eol).toString("latin1").split(";")[0]!, 16);
    if (!size) break;
    out.push(raw.subarray(eol + 2, eol + 2 + size));
    at = eol + 2 + size + 2;
  }
  return Buffer.concat(out);
}
const readBody = (req: IncomingMessage) =>
  new Promise<Buffer>((resolve, reject) => {
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => parts.push(c));
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });

const bucketServer = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://bucket");
  const path = decodeURIComponent(url.pathname);
  const signed = url.searchParams.has("X-Amz-Signature") || /^AWS4-HMAC-SHA256 /.test(String(req.headers.authorization ?? ""));
  const ifNoneMatch = req.headers["if-none-match"] ? String(req.headers["if-none-match"]) : null;
  bucketLog.push({ method: req.method ?? "", path, ifNoneMatch });
  if (!signed) {
    res.writeHead(403, { "content-type": "application/xml" });
    res.end("<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>");
    return;
  }
  if (req.method === "PUT") {
    const raw = await readBody(req);
    if (ifNoneMatch === "*" && objects.has(path)) {
      res.writeHead(412, { "content-type": "application/xml" });
      res.end("<Error><Code>PreconditionFailed</Code><Message>At least one of the pre-conditions you specified did not hold</Message></Error>");
      return;
    }
    const chunked = /aws-chunked/.test(String(req.headers["content-encoding"] ?? "")) ||
      String(req.headers["x-amz-content-sha256"] ?? "").startsWith("STREAMING-");
    const meta = Object.fromEntries(
      Object.entries(req.headers)
        .filter(([k]) => k.startsWith("x-amz-meta-"))
        .map(([k, v]) => [k.slice("x-amz-meta-".length), String(v)]),
    );
    objects.set(path, { body: chunked ? decodeAwsChunked(raw) : raw, meta });
    res.writeHead(200, { etag: '"zz"' });
    res.end();
    return;
  }
  if (req.method === "DELETE") {
    objects.delete(path);
    res.writeHead(204);
    res.end();
    return;
  }
  const object = objects.get(path);
  if (!object) {
    res.writeHead(404, { "content-type": "application/xml" });
    res.end(req.method === "HEAD" ? undefined : "<Error><Code>NoSuchKey</Code></Error>");
    return;
  }
  res.writeHead(200, { "content-type": "application/pdf", "content-length": String(object.body.length) });
  res.end(req.method === "HEAD" ? undefined : object.body);
});
await new Promise<void>((resolve) => bucketServer.listen(0, "127.0.0.1", resolve));
const BUCKET_PORT = (bucketServer.address() as AddressInfo).port;
const puts = (path: string) => bucketLog.filter((r) => r.method === "PUT" && r.path === path);

// ─── The server and the tool ─────────────────────────────────────────────────

const children: ChildProcess[] = [];
const APP_ENV = {
  NODE_ENV: "test",
  APP_ENV: "dev",
  STORAGE_ENV_PREFIX: "zz-test",
  OTOAPP_LEGACY_LOGIN: "true",
  LOG_LEVEL: "warn",
  TZ: "UTC",
  DEPLOY_ENV: "local",
  OTOAPP_JOBS: "platform",
  USE_AWS_REKOGNITION: "false",
  OBJECT_STORAGE: "s3",
  S3_BUCKET: BUCKET,
  S3_ENDPOINT: "127.0.0.1",
  S3_PORT: String(BUCKET_PORT),
  S3_USE_SSL: "false",
  AWS_REGION: "auto",
  AWS_ACCESS_KEY_ID: "zz-access",
  AWS_SECRET_ACCESS_KEY: "zz-secret",
  PUPPETEER_EXECUTABLE_PATH: CHROMIUM,
  SESSION_SECRET: `zz-session-${run}`,
};
const TSX = join(APP_DIR, "node_modules", "tsx", "dist", "cli.mjs");
/** Everything the server has printed, for the lines a route logs. */
let serverLog = "";

async function serve(): Promise<string> {
  const child = spawn(process.execPath, [TSX, "tests/harness/serve-routes.ts"], {
    cwd: APP_DIR,
    env: { ...process.env, ...APP_ENV },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  let output = "";
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`harness did not start:\n${output}`)), 90_000);
    const read = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      serverLog += chunk.toString("utf8");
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

/**
 * The rebuild tool, with this process's bucket and database: its source by
 * default, or the bundle a deployment runs (`npm run build` first) with
 * SIGNED_DOCUMENTS_TOOL=bundle. The park's own zone on purpose: the signing
 * time is read as the UTC the app stores, whatever the zone the tool runs in.
 */
const TOOL =
  process.env.SIGNED_DOCUMENTS_TOOL === "bundle"
    ? [join(APP_DIR, "dist", "rebuild-signed-contracts.cjs")]
    : [TSX, "server/tools/rebuild-signed-contracts.ts"];
function tool(args: string[]): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...TOOL, ...args], {
      cwd: APP_DIR,
      env: { ...process.env, ...APP_ENV, TZ: "Asia/Bangkok", DATABASE_URL },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout!.on("data", (c: Buffer) => (output += c.toString("utf8")));
    child.stderr!.on("data", (c: Buffer) => (output += c.toString("utf8")));
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`the tool did not finish:\n${output}`));
    }, 180_000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    });
  });
}

interface Answer {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a JSON answer read field by field below
  location: string | null;
}
let ORIGIN = "";
async function call(method: string, path: string, opts: { cookie?: string; body?: unknown } = {}): Promise<Answer> {
  const res = await fetch(`${ORIGIN}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(opts.cookie ? { cookie: opts.cookie } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON — kept as text for the message.
  }
  return { status: res.status, body, location: res.headers.get("location") };
}
const show = (a: Answer) => `${a.status} ${typeof a.body === "string" ? a.body.slice(0, 300) : JSON.stringify(a.body)?.slice(0, 300)}`;
async function signIn(email: string): Promise<string> {
  const res = await fetch(`${ORIGIN}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: email, password: PASSWORD }),
  });
  assert.equal(res.status, 200, `sign-in as ${email}: ${res.status} ${await res.text()}`);
  return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

/** The PDF a Download hands out: a short-lived signed URL of the stand-in bucket, followed. */
async function downloaded(answer: Answer, what: string): Promise<{ path: string; pdf: Buffer }> {
  assert.equal(answer.status, 302, `${what}: ${show(answer)}`);
  const url = new URL(answer.location ?? "");
  assert.equal(url.host, `127.0.0.1:${BUCKET_PORT}`, what);
  assert.ok(url.searchParams.get("X-Amz-Signature"), `${what} is signed`);
  const res = await fetch(url);
  assert.equal(res.status, 200, what);
  const pdf = Buffer.from(await res.arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString("latin1"), "%PDF-", `${what} is a PDF`);
  return { path: decodeURIComponent(url.pathname), pdf };
}

async function reading(pdf: Buffer): Promise<{ pages: number; images: number; text: string }> {
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  try {
    const text = await parser.getText({ pageJoiner: "" });
    return {
      pages: text.total,
      images: (pdf.toString("latin1").match(/\/Subtype\s*\/Image\b/g) ?? []).length,
      text: text.pages.map((p) => p.text).join("\n"),
    };
  } finally {
    await parser.destroy();
  }
}
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const FOOTER = () => `Rebuilt from the signing record on ${parkToday()}`;

let checks = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${name}`);
};

try {
  ORIGIN = await serve();
  const admin = await signIn(ADMIN);
  const limited = await signIn(LIMITED);

  /** A leaver: an offboarding as the app records it, then a letter made without a template. */
  async function leaver(label: string, offboardingType: "resignation" | "termination", reasonText: string | undefined, lastWorkingDay: string) {
    const e = await employee(label);
    const off = await call("POST", `/api/employees/${e.id}/offboarding`, {
      cookie: admin,
      body: { offboardingType, reasonCode: offboardingType === "resignation" ? "personal_reasons" : "misconduct", reasonText, lastWorkingDay, confirmed: true },
    });
    assert.equal(off.status, 201, `offboarding ${label}: ${show(off)}`);
    const letter = await call("POST", `/api/employees/${e.id}/letters`, { cookie: admin, body: { letterType: offboardingType } });
    assert.equal(letter.status, 201, `letter ${label}: ${show(letter)}`);
    assert.equal(letter.body.renderedHtmlSnapshot, "", "made without a template: no text");
    return { ...e, letterId: letter.body.id as string, token: letter.body.signingToken as string };
  }
  /** Signed the way the app signed a letter without text before: the signature, name and date stored, no PDF. */
  const SIGNED_AT = "2026-05-14 10:30:00";
  async function signedTheOldWay(letterId: string, name: string) {
    await q(
      `update employee_letters set status = 'signed', signed_at = $2, signature_image_url = $3, employee_signed_name = $4,
              employee_signed_date = '14/05/2026', signing_token = null, signed_pdf_path = null where id = $1`,
      [letterId, SIGNED_AT, SIGNATURE, name],
    );
  }
  const letterPath = (letterId: string) => `/${BUCKET}/zz-test/letters/signed_letter_${letterId}.pdf`;
  const storedLetterPath = async (letterId: string) =>
    (await q<{ signed_pdf_path: string | null }>("select signed_pdf_path from employee_letters where id = $1", [letterId]))[0]!.signed_pdf_path;

  // ── 1-2. Leaving letters made without a template ──────────────────────────
  console.log("1. a resignation letter signed without a template opens, built from its signing record:");
  const lastDayA = day(-3);
  const a = await leaver("leaver-a", "resignation", "ZZ TEST reason <moving & away>", lastDayA);
  await signedTheOldWay(a.letterId, a.name);

  await check("before: no text, no PDF — the shape of the letters that answered \"Missing signature data\"", async () => {
    const row = (await q<{ rendered_html_snapshot: string; signed_pdf_path: string | null; status: string }>(
      "select rendered_html_snapshot, signed_pdf_path, status from employee_letters where id = $1",
      [a.letterId],
    ))[0]!;
    assert.deepEqual([row.rendered_html_snapshot, row.signed_pdf_path, row.status], ["", null, "signed"]);
  });

  let letterAPdf = Buffer.alloc(0);
  await check("Download builds it once: the page's words, the reason and last working day, the signature block, the letterhead and the footer line", async () => {
    const got = await downloaded(await call("GET", `/api/employees/${a.id}/letters/${a.letterId}/download`, { cookie: admin }), "the resignation letter");
    assert.equal(got.path, letterPath(a.letterId), "stored where every signed letter is");
    letterAPdf = got.pdf;
    const r = await reading(got.pdf);
    const words = flat(r.text);
    for (const expected of [
      `ZZ TEST Park x ${run}`,
      "ZZ TEST road x",
      "Resignation Letter",
      `This is to confirm that ${a.name} is leaving the company voluntarily.`,
      "Reason: ZZ TEST reason <moving & away>",
      `Last working day: ${ddmmyyyy(lastDayA)}`,
      "Acknowledgment",
      "Employee Signature",
      `Name: ${a.name}`,
      "Date: 14/05/2026",
      FOOTER(),
    ]) {
      assert.ok(words.includes(expected), `the letter says "${expected}"`);
    }
    assert.ok(r.images >= 1, "the signature picture is drawn");
    assert.equal(await storedLetterPath(a.letterId), letterPath(a.letterId), "the letter now names its file");
    assert.equal(puts(letterPath(a.letterId)).length, 1);
  });

  await check("a second Download builds nothing and serves the same file", async () => {
    const again = await downloaded(await call("GET", `/api/employees/${a.id}/letters/${a.letterId}/download`, { cookie: admin }), "the second download");
    assert.equal(again.path, letterPath(a.letterId));
    assert.deepEqual(again.pdf, letterAPdf);
    assert.equal(puts(letterPath(a.letterId)).length, 1, "no second build");
  });

  console.log("2. a termination letter the same way, in the page's own words:");
  const lastDayB = day(-1);
  const b = await leaver("leaver-b", "termination", undefined, lastDayB);
  await signedTheOldWay(b.letterId, b.name);

  await check("a termination letter reads \"is leaving the company.\", no \"voluntarily\", no Reason line without a reason", async () => {
    const got = await downloaded(await call("GET", `/api/employees/${b.id}/letters/${b.letterId}/download`, { cookie: admin }), "the termination letter");
    const words = flat((await reading(got.pdf)).text);
    assert.ok(words.includes("Termination Letter"));
    assert.ok(words.includes(`This is to confirm that ${b.name} is leaving the company.`), "the page's words");
    assert.ok(!words.includes("voluntarily"));
    assert.ok(!words.includes("Reason:"));
    assert.ok(words.includes(`Last working day: ${ddmmyyyy(lastDayB)}`));
    assert.ok(words.includes(FOOTER()));
    assert.equal(await storedLetterPath(b.letterId), letterPath(b.letterId));
  });

  await check("a letter whose offboarding's last working day was changed after the signing is not rebuilt: 400, nothing built or stored, the id alone logged", async () => {
    const f = await leaver("leaver-f", "resignation", "ZZ TEST reason f", day(-3));
    await signedTheOldWay(f.letterId, f.name);
    const moved = await call("PATCH", `/api/employees/${f.id}/offboarding`, { cookie: admin, body: { lastWorkingDay: day(-2), confirmed: true } });
    assert.equal(moved.status, 200, `the last working day changed after the signing: ${show(moved)}`);
    const answer = await call("GET", `/api/employees/${f.id}/letters/${f.letterId}/download`, { cookie: admin });
    assert.equal(answer.status, 400, show(answer));
    assert.match(String(answer.body.message), /changed after the employee signed/);
    assert.equal(answer.location, null);
    assert.equal(puts(letterPath(f.letterId)).length, 0, "nothing built");
    assert.equal(await storedLetterPath(f.letterId), null, "nothing stored");
    // The server's own output reaches this process a moment after its answer.
    for (let waited = 0; !serverLog.includes(`letter=${f.letterId}`) && waited < 5_000; waited += 50) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const logged = serverLog.split("\n").filter((l) => l.includes(f.letterId));
    assert.deepEqual(logged.map((l) => l.trim()), [`[LetterPdf] not rebuilt: offboarding changed after signing letter=${f.letterId}`], serverLog.slice(-2000));
    // Asked again, the same answer: nothing is built later either.
    const again = await call("GET", `/api/employees/${f.id}/letters/${f.letterId}/download`, { cookie: admin });
    assert.equal(again.status, 400, show(again));
    assert.equal(puts(letterPath(f.letterId)).length, 0);
  });

  // ── 3. What does not change ────────────────────────────────────────────────
  console.log("3. a warning letter without text and a template letter are as they were:");

  await check("a warning letter without text still answers \"Missing signature data\", and nothing is built", async () => {
    const e = await employee("warned");
    const made = await call("POST", `/api/employees/${e.id}/letters`, { cookie: admin, body: { letterType: "warning" } });
    assert.equal(made.status, 201, show(made));
    await signedTheOldWay(made.body.id, e.name);
    const answer = await call("GET", `/api/employees/${e.id}/letters/${made.body.id}/download`, { cookie: admin });
    assert.equal(answer.status, 400, show(answer));
    assert.equal(answer.body.message, "Unable to generate signed PDF. Missing signature data.");
    assert.equal(puts(letterPath(made.body.id)).length, 0);
    assert.equal(await storedLetterPath(made.body.id), null);
  });

  await check("a template letter is made at signing as before: its own text, no footer line", async () => {
    const e = await employee("template-leaver");
    const off = await call("POST", `/api/employees/${e.id}/offboarding`, {
      cookie: admin,
      body: { offboardingType: "resignation", reasonCode: "relocation", lastWorkingDay: day(-2), confirmed: true },
    });
    assert.equal(off.status, 201, show(off));
    const template = await call("POST", "/api/templates", {
      cookie: admin,
      body: { name: `ZZ TEST resignation ${run}`, htmlBody: "<h1>ZZ TEST template letter</h1><p>{{employee.full_name}} resigns.</p>", templateType: "resignation" },
    });
    assert.equal(template.status, 201, show(template));
    const made = await call("POST", `/api/employees/${e.id}/letters`, { cookie: admin, body: { letterType: "resignation", templateId: template.body.id } });
    assert.equal(made.status, 201, show(made));
    const signedLetter = await call("POST", `/api/letter-sign/${made.body.signingToken}`, { body: { signatureImage: SIGNATURE, signedName: e.name } });
    assert.equal(signedLetter.status, 200, show(signedLetter));
    assert.equal(signedLetter.body.signedPdfPath, letterPath(made.body.id), "made at signing, as before");
    const got = await downloaded(await call("GET", `/api/employees/${e.id}/letters/${made.body.id}/download`, { cookie: admin }), "the template letter");
    const words = flat((await reading(got.pdf)).text);
    assert.ok(words.includes("ZZ TEST template letter"));
    assert.ok(!words.includes("Rebuilt from the signing record"), "no footer on a letter made at signing");
    assert.equal(puts(letterPath(made.body.id)).length, 1);
  });

  // ── 4. Access ──────────────────────────────────────────────────────────────
  console.log("4. access first:");

  await check("a manager without the employee's branch gets 403 and nothing is built; signed out is 401", async () => {
    const c = await leaver("leaver-c", "resignation", "ZZ TEST reason", day(-4));
    await signedTheOldWay(c.letterId, c.name);
    const path = `/api/employees/${c.id}/letters/${c.letterId}/download`;
    const refused = await call("GET", path, { cookie: limited });
    assert.equal(refused.status, 403, show(refused));
    assert.equal(refused.location, null);
    assert.equal((await call("GET", path)).status, 401);
    assert.equal(puts(letterPath(c.letterId)).length, 0, "nothing built");
    assert.equal(await storedLetterPath(c.letterId), null);
  });

  // ── 5. The contract rebuild tool ───────────────────────────────────────────
  console.log("5. a signed contract whose file was lost, rebuilt by the tool:");
  const contractTemplate = await call("POST", "/api/templates", {
    cookie: admin,
    body: {
      name: `ZZ TEST contract ${run}`,
      htmlBody: `<h1>ZZ TEST Employment Contract</h1><p>{{employee.full_name}} joins as {{contract.position_title}}.</p>${Array.from(
        { length: 40 },
        (_, i) => `<p>ZZ TEST clause ${i + 1}: the ZZ TEST terms of clause ${i + 1} apply to both ZZ TEST parties.</p>`,
      ).join("")}`,
      templateType: "employment",
    },
  });
  assert.equal(contractTemplate.status, 201, show(contractTemplate));
  const merge = { positionTitle: "ZZ Host", salaryThb: 15000, startDate: day(1) };
  async function signedContract(label: string): Promise<{ id: string; employeeId: string }> {
    const e = await employee(label);
    const made = await call("POST", "/api/contracts/finalize", {
      cookie: admin,
      body: { employeeId: e.id, templateId: contractTemplate.body.id, mergeDataJson: merge, generateSigningLink: true },
    });
    assert.equal(made.status, 201, show(made));
    const signed = await call("POST", `/api/signing/${made.body.signingToken}/sign`, { body: { signatureImage: SIGNATURE, agreedToTerms: true, agreedToPolicy: true } });
    assert.equal(signed.status, 200, show(signed));
    return { id: made.body.id, employeeId: e.id };
  }
  const C = await signedContract("contract-c");
  const D = await signedContract("contract-d");
  const ownKeyOf = (id: string) => `zz-test/contracts/signed_contract_${id}.pdf`;
  const ownPath = (id: string) => `/${BUCKET}/${ownKeyOf(id)}`;
  const oldDisk = (id: string) => `/uploads/signed-contracts/signed_contract_${id}.pdf`;

  const original = await downloaded(await call("GET", `/api/contracts/${C.id}/signed-pdf`, { cookie: admin }), "the original contract");
  // Now in the shape of the lost ones: the path on the old server's disk, no file.
  await q("update contract_instances set signed_pdf_path = $2 where id = $1", [C.id, oldDisk(C.id)]);
  objects.delete(ownPath(C.id));
  const putsBefore = () => bucketLog.filter((r) => r.method === "PUT").length;

  await check("before: the contract's Download answers \"Signed PDF not found\"", async () => {
    const answer = await call("GET", `/api/contracts/${C.id}/signed-pdf`, { cookie: admin });
    assert.equal(answer.status, 404, show(answer));
  });

  await check("the dry run lists it as missing and ready at the key its path names, the one with a file as present, and writes nothing", async () => {
    const mark = putsBefore();
    const out = await tool([`--only=${C.id},${D.id}`]);
    assert.equal(out.code, 0, out.output);
    assert.match(out.output, /mode=dry-run/);
    assert.match(out.output, /signed=2 present=1 missing-ready=1 refused=0/);
    assert.ok(out.output.includes(`ready contract=${C.id} key=${ownKeyOf(C.id)}`), out.output);
    assert.ok(!out.output.includes(`ready contract=${D.id}`));
    assert.equal(putsBefore(), mark, "nothing written");
    assert.ok(!out.output.includes("ZZ TEST") && !out.output.includes("base64"), "no name, text or picture in the output");
  });

  await check("--build renders it in memory and writes nothing", async () => {
    const mark = putsBefore();
    const out = await tool(["--build", `--only=${C.id}`]);
    assert.equal(out.code, 0, out.output);
    assert.match(out.output, new RegExp(`built contract=${C.id} pages=\\d+ bytes=\\d+`));
    assert.equal(putsBefore(), mark);
  });

  await check("--compare rebuilds the one whose file is present: the same pages, pictures and text; nothing written", async () => {
    const mark = putsBefore();
    const out = await tool(["--compare", `--only=${D.id}`]);
    assert.equal(out.code, 0, out.output);
    assert.match(out.output, new RegExp(`compare contract=${D.id} pages=(\\d+)/\\1 images=(\\d+)/\\2 text=same`));
    assert.match(out.output, /compared=1 pages-same=1 images-same=1 text-same=1 all-same=1/);
    assert.equal(putsBefore(), mark);
  });

  await check("--write --only writes that one file at the key the record names, conditionally, with one log line; the record is unchanged", async () => {
    const mark = bucketLog.length;
    const out = await tool(["--write", `--only=${C.id}`]);
    assert.equal(out.code, 0, out.output);
    const wrote = out.output.split("\n").filter((l) => l.includes(" wrote contract="));
    assert.equal(wrote.length, 1, out.output);
    assert.match(wrote[0]!, new RegExp(`wrote contract=${C.id} key=${ownKeyOf(C.id)} bytes=\\d+ pages=\\d+ at=\\d{4}-`));
    const during = bucketLog.slice(mark);
    assert.deepEqual(during.filter((r) => r.method === "PUT").map((r) => [r.path, r.ifNoneMatch]), [[ownPath(C.id), "*"]], "one conditional write, there alone");
    // HEAD to classify, HEAD again right before the write, the write, then HEAD to confirm it.
    assert.deepEqual(during.map((r) => r.method), ["HEAD", "HEAD", "PUT", "HEAD"]);
    assert.equal(objects.get(ownPath(C.id))!.meta["rebuilt-from"], "signing-record");
    assert.equal(objects.get(ownPath(C.id))!.meta["contract-id"], C.id);
    const row = (await q<{ signed_pdf_path: string }>("select signed_pdf_path from contract_instances where id = $1", [C.id]))[0]!;
    assert.equal(row.signed_pdf_path, oldDisk(C.id), "no database change");
  });

  await check("the contract's Download opens the rebuilt file: the original's pages, pictures and text, with the footer line added", async () => {
    const rebuilt = await downloaded(await call("GET", `/api/contracts/${C.id}/signed-pdf`, { cookie: admin }), "the rebuilt contract");
    assert.equal(rebuilt.path, ownPath(C.id));
    const [o, r] = [await reading(original.pdf), await reading(rebuilt.pdf)];
    assert.equal(r.pages, o.pages, "the same pages");
    assert.equal(r.images, o.images, "the same pictures");
    const bare = (s: string) => s.replace(/\s+/g, "");
    const footer = bare(FOOTER());
    assert.equal(bare(r.text).split(footer).join(""), bare(o.text), "the same text but the footer line");
    assert.ok(!o.text.includes("Rebuilt from"));
    assert.equal(bare(r.text).split(footer).length - 1, r.pages, "the footer line on every page");
  });

  await check("a second --write writes nothing: the file is present", async () => {
    const mark = putsBefore();
    const out = await tool(["--write", `--only=${C.id}`]);
    assert.equal(out.code, 0, out.output);
    assert.match(out.output, /signed=1 present=1 missing-ready=0 refused=0/);
    assert.match(out.output, /written=0/);
    assert.equal(putsBefore(), mark);
  });

  await check("a record that lacks its signature picture is refused by reason and never written", async () => {
    const E = await signedContract("contract-e");
    await q("update contract_instances set signed_pdf_path = $2, employee_signature_image = null where id = $1", [E.id, oldDisk(E.id)]);
    objects.delete(ownPath(E.id));
    const mark = putsBefore();
    const out = await tool(["--write", `--only=${E.id}`]);
    assert.equal(out.code, 0, out.output);
    assert.ok(out.output.includes(`refused contract=${E.id} reasons=no-signature`), out.output);
    assert.equal(putsBefore(), mark);
    assert.equal(objects.has(ownPath(E.id)), false);
  });

  await check("flags it does not know, two modes, or an id that is no signed contract stop it before anything is written", async () => {
    const mark = putsBefore();
    for (const args of [["--write", "--compare"], ["--force"], ["--only=zz"], [`--only=${randomUUID()}`, "--write"]]) {
      const out = await tool(args);
      assert.equal(out.code, 2, `${args.join(" ")}: ${out.output}`);
      assert.match(out.output, /nothing (read or )?(built or )?written/);
    }
    assert.equal(putsBefore(), mark);
  });

  // ── 6. New letters without a template ──────────────────────────────────────
  console.log("6. a leaving letter without a template signed from now on has its PDF at signing:");

  await check("a resignation letter without a template signed now has its PDF at signing, in the page's words, with no footer line", async () => {
    const lastDay = day(-5);
    const d = await leaver("leaver-d", "resignation", "ZZ TEST reason d", lastDay);
    const signedLetter = await call("POST", `/api/letter-sign/${d.token}`, { body: { signatureImage: SIGNATURE, signedName: d.name } });
    assert.equal(signedLetter.status, 200, show(signedLetter));
    assert.equal(signedLetter.body.signedPdfPath, letterPath(d.letterId), "made at signing");
    assert.equal(puts(letterPath(d.letterId)).length, 1);
    const got = await downloaded(await call("GET", `/api/employees/${d.id}/letters/${d.letterId}/download`, { cookie: admin }), "the letter signed now");
    const words = flat((await reading(got.pdf)).text);
    for (const expected of [
      "Resignation Letter",
      `This is to confirm that ${d.name} is leaving the company voluntarily.`,
      "Reason: ZZ TEST reason d",
      `Last working day: ${ddmmyyyy(lastDay)}`,
      `Name: ${d.name}`,
      `Date: ${parkToday()}`,
    ]) {
      assert.ok(words.includes(expected), `the letter says "${expected}"`);
    }
    assert.ok(!words.includes("Rebuilt from the signing record"), "made at signing: no footer line");
    assert.equal(puts(letterPath(d.letterId)).length, 1, "the download serves it, nothing rebuilt");
  });
} finally {
  for (const child of children) child.kill();
  bucketServer.close();
  await pool.end();
}

console.log(`\nsigned-documents-routes.check: ${checks} checks passed`);
