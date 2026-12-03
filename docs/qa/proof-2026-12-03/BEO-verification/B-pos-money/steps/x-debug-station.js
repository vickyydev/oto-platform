// Read only: what the station reads answer for the session's till (shape only).
const ctx = await S.browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Bangkok', locale: 'en-GB' });
const p = await ctx.newPage();
await p.goto(S.POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
await p.locator('input[inputmode="tel"],input[type="tel"]').first().fill(S.need('STAGING_RECEPTION_PHONE').replace(/^\+66/, '0'));
await p.locator('input[type="password"]').first().fill(S.need('STAGING_RECEPTION_PASSWORD'));
await p.getByRole('button', { name: 'Sign in', exact: true }).click();
const picker = p.getByRole('heading', { name: 'Which station are you on?' });
let names = [];
for (let i = 0; i < 180; i++) {
  if (await picker.isVisible().catch(() => false)) { names = await p.getByRole('button').allInnerTexts(); const b = p.getByRole('button', { name: S.STATION, exact: false }).first(); if (await b.isVisible().catch(() => false)) { await b.click(); break; } }
  else if (await p.locator('a[href="/parties"]').first().isVisible().catch(() => false)) break;
  await p.waitForTimeout(500);
}
await p.locator('a[href="/parties"]').first().waitFor({ timeout: 60000 });
const res = await p.evaluate(async () => {
  const me = await (await fetch('/api/me', { credentials: 'include' })).json();
  const b = me.operatorContext.branchId, s = me.operatorContext.stationId;
  const a = await fetch(`/api/stations/${s}`, { credentials: 'include' }); const at = await a.text();
  const l = await fetch(`/api/branches/${b}/stations`, { credentials: 'include' }); const lt = await l.text();
  return { a: a.status, at: at.slice(0, 400), l: l.status, lt: lt.slice(0, 600) };
});
await p.request.post(`${S.POS}/api/auth/sign-out`, { headers: { 'idempotency-key': S.randomUUID() } }).catch(() => null);
await ctx.close();
return { pickerButtons: names.map((n) => n.replace(/\s+/g, ' ').slice(0, 60)).slice(0, 20), ...res };
