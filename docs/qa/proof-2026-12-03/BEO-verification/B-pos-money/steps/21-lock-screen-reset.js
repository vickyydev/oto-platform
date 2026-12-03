// Story step 9 (the till's lock screen, no sign-in, 1280): "Forgot password?" for an invented
// number with no account, +1 202 555 0170 (the reserved fictional range the SCRUM-1061 proof used;
// its accounts were removed). The browser aborts every other code request before it leaves, so no
// real number can be texted. Expected (SCRUM-1061): the api refuses 404 AUTH_NO_ACCOUNT in words,
// the page shows those words, stays on the phone step with "Send code", and shows no code box, no
// "Code sent" and no "I received my code".
const { st, save, raw, POS } = S;
st.phase = '21-lock-screen-reset';
const PHONE = '+12025550170';
const ctx = await S.browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-GB', timezoneId: 'Asia/Bangkok' });
ctx.setDefaultTimeout(60000);
const blocked = [];
await ctx.route(/\/auth\/(setup\/start|password-reset\/request)$/, (route) => {
  let phone = '';
  try { phone = JSON.parse(route.request().postData() ?? '{}').phone ?? ''; } catch { phone = ''; }
  const digits = String(phone).replace(/[^\d+]/g, '');
  if (!/password-reset\/request$/.test(route.request().url()) || digits !== PHONE) { blocked.push(new URL(route.request().url()).pathname); return route.abort('blockedbyclient'); }
  return route.continue();
});
const page = await ctx.newPage();
const out = { phone: 'the invented +1 202 555 0170' };
try {
  await page.goto(POS, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByRole('button', { name: /Forgot password\?/ }).click({ timeout: 90000 });
  await page.getByRole('button', { name: 'Select country code' }).first().click();
  await page.getByPlaceholder('Search country or code…').fill('United States');
  await page.locator('div.absolute.z-50 button').filter({ hasText: 'United States' }).first().click();
  await page.locator('input[type="tel"]').first().fill('2025550170');
  const answer = page.waitForResponse((r) => r.url().endsWith('/auth/password-reset/request') && r.request().method() === 'POST', { timeout: 60000 });
  await page.getByRole('button', { name: /^Send code$/ }).click();
  const res = await answer;
  let body = null; try { body = await res.json(); } catch {}
  out.status = res.status(); out.code = body?.error?.code ?? (body?.ok === true ? 'ok' : null); out.apiWords = body?.error?.message ?? null;
  await page.waitForTimeout(1000);
  out.shown = (await page.locator('.text-destructive').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  out.codeBox = await page.locator('input[placeholder="123456"]').count();
  out.codeSent = await page.getByText(/Code sent by SMS/).count();
  out.received = await page.getByRole('button', { name: /I received my code/ }).count();
  out.sendStillThere = await page.getByRole('button', { name: /^Send code$/ }).count();
  out.pass = out.status === 404 && out.code === 'AUTH_NO_ACCOUNT' && out.shown.includes(out.apiWords) && out.codeBox === 0 && out.codeSent === 0 && out.received === 0 && out.sendStillThere === 1;
  await page.screenshot({ path: `${S.WORK}/lock-screen-reset-no-account.png`, mask: [page.locator('input[type="tel"]'), page.getByText(/^Stored as:/)], maskColor: '#111111' });
} catch (e) { out.error = String(e.message).split('\n')[0].slice(0, 200); out.pass = false; }
out.blocked = blocked;
await ctx.close();
st.lockScreen = out; save();
return out;
