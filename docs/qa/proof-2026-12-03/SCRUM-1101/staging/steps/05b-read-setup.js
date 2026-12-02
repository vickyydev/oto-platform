// Read only: where the setup step's decoration and setup notes were stored, and how the record's
// Food & Drinks part words them.
const { A, st, save } = S;
st.phase = '05b-read-setup';
const id = st.party.id;
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = await A.call('GET', `/events/${id}/kitchen-plan`);
const pick = (o, re) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => re.test(k)));
const r = {
  beoKeys: Object.keys(beo.body ?? {}).slice(0, 80),
  setupish: pick(beo.body, /setup|decor|ready|table/i),
  eventSetupish: pick(beo.body?.event, /setup|decor|ready|table/i),
  kitchenPlanStatus: kp.status,
  kitchenSetupish: pick(kp.body, /setup|decor|ready|table/i),
};
st.reads.setup = r; save();
return r;
