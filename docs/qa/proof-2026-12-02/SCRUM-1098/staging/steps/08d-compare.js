// The comparison: each dish of the Kitchen sheet (with the kitchen names) beside the lines the POS
// read for the same party (its party page and its kitchen slip print these counts), added up per
// kitchen dish. Drawn as a labelled card by the harness (not a screen of the app) and pictured;
// the slip preview drawn with the platform's composer is kept beside it.
const { st, save, fs, WORK, OUT, browser } = S;
st.phase = '08d-compare';
const sheetText = JSON.parse(fs.readFileSync(S.namedPapersJson, 'utf8')).result.kitchen.texts.join(' ');
const kidsPart = sheetText.split("Kids' menu 12 kids · served 14:45")[1].split("Adults' menu")[0];
const adultsPart = sheetText.split("Adults' menu own menu · 10 adults · served 15:30")[1].split('Kitchen sheet ·')[0];
const parse = (s) => [...s.matchAll(/([A-Za-z][A-Za-z ()'-]*?) × (\d+)/g)].map((m) => ({ name: m[1].trim(), count: Number(m[2]) }));
const sheet = [...parse(kidsPart).map((l) => ({ ...l, list: 'kids' })), ...parse(adultsPart).map((l) => ({ ...l, list: 'adults' }))];
// The ZZ TEST set menu's kitchen names, as saved in Settings.
const items = st.kitchenNamesSaved.items;
const kitchenOf = (line) => {
  if (line.audience === 'adults') return line.name;
  const group = items.find((i) => i.label === (line.choiceGroup ?? line.name));
  if (!group) return line.name;
  if (group.type === 'always_included') return group.kitchenName;
  return group.optionKitchenNames?.[line.chosenOption] ?? line.chosenOption;
};
const portionsOf = (line) => {
  const group = items.find((i) => i.label === (line.choiceGroup ?? line.name));
  if (!group) return null;
  return group.type === 'always_included' ? group.portions : group.optionPortions?.[line.chosenOption] ?? null;
};
const pos = st.pos.named.setMenu;
const rows = sheet.map((l) => {
  const from = pos.filter((p) => (l.list === 'adults') === (p.audience === 'adults') && kitchenOf(p) === l.name);
  const posCount = from.reduce((n, p) => n + (p.qty ?? 1), 0);
  const words = from.map((p) => `${p.choiceGroup ? `${p.choiceGroup}: ${p.chosenOption}` : p.name} ×${p.qty}`).join(' + ');
  const portions = from.map(portionsOf).find((x) => x != null) ?? null;
  const same = posCount === l.count;
  const why = same ? 'same' : portions != null && from.length === 1 && from[0].qty === 1 && l.count === portions
    ? `portions ${portions}: the set menu's own words say "x${portions}"; the slip prints its line ×1 with those words (slips follow the kitchen names after Q13, D15)`
    : 'DIFFERENT';
  return { list: l.list, sheet: `${l.name} × ${l.count}`, pos: words || '(none)', posCount, same, why };
});
st.compare = { at: new Date().toISOString(), rows, different: rows.filter((r) => r.why === 'DIFFERENT').length, sheetLines: sheet.length, posLines: pos.length };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const html = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#f8fafc;font:14px Inter,system-ui,Arial,sans-serif;color:#0f172a">
<div style="margin:20px;border:3px solid #0f766e;border-radius:12px;background:#fff;padding:16px 18px">
<div style="font-weight:700;font-size:18px">ZZ TEST Mila turns 6: Kitchen sheet counts beside the POS's lines (staging, ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC)</div>
<div style="color:#475569;margin:6px 0 12px">Card drawn by the staging proof harness, not part of the app. Left: the Kitchen sheet printed from the app with the kitchen names. Middle: the lines the POS read for the same party (its party page lists them; its kitchen slip prints them). The sheet adds up the same dish (D17); the POS lists each line.</div>
<table style="border-collapse:collapse;width:100%">
<tr style="background:#e2e8f0"><th style="text-align:left;padding:6px">Menu</th><th style="text-align:left;padding:6px">Kitchen sheet</th><th style="text-align:left;padding:6px">POS lines (party page and slip)</th><th style="text-align:right;padding:6px">POS total</th><th style="text-align:left;padding:6px">Check</th></tr>
${rows.map((r) => `<tr style="border-top:1px solid #cbd5e1"><td style="padding:6px">${r.list === 'kids' ? "Kids'" : "Adults'"}</td><td style="padding:6px;font-weight:600">${esc(r.sheet)}</td><td style="padding:6px">${esc(r.pos)}</td><td style="padding:6px;text-align:right">${r.posCount}</td><td style="padding:6px;${r.same ? 'color:#15803d' : r.why === 'DIFFERENT' ? 'color:#b91c1c;font-weight:700' : 'color:#92400e'}">${esc(r.same ? 'same count' : r.why)}</td></tr>`).join('')}
</table>
<div style="margin-top:10px;color:#334155">Cake: sheet "16:00 · Own cake · candles"; POS "Customer brings their own · 16:00 · candles". Bar (Staff BEO): Lemonade × 6, Orange Juice × 4; POS bar plan ×6, ×4.</div>
</div></body>`;
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
await p.setContent(html);
await p.screenshot({ path: `${OUT}/p09-compare-kitchen-sheet-and-pos.png`, fullPage: true });
await ctx.close();
st.images.push({ name: 'p09-compare-kitchen-sheet-and-pos.png', at: new Date().toISOString(), what: 'a labelled card: each Kitchen sheet dish beside the POS lines for the same party', masked: 'nothing: invented data only' });
for (const [from, name, what] of [[`${WORK}/slip-kitchen.png`, 'p09b-kitchen-slip-preview.png', "the party's kitchen slip as the platform would print it at 11:00, drawn on the laptop with the platform's composer and the printers' renderer from the plan the POS read; sent to no printer"], [`${WORK}/slip-bar.png`, 'p09c-bar-slip-preview.png', 'the bar slip, drawn the same way']]) {
  fs.copyFileSync(from, `${OUT}/${name}`);
  st.images.push({ name, at: new Date().toISOString(), what, masked: 'nothing: invented data only' });
}
save();
return st.compare;
