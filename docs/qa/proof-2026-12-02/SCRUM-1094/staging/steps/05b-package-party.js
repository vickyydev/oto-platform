// The Mila party has no package, so the POS cannot quote it: the record says so ("No quote from
// the POS") where the POS party page shows ฿0. For figures to compare, a second invented party
// is made at Central Floresta on the same day with one of the park's birthday packages applied
// (no payment, no phone, no message); it is deleted again in step 09. Mila is not touched.
const { A, st, save } = S;
st.phase = '05b-package-party';
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const usable = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === st.floresta.id));
const pick = usable.find((p) => /^ZZ TEST/i.test(p.name)) ?? usable[0];
S.assert.ok(pick, 'a birthday package at Central Floresta');
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`)).body.filter((e) => /^ZZ TEST SCRUM-1094 money/.test(e.title || ''));
let party = existing[0];
if (!party) {
  const r = await A.call('POST', '/admin/events', {
    branchId: st.floresta.id, eventType: 'birthday', title: 'ZZ TEST SCRUM-1094 money check', childName: 'ZZ TEST Leo', kidTurningAge: 7,
    eventDate: st.party.eventDate, startTime: '10:00', endTime: '12:00', numChildren: 10, numAdults: 6,
    locationText: 'ZZ TEST Party Room B', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 200));
  party = r.body;
  st.createdMoney = { id: party.id, title: party.title, at: new Date().toISOString() };
  save();
}
const snap = await A.call('POST', `/beo/events/${party.id}/package-snapshot`, { templateId: pick.id });
S.assert.equal(snap.status, 201, JSON.stringify(snap.body).slice(0, 200));
st.moneyParty = { id: party.id, title: party.title, eventDate: party.eventDate ?? st.party.eventDate, package: pick.name, snapshot: snap.status };
S.moneyTarget = { id: party.id, eventDate: st.moneyParty.eventDate, tag: 'package' };
const tb = await A.call('GET', `/events/${party.id}/beo/till-billing`);
st.moneyParty.tillBilling = { readingStatus: tb.body?.status, state: tb.body?.billing?.state, quote: tb.body?.billing?.quote ? { totalSatang: tb.body.billing.quote.totalSatang, depositSatang: tb.body.billing.quote.depositSatang, balanceSatang: tb.body.billing.quote.balanceSatang, packageName: tb.body.billing.quote.packageName } : null, noQuote: tb.body?.billing?.noQuote ?? null };
save();
return { packages: usable.map((p) => p.name), moneyParty: st.moneyParty };
