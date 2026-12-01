const { call, st } = S;
const ev = await call('GET', `/admin/events?range=all`);
const all = ev.body;
const mila = all.filter((e) => /mila/i.test(e.title || '') || /mila/i.test(e.childName || ''));
const zz = all.filter((e) => /^ZZ TEST/i.test(e.title || '') && e.branchId === st.branch.id && ['birthday', 'private_event'].includes(e.eventType));
return { total: all.length, mila: mila.map((e) => ({ id: e.id, title: e.title, branch: e.branchId === st.branch.id, eventDate: e.eventDate, type: e.eventType })), zzBirthdaysAtFloresta: zz.map((e) => ({ id: e.id, title: e.title, eventDate: e.eventDate, startTime: e.startTime, status: e.status })).slice(0, 40) };
