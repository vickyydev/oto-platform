// Last read, then the clean-up (HR app, administrator):
//  - party 1's Allergy cell (an allergy typed: red, its words once), read before it goes;
//  - party 1 holds a POS sale (settled, then refunded the same day) and a ฿500 cash deposit that
//    stays with the party (the owner's ruling of 3 December), so it is ARCHIVED, not deleted
//    (More, Archive… posts this route); party 2 has no payment of any kind and is DELETED.
//  - each read back; the record switch read (as found); End of Day read once more (never closed).
const { A, APP, st, save } = S;
st.phase = '23-cleanup';
const out = { at: new Date().toISOString() };
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${st.P1.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-summary').waitFor({ timeout: 90000 });
await S.sleep(2000);
const cell = page.getByTestId('beo-record-cell-allergy').first();
out.p1Allergy = { text: (await cell.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), tone: await cell.getAttribute('data-tone').catch(() => null) };
out.p1AllergyTimesOnOverview = (await page.getByTestId('beo-record-summary').innerText()).split('ZZ TEST peanuts').length - 1;
const arch = await A.call('POST', `/admin/events/${st.P1.id}/archive`, { archived: true });
const p1Back = await A.call('GET', `/admin/events/${st.P1.id}`);
out.P1 = { archive: arch.status, readBack: p1Back.status, isArchived: p1Back.body?.isArchived ?? null };
const del = await A.call('DELETE', `/admin/events/${st.P2.id}`);
const p2Back = await A.call('GET', `/admin/events/${st.P2.id}`);
out.P2 = { delete: del.status, readBack: p2Back.status };
const list = (await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`)).body;
out.leftNamedVerifyC = list.filter((e) => /^ZZ TEST VERIFY C/i.test(e.title ?? '')).map((e) => ({ title: e.title, archived: e.isArchived ?? null }));
const view = await A.call('GET', '/beo/record-view');
out.switch = { parks: view.body.parks, sameAsFound: JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore?.parks) };
out.eodFinal = await S.eod('final, after the clean-up');
out.runtimeAtEnd = await S.runtime();
st.cleanup = out; save();
return out;
