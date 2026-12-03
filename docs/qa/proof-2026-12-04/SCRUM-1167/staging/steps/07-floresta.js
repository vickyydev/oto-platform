// (b) Central Floresta (record ON, deposits ON), READ ONLY, on an existing invented party (one with a
// show on the POS bill, so its Staff BEO prints the extras line): the record at 1440 (the Money
// part's words, the Deposit and Still to pay facts), and the Staff BEO's extras line (GET only).
const { st, save } = S;
st.phase = '07-floresta';
// No invented Central Floresta party has a show on the POS bill (step 00), so the record is read on
// "ZZ TEST 1028 Staff BEO", the party the pre-release check read there (its item g); the paper's
// extras line is read on an invented party of this proof (step 07b).
const pick = st.florestaZz.find((e) => e.title === 'ZZ TEST 1028 Staff BEO') ?? st.florestaZz[0];
S.assert.ok(pick, 'an invented Central Floresta party');
st.fl = pick;
const blocked0 = st.blocked.length;
const writes0 = st.writes.length;
const homesBefore = await S.homes(pick.id);
const rec = await S.readRecord(pick.id, 'floresta', 1440);
const staff = await S.paper(pick.id, 'staff', 'floresta-staff-beo');
const flat = staff.text.replace(/\s+/g, ' ');
const at = flat.indexOf('Extras on the bill');
const paper = { status: staff.status, pdf: staff.pdf, extrasFlat: at >= 0 ? S.scrub(flat.slice(at, at + 160)) : null, saysDepositOnPos: /deposit and bill on the POS, no money on this sheet/i.test(flat) };
paper.pictures = S.pdfPictures(staff.file, `${S.WORK}/paper-floresta`);
const homesAfter = await S.homes(pick.id);
const out = { party: { title: pick.title, date: pick.date, billedShows: pick.billedShows }, cells: rec.cells, intro: rec.intro, rows: rec.rows, money: rec.money, typedOpen: rec.typedOpen, paper, sameBeforeAfter: JSON.stringify(homesBefore) === JSON.stringify(homesAfter), homes: homesAfter, blocked: st.blocked.slice(blocked0).map((b) => `${b.method} ${b.path}`), writes: st.writes.slice(writes0).map((w) => `${w.method} ${w.path} ${w.status}`) };
st.florestaRead = out; save();
return out;
