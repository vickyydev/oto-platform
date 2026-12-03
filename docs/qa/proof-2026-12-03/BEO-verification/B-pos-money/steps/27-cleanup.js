// Clean-up (HR app, administrator): party B holds a POS sale (settled, then refunded) and a ฿2,000
// cash deposit that stays with the party (the owner's ruling of 3 December), so it is ARCHIVED,
// not deleted (More, Archive… posts this route). Party C has no payment of any kind and is
// DELETED. Each read back; the record switch read (as found: on at Central Floresta, off at
// Robinson Chalong); End of Day read once more (read only, never closed).
const { A, st, save } = S;
st.phase = '27-cleanup';
const out = { at: new Date().toISOString() };
const arch = await A.call('POST', `/admin/events/${st.B.id}/archive`, { archived: true });
const bBack = await A.call('GET', `/admin/events/${st.B.id}`);
out.B = { archive: arch.status, readBack: bBack.status, isArchived: bBack.body?.isArchived ?? null };
const del = await A.call('DELETE', `/admin/events/${st.C.id}`);
const cBack = await A.call('GET', `/admin/events/${st.C.id}`);
out.C = { delete: del.status, readBack: cBack.status };
const list = (await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`)).body;
out.leftNamedVerify = list.filter((e) => /^ZZ TEST VERIFY/i.test(e.title ?? '')).map((e) => ({ title: e.title, archived: e.isArchived ?? null }));
const view = await A.call('GET', '/beo/record-view');
out.switch = { parks: view.body.parks, sameAsFound: JSON.stringify(view.body.parks) === JSON.stringify(st.recordViewBefore?.parks) };
out.eodFinal = await S.eod('final, after the clean-up');
st.cleanup = out; save();
return out;
