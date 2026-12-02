// Bookkeeping only: the money note of 09d counted the cash with a status list that missed
// "approved"; the note is corrected from the sale read just made. Nothing is read or written.
const last = S.st.money.at(-1);
const cash = ((S.settleTarget ?? S.st.p1).settled.sale.tenders ?? []).filter((t) => t.method === 'cash' && t.status === 'approved').reduce((n, t) => n + t.amountSatang, 0);
last.satang = cash;
S.save();
return S.st.money.map((m) => `${m.party} | ${m.what} | ${m.tender} | ${m.satang}`);
