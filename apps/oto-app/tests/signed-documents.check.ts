// seed: none — no database; ZZ TEST documents only, rendered by Chromium, and
// a stand-in for the platform bucket served from this process, in memory.
// Usage, from apps/oto-app: npx tsx tests/signed-documents.check.ts
// (PUPPETEER_EXECUTABLE_PATH names Chromium, or a usual install path is found.)
//
// SCRUM-1090 and SCRUM-1057: signed documents rebuilt from their signing record.
//
//   1. A leaving letter made without a template says what the employee's
//      signing page showed (client/src/pages/letter-signing-page.tsx):
//      "voluntarily" for a resignation only; the reason only when the
//      offboarding has one; the last working day from the offboarding, else
//      the letter's copy, on the park's clock; every value escaped. It is not
//      rebuilt when its stored signing date is not its signing time's, or its
//      offboarding was changed after the signing.
//   2. The footer line: printed on every page of a rebuilt letter or contract
//      and nowhere else; the page count is the same with and without it.
//   3. A signed contract is rebuilt from exactly what its sign route passed
//      the builder, and refused, by reason, when its record lacks a part.
//   4. The tool's flags.
//   5. The run, over in-memory records and an in-memory bucket: the dry run,
//      --build and --compare write nothing; --write writes only the missing,
//      complete files at the key the record names, never over a file, one log
//      line each; a second run writes nothing; --only and --limit hold; a
//      missing file whose path is not the old server's disk only by --only.
//   6. The bucket for the run against a stand-in that honours If-None-Match:
//      a conditional write over a file is "present" and leaves its bytes.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";

const CHROMIUM = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p): p is string => !!p && existsSync(p));
if (!CHROMIUM) {
  console.error("signed-documents.check: no Chromium to render PDFs with — set PUPPETEER_EXECUTABLE_PATH");
  process.exit(2);
}

// ─── A stand-in for the platform bucket (section 6) ─────────────────────────

const objects = new Map<string, Buffer>();
const bucketLog: string[] = [];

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
  bucketLog.push(`${req.method} ${path}${req.headers["if-none-match"] ? ` if-none-match=${req.headers["if-none-match"]}` : ""}`);
  if (!signed) {
    res.writeHead(403, { "content-type": "application/xml" });
    res.end("<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>");
    return;
  }
  if (req.method === "PUT") {
    const raw = await readBody(req);
    // S3's conditional write: If-None-Match: * over an object is 412.
    if (req.headers["if-none-match"] === "*" && objects.has(path)) {
      res.writeHead(412, { "content-type": "application/xml" });
      res.end("<Error><Code>PreconditionFailed</Code><Message>At least one of the pre-conditions you specified did not hold</Message></Error>");
      return;
    }
    const chunked = /aws-chunked/.test(String(req.headers["content-encoding"] ?? "")) ||
      String(req.headers["x-amz-content-sha256"] ?? "").startsWith("STREAMING-");
    objects.set(path, chunked ? decodeAwsChunked(raw) : raw);
    res.writeHead(200, { etag: '"zz"' });
    res.end();
    return;
  }
  const body = objects.get(path);
  if (!body) {
    res.writeHead(404, { "content-type": "application/xml" });
    res.end(req.method === "HEAD" ? undefined : "<Error><Code>NoSuchKey</Code></Error>");
    return;
  }
  res.writeHead(200, { "content-type": "application/pdf", "content-length": String(body.length) });
  res.end(req.method === "HEAD" ? undefined : body);
});
await new Promise<void>((resolve) => bucketServer.listen(0, "127.0.0.1", resolve));
const PORT = (bucketServer.address() as AddressInfo).port;
const BUCKET = `zz-signed-${randomBytes(4).toString("hex")}`;

// The app's configuration, set before its modules are imported (config/env.ts
// reads it once, at import). Nothing here connects to a database.
Object.assign(process.env, {
  APP_ENV: "dev",
  DEPLOY_ENV: "local",
  STORAGE_ENV_PREFIX: "zz-test",
  OBJECT_STORAGE: "s3",
  S3_BUCKET: BUCKET,
  S3_ENDPOINT: "127.0.0.1",
  S3_PORT: String(PORT),
  S3_USE_SSL: "false",
  AWS_REGION: "auto",
  AWS_ACCESS_KEY_ID: "zz-test-key",
  AWS_SECRET_ACCESS_KEY: "zz-test-secret",
  DATABASE_URL: "postgres://zz-test@127.0.0.1:9/zz_test",
  PUPPETEER_EXECUTABLE_PATH: CHROMIUM,
});
const letters = await import("../server/lib/signedDocumentRebuild");
const contracts = await import("../server/lib/signedContractRebuild");
const { generateSignedLetterPdf, generateSignedPdf } = await import("../server/pdf");
const { ownPdfKey } = await import("../server/pdf-storage");
const { createS3Client } = await import("../server/storage/s3Client");
const { PDFParse } = await import("pdf-parse");

// ─── helpers ─────────────────────────────────────────────────────────────────

/** A PNG data URL long enough for the sign route's check (never a real signature). */
const SIGNATURE = `data:image/png;base64,${Buffer.from(randomBytes(120)).toString("base64")}`;
/** A real 1×1 PNG, so Chromium draws an image object (the signature picture's place). */
const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

async function pdfText(pdf: Buffer): Promise<{ pages: string[]; total: number }> {
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  try {
    const text = await parser.getText({ pageJoiner: "" });
    return { pages: text.pages.map((p) => p.text), total: text.total };
  } finally {
    await parser.destroy();
  }
}
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

const failures: string[] = [];
let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`  FAIL ${name}\n       ${error instanceof Error ? error.message.split("\n").join("\n       ") : String(error)}`);
  }
}

const NAME = `ZZ TEST Leaver ${randomBytes(2).toString("hex")}`;
/** 17:00 UTC on 30 May is already 31 May in Bangkok. */
const LATE = new Date("2026-05-30T17:00:00.000Z");

try {
  // ── 1. The leaving letter's wording ────────────────────────────────────────
  console.log("1. a leaving letter without a template says what the signing page showed:");

  await check("a resignation reads \"voluntarily\"; a termination does not, and ends \"is leaving the company.\"", () => {
    const resignation = letters.signingPageLetterHtml(
      letters.leavingLetterFacts({ letterType: "resignation", employeeSignedName: NAME }, { reasonText: null, lastWorkingDay: null }),
    );
    assert.match(resignation, /^<h1>Resignation Letter<\/h1>/);
    assert.ok(resignation.includes(`<p>This is to confirm that <strong>${NAME}</strong> is leaving the company voluntarily.</p>`), resignation);
    const termination = letters.signingPageLetterHtml(
      letters.leavingLetterFacts({ letterType: "termination", employeeSignedName: NAME }, { reasonText: null, lastWorkingDay: null }),
    );
    assert.match(termination, /^<h1>Termination Letter<\/h1>/);
    assert.ok(termination.includes(`<strong>${NAME}</strong> is leaving the company.</p>`), termination);
    assert.ok(!termination.includes("voluntarily"));
  });

  await check("the Reason line only when the offboarding has a reason text; the letter's own copy is not read for it", () => {
    const withReason = letters.signingPageLetterHtml(
      letters.leavingLetterFacts({ letterType: "resignation", employeeSignedName: NAME, metadataJson: { reasonText: "ZZ copy" } }, { reasonText: "ZZ TEST moving away" }),
    );
    assert.ok(withReason.includes("<p>Reason: ZZ TEST moving away</p>"), withReason);
    for (const reasonText of [null, "", undefined]) {
      const none = letters.signingPageLetterHtml(
        letters.leavingLetterFacts({ letterType: "resignation", employeeSignedName: NAME, metadataJson: { reasonText: "ZZ copy" } }, { reasonText }),
      );
      assert.ok(!none.includes("Reason"), none);
    }
  });

  await check("the last working day: the offboarding's, else the letter's copy, else no line; on the park's clock", () => {
    const fromOffboarding = letters.leavingLetterFacts(
      { letterType: "resignation", employeeSignedName: NAME, metadataJson: { lastWorkingDay: "2026-04-01T00:00:00.000Z" } },
      { lastWorkingDay: new Date("2026-05-31T00:00:00.000Z") },
    );
    assert.equal(fromOffboarding.lastWorkingDay, "31/05/2026");
    const fromCopy = letters.leavingLetterFacts(
      { letterType: "resignation", employeeSignedName: NAME, metadataJson: { lastWorkingDay: "2026-04-01T00:00:00.000Z" } },
      null,
    );
    assert.equal(fromCopy.lastWorkingDay, "01/04/2026");
    assert.equal(letters.leavingLetterFacts({ letterType: "termination", employeeSignedName: NAME }, null).lastWorkingDay, null);
    assert.ok(!letters.signingPageLetterHtml(letters.leavingLetterFacts({ letterType: "termination", employeeSignedName: NAME }, null)).includes("Last working day"));
    assert.ok(letters.signingPageLetterHtml(fromOffboarding).endsWith("<p>Last working day: 31/05/2026</p>"));
    // 17:00 UTC is the next day in Bangkok, as a phone there showed it.
    assert.equal(letters.signingPageDate(LATE), "31/05/2026");
    assert.equal(letters.signingPageDate(LATE.toISOString()), "31/05/2026");
    assert.equal(letters.signingPageDate("not a date"), "not a date");
  });

  await check("the name is the one signed under, else the employee's; every value is escaped", () => {
    assert.equal(letters.leavingLetterFacts({ letterType: "resignation", employeeSignedName: "ZZ signed" }, null, "ZZ profile").employeeName, "ZZ signed");
    assert.equal(letters.leavingLetterFacts({ letterType: "resignation", employeeSignedName: null }, null, "ZZ profile").employeeName, "ZZ profile");
    const html = letters.signingPageLetterHtml(
      letters.leavingLetterFacts({ letterType: "resignation", employeeSignedName: `ZZ <b>"Q"</b> & 'A'` }, { reasonText: "ZZ <script>x</script>" }),
    );
    assert.ok(html.includes("<strong>ZZ &lt;b&gt;&quot;Q&quot;&lt;/b&gt; &amp; &#39;A&#39;</strong>"), html);
    assert.ok(html.includes("<p>Reason: ZZ &lt;script&gt;x&lt;/script&gt;</p>"), html);
    assert.ok(!html.includes("<script>"));
  });

  await check("only resignation and termination letters have the page's wording; a warning letter has none", () => {
    assert.equal(letters.isLeavingLetterType("resignation"), true);
    assert.equal(letters.isLeavingLetterType("termination"), true);
    assert.equal(letters.isLeavingLetterType("warning"), false);
    assert.equal(letters.isLeavingLetterType(null), false);
  });

  await check("a letter is not rebuilt when its record no longer says what was signed: another stored signing date, or an offboarding changed after the signing", () => {
    type LetterIn = Parameters<typeof letters.leavingLetterRefusals>[0];
    type OffboardingIn = NonNullable<Parameters<typeof letters.leavingLetterRefusals>[1]>;
    /** Signed at 10:30 UTC on 14 May, 14/05/2026 in Bangkok; its copy taken when it was made. */
    const copy = { reasonText: "ZZ TEST reason", lastWorkingDay: "2026-05-31T00:00:00.000Z" };
    const letter = (over: Partial<LetterIn> = {}): LetterIn => ({
      letterType: "resignation",
      signedAt: new Date("2026-05-14T10:30:00.000Z"),
      employeeSignedDate: "14/05/2026",
      employeeSignedName: NAME,
      metadataJson: copy,
      ...over,
    });
    const savedAfter = new Date("2026-06-02T00:00:00.000Z");
    const savedBefore = new Date("2026-05-10T00:00:00.000Z");
    const offboarding = (over: Partial<OffboardingIn> = {}): OffboardingIn => ({
      reasonText: "ZZ TEST reason",
      lastWorkingDay: new Date("2026-05-31T00:00:00.000Z"),
      updatedAt: savedAfter,
      ...over,
    });
    const moved = new Date("2026-06-15T00:00:00.000Z");
    const refusals = letters.leavingLetterRefusals;
    // As signed: saved again after the signing with the same values, or no offboarding, or no stored date.
    assert.deepEqual(refusals(letter(), offboarding()), []);
    assert.deepEqual(refusals(letter(), null), []);
    assert.deepEqual(refusals(letter({ employeeSignedDate: null }), offboarding()), []);
    // The day is compared on the park's clock: 17:00 UTC on 30 May is 31 May in Bangkok, the copy's day.
    assert.deepEqual(refusals(letter(), offboarding({ lastWorkingDay: LATE })), []);
    // A reason the page never printed and an empty one are the same.
    assert.deepEqual(refusals(letter({ metadataJson: { ...copy, reasonText: "" } }), offboarding({ reasonText: null })), []);
    // The stored signing date is not the date of the signing time.
    assert.deepEqual(refusals(letter({ employeeSignedDate: "13/05/2026" }), offboarding()), ["signed-date-differs"]);
    // Changed after the signing: the last working day, or the reason.
    assert.deepEqual(refusals(letter(), offboarding({ lastWorkingDay: moved })), ["offboarding-changed-after-signing"]);
    assert.deepEqual(refusals(letter(), offboarding({ reasonText: "ZZ TEST another reason" })), ["offboarding-changed-after-signing"]);
    // Changed before the signing: what the page showed when it was signed.
    assert.deepEqual(refusals(letter(), offboarding({ lastWorkingDay: moved, updatedAt: savedBefore })), []);
    // No save time, or no copy to compare with: checked as if saved after the signing.
    assert.deepEqual(refusals(letter(), offboarding({ lastWorkingDay: moved, updatedAt: null })), ["offboarding-changed-after-signing"]);
    assert.deepEqual(refusals(letter({ metadataJson: null }), offboarding()), ["offboarding-changed-after-signing"]);
    assert.deepEqual(refusals(letter({ employeeSignedDate: "13/05/2026" }), offboarding({ reasonText: "ZZ TEST x" })), [
      "signed-date-differs",
      "offboarding-changed-after-signing",
    ]);
    assert.deepEqual(refusals(letter({ signedAt: null }), offboarding()), ["no-signed-at"]);
    // The log names the reason and the id alone; the answer is words HR can act on.
    assert.equal(
      letters.leavingLetterRefusalLogLine("zz-letter", ["offboarding-changed-after-signing"]),
      "[LetterPdf] not rebuilt: offboarding changed after signing letter=zz-letter",
    );
    assert.equal(letters.leavingLetterRefusalLogLine("zz-letter", ["signed-date-differs"]), "[LetterPdf] not rebuilt: signed date differs letter=zz-letter");
    assert.match(letters.leavingLetterRefusalMessage(["offboarding-changed-after-signing"]), /changed after the employee signed/);
    assert.match(letters.leavingLetterRefusalMessage(["signed-date-differs"]), /signing date does not match/);
  });

  await check("the letterheads, as the two sign routes build them", () => {
    assert.equal(letters.letterPdfBranchHeader(null), undefined);
    assert.deepEqual(letters.letterPdfBranchHeader({ name: "ZZ Park", address: null, logoUrl: null }), { name: "ZZ Park", address: "", logoUrl: undefined });
    const branch = { name: "ZZ Park", address: "ZZ road", logoUrl: "/api/files/branch-logos/zz.png" };
    assert.equal(contracts.contractPdfBranchHeader({ headerShowLogo: true, headerShowAddress: true }, null, branch), undefined, "no branch named: no letterhead");
    assert.deepEqual(contracts.contractPdfBranchHeader(null, "b", branch), { name: "ZZ Park", address: "ZZ road", logoUrl: branch.logoUrl });
    assert.deepEqual(contracts.contractPdfBranchHeader({ headerShowLogo: false, headerShowAddress: true }, "b", branch), { name: "ZZ Park", address: "ZZ road", logoUrl: undefined });
    assert.deepEqual(contracts.contractPdfBranchHeader({ headerShowLogo: true, headerShowAddress: false }, "b", branch), { name: "", address: "", logoUrl: branch.logoUrl });
    assert.equal(contracts.contractPdfBranchHeader({ headerShowLogo: true, headerShowAddress: false }, "b", { ...branch, logoUrl: null }), undefined);
    assert.equal(contracts.contractPdfBranchHeader({ headerShowLogo: false, headerShowAddress: false }, "b", branch), undefined);
    assert.equal(contracts.contractLetterheadWanted({ headerShowLogo: false, headerShowAddress: false }, "b"), false);
    assert.equal(contracts.contractLetterheadWanted(undefined, "b"), true);
    assert.equal(contracts.contractLetterheadWanted(undefined, null), false);
  });

  // ── 2. The footer line ─────────────────────────────────────────────────────
  console.log("2. the footer line: on every page of a rebuilt document, nowhere else:");

  await check("the line names the park's date of the rebuild", () => {
    assert.equal(letters.rebuiltFooterLine(LATE), "Rebuilt from the signing record on 31/05/2026");
  });

  const FOOTER = letters.rebuiltFooterLine(new Date());

  await check("a ZZ TEST letter in the letter layout: the page's words, then the Acknowledgment; the footer only on the rebuilt one, the pages the same", async () => {
    const facts = letters.leavingLetterFacts(
      { letterType: "resignation", employeeSignedName: NAME },
      { reasonText: "ZZ TEST reason", lastWorkingDay: new Date("2026-05-31T00:00:00.000Z") },
    );
    const html = letters.signingPageLetterHtml(facts);
    const header = { name: "ZZ TEST Park", address: "ZZ TEST road" };
    const plain = await generateSignedLetterPdf(html, randomUUID(), "resignation", facts.employeeName, LATE, PIXEL, header);
    const rebuilt = await generateSignedLetterPdf(html, randomUUID(), "resignation", facts.employeeName, LATE, PIXEL, header, { footerLine: FOOTER });
    const a = await pdfText(plain);
    const b = await pdfText(rebuilt);
    assert.equal(a.total, b.total, "the same pages");
    const words = flat(b.pages.join(" "));
    for (const expected of [
      "ZZ TEST Park",
      "ZZ TEST road",
      "Resignation Letter",
      `This is to confirm that ${NAME} is leaving the company voluntarily.`,
      "Reason: ZZ TEST reason",
      "Last working day: 31/05/2026",
      "Acknowledgment",
      "Employee Signature",
      `Name: ${NAME}`,
      "Date: 31/05/2026",
    ]) {
      assert.ok(words.includes(expected), `the rebuilt letter says "${expected}"`);
    }
    assert.ok(!flat(a.pages.join(" ")).includes("Rebuilt from the signing record"), "no footer without the option");
    for (const page of b.pages) assert.ok(flat(page).includes(FOOTER), "the footer on every page");
    assert.equal(contracts.pdfImageCount(plain), contracts.pdfImageCount(rebuilt), "the same pictures");
    assert.equal(
      contracts.comparableText(a.pages.join("\n"), FOOTER),
      contracts.comparableText(b.pages.join("\n"), FOOTER),
      "the same text once the footer is set aside",
    );
  });

  await check("a ZZ TEST contract of several pages: the same pages, pictures and text with the footer, the footer on every page", async () => {
    const clauses = Array.from({ length: 60 }, (_, i) => `<p>ZZ TEST clause ${i + 1}: the ZZ TEST employee and the ZZ TEST park agree to the ZZ TEST terms of clause ${i + 1}.</p>`).join("");
    const html = `<h1>ZZ TEST Employment Contract</h1>${clauses}<div class="section"><h2>Signatures</h2><div>old block</div></div>`;
    const plain = await generateSignedPdf(html, randomUUID(), NAME, LATE, undefined, PIXEL, undefined);
    const rebuilt = await generateSignedPdf(html, randomUUID(), NAME, LATE, undefined, PIXEL, undefined, { footerLine: FOOTER });
    const a = await pdfText(plain);
    const b = await pdfText(rebuilt);
    assert.ok(a.total >= 2, `several pages (${a.total})`);
    assert.equal(a.total, b.total, "the same pages");
    for (const page of b.pages) assert.ok(flat(page).includes(FOOTER), "the footer on every page");
    assert.ok(!a.pages.some((p) => p.includes("Rebuilt from")));
    assert.equal(contracts.pdfImageCount(plain), contracts.pdfImageCount(rebuilt));
    assert.equal(contracts.comparableText(a.pages.join("\n"), FOOTER), contracts.comparableText(b.pages.join("\n"), FOOTER));
    const words = flat(b.pages.join(" "));
    assert.ok(words.includes("Employee Signature") && words.includes(`Name: ${NAME}`) && words.includes("Date: 31/05/2026"));
  });

  // ── 3. What a signed contract is rebuilt from ──────────────────────────────
  console.log("3. a signed contract is rebuilt from what its sign route passed, or refused by reason:");

  const id = randomUUID();
  const complete = (over: Partial<import("../server/lib/signedContractRebuild").SignedContractRecord> = {}) => ({
    id,
    signedPdfPath: `/uploads/signed-contracts/signed_contract_${id}.pdf`,
    templateSnapshotHtml: "<h1>ZZ TEST contract</h1><p>ZZ TEST terms</p>",
    employeeSignedName: NAME,
    signatureName: "ZZ other",
    signedAt: LATE,
    employeeSignedDate: "31/05/2026",
    employeeSignatureImage: SIGNATURE,
    employerSignatureImage: null,
    employerSignedName: "ZZ MD",
    employerSignedTitle: "ZZ Director",
    employerSignedDate: "31/05/2026",
    branchId: null,
    branch: null,
    template: null,
    ...over,
  });

  await check("a complete record: the sign route's own arguments, the employer's block only with its picture, no letterhead without a branch", () => {
    const made = contracts.contractRebuildInput(complete());
    assert.ok("input" in made);
    assert.deepEqual(made.input, {
      html: "<h1>ZZ TEST contract</h1><p>ZZ TEST terms</p>",
      contractId: id,
      signerName: NAME,
      signedAt: LATE,
      branchHeader: undefined,
      signatureImage: SIGNATURE,
      employer: undefined,
    });
    const withMd = contracts.contractRebuildInput(complete({ employerSignatureImage: PIXEL, signatureName: null }));
    assert.ok("input" in withMd);
    assert.deepEqual(withMd.input.employer, { name: "ZZ MD", title: "ZZ Director", image: PIXEL, date: "31/05/2026" });
    const bySignatureName = contracts.contractRebuildInput(complete({ employeeSignedName: null }));
    assert.ok("input" in bySignatureName && bySignatureName.input.signerName === "ZZ other");
    const branched = contracts.contractRebuildInput(complete({ branchId: "b", branch: { name: "ZZ Park", address: "ZZ road", logoUrl: null }, template: { headerShowLogo: true, headerShowAddress: true } }));
    assert.ok("input" in branched);
    assert.deepEqual(branched.input.branchHeader, { name: "ZZ Park", address: "ZZ road", logoUrl: undefined });
  });

  await check("each missing part is a reason, all of them listed, never built", () => {
    const refusedFor = (over: Parameters<typeof complete>[0]) => {
      const made = contracts.contractRebuildInput(complete(over));
      assert.ok("refused" in made, JSON.stringify(over));
      return made.refused;
    };
    assert.deepEqual(refusedFor({ templateSnapshotHtml: "  " }), ["no-text"]);
    assert.deepEqual(refusedFor({ templateSnapshotHtml: null }), ["no-text"]);
    assert.deepEqual(refusedFor({ employeeSignatureImage: null }), ["no-signature"]);
    assert.deepEqual(refusedFor({ employeeSignatureImage: "data:image/png;base64,AAAA" }), ["no-signature"]);
    assert.deepEqual(refusedFor({ employeeSignatureImage: "/uploads/zz.png" }), ["no-signature"]);
    assert.deepEqual(refusedFor({ employeeSignedName: null, signatureName: " " }), ["no-signer-name"]);
    assert.deepEqual(refusedFor({ signedAt: null }), ["no-signed-at"]);
    assert.deepEqual(refusedFor({ employeeSignedDate: "30/05/2026" }), ["signed-date-differs"]);
    assert.deepEqual(refusedFor({ templateSnapshotHtml: "", employeeSignatureImage: null, employeeSignedName: null, signatureName: null, signedAt: null }), [
      "no-text",
      "no-signature",
      "no-signer-name",
      "no-signed-at",
    ]);
  });

  await check("the key is the one the stored path names, and only the contract's own file", () => {
    const keyOf = (p: string) => ownPdfKey(p, BUCKET);
    assert.deepEqual(contracts.contractKey(complete(), keyOf), { key: `zz-test/contracts/signed_contract_${id}.pdf` });
    assert.deepEqual(contracts.contractKey(complete({ signedPdfPath: `/${BUCKET}/zz-test/contracts/signed_contract_${id}.pdf` }), keyOf), { key: `zz-test/contracts/signed_contract_${id}.pdf` });
    assert.deepEqual(contracts.contractKey(complete({ signedPdfPath: `/uploads/signed-contracts/signed_contract_${randomUUID()}.pdf` }), keyOf), { refused: "not-own-name" });
    assert.deepEqual(contracts.contractKey(complete({ signedPdfPath: `/uploads/signed-contracts/finalized_contract_${id}_v1.pdf` }), keyOf), { refused: "not-own-name" });
    assert.deepEqual(contracts.contractKey(complete({ signedPdfPath: `/uploads/contracts/signed_contract_${id}.pdf` }), keyOf), { refused: "no-key" });
    assert.deepEqual(contracts.contractKey(complete({ signedPdfPath: null }), keyOf), { refused: "no-key" });
  });

  // ── 4. The tool's flags ────────────────────────────────────────────────────
  console.log("4. the tool's flags:");

  await check("none is a dry run; one mode at a time; --only and --limit checked; anything else stops the run", () => {
    assert.deepEqual(contracts.parseRebuildArgs([]), { options: { mode: "dry-run", only: null, limit: null } });
    for (const mode of ["build", "compare", "write"] as const) {
      assert.deepEqual(contracts.parseRebuildArgs([`--${mode}`]), { options: { mode, only: null, limit: null } });
    }
    const a = randomUUID();
    const b = randomUUID();
    assert.deepEqual(contracts.parseRebuildArgs(["--write", `--only=${a},${b}`, "--limit=2"]), { options: { mode: "write", only: [a, b], limit: 2 } });
    for (const bad of [
      ["--write", "--compare"],
      ["--build", "--write"],
      ["--write", "--write"],
      ["--force"],
      ["write"],
      ["--only="],
      ["--only=zz-not-an-id"],
      [`--only=${a.toUpperCase()}`],
      ["--limit=0"],
      ["--limit=-1"],
      ["--limit=two"],
      [`--only=${a}`, `--only=${b}`],
    ]) {
      assert.ok("error" in contracts.parseRebuildArgs(bad), bad.join(" "));
    }
  });

  // ── 5. The run, in memory ──────────────────────────────────────────────────
  console.log("5. the run, over in-memory records and an in-memory bucket:");

  const keyOf = (p: string) => ownPdfKey(p, BUCKET);
  const record = (over: Parameters<typeof complete>[0] = {}) => {
    const rid = randomUUID();
    return complete({ id: rid, signedPdfPath: `/uploads/signed-contracts/signed_contract_${rid}.pdf`, ...over });
  };
  const keyFor = (r: { id: string }) => `zz-test/contracts/signed_contract_${r.id}.pdf`;
  const fakePdf = (input: { contractId: string }, footer: string) => Buffer.from(`%PDF-1.4\nZZ TEST ${input.contractId} ${footer}\n`, "latin1");

  function memoryRun(records: ReturnType<typeof record>[], held: Map<string, Buffer>, over: Partial<import("../server/lib/signedContractRebuild").RebuildStore> = {}) {
    const lines: string[] = [];
    const writes: Array<{ key: string; metadata: Record<string, string> }> = [];
    const builds: string[] = [];
    const store: import("../server/lib/signedContractRebuild").RebuildStore = {
      head: async (key) => (held.has(key) ? { size: held.get(key)!.length } : null),
      get: async (key) => held.get(key) ?? null,
      putIfAbsent: async (key, body, metadata) => {
        if (held.has(key)) return "present";
        held.set(key, body);
        writes.push({ key, metadata });
        return "written";
      },
      ...over,
    };
    return {
      lines,
      writes,
      builds,
      run: (options: import("../server/lib/signedContractRebuild").RebuildOptions) =>
        contracts.runContractRebuild(options, {
          records,
          keyOf,
          store,
          build: async (input, footer) => {
            builds.push(input.contractId);
            return fakePdf(input, footer);
          },
          read: async (pdf) => ({ pages: 1, images: 1, text: pdf.toString("latin1").replace(/ZZ TEST [0-9a-f-]{36}/, "ZZ TEST") }),
          now: () => new Date("2026-11-30T05:00:00.000Z"),
          log: (line) => lines.push(line),
        }),
    };
  }

  const present = record();
  const missing1 = record();
  const missing2 = record();
  const noSignature = record({ employeeSignatureImage: null });
  const otherName = record({ signedPdfPath: `/uploads/signed-contracts/signed_contract_${randomUUID()}.pdf` });
  const all = [present, missing1, missing2, noSignature, otherName];
  const originalBytes = Buffer.from("%PDF-1.4\nZZ TEST the original\n", "latin1");

  await check("the dry run, --build and --compare write nothing; the counts and ids are listed, never a name or text", async () => {
    for (const mode of ["dry-run", "build", "compare"] as const) {
      const held = new Map([[keyFor(present), originalBytes]]);
      const m = memoryRun(all, held);
      const summary = await m.run({ mode, only: null, limit: null });
      assert.equal(m.writes.length, 0, mode);
      assert.deepEqual([...held.keys()], [keyFor(present)], mode);
      assert.deepEqual([summary.signed, summary.present, summary.ready, summary.refused], [5, 1, 2, 2], mode);
      assert.ok(m.lines.some((l) => l.includes(`refused contract=${noSignature.id} reasons=no-signature`)), mode);
      assert.ok(m.lines.some((l) => l.includes(`refused contract=${otherName.id} reasons=not-own-name`)), mode);
      assert.ok(m.lines.some((l) => l.includes(`ready contract=${missing1.id} key=${keyFor(missing1)}`)), mode);
      assert.ok(!m.lines.some((l) => l.includes(NAME) || l.includes("ZZ TEST terms") || l.includes("base64")), `${mode}: no name, text or image in the log`);
      if (mode === "dry-run") assert.deepEqual(m.builds, []);
      if (mode === "build") {
        assert.deepEqual(m.builds.sort(), [missing1.id, missing2.id].sort(), "the missing complete ones rendered, in memory");
        assert.equal(summary.built, 2);
      }
      if (mode === "compare") {
        assert.deepEqual(m.builds, [present.id], "only the present one is rebuilt to compare");
        assert.equal(summary.compared, 1);
        assert.ok(m.lines.some((l) => l.includes(`compare contract=${present.id} pages=1/1 images=1/1`)));
      }
    }
  });

  await check("--write writes only the missing, complete ones, at the key each names, with its metadata; a present file keeps its bytes; one line per file", async () => {
    const held = new Map([[keyFor(present), originalBytes]]);
    const m = memoryRun(all, held);
    const summary = await m.run({ mode: "write", only: null, limit: null });
    assert.deepEqual(m.writes.map((w) => w.key).sort(), [keyFor(missing1), keyFor(missing2)].sort());
    for (const w of m.writes) {
      assert.equal(w.metadata["rebuilt-from"], "signing-record");
      assert.match(w.metadata["contract-id"]!, /^[0-9a-f-]{36}$/);
      assert.equal(w.metadata["rebuilt-at"], "2026-11-30T05:00:00.000Z");
    }
    assert.deepEqual(held.get(keyFor(present)), originalBytes, "the present file is untouched");
    assert.ok(held.get(keyFor(missing1))!.toString("latin1").includes("Rebuilt from the signing record on 30/11/2026"), "built with the footer line");
    assert.equal(summary.written, 2);
    assert.deepEqual(m.lines.filter((l) => / wrote contract=/.test(l)).length, 2, "one line per file written");
    assert.ok(m.lines.some((l) => new RegExp(`wrote contract=${missing1.id} key=${keyFor(missing1)} bytes=\\d+ pages=1 at=`).test(l)));
    assert.ok(!held.has(keyFor(noSignature)), "a refused record is never written");

    const again = memoryRun(all, held);
    const second = await again.run({ mode: "write", only: null, limit: null });
    assert.equal(second.written, 0, "a second run writes nothing");
    assert.equal(second.ready, 0);
    assert.equal(second.present, 3);
    assert.deepEqual(again.writes, []);
  });

  await check("--only and --limit hold", async () => {
    const held = new Map<string, Buffer>();
    const m = memoryRun(all, held);
    const only = await m.run({ mode: "write", only: [missing2.id], limit: null });
    assert.deepEqual(m.writes.map((w) => w.key), [keyFor(missing2)]);
    assert.equal(only.signed, 1);
    const n = memoryRun(all, new Map());
    const limited = await n.run({ mode: "write", only: null, limit: 1 });
    assert.equal(limited.written, 1);
    assert.equal(n.writes.length, 1);
    const dry = memoryRun(all, new Map());
    assert.equal((await dry.run({ mode: "dry-run", only: null, limit: 2 })).signed, 2);
  });

  await check("a missing file whose stored path is not the old server's disk is refused (not-old-disk) and written only when --only names it", async () => {
    const oldBucketId = randomUUID();
    const inOldBucket = complete({ id: oldBucketId, signedPdfPath: `/zz-old-bucket/zz-old-folder/contracts/signed_contract_${oldBucketId}.pdf` });
    const ownBucketId = randomUUID();
    const inOwnBucket = complete({ id: ownBucketId, signedPdfPath: `/${BUCKET}/zz-test/contracts/signed_contract_${ownBucketId}.pdf` });
    const onDisk = record();
    assert.equal(contracts.isOldDiskContractPath(onDisk), true);
    assert.equal(contracts.isOldDiskContractPath(inOldBucket), false);
    assert.equal(contracts.isOldDiskContractPath(inOwnBucket), false);
    assert.equal(contracts.isOldDiskContractPath({ id: oldBucketId, signedPdfPath: `/uploads/signed-contracts/signed_contract_${ownBucketId}.pdf` }), false);
    assert.equal(contracts.isOldDiskContractPath({ id: oldBucketId, signedPdfPath: null }), false);

    const held = new Map<string, Buffer>();
    const m = memoryRun([inOldBucket, inOwnBucket, onDisk], held);
    const unnamed = await m.run({ mode: "write", only: null, limit: null });
    assert.deepEqual([unnamed.ready, unnamed.refused, unnamed.written], [1, 2, 1]);
    assert.deepEqual(m.writes.map((w) => w.key), [keyFor(onDisk)], "only the old disk's file is written");
    assert.ok(m.lines.some((l) => l.includes(`refused contract=${inOldBucket.id} reasons=not-old-disk key=${keyFor(inOldBucket)}`)), m.lines.join("\n"));
    assert.ok(m.lines.some((l) => l.includes(`refused contract=${inOwnBucket.id} reasons=not-old-disk key=${keyFor(inOwnBucket)}`)));
    assert.ok(m.lines.some((l) => l.includes("refused=2 (not-old-disk=2)")));
    assert.ok(!held.has(keyFor(inOldBucket)) && !held.has(keyFor(inOwnBucket)));

    // A part missing too is listed beside it.
    const bareId = randomUUID();
    const bare = complete({ id: bareId, signedPdfPath: `/zz-old-bucket/zz-old-folder/contracts/signed_contract_${bareId}.pdf`, employeeSignatureImage: null });
    const b = memoryRun([bare], new Map());
    await b.run({ mode: "dry-run", only: null, limit: null });
    assert.ok(b.lines.some((l) => l.includes(`refused contract=${bare.id} reasons=not-old-disk,no-signature`)), b.lines.join("\n"));

    // Named with --only, it is written.
    const n = memoryRun([inOldBucket, inOwnBucket, onDisk], held);
    const named = await n.run({ mode: "write", only: [inOldBucket.id], limit: null });
    assert.deepEqual([named.signed, named.ready, named.refused, named.written], [1, 1, 0, 1]);
    assert.deepEqual(n.writes.map((w) => w.key), [keyFor(inOldBucket)]);

    // A file present at such a path is present, not refused, so --compare still reads it.
    const p = memoryRun([inOwnBucket], new Map([[keyFor(inOwnBucket), originalBytes]]));
    const seen = await p.run({ mode: "compare", only: null, limit: null });
    assert.deepEqual([seen.present, seen.refused, seen.compared], [1, 0, 1]);
  });

  await check("a file that appears after the first look is never replaced: the HEAD before the write, then the conditional write", async () => {
    // The HEAD right before the write finds it.
    const held = new Map<string, Buffer>();
    let heads = 0;
    const m = memoryRun([missing1], held, {
      head: async (key) => {
        heads += 1;
        if (heads === 2) held.set(key, originalBytes);
        return held.has(key) ? { size: held.get(key)!.length } : null;
      },
    });
    const first = await m.run({ mode: "write", only: null, limit: null });
    assert.equal(first.written, 0);
    assert.equal(first.skippedPresent, 1);
    assert.deepEqual(held.get(keyFor(missing1)), originalBytes);
    // The conditional write finds it (412 from the bucket is "present").
    const n = memoryRun([missing2], new Map(), { putIfAbsent: async () => "present" });
    const second = await n.run({ mode: "write", only: null, limit: null });
    assert.equal(second.written, 0);
    assert.equal(second.skippedPresent, 1);
    assert.ok(n.lines.some((l) => l.includes(`skipped-present contract=${missing2.id}`)));
  });

  await check("a build that fails is counted and named, the rest go on, and nothing is written for it", async () => {
    const held = new Map<string, Buffer>();
    const lines: string[] = [];
    const summary = await contracts.runContractRebuild(
      { mode: "write", only: null, limit: null },
      {
        records: [missing1, missing2],
        keyOf,
        store: {
          head: async (key) => (held.has(key) ? { size: held.get(key)!.length } : null),
          get: async () => null,
          putIfAbsent: async (key, body) => {
            held.set(key, body);
            return "written";
          },
        },
        build: async (input, footer) => {
          if (input.contractId === missing1.id) throw new Error("ZZ TEST Chromium did not start");
          return fakePdf(input, footer);
        },
        read: async () => ({ pages: 1, images: 1, text: "" }),
        now: () => new Date(),
        log: (line) => lines.push(line),
      },
    );
    assert.equal(summary.failed, 1);
    assert.deepEqual(summary.failedIds, [missing1.id]);
    assert.equal(summary.written, 1);
    assert.ok(!held.has(keyFor(missing1)));
    assert.ok(lines.some((l) => l.includes(`write-failed contract=${missing1.id}`)));
  });

  // ── 6. The bucket for the run ──────────────────────────────────────────────
  console.log("6. the bucket for the run, against a stand-in that honours If-None-Match:");

  await check("HEAD answers presence and size; the conditional write over a file is \"present\" and leaves its bytes", async () => {
    const client = createS3Client();
    try {
      const store = contracts.s3RebuildStore(client, BUCKET);
      const key = `zz-test/contracts/signed_contract_${randomUUID()}.pdf`;
      assert.equal(await store.head(key), null);
      assert.equal(await store.get(key), null);
      const body = Buffer.from("%PDF-1.4\nZZ TEST rebuilt\n", "latin1");
      assert.equal(await store.putIfAbsent(key, body, { "rebuilt-from": "signing-record", "contract-id": "zz" }), "written");
      assert.deepEqual(await store.head(key), { size: body.length });
      assert.deepEqual(await store.get(key), body);
      assert.ok(bucketLog.some((l) => l === `PUT /${BUCKET}/${key} if-none-match=*`), "the write is conditional");
      const again = Buffer.from("%PDF-1.4\nZZ TEST another\n", "latin1");
      assert.equal(await store.putIfAbsent(key, again, {}), "present");
      assert.deepEqual(objects.get(`/${BUCKET}/${key}`), body, "the stored bytes stand");
    } finally {
      client.destroy();
    }
  });
} finally {
  bucketServer.close();
}

if (failures.length) {
  console.error(`\nsigned-documents.check: ${failures.length} failed:\n  - ${failures.join("\n  - ")}`);
  process.exit(1);
}
console.log(`\nsigned-documents.check: ${passed} checks passed`);
