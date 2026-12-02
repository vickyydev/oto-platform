// New Event with no park chosen (the header on All Branches, the dialog's Branch empty): it asks the
// start time with no presets, since a park opens the record (the review's point 2). Cancelled:
// nothing is made.
const { A, st, save, APP, shot } = S;
st.phase = '09b-all-parks';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('button-create-event').click();
await page.getByTestId('button-create-birthday').click();
await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
await S.sleep(800);
const r = {
  park: (await page.getByTestId('select-branch').innerText()).trim(),
  startAsked: await page.getByTestId('input-new-event-start').isVisible().catch(() => false),
  startValue: await page.getByTestId('input-new-event-start').inputValue().catch(() => null),
  children: await page.getByTestId('input-num-children').inputValue(),
  adults: await page.getByTestId('input-num-adults').inputValue(),
};
await shot(page, 'p27-new-event-all-parks-1440.png', { what: 'New Event with no park chosen: the start time asked, no presets' });
const before = st.writes.length;
await page.getByRole('button', { name: 'Cancel', exact: true }).click();
await S.sleep(800);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
st.reads.allParks = r; save();
return r;
