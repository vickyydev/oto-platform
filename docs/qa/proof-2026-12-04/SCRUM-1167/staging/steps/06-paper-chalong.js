// The Staff BEO of the invented Chalong party (the record header's Print opens this route), read with
// the administrator's session as a PDF on this laptop (GET only) and turned into pictures here.
// Nothing goes to a printer. Read: the Party block's extras line.
const { st, save } = S;
st.phase = '06-paper-chalong';
const staff = await S.paper(st.p.id, 'staff', 'chalong-staff-beo');
const lines = staff.text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
const flat = staff.text.replace(/\s+/g, ' ');
const at = flat.indexOf('Extras on the bill');
const out = {
  status: staff.status, pdf: staff.pdf, bytes: staff.bytes,
  extrasLines: lines.filter((l) => /Extras on the bill|no money on this sheet/i.test(l)).map(S.scrub),
  extrasFlat: at >= 0 ? S.scrub(flat.slice(at, at + 160)) : null,
  saysDepositOnPos: /deposit and bill on the POS/i.test(flat),
  saysNoMoney: /no money on this sheet/i.test(flat),
  posLines: lines.filter((l) => /\bPOS\b|\btill\b|deposit/i.test(l)).map(S.scrub),
};
out.pictures = S.pdfPictures(staff.file, `${S.WORK}/paper-chalong`);
st.paperChalong = out; save();
return out;
