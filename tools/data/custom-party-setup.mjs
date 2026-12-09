// SCRUM-1200 — sets up the Custom Party package (CUSTOM_PARTY_CONTRACT.md D1.1, D2.4) in one park
// group of the OTO App: a birthday package template whose prices are set per party at the till.
//
//   Custom Party   pricing_mode 'custom', prices 0, 0 kids / adults / socks included, 3 hours,
//                  no set menu, for any park
//   its add-on lines (not included, quantity 0, billable, no food credit, no voucher):
//     Decoration Classic   decoration   ฿4,000
//     Decoration PRO       decoration   ฿8,900
//     Table Reservation    reservation  ฿3,000
//     Private Zone         reservation  ฿3,000
//     Adult Table          reservation  ฿5,000   "up to 10 adults"
//
// The till offers these lines in the Custom Party's "Build the party" step; every price stays
// editable afterwards in the OTO App's package settings, and a party keeps the price it was booked at.
//
// SAFE TO RUN TWICE. The template is found by its park group, pricing mode 'custom' and name, and
// updated in place; each add-on line is found by its label within the template and updated, never
// duplicated. Nothing else is touched or deleted. It refuses a park group that already has ANOTHER
// active template with pricing mode 'custom' (a till would not know which is the Custom Party).
//
// NOTHING IS WRITTEN UNLESS --apply IS GIVEN. Without it (or with --dry-run) the same writes run in
// one transaction and are rolled back, and the plan is printed.
//
//   node tools/data/custom-party-setup.mjs --database-url <url> --tenant <park group uuid> [--schema otoapp] [--apply]
//
// The database url is never defaulted from the environment, so the script cannot write to a
// database nobody named. Exits 0 when done, 1 when it refused, 2 when it could not start.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadPg() {
  for (const anchor of [
    join(ROOT, 'apps', 'oto-app', 'package.json'),
    join(ROOT, 'apps', 'api', 'package.json'),
    join(ROOT, 'packages', 'db', 'package.json'),
    join(ROOT, 'package.json'),
  ]) {
    try {
      return createRequire(anchor)('pg');
    } catch {
      // try the next place pg may be installed
    }
  }
  throw new Error('the pg driver is not installed next to the app or the api');
}

export const CUSTOM_PARTY_NAME = 'Custom Party';

/** The template's values (D1.1). Money in satang. */
export const CUSTOM_PARTY_TEMPLATE = Object.freeze({
  name: CUSTOM_PARTY_NAME,
  description: 'A party built per booking at the till: admission, programmes, decoration, food and drinks, reservations and shop items at their own prices.',
  pricing_mode: 'custom',
  base_price: 0,
  price_weekday: 0,
  price_weekend: 0,
  kids_included: 0,
  adults_included: 0,
  socks_included: 0,
  hours: 3,
  is_active: true,
});

/** The add-on lines (D2.3, D2.4), in this order. */
export const CUSTOM_PARTY_ADD_ONS = Object.freeze([
  { label: 'Decoration Classic', category: 'decoration', default_unit_price: 400000, description: null },
  { label: 'Decoration PRO', category: 'decoration', default_unit_price: 890000, description: null },
  { label: 'Table Reservation', category: 'reservation', default_unit_price: 300000, description: null },
  { label: 'Private Zone', category: 'reservation', default_unit_price: 300000, description: null },
  { label: 'Adult Table', category: 'reservation', default_unit_price: 500000, description: 'up to 10 adults' },
]);

const ADD_ON_FIXED = Object.freeze({
  included: false,
  qty_default: 0,
  qty_editable: true,
  billable_by_default: true,
  fnb_credit: null,
  prints_voucher: false,
  price_is_from: false,
});

/** argv → { flag: value }; a bare flag is true. */
export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[key] = next;
      i += 1;
    } else {
      out[key] = true;
    }
  }
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IDENT = /^[a-z_][a-z0-9_]*$/;

/** The fields of `want` that `row` holds differently (null and undefined alike). */
function differing(row, want) {
  return Object.keys(want).filter((k) => (row[k] ?? null) !== (want[k] ?? null));
}

/**
 * The set-up on one connection inside an open transaction: the plan, in words, and whether it
 * refused. Exported for the check, which runs it against a scratch database.
 */
export async function setUpCustomParty(client, { tenantId }) {
  const plan = [];
  const { rows: tenants } = await client.query('select id from tenants where id = $1', [tenantId]);
  if (tenants.length === 0) return { refused: `no park group ${tenantId} in this database`, plan };

  const { rows: customs } = await client.query(
    `select id, name, description, pricing_mode, base_price, price_weekday, price_weekend, kids_included,
            adults_included, socks_included, hours, is_active, set_menu_template_id, branch_id
       from birthday_package_templates
      where tenant_id = $1 and pricing_mode = 'custom'
      order by created_at, id`,
    [tenantId],
  );
  const mine = customs.find((t) => t.name.trim() === CUSTOM_PARTY_NAME) ?? null;
  const others = customs.filter((t) => t !== mine && t.is_active);
  if (others.length > 0) {
    return {
      refused: `the park group already has another active package priced per party: ${others.map((t) => `"${t.name}" (${t.id})`).join(', ')}. Switch it off or rename it to "${CUSTOM_PARTY_NAME}" first.`,
      plan,
    };
  }

  let templateId;
  const want = { ...CUSTOM_PARTY_TEMPLATE, set_menu_template_id: null, branch_id: null };
  if (!mine) {
    const { rows } = await client.query(
      `select coalesce(max(sort_order), -1) + 1 as next from birthday_package_templates where tenant_id = $1`,
      [tenantId],
    );
    const made = await client.query(
      `insert into birthday_package_templates
         (tenant_id, name, description, pricing_mode, base_price, price_weekday, price_weekend, kids_included,
          adults_included, socks_included, hours, is_active, sort_order, set_menu_template_id, branch_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, null, null)
       returning id`,
      [
        tenantId,
        want.name,
        want.description,
        want.pricing_mode,
        want.base_price,
        want.price_weekday,
        want.price_weekend,
        want.kids_included,
        want.adults_included,
        want.socks_included,
        want.hours,
        want.is_active,
        rows[0].next,
      ],
    );
    templateId = made.rows[0].id;
    plan.push(`create the package "${CUSTOM_PARTY_NAME}" (${templateId}), last in the settings' order`);
  } else {
    templateId = mine.id;
    // The description is the park's to word; it is written only when the package has none.
    const wantNow = { ...want, description: mine.description ?? want.description };
    const fields = differing(mine, wantNow);
    if (fields.length > 0) {
      await client.query(
        `update birthday_package_templates
            set description = $2, pricing_mode = $3, base_price = $4, price_weekday = $5, price_weekend = $6,
                kids_included = $7, adults_included = $8, socks_included = $9, hours = $10, is_active = $11,
                set_menu_template_id = null, branch_id = null, updated_at = now()
          where id = $1`,
        [
          templateId,
          wantNow.description,
          wantNow.pricing_mode,
          wantNow.base_price,
          wantNow.price_weekday,
          wantNow.price_weekend,
          wantNow.kids_included,
          wantNow.adults_included,
          wantNow.socks_included,
          wantNow.hours,
          wantNow.is_active,
        ],
      );
      plan.push(`update the package "${CUSTOM_PARTY_NAME}" (${templateId}): ${fields.join(', ')}`);
    } else {
      plan.push(`the package "${CUSTOM_PARTY_NAME}" (${templateId}) is as it should be`);
    }
  }

  const { rows: lines } = await client.query(
    `select id, label, category, description, included, qty_default, qty_editable, default_unit_price,
            billable_by_default, fnb_credit, prints_voucher, price_is_from, sort_order
       from package_line_item_templates where package_template_id = $1`,
    [templateId],
  );
  for (const [at, addOn] of CUSTOM_PARTY_ADD_ONS.entries()) {
    const line = { ...addOn, ...ADD_ON_FIXED, sort_order: at };
    const held = lines.find((l) => l.label.trim().toLowerCase() === addOn.label.toLowerCase());
    if (!held) {
      await client.query(
        `insert into package_line_item_templates
           (package_template_id, category, label, description, qty_default, qty_editable, included, default_unit_price,
            billable_by_default, sort_order, fnb_credit, prints_voucher, price_is_from)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          templateId,
          line.category,
          line.label,
          line.description,
          line.qty_default,
          line.qty_editable,
          line.included,
          line.default_unit_price,
          line.billable_by_default,
          line.sort_order,
          line.fnb_credit,
          line.prints_voucher,
          line.price_is_from,
        ],
      );
      plan.push(`add the line "${addOn.label}" (${addOn.category}, ฿${(addOn.default_unit_price / 100).toLocaleString('en')})`);
      continue;
    }
    // A price the park changed in the package settings since is theirs: only a missing one is set.
    const wantHeld = { ...line, label: held.label, default_unit_price: held.default_unit_price ?? line.default_unit_price, description: held.description ?? line.description };
    const fields = differing(held, wantHeld);
    if (fields.length === 0) {
      plan.push(`the line "${addOn.label}" is as it should be`);
      continue;
    }
    await client.query(
      `update package_line_item_templates
          set category = $2, description = $3, qty_default = $4, qty_editable = $5, included = $6, default_unit_price = $7,
              billable_by_default = $8, sort_order = $9, fnb_credit = $10, prints_voucher = $11, price_is_from = $12
        where id = $1`,
      [
        held.id,
        wantHeld.category,
        wantHeld.description,
        wantHeld.qty_default,
        wantHeld.qty_editable,
        wantHeld.included,
        wantHeld.default_unit_price,
        wantHeld.billable_by_default,
        wantHeld.sort_order,
        wantHeld.fnb_credit,
        wantHeld.prints_voucher,
        wantHeld.price_is_from,
      ],
    );
    plan.push(`update the line "${addOn.label}": ${fields.join(', ')}`);
  }
  return { refused: null, plan, templateId };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = typeof args['database-url'] === 'string' ? args['database-url'] : null;
  const tenantId = typeof args.tenant === 'string' ? args.tenant : null;
  const schema = typeof args.schema === 'string' ? args.schema : 'otoapp';
  const apply = args.apply === true && args['dry-run'] !== true;
  if (!url) {
    console.error('custom-party-setup: --database-url <url> is required (it is never read from the environment)');
    process.exit(2);
  }
  if (!tenantId || !UUID.test(tenantId)) {
    console.error('custom-party-setup: --tenant <park group uuid> is required');
    process.exit(2);
  }
  if (!IDENT.test(schema)) {
    console.error('custom-party-setup: --schema must be a plain schema name');
    process.exit(2);
  }
  const pg = loadPg();
  const client = new pg.Client({ connectionString: url, options: `-c search_path=${schema}` });
  await client.connect();
  let code = 0;
  try {
    await client.query('begin');
    const result = await setUpCustomParty(client, { tenantId });
    if (result.refused) {
      await client.query('rollback');
      console.error(`custom-party-setup: refused: ${result.refused}`);
      code = 1;
    } else {
      await client.query(apply ? 'commit' : 'rollback');
      console.log(apply ? 'custom-party-setup: written' : 'custom-party-setup: DRY RUN, nothing was written (add --apply to write)');
      for (const step of result.plan) console.log(`  - ${step}`);
    }
  } catch (error) {
    await client.query('rollback').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
  process.exit(code);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`custom-party-setup: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}
