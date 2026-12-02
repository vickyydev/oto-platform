// After the deploy, the older party of step 01 at Robinson Chalong (the switch is off there): its
// Day-of view and its Staff BEO read the one list. The step typed by hand at the bar's minute,
// ticked before the deploy, is still shown with its tick, marked as a likely repeat of "Drinks"
// (the review's HIGH finding, fixed in shared/beoProgramme.ts). Party ends has no tick.
await S.mustRun();
const { A, st, save, APP, shot, paper, rowSummary } = S;
st.phase = '08-other-park';
const id = st.older.id;
const view = await A.call('GET', '/beo/record-view');
const chalong = st.parks.find((p) => /Chalong/.test(p.name));
S.assert.ok(!(view.body.parks ?? []).includes(chalong.id), 'the switch is still off at Robinson Chalong');
const prog = await A.call('GET', `/events/${id}/beo/programme`);
S.assert.equal(prog.status, 200);
const typed = prog.body.programme.rows.find((r) => r.origin === 'typed');
st.older.after = { at: new Date().toISOString(), rows: prog.body.programme.rows.map(rowSummary), typed: typed ? rowSummary(typed) : null };
save();
S.assert.ok(typed, 'the typed row is on the one list');
S.assert.ok(typed.repeatOf, 'marked as a likely repeat');
S.assert.ok(typed.ticks.every((t) => t.isCompleted), 'still ticked');
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
// The party opened from the Events list at a park with the switch off: today's side sheet.
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-save-beo').waitFor({ timeout: 90000 });
st.older.opensSideSheet = { sideSheet: await page.getByTestId('button-save-beo').isVisible(), record: await page.getByTestId('beo-record').isVisible().catch(() => false) };
save();
await page.keyboard.press('Escape').catch(() => {});
// Its Day-of view on the party's page.
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('accordion-day-of').waitFor({ timeout: 90000 });
const heading = page.locator('h3', { hasText: /^Timeline$/ }).first();
await heading.waitFor({ timeout: 90000 });
await page.getByTestId('day-of-programme-row').first().waitFor({ timeout: 60000 });
await heading.scrollIntoViewIfNeeded();
await S.sleep(1500);
const section = heading.locator('..');
st.older.dayOfAfter = await page.getByTestId('day-of-programme-row').evaluateAll((els) => els.map((e) => ({ key: e.getAttribute('data-key'), time: e.getAttribute('data-time'), text: e.innerText.replace(/\s+/g, ' ').trim(), ticked: !!e.querySelector('[aria-label="Mark not done"]'), tick: !!e.querySelector('[data-testid^="button-complete-"]') })));
save();
S.assert.ok(st.older.dayOfAfter.some((r) => /^row:/.test(r.key ?? '') && r.ticked && /repeat/i.test(r.text)), 'the typed row ticked and marked on the Day-of view');
S.assert.ok(st.older.dayOfAfter.some((r) => r.key === 'party_end' && !r.tick), 'Party ends without a tick');
await shot(page, 'p14-other-park-day-of.png', { locator: section, masks: [page.getByTestId('text-host-name'), page.getByTestId('link-whatsapp-parent')], what: 'Robinson Chalong (switch off): the Day-of view on the one list; the typed "Drinks" still ticked, marked as a likely repeat' });
const staff = await paper('chalong-staff-beo', null, `/api/events/${id}/beo/pdf`);
st.older.print = { pages: staff.pages, namesFound: staff.namesFound, texts: staff.texts.map((t) => t.slice(0, 2000)) };
save();
return { after: st.older.after, dayOf: st.older.dayOfAfter, opens: st.older.opensSideSheet, print: { pages: staff.pages, pngs: staff.pngs, texts: staff.texts } };
