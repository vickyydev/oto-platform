// (b) The same part open in two browser sessions (two signed-in sessions of the staging admin, each
// its own browser context). Both open Food & Drinks; the first types a kitchen note and saves; the
// second types its own and saves: refused "Changed by … at …", nothing written, its typing still
// on screen. Then the second loads the newest (its own change kept on top) and saves.
const { A, st, save, APP, shot } = S;
st.phase = '04-b-two-sessions';
const id = st.party.id;
const open = async (page) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('fw-kitchen-notes').waitFor({ timeout: 60000 });
};
if (!S.B) {
  S.B = await S.appSession({ width: 1440, height: 1000 });
  S.sessions = { A, B: S.B };
}
const B = S.B;
await open(A.page);
await open(B.page);
const versionBefore = (await A.call('GET', `/events/${id}/beo`)).body.partVersions.food;
// The first session saves.
await A.page.getByTestId('fw-kitchen-notes').fill('ZZ TEST note from the first window');
const putA = A.page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 120000 });
await A.page.getByTestId('beo-window-save').click();
const resA = await putA;
await A.page.getByTestId('fw-kitchen-notes').waitFor({ state: 'detached', timeout: 60000 });
// The second session, opened before that Save, types and saves.
const typedB = 'ZZ TEST typed in the second window';
await B.page.getByTestId('fw-kitchen-notes').fill(typedB);
const putB = B.page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 120000 });
await B.page.getByTestId('beo-window-save').click();
const resB = await putB;
const bodyB = await resB.json().catch(() => null);
const banner = B.page.getByTestId('beo-window-banner');
await banner.waitFor({ timeout: 30000 });
await S.sleep(500);
const bannerWords = (await banner.innerText()).replace(/\s+/g, ' ').trim();
const stillTyped = await B.page.getByTestId('fw-kitchen-notes').inputValue();
await shot(B.page, 'p05-second-window-refused.png', { what: 'the second session: Save refused "Changed by ████ at …", nothing saved, its typing still in the box, Load the newest offered' });
const stored = (await A.call('GET', `/events/${id}/beo`)).body;
const storedNotes = stored.kitchenPlan?.notes ?? stored.kitchenPlan?.kitchenNotes ?? null;
// Load the newest: the newest read with this session's own change on top, listed.
await B.page.getByTestId('beo-window-load-newest').click();
await B.page.getByTestId('beo-window-banner').filter({ hasText: /loaded|newest/i }).waitFor({ timeout: 60000 });
await S.sleep(500);
const loadedWords = (await B.page.getByTestId('beo-window-banner').innerText()).replace(/\s+/g, ' ').trim();
const afterLoad = await B.page.getByTestId('fw-kitchen-notes').inputValue();
await shot(B.page, 'p06-second-window-loaded-newest.png', { what: 'the second session after Load the newest: its own kitchen note kept on top of the newest, listed' });
const putB2 = B.page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 120000 });
await B.page.getByTestId('beo-window-save').click();
const resB2 = await putB2;
await B.page.getByTestId('fw-kitchen-notes').waitFor({ state: 'detached', timeout: 60000 });
const final = (await A.call('GET', `/events/${id}/beo`)).body;
st.b = {
  at: new Date().toISOString(),
  versionBefore,
  first: { status: resA.status() },
  second: { status: resB.status(), code: bodyB?.code ?? null, error: bodyB?.error ?? null, bannerWords, stillTypedSame: stillTyped === typedB },
  storedAfterRefusal: { kitchenNotes: storedNotes },
  loaded: { words: loadedWords, keptOnTop: afterLoad === typedB },
  secondSave: { status: resB2.status() },
  finalKitchenNotes: final.kitchenPlan?.notes ?? final.kitchenPlan?.kitchenNotes ?? null,
};
save();
return st.b;
