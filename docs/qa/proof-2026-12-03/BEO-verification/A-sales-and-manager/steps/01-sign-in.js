// 1. The launcher's sign-in page as a person meets it. A set-up and a reset request for an invented
// number with no account (+1 202 555 0178, a reserved fictional number) are refused in words and
// stay on the phone step (SCRUM-1061). Any other code request from this browser is aborted before it
// leaves. Then the administrator signs in on the same page by typing (credentials through need())
// and opens the OTO App from its tile; that context is the administrator's session A from here on.
const { st, save, LAUNCHER, APP, shot, newContext, watch, callOn, walkNames, addName } = S;
st.phase = '01-sign-in';
const INVENTED = '+12025550178';
const ctx = await newContext({ width: 1440, height: 1000 }, 'A');
const codeAsks = [];
await ctx.route(/\/api\/auth\/(setup\/start|password-reset\/request)$/, (route) => {
  let phone = '';
  try { phone = JSON.parse(route.request().postData() ?? '{}').phone ?? ''; } catch { phone = ''; }
  const digits = String(phone).replace(/[^\d+]/g, '');
  if (digits !== INVENTED) { st.blocked.push({ at: new Date().toISOString(), path: new URL(route.request().url()).pathname, why: 'code request for a number that is not the invented one', step: st.phase }); return route.abort('blockedbyclient'); }
  codeAsks.push(new URL(route.request().url()).pathname);
  return route.continue();
});
const page = await ctx.newPage();
watch(page, 'A');
const out = { at: new Date().toISOString(), cases: [] };
for (const mode of ['setup', 'reset']) {
  await page.goto(LAUNCHER, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const link = mode === 'setup' ? /First shift\? Set up account/ : /Forgot password\?/;
  await page.getByRole('button', { name: link }).click({ timeout: 90000 });
  await page.locator('input[type="tel"]').first().fill(INVENTED);
  const answer = page.waitForResponse((r) => /\/auth\/(setup\/start|password-reset\/request)$/.test(r.url()) && r.request().method() === 'POST', { timeout: 60000 });
  await page.getByRole('button', { name: /^Send code$/ }).click();
  const res = await answer;
  let body = null; try { body = await res.json(); } catch { body = null; }
  await page.waitForTimeout(900);
  const row = {
    mode,
    status: res.status(),
    code: body?.error?.code ?? (body?.ok === true ? 'ok' : null),
    apiWords: body?.error?.message ?? null,
    shown: (await page.locator('.text-destructive').allInnerTexts()).map((t) => t.trim()).filter(Boolean),
    heading: (await page.locator('h2').first().innerText()).trim(),
    codeBox: await page.locator('input[placeholder="123456"]').count(),
    receivedButton: await page.getByRole('button', { name: /I received my code/ }).count(),
    sendStillThere: await page.getByRole('button', { name: /^Send code$/ }).count(),
  };
  row.staysOnPhoneStep = row.codeBox === 0 && row.receivedButton === 0 && row.sendStillThere === 1;
  row.saidInWords = row.shown.length > 0;
  await shot(page, `a01-launcher-${mode}-refused.png`, { what: `launcher ${mode} request for an invented number: refused in words, still on the phone step`, masks: [page.locator('input[type="tel"]')] });
  out.cases.push(row);
}
out.codeRequestsSent = codeAsks;
// Sign in by typing, as a person does.
await page.goto(LAUNCHER, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.locator('input[type="tel"]').first().fill(S.need('STAGING_ADMIN_PHONE'));
await page.locator('input[type="password"]').first().fill(S.need('STAGING_ADMIN_PASSWORD'));
await page.getByRole('button', { name: /^Sign in$/ }).click();
const tile = page.getByRole('button', { name: /^Open OTO App/ });
await tile.waitFor({ timeout: 90000 });
await page.waitForTimeout(1500);
out.tiles = await page.getByRole('button', { name: /^Open / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
await shot(page, 'a02-launcher-signed-in.png', { what: 'the launcher after signing in: the app tiles' });
const exchange = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/handoff' && r.request().method() === 'POST', { timeout: 120000 });
await tile.click();
const ex = await exchange;
out.appHandoff = ex.status();
await page.waitForURL((u) => u.origin === APP && !u.hash.includes('handoff'), { timeout: 90000 });
await page.waitForTimeout(2500);
const callOrigin = callOn(ctx);
const call = (method, route, body) => callOrigin(APP, method, route, body);
const user = await call('GET', '/user');
walkNames(user.body);
for (const k of ['fullName', 'firstName', 'lastName', 'nickname', 'username', 'name']) addName(user.body?.[k]);
S.A = { ctx, page, call, callOrigin, role: user.body?.role, userId: user.body?.id, tag: 'A' };
S.sessions.A = S.A;
out.role = S.A.role;
out.landedOn = new URL(page.url()).pathname;
const cfg = await call('GET', '/qa-reports/config');
st.runtimeAtStart = cfg.body?.version ?? null;
out.runtime = st.runtimeAtStart;
st.signIn = out; save();
return out;
