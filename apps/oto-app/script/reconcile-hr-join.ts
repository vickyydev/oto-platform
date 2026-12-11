// One-off preparation for the December HR join. Run before the ordinary
// migrator. The latter skips any timestamp below the newest ledger row.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pg from "pg";
import { ensureMovesTable } from "../server/lib/beoOlderParties";

type Entry = { idx: number; tag: string; when: number };

async function prepare() {
  const directory = resolve("migrations");
  const { entries } = JSON.parse(readFileSync(join(directory, "meta/_journal.json"), "utf8")) as { entries: Entry[] };
  const beforeJoin = entries.filter((e) => e.idx <= 78).map((entry) => {
    const sql = readFileSync(join(directory, entry.tag + ".sql"));
    return { ...entry, hash: createHash("sha256").update(sql).digest("hex"), sql: sql.toString("utf8") };
  });
  const early = new Set([62, 63, 64, 65, 66, 67, 68, 71]);
  const oldTimes = new Map([[69, 1795684386289], [70, 1795684386290], [72, 1795684386291]]);
  const live = beforeJoin.filter((e) => e.idx <= 61 || oldTimes.has(e.idx) || e.idx === 73)
    .map((e) => ({ ...e, when: oldTimes.get(e.idx) ?? e.when }));
  const bridge = beforeJoin.filter((e) => early.has(e.idx));
  const later = beforeJoin.filter((e) => e.idx >= 74);
  // The staging backup also retains these two receipts from earlier releases.
  const stagingHistory = new Map([
    [1796457500002, "51d926743daecdd6559a92f7b0e24fd9c40a507c21ad0c71f1b209f1d5996cc8"],
    [1796638959921, "e2449f2ec0e8e02e7449dbc4b0c07fdcfbc4e2660208018a8c2610f3c2370954"],
  ]);
  if (live.length !== 64 || bridge.length !== 8 || later.length !== 5) {
    throw new Error("The December HR migration inventory has changed.");
  }
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, application_name: "oto-app-hr-join" });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL search_path TO otoapp");
    await client.query("LOCK TABLE otoapp.__drizzle_migrations IN EXCLUSIVE MODE");
    const { rows } = await client.query<{ created_at: string; hash: string }>("SELECT created_at, hash FROM otoapp.__drizzle_migrations ORDER BY created_at");
    const ledger = new Map(rows.map((r) => [Number(r.created_at), r.hash]));
    if (ledger.size !== rows.length) throw new Error("The HR migration ledger contains duplicate timestamps.");
    const matches = (e: { when: number; hash: string }) => ledger.get(e.when) === e.hash;
    const applied = [];
    if (beforeJoin.every(matches)) {
      const mainTimes = new Set(beforeJoin.map((entry) => entry.when));
      const additional = rows.filter((row) => !mainTimes.has(Number(row.created_at)));
      if (additional.length && (additional.length !== stagingHistory.size ||
        additional.some((row) => stagingHistory.get(Number(row.created_at)) !== row.hash))) {
        throw new Error("Unexpected historical receipts on the main HR ledger.");
      }
    } else {
      const allowed = new Map([...live, ...bridge, ...later].map((e) => [e.when, e.hash]));
      if (!live.every(matches) || rows.some((r) => allowed.get(Number(r.created_at)) !== r.hash)) {
        throw new Error("The HR migration ledger differs from both recorded starting histories.");
      }
      const pending = bridge.filter((e) => !matches(e));
      if (pending.length && bridge.slice(bridge.indexOf(pending[0])).some(matches)) {
        throw new Error("The eight HR prerequisite records are out of order.");
      }
      if (pending.length && later.some(matches)) {
        throw new Error("A later migration is recorded before the HR prerequisites.");
      }
      // Drizzle also skips holes in the final five. A retry may have a prefix.
      const firstMissing = later.findIndex((e) => !matches(e));
      if (firstMissing >= 0 && later.slice(firstMissing).some(matches)) {
        throw new Error("The final five HR migration records are out of order.");
      }
      // Staging already has the repair job's private undo table. Install only
      // its empty structure on the live lineage, using the job's own ACLs.
      const moves = await client.query("SELECT to_regclass('otoapp.job_beo_k_moves') AS name");
      if (!moves.rows[0].name) await ensureMovesTable(client);
      for (const entry of pending) {
        for (const statement of entry.sql.split("--> statement-breakpoint")) {
          if (statement.trim()) await client.query(statement);
        }
        await client.query("INSERT INTO otoapp.__drizzle_migrations (hash, created_at) VALUES ($1, $2)", [entry.hash, entry.when]);
        applied.push(entry.tag);
      }
    }
    await client.query("COMMIT");
    console.log("HR join preparation applied " + applied.length + " migration(s).");
    for (const tag of applied) console.log(tag);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

prepare().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
