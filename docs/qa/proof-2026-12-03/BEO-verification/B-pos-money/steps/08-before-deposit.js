// Before the deposit (read only): End of Day of today, the BEO record's money cells and Money part
// for party B, and the Events page (the card and the month totals). The figures to compare after.
const { st, save } = S;
st.phase = '08-before-deposit';
st.B.before = {
  eod: await S.eod('before the deposit'),
  record: await S.recordMoney(st.B, 'b-record-before-deposit.png'),
  events: await S.eventsMoney(st.B),
};
save();
return st.B.before;
