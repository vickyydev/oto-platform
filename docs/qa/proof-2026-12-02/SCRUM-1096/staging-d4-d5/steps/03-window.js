// The record at 1440 wide (the switch is on at Central Floresta): the Programme part as it reads
// now, then Edit opens the Programme window. In the window, as a sales host would: "ZZ TEST
// Magician" at 15:00 run by an outside company, then two staff on it (a role and its number);
// "Birthday cake" at 16:00, which the window answers with the offer to add the words to the Cake
// moment, accepted; words on Guests arrive. The Save is step 04.
await S.mustRun();
const { A, st, save, APP, shot } = S;
st.phase = '03-window';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const rec = page.getByTestId('beo-record');
await rec.waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-programme').click();
await page.getByTestId('beo-record-programme-rows').waitFor({ timeout: 60000 });
await S.sleep(1500);
const partRows = async () => (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
st.reads.partBefore = await partRows(); save();
await shot(page, 'p02-record-programme-before.png', { what: 'the record\'s Programme part before the window: one row per moment, the kids\' food and the bar one row at 14:45' });

await page.getByTestId('beo-record-edit-programme').click();
const win = page.getByTestId('beo-window-programme');
await win.waitFor({ timeout: 60000 });
await page.getByTestId('pw-rows').waitFor({ timeout: 30000 });
await S.sleep(800);
st.reads.windowOpen = (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()); save();
await shot(page, 'p03-window-open.png', { what: 'the Programme window as it opens' });

// 1. ZZ TEST Magician at 15:00, an outside company.
await page.getByTestId('pw-add-time').fill('15:00');
await page.getByTestId('pw-add-name').fill('ZZ TEST Magician');
await page.getByTestId('pw-add-who').selectOption('outside');
await page.getByTestId('pw-add').click();
const chosen = page.getByTestId('pw-chosen');
await chosen.waitFor({ timeout: 15000 });
S.assert.match(await page.getByTestId('pw-chosen-title').innerText(), /15:00 · ZZ TEST Magician/);
// Two staff: a role, then its number up to 2.
const roleOptions = await page.getByTestId('pw-person-add').locator('optgroup[label^="A role"] option').evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
const host = roleOptions.find((o) => /party host/i.test(o.text ?? '')) ?? roleOptions[0];
S.assert.ok(host, 'a role to name');
await page.getByTestId('pw-person-add').selectOption(host.value);
await page.getByTestId('pw-person-more').first().click();
S.assert.ok(await page.getByTestId('pw-outside').isChecked(), 'outside company is on');
await page.getByTestId('pw-note').fill('ZZ TEST photo after the show');
st.reads.magician = { title: await page.getByTestId('pw-chosen-title').innerText(), source: await page.getByTestId('pw-chosen-source').innerText(), people: (await page.getByTestId('pw-person').allInnerTexts()).map((t) => t.trim()), role: host.text };
save();
await shot(page, 'p04-window-magician.png', { what: 'ZZ TEST Magician at 15:00: outside company, 2 × a role, a note' });

// 2. "Birthday cake" at 16:00: the same moment as the Cake moment.
await page.getByTestId('pw-add-time').fill('16:00');
await page.getByTestId('pw-add-name').fill('Birthday cake');
await page.getByTestId('pw-add').click();
const same = page.getByTestId('pw-add-same');
await same.waitFor({ timeout: 15000 });
st.reads.sameMoment = (await same.innerText()).replace(/\s+/g, ' ').trim(); save();
S.assert.match(st.reads.sameMoment, /already .Cake moment. at 16:00/);
await same.scrollIntoViewIfNeeded();
await shot(page, 'p05-window-same-moment-offer.png', { what: '"Birthday cake" at 16:00: the window offers to add the words to the Cake moment' });
await page.getByTestId('pw-add-same-words').click();
await S.sleep(500);
const cakeWords = await page.getByTestId('pw-words').first().inputValue().catch(() => null);
st.reads.cakeAfterOffer = { title: await page.getByTestId('pw-chosen-title').innerText(), words: cakeWords, rows: (await page.getByTestId('pw-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()) };
save();
S.assert.match(cakeWords ?? '', /Birthday cake/);
S.assert.ok(!st.reads.cakeAfterOffer.rows.some((t) => /^16:00.*Birthday cake$/.test(t) && !/Cake moment/.test(t)), 'no row of its own for Birthday cake');
await shot(page, 'p06-window-cake-words.png', { what: 'accepted: "Birthday cake" is words on the Cake moment, no second row' });

// 3. Words on Guests arrive.
await page.locator('[data-testid="pw-row"][data-key="guests_arrive"] [data-testid="pw-row-pick"]').click();
await page.locator('[data-testid="pw-words"][data-key="guests_arrive"]').fill('ZZ TEST photo zone, free play');
await page.getByTestId('pw-hide').first().waitFor({ state: 'attached', timeout: 3000 }).catch(() => {});
st.reads.guests = { title: await page.getByTestId('pw-chosen-title').innerText(), words: await page.locator('[data-testid="pw-words"][data-key="guests_arrive"]').inputValue() };
save();
await shot(page, 'p07-window-guests-words.png', { what: 'words on Guests arrive' });
return st.reads;
