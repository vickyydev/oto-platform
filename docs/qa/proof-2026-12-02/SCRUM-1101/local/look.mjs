// Builds the BEO record (a new party in its steps) for the browser with every answer local and
// invented, serves it, and takes pictures at the board's widths. Usage:
//   node look.mjs <worktree> <outdir>
/* global process, URL, console, document -- a Node script; `document` is read inside the page Playwright drives */
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, extname } from "node:path";

const [, , worktree, outDir] = process.argv;
const APP = join(worktree, "apps", "oto-app") + "/";
const req = createRequire(APP + "package.json");
const esbuild = req("esbuild");
const pw = createRequire(join(worktree, "apps", "pos", "package.json"))("@playwright/test");
mkdirSync(outDir, { recursive: true });

const entry = `
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './client/src/lib/queryClient';
import { AuthContext } from './client/src/hooks/use-auth';
import { BeoRecord } from './client/src/components/beo/record/BeoRecord';
import { beoAllergyOf } from './shared/beoAllergy';
import { buildBeoProgramme } from './shared/beoProgramme';

const ID = '11111111-1111-4111-8111-000000001101';
const USER = { id: 'u-1101', email: 'zz@example.com', fullName: 'ZZ TEST manager', role: 'manager', tenantId: 't', isActive: true, hasAllBranchesAccess: true, allowedBranchIds: ['park'] };
const q = new URLSearchParams(location.search);
const passed = (q.get('passed') || '').split(',').filter(Boolean);
try { localStorage.clear(); if (passed.length) localStorage.setItem('beo-steps:v1:' + USER.id + ':' + ID, JSON.stringify({ v: 1, passed, at: new Date().toISOString() })); } catch {}
const lines = (list) => list.map(([id, itemName, quantity, extra]) => ({ id, itemName, quantity, source: extra ? 'extra' : 'set_menu', ...(extra ? {} : { groupId: 'g' }) }));
const party = {
  id: ID, title: 'ZZ TEST Mila turns 6', eventType: 'birthday', status: 'upcoming', branchId: 'park', eventDate: '2026-12-12', startTime: '14:00', endTime: '17:00',
  childName: 'ZZ TEST Mila', kidTurningAge: 6, numChildren: 12, numAdults: 10, bookingName: 'ZZ TEST Family', locationId: null, locationText: 'Party Room A', location: null,
  allergiesNotes: q.get('noallergy') ? null : 'One child is allergic to peanuts. No nuts at the kids table.', specialRequests: q.get('notes') ? 'The family asks for a photo with the magician.' : null,
  inboxConversationId: 'conv-1', beoStepsDoneAt: null, createdAt: '2026-12-02T08:40:00.000Z', updatedAt: '2026-12-02T08:42:00.000Z',
  branch: { name: 'OTO Central Floresta', timezone: 'Asia/Bangkok' },
  partyHost: null,
  kitchenPlan: { foodRequired: true, kitchenNotes: 'Cut the grapes in half. No chilli in the kids food.', setMenuEnabled: false, menus: { kids: lines([['k1', 'Margherita', 2, true], ['k2', 'Chicken Fried Rice', 3, true], ['k3', 'Mini Pancakes', 2, true]]), adults: [], kidsFoodTime: '14:45', adultsFoodTime: '15:30' }, cakeMode: 'EXTERNAL', cakeTime: '16:00', cakeNotes: 'Candles', cakeQuantity: 1 },
  barPlan: { serviceTime: '14:30', items: [{ id: 'b1', itemName: 'Lemonade', quantity: 6, source: 'set_menu' }] },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: '13:30', simplifiedTasks: [{ id: 't1', itemLabel: 'Balloon arch' }] } },
  packageSnapshot: null, partyDetails: null, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], oneDeposit: { amountThb: 0, date: null },
  partVersions: { event: 'e'.repeat(64), food: 'f'.repeat(64), notes: 'n'.repeat(64), programme: 'p'.repeat(64) },
};
party.allergy = beoAllergyOf({ allergiesNotes: party.allergiesNotes });
const programme = () => ({ version: party.partVersions.programme, partVersions: party.partVersions, programme: buildBeoProgramme({ startTime: party.startTime, endTime: party.endTime, suppressedSources: [], setupPlan: party.setupPlan, kitchenPlan: party.kitchenPlan, barPlan: party.barPlan, activities: [], rows: [], billedShows: [] }) });
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
window.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
  const p = url.pathname, m = (init && init.method) || 'GET';
  if (p === '/api/user') return json(USER);
  if (p === '/api/admin/event-statuses') return json([{ id: 's', name: 'Upcoming', value: 'upcoming' }]);
  if (p === '/api/beo/party-hosts') return json({ source: 'employee', items: [{ id: 'e1', fullName: 'ZZ TEST Host A', nickname: 'ZZ Host A' }] });
  if (p === '/api/beo/till-menu') return json({ parks: [{ parkId: 'park', parkName: 'OTO Central Floresta', status: 'ok', message: null, items: [], readAt: new Date().toISOString() }] });
  if (p === '/api/departments') return json([{ id: 'd1', name: 'ZZ TEST Kitchen' }]);
  if (p === '/api/beo/locations') return json([{ id: 'loc-a', name: 'Party Room A' }]);
  const b = /^\\/api\\/events\\/[^/]+\\/beo(\\/.*)?$/.exec(p);
  if (b) {
    const rest = b[1] || '';
    if (rest === '') return json(party);
    if (rest === '/steps') return json({ open: true, beoStepsDoneAt: null, saved: [] });
    if (rest === '/programme') return json(programme());
    if (rest === '/till-billing') return json({ status: 'ok', billing: { eventId: ID, state: 'no_quote', settlement: null, quote: null, noQuote: { code: 'PARTY_NO_PACKAGE', message: 'This party has no package yet, so the POS cannot price it' }, additionalBills: [], beoLines: [] }, readAt: new Date().toISOString() });
    if (rest === '/deposit-request') return json({ status: 'ok', readAt: new Date().toISOString(), answer: { eventId: ID, hasConversation: true, current: null, history: [] } });
    return json([]);
  }
  return json([]);
};
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
createRoot(document.getElementById('root')).render(
  React.createElement(QueryClientProvider, { client: queryClient },
    React.createElement(AuthContext.Provider, { value: auth },
      React.createElement(BeoRecord, { eventId: ID, onClose: () => {}, setGuard: () => {} }))));
`;

const result = await esbuild.build({
  absWorkingDir: APP,
  bundle: true,
  platform: "browser",
  format: "esm",
  write: false,
  tsconfig: APP + "tests/tsconfig.jsx.json",
  define: { "import.meta.env": '{"DEV":false,"PROD":true,"MODE":"production"}', "process.env.NODE_ENV": '"production"' },
  logLevel: "error",
  stdin: { resolveDir: APP, loader: "tsx", contents: entry },
});
const bundle = result.outputFiles[0].text;
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;background:#F4F5F7;font-family:system-ui}.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0}</style></head><body><div id="root"></div><script type="module" src="/bundle.js"></script></body></html>`;
const FONTS = join(APP, "client", "public");
const server = createServer((r, s) => {
  const u = new URL(r.url, "http://x");
  if (u.pathname === "/bundle.js") { s.writeHead(200, { "content-type": "text/javascript" }); s.end(bundle); return; }
  const file = join(FONTS, u.pathname);
  if (u.pathname.startsWith("/beo-record/") && existsSync(file)) { s.writeHead(200, { "content-type": extname(file) === ".woff2" ? "font/woff2" : "application/octet-stream" }); s.end(readFileSync(file)); return; }
  s.writeHead(200, { "content-type": "text/html" }); s.end(html);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await pw.chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const shots = [
  ["1440", 1440, 1000, "event", ""],
  ["1440", 1440, 1000, "food-allergy", "event"],
  ["1440", 1440, 1000, "food-kids", "event,food.allergy"],
  ["1440", 1440, 1000, "food-adults", "event,food.allergy,food.kids"],
  ["1440", 1440, 1000, "food-barcake", "event,food.allergy,food.kids,food.adults"],
  ["1440", 1440, 1000, "food-setup", "event,food.allergy,food.kids,food.adults,food.barcake"],
  ["1440", 1440, 1000, "programme", "event,food.allergy,food.kids,food.adults,food.barcake,food.setup"],
  ["1440", 1440, 1000, "notes", "event,food.allergy,food.kids,food.adults,food.barcake,food.setup,programme&notes=1"],
  ["1440", 1440, 1000, "review", "event,food.allergy,food.kids,food.adults,food.barcake,food.setup,programme,notes&notes=1"],
  ["1180", 1180, 820, "event", ""],
  ["1180", 1180, 820, "food-kids", "event,food.allergy"],
  ["820", 820, 1180, "event", ""],
  ["820", 820, 1180, "food-kids", "event,food.allergy"],
  ["820", 820, 1180, "review", "event,food.allergy,food.kids,food.adults,food.barcake,food.setup,programme,notes&notes=1"],
  ["390", 390, 844, "phone", ""],
];
const report = [];
for (const [w, width, height, name, passed] of shots) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${origin}/?passed=${passed}`);
  await page.waitForTimeout(1500);
  await page.evaluate(() => document.fonts.ready);
  const file = join(outDir, `${w}-${name}.png`);
  await page.screenshot({ path: file });
  const box = await page.evaluate(() => {
    const r = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; };
    return { frame: r(".br-frame"), header: r(".br-header"), nav: r(".br-steps-nav"), main: r(".br-steps-main"), aside: r(".br-steps-aside"), inner: r(".br-step-inner"), foot: r(".br-step-foot"), next: r('[data-testid="beo-steps-next"]'), step: document.querySelector('[data-testid="beo-steps"]')?.getAttribute('data-step') ?? null, scrollW: document.documentElement.scrollWidth };
  });
  report.push({ shot: `${w}-${name}`, errors, ...box });
  await page.close();
}
await browser.close();
server.close();
writeFileSync(join(outDir, "boxes.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
