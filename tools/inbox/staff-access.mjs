// STAGING ONLY. SCRUM-1087 — every staff login gets its Inbox seat.
//
// Puts the park's staff into the Inbox through the platform's own audited
// admin routes, signed in as the staging admin; no database is written
// directly. What it does, from one read of the facts:
//
//   A1  each park's reception team that points at a retired (archived) or
//       missing department is pointed at that park's live HR "Reception"
//       department: PATCH /inbox/teams/:id (audit `inbox.team.update`);
//   A2  every active HR-linked staff login (not ZZ TEST, not a leaver, not
//       limited to My pay, not an operator-wide Inbox reader such as an
//       operator administrator) gets `inbox_agent` at its own live HR
//       department: POST /accounts/:id/role-assignments
//       (audit `role_assignment.create`);
//   A3  the same people in an Event Department also get `inbox_agent` at the
//       Birthdays & Events team's department;
//   A4  the same people holding `branch_manager` at a park get
//       `inbox_manager` at that park.
//   Nobody is given `inbox_admin`. A grant that exists is skipped, and every
//   write carries an Idempotency-Key made from (account, role, scope), so a
//   second run does nothing and a retried call is answered from the first.
//
//   node tools/inbox/staff-access.mjs read  --out <dir> [--env <.env>]
//        runs staff-access-read.cjs as a read-only one-off job on
//        oto-api-staging and saves the facts (ids and flags) in <dir>
//   node tools/inbox/staff-access.mjs plan  --facts <file> --out <dir>
//        the dry run: counts on screen, the id list saved in <dir>
//   node tools/inbox/staff-access.mjs apply --facts <file> --out <dir> [--env <.env>] [--apply]
//        without --apply it signs in and checks, and writes nothing
//   node tools/inbox/staff-access.mjs grant-one  --account <id> --role inbox_agent|inbox_manager
//        --scope department:<id>|branch:<id> [--apply]
//   node tools/inbox/staff-access.mjs remove-one --account <id> --role inbox_agent|inbox_manager
//        --scope department:<id>|branch:<id> [--apply]
//        one grant for the end-to-end proof login, and its removal afterwards
//
// Credentials are read by NAME (STAGING_ADMIN_PHONE, STAGING_ADMIN_PASSWORD,
// RENDER_API_KEY) from the repo-root .env, or from the file --env names, and
// never printed. Nothing it prints names a person or a phone number: ids,
// counts, park codes and department names only. Nothing is ever sent to a
// guest or a member of staff: a role grant sends no message.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

/** The staging API; the tool refuses any other host. */
export const API = 'https://oto-api-staging.onrender.com';
/** OTO, the park's operator on staging (SCRUM-1087 plan). */
export const OTO_OPERATOR = '01a0bbdc-8c41-7204-bd58-2b92bd7dda75';
/** The roles this tool may grant. `inbox_admin` is never one of them. */
export const GRANTABLE = new Set(['inbox_agent', 'inbox_manager']);
/** HR department names that join the Birthdays & Events team, compared trimmed and lower-cased. */
export const EVENT_DEPARTMENTS = new Set(['event department', 'events department', 'event', 'events']);
const RECEPTION = 'reception';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const norm = (name) => String(name ?? '').trim().toLowerCase();

/** One deterministic key per grant: the same grant asked for again is answered from the first. */
export function grantKey(accountId, roleName, scopeType, scopeId) {
  const digest = createHash('sha256').update(`${accountId}|${roleName}|${scopeType}|${scopeId}`).digest('hex');
  return `scrum-1087-grant-${digest.slice(0, 40)}`;
}
export function teamKey(teamId, departmentId) {
  const digest = createHash('sha256').update(`${teamId}|${departmentId}`).digest('hex');
  return `scrum-1087-team-${digest.slice(0, 40)}`;
}

/**
 * THE PURE PART: from one read of the facts, what would be done and what is
 * left out, and why. Nothing here reads a network or a file.
 */
export function buildPlan(facts) {
  const departments = new Map(facts.departments.map((d) => [d.id, d]));
  const branches = new Map(facts.branches.map((b) => [b.id, b]));
  const roles = new Set(facts.inboxRoles.map((r) => r.name));
  const zz = new Set(facts.zzHr ?? []);
  const payOnly = new Set(facts.payOnly ?? []);
  const readers = new Set(facts.readers ?? []);
  const held = new Map();
  for (const g of facts.grants) {
    if (!held.has(g.accountId)) held.set(g.accountId, []);
    held.get(g.accountId).push(g);
  }
  const holds = (accountId, roleName, scopeType, scopeId) => (held.get(accountId) ?? [])
    .some((g) => g.role === roleName && g.scopeType === scopeType && g.scopeId === scopeId);
  const live = (id) => {
    const d = id ? departments.get(id) : undefined;
    return d && d.mirrored && !d.archived ? d : null;
  };

  const plan = {
    operatorId: facts.operatorId,
    teamEdits: [],
    grants: [],
    skipped: { notStaff: [], operatorReader: [], leaver: [], payOnly: [], zzTest: [], noDepartment: [],
      departmentRetired: [], teams: [] },
    already: 0,
  };

  // A1 — the reception teams on a retired or missing department.
  for (const t of facts.teams.filter((row) => row.key === RECEPTION && row.branchId)) {
    const current = t.departmentId ? departments.get(t.departmentId) : undefined;
    if (current && !current.archived) continue;
    const candidates = facts.departments.filter((d) => d.mirrored && !d.archived && d.branchId === t.branchId
      && norm(d.name) === RECEPTION);
    if (candidates.length !== 1) {
      plan.skipped.teams.push({ teamId: t.id, why: candidates.length === 0 ? 'no live reception department' : 'two live reception departments' });
      continue;
    }
    plan.teamEdits.push({ teamId: t.id, branch: branches.get(t.branchId)?.code ?? t.branchId,
      from: t.departmentId ?? null, to: candidates[0].id, key: teamKey(t.id, candidates[0].id) });
  }
  const birthdaysTeam = facts.teams.find((t) => t.key === 'birthdays');
  const birthdays = birthdaysTeam?.departmentId ? departments.get(birthdaysTeam.departmentId) : undefined;
  const birthdaysLive = birthdays && !birthdays.archived ? birthdays : null;

  const want = (accountId, roleName, scopeType, scopeId, why, extra = {}) => {
    if (!roles.has(roleName)) throw new Error(`the operator has no ${roleName} role; platform-sync lays it`);
    if (!GRANTABLE.has(roleName)) throw new Error(`${roleName} is never granted by this tool`);
    if (holds(accountId, roleName, scopeType, scopeId)) { plan.already += 1; return; }
    plan.grants.push({ accountId, roleName, scopeType, scopeId, why, key: grantKey(accountId, roleName, scopeType, scopeId), ...extra });
  };

  for (const a of facts.accounts) {
    if (a.status !== 'active' || !a.hrLinked) { plan.skipped.notStaff.push(a.id); continue; }
    if (a.zz || zz.has(a.id)) { plan.skipped.zzTest.push(a.id); continue; }
    if (readers.has(a.id)) { plan.skipped.operatorReader.push(a.id); continue; }
    if (a.employeeArchived) { plan.skipped.leaver.push(a.id); continue; }
    if (payOnly.has(a.id)) { plan.skipped.payOnly.push(a.id); continue; }

    // A4 — a park's manager runs that park's Inbox.
    for (const g of (held.get(a.id) ?? []).filter((row) => row.role === 'branch_manager' && row.scopeType === 'branch')) {
      const park = branches.get(g.scopeId);
      if (!park || park.archived) continue;
      want(a.id, 'inbox_manager', 'branch', g.scopeId, 'branch_manager', { branch: park.code });
    }

    // A2 — a seat at their own HR department.
    if (!a.departmentId) { plan.skipped.noDepartment.push(a.id); continue; }
    const own = live(a.departmentId);
    if (!own) { plan.skipped.departmentRetired.push({ accountId: a.id, departmentId: a.departmentId }); continue; }
    const park = own.branchId ? branches.get(own.branchId)?.code ?? own.branchId : 'all parks';
    want(a.id, 'inbox_agent', 'department', own.id, 'own_department', { department: own.name, branch: park });

    // A3 — the Event Department also joins Birthdays & Events.
    if (birthdaysLive && EVENT_DEPARTMENTS.has(norm(own.name))) {
      want(a.id, 'inbox_agent', 'department', birthdaysLive.id, 'event_department', { department: birthdaysLive.name, branch: park });
    }
  }
  return plan;
}

/** Counts only: what goes on screen. */
export function summarise(plan) {
  const by = (pick) => plan.grants.reduce((m, g) => { const k = pick(g); m[k] = (m[k] ?? 0) + 1; return m; }, {});
  return {
    teamEdits: plan.teamEdits.map((t) => ({ teamId: t.teamId, branch: t.branch, from: t.from, to: t.to })),
    grants: plan.grants.length,
    grantsByWhy: by((g) => g.why),
    grantsByRoleAndPark: by((g) => `${g.roleName} @ ${g.branch ?? '?'}`),
    agentSeatsByDepartment: by((g) => (g.roleName === 'inbox_agent' ? `${g.department} (${g.branch})` : '-')),
    managers: new Set(plan.grants.filter((g) => g.roleName === 'inbox_manager').map((g) => g.accountId)).size,
    alreadyHeld: plan.already,
    skipped: Object.fromEntries(Object.entries(plan.skipped).map(([k, v]) => [k, v.length])),
  };
}

/** Merge the job's `STAFFACCESS <key>#<part> <json>` lines into one facts object. */
export function parseFacts(lines) {
  const parts = {};
  let readonly = null;
  let operatorId = null;
  let done = false;
  for (const line of lines) {
    const m = /^STAFFACCESS (\S+) (.*)$/.exec(line.trim());
    if (!m) continue;
    const [, key, json] = m;
    if (key === 'fatal') throw new Error(`the read job stopped: ${json}`);
    const value = JSON.parse(json);
    if (key === 'readonly') readonly = value;
    else if (key === 'operator') operatorId = value;
    else if (key === 'done') done = value === true;
    else {
      const [name, part] = key.split('#');
      if (part === 'error') throw new Error(`the read job could not read ${name}: ${value}`);
      parts[name] ??= { count: null, rows: [] };
      if (part === 'count') parts[name].count = value;
      else parts[name].rows[Number(part)] = value;
    }
  }
  if (readonly !== 'on') throw new Error('the read job did not confirm a read-only session');
  if (!done) throw new Error('the read job did not finish');
  const rows = (name) => {
    const p = parts[name];
    if (!p) throw new Error(`the read job sent no ${name}`);
    const all = p.rows.flat();
    if (p.count !== all.length) throw new Error(`the read job sent ${all.length} of ${p.count} ${name}`);
    return all;
  };
  const ids = (name) => rows(name).map((r) => r.id);
  return {
    operatorId, readonly,
    branches: rows('branches'), departments: rows('departments'), teams: rows('teams'), inboxRoles: rows('inboxRoles'),
    accounts: rows('accounts'), zzHr: ids('zzHr'), payOnly: ids('payOnly'), readers: ids('readers'), grants: rows('grants'),
  };
}

/** Parse `--name value` pairs and bare `--flags`. */
export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { command, apply: false };
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--apply') opts.apply = true;
    else if (arg.startsWith('--')) { opts[arg.slice(2)] = rest[i + 1]; i += 1; }
    else throw new Error(`unexpected argument ${arg}`);
  }
  return opts;
}

export function parseScope(text) {
  const m = /^(department|branch):(.+)$/.exec(text ?? '');
  if (!m || !UUID.test(m[2])) throw new Error('--scope must be department:<uuid> or branch:<uuid>');
  return { scopeType: m[1], scopeId: m[2] };
}

// ---------------------------------------------------------------------------
// The impure part: the job, the API, the files.
// ---------------------------------------------------------------------------

/** Settings by name from an .env file, without printing a value. Ones already set win. */
function loadEnvFile(path) {
  if (!path) return;
  if (!existsSync(path)) throw new Error(`no settings file at the --env path`);
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
function save(outDir, name, value) {
  if (!outDir) throw new Error('--out <dir> is required: the id lists are written there, never to the screen');
  mkdirSync(outDir, { recursive: true });
  const file = join(resolve(outDir), `${name}-${stamp()}.json`);
  writeFileSync(file, JSON.stringify(value, null, 2));
  return file;
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function readFacts(opts, here) {
  const { render, service } = await import(pathToFileURL(resolve(here, '../../scripts/agent/render.mjs')).href);
  const operatorId = opts.operator ?? OTO_OPERATOR;
  if (!UUID.test(operatorId)) throw new Error('--operator must be a uuid');
  const body = `globalThis.STAFF_ACCESS_OPERATOR = '${operatorId}';\n` + readFileSync(join(here, 'staff-access-read.cjs'), 'utf8');
  const b64 = gzipSync(Buffer.from(body)).toString('base64');
  const cmd = `cd apps/api && node -e "eval(require('zlib').gunzipSync(Buffer.from('${b64}','base64')).toString())"`;
  if (cmd.includes('$')) throw new Error('the job command would be read by a shell');
  const s = await service('oto-api-staging');
  if (!s) throw new Error('no oto-api-staging service');
  const started = new Date(Date.now() - 60_000).toISOString();
  const j = await render('POST', `/services/${s.id}/jobs`, { startCommand: cmd });
  if (!j.id) throw new Error(`the job was not created (${j._status ?? 'no status'})`);
  console.log('read job', j.id, 'started on oto-api-staging (read-only)');
  let cur = j;
  for (let i = 0; i < 90 && !['succeeded', 'failed', 'canceled'].includes(cur.status); i += 1) {
    await pause(5000);
    cur = await render('GET', `/services/${s.id}/jobs/${j.id}`);
  }
  console.log('read job', j.id, cur.status);
  let lines = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await pause(attempt === 0 ? 8000 : 10000);
    lines = [];
    let startTime = started;
    let endTime = new Date(Date.now() + 60_000).toISOString();
    for (let page = 0; page < 40; page += 1) {
      const qs = new URLSearchParams({ ownerId: s.ownerId, resource: j.id, startTime, endTime, limit: '100', direction: 'forward' });
      const r = await render('GET', `/logs?${qs}`);
      for (const l of r.logs ?? []) lines.push(l.message);
      if (!r.hasMore) break;
      startTime = r.nextStartTime;
      endTime = r.nextEndTime ?? endTime;
    }
    if (lines.some((l) => l.startsWith('STAFFACCESS done') || l.startsWith('STAFFACCESS fatal'))) break;
  }
  const facts = { ...parseFacts(lines), readAt: new Date().toISOString(), jobId: j.id };
  if (facts.operatorId !== operatorId) throw new Error('the job read another operator');
  return facts;
}

function client() {
  if (!/-staging\.onrender\.com$/.test(new URL(API).host)) throw new Error('staging only');
  let cookie = '';
  return async function call(method, path, body, key) {
    const headers = { accept: 'application/json' };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method !== 'GET') {
      if (!key) throw new Error('every write carries an Idempotency-Key');
      headers['idempotency-key'] = key;
    }
    const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, json };
  };
}

/** Signed in as the staging admin, inside the expected operator, or not at all. */
async function signedIn(call, need, operatorId) {
  const answer = await call('POST', '/auth/sign-in', { phone: need('STAGING_ADMIN_PHONE'), password: need('STAGING_ADMIN_PASSWORD') },
    `scrum-1087-sign-in-${stamp()}`);
  if (answer.status !== 200) throw new Error(`sign-in refused: ${answer.status}`);
  const me = await call('GET', '/me');
  const working = me.json?.operatorContext?.effectiveOperatorId ?? me.json?.account?.operatorId;
  if (working !== operatorId) throw new Error('the staging admin is not working in the expected operator; nothing was done');
}

const refusal = (r) => `${r.status} ${r.json?.error?.code ?? ''}`.trim();

async function applyPlan(opts, plan, need) {
  const call = client();
  const done = { applied: opts.apply, teamEdits: [], granted: [], alreadyThere: [], failed: null };
  try {
    await signedIn(call, need, plan.operatorId);
    const teams = await call('GET', '/inbox/teams');
    if (teams.status !== 200) throw new Error(`the teams could not be read: ${refusal(teams)}`);
    for (const edit of plan.teamEdits) {
      const now = teams.json.teams.find((t) => t.id === edit.teamId);
      if (!now) throw new Error(`team ${edit.teamId} is not visible to the admin`);
      if (now.departmentId === edit.to) { done.alreadyThere.push({ teamId: edit.teamId }); continue; }
      if (now.departmentId !== edit.from) throw new Error(`team ${edit.teamId} has moved since the read; read again`);
      if (!opts.apply) continue;
      const r = await call('PATCH', `/inbox/teams/${edit.teamId}`, { departmentId: edit.to }, edit.key);
      if (r.status !== 200) { done.failed = { teamId: edit.teamId, status: refusal(r) }; return done; }
      done.teamEdits.push({ teamId: edit.teamId, to: edit.to });
    }
    const current = new Map();
    for (const g of plan.grants) {
      if (!current.has(g.accountId)) {
        const r = await call('GET', `/accounts/${g.accountId}/permissions`);
        if (r.status !== 200) { done.failed = { accountId: g.accountId, read: refusal(r) }; return done; }
        current.set(g.accountId, r.json.assignments);
      }
      if (current.get(g.accountId).some((a) => a.roleName === g.roleName && a.scopeType === g.scopeType && a.scopeId === g.scopeId)) {
        done.alreadyThere.push({ accountId: g.accountId, roleName: g.roleName, scopeId: g.scopeId });
        continue;
      }
      if (!opts.apply) continue;
      const r = await call('POST', `/accounts/${g.accountId}/role-assignments`,
        { roleName: g.roleName, scopeType: g.scopeType, scopeId: g.scopeId }, g.key);
      if (r.status !== 200) { done.failed = { accountId: g.accountId, roleName: g.roleName, scopeId: g.scopeId, status: refusal(r) }; return done; }
      done.granted.push({ accountId: g.accountId, roleName: g.roleName, scopeType: g.scopeType, scopeId: g.scopeId, assignmentId: r.json.id });
      await pause(150);
    }
    return done;
  } finally {
    await call('POST', '/auth/sign-out', undefined, `scrum-1087-sign-out-${stamp()}`);
  }
}

async function oneGrant(opts, need, remove) {
  if (!UUID.test(opts.account ?? '')) throw new Error('--account must be a uuid');
  if (!GRANTABLE.has(opts.role)) throw new Error('--role must be inbox_agent or inbox_manager');
  const { scopeType, scopeId } = parseScope(opts.scope);
  const operatorId = opts.operator ?? OTO_OPERATOR;
  const call = client();
  try {
    await signedIn(call, need, operatorId);
    const r = await call('GET', `/accounts/${opts.account}/permissions`);
    if (r.status !== 200) throw new Error(`the account's grants could not be read: ${refusal(r)}`);
    const existing = r.json.assignments.find((a) => a.roleName === opts.role && a.scopeType === scopeType && a.scopeId === scopeId);
    if (!remove) {
      if (existing) return { already: true, assignmentId: existing.id };
      if (!opts.apply) return { wouldGrant: { accountId: opts.account, roleName: opts.role, scopeType, scopeId } };
      const made = await call('POST', `/accounts/${opts.account}/role-assignments`, { roleName: opts.role, scopeType, scopeId },
        grantKey(opts.account, opts.role, scopeType, scopeId));
      if (made.status !== 200) throw new Error(`the grant was refused: ${refusal(made)}`);
      return { granted: true, assignmentId: made.json.id };
    }
    if (!existing) return { nothingToRemove: true };
    if (!opts.apply) return { wouldRemove: existing.id };
    const gone = await call('DELETE', `/accounts/${opts.account}/role-assignments/${existing.id}`, undefined,
      `scrum-1087-remove-${existing.id}`);
    if (gone.status !== 200) throw new Error(`the removal was refused: ${refusal(gone)}`);
    return { removed: existing.id };
  } finally {
    await call('POST', '/auth/sign-out', undefined, `scrum-1087-sign-out-${stamp()}`);
  }
}

async function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const opts = parseArgs(process.argv.slice(2));
  loadEnvFile(opts.env);
  const { need } = await import(pathToFileURL(resolve(here, '../../scripts/agent/env.mjs')).href);
  const say = (value) => console.log(JSON.stringify(value, null, 2));
  if (opts.command === 'read') {
    const facts = await readFacts(opts, here);
    const file = save(opts.out, 'staff-access-facts', facts);
    say({ facts: file, accounts: facts.accounts.length, teams: facts.teams.length, departments: facts.departments.length });
    return;
  }
  if (opts.command === 'plan' || opts.command === 'apply') {
    if (!opts.facts) throw new Error('--facts <file> from `read` is required');
    const plan = buildPlan(JSON.parse(readFileSync(opts.facts, 'utf8')));
    const planFile = save(opts.out, 'staff-access-plan', plan);
    say({ plan: planFile, ...summarise(plan) });
    if (opts.command === 'plan') { console.log('\n(dry run: nothing was changed)'); return; }
    const done = await applyPlan(opts, plan, need);
    const doneFile = save(opts.out, opts.apply ? 'staff-access-applied' : 'staff-access-checked', done);
    say({ result: doneFile, applied: done.applied, teamEdits: done.teamEdits.length, granted: done.granted.length,
      alreadyThere: done.alreadyThere.length, failed: done.failed });
    if (!opts.apply) console.log('\n(checked against the live grants; nothing was changed: add --apply)');
    if (done.failed) process.exitCode = 1;
    return;
  }
  if (opts.command === 'grant-one' || opts.command === 'remove-one') {
    say(await oneGrant(opts, need, opts.command === 'remove-one'));
    if (!opts.apply) console.log('\n(nothing was changed: add --apply)');
    return;
  }
  throw new Error('commands: read | plan | apply | grant-one | remove-one (see the head of this file)');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(String(error.message)); process.exitCode = 1; });
}
