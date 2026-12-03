const p = S.A.page;
await S.raw(p, 'x-look.png');
const dialogs = (await p.getByRole('dialog').or(p.getByRole('alertdialog')).allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').slice(0, 400));
return { dialogs, url: p.url().replace(/https?:\/\/[^/]+/, '') };
