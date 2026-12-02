// End of Day of today at Central Floresta, READ ONLY (never Close Day): the cash line and the party
// prepayments line as the platform answers them, read through the admin's till session, and the
// End of Day screen. S.eod(label) and S.eodShot(picture) are reused by the later steps; each read
// is kept so the steps can say what moved between two reads.
const { st, save, POS } = S;
const adm = S.pos.adm;
S.platformBranchId = S.platformBranchId ?? '01a0bbdc-8c42-7753-b7e3-5ae19fb66d33';
if (!S.platformBranchId) {
  const b = await adm.api('GET', '/branches');
  const list = Array.isArray(b.body) ? b.body : (b.body?.branches ?? b.body?.items ?? []);
  const f = list.find((x) => /Central Floresta/.test(x.name ?? ''));
  S.assert.ok(f, `the platform's Central Floresta (${b.status})`);
  S.platformBranchId = f.id;
}
S.eod = async (label) => {
  S.eodDate = S.eodDate ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
  const r = await adm.api('GET', `/branches/${S.platformBranchId}/end-of-day?date=${S.eodDate}`);
  S.assert.equal(r.status, 200, `end of day ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  const line = (c) => r.body.lines.find((l) => l.channel === c)?.expectedSatang ?? 0;
  const out = { label, at: new Date().toISOString(), date: r.body.date, status: r.body.status, cashSatang: line('cash'), partyPrepaySatang: line('party_prepay'), totalExpectedSatang: r.body.totalExpectedSatang, channels: r.body.lines.map((l) => `${l.channel}:${l.expectedSatang}`) };
  st.eodReads = st.eodReads ?? [];
  st.eodReads.push(out); save();
  return out;
};
S.eodShot = async (picture, what) => {
  const page = adm.page;
  await page.goto(`${POS}/end-of-day`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForTimeout(1500);
  if (S.unlockIfLocked) await S.unlockIfLocked('adm');
  await page.getByText('Party prepayments', { exact: false }).first().waitFor({ timeout: 90000 });
  await page.waitForTimeout(2000);
  const closeVisible = await page.getByRole('button', { name: /Close Day/i }).first().isVisible().catch(() => false);
  await page.getByText('Party prepayments', { exact: false }).first().scrollIntoViewIfNeeded();
  await S.shot(page, picture, { what });
  return { closeVisible, pressed: false };
};
st.phase = '04-eod';
const before = await S.eod('before any deposit');
return { platformBranchId: S.platformBranchId, before };
