// Compares two readings of plan-read.ts. Prints counts and sums only.
//   node compare.mjs <before.txt> <after.txt>
// A party with no dish name on both lists (by the "before" reading) must read the same in every
// fingerprint: the view's kitchen_plan, the plan the POS reads, the kitchen and bar slips, the
// bill's figures and the bill's whole answer. A party that holds one is counted, with how its
// total and its adults' preorder moved (sums only).
import fs from 'node:fs';

const [beforeFile, afterFile] = process.argv.slice(2);
const read = (file) => {
  const m = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.startsWith('P|')) continue;
    const v = JSON.parse(line.slice(2));
    m.set(v.id, v);
  }
  return m;
};
const before = read(beforeFile);
const after = read(afterFile);
const FIELDS = ['view', 'planStatus', 'kitchen', 'plan', 'kitchenLines', 'adultsLines', 'kitchenSlip', 'barSlip', 'kitchenSlipLines', 'bill', 'billFull', 'preorder', 'total', 'planError', 'billError'];
const key = (v, f) => JSON.stringify(v?.[f] ?? null);
const ids = new Set([...before.keys(), ...after.keys()]);
const plain = { compared: 0, different: 0, byField: {}, missing: 0 };
const shared = { parties: 0, moved: 0, linesBefore: 0, linesAfter: 0, totalMovedSatang: 0, preorderMovedSatang: 0, slipLinesBefore: 0, slipLinesAfter: 0 };
const diffs = [];
for (const id of ids) {
  const b = before.get(id);
  const a = after.get(id);
  if (!b || !a) { plain.missing += 1; continue; }
  if ((b.shared ?? 0) > 0 || (a.shared ?? 0) > 0) {
    shared.parties += 1;
    if (FIELDS.some((f) => key(b, f) !== key(a, f))) shared.moved += 1;
    shared.linesBefore += b.kitchenLines ?? 0;
    shared.linesAfter += a.kitchenLines ?? 0;
    shared.slipLinesBefore += b.kitchenSlipLines ?? 0;
    shared.slipLinesAfter += a.kitchenSlipLines ?? 0;
    shared.totalMovedSatang += (a.total ?? 0) - (b.total ?? 0);
    shared.preorderMovedSatang += (a.preorder ?? 0) - (b.preorder ?? 0);
    continue;
  }
  plain.compared += 1;
  const changed = FIELDS.filter((f) => key(b, f) !== key(a, f));
  if (changed.length) {
    plain.different += 1;
    for (const f of changed) plain.byField[f] = (plain.byField[f] ?? 0) + 1;
    diffs.push({ id: id.slice(0, 8), changed });
  }
}
const states = (m) => {
  const c = {};
  for (const v of m.values()) {
    const k = v.bill ? (v.bill.state === 'no_quote' ? `no_quote:${v.bill.noQuote?.code ?? ''}` : v.bill.state) : `error:${v.billError?.error ?? 'none'}`;
    c[k] = (c[k] ?? 0) + 1;
  }
  return c;
};
console.log(JSON.stringify({ before: before.size, after: after.size, statesBefore: states(before), statesAfter: states(after) }));
console.log(`parties with no dish name on both lists: ${plain.compared} compared, ${plain.different} different${plain.missing ? `, ${plain.missing} read only once` : ''}`);
if (plain.different) console.log('different fields:', JSON.stringify(plain.byField), JSON.stringify(diffs));
console.log(`parties with a dish name on both lists: ${shared.parties} (moved ${shared.moved}); POS plan lines ${shared.linesBefore} -> ${shared.linesAfter}; kitchen slip lines ${shared.slipLinesBefore} -> ${shared.slipLinesAfter}; total moved ${shared.totalMovedSatang} satang; adults' preorder moved ${shared.preorderMovedSatang} satang`);
