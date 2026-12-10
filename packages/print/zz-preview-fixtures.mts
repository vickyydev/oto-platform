// Temporary (not committed): the committed prep fixtures rendered with the working-tree template.
import { writeFileSync } from 'node:fs';
import { allFixtures } from './test/render-fixture';
const out = process.argv[2];
for (const f of allFixtures()) {
  if (!/^(kitchen|bar|void-kitchen|updated-bar|party-kitchen-times)\./.test(f.key)) continue;
  writeFileSync(`${out}/fx-${f.key}.png`, f.png);
  console.log(f.key, `${f.job.bitmap.width}x${f.job.bitmap.height} = ${Math.round(f.job.bitmap.height / 8)} mm`, 'overflow', JSON.stringify(f.job.overflow).slice(0, 200));
}
