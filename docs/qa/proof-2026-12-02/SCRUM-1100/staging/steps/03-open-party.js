// Opens an invented party's page on the till for a session ("rec", "mgr" or "adm") and reads its
// money rows. Used by the steps that follow: S.openParty(tag, party) and S.partyRows(tag).
const { st, save, POS } = S;
S.openParty = async (tag, party) => {
  const till = S.pos[tag].page;
  await till.goto(`${POS}/parties?party=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await till.getByRole('button', { name: 'Next day' }).waitFor({ timeout: 60000 });
  const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const days = Math.round((Date.parse(`${party.eventDate}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
  S.assert.ok(Math.abs(days) < 60, `days away ${days}`);
  const button = days < 0 ? 'Previous day' : 'Next day';
  for (let i = 0; i < Math.abs(days); i++) { await till.getByRole('button', { name: button }).click(); await till.waitForTimeout(300); }
  await till.getByText(party.title, { exact: false }).first().waitFor({ timeout: 60000 });
  await till.getByText('Deposit paid', { exact: true }).first().waitFor({ timeout: 90000 });
  for (let i = 0; i < 40; i++) {
    const t = await till.getByText('Outstanding', { exact: true }).first().locator('..').innerText().catch(() => '');
    if (/฿/.test(t)) break;
    await till.waitForTimeout(1000);
  }
  await till.waitForTimeout(1500);
  return till;
};
S.partyRows = async (tag) => {
  const till = S.pos[tag].page;
  const rowText = async (label) => (await till.getByText(label, { exact: true }).first().locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  return { at: new Date().toISOString(), total: await rowText('Total'), depositPaid: await rowText('Deposit paid'), outstanding: await rowText('Outstanding') };
};
S.baht = (s) => { const m = /(-|−)?฿([\d,]+(?:\.\d+)?)/.exec(s ?? ''); return m ? Number(m[2].replace(/,/g, '')) * (m[1] ? -1 : 1) : null; };
st.phase = '03-open-party';
await S.openParty('rec', st.p1);
const rows = await S.partyRows('rec');
st.p1.posBefore = rows; save();
const takeButton = S.pos.rec.page.getByRole('button', { name: 'Take a deposit' });
const takeVisible = await takeButton.isVisible().catch(() => false);
const takeEnabled = takeVisible ? await takeButton.isEnabled().catch(() => false) : false;
await S.pos.rec.page.getByText('Deposit paid', { exact: true }).first().scrollIntoViewIfNeeded();
await S.shot(S.pos.rec.page, 'p01-pos-party-before.png', { what: 'reception at the POS: the deposit party before any deposit (Total, Deposit paid, Outstanding) and the Take a deposit button' });
return { rows, takeVisible, takeEnabled };
