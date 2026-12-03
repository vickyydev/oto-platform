// SCRUM-1061 staging proof: paints over the till's "Stored as: +1…" line, which the run of
// 3 December did not mask (proof.mjs masked only the phone field; it now masks both). The till's
// lock screen is centred, so the line sits at x 412-576 and y 352-372 at the 1280 x 900 viewport
// when the refusal takes two lines, and 10 px lower when it takes one (--top=360 with a taller
// box). Each picture is checked by eye after.
//
//   node mask-stored-line.mjs [--top=352] <picture> [<picture> ...]    (rewrites each in place)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const require = createRequire(resolve('C:/oto-lanes/signin-refusals-1061-20261203/apps/pos/package.json'));
const { chromium } = require('@playwright/test');
const args = process.argv.slice(2);
const topArg = args.find((a) => a.startsWith('--top='));
const top = topArg ? Number(topArg.slice(6)) : 352;
const height = topArg ? 26 : 20;
const files = args.filter((a) => !a.startsWith('--'));
if (!files.length || !Number.isFinite(top)) throw new Error('usage: node mask-stored-line.mjs [--top=352] <picture> ...');

const browser = await chromium.launch();
const page = await browser.newPage();
for (const file of files) {
  const src = 'data:image/png;base64,' + readFileSync(file).toString('base64');
  const out = await page.evaluate(async ({ dataUrl, top, height }) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0);
    g.fillStyle = '#111111';
    g.fillRect(412, top, 164, height);
    return canvas.toDataURL('image/png');
  }, { dataUrl: src, top, height });
  writeFileSync(file, Buffer.from(out.split(',')[1], 'base64'));
  console.log('masked', file.split(/[\\/]/).pop());
}
await browser.close();
