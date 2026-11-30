// SCRUM-1057 staging proof, step 2: a one-off job on oto-app-staging (its own
// image, database login and bucket settings). Puts the ONE ZZ TEST contract
// of receipt.json into the shape of the 55 lost contracts: its stored path
// becomes the old server's disk path and its file is removed from the bucket.
// Refuses unless the contract is signed, belongs to an employee whose name
// starts "ZZ TEST 1090 ", and still names its own file. One transaction; one
// activity row records the change; prints ids and yes/no only.
(async () => {
  const CONTRACT = '0ca8706b-cb6c-435b-8bfd-bb6c22e0bc99';
  const out = (...a) => console.log('[zz-1057-lose]', ...a);
  const pg = require('pg');
  const { S3Client, HeadObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
  const prefix = process.env.STORAGE_ENV_PREFIX;
  const bucket = process.env.S3_BUCKET;
  const ssl = (process.env.S3_USE_SSL ?? 'true') === 'true';
  const port = Number(process.env.S3_PORT || 443);
  const host = process.env.S3_ENDPOINT || '';
  const endpoint = host ? `${ssl ? 'https' : 'http'}://${host}${port === (ssl ? 443 : 80) ? '' : ':' + port}` : undefined;
  const s3 = new S3Client({ region: process.env.AWS_REGION || 'auto', ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    ...(process.env.AWS_ACCESS_KEY_ID ? { credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY } } : {}) });
  const exists = async (key) => { try { await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key })); return true; } catch (e) { if (e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return false; throw e; } };
  const key = `${prefix}/contracts/signed_contract_${CONTRACT}.pdf`;
  const own = `/${bucket}/${key}`;
  const oldDisk = `/uploads/signed-contracts/signed_contract_${CONTRACT}.pdf`;
  const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('set search_path to otoapp');
    await c.query('begin');
    const { rows } = await c.query(
      `select ci.id, ci.signed_pdf_path, ci.signing_status, ci.employee_id, e.full_name, e.tenant_id, e.branch_id
         from contract_instances ci join employees e on e.id = ci.employee_id
        where ci.id = $1 for update of ci`, [CONTRACT]);
    const r = rows[0];
    if (!r) throw new Error('refused: no such contract');
    if (!String(r.full_name).startsWith('ZZ TEST 1090 ')) throw new Error('refused: not a ZZ TEST 1090 employee');
    if (r.signing_status !== 'signed') throw new Error('refused: not signed');
    if (r.signed_pdf_path !== own) throw new Error(`refused: the stored path is not its own file (old-disk already: ${r.signed_pdf_path === oldDisk})`);
    out('contract', CONTRACT, 'zz employee yes, signed yes, own path yes, file present', await exists(key));
    await c.query('update contract_instances set signed_pdf_path = $2 where id = $1', [CONTRACT, oldDisk]);
    await c.query(
      `insert into activity_log (branch_id, employee_id, contract_instance_id, activity_type, summary_text, metadata_json, tenant_id)
       values ($1, $2, $3, 'employee_updated', $4, $5, $6)`,
      [r.branch_id, r.employee_id, CONTRACT,
        'ZZ TEST staging proof (SCRUM-1057): the signed contract file was removed and its stored path set to the old server disk, as the 55 lost contracts are',
        JSON.stringify({ source: 'staging-proof', ticket: 'SCRUM-1057', contractId: CONTRACT, from: 'own-bucket', to: 'old-disk' }), r.tenant_id]);
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    const still = await exists(key);
    if (still) throw new Error('the file is still there after the delete');
    await c.query('commit');
    out('done: stored path is now the old server disk path; file present', still);
  } catch (e) {
    await c.query('rollback').catch(() => {});
    out('stopped:', e.message);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
})();
