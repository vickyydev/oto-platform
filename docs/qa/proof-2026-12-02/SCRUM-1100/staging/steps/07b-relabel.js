// Bookkeeping only: step 04 was run a second time (to load its helpers after the till unlock was
// added) at 14:21 UTC, after the deposit; its read is relabelled so the receipt does not call it
// "before any deposit". Nothing is read or written on staging.
const reads = S.st.eodReads.filter((r) => r.label === 'before any deposit');
if (reads.length > 1) for (const r of reads.slice(1)) r.label = 'step 04 run again after the deposit (helpers reloaded)';
S.save();
return S.st.eodReads.map((r) => `${r.at} ${r.label} prepay ${r.partyPrepaySatang} cash ${r.cashSatang}`);
