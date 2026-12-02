// The refund party is settled the same way as the deposit party (09a to 09c), its pictures kept
// apart: the refund is what step 12 proves.
S.settleTarget = S.st.p2;
S.settlePictures = { form: 'x-refund-party-settle-form.png', pay: 'x-refund-party-settle-pay.png', done: 'x-refund-party-settled.png' };
return 'the refund party';
