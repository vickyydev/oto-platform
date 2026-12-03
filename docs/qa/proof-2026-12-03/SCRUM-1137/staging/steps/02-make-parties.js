// The proof's two invented parties, dated Tuesday 1 December 2026 (in the past: no slip job prints
// them), each with its park's birthday package: "ZZ TEST SCRUM-1137 on" at Central Floresta (the POS
// takes deposits there; its new-party steps finished so the record opens) and "ZZ TEST SCRUM-1137 off"
// at Robinson Chalong (it does not). No deposit, no phone, no message, no money. Every home read.
const { A, st, save } = S;
st.phase = '02-make-parties';
S.assert.equal(st.foundOurs.length, 0, 'no party of this proof is left from an earlier run');
const make = async (park, title, pkg) => {
  const r = await A.call('POST', '/admin/events', {
    branchId: park.id, eventType: 'birthday', title, childName: 'ZZ TEST Pim', kidTurningAge: 6,
    eventDate: '2026-12-01', startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4,
    locationText: 'ZZ TEST Party Room D', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  st.created = [...(st.created ?? []), { id: r.body.id, title, park: park.name, at: new Date().toISOString() }];
  save();
  const snap = pkg ? await A.call('POST', `/beo/events/${r.body.id}/package-snapshot`, { templateId: pkg.id }) : { status: null };
  S.assert.ok(!pkg || [200, 201].includes(snap.status), `package: ${snap.status} ${JSON.stringify(snap.body ?? '').slice(0, 300)}`);
  return { id: r.body.id, title, eventDate: '2026-12-01', branchId: park.id, park: park.name, packageSnapshot: snap.status };
};
st.on = await make(st.floresta, 'ZZ TEST SCRUM-1137 on', st.packages.floresta);
const fin = await A.call('POST', `/events/${st.on.id}/beo/steps/finish`, {});
st.on.stepsFinish = fin.status;
st.off = await make(st.chalong, 'ZZ TEST SCRUM-1137 off', st.packages.chalong);
save();
st.homesMade = { on: await S.homes(st.on.id), off: await S.homes(st.off.id) };
save();
return { on: st.on, off: st.off, homes: st.homesMade };
