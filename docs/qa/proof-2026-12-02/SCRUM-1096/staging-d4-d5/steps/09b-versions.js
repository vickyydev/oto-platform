// After the clean-up: the party's part versions and Food & Drinks fields read against step 02's.
const { A, st, save } = S;
st.phase = '09b-versions';
const id = st.party.id;
const beo = await A.call('GET', `/events/${id}/beo`);
const k = beo.body.kitchenPlan ?? null;
const b = beo.body.barPlan ?? null;
const now = { kidsFoodTime: k?.simplifiedMenus?.kidsFoodTime ?? k?.menus?.kidsFoodTime ?? null, foodRequired: k?.foodRequired ?? null, cakeMode: k?.cakeMode ?? null, cakeTime: k?.cakeTime ?? null, cakeNotes: k?.cakeNotes ?? null, barServiceTime: b?.serviceTime ?? null };
const was = st.before.food;
st.cleanup.versions = {
  same: Object.fromEntries(Object.keys(st.before.partVersions).map((p) => [p, beo.body.partVersions[p] === st.before.partVersions[p]])),
  foodNow: now,
  foodSame: Object.fromEntries(Object.entries(now).map(([key, v]) => [key, v === (was[key] ?? null)])),
};
save();
return st.cleanup.versions;
