// Back to Review through the stepper (nothing typed on the Programme: it moves at once); Review's
// Food & Drinks now shows the setup rows (ready by 14:30, the decoration, the setup notes).
const { A, st, save, shot } = S;
st.phase = '05e-review-again';
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const before = st.writes.length;
await page.getByTestId('beo-steps-item-review').click();
await page.getByTestId('beo-steps-review').waitFor({ timeout: 60000 });
await S.sleep(2500);
const r = { sent: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`), progress: await txt('beo-steps-progress'), reviewFood: (await txt('beo-steps-review-food')).slice(0, 900) };
await page.getByTestId('beo-steps-review-food').scrollIntoViewIfNeeded();
await S.sleep(600);
await shot(page, 'p16c-review-food-after-change-1440.png', { what: 'Review again: Food & Drinks with the setup rows once Ready by is set' });
st.reads.reviewAgain = r; save();
return r;
