// Party 2 (no package, 19 December, no money; read only here): B's item 32. The BEO record's cells
// and Money part (the POS's reason, "No quote from the POS", never ฿0, never "paid"), its Allergy
// cell with no allergy typed (never green, never "all clear"), and the POS party page (reception at
// the invented till): its bill, its buttons, any reason shown. Side by side.
const { st, save, raw, composite, A } = S;
st.phase = '17-p2-no-package';
const out = {};
const rec = await S.recordMoney(st.P2, null);
out.record = { deposit: rec.deposit, still: rec.still, moneyRows: rec.moneyRows, read: rec.read };
const hr = A.page;
const allergyCell = hr.getByTestId('beo-record-cell-allergy').first();
out.allergyCell = { text: (await allergyCell.innerText().catch(() => '')).replace(/\s+/g, ' ').trim(), tone: await allergyCell.getAttribute('data-tone').catch(() => null), toneInside: await allergyCell.locator('[data-tone]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tone'))).catch(() => []) };
const recPic = await raw(hr, 'p2-record-money.png');
const { till, page } = await S.posParty('rec', st.P2, { noQuote: true });
out.pos = { rows: page.rows, bill: page.bill, buttons: page.buttons, figuresMs: page.figuresMs, planStatus: page.read?.plan ? 'plan read' : 'no plan' };
const body = (await till.locator('main').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
out.pos.reasonWords = (body.match(/[^\n]*(quote|could not|cannot|can't|no package|not priced)[^\n]*/gi) ?? []).slice(0, 8);
out.pos.takeDeposit = { visible: await till.getByRole('button', { name: 'Take a deposit' }).isVisible().catch(() => false), enabled: await till.getByRole('button', { name: 'Take a deposit' }).isEnabled().catch(() => null) };
out.pos.balanceButton = (await till.getByRole('button', { name: /Take balance|Fully paid/ }).first().innerText().catch(() => '')).trim();
out.pos.balanceEnabled = await till.getByRole('button', { name: /Take balance|Fully paid/ }).first().isEnabled().catch(() => null);
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
const posPic = await raw(till, 'p2-pos-party.png');
await composite('p2-pos-fully-paid-beside-record.png', 'ZZ TEST VERIFY C party 2 (no package, no money taken): the POS party page (left) and the BEO record (right)', [{ path: posPic, caption: 'POS party page, reception, invented till' }, { path: recPic, caption: 'BEO record, Money part, administrator' }]);
// The platform's own answer for the plan (what the till reads).
const pr = await S.pos.rec.api('GET', `/parties/${st.P2.id}`);
out.platform = { status: pr.status, planStatus: pr.body?.planStatus ?? null, hasPlan: Boolean(pr.body?.plan), basePrice: pr.body?.party?.basePrice ?? pr.body?.party?.basePriceSatang ?? null };
st.P2.money = out; save();
return out;
