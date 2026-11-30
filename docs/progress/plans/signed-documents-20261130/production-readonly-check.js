// SCRUM-1057 / SCRUM-1090: what the release would do on production, read only.
// A one-off job on the HR app service as it runs today (its own image,
// database login and bucket settings), passed as base64:
//   node -e "eval(Buffer.from('<base64 of this file>','base64').toString())"
// It applies, without the lane's code in the image, the rebuild tool's dry
// run (server/lib/signedContractRebuild.ts: the stored path's key, HEAD for
// presence, the refusal reasons) and the leaving-letter Download rules of
// PLAN 2.2 (leavingLetterRefusals). One READ ONLY transaction; storage is
// asked by HEAD only; nothing is written. Prints counts and record ids only,
// never a name, text, image or salary.
(async () => {
  const TAG = '[signed-docs-readonly]';
  const pg = require('pg');
  const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3');
  const prefix = process.env.STORAGE_ENV_PREFIX;
  const bucket = process.env.S3_BUCKET;
  if (process.env.OBJECT_STORAGE !== 's3' || !prefix || !bucket) { console.log(TAG, 'stopped: storage is not s3'); process.exitCode = 2; return; }
  const ssl = (process.env.S3_USE_SSL ?? 'true') === 'true';
  const port = Number(process.env.S3_PORT || 443);
  const host = process.env.S3_ENDPOINT || '';
  const endpoint = host ? `${ssl ? 'https' : 'http'}://${host}${port === (ssl ? 443 : 80) ? '' : ':' + port}` : undefined;
  const s3 = new S3Client({ region: process.env.AWS_REGION || 'auto', ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    ...(process.env.AWS_ACCESS_KEY_ID ? { credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY } } : {}) });

  // pdf-storage.ts ownPdfKey, as on main
  const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const NAMES = { contracts: new RegExp(`^(?:signed_contract_${ID}|finalized_contract_${ID}_v(?:0|[1-9][0-9]{0,5}))\\.pdf$`), letters: new RegExp(`^signed_letter_${ID}\\.pdf$`) };
  const OLD_STORAGE = /^\/[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]\/[a-z0-9][a-z0-9_-]{0,62}\/(contracts|letters)\/([^/]+)$/;
  const OLD_DISK = /^\/uploads\/signed-contracts\/([^/]+)$/;
  const ownKey = (p) => {
    const own = `/${bucket}/`;
    if (p.startsWith(own)) {
      const key = p.slice(own.length);
      for (const f of ['contracts', 'letters']) { const of = `${prefix}/${f}/`; if (key.startsWith(of)) return NAMES[f].test(key.slice(of.length)) ? key : null; }
      return null;
    }
    const o = OLD_STORAGE.exec(p);
    const f = o ? o[1] : 'contracts';
    const n = o ? o[2] : OLD_DISK.exec(p)?.[1];
    if (!f || !n || !NAMES[f].test(n)) return null;
    return `${prefix}/${f}/${n}`;
  };
  const exists = async (key) => { try { await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); return true; } catch (e) { if (e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return false; throw e; } };
  const park = (v) => {
    const t = new Date(v);
    if (Number.isNaN(t.getTime())) return String(v);
    const [y, m, d] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(t).split('-');
    return `${d}/${m}/${y}`;
  };
  const isPng = (v) => !!v && v.startsWith('data:image/png;base64,') && v.length - 'data:image/png;base64,'.length >= 100;

  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  let contracts, letters;
  try {
    await c.query('set search_path to otoapp');
    await c.query('begin read only');
    ({ rows: contracts } = await c.query(`
      select c.id, c.signed_pdf_path, coalesce(c.template_snapshot_html ~ '\\S', false) as has_text,
             c.employee_signed_name, c.signature_name,
             (extract(epoch from c.signed_at) * 1000)::float8 as signed_ms, c.employee_signed_date,
             c.employee_signature_image like 'data:image/png;base64,%' and length(c.employee_signature_image) >= 122 as sig_png
        from contract_instances c
       where c.signing_status = 'signed'
       order by c.signed_at nulls last, c.id`));
    ({ rows: letters } = await c.query(`
      select l.id, (extract(epoch from l.signed_at) * 1000)::float8 as signed_ms, l.employee_signed_date,
             l.metadata_json, o.id as off_id, o.reason_text,
             (extract(epoch from o.last_working_day) * 1000)::float8 as day_ms,
             (extract(epoch from o.updated_at) * 1000)::float8 as saved_ms
        from employee_letters l left join employee_offboarding o on o.id = l.offboarding_id
       where l.status = 'signed' and l.letter_type in ('resignation', 'termination')
         and coalesce(l.rendered_html_snapshot, '') = '' and coalesce(l.signed_pdf_path, '') = ''
         and coalesce(l.signature_image_url, '') <> '' and l.signed_at is not null`));
    await c.query('commit');
  } finally {
    await c.end();
  }

  // ── contracts: the tool's dry run ──
  let present = 0;
  const ready = [], refused = [], headFailed = [];
  const reasonCount = {};
  for (const r of contracts) {
    const key = r.signed_pdf_path ? ownKey(r.signed_pdf_path) : null;
    let reasons = [];
    if (!key) reasons = ['no-key'];
    else if (key.slice(key.lastIndexOf('/') + 1) !== `signed_contract_${r.id}.pdf`) reasons = ['not-own-name'];
    if (reasons.length) { refused.push({ id: r.id, reasons }); for (const x of reasons) reasonCount[x] = (reasonCount[x] || 0) + 1; continue; }
    let there;
    try { there = await exists(key); } catch (e) { headFailed.push(r.id); continue; }
    if (there) { present += 1; continue; }
    if (r.signed_pdf_path !== `/uploads/signed-contracts/signed_contract_${r.id}.pdf`) reasons.push('not-old-disk');
    if (!r.has_text) reasons.push('no-text');
    if (!r.sig_png) reasons.push('no-signature');
    if (!String(r.employee_signed_name || r.signature_name || '').trim()) reasons.push('no-signer-name');
    if (r.signed_ms === null) reasons.push('no-signed-at');
    else if (r.employee_signed_date && r.employee_signed_date !== park(Number(r.signed_ms))) reasons.push('signed-date-differs');
    if (reasons.length) { refused.push({ id: r.id, reasons }); for (const x of reasons) reasonCount[x] = (reasonCount[x] || 0) + 1; }
    else ready.push(r.id);
  }
  console.log(TAG, `contracts signed=${contracts.length} present=${present} missing-ready=${ready.length} refused=${refused.length} head-failed=${headFailed.length}` +
    (Object.keys(reasonCount).length ? ` (${Object.entries(reasonCount).map(([k, n]) => `${k}=${n}`).join(' ')})` : ''));
  for (const id of ready) console.log(TAG, `ready contract=${id}`);
  for (const x of refused) console.log(TAG, `refused contract=${x.id} reasons=${x.reasons.join(',')}`);
  for (const id of headFailed) console.log(TAG, `head-failed contract=${id}`);

  // ── leaving letters: the Download rules of PLAN 2.2 ──
  const dateDiffers = [], changed = [];
  let opens = 0;
  for (const r of letters) {
    const meta = r.metadata_json && typeof r.metadata_json === 'object' ? r.metadata_json : {};
    const signedMs = Number(r.signed_ms);
    let closed = false;
    if (r.employee_signed_date && r.employee_signed_date !== park(signedMs)) { dateDiffers.push(r.id); closed = true; }
    if (r.off_id && (r.saved_ms === null || Number(r.saved_ms) > signedMs)) {
      const day = r.day_ms !== null ? Number(r.day_ms) : meta.lastWorkingDay;
      const nowDay = day ? park(day) : null;
      const copyDay = meta.lastWorkingDay ? park(meta.lastWorkingDay) : null;
      if ((r.reason_text || null) !== (meta.reasonText || null) || nowDay !== copyDay) { changed.push(r.id); closed = true; }
    }
    if (!closed) opens += 1;
  }
  console.log(TAG, 'letters ' + JSON.stringify({ letters: letters.length, opens, signedDateDiffers: dateDiffers, offboardingChangedAfterSigning: changed }));
  for (const r of letters) console.log(TAG, `letter=${r.id}`);
})().catch((e) => { console.log('[signed-docs-readonly] failed:', e && e.message); process.exitCode = 1; });
