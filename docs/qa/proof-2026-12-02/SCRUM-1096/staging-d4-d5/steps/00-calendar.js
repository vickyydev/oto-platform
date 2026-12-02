// Before the deploy (BUILD_PLAN 9, risk "Re-keying the dish-time rows loses a Day-of tick": deploy
// outside party hours): the staging calendar of today, every park, read only. Only times, parks and
// whether a party is invented ("ZZ TEST") are kept; no party's name is written.
const { A, st, save } = S;
st.phase = '00-calendar';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
st.parks = branches.body.map((b) => ({ id: b.id, name: b.name }));
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200, 'the events list');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
const nowHm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
const park = (id) => st.parks.find((p) => p.id === id)?.name ?? 'unknown park';
const todays = all.body.filter((e) => e.eventDate === today && !e.isArchived);
const running = todays.filter((e) => (e.startTime ?? '00:00') <= nowHm && nowHm < (e.endTime ?? '23:59'));
const later = todays.filter((e) => (e.startTime ?? '00:00') > nowHm);
st.calendar = {
  readAt: new Date().toISOString(), parkDate: today, parkTime: nowHm, eventsListed: all.body.length,
  today: todays.map((e) => ({ park: park(e.branchId), type: e.eventType, start: e.startTime, end: e.endTime, invented: /^ZZ TEST/i.test(e.title ?? '') })),
  runningNow: running.length, laterToday: later.length,
};
save();
return st.calendar;
