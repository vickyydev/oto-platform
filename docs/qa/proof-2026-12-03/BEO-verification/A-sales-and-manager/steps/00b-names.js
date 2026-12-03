// Harness: every staff and user name the HR app knows is held in memory as a mask (pictures) and
// replaced in what is written; nothing is returned but counts.
const { addName, walkNames, needles } = S;
const A = S.A;
let n0 = needles().length;
for (const route of ['/employees', '/users']) {
  const r = await A.call('GET', route);
  const rows = Array.isArray(r.body) ? r.body : (r.body?.employees ?? r.body?.users ?? []);
  for (const e of rows) { walkNames(e); for (const k of ['fullName', 'nickname', 'firstName', 'lastName', 'name', 'displayName', 'preferredName', 'username']) addName(e?.[k]); }
}
return { before: n0, after: needles().length };
