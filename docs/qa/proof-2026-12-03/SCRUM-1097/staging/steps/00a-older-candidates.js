// BEFORE the release: the older parties at Central Floresta that the POS reads food for, stored
// before today, on a day ahead within the till's reach. Read only; names never leave the laptop
// (every party's names of those days are added to the masks; the answer gives ids, dates and counts).
const { A, st, save, walkNames } = S;
st.phase = '00a-older-candidates';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
S.assert.ok(floresta, 'Central Floresta');
st.floresta = { id: floresta.id, name: floresta.name };
const list = await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`);
S.assert.equal(list.status, 200);
const todayBkk = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date());
const startOfTodayUtc = Date.parse(`${todayBkk}T00:00:00+07:00`);
const ahead = (d) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${todayBkk}T00:00:00Z`)) / 86400000);
for (const e of list.body) walkNames(e);
const pool = list.body.filter((e) => !/^ZZ TEST/i.test(e.title ?? '') && e.eventDate && ahead(String(e.eventDate).slice(0, 10)) >= 1 && ahead(String(e.eventDate).slice(0, 10)) <= 45 && Date.parse(e.createdAt ?? '2100-01-01') < startOfTodayUtc && !(e.isArchived ?? e.archived));
const out = [];
for (const e of pool.slice(0, 40)) {
  const beo = await A.call('GET', `/events/${e.id}/beo`);
  if (beo.status !== 200) continue;
  walkNames(beo.body);
  const kp = beo.body.kitchenPlan ?? {};
  const menus = kp.menus ?? {};
  const kids = Array.isArray(menus.kids) ? menus.kids.length : 0;
  const adults = Array.isArray(menus.adults) ? menus.adults.length : 0;
  out.push({ id: e.id, eventDate: String(e.eventDate).slice(0, 10), createdBeforeToday: true, type: e.eventType ?? null, foodRequired: kp.foodRequired ?? kp.food_required ?? null, kids, adults, adultsDiffer: menus.adultsDiffer ?? null, adultsMode: menus.adultsMode ?? null, setMenu: !!(kp.setMenuEnabled ?? kp.set_menu_enabled), stepsDone: !!beo.body.beoStepsDoneAt });
}
st.olderCandidates = out;
save();
return { today: todayBkk, listed: list.body.length, pool: pool.length, candidates: out.filter((c) => c.kids + c.adults > 0) };
