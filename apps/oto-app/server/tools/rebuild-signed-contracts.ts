/**
 * SCRUM-1057: rebuild the signed contracts whose PDF file was lost.
 *
 * The old app kept some signed contracts' PDFs on its server's own disk and
 * never uploaded them. Each such record still names its file
 * (`/uploads/signed-contracts/signed_contract_<id>.pdf`, which the app opens
 * from its own bucket by folder and name, SCRUM-1047) and still holds the
 * contract text as signed, the signature picture, the signer's name and the
 * signing date. This tool rebuilds each missing file with the app's own
 * signed-contract builder (server/pdf.ts generateSignedPdf) from exactly those
 * parts, with one footer line saying it was rebuilt from the signing record,
 * and writes it at the key the record already names. No row is changed.
 *
 * A one-off job of the HR app's service (its own image, environment and
 * database login), from the image's /app:
 *   node dist/rebuild-signed-contracts.cjs             dry run (the default): counts and ids, nothing written
 *   node dist/rebuild-signed-contracts.cjs --build     renders every missing one in memory, nothing written
 *   node dist/rebuild-signed-contracts.cjs --compare   rebuilds the ones whose file IS present and compares, nothing written
 *   node dist/rebuild-signed-contracts.cjs --write     writes the missing ones; never over a file
 * narrowed by --only=<contract id,...> and --limit=<n>.
 * Locally, from apps/oto-app: npx tsx server/tools/rebuild-signed-contracts.ts [flags]
 *
 * Safety: the database is only read, in one READ ONLY transaction closed
 * before anything is built; a record is written only at the key its stored
 * path names and only when its file name is its own; HEAD before each write
 * and a conditional PUT (If-None-Match: *), so a file is never replaced; a
 * record lacking its text, signature picture, signer's name or signing date is
 * listed and never built; a missing file whose stored path is not the old
 * server's disk (`not-old-disk`: an old bucket's original may still exist) is
 * listed and built only when --only names it; one log line per file written;
 * a second run writes nothing. It prints counts, ids, keys and sizes, never a name, text or image.
 * Exit 0 done, 1 a build, read or write failed, 2 stopped before anything was
 * built or written (an unknown flag or two modes, before the database is
 * read; storage that is not s3; an --only id that is no signed contract).
 */
import pg from "pg";
import { DB_SCHEMA, OBJECT_STORAGE } from "../config/env";
import { generateSignedPdf } from "../pdf";
import { ownPdfKey } from "../pdf-storage";
import { createS3Client, s3Bucket } from "../storage/s3Client";
import {
  parseRebuildArgs,
  pdfImageCount,
  runContractRebuild,
  s3RebuildStore,
  type ContractBuilderInput,
  type PdfReading,
  type SignedContractRecord,
} from "../lib/signedContractRebuild";

const TAG = "[rebuild-signed-contracts]";

interface SignedContractRow {
  id: string;
  signed_pdf_path: string | null;
  template_snapshot_html: string | null;
  employee_signed_name: string | null;
  signature_name: string | null;
  signed_at_ms: number | null;
  employee_signed_date: string | null;
  employee_signature_image: string | null;
  employer_signature_image: string | null;
  employer_signed_name: string | null;
  employer_signed_title: string | null;
  employer_signed_date: string | null;
  branch_id: string | null;
  branch_name: string | null;
  branch_address: string | null;
  branch_logo_url: string | null;
  header_show_logo: boolean | null;
  header_show_address: boolean | null;
}

/**
 * Every signed contract, read once in a READ ONLY transaction. `signed_at` is
 * a timestamp without a zone that the app writes and reads in UTC (its image
 * runs TZ=UTC), so it is read as UTC milliseconds whatever this process's zone.
 */
const SIGNED_CONTRACTS = `
  select c.id, c.signed_pdf_path, c.template_snapshot_html, c.employee_signed_name, c.signature_name,
         (extract(epoch from c.signed_at) * 1000)::float8 as signed_at_ms,
         c.employee_signed_date, c.employee_signature_image, c.employer_signature_image,
         c.employer_signed_name, c.employer_signed_title, c.employer_signed_date, c.branch_id,
         b.name as branch_name, b.address as branch_address, b.logo_url as branch_logo_url,
         t.header_show_logo, t.header_show_address
    from contract_instances c
    left join branches b on b.id = c.branch_id
    left join templates t on t.id = c.template_id
   where c.signing_status = 'signed'
   order by c.signed_at nulls last, c.id`;

async function readSignedContracts(): Promise<SignedContractRecord[]> {
  const client = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    options: `-c search_path=${DB_SCHEMA}`,
    application_name: "oto-app-rebuild-signed-contracts",
  });
  await client.connect();
  try {
    await client.query("begin read only");
    const { rows } = await client.query<SignedContractRow>(SIGNED_CONTRACTS);
    await client.query("commit");
    return rows.map((r) => ({
      id: r.id,
      signedPdfPath: r.signed_pdf_path,
      templateSnapshotHtml: r.template_snapshot_html,
      employeeSignedName: r.employee_signed_name,
      signatureName: r.signature_name,
      signedAt: r.signed_at_ms === null ? null : new Date(Math.round(Number(r.signed_at_ms))),
      employeeSignedDate: r.employee_signed_date,
      employeeSignatureImage: r.employee_signature_image,
      employerSignatureImage: r.employer_signature_image,
      employerSignedName: r.employer_signed_name,
      employerSignedTitle: r.employer_signed_title,
      employerSignedDate: r.employer_signed_date,
      branchId: r.branch_id,
      branch: r.branch_name === null ? null : { name: r.branch_name, address: r.branch_address, logoUrl: r.branch_logo_url },
      template: r.header_show_logo === null && r.header_show_address === null ? null : { headerShowLogo: r.header_show_logo, headerShowAddress: r.header_show_address },
    }));
  } finally {
    await client.end();
  }
}

/** The app's own signed-contract builder, exactly as the sign route calls it, with the footer line. */
function build(input: ContractBuilderInput, footerLine: string): Promise<Buffer> {
  return generateSignedPdf(
    input.html,
    input.contractId,
    input.signerName,
    input.signedAt,
    input.branchHeader,
    input.signatureImage,
    input.employer,
    { footerLine },
  );
}

/** Pages and text by the app's own PDF reader (pdf-parse), image objects off the bytes. */
async function readPdf(pdf: Buffer): Promise<PdfReading> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: new Uint8Array(pdf) });
  try {
    const text = await parser.getText({ pageJoiner: "" });
    return { pages: text.total, images: pdfImageCount(pdf), text: text.pages.map((p) => p.text).join("\n") };
  } finally {
    await parser.destroy();
  }
}

async function main(argv: string[]): Promise<number> {
  const parsed = parseRebuildArgs(argv);
  if ("error" in parsed) {
    console.error(`${TAG} ${parsed.error}; nothing read or written`);
    return 2;
  }
  if (OBJECT_STORAGE !== "s3") {
    console.error(`${TAG} OBJECT_STORAGE is "${OBJECT_STORAGE}"; the rebuild writes only to the platform bucket (s3); nothing read or written`);
    return 2;
  }
  const bucket = s3Bucket();
  const records = await readSignedContracts();
  if (parsed.options.only) {
    const found = new Set(records.map((r) => r.id));
    const unknown = parsed.options.only.filter((id) => !found.has(id));
    if (unknown.length) {
      console.error(`${TAG} --only names ${unknown.length} id(s) that are no signed contract: ${unknown.join(",")}; nothing built or written`);
      return 2;
    }
  }
  const client = createS3Client();
  try {
    const summary = await runContractRebuild(parsed.options, {
      records,
      keyOf: (storagePath) => ownPdfKey(storagePath, bucket),
      store: s3RebuildStore(client, bucket),
      build,
      read: readPdf,
      now: () => new Date(),
      log: (line) => console.log(line),
    });
    return summary.failed ? 1 : 0;
  } finally {
    client.destroy();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    const words = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error(`${TAG} stopped: ${words.split("\n")[0]!.slice(0, 200)}`);
    process.exitCode = 1;
  },
);
