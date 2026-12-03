// (b) The Staff BEO's extras line where the POS takes deposits (Central Floresta, setting ON). No
// invented party there has a show on the POS bill, and the existing ones are only read, so this proof
// makes its own: "ZZ TEST SCRUM-1167 on", Tuesday 1 December 2026 (in the past: nothing is scheduled
// to print for it), no package, one invented show "ZZ TEST Bubble Show" on the bill. Its Staff BEO
// is read as a PDF (GET only) and turned into a picture here; the party is deleted in the clean-up.
const { A, st, save } = S;
st.phase = '07b-floresta-paper';
const r = await A.call('POST', '/admin/events', {
  branchId: st.floresta.id, eventType: 'birthday', title: 'ZZ TEST SCRUM-1167 on', childName: 'ZZ TEST Pim', kidTurningAge: 6,
  eventDate: '2026-12-01', startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4,
  locationText: 'ZZ TEST Party Room D', bookingName: 'ZZ TEST Booking', status: 'upcoming',
});
S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
st.created.push({ id: r.body.id, title: r.body.title, kind: 'party', at: new Date().toISOString(), by: 'route' });
st.pOn = { id: r.body.id, title: r.body.title, createdAt: r.body.createdAt ?? new Date().toISOString() };
save();
const show = await A.call('POST', `/beo/events/${st.pOn.id}/entertainment-selections`, { name: 'ZZ TEST Bubble Show', durationMinutes: 30, billable: true });
S.assert.equal(show.status, 201, JSON.stringify(show.body).slice(0, 300));
st.pOn.show = { id: show.body.id, name: show.body.name, billable: show.body.billable };
save();
const staff = await S.paper(st.pOn.id, 'staff', 'floresta-on-staff-beo');
const flat = staff.text.replace(/\s+/g, ' ');
const at = flat.indexOf('Extras on the bill');
const out = { party: st.pOn, status: staff.status, pdf: staff.pdf, extrasFlat: at >= 0 ? S.scrub(flat.slice(at, at + 120)) : null, saysDepositOnPos: /deposit and bill on the POS, no money on this sheet/i.test(flat) };
out.pictures = S.pdfPictures(staff.file, `${S.WORK}/paper-floresta-on`);
st.florestaPaper = out; save();
return out;
