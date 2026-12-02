// A ZZ TEST set menu for this proof: a copy of one of the park group's own set menus (its
// groups, options, till codes and counts as they are, its words untouched), made through the set
// menu route the Settings screen saves with, so the kitchen names typed later sit on a ZZ TEST set
// menu and the park's own set menus are never changed. No kitchen names yet: Settings marks it
// "Kitchen names missing". The source set menu is read only.
const { A, st, save } = S;
st.phase = '02-zz-set-menu';
const source = st.templates.find((t) => t.id === S.sourceTemplateId);
S.assert.ok(source, 'the source set menu');
// The copy keeps every key a set menu item has today and none of the kitchen print's keys.
const strip = (item) => {
  const { kitchenName, portions, optionKitchenNames, optionPortions, ...rest } = item;
  return rest;
};
const items = (source.items ?? []).map(strip);
const name = S.zzTemplateName;
S.assert.match(name ?? '', /^ZZ TEST /);
let made = st.templates.find((t) => t.name === name);
if (!made) {
  const r = await A.call('POST', '/beo/set-menu-templates', { name, items });
  S.assert.equal(r.status, 201, `create: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
  made = { id: r.body.id, name: r.body.name, items: r.body.items, created: true };
}
st.zzTemplate = { id: made.id, name, sourceId: source.id, sourceName: source.name, created: made.created === true };
save();
return { zz: st.zzTemplate, items: made.items };
