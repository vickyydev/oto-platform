// Harness change (attempt-02): attempt-01's step 19 waited on an Events card that has no money line
// (Playwright's 30 s wait inside each of 90 polls); the harness was stopped through /STOP (every
// session signed out, nothing pressed) and started again as attempt-02. This step reads back what
// attempt-01 made and recorded (the parties, the money, the package), from its receipt.
const prev = JSON.parse(S.fs.readFileSync(`${S.OUT}/../attempt-01/receipt.json`, 'utf8'));
for (const k of ['floresta', 'chalong', 'packageUsed', 'partyDate', 'B', 'C', 'created', 'money', 'eodReads', 'recordViewBefore', 'editForms', 'foodWindows']) S.st[k] = prev[k];
S.st.resumedFrom = 'attempt-01';
const menu = await S.A.call('GET', `/beo/till-menu?parkId=${S.st.floresta.id}`);
const items = (menu.body.parks ?? []).flatMap((p) => p.items ?? (p.categories ?? []).flatMap((c) => (c.items ?? []).map((i) => ({ ...i, category: c.name ?? c.label ?? null }))));
S.tillMenuStations = Object.fromEntries(items.filter((i) => i.code).map((i) => [i.code, i.station ?? null]));
S.tillMenu = items;
await S.posSession('adm');
S.save();
return { B: S.st.B.id, C: S.st.C.id, money: S.st.money.length, station: S.st.tillSessions };
