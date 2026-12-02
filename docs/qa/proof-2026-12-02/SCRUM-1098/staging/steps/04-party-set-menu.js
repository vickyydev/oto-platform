// The ZZ TEST set menu on the party, and the family's choices made on the family's own menu page,
// as a family does from the menu link (no message is sent: the party has no chat; the link is only
// made and opened here). Food & Drinks is saved through its part route (story A, the route the
// Food & Drinks window saves with; the window itself is story C), the link through the editor's
// "Get Parent Link" route, the choices through the family page in a separate browser with no
// sign-in.
const { A, st, save, APP, browser, shot } = S;
st.phase = '04-party-set-menu';
const id = st.party.id;
const zz = st.zzTemplate;
S.assert.ok(zz?.id, 'the ZZ TEST set menu');
const beo = await A.call('GET', `/events/${id}/beo`);
const food1 = await A.call('PUT', `/events/${id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  foodRequired: true,
  setMenu: { enabled: true, templateId: zz.id },
  kids: { foodTime: '14:45' },
});
S.assert.equal(food1.status, 200, `food 1: ${food1.status} ${JSON.stringify(food1.body).slice(0, 300)}`);
const link = await A.call('POST', '/beo/set-menu-selections', { eventId: id, templateId: zz.id });
S.assert.equal(link.status, 201, `link: ${link.status}`);
const token = link.body.token;
S.assert.match(token ?? '', /^[0-9a-f]{48}$/);
// The family's page, in a browser with no sign-in.
const fam = await browser.newContext({ viewport: { width: 430, height: 1100 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
const fp = await fam.newPage();
fp.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on: 'family page', method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{48}/g, ':token'), status: r.status(), step: st.phase }); });
await fp.goto(`${APP}/menu-select/${token}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await fp.getByTestId('button-submit-menu-selections').waitFor({ timeout: 90000 });
const items = st.templates.find((t) => t.id === zz.sourceId).items;
const choices = S.familyChoices; // { [groupId]: option }
for (const g of items.filter((i) => i.type === 'choice_group')) {
  const opt = choices[g.id];
  S.assert.ok(opt && g.options.includes(opt), `a choice for ${g.label}`);
  await fp.locator(`[id="${g.id}-${opt}"]`).click();
}
await shot(fp, 'p03-family-menu-page-chosen.png', { fullPage: true, what: "the family's menu page for the ZZ TEST set menu, choices made, before Submit (no sign-in)" });
await fp.getByTestId('button-submit-menu-selections').click();
await fp.getByText('Selections Received!').waitFor({ timeout: 60000 });
await shot(fp, 'p03b-family-menu-page-received.png', { fullPage: true, what: "the family's page after Submit: Selections Received" });
await fam.close();
const after = await A.call('GET', `/events/${id}/beo`);
const kids = (after.body.kitchenPlan?.menus?.kids ?? []).map((l) => ({ itemName: l.itemName, quantity: l.quantity, groupId: l.groupId ?? null, notes: l.notes ?? null, source: l.source ?? null, productCode: l.productCode ?? null }));
st.setMenuOnParty = { templateId: zz.id, kids, at: new Date().toISOString() };
save();
return { food1: { changed: food1.body.changed, version: food1.body.version }, kids, allergy: after.body.allergy };
