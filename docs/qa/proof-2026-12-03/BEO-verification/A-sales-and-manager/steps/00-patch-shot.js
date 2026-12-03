// Harness patch: names are masked by whole word (a short name no longer paints over labels such as
// "Children" or "Create"); everything else as the driver's shot.
const { st, save, WORK, needles } = S;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HIDE = '[data-testid^="button-user-menu"]{visibility:hidden !important}';
const HIDE_LIST = '[data-testid^="card-event-"]{visibility:hidden !important}';
S.shot = async (page, name, opts = {}) => {
  S.assert.match(name, /^[a-z0-9-]+\.png$/);
  await page.addStyleTag({ content: HIDE + (opts.hideList ? HIDE_LIST : '') }).catch(() => {});
  const masks = [page.locator('[data-proof-mask]'), ...needles().map((n) => page.getByText(new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, 'iu')).filter({ visible: true })), ...(opts.masks ?? [])];
  await (opts.locator ?? page).screenshot({ path: `${WORK}/${name}`, fullPage: opts.fullPage ?? false, mask: masks, maskColor: '#111827', animations: 'disabled' });
  st.images.push({ name, at: new Date().toISOString(), what: opts.what ?? null, step: st.phase });
  save();
  return `${WORK}/${name}`;
};
return { patched: true, needles: needles().length };
