// seed: its own — two park groups of ZZ TEST rows, made here. Not a Playwright
// file. Boots the app's real routes once; needs a database whose otoapp schema
// the app's migrator has built.
//
// SCRUM-1128, the owner's ruling of 3 December 2026 ("should a manager still
// open their own payslips? Yes"). SCRUM-1115 holds a manager to the HR app's
// daily work, and its fence (server/lib/managerHrAccess.ts) had closed the
// manager's own payslips with the rest of payroll. Over HTTP on the routes as
// registered, and on the fence's own rule:
//   1. the rule: a manager reads exactly two payroll doors, the list of their
//      own payslips and one of its files; a write, a longer or a shorter path
//      and every other payroll door stay shut;
//   2. a manager linked to an employee lists their own locked payslip and
//      opens it, private and sandboxed as staff's is; another person's
//      payslip in the same park group, and the same file asked for by another
//      park group's manager, are 404; the payroll roles' file door is the
//      fence's 403;
//   3. every payroll route the server registers (read from the server's own
//      source, so a route added later is walked too) answers a manager the
//      fence's 403 in its words, but those two reads;
//   4. a manager who has left (pay only, SCRUM-769) still lists and opens
//      their own payslip, and nothing else of payroll.
//
// Usage, from apps/oto-app, with DATABASE_URL set:
//   npx tsx tests/manager-own-payslips.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { managerHrApiAllowed } from "../server/lib/managerHrAccess";
import { fictionalThaiId } from "../server/payroll/engine/upload-common";
import { APP_DIR, caller, database, makeEmployee, makeGroup, serve, signIn, stopServers, type Group } from "./payroll-harness";

const FENCE = "Manager access is limited to Daily Operations and assigned branches in HR.";
const OWN_LIST = "/api/payroll/me/payslips";
const OWN_FILE = "/api/payroll/me/payslips/:fileId";
const reason = "ZZ TEST SCRUM-1128";
const MONTH = "2026-08";
let passed = 0;
const ok = async (name: string, fn: () => void | Promise<void>) => { await fn(); passed++; console.log(`  ok  ${name}`); };

// ── 1. The fence's rule, on its own ──
await ok("rule: a manager reads the list of their own payslips and one of its files, and nothing else of payroll", () => {
  const file = `${OWN_LIST}/${randomUUID()}`;
  for (const [method, path] of [["GET", OWN_LIST], ["HEAD", OWN_LIST], ["GET", `${OWN_LIST}/`], ["GET", "/API/Payroll/Me/Payslips"],
    ["GET", file], ["HEAD", file], ["GET", `${file}/`]] as const) {
    assert.equal(managerHrApiAllowed(method, path, {}, false), true, `${method} ${path}`);
  }
  for (const [method, path] of [["POST", OWN_LIST], ["PUT", OWN_LIST], ["PATCH", file], ["DELETE", file], ["POST", file],
    ["GET", "/api/payroll"], ["GET", "/api/payroll/me"], ["GET", "/api/payroll/me/other"], ["GET", `${file}/more`],
    ["GET", `${OWN_LIST}//x`], ["GET", "/api/payroll/my-payslips"], ["GET", "/api/payroll/history"],
    ["GET", `/api/payroll/history/files/${randomUUID()}`], ["GET", "/api/payroll/month-status"], ["GET", "/api/payroll/profiles"]] as const) {
    assert.equal(managerHrApiAllowed(method, path, {}, false), false, `${method} ${path}`);
  }
});

/** Every payroll route the server registers, read from its source: [method, path], once each. */
function payrollRoutes(): [string, string][] {
  const server = join(APP_DIR, "server");
  const files = readdirSync(server, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  const found = new Set<string>();
  for (const file of files) {
    const text = readFileSync(join(server, file), "utf8");
    for (const m of text.matchAll(/app\.(get|post|put|patch|delete)\(\s*["'`](\/api\/payroll(?:\/[^"'`]*)?)["'`]/g)) found.add(`${m[1]!.toUpperCase()} ${m[2]}`);
  }
  return [...found].sort().map((entry) => entry.split(" ") as [string, string]);
}
/** A concrete address for a route: a month, a version and a file index where the route names one; ids elsewhere. */
const concrete = (path: string) => path.replace(/:(\w+)/g, (_, name: string) =>
  name === "month" ? MONTH : name === "version" ? "1" : name === "index" ? "0" : name === "countryCode" ? "TH" : randomUUID());

const { pool, q } = database();
try {
  const A = await makeGroup(q, "mgr-own-a", ["ZZ TEST A Central"]);
  const B = await makeGroup(q, "mgr-own-b", ["ZZ TEST B Park"]);
  const origin = await serve();
  await signIn(origin, A); await signIn(origin, B);
  const call = caller(origin);
  const must = async (g: Group, role: "admin" | "operator_admin" | "manager", method: string, path: string, payload?: unknown) => {
    const res = await call(g, role, method, path, payload ?? { reason });
    assert.ok([200, 201].includes(res.status), `${role} ${method} ${path}: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };

  // ── A's payroll, as tests/payroll-lifecycle.check.ts sets it up: M is the manager's own employee, Y is someone else ──
  const entity = await must(A, "admin", "POST", "/api/payroll/setup/entities", { name: "ZZ TEST 1128 Co.", country: "TH", taxId: "0105500000001", ssoEmployerNumber: "1000000001", defaultPayDay: 28, reason });
  const account = await must(A, "admin", "POST", "/api/payroll/setup/accounts", { entityId: entity.id, label: "ZZ SCB", bank: "SCB", bankCode: "014", accountNumber: "9901000001",
    accountName: "ZZ", fileFormat: "SCB", scbProduct: "PAY", debitAccount: "9901000001", feeAccount: "9901000001", reason });
  await must(A, "admin", "POST", `/api/payroll/setup/branches/${A.branches[0]}/details`, { effectiveFrom: "2025-01-01", foodAllowanceDefault: 60, reason,
    details: { country: "TH", payingEntityId: entity.id, ssoBranchNumber: "830001", payDate: 28, legalEntity: "ZZ", employerNumber: "1000000001", taxId: "0105500000001", address: "ZZ", payrollBank: "SCB" } });
  await must(A, "admin", "POST", "/api/payroll/setup/revenue-streams", { key: "tickets", label: "Tickets", reason });
  await must(A, "admin", "POST", `/api/payroll/setup/rewards/service-policies/${A.branches[0]}`, { month: "2026-07",
    policy: { percent: 3, basis: "worked", excluded: "retain", streams: ["tickets"], addBack: [], roleWeights: {} }, reason });
  // July's sales are entered (none were made): August's service charge has its source and pays nothing.
  await must(A, "admin", "PUT", `/api/payroll/inputs/2026-07/revenue/${A.branches[0]}`, { streams: { tickets: { amount: 0, vat: 0, serviceCharge: 0 } }, discounts: {}, reason });
  let thaiId = 1128;
  const profile = (name: string) => ({
    workerType: "monthly", jobTitle: "ZZ TEST Floor", monthlySalary: 24000, dayRate: 0, fixedFee: 0, joinedOn: "2025-01-01", lastWorkingDay: null,
    taxId: fictionalThaiId(++thaiId), ssoNumber: "", ssoTitle: "Mr.", givenName: name, surname: "Test",
    foodAllowanceEligible: false, foodAllowancePerDay: 0, ssoEligible: true, pnd1Eligible: false, serviceChargeEligible: false, otEligible: true,
    pnd3WithholdingPercent: 0, cashHandlingFeePercent: 0, paymentMethod: "bank-transfer", bankDetails: { bank: "SCB", bankCode: "014", accountNumber: `99${String(thaiId).padStart(8, "0")}`, accountName: `ZZ ${name}` },
    thirdPartyReason: "", allocations: [{ effectiveFrom: "2025-01-01", homeBranchId: A.branches[0], lines: [{ costCentre: A.branches[0], percent: 100, entityId: entity.id, payingAccountId: account.id }] }],
    studentLoanMonthly: 0, advances: [], separatePayments: [], notes: "",
  });
  const M = await makeEmployee(q, A, A.branches[0], "ZZ TEST Mira", "2025-01-01", [0]);
  const Y = await makeEmployee(q, A, A.branches[0], "ZZ TEST Yara", "2025-01-01", [0]);
  const Z = await makeEmployee(q, B, B.branches[0], "ZZ TEST Zane", "2025-01-01", [0]);
  await q("update employees set user_id = $1 where id = $2", [A.accounts.manager.id, M]);
  await q("update employees set user_id = $1 where id = $2", [B.accounts.manager.id, Z]);
  await must(A, "admin", "PUT", `/api/payroll/profiles/${M}`, { profile: profile("Mira"), revision: 0, reason });
  await must(A, "admin", "PUT", `/api/payroll/profiles/${Y}`, { profile: profile("Yara"), revision: 0, reason });
  const base = `/api/payroll/month-end/${entity.id}/${MONTH}`;
  await must(A, "admin", "POST", `${base}/run`, { reason });

  await ok("before the lock: the manager's own list answers, with their employee and no payslip", async () => {
    const mine = await must(A, "manager", "GET", OWN_LIST);
    assert.equal(mine.employee.id, M); assert.deepEqual(mine.payslips, []);
  });

  await must(A, "admin", "POST", `${base}/confirm`, { reason: "ZZ GM review", confirmAnyway: true });
  const locked = await must(A, "operator_admin", "POST", `${base}/lock`, { reason: "ZZ Owner review" });
  assert.equal(locked.status, "locked");
  const files = await q<{ id: string; employee_id: string }>("select id, employee_id from payroll_output_files where tenant_id = $1 and file_group = 'Payslips' and employee_id is not null", [A.tenant]);
  const mFile = files.find((f) => f.employee_id === M)!.id, yFile = files.find((f) => f.employee_id === Y)!.id;
  const openAs = async (g: Group, url: string, method = "GET") => {
    const r = await fetch(`${origin}${url}`, { method, headers: { cookie: g.cookies.manager } });
    return { status: r.status, text: await r.text(), headers: r.headers };
  };

  // ── 2. Own, locked, private ──
  await ok("own payslips: the manager lists their own locked payslip and opens it, private and sandboxed", async () => {
    const mine = await must(A, "manager", "GET", OWN_LIST);
    assert.equal(mine.employee.id, M);
    assert.deepEqual(mine.payslips.map((p: { fileId: string; version: number; month: string }) => [p.fileId, p.version, p.month]), [[mFile, 1, MONTH]]);
    const own = await openAs(A, `${OWN_LIST}/${mFile}`);
    assert.equal(own.status, 200); assert.match(own.text, /ZZ TEST Mira/); assert.ok(!own.text.includes("ZZ TEST Yara"));
    assert.match(own.headers.get("content-security-policy") ?? "", /sandbox/); assert.match(own.headers.get("cache-control") ?? "", /no-store/);
    assert.equal((await openAs(A, OWN_LIST, "HEAD")).status, 200, "a HEAD is its GET");
  });
  await ok("own payslips only: another person's payslip is 404, another park group's manager is 404 on it, the payroll file door is the fence's 403", async () => {
    assert.equal((await openAs(A, `${OWN_LIST}/${yFile}`)).status, 404, "cross-person");
    assert.equal((await openAs(B, `${OWN_LIST}/${mFile}`)).status, 404, "cross-park-group");
    const theirs = await must(B, "manager", "GET", OWN_LIST);
    assert.equal(theirs.employee.id, Z); assert.deepEqual(theirs.payslips, [], "B's manager sees none of A's payslips");
    for (const file of [mFile, yFile]) {
      const r = await call(A, "manager", "GET", `/api/payroll/history/files/${file}`);
      assert.deepEqual([r.status, r.body], [403, { message: FENCE }], "History & Payslips stays the payroll roles'");
    }
  });

  // ── 3. Every payroll route the server registers ──
  const routes = payrollRoutes();
  await ok(`every payroll route (${routes.length}) answers a manager the fence's 403 but the two own-payslip reads`, async () => {
    const allowed = routes.filter(([method, path]) => method === "GET" && (path === OWN_LIST || path === OWN_FILE));
    assert.deepEqual(allowed, [["GET", OWN_LIST], ["GET", OWN_FILE]], "the two reads are registered");
    assert.ok(routes.length >= 100, `the walk found the payroll routes (${routes.length})`);
    const refused: string[] = [];
    for (const [method, path] of routes) {
      if (allowed.some(([m, p]) => m === method && p === path)) continue;
      const r = await call(A, "manager", method, concrete(path), { reason });
      assert.deepEqual([r.status, r.body], [403, { message: FENCE }], `${method} ${path}`);
      refused.push(`${method} ${path}`);
    }
    for (const [method, path] of [["POST", OWN_LIST], ["GET", `${OWN_LIST}/${mFile}/more`], ["GET", "/api/payroll/me"]] as const) {
      const r = await call(A, "manager", method, path, { reason });
      assert.deepEqual([r.status, r.body], [403, { message: FENCE }], `${method} ${path}`);
    }
    assert.equal(refused.length, routes.length - 2);
    console.log(`      refused to a manager: ${refused.length} routes`);
  });

  await ok("Accountant role switch changes only the role and opens payroll profile edits and contract reads for the park group", async () => {
    const id = A.accounts.manager.id;
    const rolePath = "/api/users/" + id;
    const snapshot = async () => ({
      account: (await q("select to_jsonb(u) - 'role' - 'updated_at' as value from users u where id = $1", [id]))[0],
      branches: await q("select * from user_branch_access where user_id = $1 order by id", [id]),
    });
    const before = await snapshot();
    assert.equal((await call(A, "manager", "PATCH", rolePath, { role: "accountant" })).status, 403);
    assert.equal((await call(A, "global_admin", "PATCH", rolePath, { role: "accountant", phoneNumber: null })).status, 400);
    assert.equal((await call(B, "global_admin", "PATCH", rolePath, { role: "accountant" })).status, 404);
    assert.equal((await call(A, "global_admin", "PATCH", rolePath, { role: "accountant" })).status, 200);
    assert.deepEqual(await snapshot(), before);
    const setup = await call(A, "manager", "GET", "/api/payroll/setup");
    assert.equal(setup.status, 200);
    assert.equal(setup.body.canManage, false);
    const person = "/api/payroll/profiles/" + Y;
    const current = (await call(A, "manager", "GET", person)).body;
    assert.equal(current.canManage, true);
    const changed = { ...current.profile, jobTitle: "ZZ TEST Profile edit",
      bankDetails: { ...current.profile.bankDetails, accountNumber: "0012345678" } };
    await must(A, "manager", "PUT", person, { profile: changed, revision: current.revision, reason });
    const saved = (await call(A, "manager", "GET", person)).body;
    assert.equal(saved.profile.bankDetails.accountNumber, "0012345678");
    assert.equal(saved.profile.jobTitle, changed.jobTitle);
    assert.equal(saved.revision, current.revision + 1);
    assert.equal((await call(A, "manager", "PUT", "/api/payroll/profiles/" + Z, { profile: changed, revision: 0, reason })).status, 404);
    assert.equal((await call(A, "manager", "GET", "/api/payroll/profiles")).status, 200);
    assert.equal((await call(A, "manager", "GET", "/api/payroll/history")).status, 200);
    assert.equal((await call(A, "manager", "GET", "/api/branches")).status, 200);
    for (const [method, path] of [
      ["POST", "/api/payroll/setup/entities"], ["POST", "/api/payroll/month-end/" + entity.id + "/" + MONTH + "/confirm"],
      ["POST", "/api/payroll/month-end/" + entity.id + "/" + MONTH + "/lock"],
      ["GET", "/api/settings"], ["GET", "/api/users"], ["POST", "/api/contracts"],
    ]) assert.equal((await call(A, "manager", method!, path!)).status, 403, method + " " + path);

    const saveContract = async (g: Group, employeeId: string) => {
      const templateId = randomUUID(), contractId = randomUUID();
      await q("insert into templates (id, tenant_id, name, html_body) values ($1, $2, 'ZZ TEST', '<p>ZZ TEST</p>')", [templateId, g.tenant]);
      await q("insert into contract_instances (id, employee_id, template_id, template_snapshot_html, template_snapshot_version, merge_data_json, created_by, signing_token) values ($1, $2, $3, '<p>ZZ TEST</p>', 1, '{}', $4, $5)", [contractId, employeeId, templateId, g.accounts.admin.id, randomUUID()]);
      return contractId;
    };
    const ownContract = await saveContract(A, M);
    const otherContract = await saveContract(B, Z);
    const list = await call(A, "manager", "GET", "/api/contracts");
    assert.equal(list.status, 200);
    assert.equal(list.body.find((c: { id: string }) => c.id === ownContract)?.signingToken, null);
    assert.ok(!list.body.some((c: { id: string }) => c.id === otherContract));
    const opened = await call(A, "manager", "GET", "/api/contracts/" + ownContract);
    assert.equal(opened.status, 200);
    assert.equal(opened.body.signingToken, null);
    assert.equal((await call(A, "manager", "GET", "/api/contracts/" + otherContract)).status, 404);
    assert.equal((await call(A, "manager", "POST", "/api/contracts/" + ownContract + "/send")).status, 403);

    await q("update user_branch_access set access_scope = 'selected_branches', branch_id = $2 where user_id = $1", [id, A.branches[0]]);
    assert.equal((await call(A, "manager", "GET", "/api/payroll/setup")).status, 403);
    assert.equal((await call(A, "manager", "PATCH", rolePath, { role: "manager" })).status, 403);
    assert.equal((await call(A, "global_admin", "PATCH", rolePath, { role: "manager" })).status, 200);
    await q("update user_branch_access set access_scope = 'all_branches', branch_id = null where user_id = $1", [id]);
    assert.equal((await call(A, "manager", "GET", "/api/contracts")).status, 403);
    assert.deepEqual(await snapshot(), before);
  });

  // ── 4. A manager who has left: pay only (SCRUM-769) keeps My pay, and the HR fence lets their own two reads through ──
  await ok("a manager who has left (pay only) lists and opens their own payslip; another person's is 404 and every other payroll door stays shut", async () => {
    await q("update employees set last_working_day = '2026-09-30' where id = $1", [M]);
    await q("update users set access_mode = 'pay_only' where id = $1", [A.accounts.manager.id]);
    const mine = await must(A, "manager", "GET", OWN_LIST);
    assert.equal(mine.employee.id, M);
    assert.deepEqual(mine.payslips.map((p: { fileId: string }) => p.fileId), [mFile]);
    const own = await openAs(A, `${OWN_LIST}/${mFile}`);
    assert.equal(own.status, 200); assert.match(own.text, /ZZ TEST Mira/);
    assert.equal((await openAs(A, `${OWN_LIST}/${yFile}`)).status, 404, "cross-person");
    // Pay only answers first, in its own words: the login is in pay only, and the HR fence is behind it.
    for (const [method, path] of [["GET", "/api/payroll/history"], ["GET", `/api/payroll/history/files/${yFile}`], ["GET", "/api/payroll/profiles"],
      ["GET", "/api/payroll/month-status"], ["POST", OWN_LIST]] as const) {
      const r = await call(A, "manager", method, path, { reason });
      assert.deepEqual([r.status, r.body.reasonCode], [403, "EMPLOYMENT_ENDED"], `${method} ${path}`);
    }
  });

  console.log(`manager-own-payslips.check: ${passed} checks passed`);
} catch (error) {
  console.error("manager-own-payslips.check FAILED:", error);
  process.exitCode = 1;
} finally {
  stopServers();
  await pool.end();
}
