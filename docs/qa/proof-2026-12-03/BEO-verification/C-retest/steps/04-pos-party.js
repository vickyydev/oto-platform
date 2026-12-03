// Defines S.posParty(tag, party, opts): the POS party page of an invented party at the invented till
// for a till session ("rec", "mgr", "adm"), on the party's own day (the day arrows), as a person
// opens it; waits until the Party bill shows its figures and the Kitchen plan card shows the plan;
// returns the cards' words, the money rows, the time the figures took to show (from the page load),
// and the till's own read of the party (GET /api/parties/:id, the read the slips job takes too).
// Read only: the page's own Settle preview on load is a read.
const { st, save, POS } = S;
S.cardText = async (page, title) => {
  const t = page.getByText(title, { exact: true }).first();
  if (!(await t.isVisible().catch(() => false))) return null;
  return (await t.locator('xpath=ancestor::div[contains(@class,"rounded")][1]').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n').trim();
};
// Harness change (attempt-02): a missing row answers at once, never after Playwright's 30 s wait.
S.rowText = async (page, label) => { const t = page.getByText(label, { exact: true }).first(); if (!(await t.count())) return ''; return (await t.locator('..').innerText({ timeout: 3000 }).catch(() => '')).replace(/\s+/g, ' ').trim(); };
S.baht = (s) => { const m = /(-|−)?฿\s?([\d,]+(?:\.\d+)?)/.exec(s ?? ''); return m ? Number(m[2].replace(/,/g, '')) * (m[1] ? -1 : 1) : null; };
S.posParty = async (tag, party, opts = {}) => {
  const ses = await S.posSession(tag);
  const till = ses.page;
  const reads = [];
  const onResponse = async (r) => {
    try {
      const u = new URL(r.url());
      if (r.request().method() === 'GET' && u.pathname.toLowerCase() === `/api/parties/${party.id}`.toLowerCase()) reads.push({ at: Date.now(), status: r.status(), body: await r.json() });
    } catch { /* not JSON */ }
  };
  till.on('response', onResponse);
  const t0 = Date.now();
  await till.goto(`${POS}/parties?party=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
  if (await till.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => false)) { await S.unlockIfLocked(tag); }
  await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
  const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const days = Math.round((Date.parse(`${party.eventDate}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
  S.assert.ok(Math.abs(days) < 60, `days away ${days}`);
  const button = days < 0 ? 'Previous day' : 'Next day';
  for (let i = 0; i < Math.abs(days); i++) { await till.getByRole('button', { name: button }).click(); await till.waitForTimeout(250); }
  await till.getByText(party.title, { exact: false }).first().waitFor({ timeout: 60000 });
  let figuresMs = null;
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const out = await S.rowText(till, 'Outstanding');
    const noq = await till.getByText(/no quote|cannot price|can't price|not priced/i).first().isVisible().catch(() => false);
    if (/฿/.test(out) || (opts.noQuote && noq)) { figuresMs = Date.now() - t0; break; }
    await till.waitForTimeout(200);
  }
  // The kitchen card waits for the plan the read brought (not its title alone).
  for (let i = 0; i < 60; i++) {
    const k = await S.cardText(till, 'Kitchen plan');
    if (k && k.split('\n').length > 3) break;
    await till.waitForTimeout(1000);
  }
  await till.waitForTimeout(1200);
  till.off('response', onResponse);
  const last = reads[reads.length - 1] ?? null;
  if (last) S.walkNames(last.body);
  const page = {
    at: new Date().toISOString(), tag, days, figuresMs,
    bill: await S.cardText(till, 'Party bill'),
    kitchen: await S.cardText(till, 'Kitchen plan'),
    eventInfo: await S.cardText(till, 'Event info'),
    rows: { total: await S.rowText(till, 'Total'), depositPaid: await S.rowText(till, 'Deposit paid'), outstanding: await S.rowText(till, 'Outstanding') },
    buttons: (await till.getByRole('button').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => /deposit|balance|settle|edit party|refund/i.test(t)),
    read: last ? { status: last.status, plan: last.body?.kitchenPlan ?? null, programme: last.body?.programme ?? null, party: last.body?.party ?? null } : null,
  };
  return { till, page };
};
st.phase = '04-pos-party-defined';
return 'S.posParty defined';
