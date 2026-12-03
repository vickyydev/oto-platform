// 8b. The Chalong party's programme list where the record is off: Party Details (its Day-of timeline,
// and whether the record's BEO section shows), and the programme route's rows. Then the older form's
// send window at a park party with a chat: none exists at Robinson Chalong (counted), so it is read
// on the record's "Edit in the older BEO form" at Central Floresta in step 26c.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '26b-chalong-programme';
const page = A.page;
const id = st.partyC.id;
const r = {};
r.sideSheetStillOpen = await page.getByTestId('accordion-billing').isVisible().catch(() => false);
await page.goto(`${APP}/core/events/${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await S.sleep(6000);
r.beoAccordion = await page.getByTestId('accordion-beo-record').count();
r.timeline = (await page.getByTestId('day-of-programme-row').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
const prog = await A.call('GET', `/events/${id}/beo/programme`);
r.route = (prog.body?.programme?.rows ?? []).map((x) => `${x.time ?? '--'} ${x.label}`);
r.chatPartiesAtChalong = st.chatParties.filter((p) => /Chalong/.test(p.park)).length;
st.chalongProgramme = r; save();
return r;
