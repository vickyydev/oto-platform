// seed: none — no database is reached: the pool is made, never connected.
//
// SCRUM-1100 (seen on staging, 3 December 2026): the database closed one of the
// app's IDLE connections ("Connection terminated unexpectedly"). node-postgres
// reports that on the pool as an 'error' event, and a pool with no listener for
// it throws: the whole app stopped and Render restarted it, every page and
// request of that minute lost. The pool now says it in the log and carries on;
// node-postgres has already dropped the broken connection, and the next query
// opens a new one. The platform's pool does the same (packages/db/src/index.ts).
//
// Run from apps/oto-app:
//   npx tsx tests/db-pool-error.check.ts
import assert from "node:assert/strict";

process.env.DATABASE_URL ??= "postgres://check:check@127.0.0.1:1/never_connected";
process.env.SESSION_SECRET ??= "db-pool-error-check";
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1100";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.LOG_LEVEL ??= "warn";

let checks = 0;
const check = async (name: string, run: () => void | Promise<void>) => {
  await run();
  checks += 1;
  console.log(`  ok  ${name}`);
};

const { pool } = await import("../server/db");
const said: unknown[][] = [];
const before = console.error;
console.error = (...args: unknown[]) => {
  said.push(args);
};
try {
  await check("the pool listens for a connection the database closed", () => {
    assert.ok(pool.listenerCount("error") >= 1, "a pool with no 'error' listener throws, and the app stops");
  });

  await check("an idle connection closed by the database is said in the log, and the app carries on", () => {
    const err = Object.assign(new Error("Connection terminated unexpectedly"), { code: undefined });
    assert.doesNotThrow(() => pool.emit("error", err, {}));
    const line = said.map((args) => args.map(String).join(" ")).join("\n");
    assert.match(line, /pg pool error/);
    assert.match(line, /Connection terminated unexpectedly/);
    assert.doesNotMatch(line, /postgres:\/\//, "no connection string in the log");
  });
} finally {
  console.error = before;
  await pool.end().catch(() => undefined);
}

console.log(`db-pool-error.check: ${checks} checks passed`);
process.exit(checks === 2 ? 0 : 1);
