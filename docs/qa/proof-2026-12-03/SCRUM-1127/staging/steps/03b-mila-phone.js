// Step 03 stopped at 390 wide: on a phone the programme has no Edit (D3: the programme is changed on
// a tablet or a computer; PhoneRecord.tsx), so there is no window to open there. The phone's
// Programme page is read instead (its tones), the absence of Edit noted, and the Mila party read
// again (the 1440 and 820 windows were cancelled with Discard before it). Nothing is written.
const { A, st, save, APP } = S;
st.phase = '03b-mila-phone';
const id = st.mila.id;
const page = A.page;
S.allow.length = 0;
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(2000);
await page.getByTestId('beo-record-part-programme').first().click();
await page.getByTestId('beo-record-programme-rows').first().waitFor({ timeout: 60000 });
await S.sleep(1000);
const out = {
  rows: (await page.getByTestId('beo-record-programme-row').allInnerTexts()).map(norm),
  editOnPhone: await page.getByTestId('beo-record-edit-programme').count(),
  pageWider: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
};
await page.setViewportSize({ width: 1440, height: 1000 });
const beo = await A.call('GET', `/events/${id}/beo`);
out.versionsSame = JSON.stringify(beo.body.partVersions) === JSON.stringify(st.mila.partVersions);
out.blockedWrites = st.blockedWrites.length;
st.reads.milaWindow = { ...(st.reads.milaWindow ?? {}), phone: out, versionsSame: out.versionsSame };
save();
S.assert.ok(out.versionsSame, 'the Mila party is as found');
return { out, earlier: Object.fromEntries(Object.entries(st.reads.milaWindow ?? {}).filter(([k]) => k === '1440' || k === '820').map(([k, v]) => [k, { sameMoment: v.sameMoment, rowTones: v.rowTones, measure: v.measure, windowClosed: v.windowClosed, partTones: v.partTones }])) };
