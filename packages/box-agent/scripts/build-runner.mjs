#!/usr/bin/env node
/**
 * Build the booth box's release: one JavaScript file, its fonts, the booth
 * page, and the Raspberry Pi install kit, packed as one tarball (SCRUM-223).
 *
 *   node scripts/build-runner.mjs            → dist/oto-box/ (runnable here)
 *   node scripts/build-runner.mjs --pack     → also dist/oto-box-<build id>.tgz + .sha256
 *   node scripts/build-runner.mjs --no-page  → skip building apps/booth
 *
 * The BUILD ID is `<version>-<YYYYMMDD>-<commit>`, e.g. `0.1.0-20261029-b25b644`:
 * the agent's version (src/protocol.ts), the build's UTC day and the short
 * commit (`+local` when the tree was dirty). It names the tarball, the first
 * line of VERSION, the release folder a Pi installs into
 * (/opt/oto-box/releases/<build id>), what `oto-box status` prints and the
 * `agentVersion` the box reports — see src/build.ts. It is baked into the
 * bundle here with esbuild's `define`, so the file knows its own build.
 *
 * What ends up in dist/oto-box/:
 *
 *   oto-box.mjs     the agent, the runner and the kiosk server, bundled by
 *                   esbuild for Node 22. Pure JavaScript, so the same file runs
 *                   on this Windows machine and on a Pi's arm64 Linux.
 *   fonts/          the receipt faces `@oto/print` reads at runtime (OFL; the
 *                   licence files travel with them).
 *   booth/          the built booth page the kiosk serves.
 *   package.json    pinned dependencies for PIN checks and terminal USB.
 *   pi/             install.sh and the systemd units.
 *   PI_BOOTH.md     the set-up guide.
 *   VERSION         one line: `oto-box <build id> built <ISO time>`.
 *
 * SQLite needs no module at all: the store uses `node:sqlite`, which is part
 * of Node 22 itself.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');
const ROOT = resolve(PKG, '..', '..');
const OUT = join(PKG, 'dist', 'oto-box');
const args = new Set(process.argv.slice(2));

const version = /BOX_AGENT_VERSION = '([^']+)'/.exec(
  readFileSync(join(PKG, 'src', 'protocol.ts'), 'utf8'),
)?.[1];
if (!version) throw new Error('BOX_AGENT_VERSION not found in src/protocol.ts');

let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT }).toString().trim();
  /**
   * `+local` means the sources this was built from are not the commit's: an
   * edited file, or one git does not know. Mode bits are set aside on purpose
   * (`core.fileMode=false`): pnpm marks `bin/oto-box.mjs` executable when it
   * links the bin, on every OS but Windows, and a checkout holding the file as
   * 100644 then reports it modified with not a byte of it changed — which is
   * how the first release CI packed was named `+local` (SCRUM-422). Nothing
   * packed here depends on a mode: esbuild reads the sources, and `bin/` is
   * not in the tarball.
   */
  const dirty = execFileSync(
    'git',
    [
      '-c',
      'core.fileMode=false',
      'status',
      '--porcelain',
      '--',
      'packages',
      'apps/booth',
      'apps/pos',
      'scripts/pi',
    ],
    { cwd: ROOT },
  )
    .toString()
    .trim();
  if (dirty) commit += '+local';
} catch {
  /* not a checkout: the version alone will do */
}
const builtAt = new Date();
const buildDay = builtAt.toISOString().slice(0, 10).replace(/-/g, '');
/** `0.1.0-20261029-b25b644` — see the header. Characters a file name and a folder name take. */
const buildId = `${version}-${buildDay}-${commit.replace(/[^A-Za-z0-9.+-]/g, '')}`;

/** The argon2 version the platform already locks, so the box verifies PINs with what the api hashes them with. */
const argon2Version = JSON.parse(
  readFileSync(createRequire(join(PKG, 'package.json')).resolve('@node-rs/argon2/package.json'), 'utf8'),
).version;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

/**
 * `@oto/print` finds its fonts at `../../fonts/` from its own source file.
 * Bundled, "its own file" is `oto-box.mjs`, so the path is rewritten to
 * `./fonts/` beside the bundle. Refused loudly if the line has moved: a build
 * that silently lost the fonts would print every voucher as boxes.
 */
const fontDirPlugin = {
  name: 'oto-print-font-dir',
  setup(b) {
    b.onLoad({ filter: /[\\/]packages[\\/]print[\\/]src[\\/]fonts[\\/]stack\.ts$/ }, (args) => {
      const source = readFileSync(args.path, 'utf8');
      const from = "new URL('../../fonts/', import.meta.url)";
      if (!source.includes(from)) {
        throw new Error(`${args.path}: the font directory line has changed; update build-runner.mjs`);
      }
      return { contents: source.replace(from, "new URL('./fonts/', import.meta.url)"), loader: 'ts' };
    });
  },
};

const started = Date.now();
await build({
  entryPoints: [join(PKG, 'src', 'runner', 'cli.ts')],
  outfile: join(OUT, 'oto-box.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@node-rs/argon2', 'serialport'],
  plugins: [fontDirPlugin],
  // What `src/build.ts` reads: from source both are unset and the agent is
  // the bare version; in this bundle they are these literals.
  define: {
    'process.env.OTO_BOX_BUILD_ID': JSON.stringify(buildId),
    'process.env.OTO_BOX_BUILT_AT': JSON.stringify(builtAt.toISOString()),
  },
  // A CommonJS dependency calling `require` inside an ES module needs one.
  banner: {
    js: "#!/usr/bin/env node\nimport { createRequire as __otoRequire } from 'node:module';\nconst require = __otoRequire(import.meta.url);",
  },
  legalComments: 'eof',
  logLevel: 'warning',
});
console.log(`bundled oto-box.mjs in ${Date.now() - started} ms`);

cpSync(join(ROOT, 'packages', 'print', 'fonts'), join(OUT, 'fonts'), { recursive: true });

if (!args.has('--no-page')) {
  const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
  const result = spawnSync(pnpm, ['--filter', '@oto/booth', 'run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) throw new Error('the booth page did not build');
}
const page = join(ROOT, 'apps', 'booth', 'dist', 'public');
if (existsSync(join(page, 'index.html'))) {
  cpSync(page, join(OUT, 'booth'), { recursive: true });
} else {
  console.warn('the booth page is not built (apps/booth/dist/public); the box will say so on screen');
}

const piKit = join(ROOT, 'scripts', 'pi');
// Always rebuild this page with the exact agent build ID, even --no-page:
// that existing option skips only the booth build. Reusing display assets
// from another release would break cold-start version verification.
const displayBuild = spawnSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['--filter', '@oto/pos', 'run', 'build:display'], {
  cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32',
  env: { ...process.env, OTO_BOX_BUILD_ID: buildId },
});
if (displayBuild.status !== 0) throw new Error('the customer display page did not build');
cpSync(join(ROOT, 'apps', 'pos', 'dist', 'display'), join(OUT, 'display'), { recursive: true });

if (existsSync(piKit)) {
  cpSync(piKit, join(OUT, 'pi'), { recursive: true });
  /**
   * Unix line endings, whatever the checkout did: a Windows clone with
   * `core.autocrlf` hands these files over with CRLF, and bash on the Pi reads
   * `$'\r'` as part of every command.
   */
  const unixLineEndings = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      // A folder of the kit (the USB printer link's files) is walked, not read as a file.
      if (entry.isDirectory()) unixLineEndings(file);
      else writeFileSync(file, readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    }
  };
  unixLineEndings(join(OUT, 'pi'));
}
const guide = join(ROOT, 'docs', 'ops', 'PI_BOOTH.md');
if (existsSync(guide)) cpSync(guide, join(OUT, 'PI_BOOTH.md'));
cpSync(join(ROOT, 'docs', 'ops', 'BOX_BRIDGE_BENCH.md'), join(OUT, 'BOX_BRIDGE_BENCH.md'));

writeFileSync(
  join(OUT, 'package.json'),
  `${JSON.stringify(
    {
      name: 'oto-box',
      version,
      private: true,
      type: 'module',
      description: 'The OTO booth box: agent, runner and kiosk server for a Raspberry Pi',
      bin: { 'oto-box': 'oto-box.mjs' },
      engines: { node: '>=22.13' },
      dependencies: { '@node-rs/argon2': argon2Version, serialport: JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).dependencies.serialport },
    },
    null,
    2,
  )}\n`,
);

/**
 * One line, `oto-box <build id> built <ISO time>`. The installer reads the
 * build id out of the second field for the release folder's name; it also
 * still reads the earlier `oto-box <version> <commit> built <time>` line, so
 * a tarball packed before the build id was introduced installs as before.
 */
writeFileSync(join(OUT, 'VERSION'), `oto-box ${buildId} built ${builtAt.toISOString()}\n`);

if (args.has('--pack')) {
  /**
   * A lockfile for the native dependencies, so a Pi installs exactly what was
   * tested, checked against the registry's integrity hashes. Needs the npm
   * registry; without it the tarball ships without one and the Pi resolves
   * the same pinned version on its own.
   */
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const lock = spawnSync(npm, ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: OUT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (lock.status !== 0) console.warn('no package-lock.json: npm could not reach the registry');
  const tarball = join(PKG, 'dist', `oto-box-${buildId}.tgz`);
  rmSync(tarball, { force: true });
  // Relative names from inside dist/: GNU tar (Git Bash on Windows) reads the
  // drive letter in an absolute C:… path as a remote host, bsdtar does not.
  execFileSync('tar', ['-czf', basename(tarball), 'oto-box'], { cwd: join(PKG, 'dist'), stdio: 'inherit' });
  // The checksum beside it, in `sha256sum -c` form: the guide says the file
  // comes with its SHA-256, and the Pi checks it with that command.
  const sha256 = createHash('sha256').update(readFileSync(tarball)).digest('hex');
  writeFileSync(`${tarball}.sha256`, `${sha256}  ${basename(tarball)}\n`);
  console.log(`packed ${tarball}\n  sha256 ${sha256}`);
}
console.log(`built ${OUT}`);
