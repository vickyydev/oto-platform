// Story step 7 (read only): party C, no package. The BEO record's cells and Money part (the POS's
// reason, whole, in its note; never ฿0 and never "paid"), the Events card; the POS party page
// (reception) with its Kitchen plan card (the adults' food not chosen) and the slips drawn from the
// plan the POS read.
const { st, save, raw, slipPreview, A } = S;
st.phase = '19-party-c';
const out = {};
out.record = await S.recordMoney(st.C, 'c-record-money.png');
out.cells = { depositHasBaht: /฿/.test(out.record.deposit), stillHasBaht: /฿/.test(out.record.still), saysPaid: /\bpaid\b/i.test(out.record.deposit + out.record.still) };
const { till, page } = await S.posParty('rec', st.C, { noQuote: true });
out.pos = { bill: page.bill, kitchen: page.kitchen, rows: page.rows, buttons: page.buttons, figuresMs: page.figuresMs, adultsMode: page.read?.plan?.adultsMode ?? null };
const body = (await till.locator('main').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
out.pos.quoteWords = (body.match(/[^\n]*(quote|price|package|cannot|can't)[^\n]*/gi) ?? []).slice(0, 10);
await raw(till, 'c-pos-party.png');
if (page.read?.plan) { const sl = slipPreview('c', page.read.plan, st.C.title, st.C.location); out.slips = { kitchen: sl.kitchen, bar: sl.bar }; }
out.events = await S.eventsMoney(st.C);
st.C.money = out; save();
return out;
