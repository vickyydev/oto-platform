// Main moved before the push (story K landed beside this story), so the lane was rebased once more:
// the landed head is the commit the HR app must contain from here on. Then the deploy is checked.
S.st.mustContainBeforeRebase = S.st.mustContain;
S.st.mustContain = 'acbce796bd017b5dfbc9996eeea64239054779d6';
S.st.deploy = { service: 'oto-app-staging', id: 'dep-dc83lmu7bikc73ffksl0', commit: S.st.mustContain, liveAt: '2026-12-02T15:39:07Z', migration: 'none in this story' };
const v = await S.mustRun();
S.save();
return { runtime: v, mustContain: S.st.mustContain };
