// AFTER the release, read-only: how long the Events page's batch read of the calendar window (30 Nov to 3 Jan,
// Central Floresta) takes, alone and two at once (the page's two reads), with the words it answers.
const { A } = S;
const before = JSON.parse(S.fs.readFileSync(`${S.OUT}/../before/before.json`, 'utf8'));
const list = await A.call('GET', `/admin/events?range=all&branchId=${before.floresta.id}`);
const ids = list.body.filter((e) => ['birthday', 'private_event', 'school_group'].includes(e.eventType) && e.eventDate >= '2026-11-30' && e.eventDate <= '2027-01-03' && !e.isArchived).map((e) => e.id);
const timed = async (set) => { const t = Date.now(); const r = await A.call('GET', `/till-billing/parties?eventIds=${set.join(',')}`); return { ms: Date.now() - t, status: r.status, words: [...new Set(Object.values(r.body?.parties ?? {}).map((p) => p.status === 'ok' ? 'ok' : `${p.status}: ${p.message}`))] }; };
const alone = await timed(ids);
const single = []; for (const id of ids.slice(0, 3)) { const t = Date.now(); await A.call('GET', `/events/${id}/beo/till-billing`); single.push(Date.now() - t); }
const [a, b] = await Promise.all([timed(ids), timed(ids)]);
return { n: ids.length, alone, single, together: [a, b] };
