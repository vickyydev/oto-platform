// OFF, the Events page. Edit Event on "ZZ TEST SCRUM-1137 off": Payment Details typed as before
// (Total Value, Prepayment Amount, Prepayment Date, Payment Method). Its Prepayment Amount read back
// (the 2,000 typed in the BEO), then changed to 2,500 and Update pressed (the page's own Save). Every
// home read after. Two raw pictures (before the change, and the dialog opened again after).
const { A, st, save, raw, APP } = S;
st.phase = '06-off-edit-event';
const page = A.page;
const id = st.off.id;
const out = { at: new Date().toISOString(), before: await S.homes(id) };
await page.setViewportSize({ width: 1440, height: 1000 });
const open = async () => {
  await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
  await S.sleep(3000);
  const item = page.getByTestId(`events-activity-${id}`).first();
  if (!(await item.isVisible().catch(() => false))) return false;
  await item.click();
  await page.getByTestId('button-submit-event').waitFor({ timeout: 30000 });
  await S.sleep(1500);
  return true;
};
out.opened = await open();
S.assert.ok(out.opened, 'Edit Event opened from the Recent Updates list');
const money = page.getByTestId('event-money-typed');
await money.waitFor({ timeout: 30000 });
await money.scrollIntoViewIfNeeded();
await S.sleep(800);
const readDialog = async () => ({
  text: (await money.innerText()).replace(/\s+/g, ' ').trim(),
  readOnlyBlock: await page.getByTestId('event-money-read-only').count(),
  total: await page.getByTestId('input-total-value').inputValue(),
  prepayment: await page.getByTestId('input-prepayment-amount').inputValue(),
  prepaymentDay: (await page.getByTestId('input-prepayment-date').innerText().catch(() => '')).trim(),
  method: (await page.getByTestId('select-payment-method').first().innerText().catch(() => '')).trim(),
  prepaymentEditable: await page.getByTestId('input-prepayment-amount').isEditable(),
});
out.dialogBefore = await readDialog();
const p1 = await raw(page, 'off-edit-event-before.png', { locator: money });
await page.getByTestId('input-prepayment-amount').fill('2500');
await S.sleep(500);
const patched = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/admin/events/${id}` && r.request().method() === 'PATCH', { timeout: 90000 });
await page.getByTestId('button-submit-event').click();
const resp = await patched;
let body = null; try { body = await resp.json(); } catch { body = null; }
const sent = resp.request().postDataJSON?.() ?? null;
out.save = { status: resp.status(), sentMoney: sent ? { totalValue: sent.totalValue ?? null, prepaymentAmount: sent.prepaymentAmount ?? null, prepaymentDate: sent.prepaymentDate ?? null, prepaymentMethod: sent.prepaymentMethod ?? null, expectedPrepayment: sent.expectedPrepayment ?? null } : null, depositSave: body?.depositSave ?? null, moneyKept: body?.moneyKept ?? null };
await S.sleep(2500);
out.after = await S.homes(id);
// Opened again: what the dialog reads now.
out.reopened = await open();
if (out.reopened) {
  await money.waitFor({ timeout: 30000 });
  await money.scrollIntoViewIfNeeded();
  await S.sleep(800);
  out.dialogAfter = await readDialog();
  st.offEditPics = { before: p1, after: await raw(page, 'off-edit-event-after.png', { locator: money }) };
  await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
  await S.sleep(1000);
} else st.offEditPics = { before: p1 };
st.offEdit = out; save();
return out;
