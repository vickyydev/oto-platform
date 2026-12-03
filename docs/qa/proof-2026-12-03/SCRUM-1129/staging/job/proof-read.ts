// SCRUM-1129 proof read, run as a one-off job on the api image (cwd apps/api). READ ONLY:
// the pool's every transaction is read only (checked first; the job stops if it is not).
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getDb, closeDb, branch } from '@oto/db';
import { partyBillingForOtoApp, partyBillingBatchForOtoApp, batchItemOf } from './src/services/party-billing';

const MODE = process.argv[2] === 'after' ? 'after' : 'before';
const FROM = '2026-12-01';
const TO = '2027-01-31';
const u = new URL(String(process.env.DATABASE_URL));
u.searchParams.set('options', '-c default_transaction_read_only=on');
const db = getDb(u.toString(), { max: 2, statementTimeoutMs: 120000, applicationName: 'scrum-1129-proof-read' });
const out = (tag: string, v: unknown) => console.log(`${tag}|${JSON.stringify(v)}`);
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
const errOf = (e: unknown) => {
  const x = e as { code?: string; name?: string; statusCode?: number; message?: string };
  return { error: String(x?.code ?? x?.name ?? 'Error'), status: x?.statusCode ?? null, msg: String(x?.message ?? '').slice(0, 160) };
};

const ro = await db.execute<{ default_transaction_read_only: string }>(sql`show default_transaction_read_only`);
out('RO', ro.rows[0]);
if (ro.rows[0]?.default_transaction_read_only !== 'on') throw new Error('not read only: stopping');
out('MODE', { mode: MODE, at: new Date().toISOString() });

const parks = await db.select({ id: branch.id, operatorId: branch.operatorId, name: branch.name }).from(branch);
const opOf = new Map(parks.map((p) => [p.id.toLowerCase(), p.operatorId]));
const ev = await db.execute<{ id: string; branch_id: string; start_date: string }>(
  sql`select id::text as id, branch_id::text as branch_id, start_date from otoapp_v.events where type = 'party' and start_date >= ${FROM} and start_date <= ${TO} order by start_date, id`,
);
const parties = ev.rows.filter((r) => opOf.has(r.branch_id.toLowerCase()));
out('N', {
  parties: parties.length,
  parks: [...new Set(parties.map((p) => p.branch_id))].map((b) => ({ b: b.slice(0, 8), name: parks.find((p) => p.id === b)?.name, n: parties.filter((p) => p.branch_id === b).length })),
});

// 1. Today's single read, party by party (the record's read; unchanged by the release).
let t0 = Date.now();
for (const p of parties) {
  const t = Date.now();
  let rec: Record<string, unknown>;
  try {
    const a = await partyBillingForOtoApp(db, { operatorId: opOf.get(p.branch_id.toLowerCase())!, eventId: p.id });
    rec = { item: batchItemOf(a), full: sha(a) };
  } catch (e) {
    rec = errOf(e);
  }
  out('S', { id: p.id, b: p.branch_id.slice(0, 8), d: p.start_date, ms: Date.now() - t, ...rec });
}
out('SINGLE_TOTAL_MS', Date.now() - t0);

// 2. The batch read, in sets of one operator, at most 200 parties within 28 days.
const chunksOf = <T extends { start_date: string }>(list: T[], size: number, days: number): T[][] => {
  const chunks: T[][] = [];
  let cur: T[] = [];
  for (const p of [...list].sort((a, b) => a.start_date.localeCompare(b.start_date))) {
    const first = cur[0] ? Date.parse(`${cur[0].start_date}T00:00:00Z`) : 0;
    if (cur.length > 0 && (cur.length >= size || (Date.parse(`${p.start_date}T00:00:00Z`) - first) / 86400000 > days)) {
      chunks.push(cur);
      cur = [];
    }
    cur.push(p);
  }
  if (cur.length) chunks.push(cur);
  return chunks;
};
const ops = [...new Set(parties.map((p) => opOf.get(p.branch_id.toLowerCase())!))];
t0 = Date.now();
for (const op of ops) {
  for (const chunk of chunksOf(parties.filter((p) => opOf.get(p.branch_id.toLowerCase()) === op), 200, 28)) {
    const t = Date.now();
    try {
      const ans = await partyBillingBatchForOtoApp(db, { operatorId: op, eventIds: chunk.map((p) => p.id) });
      for (const it of ans.parties) out('B', { id: it.eventId, item: it });
      out('BT', { n: chunk.length, found: ans.parties.length, notFound: ans.notFound, ms: Date.now() - t });
    } catch (e) {
      out('BERR', { n: chunk.length, ms: Date.now() - t, ...errOf(e) });
    }
  }
}
out('BATCH_TOTAL_MS', Date.now() - t0);

// 3. The Events page's window at Central Floresta (30 Nov to 3 Jan), asked as the HR app asks:
//    reads of at most 8 parties, one after another; three runs.
const cf = parks.find((p) => /floresta/i.test(p.name));
if (cf) {
  const w = await db.execute<{ id: string; start_date: string }>(
    sql`select id::text as id, start_date from otoapp_v.events where type = 'party' and branch_id = ${cf.id}::uuid and start_date >= '2026-11-30' and start_date <= '2027-01-03' and not archived order by start_date, id`,
  );
  for (let run = 1; run <= 3; run += 1) {
    const t = Date.now();
    const reads: number[] = [];
    for (const chunk of chunksOf(w.rows, 8, 28)) {
      const r = Date.now();
      try {
        await partyBillingBatchForOtoApp(db, { operatorId: cf.operatorId, eventIds: chunk.map((p) => p.id) });
      } catch (e) {
        out('WERR', errOf(e));
      }
      reads.push(Date.now() - r);
    }
    out('WINDOW', { run, parties: w.rows.length, reads, ms: Date.now() - t });
  }

  // 4. EXPLAIN of the money read's statement for the window (with and without the compiler),
  //    and of today's single read of one party.
  const rel = (plan: unknown, acc = new Set<string>()): Set<string> => {
    if (plan && typeof plan === 'object') {
      const o = plan as Record<string, unknown>;
      if (typeof o['Relation Name'] === 'string') acc.add(o['Relation Name'] as string);
      for (const v of Object.values(o)) if (v && typeof v === 'object') rel(v, acc);
    }
    return acc;
  };
  const sum = (label: string, rows: { 'QUERY PLAN': unknown }[]) => {
    const j = (rows[0]?.['QUERY PLAN'] as Record<string, unknown>[])[0] as Record<string, unknown>;
    const jit = j['JIT'] as { Functions?: number; Timing?: { Total?: number } } | undefined;
    out('EXPLAIN', {
      label,
      planningMs: j['Planning Time'],
      executionMs: j['Execution Time'],
      totalCost: (j['Plan'] as Record<string, unknown>)['Total Cost'],
      jit: jit ? { functions: jit.Functions, totalMs: jit.Timing?.Total } : null,
      relations: [...rel(j['Plan'])].sort(),
    });
  };
  const ids = w.rows.map((r) => r.id.toLowerCase());
  const moneyStatement = sql`explain (analyze, buffers, format json)
    select event_id::text as event_id, core_branch_id::text as branch_id, party_date::text as party_date,
           start_time::text as start_time, end_time::text as end_time, package, counts, add_ons,
           entertainment, set_menu, bar_items, kitchen, settlement, kitchen_plan
      from otoapp_v.event_packages
     where core_branch_id = ${cf.id}::uuid and lower(event_id::text) in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`;
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local jit = off`);
    sum('money read, window, compiler off (as the release runs it)', (await tx.execute<{ 'QUERY PLAN': unknown }>(moneyStatement)).rows);
  });
  await db.transaction(async (tx) => {
    sum('money read, window, compiler at its default', (await tx.execute<{ 'QUERY PLAN': unknown }>(moneyStatement)).rows);
  });
  const one = ids[0];
  if (one) {
    await db.transaction(async (tx) => {
      const r = await tx.execute<{ 'QUERY PLAN': unknown }>(sql`explain (analyze, buffers, format json)
        select event_id::text as event_id, core_branch_id::text as branch_id, party_date::text as party_date,
               start_time::text as start_time, end_time::text as end_time, package, counts, add_ons,
               entertainment, set_menu, bar_items, kitchen, settlement,
               to_jsonb(ep) -> 'kitchen_plan' as kitchen_plan, to_jsonb(ep) -> 'programme' as programme
          from otoapp_v.event_packages ep
         where core_branch_id = ${cf.id}::uuid and lower(event_id::text) = ${one}`);
      sum("today's single read of one party (getEventPackage, unchanged)", r.rows);
    });
  }
}
await closeDb();
out('DONE', { at: new Date().toISOString() });
