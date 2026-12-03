// The till sessions, each at the invented till "ZZ TEST SCRUM-718 path" only: the administrator
// first (its read names the till), then reception and the branch manager (matched to that till's id).
await S.posSession('adm');
await S.posSession('rec');
await S.posSession('mgr');
return { tills: S.st.tillSessions, same: S.pos.rec.stationId === S.pos.adm.stationId && S.pos.mgr.stationId === S.pos.adm.stationId };
