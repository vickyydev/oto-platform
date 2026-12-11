// Copies ONE park's till configuration from one platform database (staging) to another (production):
// the customer rates, tenders, menu, modifiers, stock definitions, ticket packages and their day and
// holiday prices, tax, discounts, voucher types, staff benefit templates, drop-off / nanny / event
// prices, wallet rules, print templates and gate wording, plus the branch's opening hours, trading
// day start and address. Configuration only: no sale, member, party, stock count, device, station,
// account or audit row is read from the source.
//
//   node tools/data/till-config-copy.mjs --source <url> --target <url> --branch hkt-central
//        [--apply] [--report <file.json>] [--allow-remote-target] [--open-tiles pos,console,radar]
//
// --open-tiles opens the named launcher tiles on the target (core.app_registry); without it the
// registry is never touched.
//
// HOW IT MATCHES. Every row is matched on the target by its natural key (a code, a name within the
// branch, the branch itself for a one-per-branch setting; the key of each table is in SPECS below),
// among the target's LIVE rows. A matched row keeps its own id and has the configuration columns
// that differ brought to the source's values. A missing row is inserted with the source row's id.
// A target row the source does not name is left exactly as it is and counted — except an INLINE
// modifier group on a product both sides hold, which is archived with its options (staging is the
// truth for that product; otherwise the item asks two questions). Nothing is ever deleted.
// Every reference is carried through the id map built so far: foreign keys, and the ids inside
// jsonb (ticket freebies, discount / voucher / benefit targets, stock par levels and size groups).
// A reference that cannot be mapped stops the run and names the row.
//
// WHAT IS SKIPPED, AND COUNTED: archived rows, rows whose name or code starts with "ZZ" (any case:
// the test rows), BEO-only products, and the children of a skipped row.
//
// SAFETY. The source is opened read-only. The target must be on 127.0.0.1 / localhost unless
// --allow-remote-target is given. Same migration count on both sides, the branch found on both,
// and no sale on the target branch, or it refuses. Everything on the target is ONE transaction:
// without --apply every statement runs and is then ROLLED BACK; with --apply it commits. Each
// inserted or updated row gets one core.audit_log row (actor none, request id
// `tool:till-config-copy`). A connection string is never printed.
//
// Exits 0 when done, 1 when it refused or stopped on a row, 2 when it crashed.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REQUEST_ID = 'tool:till-config-copy';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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

/** argv → { flag: value }; a bare flag is true. */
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

const KNOWN = new Set(['source', 'target', 'branch', 'apply', 'report', 'allow-remote-target', 'open-tiles']);

/** A UUIDv7, as the platform mints ids (`newId`, @oto/shared). */
function uuidv7() {
  const b = randomBytes(16);
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i += 1) b[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  b[6] = (b[6] & 0x0f) | 0x70;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Order-free JSON, so two jsonb documents with the same content compare equal. */
function canon(v) {
  if (v === undefined) return 'null';
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

const qi = (name) => `"${String(name).replace(/"/g, '""')}"`;
const qt = (t) => t.split('.').map(qi).join('.');

/** Where a URL points, for the same-database refusal and the host rule. Never printed. */
function whereOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new Stop('a connection string could not be read (it is not printed)');
  }
  return { host: u.hostname.toLowerCase(), port: u.port || '5432', db: decodeURIComponent(u.pathname.replace(/^\//, '')) };
}

// --- The tables, in a foreign-key-safe order ------------------------------------------------------
//
// scope: which source rows are this park's (and the operator-wide rows it uses). The same predicate
// with the target's own operator and branch picks the target rows; `match` widens the target side
// where a key is unique per OPERATOR (a product code, a discount code), so a code held by the other
// park is found and refused rather than inserted twice.

const PRODUCTS_IN_SCOPE = 'select id from pos.product where operator_id = $1 and (branch_id = $2 or branch_id is null)';
const SCOPES = {
  op: { sql: 'operator_id = $1', args: (op) => [op] },
  br: { sql: 'branch_id = $1', args: (_op, br) => [br] },
  opbr: { sql: 'operator_id = $1 and (branch_id = $2 or branch_id is null)', args: (op, br) => [op, br] },
  groups: { sql: `operator_id = $1 and (product_id is null or product_id in (${PRODUCTS_IN_SCOPE}))`, args: (op, br) => [op, br] },
  options: {
    sql: `modifier_group_id in (select id from pos.modifier_group where operator_id = $1 and (product_id is null or product_id in (${PRODUCTS_IN_SCOPE})))`,
    args: (op, br) => [op, br],
  },
  links: { sql: `product_id in (${PRODUCTS_IN_SCOPE})`, args: (op, br) => [op, br] },
  units: { sql: 'stock_item_id in (select id from pos.stock_item where branch_id = $1)', args: (_op, br) => [br] },
  saleItems: { sql: `operator_id = $1 and product_id in (${PRODUCTS_IN_SCOPE})`, args: (op, br) => [op, br] },
  benefits: { sql: 'operator_id = $1 and effective_to is null', args: (op) => [op] },
};

const productKey = (r) => (r.code ? `code:${r.code}` : r.sku ? `sku:${r.sku}` : `name:${r.kind}|${r.branch_id ?? '-'}|${r.name}`);
const stockItemKey = (r) => (r.product_id ? `product:${r.product_id}|${r.variant_id ?? ''}` : `name:${r.name}|${r.sku ?? ''}|${r.variant_label ?? ''}`);

const SPECS = [
  { t: 'crm.tier', entity: 'tier', scope: 'op', key: (r) => r.code },
  // `proof_…` and `replay_…` tenders are what the automated payment checks leave on staging.
  {
    t: 'pos.payment_method', entity: 'payment_method', scope: 'op', order: 'sort_order, code', key: (r) => r.code,
    skip: (r) => (/^(proof|replay)_/i.test(r.code) ? 'test (proof/replay)' : null),
  },
  { phase: 'branch' },
  {
    t: 'pos.product_category', entity: 'product_category', scope: 'op', order: '(parent_id is not null), sort_order, name',
    key: (r) => (r.code ? `code:${r.code}` : `name:${r.name}|parent:${r.parent_id ?? '-'}`),
  },
  { t: 'pos.stock_location', entity: 'stock_location', scope: 'br', order: 'name', key: (r) => r.name.toLowerCase() },
  {
    t: 'pos.product', entity: 'product', scope: 'opbr', match: 'op', order: 'kind, code nulls last, name', key: productKey,
    defer: ['stock_item_id'], skip: (r) => (r.beo_only ? 'BEO-only' : null), branchGuard: true,
  },
  {
    t: 'pos.modifier_group', entity: 'modifier_group', scope: 'groups', order: '(product_id is not null), sort_order, name',
    key: (r) => (r.product_id ? `inline:${r.product_id}|${r.name}` : `library:${r.name}`),
    // Staging is the truth for a product it shares with the target: an inline group the target
    // holds on such a product and the source no longer names is archived (with its options), or the
    // item would ask both questions. Library groups and other products' groups are never touched.
    archiveReplacedInline: true,
  },
  {
    t: 'pos.modifier_option', entity: 'modifier_option', scope: 'options', order: 'modifier_group_id, sort_order, name', key: (r) => `${r.modifier_group_id}|${r.name}`,
    // The same rule one level down: inside a group both sides share (an inline group of a matched
    // product, or a matched library group), a live target option the source does not name is archived.
    archiveReplacedOption: true,
  },
  { t: 'pos.product_modifier_group', entity: 'product_modifier_group', pk: ['product_id', 'modifier_group_id'], scope: 'links', key: (r) => `${r.product_id}|${r.modifier_group_id}` },
  { t: 'pos.stock_item', entity: 'stock_item', scope: 'br', order: 'name, variant_label nulls first', key: stockItemKey, json: 'stock' },
  { t: 'pos.stock_unit', entity: 'stock_unit', scope: 'units', key: (r) => `${r.stock_item_id}|${r.code}` },
  { phase: 'productStock' },
  { t: 'pos.ticket_package', entity: 'ticket_package', scope: 'br', order: '(campaign is not null), hours, name', key: (r) => r.name, json: 'freebies' },
  { t: 'pos.branch_holiday', entity: 'branch_holiday', scope: 'br', order: 'starts_on, name', key: (r) => `${r.name}|${r.starts_on}|${r.ends_on}` },
  { t: 'pos.branch_tax_config', entity: 'branch_tax_config', scope: 'br', key: () => 'branch' },
  { t: 'pos.tax_override', entity: 'tax_override', scope: 'br', key: (r) => `${r.category_id ?? '-'}|${r.product_id ?? '-'}` },
  { t: 'pos.discount_definition', entity: 'discount_definition', scope: 'opbr', match: 'op', key: (r) => r.code, json: 'target', branchGuard: true },
  { t: 'promo.voucher_definition', entity: 'voucher_definition', scope: 'op', key: (r) => r.code, json: 'target' },
  { t: 'promo.voucher_product_link', entity: 'voucher_product_link', scope: 'br', key: (r) => r.voucher_definition_id },
  { t: 'promo.voucher_stock_link', entity: 'voucher_stock_link', scope: 'br', key: (r) => r.voucher_definition_id },
  { t: 'promo.voucher_sale_item', entity: 'voucher_sale_item', scope: 'saleItems', key: (r) => r.product_id },
  { t: 'promo.benefit_role_template', entity: 'benefit_role_template', scope: 'benefits', key: (r) => `${r.role}|${r.effective_from}`, json: 'profile' },
  { t: 'pos.supervision_policy', entity: 'supervision_policy', scope: 'br', key: () => 'branch' },
  { t: 'pos.confirmation_item', entity: 'confirmation_item', scope: 'br', order: 'sort_order, code', key: (r) => r.code },
  { t: 'pos.drop_off_pricing', entity: 'drop_off_pricing', scope: 'br', key: () => 'branch' },
  { t: 'pos.event_drop_in_pricing', entity: 'event_drop_in_pricing', pk: ['branch_id'], scope: 'br', key: () => 'branch' },
  { t: 'pos.wallet_policy', entity: 'wallet_policy', scope: 'br', key: () => 'branch' },
  { t: 'pos.print_template', entity: 'print_template', scope: 'br', order: 'type', key: (r) => r.type, versioned: true },
  { t: 'core.gate_message_setting', entity: 'gate_message_setting', scope: 'br', key: () => 'branch' },
  { t: 'core.gate_message_text', entity: 'gate_message_text', scope: 'br', order: 'kind, key, lang', key: (r) => `${r.kind}|${r.key}|${r.lang}` },
];
const COPY_TABLES = new Set(SPECS.filter((s) => s.t).map((s) => s.t));
/** Never compared, never written on a matched row. */
const FRAME_COLUMNS = new Set(['id', 'operator_id', 'branch_id', 'created_at', 'updated_at', 'archived_at']);
/** The columns whose old and new values the report shows (configuration values only). */
const SHOWN = /(price|satang|^name|name_|label|active|category|^code$|^prices$|header_text|footer_text|value_bp)/;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const key of Object.keys(args)) if (!KNOWN.has(key)) throw new Stop(`unknown option --${key}`);
  for (const key of ['source', 'target', 'branch']) if (typeof args[key] !== 'string') throw new Stop(`--${key} is required`);
  const apply = args.apply === true;
  const src = whereOf(args.source);
  const tgt = whereOf(args.target);
  if (src.host === tgt.host && src.port === tgt.port && src.db === tgt.db) throw new Stop('the source and the target are the same database');
  if (!LOCAL_HOSTS.has(tgt.host) && args['allow-remote-target'] !== true) {
    throw new Stop('the target is not on this machine; give --allow-remote-target to write to it');
  }

  const pg = loadPg();
  // Dates, times and timestamps as Postgres prints them: compared and copied as text, never shifted.
  for (const oid of [1082, 1083, 1114, 1184, 1266]) pg.types.setTypeParser(oid, (v) => v);
  const source = new pg.Client({ connectionString: args.source });
  const target = new pg.Client({ connectionString: args.target });
  await source.connect();
  await target.connect();
  const report = { mode: apply ? 'apply' : 'dry-run', branch: args.branch, at: new Date().toISOString(), tables: [], updates: [], inserts: [], targetOnly: [], archived: [], warnings: [], sourceFlags: [] };
  try {
    await source.query('set default_transaction_read_only = on');
    await source.query('begin isolation level repeatable read read only');
    await target.query('begin');
    const ctx = await precheck(source, target, args.branch);
    ctx.report = report;
    ctx.meta = await readMeta(source, target);

    for (const spec of SPECS) {
      if (spec.phase === 'branch') await copyBranch(ctx);
      else if (spec.phase === 'productStock') await linkProductStock(ctx);
      else await copyTable(ctx, spec);
    }
    await checkBarcodes(ctx);
    report.sourceFlags = await sourceFlags(ctx);
    const tiles = typeof args['open-tiles'] === 'string' ? await openTiles(ctx, args['open-tiles']) : null;

    await target.query(apply ? 'commit' : 'rollback');
    await source.query('rollback');
    console.log(`${apply ? 'APPLIED' : 'DRY RUN (every statement ran, then rolled back; add --apply)'} for ${args.branch}`);
    console.log('table                           source  skipped                      unchanged updated inserted target-only archived-on-target');
    for (const t of report.tables) {
      const skipped = Object.entries(t.skipped).map(([why, n]) => `${n} ${why}`).join(', ') || '0';
      console.log(`${t.table.padEnd(32)}${String(t.source).padStart(6)}  ${skipped.padEnd(28)}${String(t.unchanged).padStart(9)}${String(t.updated).padStart(8)}${String(t.inserted).padStart(9)}${String(t.targetOnly).padStart(12)}${String(t.archivedOnTarget ?? 0).padStart(19)}`);
    }
    if (tiles) {
      console.log('launcher tiles (core.app_registry) before -> after:');
      for (const t of tiles) console.log(`  ${t.key.padEnd(8)} ${t.before.padEnd(12)} -> ${t.after}${t.changed ? ` (revision ${t.revision - 1} -> ${t.revision})` : ''}`);
    } else console.log('launcher tiles: not touched (no --open-tiles)');
    console.log(`audit rows: ${ctx.auditRows}`);
    for (const w of report.warnings) console.log(`warning  ${w}`);
    if (report.sourceFlags.length) {
      console.log('feature flags set on the source for this operator / branch (NOT copied):');
      for (const f of report.sourceFlags) console.log(`  ${f.key} (${f.scope}) = ${JSON.stringify(f.value)}, default ${JSON.stringify(f.defaultValue)}`);
    } else console.log('feature flags set on the source for this operator / branch: none');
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

/**
 * --open-tiles pos,console,radar: each named launcher tile goes to `open` the way the production
 * bootstrap's --show-only does (packages/db/scripts/production-bootstrap.ts on lane/golive-2026-11-12):
 * tile_state, revision + 1 and updated_at, guarded on the revision and state read, with an
 * `app_registry.tile_state_set` audit row (operator null, target_app, reason, origin 'script').
 * A tile in maintenance is refused (clear it in the Console first); an open tile is left as it is.
 */
async function openTiles(ctx, list) {
  const keys = [...new Set(list.split(',').map((k) => k.trim()).filter(Boolean))];
  if (keys.length === 0) throw new Stop('--open-tiles names no tile');
  const rows = (await ctx.target.query('select id, key, tile_state, revision from core.app_registry order by sort_order, key')).rows;
  const byKey = new Map(rows.map((r) => [r.key, r]));
  for (const k of keys) {
    if (!byKey.has(k)) throw new Stop(`--open-tiles: no launcher tile ${k} on the target (it has ${rows.map((r) => r.key).join(', ')})`);
    if (byKey.get(k).tile_state === 'maintenance') throw new Stop(`--open-tiles: the ${k} tile is in maintenance; clear it in the Console first`);
  }
  const out = [];
  for (const r of rows) {
    if (!keys.includes(r.key) || r.tile_state === 'open') {
      out.push({ key: r.key, before: r.tile_state, after: r.tile_state, changed: false, revision: r.revision });
      continue;
    }
    const changed = (await ctx.target.query(
      `update core.app_registry set tile_state = 'open', revision = revision + 1, updated_at = now()
        where id = $1 and revision = $2 and tile_state = $3 returning revision`,
      [r.id, r.revision, r.tile_state],
    )).rows;
    if (changed.length !== 1) throw new Stop(`the launcher tile ${r.key} changed while this ran`);
    await ctx.target.query(
      `insert into core.audit_log (id, operator_id, actor_account_id, request_id, action, entity_type, entity_id, before, after, target_app, reason, origin)
       values ($1, null, null, $2, 'app_registry.tile_state_set', 'app_registry', $3, $4, $5, $6, 'live on this deployment', 'script')`,
      [uuidv7(), REQUEST_ID, r.id, JSON.stringify({ tileState: r.tile_state, revision: r.revision }), JSON.stringify({ tileState: 'open', revision: r.revision + 1 }), r.key],
    );
    ctx.auditRows += 1;
    out.push({ key: r.key, before: r.tile_state, after: 'open', changed: true, revision: r.revision + 1 });
  }
  ctx.report.tiles = out;
  return out;
}

/** The refusals, and the operator and branch on each side. */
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
  if (sales > 0) throw new Stop(`the target branch has already taken ${sales} sale(s): refusing to change its configuration`);
  return { source, target, srcOp: s.operator_id, srcBr: s.id, tgtOp: t.operator_id, tgtBr: t.id, idMap: new Map(), skipped: new Map(), srcIds: new Set(), groupMap: new Map(), matchedProducts: new Set(), matchedGroups: new Set(), optionsArchived: 0, auditRows: 0 };
}

/** Columns and foreign keys of every table copied, from both sides; they must agree. */
async function readMeta(source, target) {
  const meta = new Map();
  const cols = async (db) => {
    const out = new Map();
    for (const r of (await db.query(
      `select table_schema || '.' || table_name as t, column_name as c, data_type as d
         from information_schema.columns where table_schema in ('core','crm','pos','promo') order by ordinal_position`,
    )).rows) {
      if (!COPY_TABLES.has(r.t)) continue;
      if (!out.has(r.t)) out.set(r.t, []);
      out.get(r.t).push({ name: r.c, type: r.d });
    }
    return out;
  };
  const [cs, ct] = [await cols(source), await cols(target)];
  const fks = (await target.query(
    `select c.conrelid::regclass::text as t, a.attname as c, c.confrelid::regclass::text as ref, array_length(c.conkey, 1) as n
       from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f'`,
  )).rows;
  for (const t of COPY_TABLES) {
    const a = ct.get(t);
    const b = cs.get(t);
    if (!a || !b) throw new Stop(`${t} is missing on one side`);
    if (canon(a.map((x) => x.name).sort()) !== canon(b.map((x) => x.name).sort())) throw new Stop(`${t} has different columns on the two sides`);
    const refs = new Map();
    for (const fk of fks.filter((f) => f.t === t)) {
      if (fk.n !== 1) throw new Stop(`${t} has a multi-column foreign key this tool does not know`);
      if (!['core.operator', 'core.branch', 'core.account'].includes(fk.ref) && !COPY_TABLES.has(fk.ref)) {
        throw new Stop(`${t}.${fk.c} points at ${fk.ref}, which this tool does not copy`);
      }
      refs.set(fk.c, fk.ref);
    }
    meta.set(t, { columns: a, jsonb: new Set(a.filter((x) => x.type === 'jsonb' || x.type === 'json').map((x) => x.name)), refs, hasArchived: a.some((x) => x.name === 'archived_at'), names: new Set(a.map((x) => x.name)) });
  }
  return meta;
}

function labelOf(r) {
  return r.code ?? r.name ?? r.name_en ?? r.label ?? r.type ?? r.role ?? r.key ?? r.id ?? r.product_id ?? r.branch_id;
}

/** A source id inside a jsonb document → the target's id for that row; anything else stops the run. */
function jmap(ctx, id, where) {
  if (ctx.idMap.has(id)) return ctx.idMap.get(id);
  if (ctx.skipped.has(id)) throw new Stop(`${where}: names ${id}, a row that is not copied (${ctx.skipped.get(id)})`);
  throw new Stop(`${where}: names ${id}, which is not among the rows this park copies`);
}

/** Discount, voucher and benefit targets: every id they can carry, at any depth. */
function remapTargets(ctx, v, where) {
  if (Array.isArray(v)) return v.map((x) => remapTargets(ctx, x, where));
  if (!v || typeof v !== 'object') return v;
  const o = {};
  for (const [k, x] of Object.entries(v)) {
    if ((k === 'menuItemIds' || k === 'categoryIds') && Array.isArray(x)) o[k] = x.map((id) => (UUID_RE.test(String(id)) ? jmap(ctx, id, `${where} ${k}`) : id));
    else if (['category', 'ticketTypeId', 'addOnId', 'productId', 'categoryId', 'ticketPackageId'].includes(k) && typeof x === 'string' && UUID_RE.test(x)) o[k] = jmap(ctx, x, `${where} ${k}`);
    else o[k] = remapTargets(ctx, x, where);
  }
  return o;
}

function remapJson(ctx, spec, r, match, where) {
  if (spec.json === 'freebies' && Array.isArray(r.freebies)) {
    r.freebies = r.freebies.map((f) => (f && typeof f.addOnId === 'string' && UUID_RE.test(f.addOnId) ? { ...f, addOnId: jmap(ctx, f.addOnId, `${where} freebies.addOnId`) } : f));
  }
  if (spec.json === 'target' && r.target != null) r.target = remapTargets(ctx, r.target, `${where} target`);
  if (spec.json === 'profile' && r.profile != null) r.profile = remapTargets(ctx, r.profile, `${where} profile`);
  if (spec.json === 'stock') {
    const par = {};
    for (const [loc, n] of Object.entries(r.par_by_location ?? {})) par[jmap(ctx, loc, `${where} par_by_location`)] = n;
    r.par_by_location = par;
    if (r.payload && typeof r.payload === 'object' && typeof r.payload.groupId === 'string') {
      const g = r.payload.groupId;
      const theirs = match?.payload?.groupId;
      if (theirs && !ctx.groupMap.has(g)) ctx.groupMap.set(g, theirs);
      r.payload = { ...r.payload, groupId: ctx.groupMap.get(g) ?? g };
    }
  }
  // The net under all of the above: a source row id left in any jsonb column of a row whose id
  // differs on the target is an id nobody mapped.
  // A stock size group's `groupId` is a grouping value, not a row (the service mints it, and an old
  // group may carry its first item's id): it goes through `groupMap` above and is not checked here.
  const meta = ctx.meta.get(spec.t);
  for (const col of meta.jsonb) {
    const walk = (v) => {
      if (typeof v === 'string') {
        if (UUID_RE.test(v) && ctx.srcIds.has(v) && ctx.idMap.get(v) !== v) throw new Stop(`${where} ${col}: still names the source row ${v}`);
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) {
          if (spec.json === 'stock' && col === 'payload' && k === 'groupId') continue;
          walk(k);
          walk(x);
        }
      }
    };
    walk(r[col]);
  }
}

function param(meta, col, v) {
  if (v === null || v === undefined) return null;
  return meta.jsonb.has(col) ? JSON.stringify(v) : v;
}

async function auditRow(ctx, action, entity, entityId, before, after) {
  await ctx.target.query(
    `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, before, after)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [uuidv7(), ctx.tgtOp, ctx.tgtBr, REQUEST_ID, action, entity, String(entityId), before === null ? null : JSON.stringify(before), JSON.stringify(after)],
  );
  ctx.auditRows += 1;
}

function shownChanges(changes) {
  const out = {};
  for (const [col, { from, to }] of Object.entries(changes)) out[col] = SHOWN.test(col) ? { old: from, new: to } : 'changed';
  return out;
}

async function copyTable(ctx, spec) {
  const meta = ctx.meta.get(spec.t);
  const pk = spec.pk ?? ['id'];
  const scope = SCOPES[spec.scope];
  const order = spec.order ? ` order by ${spec.order}` : '';
  const line = { table: spec.t, source: 0, skipped: {}, unchanged: 0, updated: 0, inserted: 0, targetOnly: 0, archivedOnTarget: 0 };
  if (spec.t === 'pos.modifier_option') line.archivedOnTarget = ctx.optionsArchived ?? 0;
  ctx.report.tables.push(line);
  const skip = (row, why) => {
    line.skipped[why] = (line.skipped[why] ?? 0) + 1;
    if (pk.length === 1 && row[pk[0]]) ctx.skipped.set(row[pk[0]], why);
  };

  const srcRows = (await ctx.source.query(`select * from ${qt(spec.t)} where ${scope.sql}${order}`, scope.args(ctx.srcOp, ctx.srcBr))).rows;
  line.source = srcRows.length;
  for (const r of srcRows) if (r.id) ctx.srcIds.add(r.id);

  const live = meta.hasArchived ? ' and archived_at is null' : '';
  const matchScope = SCOPES[spec.match ?? spec.scope];
  const tgtRows = (await ctx.target.query(`select * from ${qt(spec.t)} where ${matchScope.sql}${live}`, matchScope.args(ctx.tgtOp, ctx.tgtBr))).rows;
  const tgtByKey = new Map();
  for (const t of tgtRows) {
    const k = spec.key(t);
    if (!tgtByKey.has(k)) tgtByKey.set(k, []);
    tgtByKey.get(k).push(t);
  }
  const matched = new Set();
  const seenSourceKeys = new Map();
  const accountCols = new Set([...meta.refs].filter(([, ref]) => ref === 'core.account').map(([c]) => c));
  const compareCols = meta.columns.map((c) => c.name).filter((c) => !FRAME_COLUMNS.has(c) && !accountCols.has(c) && !pk.includes(c) && !(spec.defer ?? []).includes(c) && !(spec.versioned && c === 'version'));

  for (const s of srcRows) {
    if (meta.hasArchived && s.archived_at !== null) { skip(s, 'archived'); continue; }
    if (['name', 'code', 'label', 'name_en'].some((c) => typeof s[c] === 'string' && /^zz/i.test(s[c].trim()))) { skip(s, 'test (ZZ)'); continue; }
    const own = spec.skip?.(s);
    if (own) { skip(s, own); continue; }

    const where = `${spec.t} "${labelOf(s)}"`;
    const r = { ...s };
    let parentSkipped = null;
    for (const [col, ref] of meta.refs) {
      const v = r[col];
      if (v === null || v === undefined) continue;
      if (ref === 'core.operator') {
        if (v !== ctx.srcOp) throw new Stop(`${where}: belongs to another operator`);
        r[col] = ctx.tgtOp;
      } else if (ref === 'core.branch') {
        if (v !== ctx.srcBr) throw new Stop(`${where}: belongs to another branch`);
        r[col] = ctx.tgtBr;
      } else if (ref === 'core.account') {
        r[col] = null;
      } else if ((spec.defer ?? []).includes(col)) {
        r[col] = null;
      } else if (ctx.idMap.has(v)) {
        r[col] = ctx.idMap.get(v);
      } else if (ctx.skipped.has(v)) {
        parentSkipped = ctx.skipped.get(v);
        break;
      } else {
        throw new Stop(`${where}: ${col} names ${v}, which is not among the rows this park copies`);
      }
    }
    if (parentSkipped) { skip(s, 'parent skipped'); continue; }

    const k = spec.key(r);
    if (seenSourceKeys.has(k)) {
      // Two live source rows with one key: the first decides, the second follows it.
      line.skipped['duplicate key in source'] = (line.skipped['duplicate key in source'] ?? 0) + 1;
      if (s.id) ctx.idMap.set(s.id, seenSourceKeys.get(k));
      continue;
    }
    const candidates = tgtByKey.get(k) ?? [];
    if (candidates.length > 1) throw new Stop(`${where}: ${candidates.length} live target rows share its key ${k}`);
    const t = candidates[0] ?? null;
    remapJson(ctx, spec, r, t, where);

    if (t) {
      if (spec.branchGuard && meta.names.has('branch_id') && t.branch_id !== null && t.branch_id !== ctx.tgtBr) {
        throw new Stop(`${where}: its key ${k} is held on the target by another park's row`);
      }
      if (spec.branchGuard && meta.names.has('branch_id') && (t.branch_id ?? null) !== (r.branch_id ?? null)) {
        ctx.report.warnings.push(`${spec.t} ${k}: ${t.branch_id ? 'this park only' : 'every park'} on the target, ${r.branch_id ? 'this park only' : 'every park'} on the source; left as the target has it`);
      }
      matched.add(t);
      if (spec.t === 'pos.product') ctx.matchedProducts.add(t.id);
      if (spec.t === 'pos.modifier_group') ctx.matchedGroups.add(t.id);
      if (s.id) ctx.idMap.set(s.id, t.id);
      seenSourceKeys.set(k, t.id ?? null);
      const changes = {};
      for (const c of compareCols) if (canon(r[c]) !== canon(t[c])) changes[c] = { from: t[c], to: r[c] };
      if (Object.keys(changes).length === 0) { line.unchanged += 1; continue; }
      const cols = Object.keys(changes);
      const sets = cols.map((c, i) => `${qi(c)} = $${i + 1}`);
      if (meta.names.has('updated_at')) sets.push('updated_at = now()');
      if (spec.versioned) sets.push('version = version + 1');
      const keyArgs = pk.map((c) => t[c]);
      await ctx.target.query(
        `update ${qt(spec.t)} set ${sets.join(', ')} where ${pk.map((c, i) => `${qi(c)} = $${cols.length + i + 1}`).join(' and ')}`,
        [...cols.map((c) => param(meta, c, r[c])), ...keyArgs],
      );
      const entityId = pk.map((c) => t[c]).join(':');
      await auditRow(ctx, `${spec.entity}.update`, spec.entity, entityId,
        Object.fromEntries(cols.map((c) => [c, changes[c].from])), Object.fromEntries(cols.map((c) => [c, changes[c].to])));
      line.updated += 1;
      ctx.report.updates.push({ table: spec.t, key: k, label: labelOf(s), changes: shownChanges(changes) });
    } else {
      if (pk.length === 1 && pk[0] === 'id') {
        const clash = (await ctx.target.query(`select 1 from ${qt(spec.t)} where id = $1`, [r.id])).rows.length;
        if (clash) throw new Stop(`${where}: its id is already used on the target by a row with another key`);
      }
      const cols = meta.columns.map((c) => c.name).filter((c) => !['created_at', 'updated_at', 'archived_at'].includes(c));
      if (spec.versioned) r.version = 1;
      await ctx.target.query(
        `insert into ${qt(spec.t)} (${cols.map(qi).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
        cols.map((c) => param(meta, c, r[c])),
      );
      const entityId = pk.map((c) => r[c]).join(':');
      const after = Object.fromEntries(cols.filter((c) => !accountCols.has(c)).map((c) => [c, r[c]]));
      await auditRow(ctx, `${spec.entity}.create`, spec.entity, entityId, null, after);
      line.inserted += 1;
      if (r.id) ctx.idMap.set(s.id, r.id);
      seenSourceKeys.set(k, r.id ?? null);
      ctx.report.inserts.push({ table: spec.t, key: k, label: labelOf(s) });
    }
  }

  // Target rows nobody named: left alone, counted (and, for a widened match, only this park's) —
  // except a replaced inline modifier group on a product both sides share, which is archived.
  for (const t of tgtRows) {
    if (matched.has(t)) continue;
    if (spec.match && meta.names.has('branch_id') && t.branch_id !== null && t.branch_id !== ctx.tgtBr) continue;
    if (spec.archiveReplacedInline && t.product_id && ctx.matchedProducts.has(t.product_id)) {
      await ctx.target.query('update pos.modifier_group set archived_at = now(), updated_at = now() where id = $1', [t.id]);
      await auditRow(ctx, 'modifier_group.archive', 'modifier_group', t.id, { name: t.name, archived_at: null }, { name: t.name, archived: true, reason: 'replaced on the source' });
      line.archivedOnTarget += 1;
      ctx.report.archived.push({ table: spec.t, key: spec.key(t), label: t.name });
      const options = (await ctx.target.query(
        'update pos.modifier_option set archived_at = now(), updated_at = now() where modifier_group_id = $1 and archived_at is null returning id, name',
        [t.id],
      )).rows;
      for (const o of options) {
        await auditRow(ctx, 'modifier_option.archive', 'modifier_option', o.id, { name: o.name, archived_at: null }, { name: o.name, archived: true, reason: 'its group was replaced on the source' });
        ctx.report.archived.push({ table: 'pos.modifier_option', key: `${t.id}|${o.name}`, label: o.name });
      }
      ctx.optionsArchived += options.length;
      continue;
    }
    if (spec.archiveReplacedOption && ctx.matchedGroups.has(t.modifier_group_id)) {
      await ctx.target.query('update pos.modifier_option set archived_at = now(), updated_at = now() where id = $1', [t.id]);
      await auditRow(ctx, 'modifier_option.archive', 'modifier_option', t.id, { name: t.name, archived_at: null }, { name: t.name, archived: true, reason: 'not on the source in a group both sides share' });
      line.archivedOnTarget += 1;
      ctx.report.archived.push({ table: spec.t, key: spec.key(t), label: t.name });
      continue;
    }
    line.targetOnly += 1;
    ctx.report.targetOnly.push({ table: spec.t, key: spec.key(t), label: labelOf(t) });
  }
}

/** core.branch: opening hours, trading day start and address, and nothing else. */
async function copyBranch(ctx) {
  const cols = ['opening_hours', 'business_day_start', 'address'];
  const line = { table: 'core.branch (3 columns)', source: 1, skipped: {}, unchanged: 0, updated: 0, inserted: 0, targetOnly: 0 };
  ctx.report.tables.push(line);
  const s = (await ctx.source.query(`select ${cols.join(', ')} from core.branch where id = $1`, [ctx.srcBr])).rows[0];
  const t = (await ctx.target.query(`select ${cols.join(', ')} from core.branch where id = $1`, [ctx.tgtBr])).rows[0];
  const changed = cols.filter((c) => canon(s[c]) !== canon(t[c]));
  if (changed.length === 0) { line.unchanged = 1; return; }
  const val = (c, v) => (c === 'opening_hours' && v !== null ? JSON.stringify(v) : v);
  await ctx.target.query(
    `update core.branch set ${changed.map((c, i) => `${c} = $${i + 1}`).join(', ')}, updated_at = now() where id = $${changed.length + 1}`,
    [...changed.map((c) => val(c, s[c])), ctx.tgtBr],
  );
  await auditRow(ctx, 'branch.update', 'branch', ctx.tgtBr, Object.fromEntries(changed.map((c) => [c, t[c]])), Object.fromEntries(changed.map((c) => [c, s[c]])));
  line.updated = 1;
  ctx.report.updates.push({ table: 'core.branch', key: 'branch', label: 'branch', changes: Object.fromEntries(changed.map((c) => [c, { old: t[c], new: s[c] }])) });
}

/** product.stock_item_id, once the stock items exist on the target. */
async function linkProductStock(ctx) {
  const line = { table: 'pos.product.stock_item_id', source: 0, skipped: {}, unchanged: 0, updated: 0, inserted: 0, targetOnly: 0 };
  ctx.report.tables.push(line);
  const rows = (await ctx.source.query(`select id, code, name, stock_item_id from pos.product where ${SCOPES.opbr.sql}`, [ctx.srcOp, ctx.srcBr])).rows;
  for (const p of rows) {
    if (ctx.skipped.has(p.id) || !ctx.idMap.has(p.id)) continue;
    line.source += 1;
    const where = `pos.product "${p.code ?? p.name}" stock_item_id`;
    const want = p.stock_item_id === null ? null : jmap(ctx, p.stock_item_id, where);
    const id = ctx.idMap.get(p.id);
    const have = (await ctx.target.query('select stock_item_id from pos.product where id = $1', [id])).rows[0].stock_item_id;
    if (have === want) { line.unchanged += 1; continue; }
    await ctx.target.query('update pos.product set stock_item_id = $1, updated_at = now() where id = $2', [want, id]);
    await auditRow(ctx, 'product.update', 'product', id, { stock_item_id: have }, { stock_item_id: want });
    line.updated += 1;
    ctx.report.updates.push({ table: 'pos.product', key: `code:${p.code}`, label: p.code ?? p.name, changes: { stock_item_id: 'changed' } });
  }
}

/** A size's barcode names one live item per operator; the database cannot hold that rule. */
async function checkBarcodes(ctx) {
  const dup = (await ctx.target.query(
    `select b from (select jsonb_array_elements(variants) ->> 'barcode' as b from pos.product
                     where operator_id = $1 and archived_at is null) x
      where b is not null group by b having count(*) > 1`,
    [ctx.tgtOp],
  )).rows;
  if (dup.length) throw new Stop(`size barcodes held by two live items on the target: ${dup.map((d) => d.b).join(', ')}`);
}

/** Flags the source has set away from their default for this operator or branch: listed, not copied. */
async function sourceFlags(ctx) {
  return (await ctx.source.query(
    `select key, scope_type, value, default_value from core.feature_flag
      where value <> default_value
        and (scope_type = 'platform'
             or (scope_type = 'operator' and scope_id = $1)
             or (scope_type = 'branch' and scope_id = $2)
             or (scope_type = 'station' and scope_id in (select id from core.station where branch_id = $2)))
      order by key`,
    [ctx.srcOp, ctx.srcBr],
  )).rows.map((f) => ({ key: f.key, scope: f.scope_type, value: f.value, defaultValue: f.default_value }));
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`till-config-copy: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(err instanceof Stop ? 1 : 2);
  },
);
