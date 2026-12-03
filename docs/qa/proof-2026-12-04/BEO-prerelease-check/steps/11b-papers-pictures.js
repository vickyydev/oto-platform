// The two papers' pictures drawn again with whole-word masking (the first drawing blacked out parts of
// ordinary words such as "ready" and "company"); the PDFs are the ones step 11 read.
const out = {
  staff: S.pdfPictures(`${S.WORK}/p1-staff-beo.pdf`, `${S.WORK}/paper-staff`),
  kitchen: S.pdfPictures(`${S.WORK}/p1-kitchen-sheet.pdf`, `${S.WORK}/paper-kitchen`),
};
return out;
