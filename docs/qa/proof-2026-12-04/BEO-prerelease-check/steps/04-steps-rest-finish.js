// a. The rest of the steps. Adults' food: Same as kids; Next. Bar and cake: bar served 14:30 typed,
// the family's own cake at 16:00 with a note; Next. Setup & table: ready by 13:30, decoration, setup
// notes; Next. Programme: "ZZ TEST Puppet show" at 15:00 run by an outside company; Next. Notes: the
// three boxes; Next opens Review. Review's Change on Notes with "Back to Review" (one Save of Notes);
// then Finish: the record opens.
const { A, st, save, raw, APP } = S;
st.phase = '04-steps-rest-finish';
const page = A.page;
const id = st.p1.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
const words = async (where) => S.posWords(page, where, page.getByTestId('beo-steps'));
// Adults' food.
await page.getByTestId('fw-adults').waitFor({ timeout: 30000 });
await page.getByTestId('fw-adults-mode').getByRole('button', { name: /Same as kids/ }).click().catch(async () => page.getByRole('button', { name: /^Same as kids$/ }).click());
await S.sleep(600);
r.adultsText = (await page.getByTestId('fw-adults').innerText()).replace(/\s+/g, ' ').slice(0, 400);
r.adultsWords = await words('Steps, Adults\' food');
r.adults = await S.nextAndWait('parts/food');
// Bar and cake.
await page.getByTestId('fw-bar').waitFor({ timeout: 30000 });
await page.getByTestId('fw-bar-time').fill('14:30');
await page.getByTestId('fw-cake-mode').getByRole('button', { name: /Own cake/ }).click();
await S.sleep(400);
await page.getByTestId('fw-cake-time').fill('16:00');
await page.getByTestId('fw-cake-note').fill('ZZ TEST the family brings a fruit cake; candles "6" (invented)');
await page.getByTestId('fw-cake-note').press('Tab');
await S.sleep(600);
r.barCakeWords = await words('Steps, Bar and cake');
r.barCake = await S.nextAndWait('parts/food');
// Setup & table.
await page.getByTestId('fw-setup').waitFor({ timeout: 30000 });
await page.getByTestId('fw-ready-by').fill('13:30');
await page.getByTestId('fw-decoration').fill('ZZ TEST blue and silver balloons (invented)');
await page.getByTestId('fw-setup-notes').fill('ZZ TEST one high chair at the table (invented)');
await page.getByTestId('fw-setup-notes').press('Tab');
await S.sleep(600);
r.setupWords = await words('Steps, Setup & table');
r.setup = await S.nextAndWait('parts/food');
// Programme.
await page.getByTestId('pw-rows').waitFor({ timeout: 60000 });
await S.sleep(800);
r.rowsAtOpen = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
await page.getByTestId('pw-add-time').fill('15:00');
await page.getByTestId('pw-add-name').fill('ZZ TEST Puppet show');
await page.getByTestId('pw-add-who').selectOption('outside');
await page.getByTestId('pw-add').click();
await page.getByTestId('pw-chosen').waitFor({ timeout: 15000 });
await page.getByTestId('pw-note').fill('ZZ TEST 30 minutes, needs a socket (invented)');
await page.getByTestId('pw-note').press('Tab');
await S.sleep(600);
r.rowsBeforeNext = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.programmeWords = await words('Steps, Programme');
r.programme = await S.nextAndWait('programme');
// Notes.
await page.getByTestId('nw-requests').waitFor({ timeout: 30000 });
await page.getByTestId('nw-requests').fill('ZZ TEST photos during the cake, please (invented)');
await page.getByTestId('nw-reminders').fill('ZZ TEST give the family the goodie bags at the end (invented)');
await page.getByTestId('nw-final').fill('ZZ TEST thank you for celebrating with us! (invented)');
await page.getByTestId('nw-final').press('Tab');
await S.sleep(600);
r.notesWords = await words('Steps, Notes');
r.notes = await S.nextAndWait('parts/notes');
r.onReview = await page.getByTestId('beo-steps-review').isVisible().catch(() => false);
r.review = {};
for (const p of ['event', 'food', 'programme', 'notes']) r.review[p] = (await txt(`beo-steps-review-${p}`)).slice(0, 700);
r.reviewWords = await words('Steps, Review');
r.reviewPic = await raw(page, 'r05-review.png');
// Change on Notes, back to Review.
await page.getByTestId('beo-steps-change-notes').click();
await page.getByTestId('nw-reminders').waitFor({ timeout: 30000 });
await S.sleep(800);
r.changeOpened = { title: await txt('beo-steps-title'), primary: await txt('beo-steps-next') };
await page.getByTestId('nw-reminders').fill('ZZ TEST give the family the goodie bags at the end (invented)\nZZ TEST ask for a review card (invented)');
await page.getByTestId('nw-reminders').press('Tab');
let before = st.writes.length;
await page.getByTestId('beo-steps-next').click();
await page.getByTestId('beo-steps-review').waitFor({ timeout: 60000 });
await S.sleep(2000);
r.backToReview = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
// Finish.
before = st.writes.length;
r.finishWords = await txt('beo-steps-next');
await page.getByTestId('beo-steps-next').click();
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
for (let i = 0; i < 40; i++) { if (!(await page.getByTestId('beo-steps').isVisible().catch(() => false))) break; await S.sleep(500); }
await S.sleep(3000);
r.finishSent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
r.header = { title: await txt('beo-record-title'), when: await txt('beo-record-when'), status: await txt('beo-record-status') };
r.toast = (await page.locator('li[data-state="open"], [role="status"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3);
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.reopened = { steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), record: await page.getByTestId('beo-record').isVisible() };
st.stepsB = r; save();
return r;
