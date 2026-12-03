// Bundles the HR app's kitchen block (server/lib/beoKitchenLines.ts and the shared files it reads) as
// it stands at two commits, for read.ts: old.cjs (the commit staging ran before the release) and
// new.cjs (the landed commit, with the set-menu readers the counts use). Each commit's files come out
// of git (git archive), so the bundles are exactly those commits' code; zod stays outside (the api
// image has the same version).
//   node bundle.cjs <repo> <old sha> <new sha> <out dir>
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const [repo, oldSha, newSha, out] = process.argv.slice(2);
const esbuild = require(path.join(repo, 'apps/oto-app/node_modules/esbuild'));
const extract = (sha) => {
  const dir = path.join(out, `src-${sha.slice(0, 9)}`);
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['-C', repo, 'archive', sha, 'apps/oto-app/shared', 'apps/oto-app/server/lib', 'apps/oto-app/tsconfig.json'], { maxBuffer: 256 * 1024 * 1024 });
  execFileSync('tar', ['-x'], { input: tar, cwd: dir });
  return path.join(dir, 'apps/oto-app');
};
const common = { bundle: true, platform: 'node', format: 'cjs', minify: true, target: 'node20', nodePaths: [path.join(repo, 'apps/oto-app/node_modules')], external: ['zod'], logLevel: 'warning' };
(async () => {
  const oldRoot = extract(oldSha);
  fs.writeFileSync(path.join(oldRoot, 'entry.ts'), 'export { beoKitchenBlockOf } from "./server/lib/beoKitchenLines";\n');
  await esbuild.build({ ...common, entryPoints: [path.join(oldRoot, 'entry.ts')], outfile: path.join(out, 'old.cjs'), tsconfig: path.join(oldRoot, 'tsconfig.json') });
  const newRoot = extract(newSha);
  fs.writeFileSync(
    path.join(newRoot, 'entry.ts'),
    [
      'export { beoKitchenBlockOf } from "./server/lib/beoKitchenLines";',
      'export { menusWithAlwaysIncluded, alwaysIncludedItemsOf, missingAlwaysIncludedOf, setMenuListOf } from "./shared/setMenuAlwaysIncluded";',
      'export { isLineOfSetMenu, heldSetMenuId } from "./shared/setMenuChange";',
      'export { kitchenLinesOf } from "./shared/kitchenAdults";',
      '',
    ].join('\n'),
  );
  await esbuild.build({ ...common, entryPoints: [path.join(newRoot, 'entry.ts')], outfile: path.join(out, 'new.cjs'), tsconfig: path.join(newRoot, 'tsconfig.json') });
  console.log('old.cjs', fs.statSync(path.join(out, 'old.cjs')).size, 'new.cjs', fs.statSync(path.join(out, 'new.cjs')).size);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
