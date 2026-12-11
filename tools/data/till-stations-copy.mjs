// Copies ONE park's counter set-up for NAMED boxes from one platform database (staging) to another
// (production): the box rows themselves, their live stations, their devices, and the routing between
// them (which printer prints the receipt, the kids' band, the kitchen ticket…), plus the branch's
// party-slip station when it is one of the copied stations. So two Pi tills can be claimed on the
// target without typing every printer in again.
//
//   node tools/data/till-stations-copy.mjs --source <url> --target <url> --branch hkt-central
//        --boxes "till-1,till-2" [--apply] [--report <file.json>] [--allow-remote-target] [--skip-simulated [--card-manual]]
//
// --skip-simulated leaves out every device whose transport is `simulated` (staging's "Card terminal
// (simulated EDC)") and the routing to it: without it a card tender at that counter is answered by the
// simulator (apps/api/src/services/payments/terminal.ts providerFor), with it the counter refuses a card
// tender through the terminal until a real one is routed or its payment_routing says card: 'manual'.
// --card-manual (only with --skip-simulated): every copied till station whose card terminal was that
// simulated device gets payment_routing.card = 'manual', as staging's F&B 1 and F&B 2 already have.
//
// A box arrives UNCLAIMED, exactly as `createBox` leaves one (apps/api/src/services/fleet.ts): status
// `unclaimed`, no secret, no claim code, no sync key, never registered, epoch 1. Its claim code is
// then issued on the target in the Console (POST /boxes/:id/claim-code), and the Pi registers with it.
// NOT copied, ever: station staff, device credentials, box sync keys, display pairings, receipt
// series, booth rows, and every heartbeat / presence / secret column.
//
// Matching, among the target's live rows: a box by (branch, slot); a station by (branch, name), and an
// inserted station's code prefix must be free; a device by (box, kind, label); a routing row by
// (station, role). Matched rows keep their id and have their configuration columns brought to the
// source's; missing rows are inserted with the source id. Nothing is deleted. Every id is remapped,
// including any inside station.capabilities / payment_routing and device.settings; an id that cannot
// be mapped stops the run.
//
// Same refusals as till-config-copy.mjs: read-only source, a non-local target needs
// --allow-remote-target, same migration count, the branch on both sides, no sale on the target
// branch. One target transaction: rolled back without --apply. One core.audit_log row per insert or
// update, request id `tool:till-stations-copy`. Device addresses are printed on the console for the
// person running it and are NEVER written to the --report file. Exits 0 done, 1 refused, 2 crashed.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REQUEST_ID = 'tool:till-stations-copy';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const KNOWN = new Set(['source', 'target', 'branch', 'boxes', 'apply', 'report', 'allow-remote-target', 'skip-simulated', 'card-manual']);
const IPV4_RE = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g;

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

function canon(v) {
  if (v === undefined) return 'null';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

const qi = (name) => `"${String(name).replace(/"/g, '""')}"`;

function whereOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Stop('a connection string could not be read (it is not printed)');
  }
  return { host: u.hostname.toLowerCase(), port: u.port || '5432', db: decodeURIComponent(u.pathname.replace(/^\//, '')) };
}

// --- What is copied ---------------------------------------------------------------------------------
// `copy`: the configuration columns, compared and written. `fresh`: what an inserted row starts with,
// whatever the source row says. Every other column takes its default on insert and is never touched
// on a matched row (status, secrets, claim codes, keys, heartbeats, presence, paper and reachability).

const SPECS = [
  {
    t: 'core.box', entity: 'box', copy: ['name', 'slot', 'hostname', 'role', 'bridge_origin'], refs: {},
    key: (r) => r.slot, jsonb: [],
  },
  {
    t: 'core.device', entity: 'device', refs: { box_id: 'box' }, jsonb: ['settings'],
    copy: ['box_id', 'kind', 'label', 'transport', 'address', 'model', 'protocol', 'serial_number', 'terminal_id', 'merchant_id', 'settings'],
    key: (r) => `${r.box_id}|${r.kind}|${r.label}`,
    skip: (r, ctx) => (ctx.skipSimulated && r.transport === 'simulated' ? 'simulated (--skip-simulated)' : null),
  },
  {
    t: 'core.station', entity: 'station', refs: { box_id: 'box' }, jsonb: ['capabilities', 'payment_routing'],
    copy: ['box_id', 'name', 'kind', 'code_prefix', 'capabilities', 'payment_routing', 'offline_wallet_cap_satang', 'access_scope'],
    fresh: { config_version: 1 }, bumpOnUpdate: 'config_version',
    key: (r) => r.name,
    adjust: (r, s, ctx) => {
      if (ctx.cardManual && r.kind === 'till' && ctx.simulatedCardStations.has(s.id)) {
        r.payment_routing = { ...(r.payment_routing ?? {}), card: 'manual' };
      }
    },
    skip: (r) => (/^zz/i.test(r.name.trim()) ? 'test (ZZ)' : /^native payment/i.test(r.name.trim()) ? 'native payment' : null),
  },
  {
    t: 'core.station_device', entity: 'station_device', refs: { station_id: 'station', device_id: 'device' }, jsonb: [], noArchive: true,
    copy: ['station_id', 'device_id', 'role'], key: (r) => `${r.station_id}|${r.role}`,
  },
];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const key of Object.keys(args)) if (!KNOWN.has(key)) throw new Stop(`unknown option --${key}`);
  for (const key of ['source', 'target', 'branch', 'boxes']) if (typeof args[key] !== 'string') throw new Stop(`--${key} is required`);
  if (args['card-manual'] === true && args['skip-simulated'] !== true) throw new Stop('--card-manual is only for use with --skip-simulated');
  const slots = [...new Set(args.boxes.split(',').map((s) => s.trim()).filter(Boolean))];
  if (slots.length === 0) throw new Stop('--boxes names no box slot');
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
  const report = { mode: apply ? 'apply' : 'dry-run', branch: args.branch, boxes: slots, at: new Date().toISOString(), tables: [], updates: [], inserts: [], targetOnly: [] };
  try {
    await source.query('set default_transaction_read_only = on');
    await source.query('begin isolation level repeatable read read only');
    await target.query('begin');
    const ctx = await precheck(source, target, args.branch);
    Object.assign(ctx, { report, slots, skipSimulated: args['skip-simulated'] === true, cardManual: args['card-manual'] === true, simulatedCardStations: new Set(), idMap: new Map(), skipped: new Map(), srcIds: new Set(), auditRows: 0, jsonbOf: await jsonbColumns(target) });

    for (const spec of SPECS) await copyTable(ctx, spec);
    await partySlipsStation(ctx);
    const view = await describe(ctx);

    await target.query(apply ? 'commit' : 'rollback');
    await source.query('rollback');
    console.log(`${apply ? 'APPLIED' : 'DRY RUN (every statement ran, then rolled back; add --apply)'} for ${args.branch}, boxes ${slots.join(', ')}`);
    console.log('table                 source  skipped                      unchanged updated inserted target-only');
    for (const t of report.tables) {
      const skipped = Object.entries(t.skipped).map(([why, n]) => `${n} ${why}`).join(', ') || '0';
      console.log(`${t.table.padEnd(20)}${String(t.source).padStart(8)}  ${skipped.padEnd(28)}${String(t.unchanged).padStart(9)}${String(t.updated).padStart(8)}${String(t.inserted).padStart(9)}${String(t.targetOnly).padStart(12)}`);
    }
    console.log(`audit rows: ${ctx.auditRows}`);
    console.log('\nON THE TARGET AFTER THIS RUN (addresses shown here only, never written to the report):');
    for (const b of view) {
      console.log(`box ${b.slot} "${b.name}" (${b.role}, ${b.status})`);
      for (const s of b.stations) console.log(`  station "${s.name}" ${s.kind} prefix ${s.prefix ?? '-'} payment routing ${JSON.stringify(s.paymentRouting ?? {})}`);
      for (const d of b.devices) console.log(`  device ${d.kind} "${d.label}" ${d.transport}${d.model ? ` ${d.model}` : ''}${d.address ? ` @ ${d.address}` : ''}`);
      for (const r of b.routing) console.log(`  routing "${r.station}" -> ${r.role} -> "${r.device}"`);
    }
    if (typeof args.report === 'string') {
      // Addresses stripped: the file may be kept, the LAN layout of a park is not for a file.
      report.layout = view.map((b) => ({ ...b, devices: b.devices.map(({ address: _a, ...d }) => d) }));
      // Labels name addresses too ("park network 192.168.88.204"): every IPv4 in the file is masked.
      writeFileSync(args.report, `${JSON.stringify(report, null, 2).replace(IPV4_RE, '<address>')}\n`);
      console.log(`report written (without device addresses): ${args.report}`);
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

async function precheck(source, target, code) {
  const count = async (db) => Number((await db.query('select count(*)::int as n from drizzle.__drizzle_migrations')).rows[0].n);
  const [ms, mt] = [await count(source), await count(target)];
  if (ms !== mt) throw new Stop(`the two databases are not at the same migration (source ${ms}, target ${mt})`);
  const branchOf = async (db, side) => {
    const rows = (await db.query(
      `select b.id, b.operator_id from core.branch b join core.operator o on o.id = b.operator_id
        where b.code = $1 and b.archived_at is null and o.archived_at is null`,
      [code],
    )).rows;
    if (rows.length === 0) throw new Stop(`no live branch with the code ${code} on the ${side}`);
    if (rows.length > 1) throw new Stop(`${rows.length} live branches carry the code ${code} on the ${side}`);
    return rows[0];
  };
  const s = await branchOf(source, 'source');
  const t = await branchOf(target, 'target');
  if (s.id === t.id || s.operator_id === t.operator_id) throw new Stop('the source and the target are the same database (same operator and branch ids)');
  const sales = Number((await target.query('select count(*)::int as n from pos.sale where branch_id = $1', [t.id])).rows[0].n);
  if (sales > 0) throw new Stop(`the target branch has already taken ${sales} sale(s): refusing to change its counter set-up`);
  return { source, target, srcOp: s.operator_id, srcBr: s.id, tgtOp: t.operator_id, tgtBr: t.id };
}

async function jsonbColumns(target) {
  const out = new Map();
  for (const r of (await target.query(
    `select table_schema || '.' || table_name as t, column_name as c from information_schema.columns
      where table_schema = 'core' and table_name in ('box','station','device','station_device') and data_type in ('jsonb','json')`,
  )).rows) {
    if (!out.has(r.t)) out.set(r.t, new Set());
    out.get(r.t).add(r.c);
  }
  return out;
}

/** The source rows in scope, and the target rows they are matched against. */
async function rowsOf(ctx, spec, side) {
  const db = side === 'source' ? ctx.source : ctx.target;
  const br = side === 'source' ? ctx.srcBr : ctx.tgtBr;
  const live = side === 'target' && !spec.noArchive ? ' and archived_at is null' : '';
  if (spec.t === 'core.box') {
    return (await db.query(`select * from core.box where branch_id = $1 and slot = any($2::text[])${live} order by slot`, [br, ctx.slots])).rows;
  }
  // Target side: the whole branch (a station name and a code prefix are unique per branch, not per box).
  const boxIds = side === 'source' ? ctx.sourceBoxIds : null;
  if (spec.t === 'core.station') {
    return side === 'source'
      ? (await db.query('select * from core.station where branch_id = $1 and box_id = any($2::uuid[]) order by name', [br, boxIds])).rows
      : (await db.query(`select * from core.station where branch_id = $1${live}`, [br])).rows;
  }
  if (spec.t === 'core.device') {
    return side === 'source'
      ? (await db.query('select * from core.device where branch_id = $1 and box_id = any($2::uuid[]) order by kind, label', [br, boxIds])).rows
      : (await db.query(`select * from core.device where branch_id = $1${live}`, [br])).rows;
  }
  return side === 'source'
    ? (await db.query('select * from core.station_device where station_id = any($1::uuid[]) order by role', [ctx.sourceStationIds])).rows
    : (await db.query('select sd.* from core.station_device sd join core.station s on s.id = sd.station_id where s.branch_id = $1', [br])).rows;
}

function mapId(ctx, id, where) {
  if (ctx.idMap.has(id)) return ctx.idMap.get(id);
  if (ctx.skipped.has(id)) return null;
  throw new Stop(`${where}: names ${id}, which is not among the rows copied`);
}

/** Any source id inside a jsonb document → the target's; an id nobody can map stops the run. */
function remapJson(ctx, v, where) {
  if (typeof v === 'string') {
    if (!UUID_RE.test(v)) return v;
    if (ctx.idMap.has(v)) return ctx.idMap.get(v);
    throw new Stop(`${where}: carries the id ${v}, which is not among the rows copied`);
  }
  if (Array.isArray(v)) return v.map((x) => remapJson(ctx, x, where));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [remapJson(ctx, k, where), remapJson(ctx, x, where)]));
  return v;
}

async function auditRow(ctx, action, entity, entityId, before, after) {
  await ctx.target.query(
    `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, before, after)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [uuidv7(), ctx.tgtOp, ctx.tgtBr, REQUEST_ID, action, entity, String(entityId), before === null ? null : JSON.stringify(before), JSON.stringify(after)],
  );
  ctx.auditRows += 1;
}

/** In an audit row and the report: everything but a device's LAN address. */
const safe = (obj) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== 'address'));

async function copyTable(ctx, spec) {
  const jsonb = ctx.jsonbOf.get(spec.t) ?? new Set();
  const line = { table: spec.t, source: 0, skipped: {}, unchanged: 0, updated: 0, inserted: 0, targetOnly: 0 };
  ctx.report.tables.push(line);
  const skip = (row, why) => {
    line.skipped[why] = (line.skipped[why] ?? 0) + 1;
    ctx.skipped.set(row.id, why);
  };
  const srcRows = await rowsOf(ctx, spec, 'source');
  line.source = srcRows.length;
  if (spec.t === 'core.box') {
    const found = new Set(srcRows.filter((r) => r.archived_at === null).map((r) => r.slot));
    const missing = ctx.slots.filter((s) => !found.has(s));
    if (missing.length) throw new Stop(`no live box on the source in slot(s) ${missing.join(', ')}`);
  }
  for (const r of srcRows) ctx.srcIds.add(r.id);
  const tgtRows = await rowsOf(ctx, spec, 'target');
  const tgtByKey = new Map();
  for (const t of tgtRows) {
    const k = spec.key(t);
    if (tgtByKey.has(k)) throw new Stop(`${spec.t}: two live target rows share the key ${k}`);
    tgtByKey.set(k, t);
  }
  const matched = new Set();
  const copied = [];

  for (const s of srcRows) {
    if (!spec.noArchive && s.archived_at !== null) { skip(s, 'archived'); continue; }
    const own = spec.skip?.(s, ctx);
    if (own) { skip(s, own); continue; }
    const where = `${spec.t} "${s.name ?? s.label ?? s.slot ?? s.role}"`;
    const r = { ...s, operator_id: ctx.tgtOp };
    if ('branch_id' in r) r.branch_id = ctx.tgtBr;
    let parentSkipped = null;
    for (const col of Object.keys(spec.refs)) {
      if (r[col] === null) continue;
      const m = mapId(ctx, r[col], `${where} ${col}`);
      if (m === null) { parentSkipped = ctx.skipped.get(r[col]); break; }
      r[col] = m;
    }
    if (parentSkipped) { skip(s, 'parent skipped'); continue; }
    for (const col of spec.jsonb) if (r[col] != null) r[col] = remapJson(ctx, r[col], `${where} ${col}`);
    spec.adjust?.(r, s, ctx);

    const k = spec.key(r);
    const t = tgtByKey.get(k) ?? null;
    if (t) {
      matched.add(t);
      ctx.idMap.set(s.id, t.id);
      const changes = {};
      for (const c of spec.copy) if (canon(r[c]) !== canon(t[c])) changes[c] = { from: t[c], to: r[c] };
      copied.push(t.id);
      if (Object.keys(changes).length === 0) { line.unchanged += 1; continue; }
      if (spec.t === 'core.station' && changes.code_prefix && r.code_prefix !== null) await prefixFree(ctx, r.code_prefix, t.id, where);
      const cols = Object.keys(changes);
      const sets = cols.map((c, i) => `${qi(c)} = $${i + 1}`);
      sets.push('updated_at = now()');
      if (spec.bumpOnUpdate) sets.push(`${qi(spec.bumpOnUpdate)} = ${qi(spec.bumpOnUpdate)} + 1`);
      await ctx.target.query(`update ${spec.t} set ${sets.join(', ')} where id = $${cols.length + 1}`,
        [...cols.map((c) => (jsonb.has(c) && r[c] !== null ? JSON.stringify(r[c]) : r[c])), t.id]);
      await auditRow(ctx, `${spec.entity}.update`, spec.entity, t.id,
        safe(Object.fromEntries(cols.map((c) => [c, changes[c].from]))), safe(Object.fromEntries(cols.map((c) => [c, changes[c].to]))));
      line.updated += 1;
      ctx.report.updates.push({ table: spec.t, key: k, columns: cols.filter((c) => c !== 'address').concat(cols.includes('address') ? ['address (not shown)'] : []) });
    } else {
      const clash = (await ctx.target.query(`select 1 from ${spec.t} where id = $1`, [s.id])).rows.length;
      if (clash) throw new Stop(`${where}: its id is already used on the target by a row with another key`);
      if (spec.t === 'core.station' && r.code_prefix !== null) await prefixFree(ctx, r.code_prefix, null, where);
      const values = { id: s.id, operator_id: ctx.tgtOp, ...(spec.t === 'core.station_device' ? {} : { branch_id: ctx.tgtBr }), ...Object.fromEntries(spec.copy.map((c) => [c, r[c]])), ...(spec.fresh ?? {}) };
      if (spec.t === 'core.station_device') delete values.operator_id;
      const cols = Object.keys(values);
      await ctx.target.query(
        `insert into ${spec.t} (${cols.map(qi).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
        cols.map((c) => (jsonb.has(c) && values[c] !== null ? JSON.stringify(values[c]) : values[c])),
      );
      await auditRow(ctx, `${spec.entity}.create`, spec.entity, s.id, null, safe(values));
      ctx.idMap.set(s.id, s.id);
      copied.push(s.id);
      line.inserted += 1;
      ctx.report.inserts.push({ table: spec.t, key: k });
    }
  }
  if (spec.t === 'core.box') ctx.sourceBoxIds = srcRows.filter((r) => ctx.idMap.has(r.id)).map((r) => r.id);
  if (spec.t === 'core.device') {
    for (const r of (await ctx.source.query(
      `select sd.station_id from core.station_device sd join core.device d on d.id = sd.device_id
        where sd.role = 'card_terminal' and d.transport = 'simulated' and d.box_id = any($1::uuid[])`,
      [ctx.sourceBoxIds],
    )).rows) ctx.simulatedCardStations.add(r.station_id);
  }
  if (spec.t === 'core.station') ctx.sourceStationIds = srcRows.filter((r) => ctx.idMap.has(r.id)).map((r) => r.id);
  if (spec.t === 'core.box') ctx.targetBoxIds = copied;
  if (spec.t === 'core.station') ctx.targetStationIds = copied;
  for (const t of tgtRows) {
    if (matched.has(t)) continue;
    // Only the copied boxes' own rows count as "target-only"; the rest of the branch is not this run's.
    const ours = spec.t === 'core.box' || (t.box_id && (ctx.targetBoxIds ?? []).includes(t.box_id))
      || (spec.t === 'core.station_device' && (ctx.targetStationIds ?? []).includes(t.station_id));
    if (!ours) continue;
    line.targetOnly += 1;
    ctx.report.targetOnly.push({ table: spec.t, key: spec.key(t) });
  }
}

/** `station_code_prefix_unique` is per branch: a prefix held by another live station stops the run. */
async function prefixFree(ctx, prefix, selfId, where) {
  const held = (await ctx.target.query(
    'select name from core.station where branch_id = $1 and code_prefix = $2 and archived_at is null and ($3::uuid is null or id <> $3::uuid)',
    [ctx.tgtBr, prefix, selfId],
  )).rows;
  if (held.length) throw new Stop(`${where}: its code prefix ${prefix} is already held on the target by the station "${held[0].name}"`);
}

/** core.branch.party_slips_station_id, when the source's names a station this run copied. */
async function partySlipsStation(ctx) {
  const line = { table: 'core.branch (party slips)', source: 1, skipped: {}, unchanged: 0, updated: 0, inserted: 0, targetOnly: 0 };
  ctx.report.tables.push(line);
  const s = (await ctx.source.query('select party_slips_station_id as id from core.branch where id = $1', [ctx.srcBr])).rows[0].id;
  if (s === null || !ctx.idMap.has(s)) { line.skipped[s === null ? 'not set on source' : 'not a copied station'] = 1; return; }
  const want = ctx.idMap.get(s);
  const have = (await ctx.target.query('select party_slips_station_id as id from core.branch where id = $1', [ctx.tgtBr])).rows[0].id;
  if (have === want) { line.unchanged = 1; return; }
  await ctx.target.query('update core.branch set party_slips_station_id = $1, updated_at = now() where id = $2', [want, ctx.tgtBr]);
  await auditRow(ctx, 'branch.update', 'branch', ctx.tgtBr, { party_slips_station_id: have }, { party_slips_station_id: want });
  line.updated = 1;
}

/** What the copied boxes look like on the target now, for the person running it. */
async function describe(ctx) {
  const out = [];
  for (const b of (await ctx.target.query('select id, slot, name, role, status from core.box where id = any($1::uuid[]) order by slot', [ctx.targetBoxIds ?? []])).rows) {
    const stations = (await ctx.target.query('select id, name, kind, code_prefix, payment_routing from core.station where box_id = $1 and archived_at is null order by name', [b.id])).rows;
    const devices = (await ctx.target.query('select id, kind, label, transport, model, address from core.device where box_id = $1 and archived_at is null order by kind, label', [b.id])).rows;
    const routing = (await ctx.target.query(
      `select s.name as station, sd.role, d.label as device from core.station_device sd
         join core.station s on s.id = sd.station_id join core.device d on d.id = sd.device_id
        where s.box_id = $1 order by s.name, sd.role`,
      [b.id],
    )).rows;
    out.push({
      slot: b.slot, name: b.name, role: b.role, status: b.status,
      stations: stations.map((s) => ({ name: s.name, kind: s.kind, prefix: s.code_prefix, paymentRouting: s.payment_routing })),
      devices: devices.map((d) => ({ kind: d.kind, label: d.label, transport: d.transport, model: d.model, address: d.address })),
      routing,
    });
  }
  return out;
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`till-stations-copy: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(err instanceof Stop ? 1 : 2);
  },
);
