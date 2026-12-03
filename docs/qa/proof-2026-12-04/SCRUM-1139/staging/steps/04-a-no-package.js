// (a) The no-package party, READ ONLY: the counter's POS party page (reception, invented till) at
// 1440 and at 1024 wide, its Party bill and its buttons (never "Fully paid", ฿0 or green; the reason
// in the platform's words); the BEO record's Money part (its "No quote from the POS" and reason).
// One picture of each, then side by side.
const { st, save, raw, composite } = S;
st.phase = '04-a-no-package';
S.readOnly = true;
const out = {};
const { till, page } = await S.posParty('rec', st.NP, { width: 1440 });
out.pos1440 = page;
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
const pos1440 = await raw(till, 'a-pos-1440.png');
// The action row with its reason, at the foot of the page.
const settleBtn = till.getByRole('button', { name: /Cannot be settled yet|Fully paid|Take balance/ }).first();
await settleBtn.scrollIntoViewIfNeeded().catch(() => {});
out.actionRow1440 = (await settleBtn.locator('xpath=ancestor::div[1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await raw(till, 'a-pos-1440-actions.png');
const again = await S.posParty('rec', st.NP, { width: 1024 });
out.pos1024 = again.page;
await till.getByText('Party bill', { exact: true }).first().scrollIntoViewIfNeeded().catch(() => {});
await raw(till, 'a-pos-1024.png');
await settleBtn.scrollIntoViewIfNeeded().catch(() => {});
out.actionRow1024 = (await settleBtn.locator('xpath=ancestor::div[1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await raw(till, 'a-pos-1024-actions.png');
await till.setViewportSize({ width: 1440, height: 1000 });
out.record = await S.recordMoney(st.NP, 'a-record-money.png');
await composite('a-no-package-pos-beside-record.png', 'ZZ TEST SCRUM-1139 no package (no package, no money taken): the POS party page (left) and the BEO record (right)', [{ path: pos1440, caption: 'POS party page, reception, invented till, 1440 wide' }, { path: `${S.WORK}/a-record-money.png`, caption: 'BEO record, Money part, administrator' }]);
st.items.a = out; save();
return out;
