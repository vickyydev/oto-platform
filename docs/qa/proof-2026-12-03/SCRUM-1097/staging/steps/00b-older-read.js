// One older party (stored before today, at Central Floresta, a day ahead): its POS party page and the
// plan the POS reads for it, read at the invented till; its kitchen and bar slips drawn on the laptop
// from that plan. Run once BEFORE the release (S.olderTag = 'before') and once after it ('after').
// Read only: nothing is charged, printed or changed. The plan and the raw picture stay in the scratch
// folder; what is written here is counts, line texts with every name masked, and fingerprints.
const { st, save, fs, WORK, raw, tillParty, slipPreview } = S;
const crypto = await import('node:crypto');
const tag = S.olderTag;
S.assert.ok(tag === 'before' || tag === 'after', 'S.olderTag');
st.phase = `00b-older-${tag}`;
const older = st.older ?? S.older;
S.assert.ok(older?.id && older?.eventDate, 'the older party chosen');
const r = await tillParty(older.id, older.eventDate, `older-${tag}`);
const kp = r.body?.kitchenPlan ?? null;
S.assert.ok(kp, 'the POS read a kitchen plan for the older party');
const { adultsMode, ...rest } = kp;
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
const fp = (v) => crypto.createHash('sha256').update(canon(v)).digest('hex').slice(0, 16);
const pic = await raw(r.till, `older-${tag}-card.png`, { locator: r.cardBox });
const slips = await slipPreview(`older-${tag}`, 'Older party', null);
const reading = {
  at: new Date().toISOString(),
  daysAhead: r.days,
  adultsMode: adultsMode ?? '(no key)',
  planWithoutModeFingerprint: fp(rest),
  planKeys: Object.keys(kp).sort(),
  lines: (kp.setMenu ?? []).length,
  adultsLines: (kp.setMenu ?? []).filter((l) => l.audience === 'adults').length,
  bar: (kp.barItems ?? []).length,
  cardTextFingerprint: crypto.createHash('sha256').update(r.cardText).digest('hex').slice(0, 16),
  cardText: r.cardText,
  slips: { kitchen: slips.kitchen, bar: slips.bar, composer: slips.composer },
  slipFingerprint: fp({ kitchen: slips.kitchen, bar: slips.bar }),
  rawPicture: pic.replace(WORK, '<scratch>'),
};
fs.writeFileSync(`${WORK}/older-${tag}-plan-without-mode.json`, canon(rest));
st.older = { ...older, [tag]: reading };
save();
return reading;
