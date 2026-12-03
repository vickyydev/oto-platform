// One kept picture of raw ones side by side (driver.mjs, `composite`), each looked at before:
// S.compositePic, S.compositeTitle, S.compositeParts ([{ file: <raw file in the scratch folder>, caption }]).
const { st, composite } = S;
st.phase = `08-composite-${S.compositePic}`;
S.assert.ok(Array.isArray(S.compositeParts) && S.compositeParts.length > 0, 'S.compositeParts');
const parts = S.compositeParts.map((p) => ({ path: p.file.includes('/') || p.file.includes('\\') ? p.file : `${S.WORK}/${p.file}`, caption: p.caption }));
for (const p of parts) S.assert.ok(S.fs.existsSync(p.path), `${p.path} is there`);
return await composite(S.compositePic, S.compositeTitle, parts, S.compositeTitle);
