// Read only: the Activity Logbook's row for the switch just changed (its shape read first).
const { A, st, save } = S;
st.phase = '00b-log-row';
const log = await A.call('GET', '/activity-logs?limit=30');
const rows = Array.isArray(log.body) ? log.body : (log.body?.logs ?? log.body?.items ?? log.body?.rows ?? log.body?.data ?? []);
const ours = rows.filter((r) => r.activityType === 'beo_pos_deposits_switched').map((r) => ({ summary: r.summaryText, at: r.createdAt, branchId: r.branchId === st.switchSet?.florestaId ? 'floresta' : r.branchId ? 'a park' : null }));
st.switchLog = { status: log.status, keys: log.body && !Array.isArray(log.body) ? Object.keys(log.body) : 'array', rows: rows.length, ours };
save();
return st.switchLog;
