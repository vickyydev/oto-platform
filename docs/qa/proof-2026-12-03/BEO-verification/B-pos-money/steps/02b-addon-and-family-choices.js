// Story step 1, continued (HR app): on party B, the package's paid show "Bracelet Making" (฿100
// each, billed at the POS) taken for 10 children through the Event part's route (the Event
// window's Save); then the family's set-menu choices made on the family's own menu page, as a
// family does from the menu link: the link is only MADE through the route the record's button
// uses (no message is sent: the party has no chat) and opened in a separate browser context with
// no sign-in. No money, no message.
const { A, st, save, APP, browser, raw } = S;
st.phase = '02b-addon-family';
const id = st.B.id;
const bracelet = st.B.snapshotItems.find((i) => /Bracelet/i.test(i.label ?? ''));
S.assert.ok(bracelet, 'the paid show line');
let beo = await A.call('GET', `/events/${id}/beo`);
const ev = await A.call('PUT', `/events/${id}/beo/parts/event`, { version: beo.body.partVersions.event, addOns: [{ id: bracelet.id, qty: 10 }] });
S.assert.equal(ev.status, 200, `event: ${ev.status} ${JSON.stringify(ev.body).slice(0, 400)}`);
st.B.addOn = { label: bracelet.label, qty: 10, unitSatang: bracelet.price };
// The family's choices.
const link = await A.call('POST', '/beo/set-menu-selections', { eventId: id, templateId: st.packageUsed.setMenuTemplateId });
S.assert.equal(link.status, 201, `link: ${link.status} ${JSON.stringify(link.body).slice(0, 200)}`);
const token = link.body.token;
S.assert.match(token ?? '', /^[0-9a-f]{48}$/);
const fam = await browser.newContext({ viewport: { width: 430, height: 1100 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
const fp = await fam.newPage();
fp.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on: 'family page', method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{48}/g, ':token'), status: r.status(), step: st.phase }); });
await fp.goto(`${APP}/menu-select/${token}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await fp.getByTestId('button-submit-menu-selections').waitFor({ timeout: 90000 });
const tpl = (await A.call('GET', '/beo/set-menu-templates')).body.find((t) => t.id === st.packageUsed.setMenuTemplateId);
const choices = {};
for (const g of (tpl.items ?? []).filter((i) => i.type === 'choice_group')) {
  const opt = g.options[0];
  choices[g.label] = opt;
  await fp.locator(`[id="${g.id}-${opt}"]`).click();
}
await raw(fp, 'family-page-chosen.png', { fullPage: true });
await fp.getByTestId('button-submit-menu-selections').click();
await fp.getByText('Selections Received!').waitFor({ timeout: 60000 });
await fam.close();
beo = await A.call('GET', `/events/${id}/beo`);
st.B.setMenuKids = (beo.body.kitchenPlan?.menus?.kids ?? []).map((l) => `${l.itemName}×${l.quantity}${l.groupId ? ' (set)' : ''}`);
st.B.choices = choices;
save();
return { addOn: st.B.addOn, choices, kids: st.B.setMenuKids, adultsMode: beo.body.kitchenPlan?.menus?.adultsMode ?? null };
