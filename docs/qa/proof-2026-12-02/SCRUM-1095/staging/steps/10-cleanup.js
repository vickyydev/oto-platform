// Clean-up. The Chalong party is deleted. The windows party is deleted when the app allows it; a
// party settled at the POS keeps its sale, so if it cannot be deleted it is archived (the slip job
// leaves an archived party alone, and the Events page hides it) and stays named ZZ TEST. The Mila
// party is read back against step 01, and the switch is read (Central Floresta on, as found).
const { A, st, save } = S;
st.phase = '10-cleanup';
const out = { at: new Date().toISOString() };
if (st.createdOther) {
  const del = await A.call('DELETE', `/admin/events/${st.createdOther.id}`);
  const back = await A.call('GET', `/admin/events/${st.createdOther.id}`);
  out.otherDeleted = { delete: del.status, readBack: back.status };
}
// The windows party was settled at the POS in step 07c (a cash sale on the invented till). The HR
// app's delete does not ask the POS, so deleting it would leave that sale naming a party that no
// longer exists; it is archived instead (hidden from the Events page, left alone by the slip job).
if (st.party?.id) {
  const arch = await A.call('POST', `/admin/events/${st.party.id}/archive`, { archived: true });
  const back = await A.call('GET', `/admin/events/${st.party.id}`);
  const list = await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`);
  out.windowsParty = {
    archive: arch.status,
    readBack: { status: back.status, archived: back.body?.archived ?? back.body?.isArchived ?? back.body?.archivedAt ?? null, title: back.body?.title ?? null },
    inEventsList: Array.isArray(list.body) ? list.body.some((e) => e.id === st.party.id) : null,
  };
}
const beo = await A.call('GET', `/events/${st.mila.id}/beo`);
out.mila = {
  partVersionsSame: JSON.stringify(beo.body.partVersions) === JSON.stringify(st.mila.partVersions),
  beoStepsDoneAtSame: (beo.body.beoStepsDoneAt ?? null) === st.mila.beoStepsDoneAt,
  allergySame: JSON.stringify(beo.body.allergy) === JSON.stringify(st.mila.allergy),
};
const view = await A.call('GET', '/beo/record-view');
out.switch = { parks: view.body.parks, sameAsFound: JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore.parks) };
out.writes = st.writes.map((w) => `${w.on ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
