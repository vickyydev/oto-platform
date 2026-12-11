// Copies ONE lucky-wheel booth's own records from one platform database (staging) to another
// (production): the vouchers it has printed, the spins that issued them, their prints, the booth's
// wheel configuration (layout, settings, prizes, every published version), its duty roster and the
// slip's staff label of each spin, so that every voucher the booth issued is redeemable at the
// target's till and the booth's history is there for Radar and the reports.
//
//   node tools/data/booth-data-copy.mjs --source <url> --target <url> --branch hkt-central
//        --station FWBooth1 --box booth-1 [--apply] [--report <file.json>] [--allow-remote-target]
//        [--add-missing-definitions]
//
// THE BOOTH'S BOX AND STATION ARE NOT COPIED HERE: run till-stations-copy.mjs with --boxes "<box>"
// first (same flags as for the tills). This tool refuses when the station is not on the target on a
// box with the same slot.
//
// SCOPE. Spins at that station FROM that box (a spin from any other box at the station is test data
// and stays behind, as does every `simulated` spin); the vouchers those spins issued; the prints of
// those vouchers from that box; the station's layout, settings, prizes and every published config
// version; its duty roster, standing staff list and roster syncs; and the redemption rows of the
// copied vouchers whose till exists on the target. Never: sales, members, campaigns, voucher misses,
// redemption throttles, analytics facts (the target's `job:rollup.booth` rebuilds them from the spins:
// every inserted spin marks its day through the `spin_insert_marks_dirty_date` trigger).
//
// IDS. Every row keeps its source id. Operator and branch are mapped by the branch code; a station
// by (branch, name); the box by slot; a voucher definition by code (a definition missing on the
// target stops the run, unless --add-missing-definitions inserts it with the source id, its product
// or ticket package mapped by code / name to a live target row, else left empty); an account by its
// phone (an account that is not on the target becomes null, and a roster row whose person cannot be
// mapped is skipped). Ids inside jsonb (the published bundles) must map to themselves, or it stops.
//
// VOUCHER STATES. issued -> issued. A hold (cart on a staging till) is cleared: the voucher arrives
// issued. redeemed -> redeemed with its sale link null (sales are not copied), its till / person /
// branch mapped when they exist on the target, else null. void and expired as they are.
//
// TOP-UP RUNS. Rows missing on the target are inserted. A voucher on the target that is no longer
// `issued`, is held, has a redemption row the target wrote, or was updated on the target after the
// source's last change, is the target's: never touched. A voucher still `issued` on the target that
// became redeemed / void / expired on the source moves to that state. Config rows already on the
// target are left as they are. A second run with the same source writes nothing.
//
// SAFETY, as till-config-copy.mjs: read-only source, a non-local target needs --allow-remote-target,
// same migration count, the branch on both sides, ONE target transaction rolled back without
// --apply. One core.audit_log row per table changed (action `booth_data.copy`, request id
// `tool:booth-data-copy`) with the counts. Never prints a name, phone, email or voucher code.
// Exits 0 done, 1 refused, 2 crashed.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REQUEST_ID = 'tool:booth-data-copy';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const KNOWN = new Set(['source', 'target', 'branch', 'station', 'box', 'apply', 'report', 'allow-remote-target', 'add-missing-definitions']);
const BATCH = 500;

class Stop extends Error {}

function loadPg() {
  for (const anchor of [join(ROOT, 'apps', 'api', 'package.json'), join(ROOT, 'packages', 'db', 'package.json'), join(ROOT, 'package.json')]) {
    try {
      return createRequire(anchor)('pg');
    } catch {
      // try the next place pg may be installed
    }
  }
  throw new Error('the pg driver is not installed next to the api');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) throw new Stop(`unexpected argument: ${a}`);
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

function uuidv7() {
  const b = randomBytes(16);
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i += 1) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const qi = (name) => `"${String(name).replace(/"/g, '""')}"`;
const qt = (t) => t.split('.').map(qi).join('.');

function whereOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Stop('a connection string could not be read (it is not printed)');
  }
  return { host: u.hostname.toLowerCase(), port: u.port || '5432', db: decodeURIComponent(u.pathname.replace(/^\//, '')) };
}

// The tables, in a foreign-key-safe order. `pk`: the conflict key the target already holds a row on.
const TABLES = [
  'promo.voucher_definition', 'booth.booth_layout', 'booth.booth_settings', 'booth.booth_prize', 'booth.booth_config_version',
  'promo.voucher', 'booth.spin', 'booth.voucher_print', 'promo.voucher_redemption',
  'booth.booth_duty_assignment', 'booth.booth_staff_assignment', 'booth.booth_duty_sync', 'core.audit_log (spin staff label)',
];

async function main() {
  const t0 = Date.now();
  const args = parseArgs(process.argv.slice(2));
  for (const key of Object.keys(args)) if (!KNOWN.has(key)) throw new Stop(`unknown option --${key}`);
  for (const key of ['source', 'target', 'branch', 'station', 'box']) if (typeof args[key] !== 'string') throw new Stop(`--${key} is required`);
  const apply = args.apply === true;
  const src = whereOf(args.source);
  const tgt = whereOf(args.target);
  if (src.host === tgt.host && src.port === tgt.port && src.db === tgt.db) throw new Stop('the source and the target are the same database');
  if (!LOCAL_HOSTS.has(tgt.host) && args['allow-remote-target'] !== true) throw new Stop('the target is not on this machine; give --allow-remote-target to write to it');

  const pg = loadPg();
  for (const oid of [1082, 1083, 1114, 1184, 1266]) pg.types.setTypeParser(oid, (v) => v);
  const source = new pg.Client({ connectionString: args.source });
  const target = new pg.Client({ connectionString: args.target });
  await source.connect();
  await target.connect();
  const report = { mode: apply ? 'apply' : 'dry-run', branch: args.branch, station: args.station, box: args.box, at: new Date().toISOString(), tables: [], voucherStates: {}, accounts: {}, notes: [] };
  try {
    await source.query('set default_transaction_read_only = on');
    await source.query('begin isolation level repeatable read read only');
    await target.query('begin');
    const ctx = await precheck(source, target, args);
    Object.assign(ctx, { report, addDefs: args['add-missing-definitions'] === true, idMap: new Map(), lines: new Map(), keptVouchers: new Set(), auditRows: 0 });
    ctx.meta = await readMeta(source, target);
    for (const t of TABLES) {
      const line = { table: t, source: 0, skipped: {}, unchanged: 0, updated: 0, inserted: 0, targetKept: 0 };
      ctx.lines.set(t, line);
      report.tables.push(line);
    }

    const data = await readSource(ctx);
    await mapAccounts(ctx, data);
    await copyDefinitions(ctx, data);
    await copyById(ctx, 'booth.booth_layout', data.layouts);
    await copyByKey(ctx, 'booth.booth_settings', data.settings, ['station_id']);
    await copyById(ctx, 'booth.booth_prize', data.prizes);
    await copyById(ctx, 'booth.booth_config_version', data.versions, { checkBundle: true });
    await copyVouchers(ctx, data);
    await copyById(ctx, 'booth.spin', data.spins);
    await copyById(ctx, 'booth.voucher_print', data.prints);
    await copyById(ctx, 'promo.voucher_redemption', data.redemptions.filter((r) => !ctx.keptVouchers.has(r.voucher_id)));
    await copyById(ctx, 'booth.booth_duty_assignment', data.duty, { personCols: ['account_id'], onConflict: 'on conflict do nothing' });
    await copyByKey(ctx, 'booth.booth_staff_assignment', data.staff, null, { personCols: ['account_id', 'added_by_account_id'] });
    await copyByKey(ctx, 'booth.booth_duty_sync', data.syncs, ['station_id', 'business_date']);
    await copyLabels(ctx, data);
    for (const line of report.tables) {
      if (line.inserted + line.updated === 0) continue;
      await ctx.target.query(
        `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, before, after)
         values ($1, $2, $3, $4, 'booth_data.copy', $5, $6, null, $7)`,
        [uuidv7(), ctx.tgtOp, ctx.tgtBr, REQUEST_ID, line.table, ctx.tgtStation, JSON.stringify({ station: args.station, box: args.box, source: line.source, inserted: line.inserted, updated: line.updated, unchanged: line.unchanged, targetKept: line.targetKept, skipped: line.skipped })],
      );
      ctx.auditRows += 1;
    }
    await target.query(apply ? 'commit' : 'rollback');
    // The spin and voucher triggers that mark a day are deferred to commit: counted after it.
    const dirty = Number((await target.query(
      "select count(*)::int as n from analytics.dirty_date where branch_id = $1 and kind = 'booth'", [ctx.tgtBr],
    )).rows[0].n);
    await source.query('rollback');
    console.log(`${apply ? 'APPLIED' : 'DRY RUN (every statement ran, then rolled back; add --apply)'} for ${args.branch}, booth ${args.station} on box ${args.box} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    console.log('table                               source  skipped                                    unchanged updated inserted target-kept');
    for (const t of report.tables) {
      const skipped = Object.entries(t.skipped).map(([why, n]) => `${n} ${why}`).join(', ') || '0';
      console.log(`${t.table.padEnd(36)}${String(t.source).padStart(6)}  ${skipped.padEnd(42)}${String(t.unchanged).padStart(9)}${String(t.updated).padStart(8)}${String(t.inserted).padStart(9)}${String(t.targetKept).padStart(12)}`);
    }
    console.log(`source voucher states: ${JSON.stringify(report.voucherStates)}`);
    console.log(`accounts referenced ${report.accounts.referenced}, mapped by phone ${report.accounts.mapped}, not on the target ${report.accounts.unmapped}`);
    console.log(`booth days waiting for job:rollup.booth on the target${apply ? '' : ' (before this run; a dry run marks none)'}: ${dirty}`);
    for (const n of report.notes) console.log(`note  ${n}`);
    console.log(`audit rows: ${ctx.auditRows}`);
    report.dirtyBoothDays = dirty;
    if (typeof args.report === 'string') {
      writeFileSync(args.report, `${JSON.stringify(report, null, 2)}\n`);
      console.log(`report written: ${args.report}`);
    }
  } catch (err) {
    await target.query('rollback').catch(() => {});
    await source.query('rollback').catch(() => {});
    throw err;
  } finally {
    await source.end().catch(() => {});
    await target.end().catch(() => {});
  }
}

async function precheck(source, target, args) {
  const count = async (db) => Number((await db.query('select count(*)::int as n from drizzle.__drizzle_migrations')).rows[0].n);
  const [ms, mt] = [await count(source), await count(target)];
  if (ms !== mt) throw new Stop(`the two databases are not at the same migration (source ${ms}, target ${mt})`);
  const side = async (db, name) => {
    const b = (await db.query(
      `select b.id, b.operator_id from core.branch b join core.operator o on o.id = b.operator_id
        where b.code = $1 and b.archived_at is null and o.archived_at is null`,
      [args.branch],
    )).rows;
    if (b.length !== 1) throw new Stop(`${b.length} live branches with the code ${args.branch} on the ${name}`);
    const st = (await db.query(
      `select s.id, s.kind, x.id as box_id, x.slot from core.station s left join core.box x on x.id = s.box_id
        where s.branch_id = $1 and s.name = $2 and s.archived_at is null`,
      [b[0].id, args.station],
    )).rows;
    if (st.length !== 1) {
      throw new Stop(`${st.length} live stations named ${args.station} on the ${name}${name === 'target' && st.length === 0 ? ` (run till-stations-copy.mjs with --boxes "${args.box}" first)` : ''}`);
    }
    if (st[0].kind !== 'booth') throw new Stop(`the station ${args.station} on the ${name} is not a booth`);
    if (st[0].slot !== args.box) throw new Stop(`the station ${args.station} on the ${name} is not on the box ${args.box}`);
    return { br: b[0].id, op: b[0].operator_id, station: st[0].id, box: st[0].box_id };
  };
  const s = await side(source, 'source');
  const t = await side(target, 'target');
  if (s.br === t.br || s.op === t.op) throw new Stop('the source and the target are the same database (same operator and branch ids)');
  return { source, target, srcOp: s.op, srcBr: s.br, srcStation: s.station, srcBox: s.box, tgtOp: t.op, tgtBr: t.br, tgtStation: t.station, tgtBox: t.box };
}

/** Columns and single-column foreign keys of every table copied, from the target; the source must agree. */
async function readMeta(source, target) {
  const names = ['promo.voucher_definition', 'booth.booth_layout', 'booth.booth_settings', 'booth.booth_prize', 'booth.booth_config_version', 'promo.voucher', 'booth.spin', 'booth.voucher_print', 'promo.voucher_redemption', 'booth.booth_duty_assignment', 'booth.booth_staff_assignment', 'booth.booth_duty_sync'];
  const cols = async (db) => {
    const out = new Map();
    for (const r of (await db.query(
      `select table_schema || '.' || table_name as t, column_name as c, data_type as d, is_nullable = 'YES' as n
         from information_schema.columns where table_schema in ('promo','booth') order by ordinal_position`,
    )).rows) {
      if (!names.includes(r.t)) continue;
      if (!out.has(r.t)) out.set(r.t, []);
      out.get(r.t).push({ name: r.c, type: r.d, nullable: r.n });
    }
    return out;
  };
  const [cs, ct] = [await cols(source), await cols(target)];
  const fks = (await target.query(
    `select c.conrelid::regclass::text as t, a.attname as c, c.confrelid::regclass::text as ref, array_length(c.conkey, 1) as n
       from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1] where c.contype = 'f'`,
  )).rows;
  const meta = new Map();
  for (const t of names) {
    const a = ct.get(t);
    const b = cs.get(t);
    if (!a || !b) throw new Stop(`${t} is missing on one side`);
    if (a.map((x) => x.name).sort().join(',') !== b.map((x) => x.name).sort().join(',')) throw new Stop(`${t} has different columns on the two sides`);
    const refs = new Map();
    for (const fk of fks.filter((f) => f.t === t)) {
      if (fk.n !== 1) throw new Stop(`${t} has a multi-column foreign key this tool does not know`);
      refs.set(fk.c, fk.ref);
    }
    meta.set(t, { columns: a, refs, jsonb: new Set(a.filter((x) => x.type === 'jsonb' || x.type === 'json').map((x) => x.name)), nullable: new Set(a.filter((x) => x.nullable).map((x) => x.name)) });
  }
  return meta;
}

async function readSource(ctx) {
  const q = async (sql, params) => (await ctx.source.query(sql, params)).rows;
  const st = ctx.srcStation;
  const spinsAll = await q('select * from booth.spin where station_id = $1 order by occurred_at, id', [st]);
  const spins = [];
  const spinLine = ctx.lines.get('booth.spin');
  for (const s of spinsAll) {
    if (s.box_id !== ctx.srcBox) { spinLine.skipped['another box (test)'] = (spinLine.skipped['another box (test)'] ?? 0) + 1; continue; }
    if (s.simulated) { spinLine.skipped['simulated'] = (spinLine.skipped['simulated'] ?? 0) + 1; continue; }
    spins.push(s);
  }
  const voucherIds = spins.map((s) => s.voucher_id).filter(Boolean);
  const vouchers = await q('select * from promo.voucher where id = any($1::uuid[]) order by issued_at, id', [voucherIds]);
  const prints = await q('select * from booth.voucher_print where voucher_id = any($1::uuid[]) order by queued_at, id', [voucherIds]);
  const redemptions = await q('select * from promo.voucher_redemption where voucher_id = any($1::uuid[]) order by occurred_at, id', [voucherIds]);
  const versions = await q('select * from booth.booth_config_version where station_id = $1 order by version', [st]);
  const prizes = await q('select * from booth.booth_prize where station_id = $1 order by sort_order, id', [st]);
  const settings = await q('select * from booth.booth_settings where station_id = $1', [st]);
  const layoutIds = [...new Set([...versions.map((v) => v.layout_id), ...settings.map((s) => s.layout_id)].filter(Boolean))];
  const layouts = await q('select * from booth.booth_layout where id = any($1::uuid[]) order by id', [layoutIds]);
  const defIds = [...new Set([...vouchers.map((v) => v.voucher_definition_id), ...prizes.map((p) => p.voucher_definition_id)].filter(Boolean))];
  const definitions = await q('select * from promo.voucher_definition where id = any($1::uuid[]) order by code', [defIds]);
  const duty = await q('select * from booth.booth_duty_assignment where station_id = $1 order by business_date, id', [st]);
  const staff = await q('select * from booth.booth_staff_assignment where station_id = $1', [st]);
  const syncs = await q('select * from booth.booth_duty_sync where station_id = $1 order by business_date', [st]);
  // The slip's staff label of each spin, read as booth-attribution.ts reads it (ledger first, then the audit copy).
  // The payroll's booth bonus (payroll-booth-vouchers.ts) reads the same audit snapshot for the day's
  // roster accounts and whether the slip printed the staff: both travel with the label.
  const labels = await q(
    `select s.id, s.received_at, nullif(btrim(left(coalesce(spin_ev.payload ->> 'staffLabel', spin_au.after ->> 'staffLabel'), 500)), '') as label,
            coalesce(spin_au.after -> 'dutyAccountIds', spin_ev.payload -> 'dutyAccountIds') as duty_account_ids,
            coalesce(spin_au.after -> 'dutyStaffPrinted', spin_ev.payload -> 'dutyStaffPrinted') as duty_staff_printed
       from booth.spin s
       left join edge.sync_event spin_ev on spin_ev.event_id = s.source_event_id
       left join lateral (select a.after from core.audit_log a
                           where a.entity_type = 'spin' and a.entity_id = s.id::text and a.action = 'spin.record'
                           order by a.created_at, a.id limit 1) spin_au on true
      where s.id = any($1::uuid[])`,
    [spins.map((s) => s.id)],
  );
  // Every till a copied voucher was redeemed or held at: matched on the target by (branch, name).
  const stationIds = [...new Set([...vouchers.map((v) => v.redeemed_station_id), ...redemptions.map((r) => r.station_id)].filter(Boolean))];
  const srcStations = await q('select id, name, branch_id from core.station where id = any($1::uuid[])', [stationIds]);
  ctx.stationMap = new Map([[ctx.srcStation, ctx.tgtStation]]);
  ctx.boxMap = new Map([[ctx.srcBox, ctx.tgtBox]]);
  for (const s of srcStations) {
    if (s.branch_id !== ctx.srcBr) continue;
    const t = (await ctx.target.query('select id from core.station where branch_id = $1 and name = $2 and archived_at is null', [ctx.tgtBr, s.name])).rows;
    if (t.length === 1) ctx.stationMap.set(s.id, t[0].id);
  }
  const states = {};
  for (const v of vouchers) {
    const k = v.held_sale_id ? `${v.status} (held)` : v.status;
    states[k] = (states[k] ?? 0) + 1;
  }
  ctx.report.voucherStates = states;
  const redeemedAt = {};
  for (const v of vouchers.filter((x) => x.status === 'redeemed')) {
    const name = srcStations.find((s) => s.id === v.redeemed_station_id)?.name ?? '(no till)';
    redeemedAt[name] = (redeemedAt[name] ?? 0) + 1;
  }
  ctx.report.redeemedAtStations = redeemedAt;
  return { spins, vouchers, prints, redemptions, versions, prizes, settings, layouts, definitions, duty, staff, syncs, labels: labels.filter((l) => l.label !== null || l.duty_staff_printed != null || (Array.isArray(l.duty_account_ids) && l.duty_account_ids.length > 0)) };
}

/** Accounts by phone, compared in memory and never printed. */
async function mapAccounts(ctx, data) {
  const ids = new Set();
  const sets = [
    ['promo.voucher', data.vouchers], ['booth.spin', data.spins], ['booth.voucher_print', data.prints], ['promo.voucher_redemption', data.redemptions],
    ['booth.booth_config_version', data.versions], ['booth.booth_prize', data.prizes], ['booth.booth_settings', data.settings], ['booth.booth_layout', data.layouts],
    ['booth.booth_duty_assignment', data.duty], ['booth.booth_staff_assignment', data.staff], ['booth.booth_duty_sync', data.syncs],
  ];
  for (const [t, rows] of sets) {
    const cols = [...ctx.meta.get(t).refs].filter(([, ref]) => ref === 'core.account').map(([c]) => c);
    for (const r of rows) for (const c of cols) if (r[c]) ids.add(r[c]);
  }
  for (const l of data.labels) for (const id of Array.isArray(l.duty_account_ids) ? l.duty_account_ids : []) if (typeof id === 'string' && UUID_RE.test(id)) ids.add(id);
  const srcAcc = (await ctx.source.query('select id, phone from core.account where id = any($1::uuid[])', [[...ids]])).rows;
  const phones = [...new Set(srcAcc.map((a) => a.phone).filter(Boolean))];
  const tgtAcc = (await ctx.target.query('select id, phone from core.account where operator_id = $1 and phone = any($2::text[])', [ctx.tgtOp, phones])).rows;
  const byPhone = new Map(tgtAcc.map((a) => [a.phone, a.id]));
  ctx.accountMap = new Map();
  for (const a of srcAcc) if (a.phone && byPhone.has(a.phone)) ctx.accountMap.set(a.id, byPhone.get(a.phone));
  ctx.report.accounts = { referenced: ids.size, mapped: ctx.accountMap.size, unmapped: ids.size - ctx.accountMap.size };
}

/** A source row with every reference carried to the target; `{ skip }` when a NOT NULL one cannot be. */
function remap(ctx, table, s, opts = {}) {
  const meta = ctx.meta.get(table);
  const r = { ...s };
  for (const [col, ref] of meta.refs) {
    const v = r[col];
    if (v === null || v === undefined) continue;
    const nullable = meta.nullable.has(col);
    let m;
    if (ref === 'core.operator') {
      if (v !== ctx.srcOp) throw new Stop(`${table} ${s.id ?? ''}: ${col} names another operator`);
      m = ctx.tgtOp;
    } else if (ref === 'core.branch') m = v === ctx.srcBr ? ctx.tgtBr : null;
    else if (ref === 'core.account') {
      m = ctx.accountMap.get(v) ?? null;
      if (m === null && (opts.personCols ?? []).includes(col)) return { skip: 'person not on the target' };
    } else if (ref === 'core.station') m = ctx.stationMap.get(v) ?? null;
    else if (ref === 'core.box') m = ctx.boxMap.get(v) ?? null;
    else if (['pos.sale', 'crm.member', 'promo.voucher_campaign'].includes(ref)) m = null;
    else if (ctx.idMap.has(v)) m = ctx.idMap.get(v);
    else throw new Stop(`${table} ${s.id ?? ''}: ${col} names ${v} in ${ref}, which this run has not mapped`);
    if (m === null && !nullable) return { skip: `${ref.replace(/^.*\./, '')} not on the target` };
    r[col] = m;
  }
  return { row: r };
}

/** Insert rows in batches of BATCH through jsonb_populate_recordset; returns how many were written. */
async function insertRows(ctx, table, rows, onConflict = '') {
  if (rows.length === 0) return 0;
  const cols = ctx.meta.get(table).columns.map((c) => c.name);
  let n = 0;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH).map((r) => Object.fromEntries(cols.map((c) => [c, r[c] === undefined ? null : r[c]])));
    const res = await ctx.target.query(
      `insert into ${qt(table)} (${cols.map(qi).join(', ')})
       select ${cols.map(qi).join(', ')} from jsonb_populate_recordset(null::${qt(table)}, $1::jsonb) ${onConflict}`,
      [JSON.stringify(chunk)],
    );
    n += res.rowCount;
  }
  return n;
}

async function existingIds(ctx, table, ids) {
  if (ids.length === 0) return new Set();
  return new Set((await ctx.target.query(`select id from ${qt(table)} where id = any($1::uuid[])`, [ids])).rows.map((r) => r.id));
}

/** Every uuid inside a published bundle must be a row this run copied with its own id. */
function checkBundle(ctx, v, where) {
  if (typeof v === 'string') {
    if (UUID_RE.test(v) && ctx.idMap.has(v) && ctx.idMap.get(v) !== v) throw new Stop(`${where}: its bundle names ${v}, which has another id on the target (the bundle's hash would no longer match)`);
    if (UUID_RE.test(v) && !ctx.idMap.has(v)) ctx.unknownBundleIds.add(v);
  } else if (Array.isArray(v)) v.forEach((x) => checkBundle(ctx, x, where));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { checkBundle(ctx, k, where); checkBundle(ctx, x, where); }
}

/** Rows keyed by their source id: insert what the target lacks, leave the rest. */
async function copyById(ctx, table, srcRows, opts = {}) {
  const line = ctx.lines.get(table);
  line.source = srcRows.length;
  const have = await existingIds(ctx, table, srcRows.map((r) => r.id));
  const out = [];
  if (opts.checkBundle) ctx.unknownBundleIds = new Set();
  for (const s of srcRows) {
    if (have.has(s.id)) { ctx.idMap.set(s.id, s.id); line.unchanged += 1; continue; }
    const m = remap(ctx, table, s, opts);
    if (m.skip) { line.skipped[m.skip] = (line.skipped[m.skip] ?? 0) + 1; continue; }
    if (opts.checkBundle) checkBundle(ctx, m.row.bundle, `booth_config_version ${s.version}`);
    if (table === 'booth.booth_config_version') {
      const clash = (await ctx.target.query('select id from booth.booth_config_version where station_id = $1 and version = $2', [m.row.station_id, s.version])).rows;
      if (clash.length) throw new Stop(`booth_config_version ${s.version}: the target already published its own version ${s.version} for this booth`);
    }
    if (table === 'booth.booth_layout' || table === 'booth.booth_prize') {
      const [col, val, scope] = table === 'booth.booth_layout' ? ['name', s.name, ctx.tgtOp] : ['name_en', s.name_en, ctx.tgtStation];
      const scopeCol = table === 'booth.booth_layout' ? 'operator_id' : 'station_id';
      if (s.archived_at === null) {
        const clash = (await ctx.target.query(`select id from ${qt(table)} where ${scopeCol} = $1 and ${qi(col)} = $2 and archived_at is null`, [scope, val])).rows;
        if (clash.length) throw new Stop(`${table}: a live row with the same name already exists on the target under another id`);
      }
    }
    out.push(m.row);
    ctx.idMap.set(s.id, s.id);
  }
  if (opts.checkBundle && ctx.unknownBundleIds.size) ctx.report.notes.push(`${ctx.unknownBundleIds.size} id(s) inside published bundles name rows this run does not copy (left as published)`);
  // A roster row the target's own sync already wrote for that person and day wins (its unique index).
  const n = await insertRows(ctx, table, out, opts.onConflict ?? '');
  line.inserted += n;
  line.targetKept += out.length - n;
}

/** Rows without an id of their own: insert, and let the target's own row win on its key. */
async function copyByKey(ctx, table, srcRows, _key, opts = {}) {
  const line = ctx.lines.get(table);
  line.source = srcRows.length;
  const out = [];
  for (const s of srcRows) {
    const m = remap(ctx, table, s, opts);
    if (m.skip) { line.skipped[m.skip] = (line.skipped[m.skip] ?? 0) + 1; continue; }
    out.push(m.row);
  }
  const n = await insertRows(ctx, table, out, 'on conflict do nothing');
  line.inserted += n;
  line.unchanged += out.length - n;
}

/** Definitions by code; a missing one stops the run unless --add-missing-definitions. */
async function copyDefinitions(ctx, data) {
  const line = ctx.lines.get('promo.voucher_definition');
  line.source = data.definitions.length;
  const missing = [];
  for (const d of data.definitions) {
    const t = (await ctx.target.query(
      'select id from promo.voucher_definition where operator_id = $1 and code = $2 order by (archived_at is null) desc, created_at limit 1',
      [ctx.tgtOp, d.code],
    )).rows[0];
    if (t) { ctx.idMap.set(d.id, t.id); line.unchanged += 1; } else missing.push(d);
  }
  if (missing.length === 0) return;
  const used = (d) => data.vouchers.filter((v) => v.voucher_definition_id === d.id).length;
  if (!ctx.addDefs) {
    throw new Stop(`voucher definition(s) not on the target: ${missing.map((d) => `${d.code} (${used(d)} vouchers)`).join(', ')}; run till-config-copy.mjs, or give --add-missing-definitions`);
  }
  const rows = [];
  for (const d of missing) {
    const r = { ...d, operator_id: ctx.tgtOp };
    if (d.target != null && UUID_ANY.test(JSON.stringify(d.target))) throw new Stop(`voucher definition ${d.code}: its target names rows by id; copy it with till-config-copy.mjs`);
    for (const [col, ref] of ctx.meta.get('promo.voucher_definition').refs) {
      const v = d[col];
      if (v === null || v === undefined || ref === 'core.operator') continue;
      if (ref === 'core.branch') r[col] = v === ctx.srcBr ? ctx.tgtBr : null;
      else if (ref === 'core.account') r[col] = ctx.accountMap.get(v) ?? null;
      else if (ref === 'pos.product') r[col] = await liveProductOnTarget(ctx, v);
      else if (ref === 'pos.ticket_package') r[col] = await livePackageOnTarget(ctx, v);
      else throw new Stop(`voucher definition ${d.code}: ${col} points at ${ref}, which this tool does not map`);
    }
    const clash = (await ctx.target.query('select 1 from promo.voucher_definition where id = $1', [d.id])).rows.length;
    if (clash) throw new Stop(`voucher definition ${d.code}: its id is used on the target by another code`);
    ctx.report.notes.push(`voucher definition ${d.code} added (${used(d)} vouchers): ${['product_id', 'ticket_package_id'].filter((c) => d[c]).map((c) => `${c} ${r[c] ? 'mapped to a live target row' : 'LEFT EMPTY (no live row on the target)'}`).join(', ') || 'no product or package link'}`);
    rows.push(r);
    ctx.idMap.set(d.id, d.id);
  }
  line.inserted += await insertRows(ctx, 'promo.voucher_definition', rows);
}

async function liveProductOnTarget(ctx, id) {
  const p = (await ctx.source.query('select code, sku, kind, branch_id, name from pos.product where id = $1', [id])).rows[0];
  if (!p) return null;
  const t = p.code
    ? await ctx.target.query('select id from pos.product where operator_id = $1 and code = $2 and archived_at is null', [ctx.tgtOp, p.code])
    : p.sku
      ? await ctx.target.query('select id from pos.product where operator_id = $1 and sku = $2 and archived_at is null', [ctx.tgtOp, p.sku])
      : await ctx.target.query('select id from pos.product where operator_id = $1 and kind = $2 and name = $3 and archived_at is null and (branch_id = $4 or branch_id is null)', [ctx.tgtOp, p.kind, p.name, ctx.tgtBr]);
  return t.rows.length === 1 ? t.rows[0].id : null;
}

async function livePackageOnTarget(ctx, id) {
  const p = (await ctx.source.query('select name from pos.ticket_package where id = $1', [id])).rows[0];
  if (!p) return null;
  const t = await ctx.target.query('select id from pos.ticket_package where branch_id = $1 and name = $2 and archived_at is null', [ctx.tgtBr, p.name]);
  return t.rows.length === 1 ? t.rows[0].id : null;
}

const HOLD_COLS = ['held_sale_id', 'held_station_id', 'held_at', 'held_by_account_id'];
const STATE_COLS = ['status', 'redeemed_at', 'redeemed_by_account_id', 'redeemed_branch_id', 'redeemed_station_id', 'updated_at'];

/** The voucher as it lands: no sale, no member, no campaign, no hold. */
function voucherForTarget(ctx, s) {
  const m = remap(ctx, 'promo.voucher', s);
  if (m.skip) return m;
  const r = m.row;
  r.sale_id = null;
  r.issued_sale_id = null;
  r.member_id = null;
  r.campaign_id = null;
  if (HOLD_COLS.some((c) => s[c] !== null)) for (const c of HOLD_COLS) r[c] = null;
  return { row: r };
}

async function copyVouchers(ctx, data) {
  const table = 'promo.voucher';
  const line = ctx.lines.get(table);
  line.source = data.vouchers.length;
  const ids = data.vouchers.map((v) => v.id);
  // `newer`: the target updated the row after the source's last change (compared in Postgres, to the microsecond).
  const tgt = new Map((await ctx.target.query(
    `select v.id, v.status, v.held_sale_id, v.updated_at > x.u::timestamptz as newer
       from promo.voucher v join jsonb_to_recordset($1::jsonb) as x(id uuid, u text) on x.id = v.id`,
    [JSON.stringify(data.vouchers.map((v) => ({ id: v.id, u: v.updated_at })))],
  )).rows.map((r) => [r.id, r]));
  const srcRedemptionIds = data.redemptions.map((r) => r.id);
  const touchedOnTarget = new Set((await ctx.target.query(
    'select distinct voucher_id from promo.voucher_redemption where voucher_id = any($1::uuid[]) and not (id = any($2::uuid[]))', [ids, srcRedemptionIds],
  )).rows.map((r) => r.voucher_id));
  // A code the target already gives to another voucher stops the run (the codes are not printed).
  const missing = data.vouchers.filter((v) => !tgt.has(v.id));
  const clash = Number((await ctx.target.query(
    'select count(*)::int as n from promo.voucher where operator_id = $1 and code = any($2::text[]) and not (id = any($3::uuid[]))',
    [ctx.tgtOp, missing.map((v) => v.code), missing.map((v) => v.id)],
  )).rows[0].n);
  if (clash) throw new Stop(`${clash} voucher code(s) are already held on the target by other vouchers`);
  let holdsCleared = 0;
  const out = [];
  for (const s of data.vouchers) {
    const t = tgt.get(s.id);
    if (!t) {
      const m = voucherForTarget(ctx, s);
      if (m.skip) { line.skipped[m.skip] = (line.skipped[m.skip] ?? 0) + 1; continue; }
      if (s.held_sale_id !== null) holdsCleared += 1;
      out.push(m.row);
      ctx.idMap.set(s.id, s.id);
      continue;
    }
    ctx.idMap.set(s.id, s.id);
    const targetsOwn = t.status !== 'issued' || t.held_sale_id !== null || touchedOnTarget.has(s.id) || t.newer;
    if (s.status === t.status) { line.unchanged += 1; continue; }
    if (targetsOwn || s.status === 'issued') { line.targetKept += 1; ctx.keptVouchers.add(s.id); continue; }
    // Still issued on the target, used up / voided / expired on the source: it follows the source.
    const m = voucherForTarget(ctx, s);
    if (m.skip) { line.skipped[m.skip] = (line.skipped[m.skip] ?? 0) + 1; continue; }
    const res = await ctx.target.query(
      `update promo.voucher set ${STATE_COLS.map((c, i) => `${qi(c)} = $${i + 1}`).join(', ')}
        where id = $${STATE_COLS.length + 1} and status = 'issued' and held_sale_id is null`,
      [...STATE_COLS.map((c) => m.row[c]), s.id],
    );
    if (res.rowCount === 1) line.updated += 1;
    else line.targetKept += 1;
  }
  if (holdsCleared) ctx.report.notes.push(`${holdsCleared} voucher(s) held on a staging till arrive issued, the hold cleared`);
  line.inserted += await insertRows(ctx, table, out);
}

/** The slip's staff label of each spin, as the `spin.record` audit copy booth-attribution.ts falls back to. */
async function copyLabels(ctx, data) {
  const line = ctx.lines.get('core.audit_log (spin staff label)');
  line.source = data.labels.length;
  const ids = data.labels.map((l) => l.id).filter((id) => ctx.idMap.has(id));
  const have = new Set((await ctx.target.query(
    "select entity_id from core.audit_log where action = 'spin.record' and entity_type = 'spin' and entity_id = any($1::text[])", [ids],
  )).rows.map((r) => r.entity_id));
  const rows = [];
  let dropped = 0;
  for (const l of data.labels) {
    if (!ctx.idMap.has(l.id)) { line.skipped['spin not copied'] = (line.skipped['spin not copied'] ?? 0) + 1; continue; }
    if (have.has(l.id)) { line.unchanged += 1; continue; }
    const after = { staffLabel: l.label, copiedBy: 'booth-data-copy' };
    if (Array.isArray(l.duty_account_ids)) {
      after.dutyAccountIds = l.duty_account_ids.map((id) => ctx.accountMap.get(id) ?? null).filter(Boolean);
      dropped += l.duty_account_ids.length - after.dutyAccountIds.length;
    }
    if (l.duty_staff_printed != null) after.dutyStaffPrinted = l.duty_staff_printed;
    rows.push([uuidv7(), l.id, JSON.stringify(after), l.received_at]);
  }
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const res = await ctx.target.query(
      `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, after, created_at)
       select x.id::uuid, $2::uuid, $3::uuid, $4, 'spin.record', 'spin', x.entity_id, x.after::jsonb, x.created_at::timestamptz
         from jsonb_to_recordset($1::jsonb) as x(id text, entity_id text, after text, created_at text)`,
      [JSON.stringify(chunk.map(([id, entityId, after, createdAt]) => ({ id, entity_id: entityId, after, created_at: createdAt }))), ctx.tgtOp, ctx.tgtBr, REQUEST_ID],
    );
    line.inserted += res.rowCount;
  }
  if (dropped) ctx.report.notes.push(`${dropped} roster account reference(s) inside spin snapshots are not on the target and were left out`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`booth-data-copy: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(err instanceof Stop ? 1 : 2);
  },
);
