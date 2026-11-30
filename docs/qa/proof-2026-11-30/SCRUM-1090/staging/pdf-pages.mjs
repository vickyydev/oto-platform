// Renders chosen pages of a PDF to PNG and reads its text, with the HR app's
// own pdf-parse (pdf.js). Used only on the ZZ TEST documents of this proof.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

const req = createRequire('C:/oto-lanes/codex-payment-handover-20261113/apps/oto-app/package.json');
const { PDFParse } = req('pdf-parse');

export async function pdfInfo(file) {
  const parser = new PDFParse({ data: readFileSync(file) });
  try {
    const text = await parser.getText();
    return { pages: text.total, text: text.text };
  } finally {
    await parser.destroy();
  }
}

export async function renderPages(file, pages, outFor, scale = 1.4) {
  const parser = new PDFParse({ data: readFileSync(file) });
  try {
    const shot = await parser.getScreenshot({ scale, partial: pages, imageBuffer: true, imageDataUrl: false });
    const out = [];
    for (const p of shot.pages) {
      const path = outFor(p.pageNumber);
      writeFileSync(path, Buffer.from(p.data));
      out.push(path);
    }
    return out;
  } finally {
    await parser.destroy();
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const [file, outBase, ...nums] = process.argv.slice(2);
  const info = await pdfInfo(file);
  console.log('pages', info.pages);
  console.log(await renderPages(file, nums.map(Number), (n) => `${outBase}-p${n}.png`));
}
