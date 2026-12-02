// (d) Settle, second half: Confirm opens the settlement's sale (the deposit goes on it as "Deposit
// (paid in advance)") and its payment screen; Cash is chosen. Nothing is paid in this step.
const { st, save } = S;
st.phase = '09b-settle-confirm';
const party = S.settleTarget ?? st.p1;
const till = S.pos.rec.page;
const sales = [];
till.on('response', async (r) => {
  const u = new URL(r.url());
  if (/\/api\/parties\/[^/]+\/settle$/.test(u.pathname) && r.request().method() === 'POST') {
    let body = null; try { body = await r.json(); } catch {}
    let sent = null; try { sent = r.request().postDataJSON(); } catch {}
    sales.push({ sent: sent ? { kids: sent.kids, adults: sent.adults, socksGiven: sent.socksGiven, expectedDepositSatang: sent.expectedDepositSatang ?? null, keys: Object.keys(sent) } : null, status: r.status(), saleId: body?.saleId ?? body?.sale?.id ?? null, keys: body ? Object.keys(body) : null, tenders: JSON.stringify(body?.sale?.payments ?? body?.payments ?? body?.tenders ?? null).slice(0, 600), error: body?.error ?? null });
  }
});
party.settleSale = sales;
await till.getByRole('button', { name: /^Confirm/ }).first().click();
for (let i = 0; i < 30 && sales.length === 0; i++) await till.waitForTimeout(500);
save();
if (sales[0] && sales[0].status !== 200 && sales[0].status !== 201) return { sales, toast: S.scrub((await till.locator('[role=status],[data-sonner-toast],li[role=status]').allInnerTexts().catch(() => [])).join(' | ')) };
await till.getByText('Select Payment Method', { exact: true }).waitFor({ timeout: 90000 });
await till.waitForTimeout(1500);
await till.getByRole('heading', { name: 'Cash', exact: true }).first().click();
await till.waitForTimeout(1500);
const pane = (await till.getByText('Select Payment Method', { exact: true }).locator('xpath=ancestor::div[2]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const submit = (await till.getByRole('button', { name: /Confirm Payment Received|Complete Sale|Take|Pay/ }).last().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await S.shot(till, S.settlePictures?.pay ?? 'p07b-settle-pay-cash.png', { what: `${party.title}: the settlement's payment screen with Cash chosen` });

return { sales, pane: pane.slice(0, 900), submit };
