// (g) A park with the switch off (Robinson Chalong) still opens today's side sheet: an invented
// party there (no money, no phone, no message) opened with ?beo=<id>; deleted in step 10.
const { A, st, save, APP, shot } = S;
st.phase = '09-g-other-park';
const chalong = st.parks.find((p) => /Chalong/.test(p.name));
S.assert.ok(chalong, 'a second park');
const view = await A.call('GET', '/beo/record-view');
S.assert.ok(!(view.body.parks ?? []).includes(chalong.id), 'the switch is off at the second park');
const TITLE = 'ZZ TEST SCRUM-1095 Chalong side sheet';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${chalong.id}`)).body.filter((e) => e.title === TITLE);
let party = existing[0];
if (!party) {
  const r = await A.call('POST', '/admin/events', {
    branchId: chalong.id, eventType: 'birthday', title: TITLE, childName: 'ZZ TEST Nina', kidTurningAge: 5,
    eventDate: '2026-12-13', startTime: '10:00', endTime: '12:00', numChildren: 8, numAdults: 6,
    locationText: 'ZZ TEST Room', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 200));
  party = r.body;
  st.createdOther = { id: party.id, title: party.title, branch: chalong.name, at: new Date().toISOString() };
  save();
}
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
let partPuts = 0;
const onReq = (r) => { if (/\/beo\/parts\//.test(r.url()) && r.method() === 'PUT') partPuts += 1; };
page.on('request', onReq);
await page.goto(`${APP}/studio/events/list?beo=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('button-save-beo').waitFor({ timeout: 90000 });
await S.sleep(2500);
const r = { at: new Date().toISOString(), sideSheet: await page.getByTestId('button-save-beo').isVisible(), record: await page.getByTestId('beo-record').isVisible().catch(() => false), window: await page.getByTestId('beo-window-body').isVisible().catch(() => false), partPuts };
await shot(page, 'p23-other-park-side-sheet.png', { what: "Robinson Chalong (switch off): the party opens in today's side sheet, no record and no window" });
await page.keyboard.press('Escape');
page.off('request', onReq);
st.g = r; save();
return r;
