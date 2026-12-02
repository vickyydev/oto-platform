// What this proof starts from, read before anything is written: the ZZ TEST Mila party (its BEO,
// its part versions, its programme), Central Floresta and its record switch. Read only. What is
// kept here is what step 06 puts back.
const { A, st, save, walkNames } = S;
st.phase = '01-find';
const milaId = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const mila = await A.call('GET', `/admin/events/${milaId}`);
S.assert.equal(mila.status, 200, 'the Mila party');
S.assert.match(mila.body.title, /^ZZ TEST Mila/);
const beo = await A.call('GET', `/events/${milaId}/beo`);
S.assert.equal(beo.status, 200);
walkNames(beo.body);
const prog = await A.call('GET', `/events/${milaId}/beo/programme`);
S.assert.equal(prog.status, 200);
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
S.assert.ok((view.body.parks ?? []).includes(beo.body.branchId), 'the record is switched on at the party\'s park');
const b = beo.body;
const km = b.kitchenPlan?.menus ?? {};
st.mila = {
  id: milaId, title: b.title, eventDate: b.eventDate, startTime: b.startTime, endTime: b.endTime,
  numChildren: b.numChildren, numAdults: b.numAdults, childName: b.childName, kidTurningAge: b.kidTurningAge,
  partVersions: b.partVersions, beoStepsDoneAt: b.beoStepsDoneAt ?? null, allergy: b.allergy,
  allergiesNotes: b.allergiesNotes ?? null, specialRequests: b.specialRequests ?? null, activities: b.activities ?? null,
  internalStaffNotes: b.internalStaffNotes ?? null,
  barServiceTime: b.barPlan?.serviceTime ?? null, kidsFoodTime: km.kidsFoodTime ?? '', adultsFoodTime: km.adultsFoodTime ?? '',
  adultsMode: km.adultsMode ?? null, cake: { mode: b.kitchenPlan?.cakeMode ?? null, time: b.kitchenPlan?.cakeTime ?? null, notes: b.kitchenPlan?.cakeNotes ?? null },
  kitchenNotes: b.kitchenPlan?.kitchenNotes ?? null,
  programme: (prog.body.programme.rows ?? []).map((r) => ({ key: r.key, time: r.time, label: r.label, origin: r.origin, words: r.words ?? null })),
  hidden: (prog.body.programme.hidden ?? []).map((r) => r.key),
};
st.recordViewBefore = view.body;
save();
return st.mila;
