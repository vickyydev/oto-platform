"""A PDF's pages as PNG pictures, every name given on stdin (a JSON list) blacked out first.

python -E -P pdf-pictures.py <file.pdf> <out prefix> [dpi]
Prints a JSON object: the pictures written and how many name hits were blacked out per page.
Names arrive through stdin only and are never written anywhere. A one-word name is matched as a
whole word (never inside another word); a name of several words by its whole phrase.
"""
import json
import re
import sys

import fitz  # PyMuPDF

pdf, prefix = sys.argv[1], sys.argv[2]
dpi = int(sys.argv[3]) if len(sys.argv) > 3 else 110
names = [n.strip() for n in json.loads(sys.stdin.read() or "[]") if isinstance(n, str) and len(n.strip()) >= 3]
single = {n.lower() for n in names if " " not in n}
phrases = [n for n in names if " " in n]
phone = re.compile(r"\+\d[\d\s-]{7,14}\d|(?<![\d-])0\d{1,2}[\s-]?\d{3}[\s-]?\d{3,4}(?![\d-])")
strip = re.compile(r"^[^\w]+|[^\w]+$", re.UNICODE)
doc = fitz.open(pdf)
out = {"pages": [], "hits": []}
for i, page in enumerate(doc):
    hits = 0
    for w in page.get_text("words"):
        token = strip.sub("", w[4]).lower()
        token = re.sub(r"['’]s$", "", token)
        if token and token in single:
            page.add_redact_annot(fitz.Rect(w[:4]), fill=(0.07, 0.09, 0.15))
            hits += 1
    text = page.get_text()
    for n in phrases:
        if re.search(r"(?<!\w)" + re.escape(n) + r"(?!\w)", text, re.IGNORECASE):
            for rect in page.search_for(n):
                page.add_redact_annot(rect, fill=(0.07, 0.09, 0.15))
                hits += 1
    for m in set(phone.findall(text)):
        for rect in page.search_for(m):
            page.add_redact_annot(rect, fill=(0.07, 0.09, 0.15))
            hits += 1
    if hits:
        page.apply_redactions()
    pix = page.get_pixmap(dpi=dpi)
    path = f"{prefix}-p{i + 1}.png"
    pix.save(path)
    out["pages"].append(path)
    out["hits"].append(hits)
print(json.dumps(out))
