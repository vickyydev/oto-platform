// (b) Money, read only, on a party whose newest payment link is closed (found in step 01; no link is
// made, nothing is pressed): the hint under the link's state names the button the part shows, by the
// same name the button reads ("Ask for the deposit by link", or "Ask for another payment by link"
// once a deposit is paid), never the older editor's "Request deposit". The figure column read too.
// No page write is allowed in this step.
const { A, st, save, APP, shot } = S;
st.phase = '06-money-hint';
const page = A.page;
S.allow.length = 0;
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const pick = st.closedLinks.find((c) => /^ZZ/i.test(c.title)) ?? st.closedLinks[0];
S.assert.ok(pick, 'a party with a closed payment link');
st.moneyParty = { id: pick.id, state: pick.state, closeReason: pick.closeReason, park: pick.park, eventDate: pick.eventDate, zz: /^ZZ/i.test(pick.title) };
const depBefore = await A.call('GET', `/events/${pick.id}/beo/deposit-request`);
const out = { party: st.moneyParty };
for (const [w, h] of [[1440, 1000], [390, 844]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${pick.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-money').first().click();
  await page.getByTestId('beo-record-money-link-state').first().waitFor({ timeout: 60000 });
  await S.sleep(1500);
  const state = page.getByTestId('beo-record-money-link-state').first();
  const r = {
    linkState: norm(await state.innerText()),
    linkTone: await state.getAttribute('data-tone'),
    button: norm(await page.getByTestId('beo-record-money-ask').first().innerText().catch(() => '')),
    rows: await page.locator('[data-testid^="beo-record-money-"][data-tone]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')}:${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim().slice(0, 80)}`)),
    figureCut: await page.evaluate(() => [...document.querySelectorAll('[data-testid$="-amount"] .br-chip, [data-testid$="-amount"]')].some((n) => n.scrollWidth > n.clientWidth + 1)),
    pageWider: await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
  };
  r.hintNamesTheButton = !!r.button && r.linkState.includes(`“${r.button}”`);
  r.saysOlderButton = /Request deposit/.test(r.linkState);
  out[w] = r;
  await state.scrollIntoViewIfNeeded();
  await shot(page, `p06-money-closed-link-${w}.png`, { fullPage: w === 390, what: `Money at ${w}, read only: the closed link's hint names the record's own button` });
}
await page.setViewportSize({ width: 1440, height: 1000 });
const depAfter = await A.call('GET', `/events/${pick.id}/beo/deposit-request`);
// The answer, not its read time (`readAt` is the moment of each read; the first run of this step
// compared the whole body and stopped on that alone, after its pictures; no request was written).
out.depositUnchanged = JSON.stringify(depBefore.body?.answer) === JSON.stringify(depAfter.body?.answer);
out.blockedWrites = st.blockedWrites.filter((b) => b.step === st.phase);
out.sendAttempts = st.sendAttempts.length;
st.reads.money = out; save();
S.assert.ok(out[1440].hintNamesTheButton, 'the hint names the button the part shows');
S.assert.ok(!out[1440].saysOlderButton, 'never the older editor\'s button on the record');
S.assert.ok(out.depositUnchanged, 'the deposit state is as found');
return out;
