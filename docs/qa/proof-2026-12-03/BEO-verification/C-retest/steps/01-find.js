// Read only. Where the re-test starts from: the parks and the record switch, the park's birthday
// packages and set menus, the park's till menu (each item's station), the ZZ TEST parties that stand
// already (A's and B's leftovers), the parties that have a family's chat linked (counts only for the
// park's own), and the app's running version.
const { A, st, save } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
const chalong = branches.body.find((b) => /Chalong/.test(b.name ?? ''));
st.floresta = { id: floresta.id, name: floresta.name };
st.chalong = chalong ? { id: chalong.id, name: chalong.name } : null;
const view = await A.call('GET', '/beo/record-view');
st.recordViewBefore = view.body;
const pk = await A.call('GET', '/beo/birthday-packages');
const packages = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const sm = await A.call('GET', '/beo/set-menu-templates');
const menu = await A.call('GET', `/beo/till-menu?parkId=${floresta.id}`);
S.assert.equal(menu.status, 200, `till menu ${menu.status}`);
const items = (menu.body.parks ?? []).flatMap((p) => p.items ?? (p.categories ?? []).flatMap((c) => (c.items ?? []).map((i) => ({ ...i, category: c.name ?? c.label ?? null }))));
S.tillMenuStations = Object.fromEntries(items.filter((i) => i.code).map((i) => [i.code, i.station ?? null]));
S.tillMenu = items;
const all = await A.call('GET', '/admin/events?range=all');
const zz = all.body.filter((e) => /^ZZ/i.test(e.title ?? ''));
const withChat = all.body.filter((e) => e.inboxConversationId);
for (const e of all.body) if (!/^ZZ/i.test(e.title || '')) S.walkNames(e);
const parkOf = (id) => branches.body.find((b) => b.id === id)?.name ?? null;
st.zzBefore = zz.map((e) => ({ id: e.id, title: e.title, date: e.eventDate, park: parkOf(e.branchId), archived: Boolean(e.archivedAt ?? e.isArchived), chat: Boolean(e.inboxConversationId) }));
st.found = {
  runtime: await S.runtime(),
  recordViewParks: view.body.parks, flor: view.body.parks?.includes(floresta.id), chal: chalong ? view.body.parks?.includes(chalong.id) : null,
  packages: packages.map((p) => ({ id: p.id, name: p.name, branch: p.branchId === floresta.id ? 'floresta' : p.branchId ? 'other' : null, kidsIncluded: p.kidsIncluded, adultsIncluded: p.adultsIncluded, priceWeekday: p.priceWeekday, priceWeekend: p.priceWeekend, setMenuTemplateId: p.setMenuTemplateId, includedSummary: p.includedSummary ?? null })),
  setMenus: (sm.body ?? []).filter((t) => !t.branchId || t.branchId === floresta.id).map((t) => ({ id: t.id, name: t.name, groups: (t.items ?? []).filter((i) => i.type === 'choice_group').map((i) => ({ id: i.id, label: i.label, options: (i.options ?? []).map((o) => o.label ?? o.name ?? o) })) })),
  tillMenuCount: items.length,
  tillMenuSample: items.filter((i) => /Pad Thai|Fried rice|Coke|Hotdog|Ice cream|Mac|Nugget|Juice|Lemonade/i.test(i.name)).map((i) => `${i.code}|${i.name}|${i.priceSatang}|${i.station ?? ''}`),
  counts: { all: all.body.length, zz: zz.length, withChat: withChat.length },
  zz: st.zzBefore,
};
save();
return st.found;
