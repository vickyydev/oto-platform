// Read only: the End of Day screen after the deposit (Close Day never pressed).
S.st.phase = '10-eod-screen';
const r = await S.eodShot(S.eodPic ?? 'eod-after-deposit.png');
S.st.eodScreens = [...(S.st.eodScreens ?? []), { pic: S.eodPic ?? 'eod-after-deposit.png', ...r }]; S.save();
return r;
