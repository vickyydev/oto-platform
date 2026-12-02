// AFTER the release, (c): a third invented party with an open bill, for the cards beside the POS. The
// counter deposit party is settled, and a settled party's POS page shows its receipt, not a bill; so
// "ZZ TEST SCRUM-1100 cards" is made as part 1 made its parties (Central Floresta, the park's
// "Birthday package, Central Floresta", dated YESTERDAY so the party-slip job never prints it), its
// new-party steps finished as Review's Finish does. No deposit, no payment: no money.
const { A, st, save } = S;
st.phase = '04b-cards-party';
const before = JSON.parse(S.fs.readFileSync(`${S.OUT}/../before/before.json`, 'utf8'));
const floresta = before.floresta;
const title = 'ZZ TEST SCRUM-1100 cards';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`)).body.filter((e) => e.title === title);
S.assert.ok(existing.length <= 1);
let party;
if (existing.length === 1) party = { id: existing[0].id, title, eventDate: existing[0].eventDate };
else {
  const pk = await A.call('GET', '/beo/birthday-packages');
  const pick = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id)).find((p) => /Birthday package, Central Floresta/i.test(p.name));
  S.assert.ok(pick);
  const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400000));
  const r = await A.call('POST', '/admin/events', {
    branchId: floresta.id, eventType: 'birthday', title, childName: 'ZZ TEST Lio', kidTurningAge: 5,
    eventDate: yesterday, startTime: '13:00', endTime: '15:00', numChildren: 10, numAdults: 6,
    locationText: 'ZZ TEST Party Room B', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  const snap = await A.call('POST', `/beo/events/${r.body.id}/package-snapshot`, { templateId: pick.id });
  S.assert.equal(snap.status, 201, JSON.stringify(snap.body).slice(0, 300));
  party = { id: r.body.id, title, eventDate: yesterday };
}
const steps = await A.call('GET', `/events/${party.id}/beo/steps`);
if (steps.body?.open) S.assert.equal((await A.call('POST', `/events/${party.id}/beo/steps/finish`, {})).status, 200);
st.cardsParty = party; save();
const tb = await A.call('GET', `/events/${party.id}/beo/till-billing`);
const q = tb.body?.billing?.quote;
return { party: `${title} ${party.eventDate}`, reading: tb.body?.status, state: tb.body?.billing?.state, quote: q ? { total: q.totalSatang, deposit: q.depositSatang, balance: q.balanceSatang } : null, writes: st.writes.filter((w) => w.step === '04b-cards-party') };
