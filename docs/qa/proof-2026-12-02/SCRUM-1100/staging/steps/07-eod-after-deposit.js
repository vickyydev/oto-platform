// (c) End of Day after the ฿3,000 cash deposit, READ ONLY (Close Day is never pressed): the party
// prepayments line rose by ฿3,000 and the cash line did not move (a deposit is counted on its own
// line, once, on the day it is taken). Compared with the read of step 04.
const { st, save } = S;
st.phase = '07-eod-after-deposit';
const before = st.eodReads.find((r) => r.label === 'before any deposit');
const after = await S.eod('after the ฿3,000 deposit');
const delta = { partyPrepaySatang: after.partyPrepaySatang - before.partyPrepaySatang, cashSatang: after.cashSatang - before.cashSatang, totalExpectedSatang: after.totalExpectedSatang - before.totalExpectedSatang };
st.eodDeltaDeposit = delta; save();
const screen = await S.eodShot('p05-eod-after-deposit.png', 'End of Day (read only, Close Day not pressed) after the ฿3,000 cash deposit: Party prepayments');
const text = (await S.pos.adm.page.getByText('Party prepayments', { exact: false }).first().locator('..').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
return { before, after, delta, screen, partyPrepayRow: text };
