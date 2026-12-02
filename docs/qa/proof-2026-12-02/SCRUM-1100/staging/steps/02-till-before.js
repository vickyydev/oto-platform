// The till before anything is taken. Reception signs in at "ZZ TEST SCRUM-718 path"; the admin
// signs in at the same till in a second context only to READ End of Day (reception does not
// hold pos:cash:read). Read: who holds which party permission, the station's box and printers,
// End of Day of today at Central Floresta (read only, never Close Day), and the first party's
// page on the POS (yesterday, as made in step 01). Nothing is written but sign-ins and heartbeats.
const { st, save, shot, POS } = S;
st.phase = '02-till-before';
const rec = await S.posSession('rec', 'RECEPTION');
const adm = await S.posSession('adm', 'ADMIN');
const me = await rec.api('GET', '/me');
const perms = async (s) => {
  const r = await s.api('GET', '/me/permissions');
  const list = JSON.stringify(r.body ?? {});
  return { status: r.status, payment: list.includes('pos:party:payment'), update: list.includes('pos:party:update'), depositUpdate: list.includes('pos:party:deposit_update'), cashRead: list.includes('pos:cash:read') };
};
st.permissions = { reception: await perms(rec), admin: await perms(adm) };
// The platform's own ids for the park and the till, as the till holds them.
const stationRead = await rec.page.evaluate(() => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/station|branch/i.test(k)) out[k] = localStorage.getItem(k)?.slice(0, 400); }
  return out;
});
st.meKeys = Object.keys(me.body ?? {});
st.stationRead = stationRead;
save();
return { permissions: st.permissions, meKeys: st.meKeys, me: JSON.stringify(me.body).slice(0, 1500), stationRead, picked: { rec: rec.picked, adm: adm.picked } };
