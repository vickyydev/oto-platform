/**
 * SCRUM-1103 (BEO redesign story K, K1 and K2): THE ONE-OFF JOB of the upcoming parties' one-time
 * moves (server/lib/beoOlderParties.ts), run once per database.
 *
 *   dry-run         reads every upcoming birthday party and says what a move would do: counts only
 *   apply           moves (K1: allergy lines into the Allergies box; the timeline's keys of before);
 *                   prints its run id, the undo's key
 *   undo <run id>   puts back exactly what that run moved, party by party
 *   runs            the runs in the job's table (counts)
 *   repeats         K2: the owner's list of typed timeline rows that look like a repeat of a row the
 *                   BEO makes; changes nothing; prints the count, and the list only into a folder
 *                   (`--out`) or sealed for the launcher's key (never in a log as text)
 *
 * Against a database you can reach (DATABASE_URL in the environment), from apps/oto-app:
 *   npx tsx script/beo-older-parties.ts dry-run
 *   npx tsx script/beo-older-parties.ts repeats --out C:/oto-data/beo-k
 * On staging or the live HR app, tools/data/beo-older-parties.mjs bundles this file and starts it as
 * a one-off job on the service, with the database login the service has; the steps for the live app
 * are docs/progress/plans/beo-redesign-20261130/K_RUNBOOK.md (they wait for the owner's go).
 *
 * Every line it prints starts "BEO-K " and holds counts, ids of runs and field names: never a title,
 * a name, a note or an allergy.
 */
import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import {
  moveRuns,
  olderPartiesRepeats,
  repeatsCsv,
  runOlderPartiesMove,
  undoOlderPartiesMove,
  type BeoKClient,
} from "../server/lib/beoOlderParties";

export type BeoKMode = "dry-run" | "apply" | "undo" | "runs" | "repeats";

export interface BeoKJobOptions {
  mode: BeoKMode;
  /** apply: the run's id (else a new one); undo: the run to put back. */
  run?: string;
  /** repeats: the launcher's public key (PEM); the list is printed sealed for it, nothing else can read it. */
  publicKey?: string;
  /** repeats, run locally: the folder the list is written to. */
  outDir?: string;
  /** The day that counts as today (YYYY-MM-DD); else each park's own. */
  today?: string;
  /** The app's schema; `otoapp` everywhere it runs. */
  schema?: string;
}

const say = (what: string, value: unknown) => console.log(`BEO-K ${what} ${JSON.stringify(value)}`);

/** Lines of one log line each: the launcher reads them back in order. */
const LIST_CHUNK = 1800;

/**
 * The list sealed for one public key: a fresh AES-256-GCM key encrypts it, RSA-OAEP (SHA-256) wraps
 * that key. Only the holder of the private key (the launcher, in its own memory) opens it.
 */
export function sealList(text: string, publicKeyPem: string): string {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(Buffer.from(text, "utf8")), cipher.final()]);
  const wrapped = publicEncrypt({ key: createPublicKey(publicKeyPem), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  return Buffer.from(JSON.stringify({ v: 1, key: wrapped.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), body: body.toString("base64") }), "utf8").toString("base64");
}

export async function main(opts: BeoKJobOptions): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const schema = opts.schema ?? "otoapp";
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error("the schema is a plain name");
  if (opts.today !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(opts.today)) throw new Error("today is YYYY-MM-DD");
  const client = new pg.Client({ connectionString: url, application_name: "oto-beo-k" });
  await client.connect();
  const db = client as unknown as BeoKClient;
  try {
    // The role's own search path does not apply in a one-off job: the schema is named first, then proved.
    await client.query(`set search_path to ${schema}`);
    const where = (await client.query("select current_schema() as schema")).rows[0] as { schema: string | null } | undefined;
    if (where?.schema !== schema) throw new Error(`the schema ${schema} is not there`);
    if (opts.mode === "dry-run") {
      say("dry-run", await runOlderPartiesMove(db, { mode: "dry", today: opts.today }));
    } else if (opts.mode === "apply") {
      const run = opts.run ?? randomUUID();
      say("run", { run });
      say("applied", await runOlderPartiesMove(db, { mode: "apply", runId: run, today: opts.today }));
    } else if (opts.mode === "undo") {
      if (!opts.run) throw new Error("undo needs the run id");
      const undoRun = randomUUID();
      say("undo", { run: opts.run, undoRun, ...(await undoOlderPartiesMove(db, { runId: opts.run, undoRunId: undoRun })) });
    } else if (opts.mode === "runs") {
      say("runs", await moveRuns(db));
    } else if (opts.mode === "repeats") {
      const { looked, parties, list } = await olderPartiesRepeats(db, { today: opts.today });
      say("repeats", { looked, parties, rows: list.length });
      const csv = repeatsCsv(list);
      if (opts.publicKey) {
        const sealed = sealList(csv, opts.publicKey);
        const total = Math.ceil(sealed.length / LIST_CHUNK);
        for (let i = 0; i < total; i += 1) console.log(`BEO-K-LIST ${i + 1}/${total} ${sealed.slice(i * LIST_CHUNK, (i + 1) * LIST_CHUNK)}`);
      } else if (opts.outDir) {
        mkdirSync(opts.outDir, { recursive: true });
        const file = join(opts.outDir, `repeats-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.csv`);
        writeFileSync(file, `\uFEFF${csv}`, "utf8");
        say("written", { rows: list.length });
      }
    } else {
      throw new Error(`no such mode: ${String(opts.mode)}`);
    }
    say("done", { mode: opts.mode });
  } finally {
    await client.end();
  }
}

// Run directly (npx tsx script/beo-older-parties.ts <mode> …); a bundle the launcher sends calls main itself.
if (/beo-older-parties\.ts$/.test(process.argv[1] ?? "")) {
  const [mode, ...rest] = process.argv.slice(2);
  const flag = (name: string) => {
    const at = rest.indexOf(name);
    return at >= 0 ? rest[at + 1] : undefined;
  };
  const run = mode === "undo" ? rest.find((a) => !a.startsWith("--")) : flag("--run");
  main({ mode: mode as BeoKMode, run, outDir: flag("--out"), today: flag("--today") }).catch((error: unknown) => {
    say("error", String(error instanceof Error ? error.message : error).slice(0, 300));
    process.exitCode = 1;
  });
}
