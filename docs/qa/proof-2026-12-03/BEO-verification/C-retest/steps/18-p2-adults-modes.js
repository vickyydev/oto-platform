// Party 2 (no money): the adults' food set in the Food & Drinks window as a person does it, one Save
// each, then what the kitchen is told: the POS party page's Kitchen plan card, the slips drawn on
// this laptop from the plan the till read, and the Kitchen sheet (PDF read on this laptop).
//   "Same as kids" (D6, R-14, story E): the kids' dishes for everyone, no "kids only" marks, the
//     adults' food time shown; the Kitchen sheet says the adults eat the kids' menu.
//   "No adults' food": nothing for the adults on the slip; the sheet says no adults' food.
// Neither verifier covered these two on the POS.
const { st, save, A, APP, raw, slipPreview } = S;
st.phase = '18-p2-adults-modes';
const id = st.P2.id;
const page = A.page;
const setMode = async (mode, time) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(1500);
  await page.getByTestId('beo-record-part-food').click();
  await page.getByTestId('beo-record-edit-food').click();
  await page.getByTestId('beo-window-food-fields').waitFor({ timeout: 60000 });
  await S.sleep(1200);
  await page.getByTestId(`fw-adults-${mode}`).click();
  await S.sleep(500);
  if (time && (await page.getByTestId('fw-adults-time').isVisible().catch(() => false))) { await page.getByTestId('fw-adults-time').fill(time); await page.getByTestId('fw-adults-time').blur(); }
  const adultsText = (await page.getByTestId('fw-adults').innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300);
  const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 60000 }).catch(() => null);
  await page.getByTestId('beo-window-save').click();
  const res = await put;
  await S.sleep(2500);
  const beo = await A.call('GET', `/events/${id}/beo`);
  return { save: res ? res.status() : null, adultsText, stored: beo.body?.kitchenPlan?.menus?.adultsMode ?? null };
};
const kitchenOf = async (tag) => {
  const { till, page: pos } = await S.posParty('rec', st.P2, { noQuote: true });
  await till.getByText('Kitchen plan', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
  await raw(till, `p2-pos-kitchen-${tag}.png`);
  let slips = null;
  if (pos.read?.plan) { const sl = slipPreview(`p2-${tag}`, pos.read.plan, st.P2.title, st.P2.location); slips = { kitchen: sl.kitchen, kitchenPng: sl.kitchenPng }; }
  const sheet = await S.paper(id, 'kitchen', `p2-kitchen-sheet-${tag}`);
  const lines = sheet.text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { card: pos.kitchen, adultsModeRead: pos.read?.plan?.adultsMode ?? pos.read?.plan?.menus?.adultsMode ?? null, slips, sheet: lines.filter((l) => /Mac|adult|kids|served|�|×/i.test(l)).slice(0, 14) };
};
const out = {};
out.same = { set: await setMode('same', '15:30') };
out.same.kitchen = await kitchenOf('same');
out.none = { set: await setMode('none') };
out.none.kitchen = await kitchenOf('none');
st.P2.adultsModes = out; save();
return out;
