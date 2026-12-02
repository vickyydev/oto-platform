// Clean-up: the test values taken off the ZZ TEST Mila party again, through the same routes, and
// read back against step 01. The family's choices are reset through the editor's "Reset
// Selections" route (it also takes the set-menu lines off the kitchen plan); Food & Drinks goes back
// to its values of step 01; the ZZ TEST Magician is removed from the programme. The ZZ TEST set
// menu keeps its kitchen names (it is a ZZ TEST set menu, so the operations lead and the owner can
// open it in Settings); no set menu of the park's own was changed.
const { A, st, save } = S;
st.phase = '09-cleanup';
const id = st.party.id;
const out = { at: new Date().toISOString() };
const reset = await A.call('POST', `/beo/set-menu-selections/${id}/reset`, {});
out.reset = reset.status;
const prog = await A.call('GET', `/events/${id}/beo/programme`);
const rm = await A.call('PUT', `/events/${id}/beo/programme`, { version: prog.body.version, removeActivities: [st.magicianId] });
out.programme = { status: rm.status, changed: rm.body?.changed ?? null };
const b = st.before;
const kp = b.kitchenPlan;
const beo = await A.call('GET', `/events/${id}/beo`);
const food = await A.call('PUT', `/events/${id}/beo/parts/food`, {
  version: beo.body.partVersions.food,
  allergies: b.allergiesNotes,
  kitchenNotes: kp.kitchenNotes,
  foodRequired: kp.foodRequired,
  setMenu: { enabled: kp.setMenuEnabled, templateId: kp.setMenuTemplateId },
  kids: { lines: kp.menus.kids, foodTime: kp.menus.kidsFoodTime || null },
  adults: { mode: kp.menus.adultsMode, foodTime: kp.menus.adultsFoodTime || null },
  bar: { serviceTime: b.barPlan.serviceTime, items: b.barPlan.items },
  cake: { mode: kp.cakeMode, quantity: kp.cakeQuantity, time: kp.cakeTime, notes: kp.cakeNotes },
});
out.food = { status: food.status, changed: food.body?.changed ?? null, error: food.status === 200 ? null : JSON.stringify(food.body).slice(0, 300) };
const after = await A.call('GET', `/events/${id}/beo`);
const progAfter = await A.call('GET', `/events/${id}/beo/programme`);
const sel = await A.call('GET', `/beo/set-menu-selections/${id}`);
const k = after.body.kitchenPlan;
const pick = (p) => ({ foodRequired: p.foodRequired, setMenuEnabled: p.setMenuEnabled, setMenuTemplateId: p.setMenuTemplateId, kitchenNotes: p.kitchenNotes, cakeMode: p.cakeMode, cakeQuantity: p.cakeQuantity, cakeTime: p.cakeTime, cakeNotes: p.cakeNotes, kids: p.menus?.kids ?? [], adults: p.menus?.adults ?? [], adultsMode: p.menus?.adultsMode ?? null, adultsDiffer: p.menus?.adultsDiffer ?? null, kidsFoodTime: p.menus?.kidsFoodTime || null, adultsFoodTime: p.menus?.adultsFoodTime || null });
out.compare = {
  kitchenPlanSame: JSON.stringify(pick(k)) === JSON.stringify(pick(kp)),
  kitchenPlanNow: pick(k),
  barSame: (after.body.barPlan?.serviceTime ?? null) === (b.barPlan.serviceTime ?? null) && JSON.stringify(after.body.barPlan?.items ?? []) === JSON.stringify(b.barPlan.items ?? []),
  allergySame: JSON.stringify(after.body.allergy) === JSON.stringify(b.allergy),
  allergiesNotesNow: after.body.allergiesNotes ?? null,
  programmeRowsNow: (progAfter.body.rows ?? []).length,
  programmeRowsBefore: (b.programme.rows ?? []).length,
  activitiesNow: (progAfter.body.activities ?? []).length,
  partVersionsBefore: b.partVersions,
  partVersionsNow: after.body.partVersions,
  selectionNow: sel.body ? { isSubmitted: sel.body.isSubmitted, templateIsZz: sel.body.templateId === st.zzTemplate.id } : null,
};
const t = await A.call('GET', '/beo/set-menu-templates');
out.templates = { zzKept: t.body.some((x) => x.id === st.zzTemplate.id && x.isActive !== false), sourceUnchanged: JSON.stringify(t.body.find((x) => x.id === st.zzTemplate.sourceId).items) === JSON.stringify(st.templates.find((x) => x.id === st.zzTemplate.sourceId).items) };
out.writes = st.writes.map((w) => `${w.on ?? w.by ?? 'app'} ${w.method} ${w.path} ${w.status} (${w.step})`);
st.cleanup = out; save();
return out;
