// 3i. Print: the Staff BEO from the header's Print and the Kitchen sheet from More's "Print the
// kitchen sheet", as the record's own buttons open them. The route each button opens is read with the
// same session and saved as a PDF on this laptop (turned into pictures outside the harness). Nothing
// goes to a printer.
const { st, save, APP, WORK } = S;
const A = S.A;
st.phase = '19-papers';
const page = A.page;
const id = st.party.id;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-print').waitFor({ timeout: 90000 });
await S.sleep(2000);
const paper = async (tag, open) => {
  const asked = A.ctx.waitForEvent('request', { predicate: (q) => /\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/.test(new URL(q.url()).pathname), timeout: 60000 });
  const popup = A.ctx.waitForEvent('page', { timeout: 60000 }).catch(() => null);
  await open();
  const route = new URL((await asked).url()).pathname;
  const tab = await popup;
  if (tab) await tab.close().catch(() => {});
  const res = await A.ctx.request.fetch(`${APP}${route}`, { method: 'GET', timeout: 180000 });
  const body = await res.body();
  S.fs.writeFileSync(`${WORK}/${tag}.pdf`, body);
  return { tag, route: route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), status: res.status(), bytes: body.length, pdf: body.subarray(0, 5).toString() === '%PDF-' };
};
const r = { at: new Date().toISOString() };
r.staff = await paper('staff-beo', () => page.getByTestId('beo-record-print').click());
await S.sleep(1000);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-kitchen-sheet').waitFor({ timeout: 30000 });
r.kitchen = await paper('kitchen-sheet', () => page.getByTestId('beo-record-more-kitchen-sheet').click());
await page.keyboard.press('Escape').catch(() => {});
st.papers = r; save();
return r;
