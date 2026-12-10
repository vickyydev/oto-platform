// SCRUM-1197 — removes the invented records that automated checks left on a database: the sales of
// ONE named till station, the members whose name starts with a test prefix, and party bookings named
// by their references, with everything that hangs off them.
//
// WHAT IT TAKES, AND NOTHING ELSE
//   (a) sales of the one station named by --station whose receipt number is in --receipts
//       (a range "Z718-000013..Z718-000034" and/or a comma list);
//   (b) members whose name starts with --member-prefix and who have no sale at any other station;
//   (c) party bookings named by --bookings (B-1001,B-1002,...) whose host name starts with the prefix
//       and whose park branch is the station's branch.
// Everything is found from those roots by following the database's own foreign keys (read at run
// time), plus the references the schema keeps without one (the party tables' `otoapp_event_id`, the
// slips' `event_id`, a voucher redemption's `sale_id`, a print job's subject, an approval request's
// event). A root whose records reach anything that stays — a sale of another station or outside the
// list, a member or party not taken, a wallet or voucher of someone else, a payment of a sale that
// stays — is REFUSED and listed with the reason; nothing is ever widened to make it fit. A foreign
// key from a table this tool does not know, pointing at a row it would remove, stops the whole run
// (a later migration must never make it delete half of something).
//
// WHAT IT DOES WITH EACH KIND
//   - the roots and every dependant row: HARD-DELETED, children before parents (the order is computed
//     from the foreign keys; a cycle is broken by clearing the nullable column on rows that go anyway);
//   - append-only ledgers among them (voucher redemptions, stock movements, the Inbox's events,
//     occupancy resolutions) and frozen sales: their `*_append_only` / `*_freeze` trigger is disabled
//     for this transaction only, on the tables it removes rows from, and enabled again before it ends;
//   - audit rows (core.audit_log) whose entity is a removed row, the OTO App's activity rows that name
//     a removed party, and stored idempotency responses that name a removed record: deleted, counted;
//   - analytics day summaries: never edited; each affected branch-day is marked for recompute with
//     analytics.mark_dirty_date, the way a refund marks it (kinds sales, plus wallet / booth when
//     wallet entries / vouchers go);
//   - stock: a removed shop sale's stock movement is taken back out of the stock level it moved (only
//     where it recorded no shortfall; otherwise the level is left and listed);
//   - receipt number counters are NOT moved back; the station, the staff accounts, cash movements and
//     a closed day's End of Day record are NOT touched. A drawer's expected cash is computed from the
//     payments on read, so an open day needs nothing; a day already CLOSED stores its totals, so a sale
//     on a closed day is refused unless --keep-closed-day-records says to leave those records as counted.
//   - Inbox: a thread a removed member has on a console or simulator channel (the till's mirrored
//     notices) is deleted with its messages; a thread on a real channel is left and listed.
//
// SAFE TO RUN TWICE: a second run finds nothing left and changes nothing.
// NOTHING IS WRITTEN UNLESS --apply IS GIVEN. Without it (or with --dry-run) the same writes run in
// one transaction and are rolled back, and the plan is printed.
//
//   node tools/data/staging-test-cleanup.mjs --database-url <url> --station "<station name>" --branch <code> \
//     --receipts Z718-000013..Z718-000034 --member-prefix "ZZ TEST" --bookings B-1001,B-1002 \
//     [--schema-app otoapp] [--keep-closed-day-records] [--apply]
//
// The database url is never defaulted from the environment, so the script cannot write to a
// database nobody named. Exits 0 when done, 1 when it refused to run at all, 2 when it could not start.
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadPg() {
  for (const anchor of [
    join(ROOT, 'apps', 'api', 'package.json'),
    join(ROOT, 'apps', 'oto-app', 'package.json'),
    join(ROOT, 'packages', 'db', 'package.json'),
    join(ROOT, 'package.json'),
  ]) {
    try {
      return createRequire(anchor)('pg');
    } catch {
      // try the next place pg may be installed
    }
  }
  throw new Error('the pg driver is not installed next to the api or the app');
}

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

/** "Z718-000013..Z718-000016,Z718-000020" → the receipt numbers, in order. Throws on a malformed part. */
export function parseReceipts(spec) {
  const out = [];
  for (const raw of String(spec).split(',')) {
    const part = raw.trim();
    if (!part) continue;
    const range = part.split('..');
    if (range.length === 1) {
      out.push(part);
      continue;
    }
    const [from, to] = range.map((s) => s.trim());
    const a = /^(.*?)(\d+)$/.exec(from);
    const b = /^(.*?)(\d+)$/.exec(to);
    if (range.length !== 2 || !a || !b || a[1] !== b[1] || a[2].length !== b[2].length) {
      throw new Error(`"${part}" is not a range of one prefix and equal-width numbers`);
    }
    const lo = Number(a[2]);
    const hi = Number(b[2]);
    if (hi < lo || hi - lo > 5000) throw new Error(`"${part}" runs backwards or is longer than 5000`);
    for (let n = lo; n <= hi; n += 1) out.push(`${a[1]}${String(n).padStart(a[2].length, '0')}`);
  }
  return [...new Set(out)];
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const APP = 'otoapp';

/**
 * Every table this tool may delete from. A foreign key from any other table pointing at a row it
 * would delete stops the run. `otoapp.` stands for --schema-app.
 */
export const KNOWN_TABLES = Object.freeze([
  // sales and their dependants
  'pos.sale', 'pos.sale_line', 'pos.sale_discount', 'pos.sale_hold', 'pos.sale_tier_claim', 'pos.sale_addition',
  'pos.sale_extension', 'pos.sale_extension_band', 'pos.sale_supervision_addition', 'pos.payment_attempt',
  'pos.payment_notification', 'pos.settlement_line', 'pos.refund', 'pos.band', 'pos.band_event', 'pos.food_pickup',
  'pos.prep_slip_print', 'pos.kiosk_session', 'pos.stock_attention', 'pos.stock_movement', 'pos.wallet', 'pos.wallet_key',
  'pos.wallet_entry', 'promo.voucher', 'promo.voucher_redemption', 'promo.benefit_application', 'booth.spin',
  'booth.voucher_print', 'pos.occupancy_resolution', 'edge.print_job',
  // check-in and visits
  'pos.checkin', 'pos.release', 'pos.supervision_waiver', 'crm.registration', 'crm.guardian', 'crm.visit', 'crm.visit_child',
  'pos.event_attendee_link', 'pos.event_pass_hold', 'pos.event_checkin', 'pos.booking', 'pos.attendee', 'pos.booking_redemption',
  'pos.prebooking_deposit_request',
  // members
  'crm.member', 'crm.child', 'crm.member_alias', 'crm.member_tier_verification', 'crm.family', 'crm.family_guardian',
  // parties on the platform
  'pos.party_charge', 'pos.party_payment', 'pos.party_settlement', 'pos.party_additional_bill', 'pos.party_deposit_request',
  'pos.party_edit', 'pos.party_guest_sale', 'pos.party_booking_link', 'pos.party_slip_baseline', 'pos.party_slip_print',
  // parties in the OTO App
  'otoapp.core_events', 'otoapp.beo_bar_plans', 'otoapp.beo_entertainment_assignments', 'otoapp.beo_entertainment_items',
  'otoapp.beo_entertainment_selections', 'otoapp.beo_event_billing', 'otoapp.beo_kitchen_plans', 'otoapp.beo_package_snapshots',
  'otoapp.beo_package_snapshot_items', 'otoapp.beo_party_host_assignments', 'otoapp.beo_set_menu_selections',
  'otoapp.beo_setup_items', 'otoapp.beo_setup_plans', 'otoapp.beo_timeline_items', 'otoapp.beo_timeline_step_words',
  'otoapp.beo_assignment_targets', 'otoapp.camp_family_challenges', 'otoapp.camp_registrations', 'otoapp.camp_attendance',
  'otoapp.event_attendee_checkins', 'otoapp.event_attendees', 'otoapp.event_line_items', 'otoapp.guest_invite_tokens',
  'otoapp.invitation_designs', 'otoapp.parent_message_logs', 'otoapp.parent_portal_tokens', 'otoapp.rsvp_entries',
  'otoapp.studio_event_bookings', 'otoapp.studio_event_details', 'otoapp.studio_event_form_schema',
  'otoapp.studio_event_info_blocks', 'otoapp.studio_event_tasks', 'otoapp.tasks', 'otoapp.task_activities',
  'otoapp.task_assignments', 'otoapp.task_attachments', 'otoapp.task_checklist_items', 'otoapp.task_comments',
  'otoapp.task_completions', 'otoapp.task_questions', 'otoapp.approval_requests', 'otoapp.notifications',
  // the Inbox's mirrored threads
  'inbox.contact', 'inbox.conversation', 'inbox.message', 'inbox.event', 'inbox.ai_turn', 'inbox.assignment',
  'inbox.assignment_notice', 'inbox.conversation_open_question', 'inbox.conversation_tag', 'inbox.handover_notification',
  'inbox.note', 'inbox.participant',
]);

/** References the schema keeps without a foreign key, followed like one (child.col → parent.pcol). */
export const SOFT_EDGES = Object.freeze([
  ...[
    'pos.party_charge', 'pos.party_payment', 'pos.party_settlement', 'pos.party_additional_bill', 'pos.party_deposit_request',
    'pos.party_edit', 'pos.party_guest_sale', 'pos.party_booking_link', 'pos.event_attendee_link', 'pos.event_pass_hold',
    'pos.event_checkin',
  ].map((child) => ({ child, col: 'otoapp_event_id', parent: 'otoapp.core_events', pcol: 'id' })),
  ...['pos.party_slip_baseline', 'pos.party_slip_print', 'pos.prep_slip_print'].map((child) => ({ child, col: 'event_id', parent: 'otoapp.core_events', pcol: 'id' })),
  { child: 'promo.voucher_redemption', col: 'sale_id', parent: 'pos.sale', pcol: 'id' },
  { child: 'otoapp.approval_requests', col: 'used_by_event_id', parent: 'otoapp.core_events', pcol: 'id' },
  { child: 'otoapp.approval_requests', col: 'subject_id', parent: 'otoapp.core_events', pcol: 'id' },
  { child: 'otoapp.notifications', col: 'reference_id', parent: 'otoapp.core_events', pcol: 'id' },
  { child: 'otoapp.notifications', col: 'reference_id', parent: 'otoapp.approval_requests', pcol: 'id' },
]);

/**
 * Parents a removed row owns (child.col → parent.pcol, only where `when` holds): a party's deposit is
 * a payment attempt of no sale, held by the party's own rows, so it goes with the party.
 */
export const OWNED_PARENTS = Object.freeze([
  { child: 'pos.party_payment', col: 'payment_attempt_id', parent: 'pos.payment_attempt', pcol: 'id', when: 'p.sale_id is null' },
  { child: 'pos.party_deposit_request', col: 'payment_attempt_id', parent: 'pos.payment_attempt', pcol: 'id', when: 'p.sale_id is null' },
  { child: 'pos.party_settlement', col: 'deposit_attempt_id', parent: 'pos.payment_attempt', pcol: 'id', when: 'p.sale_id is null' },
  // A wallet of no member is its bands' (a walk-in's food credit): it goes with the sale that made it.
  // Its other entries come with it, and a sale of theirs that stays refuses the whole.
  { child: 'pos.wallet_entry', col: 'wallet_id', parent: 'pos.wallet', pcol: 'id', when: 'p.member_id is null' },
  // A walk-in's visit and a stay's registration (the drop-off form) belong to no member: they go with
  // the sale or check-in that made them, and any other sale or check-in of theirs refuses the whole.
  { child: 'pos.sale', col: 'visit_id', parent: 'crm.visit', pcol: 'id', when: 'p.member_id is null' },
  { child: 'pos.checkin', col: 'visit_id', parent: 'crm.visit', pcol: 'id', when: 'p.member_id is null' },
  { child: 'pos.checkin', col: 'registration_id', parent: 'crm.registration', pcol: 'id', when: 'p.member_id is null' },
]);

/** References that are never followed: a root they name is refused, so nothing that stays dangles. */
export const CHECK_ONLY_EDGES = Object.freeze([
  { child: 'promo.voucher', col: 'held_sale_id', parent: 'pos.sale', pcol: 'id', why: 'a voucher held by it' },
  { child: 'promo.benefit_application', col: 'reversed_by_refund_id', parent: 'pos.refund', pcol: 'id', why: 'a benefit reversed by its refund' },
  { child: 'otoapp.payroll_booth_bonuses', col: 'sale_id', parent: 'pos.sale', pcol: 'id', why: 'a payroll booth bonus counted from it' },
  { child: 'edge.box_overlay', col: 'member_id', parent: 'crm.member', pcol: 'id', why: "a counter box's copy of it" },
]);

/** A root's records may reach a row of these tables only when that row is itself a root taken. */
const ANCHORS = ['pos.sale', 'crm.member', 'otoapp.core_events'];
/** A removed row may point at a row of these tables only when that row is removed too. */
const GUARDED = ['pos.sale', 'pos.payment_attempt', 'pos.refund', 'pos.wallet', 'promo.voucher', 'otoapp.core_events'];

class Refusal extends Error {}

const qi = (t) => t.split('.').map((p) => `"${p.replace(/"/g, '""')}"`).join('.');

async function loadGraph(client, schemaApp) {
  const real = (t) => (t.startsWith(`${APP}.`) ? `${schemaApp}.${t.slice(APP.length + 1)}` : t);
  const { rows: fks } = await client.query(`
    select cn.nspname || '.' || cc.relname as child, pn.nspname || '.' || pc.relname as parent,
           array(select a.attname::text from unnest(con.conkey::int2[]) with ordinality k(n, o)
                   join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as cols,
           array(select a.attname::text from unnest(con.confkey::int2[]) with ordinality k(n, o)
                   join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.o) as pcols,
           array(select a.attnotnull from unnest(con.conkey::int2[]) with ordinality k(n, o)
                   join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.o) as notnull
      from pg_constraint con
      join pg_class cc on cc.oid = con.conrelid join pg_namespace cn on cn.oid = cc.relnamespace
      join pg_class pc on pc.oid = con.confrelid join pg_namespace pn on pn.oid = pc.relnamespace
     where con.contype = 'f'`);
  const { rows: pks } = await client.query(`
    select n.nspname || '.' || c.relname as t,
           array(select a.attname::text from unnest(i.indkey::int2[]) with ordinality k(n, o)
                   join pg_attribute a on a.attrelid = c.oid and a.attnum = k.n order by k.o) as cols
      from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
     where i.indisprimary`);
  const { rows: tables } = await client.query(`
    select table_schema || '.' || table_name as t from information_schema.tables where table_type = 'BASE TABLE'`);
  const exists = new Set(tables.map((r) => r.t));
  const pk = new Map(pks.map((r) => [r.t, r.cols]));
  const edges = fks.map((f) => ({ child: f.child, parent: f.parent, cols: f.cols, pcols: f.pcols, notnull: f.notnull, soft: false }));
  for (const s of SOFT_EDGES) {
    const e = { child: real(s.child), parent: real(s.parent), cols: [s.col], pcols: [s.pcol], notnull: [false], soft: true };
    if (exists.has(e.child) && exists.has(e.parent)) edges.push(e);
  }
  const checks = CHECK_ONLY_EDGES.map((s) => ({ ...s, child: real(s.child), parent: real(s.parent) })).filter((s) => exists.has(s.child) && exists.has(s.parent));
  const byParent = new Map();
  for (const e of edges) {
    if (!byParent.has(e.parent)) byParent.set(e.parent, []);
    byParent.get(e.parent).push(e);
  }
  return {
    real,
    exists,
    pk,
    edges,
    byParent,
    checks,
    known: new Set(KNOWN_TABLES.map(real)),
    anchors: ANCHORS.map(real),
    guarded: new Set(GUARDED.map(real)),
  };
}

/** The text key of a row of `table`, as an SQL expression over alias `a`. */
function keyExpr(graph, table, a) {
  const cols = graph.pk.get(table);
  if (!cols || cols.length === 0) throw new Refusal(`${table} has no primary key; the tool cannot name its rows`);
  return cols.length === 1 ? `${a}."${cols[0]}"::text` : `row(${cols.map((c) => `${a}."${c}"`).join(', ')})::text`;
}

/** The referenced columns as a select list (a row constructor would be one column). */
function selectList(edge, alias, cols) {
  return edge.soft ? `${alias}."${cols[0]}"::text` : cols.map((c) => `${alias}."${c}"`).join(', ');
}

function refExpr(edge, alias, cols) {
  return edge.soft ? `${alias}."${cols[0]}"::text` : cols.length === 1 ? `${alias}."${cols[0]}"` : `(${cols.map((c) => `${alias}."${c}"`).join(', ')})`;
}

/** Every row that hangs off `seeds` (table → keys), the seeds included: table → Set of keys. */
async function closureOf(client, graph, seeds) {
  const set = new Map();
  const queue = [];
  const add = (table, keys) => {
    if (!set.has(table)) set.set(table, new Set());
    const have = set.get(table);
    const fresh = keys.filter((k) => !have.has(k));
    for (const k of fresh) have.add(k);
    if (fresh.length > 0) queue.push([table, fresh]);
  };
  for (const [table, keys] of seeds) add(table, [...keys]);
  while (queue.length > 0) {
    const [table, keys] = queue.shift();
    for (const edge of graph.byParent.get(table) ?? []) {
      const { rows } = await client.query(
        `select ${keyExpr(graph, edge.child, 'c')} as k from ${qi(edge.child)} c
          where ${refExpr(edge, 'c', edge.cols)} in (select ${selectList(edge, 'p', edge.pcols)} from ${qi(table)} p where ${keyExpr(graph, table, 'p')} = any($1::text[]))`,
        [keys],
      );
      if (rows.length === 0) continue;
      if (!graph.known.has(edge.child)) {
        throw new Refusal(
          `${rows.length} row(s) of ${edge.child} point at ${table} rows this run would remove (${edge.cols.join(', ')}), and the tool does not know ${edge.child}. Nothing was removed; the tool must learn that table first.`,
        );
      }
      add(edge.child, rows.map((r) => r.k));
    }
    for (const owned of OWNED_PARENTS) {
      if (owned.child !== table || !graph.exists.has(owned.child)) continue;
      const { rows } = await client.query(
        `select ${keyExpr(graph, owned.parent, 'p')} as k from ${qi(owned.parent)} p
          where ${owned.when} and p."${owned.pcol}" in (select c."${owned.col}" from ${qi(owned.child)} c where ${keyExpr(graph, owned.child, 'c')} = any($1::text[]))`,
        [keys],
      );
      if (rows.length > 0) add(owned.parent, rows.map((r) => r.k));
    }
  }
  return set;
}

function unionOf(sets) {
  const out = new Map();
  for (const s of sets) for (const [t, keys] of s) {
    if (!out.has(t)) out.set(t, new Set());
    for (const k of keys) out.get(t).add(k);
  }
  return out;
}

async function describe(client, graph, table, key) {
  if (table === 'pos.sale') {
    const { rows } = await client.query(`select s.receipt_number, st.name from pos.sale s left join core.station st on st.id = s.station_id where s.id::text = $1`, [key]);
    return rows[0] ? `sale ${rows[0].receipt_number ?? '(no receipt)'} at "${rows[0].name ?? '?'}"` : `sale ${key}`;
  }
  if (table === 'pos.payment_attempt') {
    const { rows } = await client.query(`select s.receipt_number from pos.payment_attempt a join pos.sale s on s.id = a.sale_id where a.id::text = $1`, [key]);
    return rows[0] ? `a payment of sale ${rows[0].receipt_number ?? '(no receipt)'}` : `payment ${key}`;
  }
  if (table === 'crm.member') {
    const { rows } = await client.query(`select coalesce(name, nickname) as n from crm.member where id::text = $1`, [key]);
    return `member "${rows[0]?.n ?? key}"`;
  }
  if (table === graph.real('otoapp.core_events')) {
    const { rows } = await client.query(`select booking_number from ${qi(table)} where id::text = $1`, [key]);
    return `party ${rows[0]?.booking_number ?? key}`;
  }
  return `${table} ${key}`;
}

/** The first thing that stops `item` from being removed with the roots in `taken`, or null. */
async function violationOf(client, graph, item, taken, union) {
  for (const anchor of graph.anchors) {
    for (const k of item.closure.get(anchor) ?? []) {
      if (!taken.get(anchor)?.has(k)) return `its records reach ${await describe(client, graph, anchor, k)}, which is not being removed`;
    }
  }
  for (const [table, keys] of item.closure) {
    const ks = [...keys];
    for (const edge of graph.edges) {
      if (edge.child !== table || !graph.guarded.has(edge.parent)) continue;
      const allowed = [...(union.get(edge.parent) ?? [])];
      const notNull = edge.cols.map((c) => `c."${c}" is not null`).join(' and ');
      const { rows } = await client.query(
        `select ${refExpr(edge, 'c', edge.cols)}::text as ref, p.k as pk from ${qi(table)} c
           left join lateral (select ${keyExpr(graph, edge.parent, 'p')} as k from ${qi(edge.parent)} p where ${refExpr(edge, 'p', edge.pcols)} = ${refExpr(edge, 'c', edge.cols)} limit 1) p on true
          where ${keyExpr(graph, table, 'c')} = any($1::text[]) and ${notNull}`,
        [ks],
      );
      for (const r of rows) {
        if (r.pk === null || allowed.includes(r.pk)) continue;
        return `a ${table} row of it belongs also to ${await describe(client, graph, edge.parent, r.pk)}, which stays`;
      }
    }
  }
  for (const check of graph.checks) {
    const keys = [...(item.closure.get(check.parent) ?? [])];
    if (keys.length === 0) continue;
    const { rows } = await client.query(
      `select count(*)::int as n from ${qi(check.child)} c where c."${check.col}"::text in (select p."${check.pcol}"::text from ${qi(check.parent)} p where ${keyExpr(graph, check.parent, 'p')} = any($1::text[]))`,
      [keys],
    );
    if (rows[0].n > 0) return `${check.why} (${rows[0].n} row(s) of ${check.child}) would be left pointing at nothing`;
  }
  return null;
}

/** Children before parents; a cycle is broken by clearing a nullable column on rows that go anyway. */
function deleteOrder(graph, tables) {
  const inSet = new Set(tables);
  let edges = graph.edges.filter((e) => !e.soft && inSet.has(e.child) && inSet.has(e.parent));
  const order = [];
  const nullFirst = [];
  const left = new Set(tables);
  while (left.size > 0) {
    // A table can go when no table still left points at it.
    const ready = [...left].filter((t) => !edges.some((e) => e.parent === t && e.child !== t && left.has(e.child)) && !edges.some((e) => e.parent === t && e.child === t));
    if (ready.length > 0) {
      ready.sort();
      for (const t of ready) {
        order.push(t);
        left.delete(t);
      }
      continue;
    }
    // A key is not checked once one of its columns is null (MATCH SIMPLE): clearing its nullable part breaks it.
    const breakable = edges.find((e) => left.has(e.child) && left.has(e.parent) && e.notnull.some((n) => !n));
    if (!breakable) throw new Refusal(`the tables ${[...left].join(', ')} point at each other with columns that cannot be cleared`);
    nullFirst.push({ ...breakable, cols: breakable.cols.filter((_, i) => !breakable.notnull[i]) });
    edges = edges.filter((e) => e !== breakable);
  }
  return { order, nullFirst };
}

/**
 * The whole run on one connection inside an open transaction. Exported for the check, which runs it
 * against a scratch database. Returns { refused (a reason the run stopped), report }.
 */
export async function cleanUp(client, opts) {
  const schemaApp = opts.schemaApp ?? APP;
  const prefix = opts.memberPrefix;
  const report = {
    station: null,
    sales: [],
    refunds: [],
    members: [],
    bookings: [],
    refused: [],
    counts: [],
    clearedFirst: [],
    triggers: [],
    audit: 0,
    activity: 0,
    idempotency: 0,
    marked: [],
    stock: [],
    stockLeft: [],
    inboxLeft: [],
    closedDays: [],
  };
  try {
    if (!prefix || prefix.trim().length < 3) throw new Refusal('--member-prefix must be at least three characters');
    const graph = await loadGraph(client, schemaApp);
    const events = graph.real('otoapp.core_events');
    if (!graph.exists.has(events)) throw new Refusal(`no ${events} table: is --schema-app right?`);

    const { rows: stations } = await client.query(
      `select s.id, s.branch_id, s.operator_id, s.name from core.station s join core.branch b on b.id = s.branch_id
        where s.name = $1 and ($2::text is null or b.code = $2)`,
      [opts.station, opts.branch ?? null],
    );
    if (stations.length !== 1) {
      throw new Refusal(`${stations.length} stations are named "${opts.station}"${opts.branch ? ` at branch ${opts.branch}` : ''}; exactly one is needed`);
    }
    const station = stations[0];
    report.station = station.name;

    // (a) the sales
    const candidates = [];
    const { rows: sales } = await client.query(
      `select s.id::text as id, s.receipt_number, s.business_date::text as business_date, s.gross_satang, s.status, s.station_id, st.name as station_name
         from pos.sale s left join core.station st on st.id = s.station_id
        where s.receipt_number = any($1::text[]) order by s.receipt_number`,
      [opts.receipts],
    );
    for (const receipt of opts.receipts) {
      const found = sales.filter((s) => s.receipt_number === receipt);
      if (found.length === 0) report.refused.push({ what: `receipt ${receipt}`, why: 'no sale has that receipt number (already removed, or never made)' });
      for (const s of found) {
        if (s.station_id !== station.id) {
          report.refused.push({ what: `receipt ${receipt}`, why: `that sale is at "${s.station_name}", not at "${station.name}"` });
          continue;
        }
        candidates.push({ kind: 'sale', table: 'pos.sale', key: s.id, label: s, what: `sale ${receipt}` });
      }
    }

    // (b) the members
    const { rows: members } = await client.query(
      `select m.id::text as id, coalesce(m.name, m.nickname) as name,
              (select count(*)::int from pos.sale s where s.member_id = m.id and s.station_id is distinct from $3) as elsewhere
         from crm.member m
        where m.operator_id = $2 and left(coalesce(m.name, m.nickname), length($1)) = $1 order by 2, 1`,
      [prefix, station.operator_id, station.id],
    );
    for (const m of members) {
      if (m.elsewhere > 0) {
        report.refused.push({ what: `member "${m.name}"`, why: `has ${m.elsewhere} sale(s) at another station` });
        continue;
      }
      candidates.push({ kind: 'member', table: 'crm.member', key: m.id, label: m, what: `member "${m.name}"` });
    }

    // (c) the party bookings
    if (opts.bookings.length > 0) {
      const { rows: parties } = await client.query(
        `select e.id::text as id, e.booking_number, e.event_date::text as event_date, coalesce(e.booking_name, e.parent_name) as host,
                to_jsonb(e)->>'status' as status, b.core_branch_id::text as core_branch_id
           from ${qi(events)} e left join ${qi(`${schemaApp}.branches`)} b on b.id::text = e.branch_id::text
          where e.booking_number = any($1::text[]) order by e.booking_number`,
        [opts.bookings],
      );
      for (const ref of opts.bookings) {
        const found = parties.filter((p) => p.booking_number === ref);
        if (found.length === 0) report.refused.push({ what: `booking ${ref}`, why: 'no party has that booking reference (already removed, or never made)' });
        for (const p of found) {
          if (!p.host || !p.host.startsWith(prefix)) {
            report.refused.push({ what: `booking ${ref}`, why: `its host name does not start with "${prefix}"` });
          } else if (p.core_branch_id !== station.branch_id) {
            report.refused.push({ what: `booking ${ref}`, why: "it is at another branch than the station's" });
          } else {
            candidates.push({ kind: 'booking', table: events, key: p.id, label: p, what: `booking ${ref}` });
          }
        }
      }
    }

    for (const item of candidates) item.closure = await closureOf(client, graph, new Map([[item.table, [item.key]]]));

    // A closed day stores its End of Day totals; its sales are refused unless told to keep the record.
    const closedDayOf = async (item) => {
      const dates = await datesOf(client, item.closure);
      const out = [];
      for (const d of dates) {
        const { rows } = await client.query(`select total_expected_satang from pos.end_of_day where branch_id::text = $1 and business_date = $2::date`, [d.branch_id, d.business_date]);
        if (rows[0]) out.push({ ...d, expected: Number(rows[0].total_expected_satang) });
      }
      return out;
    };
    for (const item of candidates) {
      item.closed = await closedDayOf(item);
      if (item.closed.length > 0 && !opts.keepClosedDayRecords) {
        item.refusedFor = `it has money on a day already closed (${item.closed.map((d) => d.business_date).join(', ')}): add --keep-closed-day-records to leave those End of Day records as they were counted`;
      }
    }

    // Refuse until nothing taken reaches anything that stays.
    for (;;) {
      const taken = candidates.filter((c) => !c.refusedFor);
      const roots = new Map();
      for (const c of taken) {
        if (!roots.has(c.table)) roots.set(c.table, new Set());
        roots.get(c.table).add(c.key);
      }
      const union = unionOf(taken.map((c) => c.closure));
      let changed = false;
      for (const item of taken) {
        const why = await violationOf(client, graph, item, roots, union);
        if (why) {
          item.refusedFor = why;
          changed = true;
          break;
        }
      }
      if (!changed) break;
    }
    for (const c of candidates.filter((x) => x.refusedFor)) report.refused.push({ what: c.what, why: c.refusedFor });
    const taken = candidates.filter((c) => !c.refusedFor);
    let set = unionOf(taken.map((c) => c.closure));
    for (const c of taken) {
      if (c.kind === 'sale') report.sales.push({ receipt: c.label.receipt_number, date: c.label.business_date, totalSatang: Number(c.label.gross_satang), status: c.label.status });
      if (c.kind === 'member') report.members.push({ name: c.label.name });
      if (c.kind === 'booking') report.bookings.push({ reference: c.label.booking_number, date: c.label.event_date, status: c.label.status });
      for (const d of c.closed ?? []) if (!report.closedDays.some((x) => x.business_date === d.business_date)) report.closedDays.push(d);
    }

    // Families left with nobody, and the Inbox's mirrored threads of the members taken.
    const extra = new Map();
    const childKeys = [...(set.get('crm.child') ?? [])];
    const guardianKeys = [...(set.get('crm.family_guardian') ?? [])];
    if (childKeys.length + guardianKeys.length > 0) {
      const { rows } = await client.query(
        `with gone as (
           select x.family_id from crm.child x where ${keyExpr(graph, 'crm.child', 'x')} = any($1::text[])
           union select y.family_id from crm.family_guardian y where ${keyExpr(graph, 'crm.family_guardian', 'y')} = any($2::text[]))
         select f.id::text as k from crm.family f where f.id in (select family_id from gone where family_id is not null)
            and not exists (select 1 from crm.child c where c.family_id = f.id and not (${keyExpr(graph, 'crm.child', 'c')} = any($1::text[])))
            and not exists (select 1 from crm.family_guardian g where g.family_id = f.id and not (${keyExpr(graph, 'crm.family_guardian', 'g')} = any($2::text[])))`,
        [childKeys, guardianKeys],
      );
      if (rows.length > 0) extra.set('crm.family', rows.map((r) => r.k));
    }
    const memberKeys = [...(set.get('crm.member') ?? [])];
    if (memberKeys.length > 0 && graph.exists.has('inbox.conversation')) {
      const { rows } = await client.query(
        `select c.id::text as id, a.provider from inbox.conversation c join inbox.channel_account a on a.id = c.channel_account_id
          where c.member_id::text = any($1::text[])`,
        [memberKeys],
      );
      const mirrored = rows.filter((r) => r.provider === 'console' || r.provider === 'simulator').map((r) => r.id);
      for (const r of rows.filter((x) => !mirrored.includes(x.id))) report.inboxLeft.push(`a ${r.provider} thread of a removed member (left in place, its member link dangles)`);
      if (mirrored.length > 0) {
        const { rows: convKeys } = await client.query(`select ${keyExpr(graph, 'inbox.conversation', 'c')} as k from inbox.conversation c where c.id::text = any($1::text[])`, [mirrored]);
        extra.set('inbox.conversation', convKeys.map((r) => r.k));
        const { rows: contacts } = await client.query(
          `select ${keyExpr(graph, 'inbox.contact', 'k')} as k from inbox.contact k
            where k.member_id::text = any($1::text[])
              and not exists (select 1 from inbox.conversation c where c.contact_id = k.id and not (c.id::text = any($2::text[])))`,
          [memberKeys, mirrored],
        );
        if (contacts.length > 0) extra.set('inbox.contact', contacts.map((r) => r.k));
      }
    }
    // Print jobs whose subject is a removed row.
    const ids = idsOf(graph, set);
    if (ids.length > 0) {
      const { rows } = await client.query(`select ${keyExpr(graph, 'edge.print_job', 'j')} as k from edge.print_job j where j.subject_id = any($1::text[])`, [ids]);
      if (rows.length > 0) extra.set('edge.print_job', rows.map((r) => r.k));
    }
    if (extra.size > 0) set = unionOf([set, await closureOf(client, graph, extra)]);

    // The days to mark, read before the rows go.
    const days = await datesOf(client, set);

    // Stock taken back out of the levels the removed movements moved.
    const moves = [...(set.get('pos.stock_movement') ?? [])];
    if (moves.length > 0) {
      const { rows } = await client.query(
        `select stock_location_id, stock_item_id, sum(quantity)::int as net, max(shortfall)::int as shortfall, count(*)::int as n
           from pos.stock_movement m where ${keyExpr(graph, 'pos.stock_movement', 'm')} = any($1::text[]) group by 1, 2`,
        [moves],
      );
      for (const r of rows) {
        if (r.shortfall > 0) {
          report.stockLeft.push(`stock item ${r.stock_item_id} at location ${r.stock_location_id}: a removed movement recorded a shortfall, so its level is left as it is`);
          continue;
        }
        if (r.net === 0) continue;
        await client.query(`update pos.stock_level set quantity = quantity - $3, updated_at = now() where stock_location_id = $1 and stock_item_id = $2`, [r.stock_location_id, r.stock_item_id, r.net]);
        report.stock.push(`stock item ${r.stock_item_id}: level ${r.net < 0 ? '+' : '-'}${Math.abs(r.net)} (${r.n} movement(s) removed)`);
      }
    }

    // Refunds, for the plan.
    const refundKeys = [...(set.get('pos.refund') ?? [])];
    if (refundKeys.length > 0) {
      const { rows } = await client.query(
        `select to_jsonb(r)->>'receipt_number' as receipt, r.amount_satang, r.created_at from pos.refund r where ${keyExpr(graph, 'pos.refund', 'r')} = any($1::text[]) order by r.created_at`,
        [refundKeys],
      );
      report.refunds = rows.map((r) => ({ receipt: r.receipt, amountSatang: Number(r.amount_satang) }));
    }

    // Audit rows, activity rows and stored responses that name what goes.
    const allIds = idsOf(graph, set);
    if (allIds.length > 0) {
      const audit = await client.query(`delete from core.audit_log where entity_id = any($1::text[])`, [allIds]);
      report.audit = audit.rowCount ?? 0;
    }
    const namedIds = [...['pos.sale', 'pos.refund', 'crm.member', 'crm.child', events, 'pos.payment_attempt'].flatMap((t) => [...(set.get(t) ?? [])])];
    if (namedIds.length > 0) {
      const idem = await client.query(
        `delete from core.idempotency_key k where k.response_body is not null and exists (select 1 from unnest($1::text[]) x where position(x in k.response_body::text) > 0)`,
        [namedIds],
      );
      report.idempotency = idem.rowCount ?? 0;
    }
    const eventIds = [...(set.get(events) ?? [])];
    const activity = graph.real('otoapp.activity_log');
    if (eventIds.length > 0 && graph.exists.has(activity)) {
      const act = await client.query(
        `delete from ${qi(activity)} a where a.metadata_json is not null and exists (select 1 from unnest($1::text[]) x where position(x in a.metadata_json) > 0)`,
        [eventIds],
      );
      report.activity = act.rowCount ?? 0;
    }

    // The deletes.
    const tables = [...set.keys()].filter((t) => set.get(t).size > 0);
    const { order, nullFirst } = deleteOrder(graph, tables);
    const { rows: triggers } = await client.query(
      `select n.nspname || '.' || c.relname as t, tg.tgname from pg_trigger tg join pg_class c on c.oid = tg.tgrelid join pg_namespace n on n.oid = c.relnamespace
        where not tg.tgisinternal and tg.tgenabled <> 'D' and (tg.tgname like '%append_only%' or tg.tgname like '%\\_freeze') and (n.nspname || '.' || c.relname) = any($1::text[])`,
      [tables],
    );
    for (const tg of triggers) {
      await client.query(`alter table ${qi(tg.t)} disable trigger "${tg.tgname}"`);
      report.triggers.push(`${tg.t}: ${tg.tgname}`);
    }
    for (const edge of nullFirst) {
      const keys = [...set.get(edge.child)];
      const res = await client.query(`update ${qi(edge.child)} c set ${edge.cols.map((col) => `"${col}" = null`).join(', ')} where ${keyExpr(graph, edge.child, 'c')} = any($1::text[]) and ${edge.cols.map((col) => `c."${col}" is not null`).join(' and ')}`, [keys]);
      report.clearedFirst.push(`${edge.child}.${edge.cols.join(',')} cleared on ${res.rowCount ?? 0} row(s) before the deletes`);
    }
    for (const t of order) {
      const keys = [...set.get(t)];
      const res = await client.query(`delete from ${qi(t)} c where ${keyExpr(graph, t, 'c')} = any($1::text[])`, [keys]);
      report.counts.push({ table: t, rows: res.rowCount ?? 0 });
    }
    // Deferred checks fire now, so the paused triggers can be switched back on in this transaction.
    await client.query('set constraints all immediate');
    for (const tg of triggers) await client.query(`alter table ${qi(tg.t)} enable trigger "${tg.tgname}"`);

    // The days whose summaries are recomputed.
    const kinds = ['sales'];
    if ((set.get('pos.wallet_entry')?.size ?? 0) > 0) kinds.push('wallet');
    if ((set.get('promo.voucher')?.size ?? 0) > 0) kinds.push('booth');
    for (const d of days) {
      for (const kind of kinds) {
        await client.query(`select analytics.mark_dirty_date($1::uuid, $2::uuid, $3::date, $4, $5)`, [d.operator_id, d.branch_id, d.business_date, kind, 'cleanup:test-records']);
      }
      report.marked.push(`${d.business_date} (${kinds.join(', ')})`);
    }
    return { refused: null, report };
  } catch (error) {
    if (error instanceof Refusal) return { refused: error.message, report };
    throw error;
  }
}

/** The single-column ids of every row in the set, as text. */
function idsOf(graph, set) {
  const out = [];
  for (const [t, keys] of set) if (graph.pk.get(t)?.length === 1) out.push(...keys);
  return out;
}

/** The branch-days the set's sales, refunds and payments fall on. */
async function datesOf(client, set) {
  const out = new Map();
  for (const t of ['pos.sale', 'pos.payment_attempt']) {
    const keys = [...(set.get(t) ?? [])];
    if (keys.length === 0) continue;
    const { rows } = await client.query(
      `select distinct operator_id::text as operator_id, branch_id::text as branch_id, business_date::text as business_date from ${qi(t)} where id::text = any($1::text[])`,
      [keys],
    );
    for (const r of rows) out.set(`${r.branch_id}|${r.business_date}`, r);
  }
  const refunds = [...(set.get('pos.refund') ?? [])];
  if (refunds.length > 0) {
    const { rows } = await client.query(
      `select distinct s.operator_id::text as operator_id, s.branch_id::text as branch_id, s.business_date::text as business_date
         from pos.refund r join pos.sale s on s.id = r.sale_id where r.id::text = any($1::text[])`,
      [refunds],
    );
    for (const r of rows) out.set(`${r.branch_id}|${r.business_date}`, r);
  }
  return [...out.values()].sort((a, b) => a.business_date.localeCompare(b.business_date));
}

const baht = (satang) => `฿${(satang / 100).toLocaleString('en', { minimumFractionDigits: 2 })}`;

/** The plan in words, one line each. */
export function planLines(report) {
  const out = [];
  out.push(`station: "${report.station}"`);
  out.push(`sales (${report.sales.length}):`);
  for (const s of report.sales) out.push(`  ${s.receipt}  ${s.date}  ${baht(s.totalSatang)}  ${s.status}`);
  out.push(`refunds of those sales (${report.refunds.length}):`);
  for (const r of report.refunds) out.push(`  ${r.receipt ?? '(no refund receipt)'}  ${baht(r.amountSatang)}`);
  out.push(`members (${report.members.length}):`);
  for (const m of report.members) out.push(`  ${m.name}`);
  out.push(`party bookings (${report.bookings.length}):`);
  for (const b of report.bookings) out.push(`  ${b.reference}  ${b.date}  ${b.status ?? ''}`);
  out.push(`rows removed, in this order (${report.counts.reduce((n, c) => n + c.rows, 0)}):`);
  for (const c of report.counts) out.push(`  ${c.table}: ${c.rows}`);
  for (const line of report.clearedFirst) out.push(`  (first) ${line}`);
  out.push(`append-only and freeze triggers paused for this transaction: ${report.triggers.length ? report.triggers.join('; ') : 'none'}`);
  out.push(`audit rows of removed records deleted: ${report.audit}`);
  out.push(`OTO App activity rows of removed parties deleted: ${report.activity}`);
  out.push(`stored idempotency responses naming removed records deleted: ${report.idempotency}`);
  out.push(`branch-days marked for the summaries to recompute: ${report.marked.length ? report.marked.join(', ') : 'none'}`);
  out.push(`stock levels put back: ${report.stock.length ? report.stock.join('; ') : 'none'}`);
  for (const line of report.stockLeft) out.push(`  LEFT: ${line}`);
  for (const d of report.closedDays) out.push(`closed day kept as counted: ${d.business_date} (End of Day expected ${baht(d.expected)})`);
  for (const line of report.inboxLeft) out.push(`inbox: ${line}`);
  out.push(`REFUSED (${report.refused.length}):`);
  for (const r of report.refused) out.push(`  ${r.what}: ${r.why}`);
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = typeof args['database-url'] === 'string' ? args['database-url'] : null;
  const station = typeof args.station === 'string' ? args.station : null;
  const branch = typeof args.branch === 'string' ? args.branch : null;
  const prefix = typeof args['member-prefix'] === 'string' ? args['member-prefix'] : null;
  const schemaApp = typeof args['schema-app'] === 'string' ? args['schema-app'] : APP;
  const apply = args.apply === true && args['dry-run'] !== true;
  const fail = (message) => {
    console.error(`staging-test-cleanup: ${message}`);
    process.exit(2);
  };
  if (!url) fail('--database-url <url> is required (it is never read from the environment)');
  if (!station) fail('--station "<station name>" is required');
  if (!prefix) fail('--member-prefix "<prefix>" is required');
  if (!IDENT.test(schemaApp)) fail('--schema-app must be a plain schema name');
  let receipts = [];
  try {
    receipts = typeof args.receipts === 'string' ? parseReceipts(args.receipts) : [];
  } catch (error) {
    fail(`--receipts: ${error.message}`);
  }
  const bookings = typeof args.bookings === 'string' ? args.bookings.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const pg = loadPg();
  const client = new pg.Client({ connectionString: url, application_name: 'staging-test-cleanup' });
  await client.connect();
  let code = 0;
  try {
    await client.query('begin');
    const result = await cleanUp(client, {
      station,
      branch,
      receipts,
      memberPrefix: prefix,
      bookings,
      schemaApp,
      keepClosedDayRecords: args['keep-closed-day-records'] === true,
    });
    if (result.refused) {
      await client.query('rollback');
      console.error(`staging-test-cleanup: refused, nothing was removed: ${result.refused}`);
      code = 1;
    } else {
      await client.query(apply ? 'commit' : 'rollback');
      console.log(apply ? 'staging-test-cleanup: removed' : 'staging-test-cleanup: DRY RUN, nothing was removed (add --apply to remove)');
      for (const line of planLines(result.report)) console.log(`  ${line}`);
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
    console.error(`staging-test-cleanup: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  });
}
