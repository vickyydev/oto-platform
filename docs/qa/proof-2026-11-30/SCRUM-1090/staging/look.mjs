// Read-only look at staging before the proof: the running version, the
// admin's branches, the contract templates (names, types and header flags
// only) and whether an employer signature picture is set (yes/no only).
import { openApp } from './session.mjs';

const s = await openApp();
try {
  const json = async (p) => { const r = await s.call(p); if (r.status() !== 200) throw new Error(`${p} ${r.status()}`); return r.json(); };
  const version = (await json('/api/qa-reports/config')).version;
  const user = await json('/api/user');
  const branches = (await json('/api/branches')).filter((b) => b.isActive !== false && !b.archivedAt)
    .map((b) => ({ id: b.id, name: b.name, hasAddress: !!b.address, hasLogo: !!b.logoUrl }));
  const templates = (await json('/api/templates')).map((t) => ({ id: t.id, name: t.name, type: t.templateType, status: t.status, version: t.version,
    headerShowLogo: t.headerShowLogo, headerShowAddress: t.headerShowAddress, branchId: t.branchId ?? null }));
  const settings = await json('/api/settings');
  const md = settings.find((x) => x.key === 'md_signature_image');
  console.log(JSON.stringify({ version, role: user.role, branches, templates, mdSignatureImageSet: !!(md && md.value) }, null, 2));
} finally {
  await s.close();
}
