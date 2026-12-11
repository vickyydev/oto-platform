// Rehearse or install the old Central flyer discounts from a private JSON spec.
// node tools/data/old-voucher-types.mjs --target <connection> --spec <path>
//      [--apply] [--report <counts.json>] [--allow-remote-target]
// Exit 0 on success, 1 on refusal and 2 on an operational error.
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BRANCH = 'hkt-central';
const REFERENCE = 'spin-voucher-100';
const REQUEST_ID = 'tool:old-voucher-types';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const SETTINGS = ['expiry_days', 'offline_policy', 'single_use', 'cost_satang',
  'usage_limit', 'per_customer_limit', 'valid_from', 'valid_until'];

class Refusal extends Error {}

function requireThat(condition, message) {
  if (!condition) throw new Refusal(message);
}

function options() {
  let args;
  try {
    ({ values: args } = parseArgs({ options: {
      target: { type: 'string' }, spec: { type: 'string' }, report: { type: 'string' },
      apply: { type: 'boolean' }, 'allow-remote-target': { type: 'boolean' },
    } }));
  } catch {
    throw new Refusal('Invalid arguments. Supply --target and --spec, optionally --apply, --report and --allow-remote-target.');
  }
  requireThat(args.target && args.spec, 'Both --target and --spec are required.');
  return args;
}

function readSpec(path) {
  const physical = realpathSync(path);
  for (let dir = dirname(physical); ; dir = dirname(dir)) {
    requireThat(!existsSync(join(dir, '.git')), 'The private spec must be outside any Git worktree.');
    if (dirname(dir) === dir) break;
  }
  let spec;
  try {
    spec = JSON.parse(readFileSync(physical, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Refusal('The private spec could not be read as JSON.');
  }
  requireThat(spec?.branch === BRANCH && spec.defaultsFrom === REFERENCE &&
    Number.isSafeInteger(spec.migrationCount) && spec.migrationCount > 0,
  'The spec must identify Central, its booth reference and the rehearsed migration count.');
  requireThat(Array.isArray(spec.promotions) && spec.promotions.length > 0, 'The spec has no promotions.');
  const rows = spec.promotions.map(definition);
  const slugs = new Set(rows.map(row => row.code));
  const codes = new Set(rows.map(row => row.fixed_code));
  requireThat(slugs.size === rows.length && codes.size === rows.length, 'The spec repeats a slug or a fixed code.');
  for (const row of rows) {
    const publicText = [row.code, row.name_en, row.name_th].join(' ').toUpperCase();
    requireThat(![...codes].some(code => publicText.includes(code)), 'A public definition field contains private QR content.');
  }
  return { rows, migrationCount: spec.migrationCount, physical };
}

function definition(p) {
  requireThat(p?.kind === 'discount' && typeof p.slug === 'string' && /^old-[a-z0-9-]{1,59}$/.test(p.slug),
    'Each promotion needs an old-flyer slug and a discount kind.');
  requireThat([p.nameEn, p.nameTh].every(s => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= 120),
    'Each promotion needs English and Thai names of at most 120 characters.');
  requireThat(typeof p.fixedCode === 'string' && /^[0-9A-Z-]{16}$/i.test(p.fixedCode.trim()),
    'Each old flyer needs its original 16-character fixed code.');
  const percent = p.valueType === 'percent';
  requireThat(percent || p.valueType === 'amount', 'The discount must be a percentage or an amount.');
  const value = percent ? p.valueBp : p.valueSatang;
  requireThat(Number.isSafeInteger(value) && value > 0 && value <= (percent ? 10000 : 2147483647) &&
    (percent ? p.valueSatang : p.valueBp) === null, 'Invalid discount value or units.');
  requireThat(['tickets', 'fnb'].includes(p.target?.kind) && Object.keys(p.target).length === 1,
    'The flyer must name one supported scope, admission tickets or restaurant items.');
  requireThat(Array.isArray(p.pages) && p.pages.length > 0 && p.pages.every(n => Number.isInteger(n) && n >= 1 && n <= 10),
    'Every promotion needs its PDF page.');
  // createVoucherDefinition / settlePromoRules store the default ticket scope as SQL NULL.
  return {
    code: p.slug, name_en: p.nameEn.trim(), name_th: p.nameTh.trim(), kind: p.kind,
    value_type: p.valueType, value_satang: p.valueSatang, value_bp: p.valueBp,
    product_id: null, ticket_package_id: null, target: p.target.kind === 'tickets' ? null : p.target,
    usage_limit: p.usageLimit, per_customer_limit: p.perCustomerLimit, valid_from: p.validFrom, valid_until: p.validUntil,
    expiry_days: p.expiryDays, offline_policy: p.offlinePolicy, single_use: p.singleUse, cost_satang: p.costSatang,
    title_en: null, title_th: null, instruction_en: null, instruction_th: null, terms_en: null, terms_th: null,
    active: true, archived_at: null, code_mode: 'fixed', fixed_code: p.fixedCode.trim().toUpperCase(),
    legacy_qr_payload: null, ticket_offer: 'one_plus_one',
  };
}

function checkReportPath(path, specPath) {
  if (!path) return;
  if (!existsSync(path)) {
    realpathSync(dirname(resolve(path)));
    return;
  }
  requireThat(realpathSync(path).toLowerCase() !== specPath.toLowerCase(), 'The count report cannot replace the private spec.');
  let previous;
  try { previous = JSON.parse(readFileSync(path, 'utf8')); } catch { /* unrelated output */ }
  requireThat(previous?.requestId === REQUEST_ID, 'The count report cannot replace an unrelated file.');
}

async function preflight(db, spec) {
  const migrations = await db.query('select count(*)::int as n from drizzle.__drizzle_migrations');
  requireThat(migrations.rows[0].n === spec.migrationCount, 'The target migration count differs from the rehearsed copy.');
  const branches = await db.query(
    `select b.id, b.operator_id from core.branch b join core.operator o on o.id = b.operator_id
     where b.code = $1 and b.archived_at is null and o.archived_at is null for share of b, o`, [BRANCH]);
  requireThat(branches.rowCount === 1, 'Expected one live Central branch and operator.');
  const branch = branches.rows[0];
  // Serialize definition edits and hold new voucher issues until the full collision check and insert finish.
  await db.query('lock table promo.voucher_definition in share row exclusive mode');
  await db.query('lock table promo.voucher in share mode');
  const defaults = await db.query(
    `select ${SETTINGS.join(', ')} from promo.voucher_definition
     where operator_id = $1 and code = $2 and code_mode = 'fixed' and active and archived_at is null`, [branch.operator_id, REFERENCE]);
  requireThat(defaults.rowCount === 1, 'The live booth reference is missing.');
  const slugs = spec.rows.map(row => row.code);
  const codes = spec.rows.map(row => row.fixed_code);
  const issued = await db.query('select 1 from promo.voucher where operator_id = $1 and code = any($2::text[]) limit 1',
    [branch.operator_id, codes]);
  requireThat(!issued.rowCount, 'A flyer code already belongs to an issued voucher.');
  const existing = await db.query(
    `select * from promo.voucher_definition where operator_id = $1
     and (code = any($2::text[]) or (archived_at is null and fixed_code = any($3::text[])))`, [branch.operator_id, slugs, codes]);
  const pending = [];
  for (const row of spec.rows) {
    requireThat(SETTINGS.every(key => row[key] === defaults.rows[0][key]),
      'A promotion setting differs from the booth reference.');
    requireThat(!existing.rows.some(d => d.archived_at === null && d.fixed_code === row.fixed_code && d.code !== row.code),
      'A flyer code already belongs to a different unarchived type.');
    const sameSlug = existing.rows.find(d => d.code === row.code);
    if (sameSlug) {
      requireThat(Object.entries(row).every(([key, value]) => isDeepStrictEqual(sameSlug[key], value)),
        'An existing slug has different values. Nothing was written.');
    } else {
      pending.push(row);
    }
  }
  return { branch, pending };
}

async function insertDefinition(db, branch, row, newId) {
  const id = newId();
  // All column names come from definition() above. All input values are bound parameters.
  const columns = ['id', 'operator_id', ...Object.keys(row)];
  const values = [id, branch.operator_id, ...Object.values(row)];
  const params = values.map((_, i) => `$${i + 1}`);
  const saved = await db.query(
    `insert into promo.voucher_definition (${columns.join(', ')}) values (${params.join(', ')}) returning *`, values);
  // Mirror definitionAudit: field names in the audit JSON are the Drizzle camelCase names.
  const after = {};
  for (const [key, value] of Object.entries(saved.rows[0])) {
    const sensitive = key === 'fixed_code' || key === 'legacy_qr_payload';
    const field = key.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    after[field] = sensitive && value !== null ? '[redacted]' : value;
  }
  await db.query(
    `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, after)
     values ($1, $2, $3, $4, 'voucher_definition.create', 'voucher_definition', $5, $6)`,
    [newId(), branch.operator_id, branch.id, REQUEST_ID, id, JSON.stringify(after)]);
}

async function main() {
  const args = options();
  let url;
  try { url = new URL(args.target); } catch { throw new Refusal('Invalid target connection string.'); }
  requireThat(['postgres:', 'postgresql:'].includes(url.protocol) && url.hostname && url.pathname.length > 1,
    'Supply a PostgreSQL target with an explicit host and database.');
  const { Client, types } = createRequire(join(ROOT, 'apps/api/package.json'))('pg');
  const { uuidv7 } = createRequire(join(ROOT, 'packages/shared/package.json'))('uuidv7');
  const db = new Client({ connectionString: args.target, application_name: REQUEST_ID });
  requireThat(args['allow-remote-target'] || (LOCAL_HOSTS.has(url.hostname.toLowerCase()) &&
    LOCAL_HOSTS.has(db.connectionParameters.host.toLowerCase())), 'A non-local target requires --allow-remote-target.');
  // The service keeps SQL DATE as a string, and timestamp columns as Date.
  types.setTypeParser(1082, value => value);
  const spec = readSpec(args.spec);
  checkReportPath(args.report, spec.physical);
  let counts;
  try {
    await db.connect();
    await db.query('begin');
    await db.query("set local lock_timeout = '5s'");
    const { branch, pending } = await preflight(db, spec);
    for (const row of pending) await insertDefinition(db, branch, row, uuidv7);
    const apply = args.apply === true;
    await db.query(apply ? 'commit' : 'rollback');
    counts = { mode: apply ? 'apply' : 'dry-run', input: spec.rows.length, inserted: pending.length,
      unchanged: spec.rows.length - pending.length, auditRows: pending.length, committed: apply };
  } catch (err) {
    await db.query('rollback').catch(() => {});
    throw err;
  } finally {
    await db.end().catch(() => {});
  }
  console.log(JSON.stringify(counts));
  if (args.report) writeFileSync(args.report, JSON.stringify({ requestId: REQUEST_ID, ...counts }, null, 2) + '\n');
}

main().catch(err => {
  // Driver errors and JSON/parser diagnostics can contain a private value or connection string.
  console.error(err instanceof Refusal ? err.message : 'Operation failed. Check the target, dependencies and file access.');
  process.exitCode = err instanceof Refusal ? 1 : 2;
});
