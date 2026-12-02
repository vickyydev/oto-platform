// Set-up: Central Floresta, the park's own birthday package, and two invented parties made through
// the HR app's own routes with that package applied: "ZZ TEST SCRUM-1100 deposit" and
// "ZZ TEST SCRUM-1100 refund". Both are dated YESTERDAY on the park's calendar on purpose: the
// platform's party-slip job prints a party's kitchen and bar slips at the park's printers on the
// party's own day, so a party of today or later would reach the real kitchen; yesterday's is never
// printed by it. Money is counted on the day it is taken (today) whatever the party's date.
// No payment, no phone, no message here.
const { A, st, save } = S;
st.phase = '01-setup';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Central Floresta/.test(b.name));
S.assert.ok(floresta, 'Central Floresta');
st.floresta = { id: floresta.id, name: floresta.name };
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const usable = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const pick = usable.find((p) => /Birthday package, Central Floresta/i.test(p.name)) ?? usable.find((p) => !/^ZZ TEST/i.test(p.name)) ?? usable[0];
S.assert.ok(pick, 'a birthday package at Central Floresta');
const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400000));
st.partyDate = yesterday;
const make = async (title, child) => {
  const existing = (await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`)).body.filter((e) => e.title === title);
  S.assert.equal(existing.length, 0, `no "${title}" yet`);
  const r = await A.call('POST', '/admin/events', {
    branchId: floresta.id, eventType: 'birthday', title, childName: child, kidTurningAge: 7,
    eventDate: yesterday, startTime: '10:00', endTime: '12:00', numChildren: 10, numAdults: 6,
    locationText: 'ZZ TEST Party Room B', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  const snap = await A.call('POST', `/beo/events/${r.body.id}/package-snapshot`, { templateId: pick.id });
  S.assert.equal(snap.status, 201, JSON.stringify(snap.body).slice(0, 300));
  const tb = await A.call('GET', `/events/${r.body.id}/beo/till-billing`);
  const q = tb.body?.billing?.quote;
  return { id: r.body.id, title, eventDate: r.body.eventDate ?? yesterday, package: pick.name, createdAt: new Date().toISOString(), tillBilling: { status: tb.status, reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, quote: q ? { totalSatang: q.totalSatang, depositSatang: q.depositSatang, balanceSatang: q.balanceSatang } : null, noQuote: tb.body?.billing?.noQuote ?? null } };
};
st.p1 = await make('ZZ TEST SCRUM-1100 deposit', 'ZZ TEST Noa');
save();
st.p2 = await make('ZZ TEST SCRUM-1100 refund', 'ZZ TEST Kai');
save();
return { floresta: st.floresta, packages: usable.map((p) => p.name), picked: pick.name, partyDate: yesterday, p1: st.p1, p2: st.p2 };
