// c, the last part. The New Event form offers no money field (step 02: none of Total Value,
// Prepayment Amount, Prepayment Date or Payment Method). What the server's door does with them at a
// park whose POS does not take deposits (PART_ROUTES 24.2, OFF: "made with the four it carries") is
// read through the same route New Event calls, the way the AI assistant or an older page may send
// them: "ZZ TEST PRERELEASE party 3 (route)" at Robinson Chalong, 28 Dec, ฿9,000 total, ฿1,000
// prepaid on 1 Dec in cash. Every home read; the party is deleted in the clean-up.
const { A, st, save } = S;
st.phase = '15-new-event-money-route';
const r = { at: new Date().toISOString() };
const made = await A.call('POST', '/admin/events', {
  branchId: st.chalong.id, eventType: 'birthday', title: 'ZZ TEST PRERELEASE party 3 (route)', childName: 'ZZ TEST Ploy', kidTurningAge: 5,
  eventDate: '2026-12-28', startTime: '10:00', endTime: '12:00', numChildren: 8, numAdults: 4, status: 'upcoming',
  totalValue: 9000, prepaymentAmount: 1000, prepaymentDate: '2026-12-01', prepaymentMethod: 'cash',
});
r.status = made.status;
S.assert.equal(made.status, 201, JSON.stringify(made.body).slice(0, 300));
st.created.push({ id: made.body.id, title: made.body.title, kind: 'party', at: new Date().toISOString(), by: 'route' });
st.p3 = { id: made.body.id, title: made.body.title };
r.answered = { totalValue: made.body.totalValue ?? null, prepaymentAmount: made.body.prepaymentAmount ?? null, prepaymentDate: typeof made.body.prepaymentDate === 'string' ? made.body.prepaymentDate.slice(0, 10) : made.body.prepaymentDate ?? null, prepaymentMethod: made.body.prepaymentMethod ?? null, moneyKept: made.body.moneyKept ?? null };
save();
r.homes = await S.homes(made.body.id);
st.routeParty = r; save();
return r;
