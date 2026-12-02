// Leaving half way and coming back. (a) From the kids' set menu the party is left for the events
// list and opened again: the steps come back at the first step not done (Food & Drinks, part 2).
// (b) Next on the kids' menu with nothing changed sends nothing; on the adults' food "Same as kids"
// is chosen and the page reloaded before any Save: the steps come back on that step and offer the
// typing back ("Restore your unsaved changes"); Restore puts it back.
const { A, st, save, APP, shot } = S;
st.phase = '04-leave-and-resume';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const id = st.party.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
r.before = { title: await txt('beo-steps-title'), kicker: await txt('beo-steps-kicker') };
// (a) Away to the events list, then back through the party's own link.
await page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-create-event').waitFor({ timeout: 90000 });
await S.sleep(1500);
r.awayUrl = new URL(page.url()).pathname + new URL(page.url()).search;
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.cameBack = { title: await txt('beo-steps-title'), kicker: await txt('beo-steps-kicker'), progress: await txt('beo-steps-progress') };
await shot(page, 'p08-resumed-at-kids-1440.png', { what: 'Left half way and opened again: the steps come back at Food & Drinks, part 2 of 5' });
// (b) Next with nothing changed: nothing is sent.
let before = st.writes.length;
await page.getByTestId('beo-steps-next').click();
for (let i = 0; i < 40; i++) { if ((await txt('beo-steps-kicker')) !== r.cameBack.kicker) break; await S.sleep(500); }
await S.sleep(1200);
r.kidsNext = { kicker: await txt('beo-steps-kicker'), sent: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`) };
// The adults' food: "Same as kids" chosen, not saved; the page reloaded.
await page.getByTestId('fw-adults-same').click();
await S.sleep(1500);
r.adultsChosen = await page.getByTestId('fw-adults-same').getAttribute('aria-pressed');
r.headerBeforeReload = await txt('beo-record-status');
before = st.writes.length;
await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-steps-title').waitFor({ timeout: 90000 });
await S.sleep(3000);
r.afterReload = {
  title: await txt('beo-steps-title'),
  kicker: await txt('beo-steps-kicker'),
  restoreShown: await page.getByTestId('beo-window-restore').isVisible().catch(() => false),
  restoreWords: await txt('beo-window-restore'),
  sentByReload: st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`),
};
await shot(page, 'p09-reload-restore-offered-1440.png', { what: 'Reloaded with unsaved typing: back on the adults\' food step, "Restore your unsaved changes" offered' });
if (r.afterReload.restoreShown) {
  await page.getByTestId('beo-window-restore-yes').click();
  await S.sleep(1200);
  r.restored = await page.getByTestId('fw-adults-same').getAttribute('aria-pressed');
  await shot(page, 'p10-restored-1440.png', { what: 'Restore put "Same as kids" back' });
}
st.reads.leaveAndResume = r; save();
return r;
