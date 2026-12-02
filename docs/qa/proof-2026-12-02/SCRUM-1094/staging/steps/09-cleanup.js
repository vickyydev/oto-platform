// Clean-up: the second park's invented party is deleted; the Mila party is read back against
// step 01 (part versions, steps stamp, allergy); the switch stays ON for Central Floresta only,
// as the work order asks, and every other park is as found.
const { A, st, save } = S;
st.phase = '09-cleanup';
const out = { at: new Date().toISOString() };
if (st.createdOther) {
  const del = await A.call('DELETE', `/admin/events/${st.createdOther.id}`);
  const back = await A.call('GET', `/admin/events/${st.createdOther.id}`);
  out.otherDeleted = { delete: del.status, readBack: back.status };
}
if (st.createdMoney) {
  const del = await A.call('DELETE', `/admin/events/${st.createdMoney.id}`);
  const back = await A.call('GET', `/admin/events/${st.createdMoney.id}`);
  const tb = await A.call('GET', `/events/${st.createdMoney.id}/beo/till-billing`);
  out.moneyDeleted = { delete: del.status, readBack: back.status, tillBillingAfter: tb.status };
}
const id = st.party.id;
const beo = await A.call('GET', `/events/${id}/beo`);
out.mila = {
  partVersionsSame: JSON.stringify(beo.body.partVersions) === JSON.stringify(st.before.partVersions),
  partVersionsNow: beo.body.partVersions,
  beoStepsDoneAtSame: (beo.body.beoStepsDoneAt ?? null) === st.before.beoStepsDoneAt,
  allergySame: JSON.stringify(beo.body.allergy) === JSON.stringify(st.before.allergy),
};
const view = await A.call('GET', '/beo/record-view');
out.switch = { parks: view.body.parks, flor: (view.body.parks ?? []).includes(st.floresta.id), before: st.before.recordView.parks };
out.writes = st.writes.map((w) => `${w.on ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
