// Today's side-sheet editor opened on the party while the test rows are on it (no Save): it
// still reads the party, the activity the Programme Save added among its acts.
const { A, st, save, APP, clearPanel, shot } = S;
const id = st.party.id;
st.mark = 'old-editor';
await clearPanel(A);
await A.page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await A.page.locator('[role="dialog"]').filter({ visible: true }).last().waitFor({ timeout: 90000 });
await A.page.getByTestId('button-save-beo').waitFor({ timeout: 60000 });
// The events list behind the sheet is hidden with a style: no other party shows.
await A.page.addStyleTag({ content: '[data-testid^="card-event-"]{visibility:hidden !important}' });
await A.page.getByTestId('accordion-entertainment').click();
const acts = A.page.getByTestId('part-activities');
await acts.waitFor({ timeout: 30000 });
await acts.scrollIntoViewIfNeeded();
await S.sleep(2500);
// The act's name shows as text until clicked; its time is the one time box.
const actsText = (await acts.innerText()).replace(/\s+/g, ' ');
const times = await acts.locator('[data-testid^="input-entertainment-act-time-"]').evaluateAll((els) => els.map((e) => e.value));
const other = A.page.getByTestId('part-other-steps');
const otherText = (await other.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 600);
// Staff named on the party (not ZZ TEST names, not a role with its number) are masked.
const prog = await A.inPage('GET', `/events/${id}/beo/programme`);
const people = [...new Set(prog.body.programme.rows.flatMap((r) => r.people ?? []).filter((p) => !/^ZZ\b/.test(p) && !/^\d+\s*×/.test(p)))];
st.peopleMasked = people.length;
const extraMasks = people.map((p) => A.page.getByText(p, { exact: false }).filter({ visible: true }));
st.oldEditor = { at: new Date().toISOString(), actsText: actsText.slice(0, 400), actTimes: times, magicianShown: actsText.includes('ZZ TEST Magician') && times.includes('15:00'), otherStepsText: otherText };
save();
S.assert.ok(st.oldEditor.magicianShown, 'the editor lists the activity');
await shot(A, 'p8a-old-editor-acts.png', { locator: acts, extraMasks });
await other.scrollIntoViewIfNeeded();
await S.sleep(1000);
await shot(A, 'p8b-old-editor-sheet.png', { extraMasks });
await A.page.keyboard.press('Escape');
return st.oldEditor;
