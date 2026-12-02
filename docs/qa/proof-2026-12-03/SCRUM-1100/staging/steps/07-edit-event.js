// AFTER the release, (e). Edit Event on an invented birthday: the dialog's Payment Details are
// read-only with the words that a party's price and deposit are the POS's ("Take a deposit"),
// photographed and closed with Cancel (no Update pressed). Then the Events page's own Save is sent
// straight to the HR app as the page would send a changed Total Value and Prepayment: answered 200
// with both kept and said in words, the rest of the Save written; read back, the party's Total
// Value, deposit and the POS's billing answer are unchanged.
const { st, save, A, APP } = S;
st.phase = '07-edit-event';
const page = A.page;
const target = st.editParty ?? st.cardPicks?.[1];
S.assert.ok(target, 'an invented birthday');
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await S.sleep(3000);
const item = page.getByTestId(`events-activity-${target.id}`).first();
const found = await item.isVisible().catch(() => false);
const out = { party: `${target.title} ${target.eventDate}`, dialogFromActivity: found };
if (found) {
  await item.click();
  const ro = page.getByTestId('event-money-read-only');
  await ro.waitFor({ timeout: 30000 });
  await ro.scrollIntoViewIfNeeded();
  await S.sleep(800);
  out.dialog = {
    text: (await ro.innerText()).replace(/\s+/g, ' ').trim(),
    totalEditable: await page.getByTestId('input-total-value').isEditable(),
    prepaymentEditable: await page.getByTestId('input-prepayment-amount').isEditable(),
  };
  await S.shot(page, 'p09-edit-event-money-read-only.png', { what: `Edit Event on ${target.title}: Payment Details read-only, the words naming the POS's Take a deposit` });
  await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
  await S.sleep(1000);
}
// The page's Save, sent as the page would send it with the money changed.
const read = async () => {
  const ev = await A.call('GET', `/admin/events/${target.id}`);
  const tb = await A.call('GET', `/events/${target.id}/beo/till-billing`);
  const b = tb.body?.billing;
  return { totalValue: ev.body?.totalValue ?? null, prepaymentAmount: ev.body?.prepaymentAmount ?? null, prepaymentDate: ev.body?.prepaymentDate ?? null, prepaymentMethod: ev.body?.prepaymentMethod ?? null, depositPaidAmount: ev.body?.billing?.depositPaidAmount ?? null, pos: b?.quote ? { state: 'quote', total: b.quote.totalSatang, deposit: b.quote.depositSatang, still: b.quote.balanceSatang } : b?.sale ? { state: 'sale', total: b.sale.grossSatang, deposit: b.sale.depositSatang, still: b.sale.outstandingSatang } : { status: tb.body?.status ?? null } };
};
const was = await read();
const num = (v) => Number(v ?? 0) || 0;
const r = await A.call('PATCH', `/admin/events/${target.id}`, {
  totalValue: String(num(was.totalValue) + 1000),
  prepaymentAmount: num(was.prepaymentAmount) + 1000,
  expectedPrepayment: { amountThb: num(was.prepaymentAmount), date: was.prepaymentDate ?? null },
});
const now = await read();
out.save = { status: r.status, moneyKept: r.body?.moneyKept ?? null, depositSave: r.body?.depositSave ?? null };
out.before = was; out.after = now;
out.unchanged = JSON.stringify(was) === JSON.stringify(now);
st.editEvent = out; save();
return out;
