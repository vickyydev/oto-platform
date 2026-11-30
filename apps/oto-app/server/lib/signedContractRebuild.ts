/**
 * Signed contracts rebuilt from their signing record (SCRUM-1057).
 *
 * The old app kept the signed PDFs of the contracts signed in May 2026 on its
 * server's own disk (`/uploads/signed-contracts/signed_contract_<id>.pdf`)
 * and never uploaded them, so those files are gone. Each record still holds
 * what the sign route gave the PDF builder: the contract text as signed, the
 * employee's signature picture, the signer's name and the signing date. The
 * rebuild hands exactly those to the app's own builder (server/pdf.ts
 * generateSignedPdf), so the GM gets the document he knows, with one quiet
 * footer line saying it was rebuilt from the signing record, and writes it at
 * the key the record already names (pdf-storage's ownPdfKey, SCRUM-1047), so
 * the existing Download buttons open it with no database change.
 *
 * What is here: the contract's letterhead as the contract sign route builds it
 * (moved here, not changed); what a record is rebuilt from and every reason it
 * is refused; the tool's flags; and the run, with its records, bucket, PDF
 * builder and PDF reader handed in (server/tools/rebuild-signed-contracts.ts
 * wires them). No database, configuration or Chromium import.
 */
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { formatParkSignedDate } from "../timezone-utils";
import { rebuiltFooterLine, type PdfBranchHeader, type PdfBranchRecord } from "./signedDocumentRebuild";

// ── The contract's letterhead (moved from the contract sign route, not changed) ──

/**
 * The contract's letterhead as the contract sign route has always built it:
 * only for a contract that names a branch, and only the parts its template's
 * header settings allow (both on when the template is not there).
 */
export function contractPdfBranchHeader(
  template: { headerShowLogo?: boolean | null; headerShowAddress?: boolean | null } | null | undefined,
  branchId: string | null | undefined,
  branch: PdfBranchRecord | null | undefined,
): PdfBranchHeader | undefined {
  const showLogo = template?.headerShowLogo ?? true;
  const showAddress = template?.headerShowAddress ?? true;
  if (!branchId || !(showLogo || showAddress) || !branch) return undefined;
  const header: PdfBranchHeader = {
    name: showAddress ? branch.name : "",
    address: showAddress ? (branch.address ?? "") : "",
    logoUrl: showLogo ? (branch.logoUrl || undefined) : undefined,
  };
  // Only a letterhead with at least one field set.
  if (!header.name && !header.address && !header.logoUrl) return undefined;
  return header;
}

/** Whether the contract sign route reads the branch for the letterhead at all. */
export function contractLetterheadWanted(
  template: { headerShowLogo?: boolean | null; headerShowAddress?: boolean | null } | null | undefined,
  branchId: string | null | undefined,
): boolean {
  return !!branchId && ((template?.headerShowLogo ?? true) || (template?.headerShowAddress ?? true));
}

// ── What a record is rebuilt from ────────────────────────────────────────────

/** A signed contract as the rebuild reads it (one row of contract_instances, its branch and its template). */
export interface SignedContractRecord {
  id: string;
  signedPdfPath: string | null;
  templateSnapshotHtml: string | null;
  employeeSignedName: string | null;
  signatureName: string | null;
  signedAt: Date | null;
  employeeSignedDate: string | null;
  employeeSignatureImage: string | null;
  employerSignatureImage: string | null;
  employerSignedName: string | null;
  employerSignedTitle: string | null;
  employerSignedDate: string | null;
  branchId: string | null;
  branch: PdfBranchRecord | null;
  template: { headerShowLogo: boolean | null; headerShowAddress: boolean | null } | null;
}

/** Exactly what the contract sign route passed to generateSignedPdf. */
export interface ContractBuilderInput {
  html: string;
  contractId: string;
  signerName: string;
  signedAt: Date;
  branchHeader?: PdfBranchHeader;
  signatureImage: string;
  employer?: { name: string; title: string; image: string; date: string };
}

/** Why a record is not rebuilt. */
export type ContractRefusal =
  | "no-key"
  | "not-own-name"
  | "no-text"
  | "no-signature"
  | "no-signer-name"
  | "no-signed-at"
  | "signed-date-differs"
  | "not-old-disk";

const PNG_DATA_URL = "data:image/png;base64,";

/** The sign route's own test of a signature picture: a PNG data URL with a payload of 100 characters or more. */
export function isSignaturePng(value: string | null | undefined): value is string {
  return !!value && value.startsWith(PNG_DATA_URL) && value.length - PNG_DATA_URL.length >= 100;
}

/** The file name a signed contract is stored under, as the app writes it. */
export function signedContractFileName(contractId: string): string {
  return `signed_contract_${contractId}.pdf`;
}

/**
 * The key a record's stored path names in the app's own bucket (handed in:
 * pdf-storage's ownPdfKey), or a refusal: a path that names no key, or a file
 * that is not this contract's own signed file.
 */
export function contractKey(
  record: Pick<SignedContractRecord, "id" | "signedPdfPath">,
  keyOf: (storagePath: string) => string | null,
): { key: string } | { refused: ContractRefusal } {
  const key = record.signedPdfPath ? keyOf(record.signedPdfPath) : null;
  if (!key) return { refused: "no-key" };
  if (key.slice(key.lastIndexOf("/") + 1) !== signedContractFileName(record.id)) return { refused: "not-own-name" };
  return { key };
}

/**
 * Whether a record's stored path is the old server's disk path of its own
 * file (`/uploads/signed-contracts/signed_contract_<id>.pdf`), the shape of
 * the contracts whose files were lost (SCRUM-1057). Any other stored path
 * (an old storage bucket's, or the app's own) may name an original that still
 * exists somewhere else, and a rebuilt copy would shadow it for good, so a
 * missing file there is rebuilt only for a contract named with --only.
 */
export function isOldDiskContractPath(record: Pick<SignedContractRecord, "id" | "signedPdfPath">): boolean {
  return record.signedPdfPath === `/uploads/signed-contracts/${signedContractFileName(record.id)}`;
}

/**
 * What the sign route passed to the builder, read back off the record, or
 * every reason it cannot be: the text, the signature picture, the signer's
 * name and the signing date must all be stored, and the date the builder
 * prints must be the date stored as signed. The employer's block is passed
 * only when its signature picture was stored, as the sign route did; the
 * letterhead only when the contract names a branch.
 */
export function contractRebuildInput(record: SignedContractRecord): { input: ContractBuilderInput } | { refused: ContractRefusal[] } {
  const refused: ContractRefusal[] = [];
  const html = record.templateSnapshotHtml ?? "";
  if (!html.trim()) refused.push("no-text");
  if (!isSignaturePng(record.employeeSignatureImage)) refused.push("no-signature");
  const signerName = record.employeeSignedName || record.signatureName || "";
  if (!signerName.trim()) refused.push("no-signer-name");
  const signedAt = record.signedAt && !Number.isNaN(record.signedAt.getTime()) ? record.signedAt : null;
  if (!signedAt) refused.push("no-signed-at");
  else if (record.employeeSignedDate && record.employeeSignedDate !== formatParkSignedDate(signedAt)) refused.push("signed-date-differs");
  if (refused.length || !signedAt || !record.employeeSignatureImage) return { refused };
  const signedDate = formatParkSignedDate(signedAt);
  return {
    input: {
      html,
      contractId: record.id,
      signerName,
      signedAt,
      branchHeader: contractPdfBranchHeader(record.template, record.branchId, record.branch),
      signatureImage: record.employeeSignatureImage,
      employer: record.employerSignatureImage
        ? {
            name: record.employerSignedName || "",
            title: record.employerSignedTitle || "",
            image: record.employerSignatureImage,
            date: record.employerSignedDate || signedDate,
          }
        : undefined,
    },
  };
}

// ── The tool's flags ─────────────────────────────────────────────────────────

export type RebuildMode = "dry-run" | "build" | "compare" | "write";

export interface RebuildOptions {
  mode: RebuildMode;
  /** Only these contract ids. */
  only: string[] | null;
  /** At most this many records acted on (listed in a dry run; built, compared or written otherwise). */
  limit: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The tool's flags: none is a dry run; `--build`, `--compare` and `--write`
 * pick one mode each (never two); `--only=<id,...>` and `--limit=<n>` narrow
 * it. Anything else stops the run before anything is read.
 */
export function parseRebuildArgs(argv: readonly string[]): { options: RebuildOptions } | { error: string } {
  const modes: RebuildMode[] = [];
  let only: string[] | null = null;
  let limit: number | null = null;
  for (const arg of argv) {
    if (arg === "--build") modes.push("build");
    else if (arg === "--compare") modes.push("compare");
    else if (arg === "--write") modes.push("write");
    else if (arg.startsWith("--only=")) {
      if (only) return { error: "--only is given twice" };
      only = arg.slice("--only=".length).split(",").map((s) => s.trim()).filter(Boolean);
      if (!only.length) return { error: "--only names no contract id" };
      const bad = only.find((id) => !UUID.test(id));
      if (bad !== undefined) return { error: `--only: "${bad.slice(0, 40)}" is not a contract id` };
    } else if (arg.startsWith("--limit=")) {
      if (limit !== null) return { error: "--limit is given twice" };
      const raw = arg.slice("--limit=".length);
      if (!/^[1-9][0-9]{0,5}$/.test(raw)) return { error: `--limit must be a whole number from 1: "${raw.slice(0, 20)}"` };
      limit = Number(raw);
    } else return { error: `unknown argument "${arg.slice(0, 40)}"` };
  }
  if (modes.length > 1) return { error: `one mode at a time, not ${modes.map((m) => `--${m}`).join(" with ")}` };
  return { options: { mode: modes[0] ?? "dry-run", only, limit } };
}

// ── The run ──────────────────────────────────────────────────────────────────

/** The app's bucket, as the run uses it. */
export interface RebuildStore {
  /** The object's size, or null when there is none. */
  head(key: string): Promise<{ size: number } | null>;
  /** The object's bytes, or null when there is none. */
  get(key: string): Promise<Buffer | null>;
  /** Write only where nothing is: "present" when the bucket already holds an object there. */
  putIfAbsent(key: string, body: Buffer, metadata: Record<string, string>): Promise<"written" | "present">;
}

export interface PdfReading {
  pages: number;
  images: number;
  text: string;
}

export interface RebuildDependencies {
  /** The signed contracts, read once. */
  records: readonly SignedContractRecord[];
  /** pdf-storage's ownPdfKey for the app's own bucket. */
  keyOf(storagePath: string): string | null;
  store: RebuildStore;
  /** The app's signed-contract builder, with the footer line. */
  build(input: ContractBuilderInput, footerLine: string): Promise<Buffer>;
  /** A PDF's pages, image objects and text. */
  read(pdf: Buffer): Promise<PdfReading>;
  now(): Date;
  log(line: string): void;
}

export interface RebuildSummary {
  mode: RebuildMode;
  signed: number;
  present: number;
  ready: number;
  refused: number;
  built: number;
  written: number;
  skippedPresent: number;
  compared: number;
  compareSame: number;
  failed: number;
  writtenIds: string[];
  refusedIds: string[];
  failedIds: string[];
  differIds: string[];
}

const TAG = "[rebuild-signed-contracts]";

/** A failure's words for the log: its first line, short; never a document's content. */
function failureWords(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.split("\n")[0]!.slice(0, 160);
}

/** A PDF's text as compared: without whitespace and without the footer line. */
export function comparableText(text: string, footerLine: string): string {
  const bare = (s: string) => s.replace(/\s+/g, "");
  return bare(text).split(bare(footerLine)).join("");
}

/** The image objects in a PDF's own bytes (Chromium writes each image's dictionary in the clear). */
export function pdfImageCount(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Subtype\s*\/Image\b/g) ?? []).length;
}

/**
 * One run. Every record is first classified — refused by its stored path,
 * file present (HEAD), or missing and then complete (ready) or refused by
 * what it lacks, or ("not-old-disk") because its stored path is not the old
 * server's disk path of its own file, unless --only names it — then the mode
 * acts:
 *  - dry run: counts and ids, nothing built or written;
 *  - --build: every missing, ready record rendered in memory, nothing written;
 *  - --compare: every record whose file IS present rebuilt in memory and set
 *    beside the stored file (pages, image objects, text without whitespace or
 *    the footer line); counts and ids only, nothing written;
 *  - --write: every missing, ready record built, then HEAD again right before
 *    the write; a file present is skipped, never replaced; the write itself is
 *    conditional too; one log line per file written, after a HEAD confirms it.
 */
export async function runContractRebuild(options: RebuildOptions, deps: RebuildDependencies): Promise<RebuildSummary> {
  const runAt = deps.now();
  const footerLine = rebuiltFooterLine(runAt);
  const summary: RebuildSummary = {
    mode: options.mode,
    signed: 0,
    present: 0,
    ready: 0,
    refused: 0,
    built: 0,
    written: 0,
    skippedPresent: 0,
    compared: 0,
    compareSame: 0,
    failed: 0,
    writtenIds: [],
    refusedIds: [],
    failedIds: [],
    differIds: [],
  };
  deps.log(`${TAG} mode=${options.mode} run-at=${runAt.toISOString()} only=${options.only ? options.only.length : "-"} limit=${options.limit ?? "-"}`);

  let records = [...deps.records];
  const namedByOnly = new Set(options.only ?? []);
  if (options.only) records = records.filter((r) => namedByOnly.has(r.id));
  if (options.mode === "dry-run" && options.limit !== null) records = records.slice(0, options.limit);
  summary.signed = records.length;

  type Present = { record: SignedContractRecord; key: string };
  type Ready = { record: SignedContractRecord; key: string; input: ContractBuilderInput };
  type Refused = { record: SignedContractRecord; key: string | null; reasons: ContractRefusal[] };
  const present: Present[] = [];
  const ready: Ready[] = [];
  const refused: Refused[] = [];
  for (const record of records) {
    const named = contractKey(record, deps.keyOf);
    if ("refused" in named) {
      refused.push({ record, key: null, reasons: [named.refused] });
      continue;
    }
    let head: { size: number } | null;
    try {
      head = await deps.store.head(named.key);
    } catch (error) {
      summary.failed += 1;
      summary.failedIds.push(record.id);
      deps.log(`${TAG} head-failed contract=${record.id} key=${named.key} error=${failureWords(error)}`);
      continue;
    }
    if (head) {
      present.push({ record, key: named.key });
      continue;
    }
    const built = contractRebuildInput(record);
    // A missing file whose path is not the old server's disk: only by name (--only).
    const reasons: ContractRefusal[] = isOldDiskContractPath(record) || namedByOnly.has(record.id) ? [] : ["not-old-disk"];
    if ("refused" in built) reasons.push(...built.refused);
    if (reasons.length || "refused" in built) refused.push({ record, key: named.key, reasons });
    else ready.push({ record, key: named.key, input: built.input });
  }
  summary.present = present.length;
  summary.ready = ready.length;
  summary.refused = refused.length;
  summary.refusedIds = refused.map((c) => c.record.id);

  const reasons = new Map<ContractRefusal, number>();
  for (const c of refused) for (const r of c.reasons) reasons.set(r, (reasons.get(r) ?? 0) + 1);
  deps.log(
    `${TAG} signed=${summary.signed} present=${summary.present} missing-ready=${summary.ready} refused=${summary.refused}` +
      (reasons.size ? ` (${[...reasons].map(([r, n]) => `${r}=${n}`).join(" ")})` : ""),
  );
  for (const c of ready) deps.log(`${TAG} ready contract=${c.record.id} key=${c.key}`);
  for (const c of refused) deps.log(`${TAG} refused contract=${c.record.id} reasons=${c.reasons.join(",")}${c.key ? ` key=${c.key}` : ""}`);

  const cap = <T>(list: T[]) => (options.limit !== null ? list.slice(0, options.limit) : list);

  if (options.mode === "build") {
    for (const c of cap(ready)) {
      try {
        const pdf = await deps.build(c.input, footerLine);
        const reading = await deps.read(pdf);
        summary.built += 1;
        deps.log(`${TAG} built contract=${c.record.id} pages=${reading.pages} bytes=${pdf.length}`);
      } catch (error) {
        summary.failed += 1;
        summary.failedIds.push(c.record.id);
        deps.log(`${TAG} build-failed contract=${c.record.id} error=${failureWords(error)}`);
      }
    }
  }

  if (options.mode === "compare") {
    let samePages = 0;
    let sameImages = 0;
    let sameText = 0;
    for (const c of cap(present)) {
      const built = contractRebuildInput(c.record);
      if ("refused" in built) {
        deps.log(`${TAG} compare-skipped contract=${c.record.id} reasons=${built.refused.join(",")}`);
        continue;
      }
      try {
        const original = await deps.store.get(c.key);
        if (!original) throw new Error("the stored file could not be read");
        const rebuilt = await deps.build(built.input, footerLine);
        const a = await deps.read(original);
        const b = await deps.read(rebuilt);
        const pages = a.pages === b.pages;
        const images = a.images === b.images;
        const text = comparableText(a.text, footerLine) === comparableText(b.text, footerLine);
        summary.compared += 1;
        if (pages) samePages += 1;
        if (images) sameImages += 1;
        if (text) sameText += 1;
        if (pages && images && text) summary.compareSame += 1;
        else summary.differIds.push(c.record.id);
        deps.log(`${TAG} compare contract=${c.record.id} pages=${a.pages}/${b.pages} images=${a.images}/${b.images} text=${text ? "same" : "differs"}`);
      } catch (error) {
        summary.failed += 1;
        summary.failedIds.push(c.record.id);
        deps.log(`${TAG} compare-failed contract=${c.record.id} error=${failureWords(error)}`);
      }
    }
    deps.log(
      `${TAG} compared=${summary.compared} pages-same=${samePages} images-same=${sameImages} text-same=${sameText} all-same=${summary.compareSame}` +
        (summary.differIds.length ? ` differ=${summary.differIds.join(",")}` : ""),
    );
  }

  if (options.mode === "write") {
    for (const c of cap(ready)) {
      try {
        const pdf = await deps.build(c.input, footerLine);
        const reading = await deps.read(pdf);
        summary.built += 1;
        // Never over a file: asked again right before the write, and the write itself is conditional.
        if (await deps.store.head(c.key)) {
          summary.skippedPresent += 1;
          deps.log(`${TAG} skipped-present contract=${c.record.id} key=${c.key}`);
          continue;
        }
        const at = deps.now().toISOString();
        const outcome = await deps.store.putIfAbsent(c.key, pdf, {
          "rebuilt-from": "signing-record",
          "rebuilt-at": at,
          "contract-id": c.record.id,
        });
        if (outcome === "present") {
          summary.skippedPresent += 1;
          deps.log(`${TAG} skipped-present contract=${c.record.id} key=${c.key}`);
          continue;
        }
        const stored = await deps.store.head(c.key);
        if (!stored || stored.size !== pdf.length) {
          throw new Error(`the stored size (${stored ? stored.size : "none"}) is not the PDF's (${pdf.length})`);
        }
        summary.written += 1;
        summary.writtenIds.push(c.record.id);
        deps.log(`${TAG} wrote contract=${c.record.id} key=${c.key} bytes=${pdf.length} pages=${reading.pages} at=${at}`);
      } catch (error) {
        summary.failed += 1;
        summary.failedIds.push(c.record.id);
        deps.log(`${TAG} write-failed contract=${c.record.id} key=${c.key} error=${failureWords(error)}`);
      }
    }
  }

  deps.log(
    `${TAG} done mode=${options.mode} built=${summary.built} written=${summary.written} skipped-present=${summary.skippedPresent} failed=${summary.failed}`,
  );
  return summary;
}

// ── The app's bucket, for the run ────────────────────────────────────────────

type StorageError = { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
const statusOf = (error: unknown) => (error as StorageError | null)?.$metadata?.httpStatusCode;
const isNotFound = (error: unknown) => {
  const e = error as StorageError | null;
  return e?.name === "NotFound" || e?.name === "NoSuchKey" || statusOf(error) === 404;
};
const isPreconditionFailed = (error: unknown) => {
  const e = error as StorageError | null;
  return e?.name === "PreconditionFailed" || e?.Code === "PreconditionFailed" || statusOf(error) === 412;
};

/**
 * The app's bucket for the run: HEAD for presence, GET for a stored file, and
 * a PUT that carries `If-None-Match: *`, so a file that appears between the
 * HEAD and the write is not replaced (412 is "present").
 */
export function s3RebuildStore(client: S3Client, bucket: string): RebuildStore {
  return {
    async head(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { size: Number(head.ContentLength ?? 0) };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async get(key) {
      try {
        const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!object.Body) return null;
        return Buffer.from(await object.Body.transformToByteArray());
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
    async putIfAbsent(key, body, metadata) {
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: "application/pdf",
            IfNoneMatch: "*",
            Metadata: metadata,
          }),
        );
        return "written";
      } catch (error) {
        if (isPreconditionFailed(error)) return "present";
        throw error;
      }
    },
  };
}
