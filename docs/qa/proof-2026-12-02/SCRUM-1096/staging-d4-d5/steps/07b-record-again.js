// The record's Programme part read again after the Day-of view's own step and tick: the same rows
// as the Day-of view, the print and the calendar preview, with the same words.
await S.mustRun();
const { A, st, save, APP, shot, rowLine } = S;
st.phase = '07b-record-again';
const id = st.party.id;
const page = A.page;
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-programme').click();
await page.getByTestId('beo-record-programme-rows').waitFor({ timeout: 60000 });
await S.sleep(1500);
const part = (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const p = await A.call('GET', `/events/${id}/beo/programme`);
st.sameEverywhere = {
  at: new Date().toISOString(),
  list: p.body.programme.rows.map(rowLine),
  record: part,
  dayOf: (st.dayOf.rowsAfterAdd ?? []).map((r) => r.text),
  calendar: st.calendar.preview.rows,
  print: (st.print.texts[0].match(/Programme in time order(.*?)(Bar served|Entertainment|Cake \d)/) ?? [])[1]?.trim() ?? null,
};
save();
await shot(page, 'p15-record-after-day-of.png', { what: 'the record read again: the Day-of view\'s step among the rows, the same words' });
return st.sameEverywhere;
