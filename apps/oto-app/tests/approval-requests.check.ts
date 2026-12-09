// seed: its own — two ZZ TEST park groups, their branches and users, made here and removed afterwards.
// Not a Playwright file: it mounts the directory routes on a bare server, calls
// the managers' decision functions on the pool, and needs a database whose
// otoapp schema the app's migrator has built.
//
// SCRUM-1200 — a manager's approval asked from the POS:
//   - POST /api/directory/approval-requests under the `events:write` key: one
//     row and one `approval_request` bell row for every manager who can reach
//     the branch (a branch manager there, an admin with all branches), none
//     for staff, a manager of another branch, or a pay-only login;
//   - the same id again is a replay (one row, one set of bell rows, at once
//     too); the same id with another request is `id_in_use`; a branch the
//     park group has not mapped is `branch_not_mapped`; a branch nobody can
//     decide for is `no_manager` with nothing written;
//   - GET /api/directory/approval-requests/:id answers it to its own park
//     group only;
//   - the managers' side: the pending list holds only reachable branches;
//     staff cannot decide; a manager of another branch is answered not found;
//     a decision marks every bell row read and is final — the same decision
//     again answers what is stored, the other one is refused 409;
//   - an approved request covers one booking at its own slot only (the joining
//     step's `approvalCoversPartySlot`): another slot, a refused or pending one,
//     another branch is no cover; a second booking is no cover; the same
//     booking again is.
//
// Run from apps/oto-app: DATABASE_URL=<migrated scratch> npx tsx tests/approval-requests.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import pg from "pg";
import { directoryApprovalRequestRouter } from "../server/directory/approvalRequestRoutes";
import { generateDirectoryKey, hashDirectoryKey } from "../server/directory/clientAuth";
import {
  decideApprovalRequest,
  pendingApprovalRequestsFor,
  takeApprovalForPartySlot,
  type Decider,
} from "../server/lib/approvalRequestDecisions";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("approval-requests.check: DATABASE_URL is not set");
  process.exit(2);
}

const pool = new pg.Pool({ connectionString: DATABASE_URL, options: "-c search_path=otoapp", max: 6 });
const results: Record<string, boolean> = {};
const failures: Record<string, string> = {};
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    results[name] = true;
  } catch (error) {
    results[name] = false;
    failures[name] = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error);
  }
}

const run = randomUUID().slice(0, 8);
const tenants = { mine: randomUUID(), other: randomUUID() };
const core = { main: randomUUID(), second: randomUUID(), unstaffed: randomUUID(), unmapped: randomUUID(), other: randomUUID() };
const branches = { main: randomUUID(), second: randomUUID(), unstaffed: randomUUID(), other: randomUUID() };
const users = {
  manager: randomUUID(),
  admin: randomUUID(),
  staff: randomUUID(),
  secondManager: randomUUID(),
  payOnly: randomUUID(),
  stranger: randomUUID(),
};
const keys = { mine: generateDirectoryKey(), other: generateDirectoryKey() };

let server: Server | undefined;
let base = "";

async function call(method: "GET" | "POST", path: string, body?: unknown, key: string | null = keys.mine) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as any };
}
const ask = (body: unknown, key: string | null = keys.mine) => call("POST", "/api/directory/approval-requests", body, key);

const count = async (table: string, where: string, params: unknown[]) =>
  Number((await pool.query<{ n: string }>(`select count(*) as n from ${table} where ${where}`, params)).rows[0]!.n);

const request = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  coreBranchId: core.main,
  requestType: "party_fourth_at_time",
  reason: "ZZ TEST The family can only come at two; the party room is free.",
  subject: { type: "party_slot", id: null, label: "Sat 20 Dec, 14:00 to 16:00, Birthday Package" },
  payload: { eventDate: "2026-12-20", startTime: "14:00", endTime: "16:00", packageTemplateId: randomUUID(), overlapCount: 3 },
  requestedByName: "ZZ TEST Till One",
  requestedByAccountId: randomUUID(),
  ...over,
});

const decider = (id: string, over: Partial<Decider> = {}): Decider => ({
  id,
  tenantId: tenants.mine,
  role: "manager",
  isActive: true,
  accessMode: "full",
  hasAllBranchesAccess: false,
  allowedBranchIds: [branches.main],
  ...over,
});

try {
  await pool.query(`insert into tenants (id, name, slug) values ($1, $3, $5), ($2, $4, $6)`, [
    tenants.mine, tenants.other,
    `ZZ TEST 1200 mine ${run}`, `ZZ TEST 1200 other ${run}`,
    `zz-1200-mine-${run}`, `zz-1200-other-${run}`,
  ]);
  const branch = (id: string, tenantId: string, name: string, coreBranchId: string) =>
    pool.query(
      `insert into branches (id, tenant_id, name, address, timezone, core_branch_id) values ($1, $2, $3, 'ZZ TEST', 'Asia/Bangkok', $4)`,
      [id, tenantId, `ZZ TEST 1200 ${name} ${run}`, coreBranchId],
    );
  await branch(branches.main, tenants.mine, "main", core.main);
  await branch(branches.second, tenants.mine, "second", core.second);
  await branch(branches.unstaffed, tenants.mine, "unstaffed", core.unstaffed);
  await branch(branches.other, tenants.other, "other", core.other);
  const user = (id: string, name: string, role: string, payOnly = false) =>
    pool.query(
      `insert into users (id, username, email, password, full_name, role, is_active, access_mode)
       values ($1, $2, $3, 'zz-not-a-hash', $4, $5, true, $6)`,
      [id, `zz-1200-${name}-${run}`, `zz-1200-${name}-${run}@example.test`, `ZZ TEST 1200 ${name}`, role, payOnly ? "pay_only" : "full"],
    );
  await user(users.manager, "manager", "manager");
  await user(users.admin, "admin", "admin");
  await user(users.staff, "staff", "staff");
  await user(users.secondManager, "second-manager", "manager");
  await user(users.payOnly, "pay-only", "manager", true);
  await user(users.stranger, "stranger", "manager");
  const access = (tenantId: string, userId: string, branchId: string | null) =>
    pool.query(
      `insert into user_branch_access (tenant_id, user_id, branch_id, access_scope) values ($1, $2, $3, $4)`,
      [tenantId, userId, branchId, branchId ? "selected_branches" : "all_branches"],
    );
  await access(tenants.mine, users.manager, branches.main);
  await access(tenants.mine, users.admin, null);
  await access(tenants.mine, users.staff, branches.main);
  await access(tenants.mine, users.secondManager, branches.second);
  await access(tenants.mine, users.payOnly, branches.main);
  await access(tenants.other, users.stranger, branches.other);
  const client = (tenantId: string, key: string) =>
    pool.query(`insert into directory_clients (tenant_id, name, key_hash, scopes, is_active) values ($1, $2, $3, $4, true)`, [
      tenantId,
      `ZZ TEST 1200 till ${run}`,
      hashDirectoryKey(key),
      ["events:write"],
    ]);
  await client(tenants.mine, keys.mine);
  await client(tenants.other, keys.other);

  const app = express();
  app.use(express.json());
  app.use(directoryApprovalRequestRouter(pool));
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: "Internal server error", message: err.message });
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  await check("keyAndBody", async () => {
    assert.equal((await ask(request(), null)).status, 401, "no key");
    assert.equal((await ask({ ...request(), extra: true })).status, 400, "a body it does not take");
    assert.equal((await ask(request({ reason: "   " }))).status, 400, "a reason is required");
    assert.equal((await ask(request({ requestType: "anything" }))).status, 400, "only a known kind of request");
    assert.equal(await count("approval_requests", "tenant_id = $1", [tenants.mine]), 0);
  });

  const first = request();
  await check("askedAndTold", async () => {
    const res = await ask(first);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.replayed, false);
    assert.equal(res.body.request.id, first.id);
    assert.equal(res.body.request.status, "pending");
    assert.equal(res.body.request.coreBranchId, core.main);
    assert.equal(res.body.request.subject.label, first.subject.label);
    assert.equal(res.body.request.payload.startTime, "14:00");
    const { rows } = await pool.query(
      `select recipient_user_id, type, title, body, reference_type from notifications where reference_id = $1 order by recipient_user_id`,
      [first.id],
    );
    assert.deepEqual(rows.map((r) => r.recipient_user_id).sort(), [users.manager, users.admin].sort(), "the branch's manager and the all-branch admin only");
    for (const row of rows) {
      assert.equal(row.type, "approval_request");
      assert.equal(row.reference_type, "approval_request");
      assert.equal(row.title, "Approval needed: a fourth party at the same time");
      assert.equal(row.body, `ZZ TEST Till One: ${first.reason}`);
    }
  });

  await check("replay", async () => {
    const again = await ask(first);
    assert.equal(again.status, 200);
    assert.equal(again.body.replayed, true);
    const burst = request();
    const answers = await Promise.all([ask(burst), ask(burst), ask(burst)]);
    assert.deepEqual(answers.map((a) => a.status).sort(), [200, 200, 201]);
    assert.equal(await count("approval_requests", "id = any($1::uuid[])", [[first.id, burst.id]]), 2);
    assert.equal(await count("notifications", "reference_id = any($1::text[])", [[first.id, burst.id]]), 4);
  });

  await check("idInUse", async () => {
    const res = await ask({ ...first, reason: "ZZ TEST another reason" });
    assert.equal(res.status, 409);
    assert.equal(res.body.error, "id_in_use");
    const elsewhere = await ask(first, keys.other);
    assert.ok(elsewhere.status === 404 || elsewhere.status === 409, `another park group: ${elsewhere.status}`);
  });

  await check("unmappedAndUnstaffed", async () => {
    const unmapped = await ask(request({ coreBranchId: core.unmapped }));
    assert.equal(unmapped.status, 404);
    assert.equal(unmapped.body.error, "branch_not_mapped");
    // The all-branch admin reaches every branch: take their access away for this one look.
    await pool.query(`update users set is_active = false where id = $1`, [users.admin]);
    try {
      const unstaffed = request({ coreBranchId: core.unstaffed });
      const res = await ask(unstaffed);
      assert.equal(res.status, 409, JSON.stringify(res.body));
      assert.equal(res.body.error, "no_manager");
      assert.equal(await count("approval_requests", "id = $1", [unstaffed.id]), 0, "nothing written");
    } finally {
      await pool.query(`update users set is_active = true where id = $1`, [users.admin]);
    }
  });

  await check("readOne", async () => {
    const res = await call("GET", `/api/directory/approval-requests/${first.id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.request.id, first.id);
    assert.equal(res.body.request.decidedByName, null);
    const other = await call("GET", `/api/directory/approval-requests/${first.id}`, undefined, keys.other);
    assert.equal(other.status, 404);
    assert.equal(other.body.error, "approval_request_not_found");
    assert.equal((await call("GET", `/api/directory/approval-requests/${randomUUID()}`)).status, 404);
  });

  const atSecond = request({ coreBranchId: core.second });
  await check("pendingByReach", async () => {
    assert.equal((await ask(atSecond)).status, 201);
    const mine = (await pendingApprovalRequestsFor(pool, decider(users.manager))).map((r) => r.id);
    assert.ok(mine.includes(first.id), "the main branch's request");
    assert.ok(!mine.includes(atSecond.id), "not the second branch's");
    const all = (await pendingApprovalRequestsFor(pool, decider(users.admin, { role: "admin", hasAllBranchesAccess: true, allowedBranchIds: [] }))).map((r) => r.id);
    assert.ok(all.includes(first.id) && all.includes(atSecond.id), "an all-branch admin sees both");
    assert.deepEqual(await pendingApprovalRequestsFor(pool, decider(users.staff, { role: "staff" })), [], "staff see none");
    const stranger = await pendingApprovalRequestsFor(pool, decider(users.stranger, { tenantId: tenants.other, hasAllBranchesAccess: true }));
    assert.ok(!stranger.some((r) => r.id === first.id), "another park group sees none of ours");
  });

  await check("whoMayDecide", async () => {
    const staff = await decideApprovalRequest(pool, decider(users.staff, { role: "staff" }), first.id, { decision: "approve" });
    assert.equal(staff.ok, false);
    assert.equal(!staff.ok && staff.status, 403, "staff cannot decide");
    const payOnly = await decideApprovalRequest(pool, decider(users.payOnly, { accessMode: "pay_only" }), first.id, { decision: "approve" });
    assert.equal(!payOnly.ok && payOnly.status, 403, "a pay-only login cannot decide");
    const elsewhere = await decideApprovalRequest(pool, decider(users.secondManager, { allowedBranchIds: [branches.second] }), first.id, { decision: "approve" });
    assert.equal(!elsewhere.ok && elsewhere.status, 404, "a manager of another branch is answered not found");
    const stranger = await decideApprovalRequest(pool, decider(users.stranger, { tenantId: tenants.other, hasAllBranchesAccess: true }), first.id, { decision: "approve" });
    assert.equal(!stranger.ok && stranger.status, 404, "another park group is answered not found");
    const { rows } = await pool.query(`select status from approval_requests where id = $1`, [first.id]);
    assert.equal(rows[0].status, "pending", "still waiting");
  });

  await check("decidedOnceAndFinal", async () => {
    const approved = await decideApprovalRequest(pool, decider(users.manager), first.id, { decision: "approve", note: "  ZZ TEST Use the small room.  " });
    assert.ok(approved.ok, JSON.stringify(approved));
    assert.equal(approved.ok && approved.changed, true);
    assert.equal(approved.ok && approved.request.status, "approved");
    assert.equal(approved.ok && approved.request.decisionNote, "ZZ TEST Use the small room.");
    assert.equal(approved.ok && approved.request.decidedByName, "ZZ TEST 1200 manager");
    assert.ok(approved.ok && approved.request.decidedAt);
    assert.equal(await count("notifications", "reference_id = $1 and not is_read", [first.id]), 0, "every bell row read");
    const read = await call("GET", `/api/directory/approval-requests/${first.id}`);
    assert.equal(read.body.request.status, "approved");
    assert.equal(read.body.request.decisionNote, "ZZ TEST Use the small room.");
    const again = await decideApprovalRequest(pool, decider(users.admin, { role: "admin", hasAllBranchesAccess: true }), first.id, { decision: "approve" });
    assert.ok(again.ok && again.changed === false, "the same decision again answers what is stored");
    const refused = await decideApprovalRequest(pool, decider(users.admin, { role: "admin", hasAllBranchesAccess: true }), first.id, { decision: "refuse" });
    assert.equal(!refused.ok && refused.status, 409, "a decided request is never decided again");
    const pending = (await pendingApprovalRequestsFor(pool, decider(users.manager))).map((r) => r.id);
    assert.ok(!pending.includes(first.id), "no longer pending");
    const refuse = await decideApprovalRequest(pool, decider(users.secondManager, { allowedBranchIds: [branches.second] }), atSecond.id, { decision: "refuse" });
    assert.ok(refuse.ok && refuse.request.status === "refused" && refuse.request.decisionNote === null);
  });

  await check("coversOneBookingAtItsSlot", async () => {
    const slot = { tenantId: tenants.mine, branchId: branches.main, approvalRequestId: first.id, eventDate: "2026-12-20", startTime: "14:00" };
    const client = await pool.connect();
    try {
      const take = async (over: Partial<typeof slot> & { eventId: string }) => {
        await client.query("begin");
        try {
          const covered = await takeApprovalForPartySlot(client, { ...slot, ...over });
          await client.query("commit");
          return covered;
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      };
      const booking = randomUUID();
      assert.equal(await take({ eventId: booking, startTime: "15:00" }), false, "another time");
      assert.equal(await take({ eventId: booking, branchId: branches.second }), false, "another branch");
      assert.equal(await take({ eventId: booking, approvalRequestId: atSecond.id }), false, "a refused request");
      assert.equal(await take({ eventId: booking }), true, "the approved slot");
      assert.equal(await take({ eventId: booking }), true, "the same booking again");
      assert.equal(await take({ eventId: randomUUID() }), false, "one approval, one booking");
      const { rows } = await pool.query(`select used_by_event_id from approval_requests where id = $1`, [first.id]);
      assert.equal(rows[0].used_by_event_id, booking);
    } finally {
      client.release();
    }
  });
} finally {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  const all = Object.values(tenants);
  await pool.query(`delete from notifications where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from approval_requests where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from directory_clients where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from user_branch_access where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from users where id = any($1::varchar[])`, [Object.values(users)]).catch(() => undefined);
  await pool.query(`delete from branches where tenant_id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.query(`delete from tenants where id = any($1::uuid[])`, [all]).catch(() => undefined);
  await pool.end();
}

console.log(JSON.stringify({ results, failures }, null, 2));
if (Object.values(results).some((ok) => !ok) || Object.keys(results).length !== 10) process.exit(1);
