// The proof's own invented party, "ZZ TEST SCRUM-1127 finishing", at the Mila party's park (Central
// Floresta, where the record is on), 12 Dec 2026, 14:00 to 17:00, made through the app's own route
// as a manager makes a party: no phone, no chat, no package, no money. AI Fill's ten chats are run
// on it (ten-chats.mjs) and one of them is approved on it in the browser; it is deleted at the end.
const { A, st, save, write, OWN_TITLE } = S;
st.phase = '02-make-party';
S.assert.equal(st.leftOver.length, 0, 'no party of the proof\'s title is left from an earlier run');
const r = await write('POST', '/admin/events', {
  branchId: st.mila.branchId, eventType: 'birthday', title: OWN_TITLE, childName: 'ZZ TEST Finn', kidTurningAge: 6,
  eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00', numChildren: 15, numAdults: 10,
  locationText: 'ZZ TEST Party Room C', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
st.mine = { id: r.body.id, title: r.body.title, childName: 'ZZ TEST Finn', branchId: st.mila.branchId, at: new Date().toISOString() };
save();
const beo = await A.call('GET', `/events/${st.mine.id}/beo`);
const prog = await A.call('GET', `/events/${st.mine.id}/beo/programme`);
st.mine.made = {
  partVersions: beo.body.partVersions,
  programme: (prog.body?.programme?.rows ?? []).map((x) => `${x.time ?? '--:--'} ${x.label}`),
  phone: beo.body.whatsappPhoneRaw ?? null, chat: beo.body.inboxConversationId ?? null,
};
save();
S.assert.equal(st.mine.made.phone, null, 'no phone on the invented party');
S.assert.equal(st.mine.made.chat, null, 'no chat on the invented party');
return st.mine;
