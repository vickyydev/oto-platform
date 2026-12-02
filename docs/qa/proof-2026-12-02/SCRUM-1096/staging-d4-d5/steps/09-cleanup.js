// Leave everything as found. Mila: the joined row unticked (each part once), the Day-of step
// removed, the Magician removed and the words cleared through the Programme's own Save, the Food &
// Drinks fields of step 02 put back; then the programme and the stored rows compared with step 02's
// read. The older party at Robinson Chalong deleted. The switch is not touched.
await S.mustRun();
const { A, st, save, rowSummary } = S;
st.phase = '09-cleanup';
const id = st.party.id;
const out = { at: new Date().toISOString() };
// 1. Untick the joined row: only its parts that are done, each once (the route toggles).
let p = await A.call('GET', `/events/${id}/beo/programme`);
const joined = p.body.programme.rows.find((r) => (r.keys ?? []).length > 1);
out.untick = [];
for (const t of joined?.ticks ?? []) {
  if (t.isCompleted && t.rowId) {
    const r = await A.call('POST', `/events/${id}/beo/timeline/${t.rowId}/complete`);
    out.untick.push({ key: t.key, status: r.status, isCompleted: r.body?.isCompleted ?? null });
  }
}
// 2. The Day-of step typed in step 05.
const typedRows = (await A.call('GET', `/events/${id}/beo/timeline`)).body.filter((x) => x.label === 'ZZ TEST balloons out');
out.dayOfStep = [];
for (const row of typedRows) out.dayOfStep.push((await A.call('DELETE', `/events/${id}/beo/timeline/${row.id}`)).status);
// 3. The Programme's own Save: the Magician removed, the words cleared.
p = await A.call('GET', `/events/${id}/beo/programme`);
const magician = p.body.programme.rows.find((r) => /ZZ TEST Magician/.test(r.label));
const body = { version: p.body.version, removeActivities: magician?.activity?.id ? [magician.activity.id] : [], words: [{ key: 'guests_arrive', words: null }, { key: 'cake', words: null }] };
const put = await A.call('PUT', `/events/${id}/beo/programme`, body);
out.programme = { status: put.status, changed: put.body?.changed ?? null, error: put.body?.error ?? null };
S.assert.equal(put.status, 200, JSON.stringify(put.body).slice(0, 300));
// 4. Food & Drinks as read in step 02.
const f = st.before.food;
const beo = await A.call('GET', `/events/${id}/beo`);
const food = await A.call('PUT', `/events/${id}/beo/parts/food`, {
  version: beo.body.partVersions.food, foodRequired: f.foodRequired ?? false,
  kids: { foodTime: f.kidsFoodTime ?? null }, bar: { serviceTime: f.barServiceTime ?? null },
  cake: { mode: f.cakeMode ?? 'NONE', time: f.cakeTime ?? null, notes: f.cakeNotes ?? null },
});
out.food = { status: food.status, changed: food.body?.changed ?? null, error: food.body?.error ?? null };
S.assert.equal(food.status, 200, JSON.stringify(food.body).slice(0, 300));
// 5. Compared with step 02's read.
p = await A.call('GET', `/events/${id}/beo/programme`);
const shape = (rows) => rows.map((x) => JSON.stringify({ time: x.time, label: x.label, detail: x.detail, words: x.words, keys: x.keys, origin: x.origin }));
const was = shape(st.before.rows);
const is = shape(p.body.programme.rows.map(rowSummary));
const stored = (await A.call('GET', `/events/${id}/beo/timeline`)).body.map((x) => ({ label: x.label, sourceKey: x.sourceKey ?? null, isCompleted: !!x.isCompleted }));
const storedBefore = st.before.stored.map((x) => ({ label: x.label, sourceKey: x.sourceKey, isCompleted: x.isCompleted }));
out.mila = {
  sameRows: JSON.stringify(was) === JSON.stringify(is),
  sameHidden: JSON.stringify(st.before.hidden) === JSON.stringify(p.body.programme.hidden.map((x) => x.key)),
  sameUntimed: JSON.stringify(st.before.untimed) === JSON.stringify(p.body.programme.untimed.map((x) => x.key)),
  sameStored: JSON.stringify(stored) === JSON.stringify(storedBefore),
  rowsNow: is, stored, storedBefore,
};
// 6. The older party at Robinson Chalong.
if (st.older?.id) {
  const del = await A.call('DELETE', `/admin/events/${st.older.id}`);
  const back = await A.call('GET', `/admin/events/${st.older.id}`);
  out.older = { delete: del.status, readBack: back.status };
}
const view = await A.call('GET', '/beo/record-view');
out.switch = { parksNow: view.body.parks, parksBefore: st.recordViewBefore?.parks ?? null, same: JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore?.parks ?? null) };
st.cleanup = out; save();
return out;
