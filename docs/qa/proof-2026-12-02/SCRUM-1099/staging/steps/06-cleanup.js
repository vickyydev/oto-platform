// The test values taken off the Mila party again, through the part routes the record's windows
// use: the Allergies box emptied and the bar's time cleared (Food & Drinks), the Magician activity
// removed (Programme). Then the party read back against step 01. The duplicate picture of the
// Programme (p11, the same view as p9) is dropped.
const { A, st, save, fs, OUT } = S;
st.phase = '06-cleanup';
const id = st.mila.id;
const out = { at: new Date().toISOString() };
let beo = await A.call('GET', `/events/${id}/beo`);
const food = await A.call('PUT', `/events/${id}/beo/parts/food`, { version: beo.body.partVersions.food, allergies: null, bar: { serviceTime: null } });
out.food = { status: food.status, error: food.status === 200 ? null : food.body };
let prog = await A.call('GET', `/events/${id}/beo/programme`);
const added = prog.body.programme.rows.filter((r) => r.origin === 'activity' && !st.mila.programme.some((m) => m.key === r.key)).map((r) => r.activity?.id ?? r.key.replace(/^entertainment::/, ''));
if (added.length) {
  const p = await A.call('PUT', `/events/${id}/beo/programme`, { version: prog.body.version, removeActivities: added });
  out.programme = { status: p.status, removed: added.length, error: p.status === 200 ? null : p.body };
}
beo = await A.call('GET', `/events/${id}/beo`);
prog = await A.call('GET', `/events/${id}/beo/programme`);
const b = beo.body;
const now = {
  allergiesNotes: b.allergiesNotes ?? null, allergyState: b.allergy?.state ?? null,
  barServiceTime: b.barPlan?.serviceTime ?? null, kidsFoodTime: b.kitchenPlan?.menus?.kidsFoodTime ?? '',
  adultsMode: b.kitchenPlan?.menus?.adultsMode ?? null, specialRequests: b.specialRequests ?? null, activities: b.activities ?? null,
  childName: b.childName, title: b.title, numChildren: b.numChildren, numAdults: b.numAdults, startTime: b.startTime, endTime: b.endTime,
  cakeMode: b.kitchenPlan?.cakeMode ?? null,
  programme: prog.body.programme.rows.map((r) => `${r.time} ${r.label} (${r.origin})`),
};
const was = st.mila;
out.readBack = now;
out.sameAsFound = {
  allergiesNotes: now.allergiesNotes === was.allergiesNotes, allergy: now.allergyState === was.allergy.state,
  barServiceTime: now.barServiceTime === was.barServiceTime, kidsFoodTime: now.kidsFoodTime === was.kidsFoodTime,
  adultsMode: now.adultsMode === was.adultsMode, specialRequests: now.specialRequests === was.specialRequests, activities: now.activities === was.activities,
  childName: now.childName === was.childName, title: now.title === was.title, guests: now.numChildren === was.numChildren && now.numAdults === was.numAdults,
  times: now.startTime === was.startTime && now.endTime === was.endTime, cake: now.cakeMode === was.cake.mode,
  programme: JSON.stringify(now.programme) === JSON.stringify(was.programme.map((r) => `${r.time} ${r.label} (${r.origin})`)),
  eventVersion: b.partVersions.event === was.partVersions.event, notesVersion: b.partVersions.notes === was.partVersions.notes,
};
try { fs.unlinkSync(`${OUT}/p11-record-programme.png`); st.images = st.images.filter((i) => i.name !== 'p11-record-programme.png'); out.droppedDuplicate = 'p11-record-programme.png'; } catch { /* already gone */ }
out.writes = st.writes.map((w) => `${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
