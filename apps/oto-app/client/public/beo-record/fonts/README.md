# The BEO record's fonts

Served with the app (BUILD_PLAN.md 4.9, V2: no outside font host at run time) and read only by
the BEO record, its edit windows and the new-party steps
(`client/src/components/beo/record/recordStyles.ts`). The faces are declared under names of their
own (`BEO Inter`, `BEO Prompt`, `BEO Noto Sans Thai`), so no other screen of the app changes:
screens that name "Inter" today keep the font they had.

Every file here is licensed under the **SIL Open Font License, Version 1.1**; its text is
`OFL.txt` beside them. OFL 1.1 permits bundling a font inside a larger work, requires the
copyright and licence notice to travel with the font files and forbids selling the fonts on their
own. This file is that notice. None of the files is modified.

| File | Face | Upstream | Copyright |
|---|---|---|---|
| `inter-latin.woff2`, `inter-latin-ext.woff2`, `inter-cyrillic.woff2` | Inter v20, variable weight, the subsets Google Fonts serves | the same files the POS carries (`apps/pos/src/assets/fonts/`, fetched from Google Fonts) | Copyright 2020 The Inter Project Authors |
| `prompt-600-latin.woff2`, `prompt-600-latin-ext.woff2`, `prompt-600-thai.woff2` | Prompt v12, weight 600 | Google Fonts, `family=Prompt:wght@600`, fetched 2 December 2026 | Copyright 2015 Cadson Demak |
| `noto-sans-thai-thai.woff2` | Noto Sans Thai v29, variable weight, Thai subset | Google Fonts, `family=Noto+Sans+Thai:wght@400;600`, fetched 2 December 2026 | Copyright 2022 The Noto Project Authors |
| `OFL.txt` | the licence text | https://github.com/google/fonts, `ofl/notosansthai/OFL.txt` (the same text as `packages/print/fonts/OFL.txt`) | |
