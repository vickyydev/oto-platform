// Harness change: the first 01-find set read-only before the till sign-in, so the administrator's
// station pick (PUT /api/me/session/station) was blocked and that till context was left signed in
// with no station. Sign it out and close it; the steps now pick the till before turning read-only.
const { st, save, POS } = S;
st.phase = '01x-orphan-signout';
const known = new Set(Object.values(S.pos ?? {}).map((s) => s.ctx));
const out = [];
for (const ctx of S.browser.contexts()) {
  if (known.has(ctx) || ctx === S.A.ctx) continue;
  const p = ctx.pages()[0];
  if (!p || !p.url().startsWith(POS)) continue;
  const so = await p.request.post(`${POS}/api/auth/sign-out`, { headers: { 'idempotency-key': S.randomUUID() } }).catch(() => null);
  out.push({ url: p.url().replace(POS, ''), signOut: so?.status() ?? null });
  await ctx.close().catch(() => {});
}
st.orphanSignOut = out; save();
return out;
