// The family answers the kids' set menu on its own page, as a parent does from the menu link, while
// the adults' food is their own menu with Pad Thai × 4 (the plan's D7 case: the adults' preorder
// planned before the family chose). The link is made through the editor's "Get Parent Link" route and
// opened in a browser with no sign-in; no message is sent (the party has no chat). The choices are
// invented: the first option of each choice. Then the BEO and the POS are read again: the kids' list
// holds the set menu, the adults' list is exactly what it was (Pad Thai × 4 only).
const { A, st, save, APP, browser, raw, composite, tillParty, slipPreview } = S;
st.phase = '06-family';
const id = st.party.id;
const strip = (l) => ({ id: l.id ?? null, itemName: l.itemName, quantity: l.quantity, source: l.source ?? null, productCode: l.productCode ?? null, groupId: l.groupId ?? null });
const before = await A.call('GET', `/events/${id}/beo`);
const adultsBefore = (before.body.kitchenPlan?.menus?.adults ?? []).map(strip);
const kidsBefore = (before.body.kitchenPlan?.menus?.kids ?? []).map(strip);
const modeBefore = before.body.kitchenPlan?.menus?.adultsMode ?? null;
const link = await A.call('POST', '/beo/set-menu-selections', { eventId: id, templateId: st.setMenuUsed.id });
S.assert.ok([200, 201].includes(link.status), `link: ${link.status}`);
const token = link.body.token;
S.assert.match(token ?? '', /^[0-9a-f]{48}$/);
const fam = await browser.newContext({ viewport: { width: 430, height: 1100 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
const fp = await fam.newPage();
fp.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.request().method() !== 'GET') st.writes.push({ at: new Date().toISOString(), on: 'family page', method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{48}/g, ':token'), status: r.status(), step: st.phase }); });
await fp.goto(`${APP}/menu-select/${token}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await fp.getByTestId('button-submit-menu-selections').waitFor({ timeout: 90000 });
const choices = {};
for (const g of st.setMenuUsed.groups) {
  const opt = g.options[0];
  choices[g.label] = opt;
  await fp.locator(`[id="${g.id}-${opt}"]`).click();
}
await fp.getByTestId('button-submit-menu-selections').click();
await fp.getByText('Selections Received!').waitFor({ timeout: 60000 });
const famPic = await raw(fp, 'family-received.png', { fullPage: true });
await fam.close();
const after = await A.call('GET', `/events/${id}/beo`);
const adultsAfter = (after.body.kitchenPlan?.menus?.adults ?? []).map(strip);
const kidsAfter = (after.body.kitchenPlan?.menus?.kids ?? []).map(strip);
const modeAfter = after.body.kitchenPlan?.menus?.adultsMode ?? null;
st.family = { at: new Date().toISOString(), choices, modeBefore, modeAfter, adultsBefore, adultsAfter, kidsBefore: kidsBefore.length, kidsAfter, adultsUnchanged: JSON.stringify(adultsBefore) === JSON.stringify(adultsAfter) };
save();
S.assert.equal(modeAfter, 'own');
S.assert.deepEqual(adultsAfter, adultsBefore, "the adults' list moved when the family answered");
S.assert.ok(kidsAfter.some((l) => l.source === 'set_menu'), "the kids' list holds the set menu");
S.assert.ok(!adultsAfter.some((l) => l.source === 'set_menu'), "no set-menu line in the adults' list");
// The POS, after the family's answer.
const r = await tillParty(id, st.party.eventDate, 'family');
const kp = r.body?.kitchenPlan;
const card = await raw(r.till, 'pos-family-card.png', { locator: r.cardBox });
const slips = await slipPreview('family', st.party.title, st.party.location);
st.states = st.states ?? {};
st.states.family = { at: new Date().toISOString(), adultsMode: kp?.adultsMode ?? '(no key)', lines: (kp?.setMenu ?? []).map((l) => ({ name: l.name, chosenOption: l.chosenOption ?? null, qty: l.qty ?? null, audience: l.audience ?? null, origin: l.origin ?? null })), cardText: r.cardText, slips: { kitchen: slips.kitchen, bar: slips.bar } };
save();
const adultsLines = (kp?.setMenu ?? []).filter((l) => l.audience === 'adults');
S.assert.ok(adultsLines.length === 1 && adultsLines[0].qty === 4 && /pad\s*thai/i.test(adultsLines[0].name), `the POS's adults' lines: ${JSON.stringify(adultsLines.map((l) => `${l.qty} ${l.name}`))}`);
await composite('p05-family-answered-adults-unchanged.png', "The family answers the kids' set menu: the adults' own menu stays Pad Thai × 4", [
  { path: famPic, caption: "The family's menu page (ZZ TEST choices), sent" },
  { path: card, caption: 'POS party page after: Kitchen plan card' },
  ...(slips.kitchenPng ? [{ path: slips.kitchenPng, caption: 'Kitchen slip, preview (not printed)' }] : []),
], "the family's set-menu answer lands in the kids' list; the adults' list is unchanged; the POS and the slip preview after it");
return { family: st.family, pos: st.states.family };
