// (e) The phone till's party page (390 × 844, reception, a FRESH context at the invented till),
// READ ONLY, for (a) the no-package party and (b) the settled party: the bill card, its rows, the
// Due badge and the main button.
const { st, save, raw } = S;
// Signing in picks the till (a session write); every read after that is read-only.
S.readOnly = false;
await S.posSession('phone');
S.readOnly = true;
const out = {};
for (const [key, party, settled] of [['a', st.NP, false], ['b', st.B, true]]) {
  if (!party) { out[key] = 'no party'; continue; }
  st.phase = `06-e-phone-${key}`;
  const { till, page } = await S.phoneParty(party, { settled });
  await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
  await raw(till, `e-phone-${key}-bill.png`);
  const btn = till.getByRole('button', { name: /Cannot be settled yet|Fully paid|Take payment|Not settled|Settlement open/ }).first();
  page.mainButton = { text: (await btn.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), disabled: await btn.isDisabled().catch(() => null) };
  page.underButton = (await btn.locator('xpath=following-sibling::p[1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  await till.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  await till.getByText('Party bill', { exact: true }).first().evaluate((el) => el.closest('.overflow-y-auto, .overflow-auto')?.scrollTo(0, 0)).catch(() => {});
  await raw(till, `e-phone-${key}-top.png`);
  out[key] = page;
  st.items[`e-${key}`] = page; save();
}
return out;
