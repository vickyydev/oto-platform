// (a) A manager in the HR app. The only manager sign-in staging holds is the seeded platform
// manager (the till's, STAGING_MANAGER_*, through need()); the SCRUM-1115 proof's two synthetic
// manager logins were deactivated after that proof. This step tries the seeded one through the
// launcher, as a person would, and keeps what the HR app answers. If the HR app lets it in, the
// next step pictures its menu and My Payslips; if not, the HR app's own answer is pictured (it
// holds no name) and the manager's view is proved by the checks instead.
const { st, save, APP, LAUNCHER, need, shot, browser, randomUUID } = S;
st.phase = '02-manager-sign-in';
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
ctx.setDefaultTimeout(30000);
// Reads only from this context, the sign-in and hand-off aside.
await ctx.route((url) => url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/auth/'), (route) => {
  const m = route.request().method();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return route.continue();
  st.blockedWrites.push({ at: new Date().toISOString(), method: m, path: S.idless(new URL(route.request().url()).pathname), step: st.phase });
  save();
  return route.abort('blockedbyclient');
});
const call = async (origin, method, route, body) => {
  const r = await ctx.request.fetch(`${origin}/api${route}`, { method, data: body, headers: method === 'GET' ? {} : { 'Idempotency-Key': randomUUID() }, timeout: 120000 });
  let value; try { value = await r.json(); } catch { value = null; }
  return { status: r.status(), body: value };
};
const out = {};
const signIn = await call(LAUNCHER, 'POST', '/auth/sign-in', { phone: need('STAGING_MANAGER_PHONE'), password: need('STAGING_MANAGER_PASSWORD') });
out.launcherSignIn = signIn.status;
const handoff = signIn.status === 200 ? await call(LAUNCHER, 'POST', '/auth/handoff', { app: 'oto_app' }) : null;
out.launcherHandoff = handoff?.status ?? null;
if (handoff?.status === 200) {
  const page = await ctx.newPage();
  const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 90000 });
  await page.goto(handoff.body.launchUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const ex = await exchange;
  out.appHandoff = ex.status();
  let message = null; try { message = (await ex.json())?.message ?? null; } catch { message = null; }
  out.appHandoffMessage = message ? S.scrub(String(message).slice(0, 240)) : null;
  await S.sleep(3000);
  if (ex.status() !== 200) {
    out.picture = await shot(page, 'SCRUM-1128', 'p02-manager-hr-app-not-linked.png', { what: "The staging manager sign-in through the launcher: the HR app refuses it because no HR app user is linked to that platform account, so no manager's view can be shown on staging" });
  } else {
    S.sessions = { ...(S.sessions ?? { A: S.A }), M: { ctx, callOrigin: call } };
    S.M = { ctx, page, call };
  }
}
if (!S.M) {
  await call(LAUNCHER, 'POST', '/auth/sign-out', {}).catch(() => null);
  await ctx.close().catch(() => {});
}
st.manager = out;
save();
return out;
