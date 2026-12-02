// The Events calendar's preview of the party (a birthday): the programme's rows in place of the
// Activities text. Only the preview is pictured; the calendar behind holds other parties.
await S.mustRun();
const { A, st, save, APP, shot } = S;
st.phase = '07-calendar';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events`, { waitUntil: 'domcontentloaded', timeout: 120000 });
// The Events page opens on its last view (here the board): the calendar is its own tab, on this
// month; the party is on 12 December 2026 (a day with more than four events shows "+n more").
await page.getByTestId('tab-view-calendar').click();
await S.sleep(4000);
const pill = page.getByTestId(`calendar-event-${id}`);
st.calendar.pillCount = await pill.count();
if (!(await pill.isVisible().catch(() => false))) {
  await page.screenshot({ path: `${S.WORK}/look-calendar-2.png` });
  const more = await page.locator('text=/\\+\\d+ more/').allInnerTexts();
  return { pillCount: st.calendar.pillCount, more, url: new URL(page.url()).pathname };
}
await pill.waitFor({ timeout: 60000 });
await pill.click();
const dialog = page.getByRole('dialog').filter({ has: page.getByTestId('preview-programme') });
await dialog.getByTestId('preview-programme-row').first().waitFor({ timeout: 60000 });
await S.sleep(1200);
st.calendar.preview = {
  rows: (await dialog.getByTestId('preview-programme-row').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()),
  activitiesTextShown: st.party.activitiesText ? (await dialog.innerText()).includes(st.party.activitiesText) : null,
};
save();
await shot(page, 'p13-calendar-preview.png', { locator: dialog, what: 'the calendar preview: the programme rows', keepCards: true });
await page.keyboard.press('Escape').catch(() => {});
return st.calendar.preview;
