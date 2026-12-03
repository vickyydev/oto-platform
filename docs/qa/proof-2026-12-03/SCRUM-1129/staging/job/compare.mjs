// Compares the job readings. Prints counts only; differing party ids go to <dir>/differences.json.
//   node compare.mjs <dir> <before.txt> [after.txt]
import fs from 'node:fs';

const [dir, beforeFile, afterFile] = process.argv.slice(2);
const read = (file) => {
  const s = new Map();
  const b = new Map();
  const errors = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const i = line.indexOf('|');
    if (i < 0) continue;
    const tag = line.slice(0, i);
    if (!/^(S|B|BERR|WERR)$/.test(tag)) continue;
    const v = JSON.parse(line.slice(i + 1));
    if (tag === 'S') s.set(v.id.toLowerCase(), v);
    else if (tag === 'B') b.set(v.id.toLowerCase(), v);
    else errors.push(tag);
  }
  return { s, b, errors };
};
const figure = (rec) => (rec?.item ? JSON.stringify({ state: rec.item.state, date: rec.item.date, d: rec.item.depositSatang, s: rec.item.stillToPaySatang, t: rec.item.totalSatang, nq: rec.item.noQuote ?? null }) : JSON.stringify({ error: rec?.error ?? 'missing' }));
const compare = (label, x, y) => {
  const ids = new Set([...x.keys(), ...y.keys()]);
  const diff = [];
  for (const id of ids) if (figure(x.get(id)) !== figure(y.get(id))) diff.push(id);
  return { label, compared: ids.size, different: diff.length, diff };
};
const states = (m) => {
  const c = {};
  for (const v of m.values()) {
    const k = v.item ? (v.item.state === 'no_quote' ? `no_quote:${v.item.noQuote?.code}` : v.item.state) : `error:${v.error}`;
    c[k] = (c[k] ?? 0) + 1;
  }
  return c;
};
const before = read(beforeFile);
const results = [compare('before: single vs batch (the old batch)', before.s, before.b)];
const summary = { before: { single: before.s.size, batch: before.b.size, errors: before.errors.length, states: states(before.s) } };
if (afterFile) {
  const after = read(afterFile);
  summary.after = { single: after.s.size, batch: after.b.size, errors: after.errors.length, states: states(after.s) };
  results.push(compare('after: single vs the new batch', after.s, after.b));
  results.push(compare('before single vs after single', before.s, after.s));
  results.push(compare('before single vs after new batch', before.s, after.b));
  const fullChanged = [...before.s.keys()].filter((id) => after.s.get(id) && before.s.get(id).full !== after.s.get(id).full).length;
  summary.fullAnswerHashChanged = fullChanged;
}
fs.writeFileSync(`${dir}/differences.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(summary));
for (const r of results) console.log(`${r.label}: ${r.compared} compared, ${r.different} different`);
