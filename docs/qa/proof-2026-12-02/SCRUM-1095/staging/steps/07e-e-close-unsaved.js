// (e) closed: the window still holds the cancelled change (French fries 3). Cancel asks the leave
// question; "Close without saving" drops the window and the device's copy, so nothing is billed and
// the next page load offers nothing.
const { A, st, save } = S;
st.phase = '07e-e-close-unsaved';
const id = st.party.id;
const page = A.page;
await page.getByTestId('beo-window-cancel').click();
await page.getByTestId('beo-record-leave-question').waitFor({ timeout: 30000 });
const words = (await page.getByTestId('beo-record-leave-question').innerText()).replace(/\s+/g, ' ').trim();
await page.getByTestId('beo-record-leave-discard').click();
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 30000 });
await S.sleep(800);
const keys = await page.evaluate(() => { try { return Object.keys(localStorage).filter((k) => k.startsWith('beo-window-draft:')).length; } catch { return -1; } });
const stored = (await A.call('GET', `/events/${id}/beo`)).body;
const fries = (stored.kitchenPlan?.menus?.kids ?? []).find((l) => l.id === st.extra.id);
st.e5 = { at: new Date().toISOString(), leaveQuestion: words.slice(0, 300), draftsLeft: keys, friesStored: fries?.quantity ?? null };
save();
return st.e5;
