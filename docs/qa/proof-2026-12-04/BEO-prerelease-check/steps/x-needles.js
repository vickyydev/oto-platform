// Which kind of needle masks ordinary words (counts and common-word check only; no name is returned).
const probe = ['Still to pay: No quote from the POS', 'Wednesday, December 23, 2026 · Oto Play Park, Robinson Chalong', 'Deposit: ฿2,000 · Dec 2, 2026 · app estimate'];
const common = /^(still|to|pay|no|quote|from|the|pos|wednesday|december|oto|play|park|robinson|chalong|deposit|app|estimate|dec)$/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hits = [];
for (const n of S.needles()) {
  const re = new RegExp('(?<![A-Za-z0-9])' + esc(n) + '(?![A-Za-z0-9])', 'i');
  probe.forEach((p, i) => { if (re.test(p)) hits.push({ probe: i, len: n.length, common: common.test(n) ? n : 'not a common word' }); });
}
return { needles: S.needles().length, hits };
