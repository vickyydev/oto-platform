// The admin's till session locks itself when idle and the platform then answers 423: End of Day
// is read after unlocking it (the page is loaded first so its lock screen can be answered).
if (!S.eodRaw) S.eodRaw = S.eod;
S.eod = async (label) => {
  const p = S.pos.adm.page;
  await p.goto(`${S.POS}/end-of-day`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForTimeout(1500);
  await S.unlockIfLocked('adm');
  return S.eodRaw(label);
};
return 'wrapped';
