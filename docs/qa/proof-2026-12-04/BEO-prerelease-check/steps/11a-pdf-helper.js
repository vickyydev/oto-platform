// The PDF-to-picture helper as the driver file now has it (python -E -P, so PyMuPDF in the user's
// site packages is found); the running harness took the earlier one. Names go through stdin only.
const { execFileSync } = await import('node:child_process');
const script = 'C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/prerelease/pdf-pictures.py';
S.pdfPictures = (file, prefix, dpi = 110) => JSON.parse(execFileSync('python', ['-E', '-P', script, file, prefix, String(dpi)], { input: JSON.stringify(S.needles()), encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }));
return { redefined: true };
