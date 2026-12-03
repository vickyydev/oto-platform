// SCRUM-1129, before and after the release, read-only (the SCRUM-1100 step 04 with a clock). The Events
// page at Central Floresta, December 2026: the time from opening the page to the POS's figures showing
// for the park chosen, and
// - the calendar's month totals (Total Revenue, Deposits Collected), photographed alone (no names);
// - the page's own reads caught as they arrive (its events and its ONE batch read of the POS);
// - every December party of the park asked of the POS one by one (the billing answer the record and
//   the POS party page read), compared with the batch, and the month totals worked out from those
//   single answers compared with what the page shows;
// - three ZZ TEST cards in the list (search "ZZ TEST"), each photographed, then each party's POS
//   page at the invented till "ZZ TEST SCRUM-718 path" (reception), Total / Deposit paid /
//   Outstanding, photographed beside it.
const { st, save, A, APP } = S;
st.phase = 'p1-events-page';
const page = A.page;
const floresta = { id: '6427e84d-723f-4dbd-be58-8ef89cf7dc99' };
const caught = { events: null, batch: [], asked: [] };
const opened = Date.now();
const onRequest = (r) => { const u = new URL(r.url()); if (u.pathname === '/api/till-billing/parties') { caught.asked.push(r.url()); (caught.askedAt ??= []).push(Date.now() - opened); } };
const onResponse = async (r) => {
  try {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/events' && r.request().method() === 'GET') caught.events = { url: u.search, body: await r.json() };
    if (u.pathname === '/api/till-billing/parties') caught.batch.push({ url: r.url(), status: r.status(), answeredAtMs: Date.now() - opened, ids: (u.searchParams.get('eventIds') ?? '').split(',').filter(Boolean).length, body: await r.json().catch(() => null) });
  } catch { /* a body that is not JSON is left */ }
};
page.on('request', onRequest);
page.on('response', onResponse);
await page.setViewportSize({ width: 1440, height: 1000 });
const t0 = Date.now();
await page.goto(`${APP}/studio/events/calendar`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('stat-revenue').waitFor({ timeout: 90000 });
const branchTrigger = page.getByTestId('select-branch-filter');
await branchTrigger.click();
await page.getByRole('option', { name: /Central Floresta/ }).click();
await S.sleep(1500);
const month = (await page.locator('h2').filter({ hasText: /\d{4}$/ }).first().innerText()).trim();
S.assert.match(month, /December 2026/);
// The page's last read (the park chosen) answered: its reads take turns on the server, so it may
// follow the first park's read by some seconds.
const lastAsked = () => caught.asked[caught.asked.length - 1];
for (let i = 0; i < 120; i++) {
  const t = await page.getByTestId('stat-revenue').innerText();
  const last = lastAsked();
  if (last && caught.batch.some((b) => b.url === last && b.status === 200) && !/Reading the POS/.test(t)) break;
  await S.sleep(1000);
}
const figuresShownMs = Date.now() - t0;
await S.sleep(2000);
caught.waitedFor = { asked: caught.asked.length, answered: caught.batch.length };
const stat = async (id) => (await page.getByTestId(`stat-${id}`).innerText()).replace(/\s+/g, ' ').trim();
const shown = { events: await stat('events'), revenue: await stat('revenue'), deposits: await stat('deposits'), confirmed: await stat('confirmed') };
await S.shot(page, `${S.ATTEMPT}-events-december-totals.png`, { locator: page.getByTestId('stat-events').locator('..'), what: 'the Events page, Central Floresta, December 2026: the month totals from the POS' });
// The page's reads, and the month as the page counts it (camps included in the calendar).
S.assert.ok(caught.events, 'the page read its events');
const batch = caught.batch.find((b) => b.url === lastAsked() && b.status === 200)?.body;
S.assert.ok(batch?.parties, 'the page read the POS once for its window');
const all = caught.events.body;
const dec = all.filter((e) => e.branchId === floresta.id && /^2026-12-/.test(e.eventDate) && !e.isArchived);
const party = (t) => ['birthday', 'private_event', 'school_group'].includes(t);
const thb = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const appDep = (e) => (e.billing?.depositPaid ? thb(e.billing?.depositPaidAmount) || thb(e.billing?.prepaymentReceived) : thb(e.billing?.prepaymentReceived));
// Each December party asked alone (the record's and the POS party page's answer).
const single = {};
for (const e of dec.filter((x) => party(x.eventType))) {
  const r = await A.call('GET', `/events/${e.id}/beo/till-billing`);
  const b = r.body?.billing;
  const fig = r.body?.status === 'ok' ? (b?.state === 'quote' && b.quote ? { state: 'quote', totalSatang: b.quote.totalSatang, depositSatang: b.quote.depositSatang, stillSatang: b.quote.balanceSatang } : b?.state === 'sale' && b.sale ? { state: 'sale', totalSatang: b.sale.grossSatang, depositSatang: b.sale.depositSatang, stillSatang: b.sale.outstandingSatang } : null) : null;
  single[e.id] = { status: r.body?.status ?? r.status, fig };
}
const rows = [];
const work = { revenue: 0, deposits: 0, stand: 0, unknownRev: 0, unknownDep: 0, confirmed: 0 };
for (const e of dec) {
  const zz = /^ZZ TEST/i.test(e.title ?? '');
  if (!party(e.eventType)) {
    work.revenue += thb(e.billing?.totalCalculated) * 100; if (e.billing?.depositPaid) { work.deposits += thb(e.billing?.depositPaidAmount) * 100; work.confirmed += 1; }
    rows.push({ zz, title: zz ? e.title : null, type: e.eventType, day: e.eventDate, own: true });
    continue;
  }
  const p = batch.parties[e.id];
  const s = single[e.id];
  const same = p?.status === 'ok' && s?.fig ? p.totalSatang === s.fig.totalSatang && p.depositSatang === s.fig.depositSatang && p.stillToPaySatang === s.fig.stillSatang : (p?.status !== 'ok' && !s?.fig);
  rows.push({ zz, title: zz ? e.title : null, type: e.eventType, day: e.eventDate, batch: p ? (p.status === 'ok' ? { total: p.totalSatang, deposit: p.depositSatang, still: p.stillToPaySatang, state: p.state } : { status: p.status }) : null, single: s?.fig ?? { status: s?.status ?? null }, batchEqualsSingle: same });
  if (s?.fig) { work.revenue += s.fig.totalSatang; work.deposits += s.fig.depositSatang; if (s.fig.depositSatang > 0) work.confirmed += 1; continue; }
  work.stand += 1;
  const t = thb(e.billing?.totalCalculated); const d = appDep(e);
  if (t > 0) work.revenue += t * 100; else work.unknownRev += 1;
  if (d > 0) { work.deposits += d * 100; work.confirmed += 1; } else work.unknownDep += 1;
}
const baht = (s) => `฿${Math.round(s / 100).toLocaleString('en-US')}`;
const expected = {
  events: dec.length,
  revenue: work.unknownRev > 0 && work.revenue === 0 ? 'POS not reachable' : baht(work.revenue),
  deposits: work.unknownDep > 0 && work.deposits === 0 ? 'POS not reachable' : baht(work.deposits),
  confirmed: work.confirmed, estimateMarked: work.stand > 0,
};
const check = {
  eventsEqual: shown.events.includes(String(expected.events)),
  revenueEqual: shown.revenue.includes(expected.revenue),
  depositsEqual: shown.deposits.includes(expected.deposits),
  confirmedEqual: shown.confirmed.includes(String(expected.confirmed)),
  everyBatchEqualsSingle: rows.filter((r) => 'batchEqualsSingle' in r).every((r) => r.batchEqualsSingle),
};
// The three cards for the next step: invented parties the POS answered, the counter deposit party first.
// SCRUM-1129: one card, the party with a package, a typed deposit and an open bill first.
const order = (t) => (/SCRUM-1100 typed/.test(t) ? 0 : /SCRUM-1100 cards/.test(t) ? 1 : 2);
st.cardPicks = dec
  .filter((e) => /^ZZ TEST/i.test(e.title ?? '') && party(e.eventType) && batch.parties[e.id]?.status === 'ok' && batch.parties[e.id]?.state !== 'sale')
  .sort((a, b) => order(a.title) - order(b.title) || (a.eventDate < b.eventDate ? -1 : 1))
  .slice(0, 3)
  .map((e) => ({ id: e.id, title: e.title, eventDate: e.eventDate }));
// The park's own figures stay on this computer, outside the repository.
S.fs.writeFileSync(`${S.PRIVATE}/events-page-${S.ATTEMPT}.json`, JSON.stringify({ at: new Date().toISOString(), shown, expected, rows }, null, 1));
st.eventsPage = { figuresShownMs, askedAtMs: caught.askedAt ?? [], batchReads: caught.batch.map((b) => ({ status: b.status, ids: b.ids, answeredAtMs: b.answeredAtMs })), picks: st.cardPicks.map((p) => `${p.title} ${p.eventDate}`), month, shown, expected, check, parties: rows.length, tillParties: Object.keys(single).length, posAnswered: Object.values(single).filter((s) => s.fig).length, zzRows: rows.filter((r) => r.zz) };
save();
page.off('response', onResponse);
page.off('request', onRequest);
return st.eventsPage;
