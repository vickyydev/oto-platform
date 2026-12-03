// Runs plan-read.ts as a one-off job on oto-api-staging and saves every log line to a local file
// outside the repository (it holds the park's party ids and figures). The SCRUM-1129 runner, its
// script changed.
//   node runjob.mjs <before|mid|after> <outfile>
import fs from 'node:fs';
import zlib from 'node:zlib';
import { render, service } from 'file:///C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs';

const [mode, outFile] = process.argv.slice(2);
if (!['before', 'mid', 'after'].includes(mode) || !outFile) throw new Error('usage: runjob.mjs <before|mid|after> <outfile>');
const src = fs.readFileSync(new URL('./plan-read.ts', import.meta.url));
const b64 = zlib.gzipSync(src).toString('base64');
const cmd = `cd apps/api && node -e "require('fs').writeFileSync('p1132.ts',require('zlib').gunzipSync(Buffer.from('${b64}','base64')))" && ./node_modules/.bin/tsx p1132.ts ${mode}`;
console.log('command length', cmd.length);
const s = await service('oto-api-staging');
const startedAt = new Date(Date.now() - 60_000).toISOString();
const j = await render('POST', `/services/${s.id}/jobs`, { startCommand: cmd });
if (!j.id) throw new Error(`job not created: ${JSON.stringify(j).slice(0, 300)}`);
console.log('job', j.id, j.status);
let cur = j;
const deadline = Date.now() + 40 * 60_000;
while (!['succeeded', 'failed', 'canceled'].includes(cur.status) && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 15000));
  cur = await render('GET', `/services/${s.id}/jobs/${j.id}`);
  process.stdout.write(`${new Date().toISOString().slice(11, 19)} ${cur.status}\n`);
}
console.log('job', j.id, cur.status, cur.startedAt, cur.finishedAt);
await new Promise((r) => setTimeout(r, 20000));
const lines = [];
let start = startedAt;
const end = new Date(Date.now() + 60_000).toISOString();
for (let page = 0; page < 200; page += 1) {
  const qs = new URLSearchParams({ ownerId: s.ownerId, resource: j.id, startTime: start, endTime: end, limit: '100', direction: 'forward' });
  const logs = await render('GET', `/logs?${qs}`);
  for (const l of logs.logs ?? []) lines.push(l.message);
  if (!logs.hasMore || !logs.nextStartTime) break;
  start = logs.nextStartTime;
}
fs.writeFileSync(outFile, `${JSON.stringify({ job: j.id, status: cur.status, startedAt: cur.startedAt, finishedAt: cur.finishedAt })}\n${lines.join('\n')}\n`);
const tags = {};
for (const l of lines) { const t = l.split('|')[0]; if (/^[A-Z_]+$/.test(t)) tags[t] = (tags[t] ?? 0) + 1; }
console.log('lines', lines.length, JSON.stringify(tags));
for (const l of lines) if (!/^P\|/.test(l)) console.log(l.slice(0, 600));
