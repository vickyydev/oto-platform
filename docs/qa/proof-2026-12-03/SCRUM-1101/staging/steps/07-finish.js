// Review, then Finish: one POST of the steps' finish, the record opens on its first part with what
// was typed; each part looked at once; what is stored read back.
const { A, st, save, APP, shot } = S;
st.phase = '07-finish';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const id = st.party.id;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
if (!(await page.getByTestId('beo-steps-review').isVisible().catch(() => false))) {
  await page.getByTestId('beo-steps-item-review').click();
  await page.getByTestId('beo-steps-review').waitFor({ timeout: 60000 });
  await S.sleep(2000);
}
const before = st.writes.length;
r.primary = await txt('beo-steps-next');
await page.getByTestId('beo-steps-next').click();
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
for (let i = 0; i < 40; i++) { if (!(await page.getByTestId('beo-steps').isVisible().catch(() => false))) break; await S.sleep(500); }
await S.sleep(2500);
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
S.assert.ok(r.sent.some((s) => s === 'POST /api/events/:id/beo/steps/finish 200'), `Finish: ${r.sent.join('; ')}`);
r.toast = (await page.locator('[role="status"], li[data-state="open"]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3);
r.stepsGone = !(await page.getByTestId('beo-steps').isVisible().catch(() => false));
r.header = { title: await txt('beo-record-title'), when: await txt('beo-record-when'), status: await txt('beo-record-status') };
r.cells = {};
for (const c of ['when', 'guests', 'allergy', 'deposit', 'still']) r.cells[c] = await txt(`beo-record-cell-${c}`);
await shot(page, 'p21-finished-record-1440.png', { what: 'Finish: the record opens with "Finished. The party\'s record is open."' });
r.parts = {};
for (const part of ['event', 'food', 'programme', 'notes']) {
  await page.getByTestId(`beo-record-part-${part}`).click();
  await S.sleep(1800);
  r.parts[part] = (await page.getByTestId('beo-record').innerText()).replace(/\s+/g, ' ').trim().slice(0, 1400);
  await shot(page, `p22-record-${part}-1440.png`, { what: `the record's ${part} part after Finish, with what was typed in the steps` });
}
// Opened again: the record, not the steps.
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2500);
r.reopened = { steps: await page.getByTestId('beo-steps').isVisible().catch(() => false), record: await page.getByTestId('beo-record').isVisible() };
const beo = await A.call('GET', `/events/${id}/beo`);
const steps = await A.call('GET', `/events/${id}/beo/steps`);
const prog = await A.call('GET', `/events/${id}/beo/programme`);
r.stored = {
  beoStepsDoneAt: beo.body.beoStepsDoneAt,
  partVersions: beo.body.partVersions,
  allergy: beo.body.allergy,
  stepsRoute: steps.body,
  programme: (prog.body?.rows ?? []).map((x) => `${x.time ?? ''} ${x.name ?? x.title ?? ''}`.trim()),
};
st.reads.finish = r; save();
return r;
