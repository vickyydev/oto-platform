// Harness step made during the run (attempt-02): the tills were released again with the warning's
// light-theme ink (24071b83c), and this browser's till still ran the release before from its
// service worker's cache. Its session is signed out and closed, and the till is opened again in a
// fresh context (no cache), at the same invented till.
const { st, save, POS, randomUUID } = S;
st.phase = '00f-till-fresh';
const old = S.pos;
let signOut = null;
if (old) {
  const so = await old.page.request.post(`${POS}/api/auth/sign-out`, { headers: { 'idempotency-key': randomUUID() } }).catch(() => null);
  signOut = so?.status() ?? null;
  await old.ctx.close().catch(() => {});
}
S.pos = null;
const fresh = await S.tillSession();
const bundle = await fresh.page.evaluate(() => [...document.scripts].map((s) => s.src).filter(Boolean).map((s) => s.split('/').pop()));
st.tillFresh = { at: new Date().toISOString(), oldSignOut: signOut, bundle, station: st.tillStation };
save();
return st.tillFresh;
