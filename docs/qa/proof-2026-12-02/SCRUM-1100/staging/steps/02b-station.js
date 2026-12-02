// Read only: the invented till "ZZ TEST SCRUM-718 path", its box and that box's printers, so the
// proof knows where a settlement's receipt and bands would be sent before anything is settled.
const { st, save } = S;
st.phase = '02b-station';
const adm = S.pos.adm;
const stationId = '01a19ba8-e19a-75c6-9f28-0bc5d6937610';
const s = await adm.api('GET', `/stations/${stationId}`);
const station = s.body?.station ?? s.body;
const boxes = await adm.api('GET', `/branches/01a0bbdc-8c42-7753-b7e3-5ae19fb66d33/boxes`);
const list = Array.isArray(boxes.body) ? boxes.body : (boxes.body?.boxes ?? []);
const box = list.find((b) => b.id === station?.boxId);
st.station = { status: s.status, name: station?.name ?? null, kind: station?.kind ?? null, boxId: station?.boxId ?? null, box: box ? { name: box.name, virtual: box.virtual ?? box.isVirtual ?? box.kind ?? null, devices: (box.devices ?? box.printers ?? []).map((d) => ({ role: d.role ?? d.kind ?? null, name: d.name ?? null, transport: d.transport ?? d.connection ?? null, simulated: d.simulated ?? null })) } : null };
save();
return { station: st.station, stationKeys: station ? Object.keys(station) : null, boxKeys: box ? Object.keys(box) : null, boxRaw: box ? JSON.stringify(box).slice(0, 1500) : null };
