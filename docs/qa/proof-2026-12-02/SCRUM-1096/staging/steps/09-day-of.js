// Today's Day-of view on the party's page while the test rows are on it: it still reads the
// party's timeline, the activity the Programme Save added at 15:00 among its steps.
const { A, st, save, APP, clearPanel, shot } = S;
const id = st.party.id;
st.mark = 'day-of';
await clearPanel(A);
await A.page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await A.page.getByTestId('accordion-day-of').waitFor({ timeout: 90000 });
const heading = A.page.locator('h3', { hasText: /^Timeline$/ }).first();
await heading.waitFor({ timeout: 90000 });
const section = heading.locator('..');
await A.page.locator('[data-testid^="timeline-item-"]').first().waitFor({ timeout: 60000 });
await section.scrollIntoViewIfNeeded();
await S.sleep(2000);
const items = (await A.page.locator('[data-testid^="timeline-item-"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const prog = await A.inPage('GET', `/events/${id}/beo/programme`);
const people = [...new Set(prog.body.programme.rows.flatMap((r) => r.people ?? []).filter((p) => !/^ZZ\b/.test(p) && !/^\d+\s*×/.test(p)))];
const extraMasks = [
  A.page.getByTestId('text-host-name'), A.page.getByTestId('text-entertainment-host-name'), A.page.getByTestId('link-whatsapp-parent'),
  ...people.map((p) => A.page.getByText(p, { exact: false }).filter({ visible: true })),
];
st.dayOf = { at: new Date().toISOString(), steps: items.length, magicianShown: items.some((t) => /ZZ TEST Magician/.test(t)), items: items.map((t) => t.slice(0, 160)), peopleMasked: people.length };
save();
S.assert.ok(st.dayOf.magicianShown, 'the Day-of view lists the activity');
await shot(A, 'p9a-day-of-timeline.png', { locator: section, extraMasks });
await A.page.evaluate(() => window.scrollTo(0, 0));
await S.sleep(800);
await shot(A, 'p9b-day-of-page.png', { extraMasks });
return st.dayOf;
