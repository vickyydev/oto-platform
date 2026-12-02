// Before the move (run after 03, the old-shape row): the allergy party's record (the Allergy cell,
// Food & Drinks, Notes) and the old-keys party's Day-of view with its ticked dessert row. Read only.
const { shot } = S;
st.phase = '04-before';
const p1 = st.p1.id;
const p2 = st.p2.id;
const r = { p1: { data: await dataOf(p1) }, p2: { data: await dataOf(p2) } };
let page = await openRecord(p1);
r.p1.parts = await partsOf(page);
r.p1.cell = await cellOf(page);
await part(page, 'food');
r.p1.foodLine = await lineOf(page);
await shot(page, 'p01-before-allergy-party-food.png', { what: 'before the move: the allergy party\'s record, Food & Drinks, with the Allergy cell' });
await part(page, 'notes');
r.p1.notes = await text(page.getByTestId('beo-record'));
await shot(page, 'p02-before-allergy-party-notes.png', { what: 'before the move: the allergy party\'s Notes, Requests holding the Allergy line' });
// The old-keys party: its programme read (the stored row matched through the alias), then its Day-of view.
const prog = await A.call('GET', `/events/${p2}/beo/programme`);
r.p2.programme = (prog.body.rows ?? prog.body.programme?.rows ?? []).map((x) => ({ key: x.key, time: x.time, label: x.label, isCompleted: x.isCompleted ?? null }));
page = await openRecord(p2);
await page.getByTestId('beo-record-more').click();
await S.sleep(600);
await page.getByText('Day-of view', { exact: true }).click();
const dayOf = page.getByTestId('beo-record-day-of');
await dayOf.waitFor({ timeout: 30000 });
await S.sleep(3000);
r.p2.dayOf = (await text(dayOf))?.slice(0, 1500);
r.p2.dayOfChecks = await dayOf.locator('[role="checkbox"],input[type="checkbox"]').evaluateAll((els) => els.map((e) => ({ checked: e.getAttribute('aria-checked') ?? String(e.checked), label: (e.closest('[data-testid]')?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) })));
await shot(page, 'p03-before-old-keys-day-of.png', { what: 'before the move: the old-keys party\'s Day-of view, the dessert row ticked (stored under its time\'s key of before)' });
await page.keyboard.press('Escape');
st.reads.before = r; save();
return r;
