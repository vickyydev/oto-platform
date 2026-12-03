// 2f. The Programme step: "ZZ TEST Magician" at 15:00 run by an outside company with a note; then a
// typed moment "Birthday cake" at 16:00, the same minute as the cake: the window offers to add the
// words to the Cake moment, accepted. Next saves the programme. The Notes step: requests for the
// team, a reminder and the final message to the family. Next opens Review.
const { st, save, shot } = S;
const A = S.A;
st.phase = '08-programme-notes';
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
await page.getByTestId('pw-rows').waitFor({ timeout: 60000 });
await S.sleep(800);
r.rowsAtOpen = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
await page.getByTestId('pw-add-time').fill('15:00');
await page.getByTestId('pw-add-name').fill('ZZ TEST Magician show');
await page.getByTestId('pw-add-who').selectOption('outside');
await page.getByTestId('pw-add').click();
await page.getByTestId('pw-chosen').waitFor({ timeout: 15000 });
r.magician = { title: await txt('pw-chosen-title'), source: await txt('pw-chosen-source'), outside: await page.getByTestId('pw-outside').isChecked().catch(() => null) };
await page.getByTestId('pw-note').fill('ZZ TEST 30 minutes, needs a table and a socket (invented)');
await page.getByTestId('pw-add-time').fill('16:00');
await page.getByTestId('pw-add-name').fill('Birthday cake');
await page.getByTestId('pw-add').click();
const same = page.getByTestId('pw-add-same');
r.sameShown = await same.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
r.sameWords = r.sameShown ? (await same.innerText()).replace(/\s+/g, ' ').trim() : null;
if (r.sameShown) {
  await same.scrollIntoViewIfNeeded();
  await shot(page, 'a08-step-programme-same-moment.png', { what: 'Programme step: "Birthday cake" at 16:00 offered as words on the Cake moment' });
  await page.getByTestId('pw-add-same-words').click();
  await S.sleep(600);
}
r.rowsBeforeNext = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
r.programme = await S.nextAndWait('programme');
// Notes.
await page.getByTestId('nw-requests').waitFor({ timeout: 30000 });
await page.getByTestId('nw-requests').fill('ZZ TEST the mother asks for photos during the cake (invented)');
await page.getByTestId('nw-reminders').fill('ZZ TEST give the family the goodie bags at the end (invented)');
await page.getByTestId('nw-final').fill('ZZ TEST thank you for celebrating with us! (invented)');
await page.getByTestId('nw-final').press('Tab');
await S.sleep(600);
r.notesHelp = (await page.getByTestId('beo-window-notes-fields').innerText()).replace(/\s+/g, ' ').slice(0, 700);
r.notes = await S.nextAndWait('parts/notes');
r.onReview = await page.getByTestId('beo-steps-review').isVisible().catch(() => false);
r.review = {};
for (const p of ['event', 'food', 'programme', 'notes']) r.review[p] = (await txt(`beo-steps-review-${p}`)).slice(0, 900);
await shot(page, 'a09-review.png', { what: 'Review: each part with its Change link, Finish', fullPage: true });
st.progNotes = r; save();
return r;
