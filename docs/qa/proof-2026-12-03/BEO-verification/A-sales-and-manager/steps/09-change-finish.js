// 2g. Review's Change on Notes: the Notes step opens with "Back to Review"; a word added to the
// reminders; back to Review (one Save of Notes); then Finish: the record opens.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '09-change-finish';
const page = A.page;
const id = st.party.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.getByTestId('beo-steps-change-notes').click();
await page.getByTestId('nw-reminders').waitFor({ timeout: 30000 });
await S.sleep(800);
r.changeOpened = { kicker: await txt('beo-steps-kicker'), title: await txt('beo-steps-title'), primary: await txt('beo-steps-next') };
await page.getByTestId('nw-reminders').fill('ZZ TEST give the family the goodie bags at the end (invented)\nZZ TEST ask for a review card (invented)');
await page.getByTestId('nw-reminders').press('Tab');
let before = st.writes.length;
await page.getByTestId('beo-steps-next').click();
await page.getByTestId('beo-steps-review').waitFor({ timeout: 60000 });
await S.sleep(2000);
r.backToReview = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.notesReview = (await txt('beo-steps-review-notes')).slice(0, 500);
before = st.writes.length;
r.finishWords = await txt('beo-steps-next');
await page.getByTestId('beo-steps-next').click();
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
for (let i = 0; i < 40; i++) { if (!(await page.getByTestId('beo-steps').isVisible().catch(() => false))) break; await S.sleep(500); }
await S.sleep(3000);
r.finishSent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.header = { title: await txt('beo-record-title'), when: await txt('beo-record-when'), status: await txt('beo-record-status') };
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.reopened = { steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), record: await page.getByTestId('beo-record').isVisible() };
st.finish = r; save();
return r;
