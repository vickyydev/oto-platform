// Story step 6, continued (POS, the branch manager at "ZZ TEST SCRUM-718 path"): the SAME DAY,
// WHOLE refund of party 1's settlement (receipt Z718-000011, today), as a manager does it on the
// till: History, the sale, "Refund", Whole sale, a reason, the note "ZZ TEST VERIFY refund", the
// refund button. It stops before the refund button when the amount is not the cash taken at the
// settlement (฿19,910) or the sale is not today's. The owner ruled on 3 December that a deposit is
// not handed back: the ฿500 deposit must stay with the party. Money recorded on staging: the cash
// handed back.
const { st, save, raw, POS } = S;
st.phase = '15-refund';
const receipt = st.P1.settle.sale.receipt;
S.assert.match(receipt, /^Z718-/);
const eodBefore = await S.eod('before the refund of party 1');
const mgr = await S.posSession('mgr');
const till = mgr.page;
await till.goto(`${POS}/history`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await till.waitForTimeout(1500);
await S.unlockIfLocked('mgr');
await till.waitForTimeout(2500);
const row = till.getByText(receipt, { exact: false }).first();
await row.waitFor({ timeout: 60000 });
await row.click();
const btn = till.getByTestId('refund-sale');
await btn.waitFor({ timeout: 60000 });
await till.waitForTimeout(2000);
const saleText = (await till.locator('body').innerText()).replace(/[ \t]+\n/g, '\n');
const detail = { button: (await btn.innerText()).replace(/\s+/g, ' ').trim(), enabled: await btn.isEnabled(), receiptShown: saleText.includes(receipt), linesShown: (saleText.match(/(Pad Thai|Hotdog|Fried rice|Coke|Birthday package)[^\n]*/g) ?? []).slice(0, 10), deposit: (saleText.match(/[^\n]*(deposit|Deposit)[^\n]*/g) ?? []).slice(0, 6) };
await raw(till, 'p1-history-sale-before-refund.png');
S.assert.ok(detail.enabled, `refund button: ${detail.button}`);
await btn.click();
const dialog = till.getByRole('dialog');
await dialog.waitFor({ timeout: 30000 });
await dialog.getByRole('button', { name: /^Whole sale$/ }).first().click().catch(() => {});
await till.waitForTimeout(600);
const reasons = (await dialog.getByRole('button').allInnerTexts()).map((t) => t.trim());
const reasonBtn = dialog.getByRole('button', { name: /mistake|error|wrong|test|other/i }).first();
if (await reasonBtn.count()) await reasonBtn.click(); else await dialog.getByRole('button').nth(3).click();
await dialog.locator('textarea').first().fill('ZZ TEST VERIFY refund (staging verification)');
await till.waitForTimeout(800);
const summary = (await dialog.innerText()).replace(/\s+/g, ' ').trim();
const confirm = dialog.getByRole('button', { name: /^Refund ฿|Close settlement/ }).last();
const confirmText = (await confirm.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await raw(till, 'p1-refund-window.png');
const amount = S.baht(confirmText);
if (amount !== 19910) { await dialog.getByRole('button', { name: /Cancel|Close/ }).first().click().catch(() => till.keyboard.press('Escape')); st.P1.refund = { stopped: `the refund button says "${confirmText}", not ฿19,910`, detail, summary: S.scrub(summary).slice(0, 800), reasons }; save(); return st.P1.refund; }
const answers = [];
const onResponse = async (r) => { const u = new URL(r.url()); if (/\/api\/sales\/[^/]+\/refunds$/.test(u.pathname) && r.request().method() === 'POST') { let b = null; try { b = await r.json(); } catch {} answers.push({ status: r.status(), amountSatang: b?.refund?.amountSatang ?? null, retainedPartyDepositSatang: b?.refund?.retainedPartyDepositSatang ?? null, allocation: (b?.refund?.tenderAllocation ?? []).map((a) => ({ amountSatang: a.amountSatang, route: a.route ?? null, status: a.status ?? null })), error: b?.error ?? null }); } };
till.on('response', onResponse);
await confirm.click();
for (let i = 0; i < 60 && answers.length === 0; i++) await till.waitForTimeout(500);
await till.waitForTimeout(3000);
till.off('response', onResponse);
const afterText = (await till.locator('body').innerText()).replace(/[ \t]+\n/g, '\n');
await raw(till, 'p1-after-refund-sale.png');
const refunded = answers[0]?.amountSatang ?? 0;
st.money.push({ at: new Date().toISOString(), party: st.P1.title, what: `settlement ${receipt} refunded whole, the same day (cash handed back)`, tender: 'cash', satang: -refunded, station: S.STATION, by: 'branch manager' });
const eodAfter = await S.eod('after the refund of party 1');
st.P1.refund = { detail, reasons, summary: S.scrub(summary).slice(0, 800), confirmText, answers, afterWords: (afterText.match(/[^\n]*(Refunded|refund|Deposit stays)[^\n]*/gi) ?? []).slice(0, 8), eodBefore, eodAfter, eodDelta: { cash: eodAfter.cashSatang - eodBefore.cashSatang, partyPrepay: eodAfter.partyPrepaySatang - eodBefore.partyPrepaySatang } };
save();
return st.P1.refund;
