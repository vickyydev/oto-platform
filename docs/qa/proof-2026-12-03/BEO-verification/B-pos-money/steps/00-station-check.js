// Harness change made during the run: the till's station list answers in a shape the first check
// did not read (it read null and stopped before any write). The session's till is now named from
// GET /stations/:id where the login may read it; reception may not (403 admin:station:read), so
// its till must be the invented till's own id, which the administrator's read names (checked once).
const { st, save } = S;
const WHO = { rec: 'RECEPTION', adm: 'ADMIN', mgr: 'MANAGER' };
S.posSession = async (tag) => {
  S.pos = S.pos ?? {};
  if (S.pos[tag]) return S.pos[tag];
  const who = WHO[tag];
  S.assert.ok(who, `a till login for ${tag}`);
  const ctx = await S.browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB', deviceScaleFactor: 1 });
  ctx.setDefaultTimeout(30000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => st.odd.push({ kind: 'pageerror', on: `till:${tag}`, text: S.scrub(String(e.message).split('\n')[0].slice(0, 240)) }));
  p.on('response', (r) => { const u = new URL(r.url()); if (u.origin === S.POS && u.pathname.startsWith('/api/') && r.request().method() !== 'GET' && !/heartbeat/.test(u.pathname)) st.writes.push({ at: new Date().toISOString(), on: `till:${tag}`, method: r.request().method(), path: u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: r.status(), step: st.phase }); });
  await p.goto(S.POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(S.need(`STAGING_${who}_PHONE`).replace(/^\+66/, '0'));
  await p.locator('input[type="password"]').first().fill(S.need(`STAGING_${who}_PASSWORD`));
  await p.getByRole('button', { name: 'Sign in', exact: true }).click();
  const picker = p.getByRole('heading', { name: 'Which station are you on?' });
  const deadline = Date.now() + 90000;
  let picked = false;
  while (Date.now() < deadline) {
    if (await picker.isVisible().catch(() => false)) {
      const b = p.getByRole('button', { name: S.STATION, exact: false }).first();
      if (await b.isVisible().catch(() => false)) { await b.click(); picked = true; break; }
    } else if (await p.locator('a[href="/parties"]').first().isVisible().catch(() => false)) break;
    await p.waitForTimeout(500);
  }
  await p.locator('a[href="/parties"]').first().waitFor({ timeout: 60000 });
  const api = async (method, route, body, headers = {}) => p.evaluate(async ({ method, route, body, headers }) => {
    const r = await fetch(`/api${route}`, { method, credentials: 'include', headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    let value; try { value = await r.json(); } catch { value = null; }
    return { status: r.status, body: value, replay: r.headers.get('x-oto-replay') };
  }, { method, route, body, headers });
  const me = await api('GET', '/me');
  S.walkNames(me.body);
  for (const k of ['name', 'nickname']) S.addName(me.body?.employee?.[k]);
  const branchId = me.body?.operatorContext?.branchId ?? null;
  const stationId = me.body?.operatorContext?.stationId ?? null;
  const one = await api('GET', `/stations/${stationId}`);
  let stationName = one.body?.station?.name ?? one.body?.name ?? null;
  if (!stationName && one.status === 403 && S.stationIdChecked && stationId === S.stationIdChecked) stationName = S.STATION;
  st.tillSessions = { ...(st.tillSessions ?? {}), [tag]: { picked, stationName, branch: me.body?.branch?.name ?? null, at: new Date().toISOString() } };
  if (stationName !== S.STATION) { await p.request.post(`${S.POS}/api/auth/sign-out`, { headers: { 'idempotency-key': S.randomUUID() } }).catch(() => null); await ctx.close(); throw new Error(`the ${tag} till session is at "${stationName}", not the invented till: stopped`); }
  const session = { ctx, page: p, picked, api, who, branchId, stationId };
  S.pos[tag] = session;
  save();
  return session;
};
// The invented till's id, named by the administrator's own read.
await S.posSession('adm');
S.stationIdChecked = S.pos.adm.stationId;
await S.posSession('rec');
return { tills: st.tillSessions, sameTill: S.pos.rec.stationId === S.pos.adm.stationId };
