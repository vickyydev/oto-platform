import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

/**
 * SCRUM-1208 — THE TILLS' PRINTER CABLE KEEPS ASKING FOR AN ADDRESS.
 *
 * Both tills started before the private printer router was ready: the
 * "printer-link" profile asked for a lease, got none, and NetworkManager
 * stopped, so no printer on that network was reached until somebody ran
 * "nmcli con up printer-link". The installer now sets that profile (router
 * path only) to try for ever, and the box watchdog brings it up again when its
 * cable has carrier and no address for over a minute.
 *
 * Run for real under bash, cut out of the installer's and the watchdog's own
 * text, with `nmcli`, `ip` and `logger` stood in for by scripts on a PATH that
 * holds nothing else but the system's own tools. Nothing touches a network.
 */

const installPath = fileURLToPath(new URL('../../../scripts/pi/install.sh', import.meta.url));
const watchdogPath = fileURLToPath(new URL('../../../scripts/pi/oto-box-watchdog.sh', import.meta.url));
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const shellPath = (path: string) => path.replaceAll('\\', '/');
const installer = readFileSync(installPath, 'utf8').replaceAll('\r\n', '\n');
const watchdog = readFileSync(watchdogPath, 'utf8').replaceAll('\r\n', '\n');

function cutFrom(text: string, from: string, to: string | ((line: string) => boolean)): string {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.startsWith(from));
  assert.notEqual(start, -1, `no line starting: ${from}`);
  const end = lines.findIndex(
    (line, index) => index > start && (typeof to === 'string' ? line.startsWith(to) : to(line)),
  );
  assert.notEqual(end, -1, `no end after: ${from}`);
  return lines.slice(start, end + 1).join('\n');
}

function oneLine(text: string, from: string): string {
  const line = text.split(/\n/).find((l) => l.startsWith(from));
  assert.ok(line, `no line starting: ${from}`);
  return line;
}

const dirs: string[] = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

interface Box {
  /** What `nmcli -g connection.interface-name connection show printer-link` answers; null: no such profile. */
  profileIface: string | null;
  /** `nmcli -g GENERAL.STATE connection show printer-link`. */
  state?: string;
  /** `nmcli -g ipv4.method connection show printer-link`; absent: auto (DHCP). */
  method?: string;
  /** Whether `nmcli connection modify` is refused. */
  modifyRefused?: boolean;
  /** `ip -4 -o addr show dev X scope global` output. */
  address?: string;
  carrier?: '0' | '1';
  /** Seconds ago the watchdog first saw the cable with no address; absent: never. */
  stampAgeS?: number;
}

function standIns(box: Box) {
  const root = mkdtempSync(join(tmpdir(), 's1208-link-'));
  dirs.push(root);
  const bin = join(root, 'bin');
  const sysfs = join(root, 'sys');
  const state = join(root, 'state');
  mkdirSync(bin);
  const log = join(root, 'calls.log');
  writeFileSync(log, '');
  const nmcli = [
    '#!/usr/bin/env bash',
    `echo "nmcli $*" >> "${shellPath(log)}"`,
    'args="$*"',
    box.profileIface === null
      ? 'case "$args" in *"connection show printer-link"*) exit 10 ;; esac'
      : [
          'case "$args" in',
          `  *"-g connection.interface-name connection show printer-link"*) echo "${box.profileIface}"; exit 0 ;;`,
          `  *"-g GENERAL.STATE connection show printer-link"*) echo "${box.state ?? ''}"; exit 0 ;;`,
          `  *"-g ipv4.method connection show printer-link"*) echo "${box.method ?? 'auto'}"; exit 0 ;;`,
          '  *"connection show printer-link"*) exit 0 ;;',
          `  *"connection modify printer-link"*) exit ${box.modifyRefused ? 1 : 0} ;;`,
          '  *"connection up printer-link"*) exit 0 ;;',
          'esac',
        ].join('\n'),
    'exit 0',
    '',
  ].join('\n');
  writeFileSync(join(bin, 'nmcli'), nmcli);
  writeFileSync(join(bin, 'ip'), `#!/usr/bin/env bash\necho "ip $*" >> "${shellPath(log)}"\nprintf '%s' "${box.address ?? ''}"\n`);
  writeFileSync(join(bin, 'logger'), `#!/usr/bin/env bash\necho "logger $*" >> "${shellPath(log)}"\n`);
  for (const name of ['nmcli', 'ip', 'logger']) chmodSync(join(bin, name), 0o755);
  if (box.profileIface) {
    mkdirSync(join(sysfs, box.profileIface), { recursive: true });
    writeFileSync(join(sysfs, box.profileIface, 'carrier'), `${box.carrier ?? '1'}\n`);
  }
  if (box.stampAgeS !== undefined) {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'printer-link-no-address'), `${Math.floor(Date.now() / 1000) - box.stampAgeS}\n`);
  }
  const path = [
    `BIN="${shellPath(bin)}"`,
    'if command -v cygpath >/dev/null 2>&1; then BIN="$(cygpath -u "$BIN")"; fi',
    'PATH="$BIN:/usr/bin:/bin"',
  ].join('\n');
  return {
    path,
    sysfs: shellPath(sysfs),
    state: shellPath(state),
    stamp: join(state, 'printer-link-no-address'),
    calls: () => readFileSync(log, 'utf8'),
  };
}

function runInstallerBlock(box: Box, printerDirect = 0) {
  const s = standIns(box);
  const script = [
    s.path,
    oneLine(installer, 'set -euo pipefail'),
    cutFrom(installer, 'say() {', 'die() {'),
    `PRINTER_DIRECT=${printerDirect}`,
    oneLine(installer, 'PRINTER_LINK_DHCP_TIMEOUT='),
    'PRINTER_NOTE="on the router path"',
    cutFrom(installer, '# --- The printer network keeps asking for an address', (line) => line === 'fi'),
    'echo "NOTE: $PRINTER_NOTE"',
  ].join('\n');
  const run = spawnSync(bash, ['-c', script], { encoding: 'utf8' });
  return { ...run, calls: s.calls() };
}

function runWatchdogStep(box: Box) {
  const s = standIns(box);
  const script = [
    s.path,
    `export OTO_SYSFS_NET="${s.sysfs}" OTO_WATCHDOG_STATE_DIR="${s.state}"`,
    if_cygpath('OTO_SYSFS_NET'),
    if_cygpath('OTO_WATCHDOG_STATE_DIR'),
    'set -u',
    cutFrom(watchdog, 'printer_link_check() {', (line) => line === '}'),
    'printer_link_check',
    'echo "exit=$?"',
  ].join('\n');
  const run = spawnSync(bash, ['-c', script], { encoding: 'utf8' });
  return { ...run, calls: s.calls(), stampExists: existsSync(s.stamp) };
}

function if_cygpath(name: string): string {
  return `if command -v cygpath >/dev/null 2>&1; then ${name}="$(cygpath -u "$${name}")"; fi`;
}

test('the installer sets printer-link to keep asking, whichever interface carries it, and touches nothing else', () => {
  for (const iface of ['eth0', 'eth1']) {
    const run = runInstallerBlock({ profileIface: iface });
    assert.equal(run.status, 0, run.stderr);
    assert.match(
      run.calls,
      /nmcli connection modify printer-link connection\.autoconnect yes connection\.autoconnect-retries 0 ipv4\.dhcp-timeout 60\n/,
    );
    assert.equal(run.calls.match(/modify/g)?.length, 1, 'one profile changed, only these three properties');
    assert.doesNotMatch(run.calls, /wifi|connection up|connection add|modify[^\n]*(ipv4\.method|ipv4\.addresses)/);
    assert.match(run.stdout, new RegExp(`printer-link on ${iface} keeps asking for an address`));
  }
});

test('the installer leaves a box with no printer-link profile, and the --printer-direct path, as they were', () => {
  const none = runInstallerBlock({ profileIface: null });
  assert.equal(none.status, 0, none.stderr);
  assert.doesNotMatch(none.calls, /modify/);
  assert.match(none.stdout, /NOTE: on the router path\n/);

  const direct = runInstallerBlock({ profileIface: 'eth0' }, 1);
  assert.equal(direct.status, 0, direct.stderr);
  assert.equal(direct.calls, '', 'the direct path asks nmcli nothing here');
});

test('a fixed-address printer-link (an earlier --printer-direct run) is left exactly as it is', () => {
  const run = runInstallerBlock({ profileIface: 'eth0', method: 'manual' });
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.calls, /modify/);
  assert.match(run.stdout, /NOTE: on the router path$/m);
});

test('a refusal or a profile bound to no interface is said, and the install goes on', () => {
  const refused = runInstallerBlock({ profileIface: 'eth0', modifyRefused: true });
  assert.equal(refused.status, 0, refused.stderr);
  assert.match(refused.stdout, /printer-link NOT set to keep asking/);
  const unbound = runInstallerBlock({ profileIface: '' });
  assert.equal(unbound.status, 0, unbound.stderr);
  assert.match(unbound.stderr, /bound to no interface/);
});

test('the watchdog brings printer-link up after a minute with carrier and no address, with one log line', () => {
  const run = runWatchdogStep({ profileIface: 'eth1', carrier: '1', address: '', stampAgeS: 75, state: '' });
  assert.match(run.stdout, /exit=0/);
  assert.match(run.calls, /logger -t oto-box-watchdog the printer cable \(eth1\) has had no address for over a minute; bringing printer-link up again\n/);
  assert.match(run.calls, /nmcli -w 0 connection up printer-link\n/);
  assert.equal(run.calls.match(/logger/g)?.length, 1);
});

test('the watchdog waits: the first minute is only noted, and a link still asking is left to ask', () => {
  const first = runWatchdogStep({ profileIface: 'eth0', carrier: '1', address: '' });
  assert.doesNotMatch(first.calls, /connection up|logger/);
  assert.ok(first.stampExists, 'the first sighting is written down');

  const young = runWatchdogStep({ profileIface: 'eth0', carrier: '1', address: '', stampAgeS: 20 });
  assert.doesNotMatch(young.calls, /connection up|logger/);

  const asking = runWatchdogStep({ profileIface: 'eth0', carrier: '1', address: '', stampAgeS: 120, state: 'activating' });
  assert.doesNotMatch(asking.calls, /connection up|logger/);
});

test('the watchdog does nothing with an address, with no cable, or with no profile', () => {
  const withAddress = runWatchdogStep({
    profileIface: 'eth0',
    carrier: '1',
    address: '2: eth0    inet 192.168.0.50/24 brd 192.168.0.255 scope global dynamic eth0',
    stampAgeS: 300,
  });
  assert.doesNotMatch(withAddress.calls, /connection up|logger/);
  assert.equal(withAddress.stampExists, false, 'an address clears the note');

  const noCable = runWatchdogStep({ profileIface: 'eth0', carrier: '0', address: '', stampAgeS: 300 });
  assert.doesNotMatch(noCable.calls, /connection up|logger/);

  const noProfile = runWatchdogStep({ profileIface: null });
  assert.match(noProfile.stdout, /exit=0/);
  assert.doesNotMatch(noProfile.calls, /connection up|logger|ip /);
});
