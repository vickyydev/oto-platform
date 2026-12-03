// SCRUM-1138 proof read, run as a one-off job on the api image (cwd apps/api). READ ONLY: the
// pool's every transaction is read only (checked first; the job stops if it is not). The SCRUM-1132
// reader (the plan the POS reads, its slips and the bill) with the papers' kitchen block added.
//
// For every party of today or later at every park (the park's clock), archived and cancelled ones
// included:
//   - the POS's side, as the SCRUM-1132 proof read it: the view's kitchen_plan (md5), the plan the
//     POS reads (`readPartyPlan`), the kitchen and bar slips the platform composes from it
//     (`composePartySlips`), the bill (`partyBillingForOtoApp`) as its figures and a hash of the
//     whole answer;
//   - the papers' side: the kitchen block both papers print (the HR app's own `beoKitchenBlockOf`,
//     bundled from the commit staging runs: `old.cjs` from origin/main before the release, `new.cjs`
//     from the landed commit), fed as the papers' one reader (`beoPrintDataOf`) feeds it: the old
//     reader names the set menu by the family's link first, the new by the kitchen plan first;
//   - the stored inputs of that block (a hash), the counts the release may move: a set menu whose
//     always-included dishes are not all stored, a set-menu line of another set menu of the park
//     group than the party's own, a family's link for another set menu than the plan's, reminders
//     (Party Details lines of kind "extra") the Staff BEO printed under "Extras on the bill".
// Printed: one line per party with its id and short hashes and counts only; the only words printed
// are the names of the dishes a set menu always includes (the park's menu, no person's data).
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb, closeDb, branch, product } from '@oto/db';
import { composePartySlips } from '@oto/shared';
import { readPartyPlan } from './src/services/party-plan';
import { partyBillingForOtoApp, batchItemOf } from './src/services/party-billing';
import { resolveItemPrepStations } from './src/services/menu';

const MODE = process.argv[2] ?? 'before';
const req = createRequire(import.meta.url);
const OLD = req('./p1138-old.cjs') as { beoKitchenBlockOf: (s: unknown) => any };
const NEW = req('./p1138-new.cjs') as {
  beoKitchenBlockOf: (s: unknown) => any;
  menusWithAlwaysIncluded: (l: { kids: unknown[]; adults: unknown[] }, t: unknown, on: boolean) => { kids: unknown[]; adults: unknown[] };
  alwaysIncludedItemsOf: (t: unknown) => Array<{ id: string; label: string }>;
  isLineOfSetMenu: (line: unknown, t: unknown) => boolean;
  kitchenLinesOf: (v: unknown) => any[];
};

const u = new URL(String(process.env.DATABASE_URL));
u.searchParams.set('options', '-c default_transaction_read_only=on');
const db = getDb(u.toString(), { max: 2, statementTimeoutMs: 120000, applicationName: 'scrum-1138-proof-read' });
const out = (tag: string, v: unknown) => console.log(`${tag}|${JSON.stringify(v)}`);
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v ?? null)).digest('hex').slice(0, 16);
const errOf = (e: unknown) => {
  const x = e as { code?: string; name?: string; statusCode?: number; message?: string };
  return { error: String(x?.code ?? x?.name ?? 'Error'), status: x?.statusCode ?? null, msg: String(x?.message ?? '').slice(0, 160) };
};
const fold = (v: unknown) => (typeof v === 'string' ? v.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ') : '');

const ro = await db.execute<{ default_transaction_read_only: string }>(sql`show default_transaction_read_only`);
out('RO', ro.rows[0]);
if (ro.rows[0]?.default_transaction_read_only !== 'on') throw new Error('not read only: stopping');
out('MODE', { mode: MODE, at: new Date().toISOString() });

// ---------------------------------------------------------------- the papers' side (HR app tables)
type Row = Record<string, any>;
const papers = new Map<string, Row>();
await db.transaction(async (tx) => {
  await tx.execute(sql`set local search_path to otoapp`);
  const today = (await tx.execute<{ d: string }>(sql`select to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD') as d`)).rows[0]!.d;
  const events = (await tx.execute<Row>(sql`
    select e.id::text as id, e.tenant_id::text as tenant_id, e.branch_id, e.event_date, e.event_type::text as event_type,
      e.num_children, e.num_adults, e.expected_extra_kids, e.expected_extra_adults, e.allergies_notes, e.special_requests,
      e.beo_steps_done_at, coalesce(e.is_archived, false) as archived, lower(coalesce(e.status, '')) as status,
      coalesce(e.title like 'ZZ TEST%', false) as zz
    from core_events e where e.event_date >= ${today} order by e.event_date, e.id`)).rows;
  const ids = events.map((e) => e.id);
  const byEvent = async (q: string) => {
    if (!ids.length) return new Map<string, Row>();
    const rows = (await tx.execute<Row>(sql.raw(q.replace('$IDS', ids.map((i) => `'${i}'`).join(','))))).rows;
    return new Map(rows.map((r) => [String(r.event_id), r]));
  };
  const kitchen = await byEvent(`select event_id::text as event_id, food_required, menus, set_menu_enabled, set_menu_template_id::text as set_menu_template_id,
      cake_mode::text as cake_mode, cake_quantity, cake_time, cake_notes, kitchen_notes, dietary_notes from beo_kitchen_plans where event_id in ($IDS)`);
  const bar = await byEvent(`select event_id::text as event_id, service_time, items from beo_bar_plans where event_id in ($IDS)`);
  const sel = await byEvent(`select event_id::text as event_id, template_id::text as template_id from beo_set_menu_selections where event_id in ($IDS)`);
  const billing = await byEvent(`select event_id::text as event_id, add_ons from beo_event_billing where event_id in ($IDS)`);
  const templates = (await tx.execute<Row>(sql`select id::text as id, tenant_id::text as tenant_id, items from beo_set_menu_templates`)).rows;
  const templateOf = (id: unknown, tenant: string) => templates.find((t) => t.id === id && t.tenant_id === tenant);
  out('PAPERS_N', { today, events: events.length, kitchenPlans: kitchen.size, templates: templates.length });

  for (const e of events) {
    const kp = kitchen.get(e.id);
    const bp = bar.get(e.id);
    const s = sel.get(e.id);
    // `beoPrintDataOf`: the set menu's items, of the party's own park group, by the set menu the reader names.
    const itemsBy = (id: unknown) => {
      const t = id ? templateOf(id, e.tenant_id) : undefined;
      return Array.isArray(t?.items) ? t!.items : undefined;
    };
    const oldId = s?.template_id || kp?.set_menu_template_id;
    const newId = kp?.set_menu_template_id || s?.template_id;
    const sourceOf = (setMenuItems: unknown) => ({
      numChildren: e.num_children || undefined,
      numAdults: e.num_adults || undefined,
      expectedExtraKids: e.expected_extra_kids,
      expectedExtraAdults: e.expected_extra_adults,
      allergiesNotes: e.allergies_notes || undefined,
      specialRequests: e.special_requests || undefined,
      beoStepsDoneAt: e.beo_steps_done_at ?? null,
      setMenuItems,
      kitchenPlan: kp
        ? {
            required: kp.food_required ?? true,
            menus: kp.menus || undefined,
            setMenuEnabled: kp.set_menu_enabled,
            cakeMode: kp.cake_mode || undefined,
            cakeQuantity: kp.cake_quantity,
            cakeTime: kp.cake_time || undefined,
            cakeNotes: kp.cake_notes || undefined,
            notes: kp.kitchen_notes || undefined,
            dietaryNotes: kp.dietary_notes || undefined,
          }
        : undefined,
      barPlan: bp ? { serviceTime: bp.service_time || undefined, items: bp.items || [] } : undefined,
    });
    const rec: Row = { id: e.id.toLowerCase(), d: e.event_date, t: e.event_type, archived: e.archived === true, cancelled: ['cancelled', 'canceled'].includes(e.status), zz: e.zz === true, kp: !!kp };
    rec.inputs = sha({ e, kp: kp ?? null, bp: bp ?? null, s: s ?? null, oldItems: itemsBy(oldId) ?? null, newItems: itemsBy(newId) ?? null });
    let oldBlock: any = null;
    let newBlock: any = null;
    try {
      oldBlock = OLD.beoKitchenBlockOf(sourceOf(itemsBy(oldId)));
      rec.oldBlock = sha(oldBlock);
    } catch (err) {
      rec.oldError = errOf(err);
    }
    try {
      newBlock = NEW.beoKitchenBlockOf(sourceOf(itemsBy(newId)));
      rec.newBlock = sha(newBlock);
    } catch (err) {
      rec.newError = errOf(err);
    }
    // The counts the release may move.
    const on = kp?.set_menu_enabled === true;
    const ownItems = on ? itemsBy(kp?.set_menu_template_id || s?.template_id) : undefined;
    const kids = NEW.kitchenLinesOf((kp?.menus as Row | undefined)?.kids);
    const adults = NEW.kitchenLinesOf((kp?.menus as Row | undefined)?.adults);
    const always = NEW.alwaysIncludedItemsOf(ownItems ?? []);
    const listed = NEW.menusWithAlwaysIncluded({ kids, adults }, ownItems ?? [], on);
    rec.setOn = on;
    rec.alwaysItems = always.length;
    rec.missingAlways = listed.kids.length + listed.adults.length - kids.length - adults.length;
    // The portions those listed dishes add (the set's portions rule), whatever name they print under.
    const storedSet = new Set([...kids, ...adults]);
    rec.missingPortions = [...listed.kids, ...listed.adults].filter((l) => !storedSet.has(l)).reduce((s, l) => s + (Number((l as Row).quantity) || 0), 0);
    if (rec.missingAlways > 0) rec.missingNames = always.map((a) => a.label);
    const others = templates.filter((t) => t.tenant_id === e.tenant_id && t.id !== (on ? kp?.set_menu_template_id || s?.template_id : null));
    rec.otherSetLines = [...kids, ...adults].filter((line) => (line as Row)?.source === 'set_menu' && others.some((t) => NEW.isLineOfSetMenu(line, t.items)) && !(ownItems && NEW.isLineOfSetMenu(line, ownItems))).length;
    rec.linkOtherSet = !!(s?.template_id && kp?.set_menu_template_id && s.template_id !== kp.set_menu_template_id);
    const pd = (billing.get(e.id)?.add_ons as Row | undefined)?.partyDetails;
    rec.reminders = Array.isArray(pd?.items) ? pd.items.filter((i: Row) => String(i?.type || '') === 'extra').length : 0;
    // Old block against new: the printed lines (audience, serving time, name, count), and the choices not made.
    if (oldBlock && newBlock && rec.oldBlock !== rec.newBlock) {
      const flat = (b: any) => {
        const lines: string[] = [];
        const menu = (m: any, who: string) => {
          if (!m) return;
          for (const g of m.times ?? []) for (const l of g.lines ?? []) lines.push(`${who}|${g.time ?? ''}|${fold(l.name)}|${l.count}`);
          for (const c of m.openChoices ?? []) lines.push(`${who}|open|${fold(c)}`);
        };
        menu(b.kids, 'kids');
        menu(b.adults?.menu, 'adults');
        return lines;
      };
      const a = flat(oldBlock);
      const b = flat(newBlock);
      const minus = (x: string[], y: string[]) => {
        const left = [...y];
        return x.filter((v) => {
          const i = left.indexOf(v);
          if (i >= 0) {
            left.splice(i, 1);
            return false;
          }
          return true;
        });
      };
      const added = minus(b, a);
      const removed = minus(a, b);
      // An item always included prints by its label, or by its kitchen name once every choice has one (story F).
      // A label that ends in a count ("Fruit Skewers x2") prints as the dish with that count, as any line so named.
      const alwaysNames = new Set(always.flatMap((x) => [fold(x.label), fold(x.label).replace(/\s*[x×]\s*\d+$/, ''), fold((x as Row).kitchenName)]).filter(Boolean));
      const isAlways = (v: string) => alwaysNames.has(v.split('|')[2] ?? '');
      // Everything but the printed lines (the allergy, the cake, the bar, the adults' mode, the words).
      const rest = (blk: any) => sha({ ...blk, kids: blk.kids ? { ...blk.kids, times: null, openChoices: null, portions: null } : null, adults: blk.adults ? { ...blk.adults, menu: blk.adults.menu ? { ...blk.adults.menu, times: null, openChoices: null, portions: null } : null } : null });
      // By name: each printed name's whole count per list (a line of the same name adds up with the
      // set's own, as the papers add up any two lines of one name): only an always-included dish may
      // rise, nothing may fall, and the choices not made stay as they were.
      const totals = (xs: string[]) => {
        const m = new Map<string, number>();
        for (const v of xs) {
          const [who, time, name, count] = v.split('|');
          const k = time === 'open' ? v : `${who}|${name}`;
          m.set(k, (m.get(k) ?? 0) + (time === 'open' ? 1 : Number(count)));
        }
        return m;
      };
      const ta = totals(a);
      const tb = totals(b);
      const keys = new Set([...ta.keys(), ...tb.keys()]);
      const rose = [...keys].filter((k) => (tb.get(k) ?? 0) > (ta.get(k) ?? 0));
      const fell = [...keys].filter((k) => (tb.get(k) ?? 0) < (ta.get(k) ?? 0));
      rec.byName = {
        roseAlways: rose.filter((k) => !k.includes('|open|') && alwaysNames.has(k.split('|')[1] ?? '')).length,
        roseOther: rose.filter((k) => k.includes('|open|') || !alwaysNames.has(k.split('|')[1] ?? '')).length,
        roseOpen: rose.filter((k) => k.includes('|open|')).length,
        fell: fell.length,
        rosePortions: rose.filter((k) => !k.includes('|open|')).reduce((s, k) => s + (tb.get(k) ?? 0) - (ta.get(k) ?? 0), 0),
      };
      // An invented party (ZZ TEST) only: the names that rose and the set's dishes, to read a name the
      // check above did not match (no person's data: an invented party and the park's menu).
      if (rec.zz) rec.zzNames = { rose: rose.map((k) => k.split('|').slice(1).join('|')), always: always.map((x) => ({ label: x.label, kitchenName: (x as Row).kitchenName ?? null })) };
      rec.diff = {
        added: added.length,
        addedAlways: added.filter(isAlways).length,
        addedOther: added.filter((v) => !isAlways(v)).length,
        removed: removed.length,
        restSame: rest(oldBlock) === rest(newBlock),
        addedNames: [...new Set(added.filter(isAlways).map((v) => v.split('|')[2]))],
      };
    }
    papers.set(rec.id, rec);
    out('Q', rec);
  }
});

// ---------------------------------------------------------------- the POS's side (as SCRUM-1132)
const parks = await db.select({ id: branch.id, operatorId: branch.operatorId, name: branch.name }).from(branch);
const opOf = new Map(parks.map((p) => [p.id.toLowerCase(), p.operatorId]));
const ev = await db.execute<{ id: string; branch_id: string; start_date: string }>(
  sql`select id::text as id, branch_id::text as branch_id, start_date::text as start_date from otoapp_v.events
       where type = 'party' and start_date >= to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD') order by start_date, id`,
);
const parties = ev.rows.filter((r) => opOf.has(r.branch_id.toLowerCase()));
out('N', {
  parties: parties.length,
  parks: [...new Set(parties.map((p) => p.branch_id))].map((b) => ({ b: b.slice(0, 8), name: parks.find((p) => p.id === b)?.name, n: parties.filter((p) => p.branch_id === b).length })),
});
const views = new Map<string, string>();
await db.transaction(async (tx) => {
  const rows = await tx.execute<{ event_id: string; view: string }>(sql`select lower(event_id) as event_id, md5(coalesce(kitchen_plan::text, '')) as view from otoapp_v.event_packages
    where party_date >= (now() at time zone 'Asia/Bangkok')::date`);
  for (const r of rows.rows) views.set(r.event_id, r.view);
});

const t0 = Date.now();
for (const p of parties) {
  const id = p.id.toLowerCase();
  const operatorId = opOf.get(p.branch_id.toLowerCase())!;
  const rec: Record<string, unknown> = { id, b: p.branch_id.slice(0, 8), d: p.start_date, view: views.get(id) ?? null };
  try {
    const read = await readPartyPlan(db, { branchId: p.branch_id, eventId: p.id });
    const k = read.kitchen;
    rec.planStatus = read.status;
    rec.kitchen = sha(k);
    rec.plan = sha(read.plan);
    rec.kitchenLines = k ? k.setMenu.length : null;
    if (k) {
      const codes = [...new Set([...k.setMenu, ...k.barItems].map((m) => m.productCode).filter((c): c is string => !!c))];
      const prep = new Map<string, 'kitchen' | 'bar' | 'none'>();
      if (codes.length) {
        const rows = await db.select().from(product).where(and(eq(product.operatorId, operatorId), inArray(product.code, codes), isNull(product.archivedAt)));
        const resolved = await resolveItemPrepStations(db, rows);
        for (const row of rows) {
          const st = resolved.get(row.id);
          if (row.code && st) prep.set(row.code, st);
        }
      }
      const docs = composePartySlips({ plan: k, partyName: 'party', location: null, prepStationOf: (code) => prep.get(code) ?? null, printedAt: '00:00' });
      rec.kitchenSlip = sha(docs.kitchen?.lines ?? null);
      rec.barSlip = sha(docs.bar?.lines ?? null);
      rec.kitchenSlipLines = docs.kitchen?.lines.length ?? 0;
    }
  } catch (e) {
    rec.planError = errOf(e);
  }
  try {
    const a = await partyBillingForOtoApp(db, { operatorId, eventId: p.id });
    rec.bill = batchItemOf(a);
    rec.billFull = sha(a);
    rec.preorder = a.adultsPreorder?.totalSatang ?? null;
    rec.total = a.quote?.totalSatang ?? a.sale?.grossSatang ?? null;
  } catch (e) {
    rec.billError = errOf(e);
  }
  out('P', rec);
}
out('TOTAL_MS', Date.now() - t0);
await closeDb();
out('DONE', { at: new Date().toISOString() });
