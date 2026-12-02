// The read-only Party Details page (/core/events/:id) where the park has the switch on: the
// accordion item "BEO" with the record's parts read-only, and Edit BEO for an administrator.
const { A, st, save, APP, shot } = S;
st.phase = '07-party-details';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const trigger = page.getByTestId('accordion-beo-record');
await trigger.waitFor({ timeout: 90000 });
await trigger.click();
const details = page.getByTestId('beo-record-details');
await details.waitFor({ timeout: 60000 });
for (let i = 0; i < 40; i++) {
  const t = await details.innerText().catch(() => '');
  if (t && !/Reading the POS/.test(t)) break;
  await S.sleep(1000);
}
await S.sleep(1500);
const r = {
  at: new Date().toISOString(),
  editBeoShown: await page.getByRole('link', { name: /Edit BEO/ }).first().isVisible().catch(() => false) || await page.getByRole('button', { name: /Edit BEO/ }).first().isVisible().catch(() => false),
  text: (await details.innerText()).replace(/\s+/g, ' ').trim().slice(0, 1500),
};
st.partyDetails = r; save();
await details.scrollIntoViewIfNeeded();
await shot(page, 'p10-party-details-beo.png', { fullPage: true, what: 'Party Details with the BEO accordion open: the record\'s parts read-only' });
return { ...r, text: r.text.slice(0, 700) };
