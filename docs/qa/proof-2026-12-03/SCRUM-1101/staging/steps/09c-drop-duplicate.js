// p22-record-event shows exactly what p21 shows (the record on Event after Finish): one is kept.
const { st, save, OUT, fs } = S;
fs.rmSync(`${OUT}/p22-record-event-1440.png`);
st.images = st.images.filter((i) => i.name !== 'p22-record-event-1440.png');
save();
return st.images.map((i) => i.name);
