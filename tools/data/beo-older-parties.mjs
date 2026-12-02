// SCRUM-1103 (BEO redesign story K): starts the HR app's one-time moves of the upcoming parties
// (apps/oto-app/script/beo-older-parties.ts) as a ONE-OFF JOB on a Render service, with that
// service's own database login, and reads back what it printed.
//
//   node tools/data/beo-older-parties.mjs dry-run           counts only, changes nothing
//   node tools/data/beo-older-parties.mjs repeats           K2: the owner's list, changes nothing
//   node tools/data/beo-older-parties.mjs apply             K1 and the keys: moves, prints the run id
//   node tools/data/beo-older-parties.mjs undo <run id>     puts that run back
//   node tools/data/beo-older-parties.mjs runs              the runs in the job's table
//
// Options: --service <name> (default oto-api-staging, which reaches the HR app's otoapp schema with
// the same login), --out <folder> for K2's list (default C:/oto-data/beo-k), --today YYYY-MM-DD.
//
// STAGING by default. A service that is not "-staging" (the live HR app) is refused unless
// --production is given AND BEO_K_PRODUCTION_GO holds today's date (Bangkok): the runbook,
// docs/progress/plans/beo-redesign-20261130/K_RUNBOOK.md, says when (after the owner's go).
//
// Privacy: the job prints counts only. K2's list (a party's title holds a child's name) leaves the
// job sealed for a key made here, in this process's memory, for this run; it is opened here and
// written only into the --out folder, never printed. The Render API key is read by NAME from the
// repo-root .env (scripts/agent/env.mjs) and never printed; a worktree without its own .env runs
// this with `node --env-file=<the checkout's .env> tools/data/beo-older-parties.mjs …`.
import { createDecipheriv, generateKeyPairSync, privateDecrypt, constants, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(ROOT, 'apps', 'oto-app');
const ENTRY = join(APP, 'script', 'beo-older-parties.ts');

/** The job's code as one script: the entry and the app's shared rules it reads, `pg` left to the service. */
export async function bundleJob() {
  const esbuild = createRequire(join(APP, 'package.json'))('esbuild');
  const out = await esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    platform: 'node',
    format: 'iife',
    globalName: 'BeoK',
    target: 'node20',
    external: ['pg'],
    minify: true,
    write: false,
    tsconfig: join(APP, 'tsconfig.json'),
    logLevel: 'silent',
  });
  return out.outputFiles[0].text;
}

/** The code a job runs: the bundle, then its `main` with these options; a failure prints its message only. */
export function jobScript(bundle, options) {
  return `${bundle};BeoK.main(${JSON.stringify(options)}).then(()=>{},(e)=>{console.log("BEO-K error "+JSON.stringify(String(e&&e.message||e).slice(0,300)));process.exitCode=1;});`;
}

/** The one-line command a Render job starts with: the script gzipped and in base64, so no quoting can change it. */
export function jobCommand(script, service) {
  const b64 = gzipSync(Buffer.from(script, 'utf8'), { level: 9 }).toString('base64');
  // The api image keeps pg in apps/api; the HR app's own image keeps it where it starts.
  const at = /^oto-api-/.test(service) ? 'cd apps/api && ' : '';
  return `${at}node -e "eval(require('zlib').gunzipSync(Buffer.from('${b64}','base64')).toString())"`;
}

/** A key pair for one run of K2, kept in this process only. */
export function listKeys() {
  return generateKeyPairSync('rsa', { modulusLength: 3072, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
}

/** K2's list back from the job's sealed lines ("BEO-K-LIST i/n <chunk>"), all of them or an error. */
export function openList(lines, privateKey) {
  const parts = new Map();
  let total = null;
  for (const line of lines) {
    const m = /^BEO-K-LIST (\d+)\/(\d+) (\S+)$/.exec(line.trim());
    if (!m) continue;
    total = Number(m[2]);
    parts.set(Number(m[1]), m[3]);
  }
  if (total === null) throw new Error('the job printed no list');
  for (let i = 1; i <= total; i += 1) if (!parts.has(i)) throw new Error(`the list came back incomplete (${parts.size} of ${total} parts)`);
  const sealed = JSON.parse(Buffer.from([...Array(total)].map((_, i) => parts.get(i + 1)).join(''), 'base64').toString('utf8'));
  const key = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(sealed.key, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(sealed.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(sealed.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(sealed.body, 'base64')), decipher.final()]).toString('utf8');
}

/** Today's date at the park (Bangkok), YYYY-MM-DD. */
const bangkokToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function launch(argv) {
  const { render } = await import('../../scripts/agent/render.mjs');
  const [mode, ...rest] = argv;
  if (!['dry-run', 'apply', 'undo', 'runs', 'repeats'].includes(mode)) {
    console.log('modes: dry-run | repeats | apply | undo <run id> | runs   [--service <name>] [--out <folder>] [--today YYYY-MM-DD] [--production]');
    process.exit(2);
  }
  const flag = (name) => {
    const at = rest.indexOf(name);
    return at >= 0 ? rest[at + 1] : undefined;
  };
  const service = flag('--service') ?? 'oto-api-staging';
  const outDir = flag('--out') ?? 'C:/oto-data/beo-k';
  const today = flag('--today');
  const run = mode === 'undo' ? rest.find((a) => /^[0-9a-f-]{36}$/i.test(a)) : undefined;
  if (mode === 'undo' && !run) throw new Error('undo needs the run id');
  if (!/-staging$/.test(service)) {
    if (!rest.includes('--production') || process.env.BEO_K_PRODUCTION_GO !== bangkokToday()) {
      throw new Error(`${service} is not a staging service: it takes --production and BEO_K_PRODUCTION_GO set to today's date (${bangkokToday()}), after the owner's go (K_RUNBOOK.md)`);
    }
  }

  const found = await render('GET', `/services?name=${encodeURIComponent(service)}&limit=20`);
  const svc = (Array.isArray(found) ? found : []).map((row) => row.service ?? row).find((s) => s.name === service);
  if (!svc) throw new Error(`no service named ${service}`);

  const keys = mode === 'repeats' ? listKeys() : null;
  const options = { mode, ...(run ? { run } : {}), ...(today ? { today } : {}), ...(mode === 'apply' ? { run: randomUUID() } : {}), ...(keys ? { publicKey: keys.publicKey } : {}) };
  const command = jobCommand(jobScript(await bundleJob(), options), service);
  console.log(`starting ${mode} on ${service} (command ${Math.round(command.length / 1024)} KB)`);
  if (options.run && mode === 'apply') console.log(`run id ${options.run} (the undo's key)`);

  const job = await render('POST', `/services/${svc.id}/jobs`, { startCommand: command });
  if (!job.id) throw new Error(`job not created: ${JSON.stringify(job).slice(0, 300)}`);
  let cur = job;
  for (let i = 0; i < 240 && !['succeeded', 'failed', 'canceled'].includes(cur.status); i += 1) {
    await new Promise((r) => setTimeout(r, 5000));
    cur = await render('GET', `/services/${svc.id}/jobs/${job.id}`);
  }
  console.log(`job ${job.id} ${cur.status}`);

  // The job's lines, every page of them; the logs can trail the job's end by a few seconds.
  const start = new Date(new Date(job.createdAt ?? Date.now()).getTime() - 60_000).toISOString();
  let lines = [];
  for (let attempt = 0; attempt < 12; attempt += 1) {
    lines = [];
    let startTime = start;
    let endTime = new Date(Date.now() + 60_000).toISOString();
    for (let page = 0; page < 50; page += 1) {
      const qs = new URLSearchParams({ ownerId: svc.ownerId, resource: job.id, startTime, endTime, limit: '100', direction: 'forward' });
      const logs = await render('GET', `/logs?${qs}`);
      for (const l of logs.logs ?? []) if (typeof l.message === 'string' && l.message.startsWith('BEO-K')) lines.push(l.message);
      if (!logs.hasMore || !logs.nextStartTime) break;
      startTime = logs.nextStartTime;
      endTime = logs.nextEndTime ?? endTime;
    }
    if (lines.some((l) => /^BEO-K (done|error) /.test(l))) break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  for (const line of lines) if (!line.startsWith('BEO-K-LIST')) console.log(line);
  if (keys) {
    const csv = openList(lines, keys.privateKey);
    mkdirSync(outDir, { recursive: true });
    const file = join(outDir, `${service}-repeats-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.csv`);
    writeFileSync(file, `\uFEFF${csv}`, 'utf8');
    console.log(`the list: ${csv.trim().split(/\r?\n/).length - 1} rows, written to ${outDir} (not printed)`);
  }
  if (cur.status !== 'succeeded' || lines.some((l) => l.startsWith('BEO-K error '))) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  launch(process.argv.slice(2)).catch((error) => {
    console.log(`refused: ${String(error?.message ?? error).slice(0, 400)}`);
    process.exitCode = 1;
  });
}
