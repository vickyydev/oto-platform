// Read only: how the till's /me names the session's park and till (the harness's station check).
const ctx = await S.browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
const p = await ctx.newPage();
await p.goto(S.POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(S.need('STAGING_RECEPTION_PHONE').replace(/^\+66/, '0'));
await p.locator('input[type="password"]').first().fill(S.need('STAGING_RECEPTION_PASSWORD'));
await p.getByRole('button', { name: 'Sign in', exact: true }).click();
const picker = p.getByRole('heading', { name: 'Which station are you on?' });
let picked = false;
for (let i = 0; i < 180; i++) {
  if (await picker.isVisible().catch(() => false)) { const b = p.getByRole('button', { name: S.STATION, exact: false }).first(); if (await b.isVisible().catch(() => false)) { await b.click(); picked = true; break; } }
  else if (await p.locator('a[href="/parties"]').first().isVisible().catch(() => false)) break;
  await p.waitForTimeout(500);
}
await p.locator('a[href="/parties"]').first().waitFor({ timeout: 60000 });
const me = await p.evaluate(async () => (await (await fetch('/api/me', { credentials: 'include' })).json()));
const shape = (o, d = 0) => (o && typeof o === 'object' && d < 3 ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? shape(v, d + 1) : typeof v])) : typeof o);
const out = { picked, shape: shape(me), op: me.operatorContext ?? null, session: me.session ? { branchId: me.session.branchId, stationId: me.session.stationId } : null };
await p.request.post(`${S.POS}/api/auth/sign-out`, { headers: { 'idempotency-key': S.randomUUID() } }).catch(() => null);
await ctx.close();
return out;
