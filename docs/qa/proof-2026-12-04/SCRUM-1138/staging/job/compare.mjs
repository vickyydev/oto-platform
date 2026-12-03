// Reads one or two readings of read.ts. Prints counts only.
//   node compare.mjs <before.txt> [after.txt]
// One reading: the counts the release may move (the papers' side) and what the new kitchen block
// would print beside the old on the same stored data.
// Two readings: the POS's side compared party by party (view, plan, slips, bill), the papers' stored
// inputs compared, and the papers' kitchen block before (old code) against after (new code): it may
// differ only for the parties counted before, and only by the dishes a set menu always includes.
import fs from 'node:fs';

const [beforeFile, afterFile] = process.argv.slice(2);
const read = (file) => {
  const P = new Map();
  const Q = new Map();
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('P|')) { const v = JSON.parse(line.slice(2)); P.set(v.id, v); }
    if (line.startsWith('Q|')) { const v = JSON.parse(line.slice(2)); Q.set(v.id, v); }
  }
  return { P, Q };
};
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const papersCounts = (Q) => {
  const all = [...Q.values()];
  const live = all.filter((q) => !q.archived && !q.cancelled);
  const c = (xs) => ({
    events: xs.length,
    withKitchenPlan: xs.filter((q) => q.kp).length,
    setMenuOn: xs.filter((q) => q.setOn).length,
    setWithAlways: xs.filter((q) => q.setOn && q.alwaysItems > 0).length,
    lackingAlways: xs.filter((q) => q.missingAlways > 0).length,
    lackingAlwaysDishes: sum(xs.map((q) => Math.max(0, q.missingAlways))),
    holdingOtherSetChoice: xs.filter((q) => q.otherSetLines > 0).length,
    linkForOtherSet: xs.filter((q) => q.linkOtherSet).length,
    withReminders: xs.filter((q) => q.reminders > 0).length,
    zz: xs.filter((q) => q.zz).length,
    blockErrors: xs.filter((q) => q.oldError || q.newError).length,
  });
  return { all: c(all), notArchivedNotCancelled: c(live) };
};
const onlyAlways = (q) => !!(q && q.missingAlways > 0 && q.diff && q.diff.restSame && q.byName && q.byName.fell === 0 && (q.byName.roseOpen ?? 0) === 0 && (q.byName.roseOther === 0 || q.byName.rosePortions === q.missingPortions));
const blockDiff = (Q, oldKey, newKey) => {
  const moved = [...Q.values()].filter((q) => q[oldKey] !== q[newKey]);
  return {
    differ: moved.length,
    allLackingAlways: moved.every((q) => q.missingAlways > 0),
    onlyAlwaysAdded: moved.every(onlyAlways),
    mergedIntoSameName: moved.filter((q) => q.diff && q.diff.removed > 0).length,
    portionsAdded: sum(moved.map((q) => q.byName?.rosePortions ?? 0)),
    addedAlwaysLines: sum(moved.map((q) => q.diff?.addedAlways ?? 0)),
    addedNames: [...new Set(moved.flatMap((q) => q.diff?.addedNames ?? []))],
    notExplained: moved.filter((q) => !onlyAlways(q)).map((q) => ({ id: q.id.slice(0, 8), zz: q.zz, archived: q.archived, diff: q.diff, missing: q.missingAlways, missingPortions: q.missingPortions, byName: q.byName, linkOther: q.linkOtherSet, zzNames: q.zz ? q.zzNames : undefined })),
    lackingButSame: [...Q.values()].filter((q) => q.missingAlways > 0 && q[oldKey] === q[newKey]).length,
  };
};

const before = read(beforeFile);
console.log('BEFORE papers', JSON.stringify(papersCounts(before.Q)));
console.log('BEFORE old block vs new block on the same data', JSON.stringify(blockDiff(before.Q, 'oldBlock', 'newBlock')));
if (afterFile) {
  const after = read(afterFile);
  console.log('AFTER papers', JSON.stringify(papersCounts(after.Q)));
  // The POS's side, party by party.
  const FIELDS = ['view', 'planStatus', 'kitchen', 'plan', 'kitchenLines', 'kitchenSlip', 'barSlip', 'kitchenSlipLines', 'bill', 'billFull', 'preorder', 'total', 'planError', 'billError'];
  const key = (v, f) => JSON.stringify(v?.[f] ?? null);
  const ids = new Set([...before.P.keys(), ...after.P.keys()]);
  const pos = { compared: 0, different: 0, missing: 0, byField: {}, diffs: [] };
  for (const id of ids) {
    const b = before.P.get(id);
    const a = after.P.get(id);
    if (!b || !a) { pos.missing += 1; continue; }
    pos.compared += 1;
    const changed = FIELDS.filter((f) => key(b, f) !== key(a, f));
    if (changed.length) {
      pos.different += 1;
      for (const f of changed) pos.byField[f] = (pos.byField[f] ?? 0) + 1;
      pos.diffs.push({ id: id.slice(0, 8), changed, zz: before.Q.get(id)?.zz ?? null });
    }
  }
  console.log(`POS plan, slips and bill: ${pos.compared} compared, ${pos.different} different${pos.missing ? `, ${pos.missing} read only once` : ''}${pos.different ? ` ${JSON.stringify(pos.byField)} ${JSON.stringify(pos.diffs)}` : ''}`);
  // The papers' side.
  const qids = new Set([...before.Q.keys(), ...after.Q.keys()]);
  const pap = { compared: 0, inputsChanged: [], oldSameAsBefore: 0, newSameAsPrediction: 0, sameAsBefore: 0, differ: [], missing: 0 };
  for (const id of qids) {
    const b = before.Q.get(id);
    const a = after.Q.get(id);
    if (!b || !a) { pap.missing += 1; continue; }
    pap.compared += 1;
    if (b.inputs !== a.inputs) pap.inputsChanged.push({ id: id.slice(0, 8), zz: a.zz });
    if (b.oldBlock === a.oldBlock) pap.oldSameAsBefore += 1;
    if (b.newBlock === a.newBlock) pap.newSameAsPrediction += 1;
    if (b.oldBlock === a.newBlock) pap.sameAsBefore += 1;
    else pap.differ.push({ id, lackingBefore: b.missingAlways > 0, onlyAlways: onlyAlways(a), addedAlways: a.diff?.addedAlways ?? 0, names: a.diff?.addedNames ?? [], zz: a.zz });
  }
  const notCounted = pap.differ.filter((d) => !d.lackingBefore || !d.onlyAlways);
  console.log(`PAPERS kitchen block, before (old code) against after (new code): ${pap.compared} compared, ${pap.sameAsBefore} the same, ${pap.differ.length} different; of these ${pap.differ.filter((d) => d.lackingBefore).length} counted before as lacking an always-included dish, ${pap.differ.filter((d) => d.onlyAlways).length} differ only by always-included dishes appearing (${sum(pap.differ.map((d) => d.addedAlways))} lines: ${[...new Set(pap.differ.flatMap((d) => d.names))].join(', ')}); not explained: ${notCounted.length} ${JSON.stringify(notCounted.map((d) => ({ id: d.id.slice(0, 8), zz: d.zz })))}`);
  console.log(`PAPERS stored inputs changed between the readings: ${pap.inputsChanged.length} ${JSON.stringify(pap.inputsChanged)}; old code the same as before ${pap.oldSameAsBefore}/${pap.compared}; new code the same as predicted before ${pap.newSameAsPrediction}/${pap.compared}${pap.missing ? `; read only once ${pap.missing}` : ''}`);
  console.log('AFTER old block vs new block on the same data', JSON.stringify(blockDiff(after.Q, 'oldBlock', 'newBlock')));
}
