// (b) The Food & Drinks window's set-menu banner on a party with a set menu chosen (found in step 01):
// the tint runs the whole row and the "Send the menu link" button sits inside it. Opened, measured,
// pictured, CANCEL. Nothing is typed or pressed in the window; no page write is allowed.
const { A, st, save, APP, shot } = S;
st.phase = '07-food-window';
const page = A.page;
S.allow.length = 0;
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
const pick = st.withSetMenu.find((c) => /^ZZ/i.test(c.title)) ?? st.withSetMenu[0];
S.assert.ok(pick, 'a party with a set menu chosen');
st.foodParty = { id: pick.id, park: pick.park, eventDate: pick.eventDate, zz: /^ZZ/i.test(pick.title) };
const versionsBefore = (await A.call('GET', `/events/${pick.id}/beo`)).body.partVersions;
const out = { party: st.foodParty };
for (const [w, h] of [[1440, 1000], [820, 1180]]) {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(`${APP}/studio/events/list?beo=${pick.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(2500);
  await page.getByTestId('beo-record-part-food').first().click();
  await S.sleep(800);
  await page.getByTestId('beo-record-edit-food').first().click();
  await page.getByTestId('beo-window-food').waitFor({ timeout: 60000 });
  await S.sleep(1500);
  const banner = page.getByTestId('fw-set-menu-banner');
  await banner.waitFor({ timeout: 15000 });
  await banner.scrollIntoViewIfNeeded();
  await S.sleep(400);
  const r = {
    words: norm(await banner.innerText()),
    tone: await banner.getAttribute('data-tone'),
    geometry: await banner.evaluate((el) => {
      const b = el.getBoundingClientRect();
      const btn = el.querySelector('[data-testid="fw-menu-link"]');
      const bb = btn ? btn.getBoundingClientRect() : null;
      const parent = el.parentElement.getBoundingClientRect();
      const bg = getComputedStyle(el).backgroundColor;
      return { bannerWidth: Math.round(b.width), rowWidth: Math.round(parent.width), background: bg, buttonInside: bb ? bb.left >= b.left - 0.5 && bb.right <= b.right + 0.5 && bb.top >= b.top - 0.5 && bb.bottom <= b.bottom + 0.5 : null, button: btn ? btn.textContent.trim() : null };
    }),
  };
  out[w] = r;
  st.reads.foodWindow = out; save();
  await shot(page, `p07-food-window-banner-${w}.png`, { what: `the Food & Drinks window at ${w}: the set-menu banner's tint across its row, "Send the menu link" inside it (not pressed)` });
  await page.getByTestId('beo-window-cancel').click();
  const leave = page.getByTestId('beo-record-leave-discard');
  if (await leave.isVisible({ timeout: 3000 }).catch(() => false)) await leave.click();
  await page.getByTestId('beo-window-food').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  r.closed = !(await page.getByTestId('beo-window-food').isVisible().catch(() => false));
}
await page.setViewportSize({ width: 1440, height: 1000 });
const versionsAfter = (await A.call('GET', `/events/${pick.id}/beo`)).body.partVersions;
out.versionsSame = JSON.stringify(versionsBefore) === JSON.stringify(versionsAfter);
out.blockedWrites = st.blockedWrites.filter((b) => b.step === st.phase);
out.sendAttempts = st.sendAttempts.length;
st.reads.foodWindow = out; save();
S.assert.ok(out.versionsSame, 'the party is as found');
return out;
