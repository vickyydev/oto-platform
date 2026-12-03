// (b) and (d) As the manager, direct requests (no page): the check-in QR of their own branch is
// answered; the same tool for a branch of the park they are not assigned to is refused; the
// administrator's branch and tablet routes are refused (the writes aimed only at the proof's own
// ZZ TEST branch, so even a wrong answer could only touch it); doors SCRUM-1115 closed stay closed.
// The answers are shown on a labelled card in the manager's browser, every id replaced by ":id".
const { st, save, shot, mine, probe, randomUUID } = S;
st.phase = '06-manager-refusals';
const M = S.M;
const rows = [];
rows.push(await probe(M, 'Guest check-in QR, the manager\'s own branch (ZZ TEST)', 'GET', `/admin/branches/${mine.branchId}/qr`));
rows.push(await probe(M, 'Guest check-in QR, another branch of the same park (not assigned)', 'GET', `/admin/branches/${S.other.id}/qr`));
if (S.other2) rows.push(await probe(M, 'Guest check-in QR, a second branch of the same park (not assigned)', 'GET', `/admin/branches/${S.other2.id}/qr`));
rows.push(await probe(M, 'Guest check-in QR, an id that is no branch of this park', 'GET', `/admin/branches/${randomUUID()}/qr`));
rows.push(await probe(M, 'Tablet list of the manager\'s own branch (administrator\'s)', 'GET', `/branches/${mine.branchId}/kiosk-devices`));
rows.push(await probe(M, 'All time clock tablets (administrator\'s)', 'GET', '/kiosk-devices'));
rows.push(await probe(M, 'Register a time clock tablet (administrator\'s)', 'POST', '/kiosk-devices', {}));
rows.push(await probe(M, 'Edit the branch (administrator\'s)', 'PATCH', `/branches/${mine.branchId}`, { address: 'ZZ TEST address, not a real place' }));
rows.push(await probe(M, 'Delete the branch (administrator\'s)', 'DELETE', `/branches/${mine.branchId}`));
rows.push(await probe(M, 'Contracts (closed to managers by SCRUM-1115)', 'GET', '/contracts'));
rows.push(await probe(M, 'Payroll history (closed to managers by SCRUM-1115)', 'GET', '/payroll/history'));
rows.push(await probe(M, 'Settings (closed to managers by SCRUM-1115)', 'GET', '/settings'));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const card = await M.ctx.newPage();
await card.setViewportSize({ width: 1240, height: 760 });
await card.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
body{font:14px/1.45 system-ui,Segoe UI,Arial,sans-serif;margin:24px;color:#111827;background:#fff}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 14px;color:#4b5563}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #e5e7eb;padding:6px 8px;text-align:left;vertical-align:top}
th{background:#f3f4f6}td.s{font-weight:600;width:60px}.ok{color:#065f46;background:#ecfdf5}.no{color:#991b1b;background:#fef2f2}code{font-size:12px}
</style></head><body>
<h1>SCRUM-1133 on staging: what the HR app answers the ZZ TEST manager</h1>
<p>Signed in as the ZZ TEST manager (assigned to the ZZ TEST branch only), ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))} UTC, HR app at ${esc(String(S.st.runtimeAtAuth).slice(0, 9))}. Every id is shown as :id.</p>
<table><thead><tr><th>Request</th><th>Method and path</th><th>Answer</th><th>Message</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${esc(r.label)}</td><td><code>${esc(r.method)} ${esc(r.path)}</code></td><td class="s ${r.status < 300 ? 'ok' : 'no'}">${esc(r.status)}</td><td>${esc(r.message ?? (r.status < 300 ? 'answered' : ''))}</td></tr>`).join('')}
</tbody></table></body></html>`);
const picture = await shot(card, 'p04-manager-requests-card.png', { what: "A labelled card of the HR app's answers to the ZZ TEST manager: their own branch's QR answered; another branch of the park refused; the administrator's branch and tablet routes refused; contracts, payroll history and settings still refused" });
await card.close();
st.refusals = rows;
save();
return { rows: rows.map((r) => `${r.status} ${r.method} ${r.path} :: ${r.label}`), picture };
