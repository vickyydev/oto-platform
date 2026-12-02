// The POS party page for the same party: its "Kitchen plan" card lists every line of the BEO's
// kitchen plan with the count and the marks the kitchen slip prints (SCRUM-906, the platform's
// slip composer reads the same plan). The till is signed in with the staging admin at an
// existing invented till ("ZZ TEST SCRUM-718 path", as SCRUM-1094's proof did); nothing is
// charged, paid, printed or changed: the page is only read.
const { st, save, POS, shot, browser, need, walkNames } = S;
st.phase = '08-pos';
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
  S.pos = { ctx, page: p, picked };
}
const till = S.pos.page;
const partyRead = till.waitForResponse((r) => new URL(r.url()).pathname === `/api/parties/${id}` && r.request().method() === 'GET', { timeout: 120000 }).catch(() => null);
await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
const day = st.party.eventDate;
const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
S.assert.ok(days >= 0 && days < 60, `days ahead ${days}`);
for (let i = 0; i < days; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
const card = till.getByText('Kitchen plan', { exact: true }).first();
await card.waitFor({ timeout: 90000 });
await till.waitForTimeout(4000);
const read = await partyRead;
let plan = null;
if (read) { try { const b = await read.json(); plan = b?.kitchenPlan ?? b?.plan?.kitchenPlan ?? null; st.posReadKeys = Object.keys(b ?? {}); } catch { plan = null; } }
const cardBox = card.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
const cardText = (await cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
await card.scrollIntoViewIfNeeded();
const tag = S.posTag ?? 'named';
await shot(till, `p08-pos-party-page-${tag}.png`, { what: 'the POS party page for the same party: its Kitchen plan card, the lines and counts the kitchen slip prints' });
await shot(till, `p08-pos-kitchen-plan-card-${tag}.png`, { locator: cardBox, what: 'the Kitchen plan card alone' });
st.pos = st.pos ?? {};
st.pos[tag] = { at: new Date().toISOString(), daysAhead: days, cardText, setMenu: plan?.setMenu?.map((m) => ({ name: m.name, chosenOption: m.chosenOption ?? null, choiceGroup: m.choiceGroup ?? null, qty: m.qty, audience: m.audience ?? null, onTillMenu: m.onTillMenu ?? null, serviceTime: m.serviceTime ?? null })) ?? null, barItems: plan?.barItems?.map((b) => ({ name: b.name, qty: b.qty })) ?? null, cake: plan?.cake ?? null, kitchen: plan?.kitchen ?? null };
save();
return st.pos[tag];
