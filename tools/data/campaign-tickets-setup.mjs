// SCRUM-1203 — sets up the park's five campaigns as campaign tickets on one branch:
//
//   School Admission Ticket         group sale (children by number, no bands)
//   International Admission Ticket  group sale
//   Emirates Campaign               1 Hour, 2 Hours, Full Day; on sale until --emirates-until
//   Thai Kid Voucher                2 Hours at the Thai rate; the physical voucher is collected
//   Golden Ticket Entry             "Child + Adult" and "Child + Drop-Off", ฿0, Full Day,
//                                   the physical Golden Ticket is collected, free child socks
//
// Runs as a ONE-OFF JOB inside the api service: plain node, reads DATABASE_URL, one transaction,
// closes its connection and exits. Safe to run twice: a ticket is found by its branch and name and
// updated, never duplicated. Nothing is written unless --apply is given (without it the same writes
// run and are rolled back, and the plan is printed).
//
//   node tools/data/campaign-tickets-setup.mjs --branch <branch code> [prices] [--apply]
//
// Prices are in baht, per ticket, the same at every customer rate (the Thai Kid Voucher is priced at
// the Thai rate whatever the order's):
//   --school <baht>  --international <baht>
//   --emirates-1h <baht>  --emirates-2h <baht>  --emirates-full <baht>  [--emirates-until YYYY-MM-DD]
//   --thai-voucher <baht>
// NO PRICE IS EVER MADE UP: a ticket whose price is not given is created SWITCHED OFF (and an
// existing one keeps its prices and its switch). The Golden Ticket entries are ฿0 by definition.
// Switch a ticket on or off, or change its dates, later in Console > Tickets.
//
// The duration of a Full Day (and of the group tickets) is read from the branch's own longest
// regular ticket; the adult rule and the gate access of each campaign ticket from the regular ticket
// of the same length, so the wristbands and the gates behave as for any ticket.
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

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
    if (!a.startsWith('--')) throw new Error(`unexpected argument: ${a}`);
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

const KNOWN = new Set(['branch', 'apply', 'school', 'international', 'emirates-1h', 'emirates-2h', 'emirates-full', 'emirates-until', 'thai-voucher']);

/** Baht as typed → satang, or null when not given. */
function satangOf(args, key) {
  const raw = args[key];
  if (raw === undefined) return null;
  if (raw === true || !/^\d+(\.\d{1,2})?$/.test(String(raw))) throw new Error(`--${key} takes a price in baht, e.g. --${key} 250`);
  return Math.round(Number(raw) * 100);
}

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

const campaignOf = (name, over = {}) => ({
  name,
  mode: 'standard',
  validFrom: null,
  validUntil: null,
  voucherRequired: false,
  fixedTier: null,
  goldenOption: null,
  ...over,
});

async function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const key of Object.keys(args)) if (!KNOWN.has(key)) throw new Error(`unknown option --${key}`);
  if (typeof args.branch !== 'string') throw new Error('--branch <branch code> is required');
  const apply = args.apply === true;
  const emiratesUntil = args['emirates-until'] === undefined ? '2026-12-31' : String(args['emirates-until']);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(emiratesUntil)) throw new Error('--emirates-until takes a day, YYYY-MM-DD');
  const prices = {
    school: satangOf(args, 'school'),
    international: satangOf(args, 'international'),
    emirates1h: satangOf(args, 'emirates-1h'),
    emirates2h: satangOf(args, 'emirates-2h'),
    emiratesFull: satangOf(args, 'emirates-full'),
    thaiVoucher: satangOf(args, 'thai-voucher'),
  };
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  const pg = loadPg();
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query('begin');
    const br = (await client.query(
      'select id, operator_id, name from core.branch where code = $1 and archived_at is null',
      [args.branch],
    )).rows[0];
    if (!br) throw new Error(`no branch with the code ${args.branch}`);
    const tiers = (await client.query(
      'select code from crm.tier where operator_id = $1 and archived_at is null order by sort_order',
      [br.operator_id],
    )).rows.map((r) => r.code);
    if (tiers.length === 0) throw new Error('this operator has no customer rates');
    const regular = (await client.query(
      `select id, name, hours, duration_label, adult_rules, gate_access
         from pos.ticket_package
        where branch_id = $1 and archived_at is null and campaign is null and active
        order by hours desc, created_at`,
      [br.id],
    )).rows;
    const full = regular[0] ?? { hours: 8, duration_label: 'Full Day', adult_rules: null, gate_access: false };
    const sameLength = (hours) => regular.find((r) => r.hours === hours) ?? null;
    const socks = (await client.query(
      `select id from pos.product
        where operator_id = $1 and code = 'AO-SOCKS' and archived_at is null and (branch_id = $2 or branch_id is null)
        order by (branch_id is null)
        limit 1`,
      [br.operator_id, br.id],
    )).rows[0] ?? null;

    const everyRate = (satang) => Object.fromEntries(tiers.map((t) => [t, { weekday: satang, weekend: satang }]));
    const freeAdultEach = Object.fromEntries(tiers.map((t) => [t, { kind: 'free_adults', freeAdults: 1, overflow: 'same_as_kid' }]));
    const freeSocks = socks ? [{ id: 'campaign-golden-socks', kind: 'addon', addOnId: socks.id, quantity: 1, tiers: [] }] : null;
    const like = (hours) => sameLength(hours);

    /** Every ticket this script owns, by its name at the branch. */
    const tickets = [
      { name: 'School Admission Ticket', hours: full.hours, label: full.duration_label, price: prices.school,
        campaign: campaignOf('School Admission Ticket', { mode: 'group' }), adultRules: null, gate: false },
      { name: 'International Admission Ticket', hours: full.hours, label: full.duration_label, price: prices.international,
        campaign: campaignOf('International Admission Ticket', { mode: 'group' }), adultRules: null, gate: false },
      { name: 'Emirates 1 Hour', hours: 1, label: like(1)?.duration_label ?? '1 Hour', price: prices.emirates1h,
        campaign: campaignOf('Emirates Campaign', { validUntil: emiratesUntil }), adultRules: like(1)?.adult_rules ?? null, gate: like(1)?.gate_access ?? false },
      { name: 'Emirates 2 Hours', hours: 2, label: like(2)?.duration_label ?? '2 Hours', price: prices.emirates2h,
        campaign: campaignOf('Emirates Campaign', { validUntil: emiratesUntil }), adultRules: like(2)?.adult_rules ?? null, gate: like(2)?.gate_access ?? false },
      { name: 'Emirates Full Day', hours: full.hours, label: full.duration_label, price: prices.emiratesFull,
        campaign: campaignOf('Emirates Campaign', { validUntil: emiratesUntil }), adultRules: full.adult_rules ?? null, gate: full.gate_access ?? false },
      { name: 'Thai Kid Voucher 2 Hours', hours: 2, label: like(2)?.duration_label ?? '2 Hours', price: prices.thaiVoucher,
        campaign: campaignOf('Thai Kid Voucher', { voucherRequired: true, fixedTier: 'thai' }), adultRules: like(2)?.adult_rules ?? null, gate: like(2)?.gate_access ?? false },
      { name: 'Golden Ticket Child + Adult', hours: full.hours, label: full.duration_label, price: 0,
        campaign: campaignOf('Golden Ticket Entry', { voucherRequired: true, goldenOption: 'child_adult' }),
        adultRules: freeAdultEach, gate: full.gate_access ?? false, freebies: freeSocks },
      { name: 'Golden Ticket Child + Drop-Off', hours: full.hours, label: full.duration_label, price: 0,
        campaign: campaignOf('Golden Ticket Entry', { voucherRequired: true, goldenOption: 'child_dropoff' }),
        adultRules: null, gate: full.gate_access ?? false, freebies: freeSocks },
    ];

    const report = [];
    for (const t of tickets) {
      const found = (await client.query(
        'select * from pos.ticket_package where branch_id = $1 and name = $2 and archived_at is null',
        [br.id, t.name],
      )).rows[0];
      const priced = t.price !== null;
      if (!found) {
        const id = uuidv7();
        const row = {
          prices: priced ? everyRate(t.price) : {},
          adult_rules: t.adultRules,
          freebies: t.freebies ?? null,
          gate_access: t.gate,
          active: priced,
          campaign: t.campaign,
        };
        await client.query(
          `insert into pos.ticket_package
             (id, operator_id, branch_id, name, duration_label, hours, prices, adult_rules, freebies, gate_access, active, campaign)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [id, br.operator_id, br.id, t.name, t.label, t.hours, JSON.stringify(row.prices), JSON.stringify(row.adult_rules),
            JSON.stringify(row.freebies), row.gate_access, row.active, JSON.stringify(row.campaign)],
        );
        await client.query(
          `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, after)
           values ($1, $2, $3, 'campaign-tickets-setup', 'ticket_package.create', 'ticket_package', $4, $5)`,
          [uuidv7(), br.operator_id, br.id, id, JSON.stringify({ name: t.name, hours: t.hours, ...row })],
        );
        report.push(`create  ${t.name}: ${priced ? `฿${t.price / 100}` : 'no price given, SWITCHED OFF'}`);
      } else {
        // An existing ticket keeps its own prices and switch unless a price is given now.
        const prices_ = priced ? everyRate(t.price) : found.prices;
        const active = priced ? true : found.active;
        const freebies = t.freebies !== undefined ? t.freebies : found.freebies;
        await client.query(
          `update pos.ticket_package
              set campaign = $2, prices = $3, active = $4, freebies = $5, updated_at = now()
            where id = $1`,
          [found.id, JSON.stringify(t.campaign), JSON.stringify(prices_), active, JSON.stringify(freebies)],
        );
        await client.query(
          `insert into core.audit_log (id, operator_id, branch_id, request_id, action, entity_type, entity_id, before, after)
           values ($1, $2, $3, 'campaign-tickets-setup', 'ticket_package.update', 'ticket_package', $4, $5, $6)`,
          [uuidv7(), br.operator_id, br.id, found.id,
            JSON.stringify({ campaign: found.campaign, prices: found.prices, active: found.active, freebies: found.freebies }),
            JSON.stringify({ campaign: t.campaign, prices: prices_, active, freebies })],
        );
        report.push(`update  ${t.name}: ${priced ? `฿${t.price / 100}` : `prices kept, ${active ? 'on' : 'off'}`}`);
      }
    }
    if (!socks) report.push('note    no AO-SOCKS product at this branch: the Golden Ticket entries carry no free socks yet');
    await client.query(apply ? 'commit' : 'rollback');
    console.log(`${apply ? 'APPLIED' : 'DRY RUN (nothing written; add --apply)'} at ${br.name}`);
    for (const line of report) console.log(`  ${line}`);
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(`campaign-tickets-setup: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
