// BEFORE the release (run with `node driver.mjs before any`): read-only. Finds at Central Floresta
// (1) the invented parties this proof uses ("ZZ TEST SCRUM-1100 deposit" with its ฿3,000 counter
// deposit, "ZZ TEST SCRUM-1100 refund", the ZZ TEST Mila party and any other ZZ TEST party of
// December) and (2) an OLDER party of the park's own whose deposit was typed in the BEO (a deposit
// on the party, none taken at the POS, not settled), and reads its record's Deposit and Still to
// pay cells and the POS's billing answer, so the same reading after the release can be compared.
// Names of the park's own parties are held in memory only and masked on every picture.
const { A, st, save, APP } = S;
st.phase = '00-before';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Central Floresta/.test(b.name));
S.assert.ok(floresta, 'Central Floresta');
st.floresta = { id: floresta.id, name: floresta.name };
const list = await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`);
S.assert.equal(list.status, 200);
const events = list.body;
const nameKeys = ['title', 'childName', 'bookingName', 'contactName', 'parentName', 'customerName', 'hostName', 'clientName', 'kidName', 'guardianName'];
const own = events.filter((e) => !/^ZZ TEST/i.test(e.title ?? ''));
const thb = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
const typed = (e) => (e.billing?.depositPaid ? thb(e.billing?.depositPaidAmount) || thb(e.billing?.prepaymentReceived) : thb(e.billing?.prepaymentReceived));
const zz = events.filter((e) => /^ZZ TEST/i.test(e.title ?? '')).map((e) => ({ id: e.id, title: e.title, eventType: e.eventType, eventDate: e.eventDate, appTotal: thb(e.billing?.totalCalculated), appDeposit: typed(e) }));
st.zz = zz;
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
// Older parties of the park's own with a deposit on the party, newest first.
const candidates = own
  .filter((e) => (e.eventType === 'birthday' || e.eventType === 'private_event') && typed(e) > 0)
  .sort((a, b) => (a.eventDate < b.eventDate ? 1 : -1));
const looked = [];
let older = null;
for (const e of candidates) {
  const tb = await A.call('GET', `/events/${e.id}/beo/till-billing`);
  const dr = await A.call('GET', `/events/${e.id}/beo/deposit-request`);
  const q = tb.body?.billing?.quote;
  const posDeposits = dr.body?.answer?.posDeposits ?? dr.body?.posDeposits ?? [];
  const row = { at: e.eventDate, future: e.eventDate >= today, typedThb: typed(e), reading: tb.body?.status ?? null, state: tb.body?.billing?.state ?? null, depositSatang: q?.depositSatang ?? null, balanceSatang: q?.balanceSatang ?? null, posDeposits: posDeposits.length, link: dr.body?.answer?.request?.status ?? dr.body?.request?.status ?? null };
  looked.push(row);
  if (!older && row.reading === 'ok' && row.state !== 'sale' && row.posDeposits === 0 && q && q.depositSatang === row.typedThb * 100) {
    older = e;
    for (const k of nameKeys) S.addName(e[k]);
    S.walkNames(e);
  }
}
st.olderLooked = looked.map((r, i) => ({ n: i + 1, ...r }));
if (!older) { older = candidates.find((e) => e.eventDate >= today) ?? candidates[0]; st.olderFallback = "no party with a typed deposit has a POS quote: the newest is read (its Still to pay is the POS's reason)"; for (const k of nameKeys) S.addName(older[k]); S.walkNames(older); }
S.assert.ok(older, 'an older party with a typed deposit');
st.older = { id: older.id, eventType: older.eventType, eventDate: older.eventDate, typedThb: typed(older), keys: Object.keys(older) };
save();
return { floresta: st.floresta, events: events.length, own: own.length, candidates: candidates.length, quoted: st.olderLooked.filter((r) => r.state !== "no_quote").map((r) => r), fallback: st.olderFallback ?? null, older: { eventType: st.older.eventType, eventDate: st.older.eventDate, typedThb: st.older.typedThb }, rowKeys: Object.keys(events[0] ?? {}) };
