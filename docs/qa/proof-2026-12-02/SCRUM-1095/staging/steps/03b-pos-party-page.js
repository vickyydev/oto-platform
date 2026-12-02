// (a) continued: the POS party page for the same party (Events, 12 Dec) at the invented till
// "ZZ TEST SCRUM-718 path", signed in with the same admin. Its Kitchen plan card lists the BEO's
// kitchen lines with the counts the kitchen slip prints. The party read the page takes
// (`GET /api/parties/:id`, the read the slip job takes too) is saved outside the repository for the
// slip preview (03c). Read only: nothing is charged, printed or changed.
const { st, save, POS, shot, browser, need, walkNames, fs, WORK } = S;
st.phase = S.posPhase ?? '03b-pos-party-page';
const id = st.party.id;
const STATION = 'ZZ TEST SCRUM-718 path';
if (!S.pos) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const p = await ctx.newPage();
  p.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on: 'till', method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), step: st.phase }); });
  await p.goto(POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(need('STAGING_ADMIN_PHONE').replace(/^\+66/, '0'));
  await p.locator('input[type="password"]').first().fill(need('STAGING_ADMIN_PASSWORD'));
  await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = p.getByRole('heading', { name: 'Which station are you on?' });
  const deadline = Date.now() + 90000;
  let picked = false;
  while (Date.now() < deadline) {
    if (await picker.isVisible().catch(() => false)) {
      const b = p.getByRole('button', { name: STATION, exact: false }).first();
      if (await b.isVisible().catch(() => false)) { await b.click(); picked = true; break; }
    } else if (await p.locator('a[href="/parties"]').first().isVisible().catch(() => false)) break;
    await p.waitForTimeout(500);
  }
  await p.locator('a[href="/parties"]').first().waitFor({ timeout: 60000 });
  const me = await p.evaluate(async () => (await (await fetch('/api/me', { credentials: 'include' })).json()));
  walkNames(me);
  st.tillStation = { picked, stationId: me?.operatorContext?.stationId ?? null, branchId: me?.operatorContext?.branchId ?? null };
  S.pos = { ctx, page: p, picked, me };
}
const till = S.pos.page;
const partyRead = till.waitForResponse((r) => new URL(r.url()).pathname === `/api/parties/${id}` && r.request().method() === 'GET', { timeout: 180000 }).catch(() => null);
await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
if (await till.getByRole('button', { name: 'Unlock' }).isVisible()) {
  await till.locator('input[type="password"]').first().fill(S.need('STAGING_ADMIN_PASSWORD'));
  await till.getByRole('button', { name: 'Unlock' }).click();
  await till.waitForTimeout(2000);
}
await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
const days = Math.round((Date.parse(`${st.party.eventDate}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
S.assert.ok(days >= 0 && days < 60, `days ahead ${days}`);
for (let i = 0; i < days; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
const card = till.getByText('Kitchen plan', { exact: true }).first();
await card.waitFor({ timeout: 90000 });
await till.waitForTimeout(4000);
const read = await partyRead;
let body = null;
if (read) { try { body = await read.json(); } catch { body = null; } }
const tag = S.posTag ?? 'a';
if (body?.kitchenPlan) fs.writeFileSync(`${WORK}/pos-party-read-${tag}.json`, JSON.stringify({ kitchenPlan: body.kitchenPlan }, null, 2));
const cardBox = card.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
const cardText = (await cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
await card.scrollIntoViewIfNeeded();
await shot(till, `p03-pos-party-page-${tag}.png`, { what: 'the POS party page for the same party: its Kitchen plan card, the lines and counts the kitchen slip prints' });
const marg = (body?.kitchenPlan?.setMenu ?? []).filter((m) => /marg/i.test(m.name ?? m.chosenOption ?? ''));
st.pos = st.pos ?? {};
st.pos[tag] = { at: new Date().toISOString(), daysAhead: days, cardText: cardText.slice(0, 1500), margharita: marg.map((m) => ({ name: m.name, chosenOption: m.chosenOption ?? null, qty: m.qty, choiceGroup: m.choiceGroup ?? null })), kpKeys: Object.keys(body?.kitchenPlan ?? {}) };
save();
return { station: st.tillStation, ...st.pos[tag] };
