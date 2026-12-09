import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

/**
 * SCRUM-1206: the installer refuses to run from the installed release.
 *
 * Started as /opt/oto-box/current/pi/install.sh to change one setting, the
 * installer took the installed release for the one to install: it copied the
 * `current` link over the release's own folder, deleted that folder, and the
 * box's program was gone from disk. The installer now stops, before anything
 * changes, when it is started from inside /opt/oto-box.
 *
 * The whole installer cannot run here (it wants root, apt and systemd), so
 * the check is cut out of the installer's own text — from its message helpers
 * to the end of the check — and run for real by bash from folders that stand
 * in for the box's: the installed copy under a test folder in place of
 * /opt/oto-box, and an unpacked release beside it. A line after the check
 * says whether the script went past it.
 */

const installPath = fileURLToPath(new URL('../../../scripts/pi/install.sh', import.meta.url));
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const installer = readFileSync(installPath, 'utf8').replaceAll('\r\n', '\n');

/** The installer's lines from the one that starts `from` through the first `to` after it. */
function cut(from: string, to: string): string {
  const lines = installer.split('\n');
  const start = lines.findIndex((line) => line.startsWith(from));
  assert.notEqual(start, -1, `the installer has no line starting: ${from}`);
  const end = lines.findIndex((line, index) => index > start && line.startsWith(to));
  assert.notEqual(end, -1, `the installer has no line starting: ${to}`);
  return lines.slice(start, end + 1).join('\n');
}

const ROOT_LINE = 'INSTALLED_ROOT="/opt/oto-box"';
const PAST = 'past the installed-copy check';

/** Run the cut-out check as a script placed in `folder` (relative to the test's sandbox). */
function runFrom(folder: string) {
  const sandbox = mkdtempSync(join(tmpdir(), 'oto-s1206-'));
  try {
    const dir = join(sandbox, folder);
    mkdirSync(dir, { recursive: true });
    const guard = cut('say() {', 'done');
    assert.ok(guard.includes(ROOT_LINE), 'the check names the installed root');
    const script = [
      'set -euo pipefail',
      // The sandbox's stand-in for /opt/oto-box, in the shell's own spelling of the path.
      'BOX_ROOT="$S1206_ROOT"',
      'if command -v cygpath >/dev/null 2>&1; then BOX_ROOT="$(cygpath -u "$BOX_ROOT")"; fi',
      guard.replace(ROOT_LINE, 'INSTALLED_ROOT="$BOX_ROOT"'),
      `echo "${PAST}"`,
      '',
    ].join('\n');
    const file = join(dir, 'install.sh');
    writeFileSync(file, script);
    return spawnSync(bash, [file.replaceAll('\\', '/')], {
      encoding: 'utf8',
      env: { ...process.env, S1206_ROOT: join(sandbox, 'opt-oto-box') },
    });
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

test('the check sits before the options are read, so it refuses before anything changes', () => {
  const guard = installer.indexOf(ROOT_LINE);
  const options = installer.indexOf('while [ $# -gt 0 ]; do');
  const firstChange = installer.indexOf('apt-get update');
  assert.ok(guard > 0, 'the installer has the installed-copy check');
  assert.ok(guard < options, 'the check comes before the options are read');
  assert.ok(guard < firstChange, 'the check comes before the first change to the box');
});

for (const folder of ['opt-oto-box/current/pi', 'opt-oto-box/releases/0.1.0-20261209-test/pi']) {
  test(`started from the installed copy (${folder}) it stops with a plain message and a non-zero exit`, () => {
    const run = runFrom(folder);
    assert.equal(run.status, 1, `exit ${run.status}\n${run.stdout}\n${run.stderr}`);
    assert.doesNotMatch(run.stdout, new RegExp(PAST));
    assert.match(run.stderr, /inside the release already installed on this box/);
    assert.match(run.stderr, /Nothing was changed/);
    assert.match(run.stderr, /run the installer from an unpacked release/);
    assert.match(run.stderr, /scripts\/agent\/push-release\.sh/);
  });
}

test('started from an unpacked release it goes on', () => {
  const run = runFrom('home/oto/oto-box/pi');
  assert.equal(run.status, 0, `exit ${run.status}\n${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, new RegExp(PAST));
  assert.equal(run.stderr, '');
});
