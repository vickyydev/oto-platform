// The record of the party after the clean-up: Food & Drinks as it was at step 01.
const { A, st, save, APP, shot } = S;
st.phase = '09b-record-after';
const page = A.page;
await page.goto(`${APP}/studio/events/list?beo=${st.party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-food').click().catch(() => {});
await S.sleep(2500);
await shot(page, 'p10-record-after-cleanup.png', { what: 'the record after the clean-up: no allergy recorded, no set menu, nothing for the kitchen, as at step 01' });
save();
return (await page.getByTestId('beo-record').innerText()).replace(/\s+/g, ' ').slice(0, 700);
