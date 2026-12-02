// The proof's two invented parties at Central Floresta on Wednesday 9 December (next week), 14:00
// to 17:00, made through the app's own routes (no phone, no message, no money):
//   - "ZZ TEST SCRUM-1103 allergy": Requests hold three invented lines, the middle one
//     "Allergy: ZZ TEST peanuts"; the Day-of view's dietary note holds "ZZ TEST sesame (2 kids)";
//     its Allergies box is empty.
//   - "ZZ TEST SCRUM-1103 old keys": a kids' menu with an invented dessert served at 16:30 in its
//     own group ("ZZ Dessert"), so the programme makes a row for it under story D's stable key.
//     Its stored row in the shape before story D (under the time's key, ticked) is written in the
//     next step by a one-off job: today's Day-of tick would store the row under the stable key.
// The kitchen plan is written with the Day-of view's own route (PUT .../beo/kitchen-plan), which
// does not run the timeline generator.
const { A, st, save } = S;
st.phase = '02-make-parties';
const fl = st.floresta;
const DATE = '2026-12-09';
const made = {};
const make = async (title, extra) => {
  const existing = (await A.call('GET', `/admin/events?range=all&branchId=${fl.id}`)).body.filter((e) => e.title === title);
  if (existing[0]) return existing[0];
  const r = await A.call('POST', '/admin/events', {
    branchId: fl.id, eventType: 'birthday', title, childName: 'ZZ TEST Ava', kidTurningAge: 6,
    eventDate: DATE, startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 6,
    locationText: 'ZZ TEST Party Room C', bookingName: 'ZZ TEST Booking', status: 'upcoming', ...extra,
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  return r.body;
};
const p1 = await make('ZZ TEST SCRUM-1103 allergy', { specialRequests: 'ZZ TEST balloons, blue\nAllergy: ZZ TEST peanuts\nZZ TEST photo at 15:00' });
const p2 = await make('ZZ TEST SCRUM-1103 old keys', {});
st.p1 = { id: p1.id, title: p1.title, eventDate: DATE };
st.p2 = { id: p2.id, title: p2.title, eventDate: DATE };
save();
// P1: the Day-of view's dietary note, with the kitchen.
const k1 = await A.call('PUT', `/events/${p1.id}/beo/kitchen-plan`, { foodRequired: true, dietaryNotes: 'ZZ TEST sesame (2 kids)' });
S.assert.ok([200, 201].includes(k1.status), `kitchen 1: ${k1.status} ${JSON.stringify(k1.body).slice(0, 300)}`);
// P2: a kids' menu with a dessert in its own group at 16:30.
const k2 = await A.call('PUT', `/events/${p2.id}/beo/kitchen-plan`, {
  foodRequired: true,
  menus: {
    kids: [
      { id: 'zz-1103-k1', itemName: 'ZZ TEST Pizza', quantity: 2 },
      { id: 'zz-1103-k2', itemName: 'ZZ TEST Skewers', quantity: 2, serviceTime: '16:30', serviceGroup: 'ZZ Dessert' },
    ],
    adults: [], adultsDiffer: false, adultsMode: 'same', kidsFoodTime: '14:45',
  },
});
S.assert.ok([200, 201].includes(k2.status), `kitchen 2: ${k2.status} ${JSON.stringify(k2.body).slice(0, 300)}`);
const read = async (id) => {
  const beo = await A.call('GET', `/events/${id}/beo`);
  S.assert.equal(beo.status, 200);
  const ev = await A.call('GET', `/admin/events/${id}`);
  const prog = await A.call('GET', `/events/${id}/beo/programme`);
  return {
    allergy: beo.body.allergy,
    allergiesNotes: ev.body.allergiesNotes ?? null,
    specialRequests: ev.body.specialRequests ?? null,
    dietaryNotes: beo.body.kitchenPlan?.dietaryNotes ?? null,
    updatedAt: ev.body.updatedAt ?? null,
    programme: prog.status === 200 ? (prog.body.rows ?? prog.body.programme?.rows ?? []).map((r) => ({ key: r.key, time: r.time, label: r.label, isCompleted: r.isCompleted ?? null, stored: r.stored ?? r.rowId ?? null })) : { status: prog.status },
    programmeKeys: prog.status === 200 ? Object.keys(prog.body) : [],
  };
};
made.p1 = await read(p1.id);
made.p2 = await read(p2.id);
st.made = made;
save();
return { p1: st.p1, p2: st.p2, made };
