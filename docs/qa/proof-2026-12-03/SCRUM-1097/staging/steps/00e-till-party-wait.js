// Harness change made during the run (attempt-02, after the first reading of the not-chosen state
// caught the Kitchen plan card while the page was still reading the plan: the title alone): the till
// party reader now waits until the card shows the plan the read brought (more than its title, and the
// plan's first line or the cake), up to two minutes, before the card is read or pictured. Nothing
// else changes; the page is still only read.
const { st, fs, WORK, POS, need, walkNames, assert } = S;
S.tillParty = async (id, eventDate, tag) => {
  const { page: till } = await S.tillSession();
  const partyRead = till.waitForResponse((r) => new URL(r.url()).pathname === `/api/parties/${id}` && r.request().method() === 'GET', { timeout: 180000 }).catch(() => null);
  await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
  if (await till.getByRole('button', { name: 'Unlock' }).isVisible()) {
    await till.locator('input[type="password"]').first().fill(need('STAGING_ADMIN_PASSWORD'));
    await till.getByRole('button', { name: 'Unlock' }).click();
    await till.waitForTimeout(2000);
    st.tillUnlocked = (st.tillUnlocked ?? 0) + 1;
  }
  await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
  const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const days = Math.round((Date.parse(`${eventDate}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
  assert.ok(days >= 0 && days < 60, `days ahead ${days}`);
  for (let i = 0; i < days; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
  const read = await partyRead;
  let body = null;
  if (read) { try { body = await read.json(); } catch { body = null; } }
  walkNames(body);
  if (body) fs.writeFileSync(`${WORK}/pos-party-read-${tag}.json`, JSON.stringify({ kitchenPlan: body.kitchenPlan ?? null, plan: body.plan ?? null, location: body.location ?? body.party?.location ?? null }, null, 2));
  const card = till.getByText('Kitchen plan', { exact: true }).first();
  await card.waitFor({ timeout: 90000 });
  const cardBox = card.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
  const kp = body?.kitchenPlan ?? null;
  const first = kp?.setMenu?.[0]?.name ?? (kp?.cake ? 'Cake' : null) ?? 'Slips print';
  const deadline = Date.now() + 120000;
  let cardText = '';
  while (Date.now() < deadline) {
    cardText = (await cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
    if (cardText.split('\n').length > 2 && cardText.toLowerCase().includes(String(first).toLowerCase().slice(0, 12))) break;
    await till.waitForTimeout(1000);
  }
  await till.waitForTimeout(1500);
  cardText = (await cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
  await card.scrollIntoViewIfNeeded();
  return { till, body, card, cardBox, cardText, days };
};
return 'tillParty waits for the plan on the card';
