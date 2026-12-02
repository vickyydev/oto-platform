// Party Details again in a tall window, so the BEO accordion item shows whole: its title, the
// page's Edit BEO, and Event, Food & Drinks, Programme, Notes and Money read-only.
const { A, st, save, APP, shot } = S;
st.phase = '07b-party-details-tall';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 3400 });
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const trigger = page.getByTestId('accordion-beo-record');
await trigger.waitFor({ timeout: 90000 });
await trigger.click();
const details = page.getByTestId('beo-record-details');
await details.waitFor({ timeout: 60000 });
for (let i = 0; i < 40; i++) { const t = await details.innerText().catch(() => ''); if (t && !/Reading the POS/.test(t)) break; await S.sleep(1000); }
await S.sleep(1500);
await page.evaluate(() => window.scrollTo(0, 0));
await shot(page, 'p10-party-details-beo.png', { what: 'Party Details with the BEO accordion open: Edit BEO and the record\'s parts read-only' });
const money = (await details.innerText()).replace(/\s+/g, ' ');
st.partyDetailsTall = { at: new Date().toISOString(), hasMoney: /Money/.test(money), hasFamilyLinks: /Family links/.test(money) };
await page.setViewportSize({ width: 1440, height: 1000 });
save();
return st.partyDetailsTall;
