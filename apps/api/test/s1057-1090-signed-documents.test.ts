import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createTestDatabase } from '@oto/db/testing';

/**
 * SCRUM-1090 and SCRUM-1057: signed documents rebuilt from their signing
 * record, in the OTO App (apps/oto-app).
 *
 *   - A resignation or termination letter made without a template saved no
 *     text, so it had no PDF and Download answered "Missing signature data".
 *     Download now builds it once from the signing page's own words and the
 *     stored signature, name and date, in the app's letter layout, with the
 *     footer line "Rebuilt from the signing record on DD/MM/YYYY".
 *   - Signed contracts whose file stayed on the old server's disk are rebuilt
 *     by a one-off tool (dist/rebuild-signed-contracts.cjs) with the app's own
 *     builder and written at the key each record already names: dry run by
 *     default, never over a file, refusing an incomplete record.
 *
 * A reads the code; B runs the app's two checks: tests/signed-documents.check.ts
 * (no database) and tests/signed-documents-routes.check.ts (the routes and the
 * tool over a fresh database), when the app's modules and a Chromium are here.
 */

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const APP_DIR = fileURLToPath(new URL('../../oto-app/', import.meta.url));
const APP_SERVER = join(APP_DIR, 'server');
const APP_NODE_MODULES = join(APP_DIR, 'node_modules');
const HAS_APP_RUNTIME = ['express', 'pg', 'tsx', 'drizzle-orm', 'puppeteer', 'pdf-parse', '@aws-sdk/client-s3'].every((m) =>
  existsSync(join(APP_NODE_MODULES, m, 'package.json')),
);
const CHROMIUM = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p): p is string => !!p && existsSync(p));

/** Comments out, so a sentence in a comment never stands in for code. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/** One route's handler, from its registration to the next registration. */
function route(text: string, method: string, path: string): string {
  const start = text.indexOf(`app.${method}("${path}"`);
  expect(start, `${method.toUpperCase()} ${path} is registered`).toBeGreaterThan(-1);
  const next = text.indexOf('\n  app.', start + 10);
  return text.slice(start, next === -1 ? undefined : next);
}

describe('A. read off the code', () => {
  it('the letter download builds only after the employee and branch checks, only a signed leaving letter with no text, a signature and a signing date, and with the footer line', () => {
    const download = route(code(read(join(APP_SERVER, 'routes.ts'))), 'get', '/api/employees/:employeeId/letters/:letterId/download');
    const access = download.indexOf('canUserAccessBranch(req.userWithAccess, employee.branchId)');
    const signedOnly = download.indexOf('letter.status !== "signed"');
    const fallback = download.indexOf('signingPageLetterHtml(facts)');
    expect(access).toBeGreaterThan(download.indexOf('getEmployeeInTenant('));
    expect(signedOnly).toBeGreaterThan(access);
    expect(fallback).toBeGreaterThan(signedOnly);
    expect(download).toContain(
      '!pdfPath && !letter.renderedHtmlSnapshot && letter.signatureImageUrl && letter.signedAt && isLeavingLetterType(letter.letterType)',
    );
    expect(download).toContain('{ footerLine: rebuiltFooterLine(new Date()) }');
    expect(download).toContain('isNull(employeeLetters.signedPdfPath)');
    expect(download.indexOf('uploadSignedLetterPdf(letterId, pdfBuffer)', fallback)).toBeGreaterThan(fallback);
    expect(download).toContain('Unable to generate signed PDF. Missing signature data.');
  });

  it('the letter sign route makes a leaving letter without a template its PDF at signing, with no footer line, and a failure leaves it signed', () => {
    const sign = route(code(read(join(APP_SERVER, 'routes.ts'))), 'post', '/api/letter-sign/:token');
    const atSigning = sign.slice(sign.indexOf('} else if (isLeavingLetterType(letter.letterType)) {'));
    expect(atSigning.length).toBeLessThan(sign.length);
    expect(atSigning).toContain('signingPageLetterHtml(facts)');
    expect(atSigning.slice(0, atSigning.indexOf('} catch (error) {'))).not.toContain('footerLine');
    expect(atSigning.indexOf('} catch (error) {')).toBeLessThan(atSigning.indexOf('storage.updateEmployeeLetter(letter.id, {'));
  });

  it("the letter's words are the signing page's own", () => {
    const page = read(join(APP_DIR, 'client', 'src', 'pages', 'letter-signing-page.tsx'));
    expect(page).toContain('This is to confirm that <strong>{letterData?.employee?.fullName}</strong> is leaving the company');
    expect(page).toContain('{letterData?.letter.letterType === "resignation" ? " voluntarily" : ""}.');
    expect(page).toContain('Reason: {letterData.offboarding.reasonText}');
    expect(page).toContain('Last working day: {formatDateDDMMYYYY(lastWorkingDay)}');
    expect(page).toContain('const lastWorkingDay = letterData?.offboarding?.lastWorkingDay || letterData?.letter.metadataJson?.lastWorkingDay;');
    const lib = read(join(APP_SERVER, 'lib', 'signedDocumentRebuild.ts'));
    expect(lib).toContain('`<p>This is to confirm that <strong>${escapeHtml(facts.employeeName)}</strong> is leaving the company${facts.voluntarily ? " voluntarily" : ""}.</p>`');
    expect(lib).toContain('`<p>Reason: ${escapeHtml(facts.reasonText)}</p>`');
    expect(lib).toContain('`<p>Last working day: ${escapeHtml(facts.lastWorkingDay)}</p>`');
    expect(lib).toContain('return `Rebuilt from the signing record on ${formatParkSignedDate(now)}`;');
  });

  it('the letter download builds nothing when the record no longer says what was signed: the refusal comes first, answers 400 and logs the id', () => {
    const download = route(code(read(join(APP_SERVER, 'routes.ts'))), 'get', '/api/employees/:employeeId/letters/:letterId/download');
    const refusal = download.indexOf('const refused = leavingLetterRefusals(letter, offboarding);');
    const build = download.indexOf('const facts = leavingLetterFacts(letter, offboarding, employee.fullName);');
    expect(refusal).toBeGreaterThan(download.indexOf('letter.status !== "signed"'));
    expect(refusal).toBeGreaterThan(download.indexOf('isLeavingLetterType(letter.letterType)'));
    expect(build).toBeGreaterThan(refusal);
    expect(download.indexOf('generateSignedLetterPdf(', refusal)).toBeGreaterThan(build);
    const refused = download.slice(refusal, build);
    expect(refused).toContain('console.warn(leavingLetterRefusalLogLine(letterId, refused));');
    expect(refused).toContain('return res.status(400).json({ message: leavingLetterRefusalMessage(refused) });');
    expect(refused).not.toMatch(/generateSignedLetterPdf\(|uploadSignedLetterPdf\(|employeeLetters/);
    const lib = code(read(join(APP_SERVER, 'lib', 'signedDocumentRebuild.ts')));
    expect(lib).toContain('letter.employeeSignedDate !== formatParkSignedDate(signedAt)) refused.push("signed-date-differs")');
    expect(lib).toContain('savedAt.getTime() > signedAt.getTime()');
    expect(lib).toContain('{ reasonText: metadata.reasonText, lastWorkingDay: metadata.lastWorkingDay }');
    expect(lib).toContain('return `[LetterPdf] not rebuilt: ${refused.map((r) => LEAVING_LETTER_REFUSAL_WORDS[r]).join(", ")} letter=${letterId}`;');
  });

  it('the tool is bundled beside the server and is in the image with the rest of dist/', () => {
    const build = read(join(APP_DIR, 'script', 'build.ts'));
    expect(build).toMatch(/if \(!workerOnly\) await esbuild\(\{\n\s+entryPoints: \["server\/tools\/rebuild-signed-contracts\.ts"\][^}]*outfile: "dist\/rebuild-signed-contracts\.cjs"/);
    expect(read(join(APP_DIR, 'Dockerfile'))).toContain('COPY --from=builder /app/dist ./dist');
  });

  it('the tool reads in one READ ONLY transaction, never writes a row, and writes only with If-None-Match after a HEAD', () => {
    const tool = code(read(join(APP_SERVER, 'tools', 'rebuild-signed-contracts.ts')));
    expect(tool).toContain('await client.query("begin read only");');
    expect(tool).not.toMatch(/\b(insert into|update \w+ set|delete from)\b/i);
    expect(tool).not.toMatch(/storage\.|from "\.\.\/db"|from "\.\.\/storage"/);
    const lib = code(read(join(APP_SERVER, 'lib', 'signedContractRebuild.ts')));
    expect(lib).toContain('IfNoneMatch: "*"');
    const write = lib.slice(lib.indexOf('if (options.mode === "write")'));
    expect(write.indexOf('await deps.store.head(c.key)')).toBeGreaterThan(-1);
    expect(write.indexOf('await deps.store.head(c.key)')).toBeLessThan(write.indexOf('deps.store.putIfAbsent('));
  });

  it('the tool rebuilds a missing file only at the old server\'s disk path of its own file, unless --only names the contract', () => {
    const lib = code(read(join(APP_SERVER, 'lib', 'signedContractRebuild.ts')));
    expect(lib).toContain('return record.signedPdfPath === `/uploads/signed-contracts/${signedContractFileName(record.id)}`;');
    expect(lib).toContain('isOldDiskContractPath(record) || namedByOnly.has(record.id) ? [] : ["not-old-disk"]');
  });

  it("CI's OTO App job runs both checks right after the restored contract path checks, with Chrome", () => {
    const ci = read(join(REPO, '.github', 'workflows', 'ci.yml'));
    const job = ci.slice(ci.indexOf('\n  oto-app:'));
    const at = (s: string) => job.indexOf(s);
    expect(at('run: npx tsx tests/signed-documents.check.ts')).toBeGreaterThan(at('run: npx tsx tests/contract-pdf-paths.check.ts'));
    expect(at('run: npx tsx tests/signed-documents-routes.check.ts')).toBeGreaterThan(at('run: npx tsx tests/signed-documents.check.ts'));
    expect(job).toMatch(/PUPPETEER_EXECUTABLE_PATH: \/usr\/bin\/google-chrome\n\s+run: npx tsx tests\/signed-documents\.check\.ts/);
    expect(job).toMatch(/PUPPETEER_EXECUTABLE_PATH: \/usr\/bin\/google-chrome\n\s+run: npx tsx tests\/signed-documents-routes\.check\.ts/);
  });
});

describe.skipIf(!HAS_APP_RUNTIME || !CHROMIUM)('B. the app', () => {
  it('tests/signed-documents.check.ts passes: the wording, the footer line, the rebuild input, refusals, flags, run and bucket', () => {
    const result = spawnSync(process.execPath, [join(APP_NODE_MODULES, 'tsx', 'dist', 'cli.mjs'), 'tests/signed-documents.check.ts'], {
      cwd: APP_DIR,
      env: { ...process.env, PUPPETEER_EXECUTABLE_PATH: CHROMIUM, TZ: 'UTC' },
      encoding: 'utf8',
      timeout: 240_000,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    expect(result.status, output).toBe(0);
    expect(output).toMatch(/signed-documents\.check: \d+ checks passed/);
    expect(output).not.toMatch(/FAIL/);
  }, 260_000);

  it('tests/signed-documents-routes.check.ts passes against a fresh database: letters open, the tool rebuilds one contract and never over a file', async () => {
    const { url, drop } = await createTestDatabase({ otoapp: true });
    try {
      const result = spawnSync(process.execPath, [join(APP_NODE_MODULES, 'tsx', 'dist', 'cli.mjs'), 'tests/signed-documents-routes.check.ts'], {
        cwd: APP_DIR,
        env: { ...process.env, DATABASE_URL: url, PUPPETEER_EXECUTABLE_PATH: CHROMIUM, TZ: 'UTC' },
        encoding: 'utf8',
        timeout: 400_000,
      });
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      expect(result.status, output).toBe(0);
      expect(output).toMatch(/signed-documents-routes\.check: \d+ checks passed/);
      for (const named of [
        'Download builds it once',
        'a second Download builds nothing',
        'a termination letter reads',
        "a letter whose offboarding's last working day was changed after the signing is not rebuilt",
        'a warning letter without text still answers',
        'a template letter is made at signing as before',
        'a manager without the employee',
        'the dry run lists it as missing and ready',
        '--compare rebuilds the one whose file is present',
        '--write --only writes that one file',
        "the contract's Download opens the rebuilt file",
        'a second --write writes nothing',
        'refused by reason and never written',
        'a resignation letter without a template signed now has its PDF at signing',
      ]) {
        expect(output, named).toContain(named);
      }
    } finally {
      await drop();
    }
  }, 420_000);
});
