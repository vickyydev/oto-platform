// BEFORE the release. No party of the park's own holds a typed deposit beside a POS quote (step 00:
// 76 parties with a deposit, every one "no quote" at the POS: none has a package in the OTO App),
// so the record cannot name one "recorded in the BEO". To see that case across the release, an
// invented party is made the way part 1 made its parties (Central Floresta, the park's "Birthday
// package, Central Floresta", dated YESTERDAY so the party-slip job never prints it) and a deposit
// of ฿2,000 is TYPED on it through the record's manager door that this release removes ("Record a
// deposit paid"). No money is taken: no tender, no drawer, nothing in End of Day. Its record is
// read and photographed (invented, nothing to mask).
const { A, st, save, APP } = S;
st.phase = '01b-before-typed';
const floresta = st.floresta;
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const usable = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const pick = usable.find((p) => /Birthday package, Central Floresta/i.test(p.name));
S.assert.ok(pick, 'the park\'s birthday package');
const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400000));
const title = 'ZZ TEST SCRUM-1100 typed';
const existing = (await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`)).body.filter((e) => e.title === title);
S.assert.ok(existing.length <= 1, 'at most one typed party');
let party;
if (existing.length === 1) {
  // Made by the first try of this step (it stopped on the steps frame, below), package applied.
  party = { id: existing[0].id, title, eventDate: existing[0].eventDate, madeBy: 'first try' };
} else {
  const r = await A.call('POST', '/admin/events', {
    branchId: floresta.id, eventType: 'birthday', title, childName: 'ZZ TEST Ari', kidTurningAge: 6,
    eventDate: yesterday, startTime: '10:00', endTime: '12:00', numChildren: 10, numAdults: 6,
    locationText: 'ZZ TEST Party Room B', bookingName: 'ZZ TEST Booking', status: 'upcoming',
  });
  S.assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  const snap = await A.call('POST', `/beo/events/${r.body.id}/package-snapshot`, { templateId: pick.id });
  S.assert.equal(snap.status, 201, JSON.stringify(snap.body).slice(0, 300));
  party = { id: r.body.id, title, eventDate: yesterday };
}
st.typedParty = party; save();
// A party made today opens in its new-party steps (story I) until they are finished: finished here
// as Review's Finish does, so it opens in the record like every older party.
const steps = await A.call('GET', `/events/${party.id}/beo/steps`);
if (steps.body?.open) {
  const fin = await A.call('POST', `/events/${party.id}/beo/steps/finish`, {});
  S.assert.equal(fin.status, 200, JSON.stringify(fin.body).slice(0, 300));
  party.stepsFinished = fin.body?.finished ?? null;
}
// The record's manager door, as a manager would use it before this release.
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${party.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
for (let i = 0; i < 45; i++) { const c = await S.cells(page); if (!/Reading the POS/.test(c.still + c.deposit) && c.still) break; await S.sleep(1000); }
await page.getByTestId('beo-record-part-money').click();
await page.getByTestId('beo-record-money-typed-open').click();
await page.getByTestId('beo-record-money-typed-amount').fill('2000');
await page.getByTestId('beo-record-money-typed-save').click();
await S.sleep(4000);
const dialogOpen = await page.getByTestId('beo-record-money-typed-dialog').isVisible().catch(() => false);
const before = await S.recordRead(party, 'b02-typed-party-before-release.png', 'BEFORE the release: an invented party with a deposit of ฿2,000 typed through the record\'s manager door: Deposit "recorded in the BEO", Still to pay from the POS');
st.typedParty.before = before; save();
const file = `${S.OUT}/before.json`;
const kept = JSON.parse(S.fs.readFileSync(file, 'utf8'));
kept.typedParty = st.typedParty;
S.fs.writeFileSync(file, S.scrub(JSON.stringify(kept, null, 2)) + '\n');
return { party: `${title} ${yesterday}`, package: pick.name, dialogOpen, deposit: before.deposit, still: before.still, tb: before.tillBilling, writes: st.writes.filter((w) => w.step === '01b-before-typed') };
