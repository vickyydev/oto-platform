// The proof's own invented party, "ZZ TEST SCRUM-1131 names", at the park of the invented
// "ZZ TEST Mila turns 6" party (Central Floresta, where the record is on), 12 Dec 2026, 14:00 to
// 17:00, made through the app's own route: no phone, no chat, no package, no money. The ten chats
// run on it (ten-chats.mjs, the pasted path, nothing approved) and two are pasted in the browser
// for the review's pictures; it is deleted at the end (04-cleanup.js).
const { A, st, save, write, OWN_TITLE } = S;
st.phase = '01-make-party';
const MILA = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const mila = await A.call('GET', `/admin/events/${MILA}`);
S.assert.equal(mila.status, 200, 'the Mila party');
S.assert.match(mila.body.title, /^ZZ TEST Mila/);
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200, 'the events list');
st.leftOver = all.body.filter((e) => e.title === OWN_TITLE).map((e) => e.id);
S.assert.equal(st.leftOver.length, 0, "no party of the proof's title is left from an earlier run");
const r = await write('POST', '/admin/events', {
  branchId: mila.body.branchId, eventType: 'birthday', title: OWN_TITLE, childName: 'ZZ TEST Finn', kidTurningAge: 6,
  eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00', numChildren: 15, numAdults: 10,
  locationText: 'ZZ TEST Party Room C', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
st.mine = { id: r.body.id, title: r.body.title, childName: 'ZZ TEST Finn', branchId: mila.body.branchId, at: new Date().toISOString() };
const beo = await A.call('GET', `/events/${st.mine.id}/beo`);
st.mine.made = { partVersions: beo.body.partVersions, phone: beo.body.whatsappPhoneRaw ?? null, chat: beo.body.inboxConversationId ?? null };
save();
S.assert.equal(st.mine.made.phone, null, 'no phone on the invented party');
S.assert.equal(st.mine.made.chat, null, 'no chat on the invented party');
return st.mine;
