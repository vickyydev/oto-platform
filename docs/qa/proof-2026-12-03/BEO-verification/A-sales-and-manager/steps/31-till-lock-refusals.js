// 1b. SCRUM-1061 on the till's lock screen (the web till, never a Pi till): a set-up and a reset
// request for the invented number +1 202 555 0178 are refused in words and stay on the phone step.
// Any other code request from this context is aborted before it leaves. Nothing is signed in.
const { st, save, shot, newContext } = S;
st.phase = '31-till-lock-refusals';
const TILL = 'https://oto-pos-web-staging.onrender.com';
const INVENTED = '+12025550178';
const ctx = await newContext({ width: 1280, height: 900 }, 'T');
await ctx.route(/\/auth\/(setup\/start|password-reset\/request)$/, (route) => {
  let phone = '';
  try { phone = JSON.parse(route.request().postData() ?? '{}').phone ?? ''; } catch { phone = ''; }
  if (String(phone).replace(/[^\d+]/g, '') !== INVENTED) { st.blocked.push({ at: new Date().toISOString(), path: new URL(route.request().url()).pathname, why: 'code request not for the invented number', step: st.phase }); return route.abort('blockedbyclient'); }
  return route.continue();
});
const out = { cases: [] };
for (const mode of ['setup', 'reset']) {
  const page = await ctx.newPage();
  await page.goto(TILL, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const link = mode === 'setup' ? /First shift\? Set up account/ : /Forgot password\?/;
  await page.getByRole('button', { name: link }).click({ timeout: 90000 });
  await page.getByRole('button', { name: 'Select country code' }).first().click();
  await page.getByPlaceholder('Search country or code…').fill('United States');
  await page.locator('div.absolute.z-50 button').filter({ hasText: 'United States' }).first().click();
  await page.locator('input[type="tel"]').first().fill('2025550178');
  const answer = page.waitForResponse((r) => /\/auth\/(setup\/start|password-reset\/request)$/.test(r.url()) && r.request().method() === 'POST', { timeout: 60000 });
  await page.getByRole('button', { name: /^Send code$/ }).click();
  const res = await answer;
  let body = null; try { body = await res.json(); } catch { body = null; }
  await page.waitForTimeout(900);
  const row = {
    mode, status: res.status(), code: body?.error?.code ?? null, apiWords: body?.error?.message ?? null,
    shown: (await page.locator('.text-destructive, [role="alert"]').allInnerTexts()).map((t) => t.trim()).filter(Boolean).slice(0, 3),
    codeBox: await page.locator('input[placeholder="123456"]').count(),
    codeSentNotice: await page.getByText(/Code sent by SMS/).count(),
    sendStillThere: await page.getByRole('button', { name: /^Send code$/ }).count(),
  };
  row.staysOnPhoneStep = row.codeBox === 0 && row.codeSentNotice === 0 && row.sendStillThere === 1;
  await shot(page, `a51-till-${mode}-refused.png`, { what: `the web till's lock screen, ${mode} for an invented number: refused in words, still on the phone step`, masks: [page.locator('input[type="tel"]'), page.getByText(/^Stored as:/)] });
  out.cases.push(row);
  await page.close();
}
await ctx.close();
st.tillRefusals = out; save();
return out;
