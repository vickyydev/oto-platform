// Read only: the parks and the record switch, the park's birthday packages and set menus (names
// only), what ZZ TEST parties stand already, the parties that have a family's chat linked, and any
// settled ZZ TEST party (for the bill question). Real parties are reported as counts only.
const { st, save, walkNames, addName } = S;
const A = S.A;
st.phase = '02-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const parks = branches.body.map((b) => ({ id: b.id, name: b.name, archived: Boolean(b.archived ?? b.archivedAt) }));
const floresta = parks.find((b) => /Floresta/.test(b.name));
const chalong = parks.find((b) => /Chalong/.test(b.name));
const view = await A.call('GET', '/beo/record-view');
const pk = await A.call('GET', '/beo/birthday-packages');
const sm = await A.call('GET', '/beo/set-menu-templates');
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200);
const zz = all.body.filter((e) => /^ZZ TEST/i.test(e.title || ''));
const withChat = all.body.filter((e) => e.inboxConversationId);
for (const e of all.body) if (!/^ZZ TEST/i.test(e.title || '')) { walkNames(e); }
const parkOf = (id) => parks.find((b) => b.id === id)?.name ?? null;
st.parks = parks; st.floresta = floresta; st.chalong = chalong; st.recordViewBefore = view.body;
st.packages = Array.isArray(pk.body) ? pk.body.map((p) => ({ id: p.id, name: p.name, branchId: p.branchId ?? null, active: p.isActive ?? p.active ?? null })) : pk.body;
st.setMenus = Array.isArray(sm.body) ? sm.body.map((p) => ({ id: p.id, name: p.name, branchId: p.branchId ?? null })) : sm.body;
const zzRows = zz.map((e) => ({ id: e.id, title: e.title, date: e.eventDate, park: parkOf(e.branchId), status: e.status, archived: Boolean(e.archivedAt), chat: Boolean(e.inboxConversationId), type: e.eventType ?? e.type ?? null }));
st.zzBefore = zzRows;
const chatRows = withChat.map((e) => ({ id: e.id, zz: /^ZZ/i.test(e.title || ''), title: /^ZZ/i.test(e.title || '') ? e.title : '[a park party]', date: e.eventDate, park: parkOf(e.branchId), status: e.status, archived: Boolean(e.archivedAt) }));
st.chatParties = chatRows;
save();
return {
  parks, recordView: view.body,
  packages: st.packages, setMenus: st.setMenus,
  counts: { all: all.body.length, zz: zz.length, withChat: withChat.length },
  zz: zzRows, chatParties: chatRows,
};
